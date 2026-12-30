// 表單欄位、客戶回傳、附件、LOGO、上傳頁、事件顏色、透視方案、通知與同步
import {
  updateProjectSettings, inspectionCalendarApiRouter,
  getNotificationRecipients, triggerNotDownloadedReportReminder, syncHouseholdsToSheet, syncAppointmentsToSheet, syncToGoogleSheet,
} from '@/api';
import { runRows, sameValue } from '@/aiAvatar/registry';
import { BOOKING_FIELD_LABEL_GROUPS, ensureFieldLabelsShape, getDefaultLabel } from '@/utils/bookingFieldLabels';
import { attachmentState, nameError, splitName, uniqueName } from '@/utils/bookingAttachments';
import { deleteBookingAttachment, editBookingAttachment, uploadBookingAttachments } from '@/services/bookingAttachmentService';
import { createPivotPresetService, normalizePresetName } from '@/services/pivotPresetService';
import { field, getField, after, changed, clone, listBy, readProject, findItem, activeMethods } from './shared';
import { stable, toHtml } from './rules';

const must = (res, fallback = '儲存失敗') => {
  if (res?.status !== 'success') throw new Error(res?.message || fallback);
  return res;
};
const report = problems => (problems.length ? { ok: false, message: problems.join('；') } : { ok: true });
const uid = () => globalThis.crypto.randomUUID();
const save = async (projectId, data) => must(await updateProjectSettings(projectId, data));

// ---- 表單欄位（預約方式額外欄位、客戶回傳） ----
const CHOICE = ['radio', 'checkbox'];
function buildFields(specs, existing = []) {
  return specs.map(spec => {
    const old = existing.find(f => f.label === spec.label && f.type === spec.type);
    const next = old ? clone(old) : { id: uid(), type: spec.type, label: spec.label, required: false, ...(spec.type === 'link' ? { url: '' } : {}) };
    for (const key of ['required', 'placeholder', 'content', 'url']) if (spec[key] !== undefined) next[key] = spec[key];
    if (CHOICE.includes(spec.type)) {
      const labels = spec.options || (next.options || []).map(o => o.label);
      if (!labels.length) throw new Error(`「${spec.label}」要有選項`);
      next.options = labels.map(label => (old?.options || []).find(o => o.label === label) || { id: uid(), label, value: label, subFields: [] });
    }
    return next;
  });
}
const fieldsText = list => (list || []).filter(f => !f.deleted).map(f => `${f.label}（${f.type}${f.required ? '、必填' : ''}${f.options?.length ? `：${f.options.map(o => o.label).join('/')}` : ''}）`).join('\n');

const customFields = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    const rows = items.map(item => {
      const method = activeMethods(findItem(project, item.bookingType)).find(m => m.title === item.method);
      const title = `${item.bookingType}／${item.method}`;
      if (!method) return { key: title, title, fields: [], blocked: '沒有這個預約方式' };
      const next = buildFields(item.fields, method.customFields);
      return {
        key: title, title, blocked: stable(next) === stable(method.customFields || []) ? '沒有變更' : undefined,
        fields: [field('customFields', '額外欄位', fieldsText(method.customFields), fieldsText(next), 'textarea', { editable: false })],
        data: { bookingType: item.bookingType, method: item.method, before: method.customFields || [], after: next },
      };
    });
    return { rows, warnings: ['客戶預約頁立即生效'] };
  },
  async execute({ rows, projectId, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      await writeCustomFields(projectId, row.data, row.data.before, row.data.after);
      undo.push({ ...row.data });
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },
  async undo({ undo, projectId }) {
    const problems = [];
    for (const x of undo.items) {
      try { await writeCustomFields(projectId, x, x.after, x.before); } catch (e) { problems.push(`${x.method}：${e.message}`); }
    }
    return report(problems);
  },
};
async function writeCustomFields(projectId, { bookingType, method }, expected, value) {
  const menu = clone((await readProject(projectId)).bookingMenu || []);
  const target = activeMethods(menu.find(i => i.title === bookingType && !i.deleted)).find(m => m.title === method);
  if (!target || stable(target.customFields || []) !== stable(expected)) throw new Error('欄位已被其他人修改');
  target.customFields = value;
  await save(projectId, { bookingMenu: menu });
}

// ---- 客戶回傳功能 ----
const CONFIG_KEYS = [
  ['buttonText', '按鈕文字', 'text'], ['dialogTitle', '視窗標題', 'text'], ['enableBuildingSelect', '棟別選單', 'boolean'],
  ['enableUnitSelect', '戶別選單', 'boolean'], ['enableIdVerification', '身分證驗證', 'boolean'], ['enableFileUpload', '附件上傳', 'boolean'],
];
const newConfig = () => ({ id: uid(), functionName: '', buttonText: '回傳資訊', dialogTitle: '填寫資訊', enableBuildingSelect: true, enableUnitSelect: true, enableIdVerification: true, enableFileUpload: false, customFields: [] });
const configsOf = async projectId => (await readProject(projectId)).customerMessageConfigs || [];
async function writeConfig(projectId, id, expected, value, index) {
  const list = [...await configsOf(projectId)];
  const at = list.findIndex(c => c.id === id);
  if (stable(at < 0 ? null : list[at]) !== stable(expected)) throw new Error('設定已被其他人修改');
  if (!value) list.splice(at, 1);
  else if (at < 0) list.splice(index ?? list.length, 0, value);
  else list[at] = value;
  await save(projectId, { customerMessageConfigs: list });
}

const customerMessage = {
  async prepare({ items, projectId }) {
    const list = await configsOf(projectId);
    const warnings = ['客戶預約頁立即生效'];
    const rows = items.map((item, i) => {
      const isNew = item.action === '新增';
      const current = list.find(c => c.functionName === item.functionName);
      const title = `${item.action} ${item.functionName}`;
      if (isNew ? current : !current) return { key: `${i}`, title, fields: [], blocked: isNew ? '已有同名功能' : '沒有這個功能' };
      let next = null;
      const fields = [];
      if (item.action === '刪除') fields.push(field('deleted', '刪除功能', false, true, 'boolean', { editable: false }));
      else {
        next = isNew ? { ...newConfig(), functionName: item.functionName } : clone(current);
        if (item.newName) next.functionName = item.newName;
        for (const [key] of CONFIG_KEYS) if (item[key] !== undefined) next[key] = item[key];
        if (item.fields) next.customFields = buildFields(item.fields, next.customFields);
        if (isNew || item.newName) fields.push(field('functionName', '功能名稱', current?.functionName, next.functionName, 'text', { editable: false }));
        for (const [key, label, type] of CONFIG_KEYS) if (isNew || item[key] !== undefined) fields.push(field(key, label, current?.[key], next[key], type, { editable: false }));
        if (item.fields) fields.push(field('customFields', '表單欄位', fieldsText(current?.customFields), fieldsText(next.customFields), 'textarea', { editable: false }));
        if (!next.enableIdVerification) warnings.push(`${next.functionName}：沒開身分證驗證，任何人都能替任一戶回傳`);
      }
      return {
        key: `${i}`, title, fields, blocked: next && stable(next) === stable(current) ? '沒有變更' : undefined,
        data: { id: current?.id || next.id, before: current || null, after: next, index: current ? list.indexOf(current) : null },
      };
    });
    return { rows, warnings: [...new Set(warnings)], highRisk: true };
  },
  async execute({ rows, projectId, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      await writeConfig(projectId, row.data.id, row.data.before, row.data.after, row.data.index);
      undo.push({ ...row.data, label: row.title });
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },
  async undo({ undo, projectId }) {
    const problems = [];
    for (const x of [...undo.items].reverse()) {
      try { await writeConfig(projectId, x.id, x.after, x.before, x.index); } catch (e) { problems.push(`${x.label}：${e.message}`); }
    }
    return report(problems);
  },
};

// ---- 欄位標籤 ----
const LABEL_KEYS = BOOKING_FIELD_LABEL_GROUPS.flatMap(g => g.fields.map(f => f.key));
const fieldLabels = {
  async prepare({ items, projectId }) {
    const labels = ensureFieldLabelsShape((await readProject(projectId)).fieldLabels);
    const rows = items.filter(i => LABEL_KEYS.includes(i.field)).map(item => {
      const fields = ['label', 'hint'].filter(k => item[k] !== undefined).map(k => field(k, k === 'label' ? '名稱' : '提示文字', labels[item.field][k], item[k]));
      return { key: item.field, title: getDefaultLabel(item.field), fields, blocked: fields.some(changed) ? undefined : '沒有變更' };
    });
    return { rows, warnings: ['全建案的預約頁立即生效'] };
  },
  async execute({ rows, projectId }) {
    const project = await readProject(projectId);
    const next = ensureFieldLabelsShape(project.fieldLabels);
    const applied = []; const failed = []; const undo = [];
    for (const row of rows) {
      const edits = row.fields.filter(changed);
      if (edits.some(f => !sameValue(next[row.key][f.key], f.before))) { failed.push(`${row.title}：資料已被其他人修改`); continue; }
      const before = { ...next[row.key] };
      for (const f of edits) next[row.key][f.key] = f.after || '';
      undo.push({ key: row.key, before, after: { ...next[row.key] } });
      applied.push(row.title);
    }
    if (undo.length) await save(projectId, { fieldLabels: next });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },
  async undo({ undo, projectId }) {
    const next = ensureFieldLabelsShape((await readProject(projectId)).fieldLabels);
    if (undo.items.some(x => stable(next[x.key]) !== stable(x.after))) return { ok: false, message: '欄位標籤已被更動' };
    for (const x of undo.items) next[x.key] = x.before;
    await save(projectId, { fieldLabels: next });
    return { ok: true };
  },
};

// ---- 附件庫 ----
const attachmentsOf = async projectId => attachmentState(await readProject(projectId));
const libraryOf = async projectId => (await attachmentsOf(projectId)).library;
const usedBy = (state, path) => Object.entries(state.shown).filter(([, paths]) => paths.includes(path)).map(([title]) => title);

// 副檔名以檔案為準；「v1.2」這類名稱的小數點不算副檔名
const withExt = (name, file) => `${String(name || '').trim().replace(/\.(pdf|png|jpe?g|gif|webp|bmp|tiff?|heic)$/i, '')}${splitName(file.name).ext}`;

const uploadAttachment = {
  async prepare({ items, loadFile }) {
    const rows = [];
    for (const item of items) {
      const file = await loadFile(item.file);
      rows.push({ key: String(item.file), title: item.name || file.name, fields: [field('name', '檔名', null, item.name || file.name)], data: { file: item.file } });
    }
    return { rows };
  },
  async execute({ rows, projectId, loadFile, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const file = await loadFile(row.data.file);
      const name = uniqueName((await libraryOf(projectId)).map(f => f.name), String(after(row, 'name') || file.name).trim());
      const { added: [added], failed: [error] } = await uploadBookingAttachments(projectId, [{ file, name }]);
      if (error) throw new Error(error.message);
      undo.push({ path: added.path, name: added.name });
      return `上傳附件 ${added.name}`;
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },
  async undo({ undo, projectId }) {
    const problems = [];
    for (const x of undo.items) {
      if (!(await libraryOf(projectId)).some(f => f.path === x.path)) { problems.push(`${x.name} 已不在附件庫`); continue; }
      await deleteBookingAttachment(projectId, x.path);
    }
    return report(problems);
  },
};

/** 改名、或用對話中上傳的檔案覆蓋；各項目的勾選不變 */
const editAttachment = {
  async prepare({ items, projectId, loadFile }) {
    const state = await attachmentsOf(projectId);
    const rows = [];
    for (const item of items) {
      const target = state.library.find(f => f.name === item.name);
      const file = target && item.file ? await loadFile(item.file) : null;
      const name = target ? withExt(item.newName || target.name, file || target) : '';
      const fields = [field('name', '檔名', target?.name, name), ...(file ? [field('file', '覆蓋檔案', '', file.name, 'text', { editable: false })] : [])];
      const used = usedBy(state, target?.path);
      let blocked;
      if (!target) blocked = '附件庫沒有這個檔案';
      else if (!file && name === target.name) blocked = '沒有要修改的內容';
      else blocked = nameError(state.library, name, target.path) || undefined;
      rows.push({ key: item.name, title: item.name, subtitle: used.length ? `使用中：${used.join('、')}` : '', blocked, fields, data: { path: target?.path, file: file ? item.file : null } });
    }
    const replacing = rows.some(row => row.data.file);
    return { rows, warnings: replacing ? ['客戶預約頁立即更新，被覆蓋的舊檔無法復原'] : ['客戶預約頁立即更新'], highRisk: replacing, irreversible: replacing };
  },
  async execute({ rows, projectId, loadFile, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const library = await libraryOf(projectId);
      const target = library.find(f => f.path === row.data.path);
      if (!target || target.name !== getField(row, 'name').before) throw new Error('附件已被其他人修改');
      const file = row.data.file ? await loadFile(row.data.file) : null;
      const name = withExt(after(row, 'name'), file || target);
      const error = nameError(library, name, target.path);
      if (error) throw new Error(error);
      await editBookingAttachment(projectId, target, { name, file });
      if (!file) undo.push({ from: name, to: target.name });
      return file ? `覆蓋附件 ${name}` : `附件改名 ${name}`;
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },
  async undo({ undo, projectId }) {
    const problems = [];
    for (const x of undo.items) {
      const library = await libraryOf(projectId);
      const target = library.find(f => f.name === x.from);
      if (!target || library.some(f => f.name === x.to)) { problems.push(`${x.from} 已被更動`); continue; }
      await editBookingAttachment(projectId, target, { name: x.to });
    }
    return report(problems);
  },
};

const deleteAttachment = {
  async prepare({ items, projectId }) {
    const state = await attachmentsOf(projectId);
    const rows = items.map(item => {
      const file = state.library.find(f => f.name === item.name);
      const used = usedBy(state, file?.path);
      return {
        key: item.name, title: item.name, subtitle: used.length ? `使用中：${used.join('、')}` : '', blocked: file?.path ? undefined : '附件庫沒有這個檔案',
        fields: [field('deleted', '刪除附件', false, true, 'boolean', { editable: false })], data: { path: file?.path },
      };
    });
    return { rows, warnings: ['刪除後無法復原'], highRisk: true, irreversible: true };
  },
  async execute({ rows, projectId, onProgress }) {
    const { applied, failed } = await runRows(rows, async row => {
      await deleteBookingAttachment(projectId, row.data.path);
      return `刪除附件 ${row.title}`;
    }, { onProgress });
    return { applied, failed };
  },
};

// ---- LOGO（同頁面：以 data URL 存在建案文件） ----
async function dataUrl(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:${file.type};base64,${btoa(binary)}`;
}
const logo = {
  async prepare({ items, projectId, loadFile }) {
    const [item] = items;
    const file = await loadFile(item.file);
    const project = await readProject(projectId);
    const blocked = !file.type.startsWith('image/') ? '請選擇圖片檔案' : file.size > 1024 * 1024 ? '圖片大小請勿超過 1MB' : undefined;
    return { rows: [{ key: projectId, title: '預約頁 LOGO', blocked, fields: [field('logo', 'LOGO', project.logoUrl ? '目前 LOGO' : '', file.name, 'text', { editable: false })], data: { file: item.file } }], warnings: ['客戶預約頁立即更新'] };
  },
  async execute({ rows, projectId, loadFile }) {
    let undo;
    const { applied, failed } = await runRows(rows, async row => {
      const before = (await readProject(projectId)).logoUrl || '';
      const next = await dataUrl(await loadFile(row.data.file));
      await save(projectId, { logoUrl: next });
      undo = { before, after: next };
      return '已更新 LOGO';
    });
    return { applied, failed, undo };
  },
  async undo({ undo, projectId }) {
    if (((await readProject(projectId)).logoUrl || '') !== undo.after) return { ok: false, message: 'LOGO 已被更動' };
    await save(projectId, { logoUrl: undo.before });
    return { ok: true };
  },
};

// ---- 驗屋報告上傳頁、未下載通知排程 ----
const DAYS = { monday: '週一', tuesday: '週二', wednesday: '週三', thursday: '週四', friday: '週五', saturday: '週六', sunday: '週日' };
const INTRO = [
  ['body', '上傳頁說明', 'textarea', ['body']], ['idFieldLabel', '驗證欄位名稱', 'text', ['idFieldLabel']], ['idFieldPlaceholder', '驗證欄位提示', 'text', ['idFieldPlaceholder']],
  ['alertShow', '顯示提示框', 'boolean', ['alert', 'show']], ['alertTitle', '提示框標題', 'text', ['alert', 'title']], ['alertText', '提示框內容', 'textarea', ['alert', 'text']],
  ['alertType', '提示框樣式', 'text', ['alert', 'type']], ['alertColor', '提示框顏色', 'text', ['alert', 'color']],
];
const get = (obj, path) => path.reduce((v, k) => v?.[k], obj);
const scheduleText = s => Object.entries(DAYS).filter(([d]) => s?.[d]?.enabled).map(([d, t]) => `${t} ${s[d].time}`).join('、');

function applyReport(project, item) {
  const intro = clone(project.reportUploadIntro || {});
  const settings = clone(project.reportSettings || {});
  const fields = [];
  for (const [key, label, type, path] of INTRO) {
    if (item[key] === undefined) continue;
    const value = ['body', 'alertText'].includes(key) ? toHtml(item[key]) : item[key];
    fields.push(field(key, label, get(intro, path), value, type, { editable: false }));
    if (path.length > 1) intro[path[0]] = { ...intro[path[0]], [path[1]]: value };
    else intro[path[0]] = value;
  }
  if (item.schedule) {
    const schedule = { ...settings.notDownloadedReminderSchedule };
    for (const s of item.schedule) schedule[s.day] = { time: '10:00', ...schedule[s.day], enabled: s.enabled, ...(s.time ? { time: s.time } : {}) };
    fields.push(field('schedule', '未下載通知排程', scheduleText(settings.notDownloadedReminderSchedule), scheduleText(schedule), 'text', { editable: false }));
    settings.notDownloadedReminderSchedule = schedule;
  }
  if (item.uploadUrl !== undefined) {
    fields.push(field('uploadUrl', '驗屋報告上傳網址', settings.uploadReminderEmail?.uploadUrl, item.uploadUrl, 'text', { editable: false }));
    settings.uploadReminderEmail = { ...settings.uploadReminderEmail, uploadUrl: item.uploadUrl };
  }
  if (item.reportDataFolderUrl !== undefined) {
    fields.push(field('reportDataFolderUrl', '驗屋報告資料夾', settings.reportDataFolderUrl, item.reportDataFolderUrl, 'text', { editable: false }));
    settings.reportDataFolderUrl = item.reportDataFolderUrl;
  }
  return { fields, next: { reportUploadIntro: intro, reportSettings: settings } };
}
const reportState = p => ({ reportUploadIntro: p.reportUploadIntro || {}, reportSettings: p.reportSettings || {} });

const reportPage = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    const { fields } = applyReport(project, items[0]);
    const warnings = items[0].schedule ? ['排程時間到會用 LINE 通知人員'] : [];
    return { rows: [{ key: projectId, title: '驗屋報告上傳設定', fields, blocked: fields.some(changed) ? undefined : '沒有變更', data: { item: items[0], before: reportState(project) } }], warnings };
  },
  async execute({ rows, projectId }) {
    let undo;
    const { applied, failed } = await runRows(rows, async row => {
      const project = await readProject(projectId);
      if (stable(reportState(project)) !== stable(row.data.before)) throw new Error('設定已被其他人修改');
      const { next } = applyReport(project, row.data.item);
      await save(projectId, next);
      undo = { before: row.data.before, after: next };
    });
    return { applied, failed, undo };
  },
  async undo({ undo, projectId }) {
    if (stable(reportState(await readProject(projectId))) !== stable(undo.after)) return { ok: false, message: '設定已被更動' };
    await save(projectId, undo.before);
    return { ok: true };
  },
};

// ---- LINE 通知報告未下載（lineId 不放進卡片資料，執行時重查） ----
const lineRecipients = async projectId => ((await getNotificationRecipients({ projectId })).recipients || []).filter(r => r.hasLineBinding);
const notifyLine = {
  async prepare({ items, projectId }) {
    const list = await lineRecipients(projectId);
    const names = list.map(r => r.name);
    const picked = items[0].names?.length ? items[0].names.filter(n => names.includes(n)) : names;
    return {
      rows: [{ key: projectId, title: 'LINE 通知報告未下載', blocked: picked.length ? undefined : '沒有可通知的人員', fields: [field('names', '通知人員', [], picked, 'multiselect', { options: names })] }],
      warnings: ['按下確認會立即傳 LINE 給勾選的人員'], highRisk: true, irreversible: true,
    };
  },
  async execute({ rows, projectId }) {
    const { applied, failed } = await runRows(rows, async row => {
      const names = after(row, 'names') || [];
      const ids = (await lineRecipients(projectId)).filter(r => names.includes(r.name)).map(r => r.lineId);
      if (!ids.length) throw new Error('沒有可通知的人員');
      const result = await triggerNotDownloadedReportReminder({ projectId, selectedLineIds: ids });
      return result?.message || `已通知 ${ids.length} 人`;
    });
    return { applied, failed };
  },
};

// ---- 事件顏色 ----
const api = async (action, data) => (await inspectionCalendarApiRouter({ action, data })).data;
const SOURCE = { 後台: ['admin', 'adminBorder'], 客戶: ['bookingPage', 'bookingPageBorder'] };
const colorsOf = project => ({
  admin: {}, bookingPage: {}, adminBorder: {}, bookingPageBorder: {}, keywordRules: [], keywordPriority: 'type', ...clone(project.eventColorSettings || {}),
});
const colorText = c => [
  ...Object.entries(SOURCE).flatMap(([label, [fill, border]]) => [...new Set([...Object.keys(c[fill] || {}), ...Object.keys(c[border] || {})])]
    .map(t => `${label}${t} ${[c[fill]?.[t], c[border]?.[t] && `框${c[border][t]}`].filter(Boolean).join(' ')}`)),
  ...(c.keywordRules || []).map(r => `規則 ${(r.conditions || []).map(x => (x.matchMode === 'empty' ? `${x.field}空白` : `${x.field}含${x.keyword}`)).join('且')} ${r.color || ''}${r.borderColor ? ` 框${r.borderColor}` : ''}`),
  `優先：${c.keywordPriority === 'keyword' ? '關鍵字' : '預約項目'}`,
].join('\n');

const eventColors = {
  async prepare({ items, projectId }) {
    const [item] = items;
    const current = colorsOf(await readProject(projectId));
    const next = clone(current);
    for (const t of item.typeColors || []) {
      const [fill, border] = SOURCE[t.source];
      for (const [key, value] of [[fill, t.color], [border, t.borderColor]]) {
        if (value === undefined) continue;
        if (value && !/^#[0-9a-fA-F]{6}$/.test(value)) throw new Error('顏色要用 #RRGGBB');
        next[key] ||= {};
        if (value) next[key][t.bookingType] = value.toUpperCase();
        else delete next[key][t.bookingType];
      }
    }
    if (item.keywordRules) next.keywordRules = item.keywordRules.map(r => ({ conditions: r.conditions.map(c => ({ field: c.field, matchMode: c.matchMode, keyword: c.keyword || '' })), color: r.color || '', borderColor: r.borderColor || '' }));
    if (item.keywordPriority) next.keywordPriority = item.keywordPriority;
    return {
      rows: [{ key: projectId, title: '事件顏色', blocked: stable(next) === stable(current) ? '沒有變更' : undefined, fields: [field('colors', '事件顏色', colorText(current), colorText(next), 'textarea', { editable: false })], data: { before: current, after: next } }],
      warnings: ['全建案的時間表共用'],
    };
  },
  async execute({ rows, projectId, user }) {
    let undo;
    const { applied, failed } = await runRows(rows, async row => {
      if (stable(colorsOf(await readProject(projectId))) !== stable(row.data.before)) throw new Error('顏色已被其他人修改');
      await api('saveEventColorSettings', { projectId, userKey: user.key, eventColorSettings: row.data.after });
      undo = { before: row.data.before, after: colorsOf(await readProject(projectId)) };
      return '已更新事件顏色';
    });
    return { applied, failed, undo };
  },
  async undo({ undo, projectId, user }) {
    if (stable(colorsOf(await readProject(projectId))) !== stable(undo.after)) return { ok: false, message: '顏色已被更動' };
    await api('saveEventColorSettings', { projectId, userKey: user.key, eventColorSettings: undo.before });
    return { ok: true };
  },
};

// ---- 透視方案 ----
const presets = createPivotPresetService('inspectionPivotPresets');
const presetsOf = projectId => listBy('inspectionPivotPresets', ['projectId', '==', projectId]);
const pivotPreset = {
  async prepare({ items, projectId }) {
    const list = await presetsOf(projectId);
    let irreversible = false;
    const rows = items.map(item => {
      const preset = list.find(p => p.name === item.name);
      const next = normalizePresetName(item.newName);
      let blocked = preset ? '' : '沒有這個方案';
      const remove = item.action === '刪除';
      if (preset && !remove && (!next || list.some(p => p.id !== preset.id && p.name === next))) blocked = next ? '已有同名方案' : '缺少新名稱';
      if (preset && remove) irreversible = true;
      return {
        key: preset?.id || item.name, title: item.name, blocked: blocked || undefined,
        fields: remove ? [field('deleted', '刪除方案', false, true, 'boolean', { editable: false })] : [field('name', '方案名稱', preset?.name, next)],
      };
    });
    return { rows, warnings: irreversible ? ['刪除後全建案都看不到，無法復原'] : [], irreversible };
  },
  async execute({ rows, projectId, user, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const preset = (await presetsOf(projectId)).find(p => p.id === row.key);
      if (!preset || preset.name !== row.title) throw new Error('方案已被其他人修改');
      if (getField(row, 'deleted')) {
        await presets.deletePivotPreset(row.key);
        return `刪除方案 ${row.title}`;
      }
      const name = normalizePresetName(after(row, 'name'));
      await presets.updatePivotPreset(row.key, { name }, user);
      undo.push({ id: row.key, before: row.title, after: name });
      return `方案 ${row.title} → ${name}`;
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },
  async undo({ undo, projectId, user }) {
    const problems = [];
    for (const x of undo.items) {
      if ((await presetsOf(projectId)).find(p => p.id === x.id)?.name !== x.after) { problems.push(`${x.after} 已被更動`); continue; }
      await presets.updatePivotPreset(x.id, { name: x.before }, user);
    }
    return report(problems);
  },
};

// ---- Google 試算表同步 ----
const sheetOf = (project, target) => (target === '預約資料'
  ? [project.appointmentsSheetId, project.appointmentsSheetTabName]
  : [project.googleSheetId, project.googleSheetTabName]);
const syncSheet = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    const rows = items.map(item => {
      const [sheetId, tab] = sheetOf(project, item.target);
      let blocked = sheetId && tab ? '' : '尚未設定 Sheet ID 與工作表';
      if (!blocked && item.target === '期間預約' && !(item.dateFrom && item.dateTo && item.dateFrom <= item.dateTo)) blocked = '要給正確的起訖日';
      const range = item.target === '期間預約' ? ` ${item.dateFrom} ～ ${item.dateTo}` : '';
      return { key: item.target, title: `同步${item.target}${range}`, blocked: blocked || undefined, fields: [field('tab', '寫入工作表', null, tab || '', 'text', { editable: false })], data: { item } };
    });
    return { rows, warnings: ['會覆蓋試算表上的資料'], highRisk: true, irreversible: true };
  },
  async execute({ rows, projectId, onProgress }) {
    const { applied, failed } = await runRows(rows, async row => {
      const { item } = row.data;
      const [spreadsheetId, sheetName] = sheetOf(await readProject(projectId), item.target);
      if (sheetName !== after(row, 'tab')) throw new Error('試算表設定已變更');
      // 期間預約與頁面的日期選擇器相同：以台灣時間當天 0 點送出
      const at = d => new Date(`${d}T00:00:00+08:00`);
      const result = item.target === '期間預約'
        ? await syncToGoogleSheet(projectId, at(item.dateFrom), at(item.dateTo))
        : await (item.target === '戶別資料' ? syncHouseholdsToSheet : syncAppointmentsToSheet)({ projectId, spreadsheetId, sheetName });
      return `${row.title}：${result?.message || '已同步'}${result?.count !== undefined ? `（${result.count} 筆）` : ''}`;
    }, { onProgress });
    return { applied, failed };
  },
};

export default {
  'booking.set_custom_fields': customFields,
  'booking.customer_message': customerMessage,
  'booking.update_field_labels': fieldLabels,
  'booking.upload_attachment': uploadAttachment,
  'booking.edit_attachment': editAttachment,
  'booking.delete_attachment': deleteAttachment,
  'booking.set_logo': logo,
  'booking.update_report_page': reportPage,
  'booking.notify_report_line': notifyLine,
  'booking.update_event_colors': eventColors,
  'booking.pivot_preset': pivotPreset,
  'booking.sync_sheet': syncSheet,
};
