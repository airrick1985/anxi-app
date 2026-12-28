// 客戶回傳新增、未上傳報告提醒、個人欄位、欄位排序、交屋控管表與報告模板設定、報告資料夾與特殊報告、分享連結
import { Timestamp } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { functions, storage } from '@/firebase';
import {
  deleteAttachmentImage, driveProxyTask, generateShareableUrl, getProjectSettings, getReportFolderStructure, manageFieldDefinition,
  saveUserPreferencesToBackend, triggerSpecialReportUpload, updateHouseholdData, updateProjectSettings, uploadAttachmentImage,
} from '@/api';
import { projectUploadConfig } from '@/config/projectUploadData';
import { findHousehold, looseUnitKey } from '@/utils/householdFields';
import { buildColumnState, extractColumnPrefs, parseColumnPrefs, prefsKey } from '@/utils/householdColumnAccess';
import { bookingMenuTitles, buildStatusList, defaultStageTitles, extraStatOptions, normalizeHex, resolveExtraStats, resolveStages } from '@/utils/handoverBoard';
import { mergeReportTemplate } from '@/utils/inspectionReportTemplate';
import { useUserStore } from '@/store/user';
import { runRows } from '../../registry';
import { assertOk, loadByProject, loadDoc, toDay } from './common';
import { columnList, loadContext } from './household';

const card = (key, label, before, after, extra = {}) => ({ key, label, before, after, type: 'text', ...extra });
const fixed = (key, label, before, after) => card(key, label, before, after, { editable: false });
const afterOf = (row, key) => row.fields.find(f => f.key === key)?.after;

async function unitOf(projectId, unitId) {
  const h = findHousehold(await loadByProject('households', projectId), unitId);
  if (!h) throw new Error(`戶別資料總表沒有 ${unitId}`);
  return h;
}

// ───────── 新增客戶回傳訊息（同總表「新增」，不通知客戶） ─────────

const allFields = (fields, out = []) => {
  for (const f of fields || []) {
    out.push(f);
    for (const o of f.options || []) allFields(o.subFields, out);
    allFields(f.subFields, out);
  }
  return out;
};

function messageData(config, given) {
  const fields = allFields(config.customFields);
  const data = {};
  for (const { name, value } of given || []) {
    const f = fields.find(x => x.id === name || x.label === name);
    if (!f) throw new Error(`「${config.functionName}」沒有欄位「${name}」，可填：${fields.filter(x => x.label).map(x => x.label).join('、')}`);
    if (!f.options?.length) { data[f.id] = value; continue; }
    const pick = v => {
      const option = f.options.find(o => o.value === v || o.label === v);
      if (!option) throw new Error(`「${f.label}」只能是：${f.options.map(o => o.label).join('、')}`);
      return option.value;
    };
    data[f.id] = f.type === 'checkbox' ? String(value).split(/[,，、]/).map(v => pick(v.trim())) : pick(value);
  }
  const empty = v => v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length);
  const missing = (config.customFields || []).filter(f => f.required && empty(data[f.id])).map(f => f.label);
  if (missing.length) throw new Error(`缺少必填欄位：${missing.join('、')}`);
  return data;
}

const configName = c => c.functionName || c.buttonText || '未命名功能';

const addCustomerMessage = {
  async prepare({ items, projectId, projectName, user, loadFile }) {
    const ctx = await loadContext(projectId, projectName, user);
    if (ctx.level('customerMessages') !== 'edit') throw new Error('您沒有修改「客戶回傳」欄位的權限');
    const configs = (ctx.project.customerMessageConfigs || []).filter(c => c?.id);
    const rows = [];
    for (const [i, item] of items.entries()) {
      const config = item.functionName ? configs.find(c => configName(c) === item.functionName) : configs[0];
      if (!config) throw new Error(configs.length ? `回傳功能只有：${configs.map(configName).join('、')}` : '這個建案沒有設定客戶回傳功能');
      const data = messageData(config, item.fields);
      const files = item.files || [];
      if (files.length && !config.enableFileUpload) throw new Error(`「${configName(config)}」沒有開放附件`);
      const names = (await Promise.all(files.map(loadFile))).map(f => f.name);
      const h = await unitOf(projectId, item.unitId);
      rows.push({
        key: `${h._docId}#${i}`, title: h.unitId, subtitle: configName(config),
        fields: [
          fixed('content', '內容', null, (item.fields || []).map(f => `${f.name}：${f.value}`).join('、') || null),
          fixed('files', '附件', null, names.join('、') || null),
        ],
        data: { docId: h._docId, configId: config.id, functionName: configName(config), values: data, files },
      });
    }
    return { rows, warnings: ['不會通知客戶'] };
  },

  async execute({ rows, projectId, loadFile, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const { docId, configId, functionName, values, files } = row.data;
      const attachments = [];
      for (const id of files) {
        const file = await loadFile(id);
        const path = `customer-messages/${projectId}/${configId}/${Date.now() + Math.floor(Math.random() * 1000)}_${file.name}`;
        const snapshot = await uploadBytes(storageRef(storage, path), file);
        attachments.push({ name: file.name, url: await getDownloadURL(snapshot.ref), path, size: file.size, type: file.type });
      }
      const h = await loadDoc('households', docId);
      if (!h || h.projectId !== projectId) throw new Error('找不到此戶別');
      const message = { id: crypto.randomUUID(), createdAt: Timestamp.now(), configId, functionName, data: values, attachments, status: 'read', createdByAdmin: true };
      assertOk(await updateHouseholdData(docId, { customerMessages: [...(h.customerMessages || []), message] }));
      undo.push({ docId, id: message.id });
      return `${row.title}：新增客戶回傳「${functionName}」`;
    }, { onProgress });
    return { applied, failed, ...(undo.length ? { undo: { messages: undo } } : {}) };
  },

  async undo({ undo }) {
    for (const u of undo.messages) {
      const h = await loadDoc('households', u.docId);
      assertOk(await updateHouseholdData(u.docId, { customerMessages: (h?.customerMessages || []).filter(m => m.id !== u.id) }));
    }
    return { ok: true };
  },
};

// ───────── 未上傳驗屋報告提醒（寄信給預約人） ─────────

async function reminderTarget(project, projectId, h, bookingType) {
  const conditions = project.reportSettings?.uploadReminderConditions || [];
  const hits = (await loadByProject('appointments', projectId))
    .filter(a => a.unitId === h.unitId && (!bookingType || a.bookingType === bookingType) && ['預約中', '已完成'].includes(a.status)
      && a.reportUploaded !== true && conditions.some(c => c.bookingType === a.bookingType && c.methods?.includes(a.inspectionMethod)))
    .sort((a, b) => String(toDay(b.appointmentDate)).localeCompare(String(toDay(a.appointmentDate))));
  if (h.交屋 === true) throw new Error(`${h.unitId} 已交屋，不寄提醒`);
  if (!hits.length) throw new Error(`${h.unitId} 沒有需要提醒的預約（未設提醒條件或報告已上傳）`);
  if (!hits[0].bookerEmail) throw new Error(`${h.unitId} 的預約沒有 Email`);
  return hits[0];
}

const uploadReminder = {
  async prepare({ items, projectId }) {
    const project = await loadDoc('projects', projectId) || {};
    const template = project.reportSettings?.uploadReminderEmail || {};
    const rows = [];
    for (const item of items) {
      const h = await unitOf(projectId, item.unitId);
      const appointment = await reminderTarget(project, projectId, h, item.bookingType);
      rows.push({
        key: appointment._docId, title: h.unitId, subtitle: `${appointment.bookingType} ${toDay(appointment.appointmentDate) || ''}`,
        fields: [
          fixed('to', '收件人', null, `${appointment.bookerName || ''} ${appointment.bookerEmail}`.trim()),
          card('subject', '主旨', null, item.subject || template.subject || '{projectName} {unitId} 未收到驗屋報告提醒'),
          card('body', '內文', null, item.body || template.body || '<p>您已完成驗屋，但尚未收到您的驗屋報告。</p>', { type: 'textarea' }),
          card('reminder', '提醒事項', null, item.reminder ?? template.reminder ?? '', { type: 'textarea' }),
        ],
        data: { unitId: h.unitId, bookingType: appointment.bookingType },
      });
    }
    return { rows, warnings: [`會寄 Email 給 ${rows.length} 位預約人`], highRisk: true, irreversible: true };
  },

  async execute({ rows, projectId, onProgress }) {
    const send = httpsCallable(functions, 'sendUploadReminderForUnit');
    const { applied, failed } = await runRows(rows, async row => {
      await send({ projectId, unitId: row.data.unitId, bookingType: row.data.bookingType, appointmentId: row.key, subject: afterOf(row, 'subject'), body: afterOf(row, 'body'), reminder: afterOf(row, 'reminder') || '' });
      return `${row.title}：已寄送提醒給 ${afterOf(row, 'to')}`;
    }, { onProgress });
    return { applied, failed };
  },
};

// ───────── 個人欄位（只影響自己的畫面） ─────────

async function savePrefs(userKey, key, prefs) {
  assertOk(await saveUserPreferencesToBackend(userKey, { [key]: prefs }));
  // 畫面上的偏好同步更新；不在瀏覽器畫面時沒有 store
  try {
    const store = useUserStore();
    if (store.user) store.user.preferences = { ...store.user.preferences, [key]: prefs };
  } catch { /* 沒有 pinia */ }
}
const loadPrefs = async (userKey, key) => parseColumnPrefs((await loadDoc('users', userKey))?.preferences?.[key]);

const columnPrefs = {
  async prepare({ items, projectId, projectName, user }) {
    const ctx = await loadContext(projectId, projectName, user);
    const columns = columnList(ctx).filter(c => ctx.level(c.key) !== 'hidden').map(c => ({ key: c.key, label: c.label, defaultPinned: null }));
    const keyOf = name => {
      const col = columns.find(c => c.label === String(name).trim() || c.key === name);
      if (!col) throw new Error(`沒有「${name}」這個欄位`);
      return col.key;
    };
    const names = keys => keys.map(k => columns.find(c => c.key === k)?.label || k).join('、') || null;
    const before = await loadPrefs(user.key, prefsKey(projectId));
    let state = buildColumnState(columns, items.some(i => i.reset) ? null : before);
    for (const item of items) {
      const set = (list, patch) => { for (const name of list || []) Object.assign(state.find(s => s.colId === keyOf(name)), patch); };
      set(item.hide, { hide: true });
      set(item.show, { hide: false });
      set(item.pinLeft, { pinned: 'left' });
      set(item.pinRight, { pinned: 'right' });
      set(item.unpin, { pinned: null });
      if (item.order?.length) {
        const first = item.order.map(keyOf);
        state = [...first.map(k => state.find(s => s.colId === k)), ...state.filter(s => !first.includes(s.colId))];
      }
    }
    const after = extractColumnPrefs(state, columns);
    const summary = p => [
      p?.hidden?.length ? `隱藏：${names(p.hidden)}` : '',
      Object.entries(p?.pinned || {}).filter(([, v]) => v).length ? `凍結：${names(Object.keys(p.pinned).filter(k => p.pinned[k]))}` : '',
      p?.order?.length ? '自訂順序' : '',
    ].filter(Boolean).join('；') || '預設';
    return { rows: [{ key: prefsKey(projectId), title: '我的總表欄位', fields: [fixed('prefs', '欄位設定', summary(before), summary(after))], data: { before, after } }] };
  },

  async execute({ rows, user }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      await savePrefs(user.key, row.key, row.data.after);
      undo.push({ key: row.key, before: row.data.before });
      return '已更新我的總表欄位（重新開啟總表生效）';
    });
    return { applied, failed, ...(undo.length ? { undo: { prefs: undo } } : {}) };
  },

  async undo({ undo, user }) {
    for (const u of undo.prefs) await savePrefs(user.key, u.key, u.before);
    return { ok: true };
  },
};

// ───────── 自訂欄位排序 ─────────

const orderedDefs = async projectId => (await loadByProject('projectFieldDefinitions', projectId))
  .filter(d => d.collectionName === 'households').sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
const reorder = (projectId, ids) => manageFieldDefinition({ action: 'reorder', projectId, collectionName: 'households', ids });

const fieldOrder = {
  async prepare({ items, projectId }) {
    const defs = await orderedDefs(projectId);
    const first = items.flatMap(i => i.names).map(name => {
      const def = defs.find(d => d.fieldName === name);
      if (!def) throw new Error(`沒有「${name}」這個自訂欄位`);
      return def;
    });
    const next = [...new Set([...first, ...defs])];
    const text = list => list.map(d => d.fieldName).join('、');
    return { rows: [{ key: 'order', title: '自訂欄位排序', fields: [fixed('order', '順序', text(defs), text(next))], data: { before: defs.map(d => d._docId), after: next.map(d => d._docId) } }] };
  },

  async execute({ rows, projectId }) {
    let undo;
    const { applied, failed } = await runRows(rows, async row => {
      const current = (await orderedDefs(projectId)).map(d => d._docId);
      if (JSON.stringify(current) !== JSON.stringify(row.data.before)) throw new Error('欄位清單已被其他人修改');
      await reorder(projectId, row.data.after);
      undo = { ids: row.data.before };
      return '已調整自訂欄位順序';
    });
    return { applied, failed, ...(undo ? { undo } : {}) };
  },

  async undo({ undo, projectId }) {
    await reorder(projectId, undo.ids);
    return { ok: true };
  },
};

// ───────── 專案設定（控管表、報告模板） ─────────

const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort()) : x));
const withoutMeta = v => { const { updatedAt, updatedBy, ...rest } = v || {}; return rest; };
const saveProject = async (projectId, data) => assertOk(await updateProjectSettings(projectId, data));

const handoverBoard = {
  async prepare({ items, projectId }) {
    const project = await loadDoc('projects', projectId) || {};
    const defs = await orderedDefs(projectId);
    const menu = bookingMenuTitles(project);
    const saved = withoutMeta(project.handoverBoard);
    let stages = saved.stages || null;
    let colors = { ...(saved.colors || {}) };
    let extraStats = resolveExtraStats(saved);
    const current = () => resolveStages(project, { stages });
    const extras = extraStatOptions(defs);
    for (const item of items) {
      if (item.reset) { stages = null; colors = {}; extraStats = ['appropriationDate']; }
      if (item.stages) {
        const unknown = item.stages.filter(t => !menu.includes(t));
        if (unknown.length) throw new Error(`沒有預約項目：${unknown.join('、')}；可選：${menu.join('、')}`);
        stages = JSON.stringify(item.stages) === JSON.stringify(defaultStageTitles(menu)) ? null : item.stages;
      }
      for (const { status, color } of item.colors || []) {
        const list = buildStatusList(current());
        const hit = list.find(s => s.label === status);
        if (!hit) throw new Error(`狀態只有：${list.map(s => s.label).join('、')}`);
        const hex = normalizeHex(color);
        if (!hex) throw new Error(`顏色「${color}」請用 #RRGGBB`);
        colors[hit.key] = hex;
      }
      if (item.extraStats) {
        extraStats = item.extraStats.map(name => {
          const hit = extras.find(o => o.label === name || o.key === name);
          if (!hit) throw new Error(`附加統計只有：${extras.map(o => o.label).join('、')}`);
          return hit.key;
        });
      }
    }
    const after = { stages, colors, extraStats };
    const describe = s => {
      const list = buildStatusList(resolveStages(project, s));
      return {
        stages: resolveStages(project, s).map(x => x.label).join('、'),
        colors: Object.entries(s.colors || {}).map(([k, v]) => `${list.find(x => x.key === k)?.label || k} ${v}`).join('、') || '預設',
        extraStats: resolveExtraStats(s).map(k => extras.find(o => o.key === k)?.label || k).join('、') || null,
      };
    };
    const [b, a] = [describe(saved), describe(after)];
    const fields = [['stages', '進度項目'], ['colors', '顏色'], ['extraStats', '附加統計']].filter(([k]) => b[k] !== a[k]).map(([k, label]) => fixed(k, label, b[k], a[k]));
    if (!fields.length) throw new Error('設定與目前相同');
    return { rows: [{ key: 'handoverBoard', title: '交屋控管表設定', fields, data: { before: saved, after } }], warnings: ['建案所有人看到的控管表都會改變'] };
  },

  async execute({ rows, projectId, user }) {
    let undo;
    const { applied, failed } = await runRows(rows, async row => {
      const project = await loadDoc('projects', projectId) || {};
      if (stable(withoutMeta(project.handoverBoard)) !== stable(row.data.before)) throw new Error('設定已被其他人修改');
      await saveProject(projectId, { handoverBoard: { ...row.data.after, updatedAt: new Date(), updatedBy: user.name } });
      undo = row.data;
      return '已更新交屋控管表設定';
    });
    return { applied, failed, ...(undo ? { undo } : {}) };
  },

  async undo({ undo, projectId, user }) {
    const project = await loadDoc('projects', projectId) || {};
    if (stable(withoutMeta(project.handoverBoard)) !== stable(undo.after)) return { ok: false, message: '設定之後已被修改，沒有復原' };
    await saveProject(projectId, { handoverBoard: { ...undo.before, updatedAt: new Date(), updatedBy: user.name } });
    return { ok: true };
  },
};

// 參數 → [區段, 鍵, 標題, 類型]
const TEMPLATE_PARAMS = {
  coverTitle: ['cover', 'title', '封面標題'], showProjectInfo: ['cover', 'showProjectInfo', '顯示建案資訊', 'boolean'],
  showDisclaimer: ['cover', 'showDisclaimer', '顯示聲明', 'boolean'], disclaimer: ['cover', 'disclaimer', '聲明文字', 'textarea'],
  showSignature: ['cover', 'showSignature', '顯示簽名欄', 'boolean'], signatureLabel: ['cover', 'signatureLabel', '簽名欄標籤'],
  showDate: ['cover', 'showDate', '顯示日期', 'boolean'], dateLabel: ['cover', 'dateLabel', '日期標籤'],
  headerNote: ['detail', 'headerNote', '內頁頁首', 'textarea'], footerNote: ['detail', 'footerNote', '內頁頁尾', 'textarea'],
  showInspectorName: ['detail', 'showInspectorName', '顯示驗屋人員', 'boolean'], showPhotos: ['detail', 'showPhotos', '顯示照片', 'boolean'],
  maxPhotosPerRecord: ['detail', 'maxPhotosPerRecord', '每筆照片數', 'number'],
  emailSubject: ['email', 'subject', '信件主旨'], emailBody: ['email', 'bodyHtml', '信件內文', 'textarea'],
  showDriveButton: ['email', 'showDriveButton', '顯示查看按鈕', 'boolean'], buttonText: ['email', 'buttonText', '按鈕文字'], footerText: ['email', 'footerText', '信件頁尾'],
  attachmentsEnabled: ['emailAttachments', 'enabled', '寄送固定附件', 'boolean'],
};
const loadTemplate = async projectId => mergeReportTemplate((await getProjectSettings(projectId))?.inspectionPdfTemplate);

const reportTemplate = {
  async prepare({ items, projectId, loadFile }) {
    const template = await loadTemplate(projectId);
    const item = Object.assign({}, ...items);
    const fields = Object.entries(TEMPLATE_PARAMS).filter(([p]) => item[p] !== undefined)
      .map(([p, [section, key, label, type = 'text']]) => card(p, label, template[section][key] ?? null, item[p], { type }));
    const infoFields = [];
    for (const change of item.infoFields || []) {
      const f = template.cover.infoFields.find(x => x.label === change.label);
      if (!f) throw new Error(`封面欄位只有：${template.cover.infoFields.map(x => x.label).join('、')}`);
      const next = { label: change.newLabel || f.label, enabled: change.enabled ?? f.enabled };
      infoFields.push({ variable: f.variable, ...next });
      const text = v => `${v.label}（${v.enabled ? '顯示' : '隱藏'}）`;
      fields.push(fixed(`info:${f.variable}`, `封面欄位 ${f.label}`, text(f), text(next)));
    }
    const names = template.emailAttachments.files.map(f => f.name);
    const remove = item.removeAttachments || [];
    for (const n of remove) if (!names.includes(n)) throw new Error(`沒有附件「${n}」`);
    const add = item.addAttachments || [];
    const added = (await Promise.all(add.map(loadFile))).map(f => f.name);
    if (add.length || remove.length) fields.push(fixed('attachments', '附件', names.join('、') || null, [...names.filter(n => !remove.includes(n)), ...added].join('、') || null));
    if (!fields.length) throw new Error('沒有要修改的內容');
    return {
      rows: [{ key: 'template', title: '驗屋報告模板', fields, data: { infoFields, add, remove } }],
      warnings: ['之後產製的報告與寄給客戶的信件會使用新內容', ...(remove.length ? ['移除的附件檔案會刪除'] : [])],
      ...(remove.length || add.length ? { irreversible: true } : {}),
    };
  },

  async execute({ rows, projectId, loadFile }) {
    let undo;
    const { applied, failed } = await runRows(rows, async row => {
      const template = await loadTemplate(projectId);
      const { infoFields, add, remove } = row.data;
      const before = JSON.parse(JSON.stringify(template));
      for (const f of row.fields) {
        const param = TEMPLATE_PARAMS[f.key];
        if (!param) continue;
        const [section, key] = param;
        if ((template[section][key] ?? null) !== f.before) throw new Error(`「${f.label}」已被其他人修改`);
        template[section][key] = f.after ?? '';
      }
      for (const change of infoFields) Object.assign(template.cover.infoFields.find(x => x.variable === change.variable), { label: change.label, enabled: change.enabled });
      for (const id of add) {
        const file = await loadFile(id);
        const res = await uploadAttachmentImage(projectId, file);
        template.emailAttachments.files.push({ name: file.name, size: file.size, url: res.url, path: res.path });
      }
      const removed = template.emailAttachments.files.filter(f => remove.includes(f.name));
      template.emailAttachments.files = template.emailAttachments.files.filter(f => !remove.includes(f.name));
      await saveProject(projectId, { inspectionPdfTemplate: template });
      // 設定存好才刪檔；刪不掉只留下無人使用的檔案
      for (const f of removed) if (f.path) await deleteAttachmentImage(f.path).catch(() => {});
      if (!add.length && !remove.length) undo = { before, after: template };
      return '已儲存驗屋報告模板';
    });
    return { applied, failed, ...(undo ? { undo } : {}) };
  },

  async undo({ undo, projectId }) {
    if (stable(await loadTemplate(projectId)) !== stable(undo.after)) return { ok: false, message: '模板之後已被修改，沒有復原' };
    await saveProject(projectId, { inspectionPdfTemplate: undo.before });
    return { ok: true };
  },
};

// ───────── 驗屋報告資料夾、特殊報告、分享連結 ─────────

async function reportFolders(projectId) {
  const url = (await getProjectSettings(projectId))?.reportSettings?.reportDataFolderUrl;
  const rootFolderId = url?.match(/[-\w]{25,}/)?.[0];
  if (!rootFolderId) throw new Error('建案沒有設定報告資料夾');
  const res = assertOk(await getReportFolderStructure({ rootFolderId }), '讀取報告資料夾失敗');
  return res.files.map(f => f.reportFolder);
}

const annotateFolder = {
  async prepare({ items, projectId }) {
    const folders = await reportFolders(projectId);
    const rows = items.map(item => {
      let hits = folders.filter(f => f.name === item.folderName);
      if (!hits.length) hits = folders.filter(f => f.name.includes(item.folderName));
      if (hits.length !== 1) throw new Error(hits.length ? `請指定資料夾：${hits.slice(0, 10).map(f => f.name).join('、')}` : `沒有符合「${item.folderName}」的報告資料夾`);
      return {
        key: hits[0].id, title: hits[0].name,
        fields: [fixed('mark', '加註', hits[0].name, `${hits[0].name}（${item.mark}）`)],
        data: { mark: item.mark, folder: hits[0] },
      };
    });
    return { rows, warnings: ['雲端硬碟的資料夾會改名', '無法復原'], irreversible: true };
  },

  async execute({ rows, projectId, user }) {
    const applied = []; const failed = [];
    // 同一種加註合成一個背景任務（與頁面相同）
    for (const mark of [...new Set(rows.map(r => r.data.mark))]) {
      const group = rows.filter(r => r.data.mark === mark);
      try {
        const res = await driveProxyTask({ taskType: 'rename', items: group.map(r => r.data.folder), projectId, suffixOptions: { suffix: mark, username: user.name } });
        if (res?.status !== 'pending') throw new Error(res?.message || '無法啟動任務');
        applied.push(...group.map(r => `${r.title}：加註 (${mark}) 處理中`));
      } catch (e) {
        failed.push(...group.map(r => `${r.title}：${e.message}`));
      }
    }
    return { applied, failed };
  },
};

async function base64(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

function uploadConfig(projectId) {
  const config = projectUploadConfig[projectId];
  if (!config) throw new Error('這個建案沒有設定特殊報告上傳');
  return config;
}

const specialReport = {
  async prepare({ items, projectId, user, loadFile }) {
    const config = uploadConfig(projectId);
    const email = items.find(i => i.email)?.email || (await loadDoc('users', user.key))?.email;
    if (!email || !/.+@.+\..+/.test(email)) throw new Error('請提供接收上傳紀錄的 Email');
    const units = new Set(config.unitIdList);
    const rows = [];
    for (const item of items) {
      const file = await loadFile(item.file);
      const unit = file.name.replace(/\.pdf$/i, '');
      if (file.type !== 'application/pdf') throw new Error(`${file.name} 不是 PDF`);
      if (!units.has(unit)) throw new Error(`${file.name} 的檔名與戶別不符（大小寫需相同${[...units].find(u => looseUnitKey(u) === looseUnitKey(unit)) ? `，例如 ${[...units].find(u => looseUnitKey(u) === looseUnitKey(unit))}.pdf` : ''}）`);
      rows.push({ key: item.file, title: unit, fields: [fixed('file', '檔案', null, file.name), card('email', '紀錄寄至', null, email)], data: {} });
    }
    return { rows, warnings: ['報告會上傳到雲端硬碟並寄出上傳紀錄信'], highRisk: true, irreversible: true };
  },

  async execute({ rows, projectId, loadFile }) {
    const config = uploadConfig(projectId);
    const email = String(afterOf(rows[0], 'email') || '').trim();
    if (!/.+@.+\..+/.test(email)) return { applied: [], failed: ['Email 格式不正確'] };
    const files = [];
    for (const row of rows) {
      const file = await loadFile(row.key);
      files.push({ name: file.name, base64: await base64(file) });
    }
    const res = await triggerSpecialReportUpload({
      projectId, email, files, mismatchedFiles: [], projectName: config.projectName, senderName: config.senderName, driveUrlMap: config.driveUrlMap,
    });
    if (res?.status !== 'success') return { applied: [], failed: rows.map(r => `${r.title}：${res?.message || '上傳失敗'}`) };
    return { applied: rows.map(r => `${r.title}：已上傳驗屋報告`), failed: [] };
  },
};

const shareLink = {
  async prepare({ items }) {
    return {
      rows: items.map(i => ({ key: i.unitId, title: i.unitId, fields: [fixed('link', '客戶驗屋報告連結', null, '產生（90 天有效）')] })),
      warnings: ['拿到連結的人都能查看該戶驗屋紀錄'], irreversible: true,
    };
  },
  async execute({ rows, projectId }) {
    const { applied, failed } = await runRows(rows, async row => {
      const res = assertOk(await generateShareableUrl({ projectId, unitId: row.key }), '產生連結失敗');
      return `${row.title}：${res.shareUrl}`;
    });
    return { applied, failed };
  },
};

export default {
  'inspection.add_customer_message': addCustomerMessage,
  'inspection.send_upload_reminder': uploadReminder,
  'inspection.column_prefs': columnPrefs,
  'inspection.custom_field_order': fieldOrder,
  'inspection.handover_board': handoverBoard,
  'inspection.report_template': reportTemplate,
  'inspection.annotate_report_folder': annotateFolder,
  'inspection.upload_special_report': specialReport,
  'inspection.share_link': shareLink,
};
