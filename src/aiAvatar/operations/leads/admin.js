// 永久刪除、批次匯入、建案歸屬、各項設定
import { mergeWith } from 'lodash-es';
import {
  batchImportCustomers, softDeleteCustomer, hardDeleteCustomer, updateLinkedProjects, fetchCustomerSettings, saveCustomerSettings,
  uploadAttachmentImage, deleteAttachmentImage, listGoogleSheets, syncBoundSheetNow, syncCustomFormSubmissionsToSheet,
} from '@/api';
import { buildCustomerImportPayloads } from '@/services/leads/customerImport';
import { DEFAULT_SETTINGS } from '@/services/leads/customerSettingsDefaults';
import { purgeLead } from '@/services/leads/leadTrash';
import { purgeFormResponse, updateFormResponse, updateFormSettings } from '@/services/leads/formResponses';
import { buildIdToLabelMap, extractTopLevelFieldIds, buildResponsePayload } from '@/services/leads/formFields';
import { SHEET_FIELDS, saveSheetBinding, setSheetAutoSync } from '@/services/leads/sheetSync';
import { useReservationStore } from '@/store/reservationStore';
import { createPinia, getActivePinia, setActivePinia } from 'pinia';
import { runRows, sameValue } from '../../registry.js';
import {
  me, loadStaff, leadFinder, guestFinder, readDoc, listWhere, toMillis, field, info, afterOf, joined, split, salesNamesOf, STALE,
} from './common.js';

const SALES_SYSTEM = '銷控系統';
const requireSystem = (self, projectId, system) => {
  if (!self.systems(projectId).includes(system)) throw new Error(`需要「${system}」權限`);
};
const requireAdmin = self => { if (!self.admin) throw new Error('只有系統管理員可以執行'); };

// ---------------------------------------------------------------- 永久刪除
export const purgeLeadOp = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    if (!self.manage(projectId)) throw new Error('只有櫃台可以永久刪除名單');
    const find = leadFinder(projectId, self);
    const rows = [];
    for (const item of items) {
      const l = await find(item.lead, { deleted: true });
      rows.push({ key: l.id, title: `${l.name || '未填姓名'} ${l.phone || ''}`, subtitle: l.assignedName || '未指派', fields: [info('state', '處理', '永久刪除')] });
    }
    return { rows, warnings: ['永久刪除後無法復原'], irreversible: true };
  },
  async execute({ rows }) {
    const result = await runRows(rows, async row => {
      if (!(await readDoc('leads', row.key))?.isDeleted) throw new Error(STALE);
      await purgeLead(row.key);
    });
    return { applied: result.applied, failed: result.failed };
  },
};

export const purgeCustomer = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    if (!self.counter(projectId)) throw new Error('只有櫃台可以永久刪除客戶');
    const find = guestFinder(projectId, self);
    const rows = [];
    for (const item of items) {
      const g = await find(item.customer);
      rows.push({
        key: g.id, title: `${g.latestName} ${g.phone}`, subtitle: joined(salesNamesOf(g)),
        blocked: g.deletedSales?.length ? undefined : '客戶尚未刪除（隱藏），請先執行刪除客戶',
        fields: [info('state', '處理', '永久刪除整份資料'), info('logs', '洽談紀錄', `${(g.interactionLogs || []).length} 筆`)],
      });
    }
    return { rows, warnings: ['所有銷售的紀錄一併刪除，無法復原'], irreversible: true };
  },
  async execute({ rows, projectId, user }) {
    const result = await runRows(rows, row => hardDeleteCustomer(projectId, row.key, row.key, user.key));
    return { applied: result.applied, failed: result.failed };
  },
};

export const purgeResponse = {
  async prepare({ items, projectId, user }) {
    requireSystem(await me(user), projectId, SALES_SYSTEM);
    const rows = [];
    for (const item of items) {
      const r = await findResponse(projectId, item.responseId);
      if (!r.isDeleted) throw new Error('只能永久刪除「刪除紀錄」裡的回覆');
      rows.push({ key: r.id, title: `${r.unitId || '未指定戶別'} ${r.id}`, fields: [info('state', '處理', '永久刪除')] });
    }
    return { rows, warnings: ['永久刪除後無法復原'], irreversible: true };
  },
  async execute({ rows, projectId }) {
    const result = await runRows(rows, async row => {
      if (!(await findResponse(projectId, row.key)).isDeleted) throw new Error(STALE);
      await purgeFormResponse(row.key);
    });
    return { applied: result.applied, failed: result.failed };
  },
};

// ---------------------------------------------------------------- 客戶批次匯入
const IMPORT_COLUMNS = {
  name: '姓名', otherPhones: '其他聯絡人', salesName: '銷售人員', salesPhone: '銷售人員PHONE', createdAt: '建立時間', rating: '等級',
  city: '居住城市', district: '居住區域', address: '居住詳細地址', budget: '購屋預算', motive: '購屋動機', rooms: '房型需求', sizes: '坪數需求',
  media: '從何得知本建案', occupation: '職業', company: '任職公司', linkedProjects: '關聯建案',
};
const LOG_COLUMNS = {
  date: '洽談日期', type: '互動類型', content: '詳細內容', recorder: '記錄人員', recorderPhone: '記錄人員電話',
  rating: '當下等級', visitors: '訪客數', noPurchaseReason: '未買原因', keyTags: '重點標籤',
};
const toSheetRow = (item, columns) => Object.fromEntries(Object.entries(columns).filter(([k]) => item[k]).map(([k, header]) => [header, item[k]]));

export const importCustomers = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    requireAdmin(self);
    const staff = await loadStaff(projectId);
    const guests = await listWhere('vipGuests', ['allProjectIds', 'array-contains', projectId]);
    const seen = new Set();
    const rows = items.map((item, i) => {
      const phone = String(item.phone || '').trim();
      const old = guests.find(g => g.phone === phone);
      const action = item.duplicateAction || '保留舊資料';
      const salesPhone = item.salesPhone || staff.find(s => s.name === item.salesName)?.id || '';
      const sheet = { ...toSheetRow({ ...item, salesPhone }, IMPORT_COLUMNS), '電話(主鍵)': phone };
      const logs = (item.logs || []).map(l => ({ ...toSheetRow(l, LOG_COLUMNS), '客戶電話(關聯)': phone }));
      let blocked;
      if (!phone) blocked = '缺少電話';
      else if (seen.has(phone)) blocked = '檔案內電話重複';
      else if (old && action !== '覆蓋') blocked = `電話已存在（${old.latestName}），保留舊資料`;
      seen.add(phone);
      return {
        key: String(i), title: `${item.name || '未填姓名'} ${phone}`, subtitle: old ? `覆蓋 ${old.latestName}` : '新客戶', blocked,
        fields: [
          ...Object.values(IMPORT_COLUMNS).filter(h => sheet[h]).map(h => info(h, h, String(sheet[h]))),
          info('logCount', '洽談紀錄', `${logs.length} 筆`),
        ],
        data: { sheet, logs, overwrite: !!old },
      };
    });
    const overwrite = rows.some(r => !r.blocked && r.data.overwrite);
    return {
      rows,
      warnings: overwrite ? ['覆蓋會以匯入內容取代原有的洽談與提交紀錄，無法復原；復原只會移除新增的客戶'] : ['不會發送通知'],
      highRisk: true, irreversible: overwrite,
    };
  },
  async execute({ rows, projectId, user, onProgress }) {
    requireAdmin(await me(user));
    const logs = rows.flatMap(r => r.data.logs);
    const payloads = buildCustomerImportPayloads(rows.map(r => r.data.sheet), logs, projectId);
    const applied = [];
    const failed = [];
    const created = [];
    for (let i = 0; i < payloads.length; i += 200) {
      const chunk = payloads.slice(i, i + 200);
      const existed = await Promise.all(chunk.map(p => readDoc('vipGuests', p.docId)));
      const ready = chunk.filter((p, j) => {
        const row = rows.find(r => r.data.sheet['電話(主鍵)'] === p.phone);
        if (!existed[j] || row.data.overwrite) return true;
        failed.push(`${row.title}：${STALE}`);
        return false;
      });
      if (!ready.length) continue;
      onProgress?.(`${Math.min(i + 200, payloads.length)} / ${payloads.length}`);
      await batchImportCustomers(projectId, ready, user.key);
      for (const p of ready) {
        applied.push(`匯入 ${p.latestName} ${p.phone}`);
        if (!existed[chunk.indexOf(p)]) created.push({ docId: p.docId, salesName: p.latestSalesName || '匯入復原', title: `${p.latestName} ${p.phone}`, updatedAt: toMillis((await readDoc('vipGuests', p.docId))?.updatedAt) });
      }
    }
    return { applied, failed, undo: created.length ? { created } : null };
  },
  async undo({ undo, projectId, user }) {
    const skipped = [];
    for (const c of undo.created) {
      const g = await readDoc('vipGuests', c.docId);
      if (!g) continue;
      if (toMillis(g.updatedAt) !== c.updatedAt) { skipped.push(c.title); continue; }
      await softDeleteCustomer(projectId, c.docId, c.salesName, user.key);
      await hardDeleteCustomer(projectId, c.docId, c.docId, user.key);
    }
    return skipped.length ? { ok: false, message: `${skipped.join('、')} 之後有異動，未移除` } : { ok: true, message: '已移除新增的客戶（覆蓋的資料無法還原）' };
  },
};

// ---------------------------------------------------------------- 建案歸屬
function projectChoices(self) {
  return Object.entries(self.permissions)
    .filter(([, p]) => p.systems?.some(s => s === '客資系統-銷售' || s === '客資系統-櫃台'))
    .map(([id, p]) => ({ id, name: p.projectName || id }));
}
const sorted = list => [...(list || [])].sort();

export const updateProjects = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    const choices = projectChoices(self);
    const find = guestFinder(projectId, self);
    const nameOf = id => choices.find(c => c.id === id)?.name || id;
    const idOf = name => {
      const hit = choices.find(c => c.name === name || c.id === name);
      if (!hit) throw new Error(`您沒有建案「${name}」的客資權限；可選：${choices.map(c => c.name).join('、')}`);
      return hit.id;
    };
    const rows = [];
    let mainChanged = false;
    for (const item of items) {
      const g = await find(item.customer);
      const oldMain = g.projectId || projectId;
      const oldLinked = g.linkedProjectIds || [];
      if (!choices.some(c => c.id === oldMain)) throw new Error(`您沒有主歸屬建案「${nameOf(oldMain)}」的客資權限`);
      const newMain = item.mainProject ? idOf(item.mainProject) : oldMain;
      const linked = item.linkedProjects === undefined ? oldLinked
        : (item.linkedProjects === '無' ? [] : split(item.linkedProjects).map(idOf)).filter(id => id !== newMain);
      const fields = [];
      if (newMain !== oldMain) fields.push(field('main', '主歸屬建案', nameOf(oldMain), nameOf(newMain), { editable: false }));
      if (!sameValue(sorted(linked), sorted(oldLinked))) fields.push(field('linked', '關聯建案', joined(oldLinked.map(nameOf)), joined(linked.map(nameOf)) || '無', { editable: false }));
      if (!fields.length) throw new Error('建案歸屬沒有變動');
      mainChanged ||= newMain !== oldMain;
      rows.push({ key: g.id, title: `${g.latestName} ${g.phone}`, fields, data: { oldMain, newMain, oldLinked, linked } });
    }
    return { rows, warnings: [...(mainChanged ? ['原主建案會改為關聯建案'] : []), '目標建案有同電話客戶時會自動合併，合併後無法復原'] };
  },
  async execute({ rows, user }) {
    const done = [];
    const result = await runRows(rows, async row => {
      const { oldMain, newMain, oldLinked, linked } = row.data;
      const g = await readDoc('vipGuests', row.key);
      if (!g || (g.projectId || oldMain) !== oldMain || !sameValue(sorted(g.linkedProjectIds), sorted(oldLinked))) throw new Error(STALE);
      const res = await updateLinkedProjects(oldMain, row.key, linked, user.key, newMain !== oldMain ? newMain : null);
      if (res?.mergedDocs?.length) return `${row.title}：已變更，合併 ${res.mergedDocs.length} 筆重複資料（無法復原）`;
      const after = await readDoc('vipGuests', row.key);
      done.push({ docId: row.key, title: row.title, oldMain, newMain, oldLinked, after: sorted(after.linkedProjectIds) });
    });
    return { applied: result.applied, failed: result.failed, undo: done.length ? { done } : null };
  },
  async undo({ undo, user }) {
    for (const d of undo.done) {
      const g = await readDoc('vipGuests', d.docId);
      if (!g || !sameValue(sorted(g.linkedProjectIds), d.after)) return { ok: false, message: `${d.title} 之後又有變更，未復原` };
    }
    for (const d of undo.done) await updateLinkedProjects(d.newMain, d.docId, d.oldLinked, user.key, d.newMain !== d.oldMain ? d.oldMain : null);
    return { ok: true };
  },
};

// ---------------------------------------------------------------- 賞屋預約隱藏銷售
async function salesStore(projectId) {
  if (!getActivePinia()) setActivePinia(createPinia());
  const store = useReservationStore();
  await store.fetchProjectSales(projectId);
  return store;
}
const hiddenOf = async projectId => (await readDoc('projects', projectId))?.viewingSettings?.hiddenSalesIds || [];

export const viewingHiddenSales = {
  async prepare({ items, projectId, projectName, user }) {
    requireSystem(await me(user), projectId, SALES_SYSTEM);
    const store = await salesStore(projectId);
    const current = await hiddenOf(projectId);
    const names = ids => joined(ids.map(id => store.salesList.find(s => s.id === id)?.name || id)) || '無';
    const next = items[0].hidden === '無' ? [] : split(items[0].hidden).map(name => {
      const hit = store.salesList.find(s => s.name === name || s.id === name);
      if (!hit) throw new Error(`本案沒有銷售「${name}」；可選：${store.salesList.map(s => s.name).join('、')}`);
      return hit.id;
    });
    if (sameValue(sorted(current), sorted(next))) throw new Error('隱藏人員沒有變動');
    return { rows: [{ key: projectId, title: `${projectName} 賞屋預約隱藏人員`, fields: [field('hidden', '隱藏人員', names(current), names(next), { editable: false })], data: { current, next } }] };
  },
  async execute({ rows, projectId }) {
    const store = await salesStore(projectId);
    const { current, next } = rows[0].data;
    if (!sameValue(sorted(await hiddenOf(projectId)), sorted(current))) return { applied: [], failed: [STALE] };
    const res = await store.updateSalesVisibility(projectId, next);
    if (!res.success) return { applied: [], failed: [res.error] };
    return { applied: [`${rows[0].title}：已更新`], failed: [], undo: { current, next } };
  },
  async undo({ undo, projectId }) {
    const store = await salesStore(projectId);
    if (!sameValue(sorted(await hiddenOf(projectId)), sorted(undo.next))) return { ok: false, message: STALE };
    const res = await store.updateSalesVisibility(projectId, undo.current);
    return res.success ? { ok: true } : { ok: false, message: res.error };
  },
};

// ---------------------------------------------------------------- 自訂表單
const formTitle = f => f.title || f.formName || f.name || '';
async function findForm(projectId, key) {
  const forms = await listWhere('customFormTemplates', ['projectId', '==', projectId]);
  const hits = forms.filter(f => f.id === key || formTitle(f) === key);
  if (hits.length !== 1) throw new Error(`找不到唯一的表單「${key || ''}」；現有：${forms.map(formTitle).join('、') || '（無）'}`);
  return hits[0];
}
async function findResponse(projectId, id) {
  const r = await readDoc('customFormSubmissions', id);
  if (!r || r.projectId !== projectId) throw new Error('找不到這筆表單回覆');
  return r;
}

const FORM_FIELDS = [
  ['newTitle', 'title', '表單名稱', 'text'], ['description', 'description', '表單說明', 'textarea'], ['isActive', 'isActive', '啟用', 'boolean'],
  ['submitSuccessMessage', 'submitSuccessMessage', '送出成功訊息', 'textarea'], ['isCustomerDataCard', 'isCustomerDataCard', '客戶資料卡', 'boolean'],
];

export const updateForm = {
  async prepare({ items, projectId, user }) {
    requireSystem(await me(user), projectId, SALES_SYSTEM);
    const rows = [];
    for (const item of items) {
      const form = await findForm(projectId, item.formName);
      const fields = FORM_FIELDS.filter(([param, key]) => item[param] !== undefined && !sameValue(form[key], item[param]))
        .map(([param, key, label, type]) => field(key, label, form[key], item[param], { type }));
      if (!fields.length) throw new Error(`${formTitle(form)} 沒有要變更的內容`);
      rows.push({ key: form.id, title: formTitle(form), fields });
    }
    return { rows, warnings: ['啟用與名稱會立即影響公開填寫頁'] };
  },
  async execute({ rows }) {
    const done = [];
    const result = await runRows(rows, async row => {
      const form = await readDoc('customFormTemplates', row.key);
      if (!form || row.fields.some(f => !sameValue(form[f.key] ?? '', f.before))) throw new Error(STALE);
      const after = afterOf(row);
      if ('title' in after && !after.title) throw new Error('請輸入表單標題');
      await updateFormSettings(row.key, after);
      done.push({ id: row.key, before: Object.fromEntries(row.fields.map(f => [f.key, form[f.key] ?? (f.type === 'boolean' ? false : '')])), after });
    });
    return { applied: result.applied, failed: result.failed, undo: done.length ? { done } : null };
  },
  async undo({ undo }) {
    for (const d of undo.done) {
      const form = await readDoc('customFormTemplates', d.id);
      if (!form || Object.entries(d.after).some(([k, v]) => !sameValue(form[k], v))) return { ok: false, message: STALE };
    }
    for (const d of undo.done) await updateFormSettings(d.id, d.before);
    return { ok: true };
  },
};

/** 回覆目前的值（ID 欄位在前、標籤欄位在後，與頁面編輯時的順序一致） */
function responseValues(form, raw) {
  const labels = buildIdToLabelMap(form.fields || []);
  const fromData = Object.fromEntries(extractTopLevelFieldIds(form.fields || []).filter(id => raw.data?.[id] !== undefined).map(id => [labels[id], raw.data[id]]));
  return { ...(raw.data || {}), ...fromData, ...(raw.readableSnapshot || {}) };
}
const textOf = v => (Array.isArray(v) ? v.join('、') : v && typeof v === 'object' ? JSON.stringify(v) : v ?? '');

export const updateResponse = {
  async prepare({ items, projectId, user }) {
    requireSystem(await me(user), projectId, SALES_SYSTEM);
    const rows = [];
    for (const item of items) {
      const raw = await findResponse(projectId, item.responseId);
      if (raw.isDeleted) throw new Error('這筆回覆已刪除，請先還原');
      const form = await findForm(projectId, raw.formId);
      const current = responseValues(form, raw);
      const labels = new Set([...Object.values(buildIdToLabelMap(form.fields || [])), ...Object.keys(raw.readableSnapshot || {})]);
      const fields = item.values.map(({ field: name, value }) => {
        if (!labels.has(name)) throw new Error(`表單沒有「${name}」這個題目`);
        const old = current[name];
        if (old && typeof old === 'object' && !Array.isArray(old)) throw new Error(`「${name}」是複合欄位（例如地址），請在頁面修改`);
        return field(name, name, textOf(old), value);
      }).filter(f => !sameValue(f.before, f.after));
      if (!fields.length) throw new Error('回覆內容沒有變動');
      rows.push({ key: raw.id, title: `${raw.unitId || '未指定戶別'} ${formTitle(form)}`, fields });
    }
    return { rows };
  },
  async execute({ rows, projectId }) {
    const done = [];
    const result = await runRows(rows, async row => {
      const raw = await findResponse(projectId, row.key);
      const form = await findForm(projectId, raw.formId);
      const current = responseValues(form, raw);
      if (row.fields.some(f => !sameValue(f.before, textOf(current[f.key])))) throw new Error(STALE);
      const topIds = new Set(extractTopLevelFieldIds(form.fields || []));
      const labels = buildIdToLabelMap(form.fields || []);
      const edited = { ...current };
      for (const f of row.fields) {
        edited[f.key] = Array.isArray(current[f.key]) ? split(f.after) : f.after;
        for (const [id, label] of Object.entries(labels)) if (label === f.key && topIds.has(id)) edited[id] = edited[f.key];
      }
      const payload = buildResponsePayload(form.fields || [], edited);
      await updateFormResponse(row.key, payload);
      done.push({ id: row.key, before: { data: raw.data || {}, readableSnapshot: raw.readableSnapshot || {} }, after: payload.readableSnapshot });
    });
    return { applied: result.applied, failed: result.failed, undo: done.length ? { done } : null };
  },
  async undo({ undo, projectId }) {
    for (const d of undo.done) {
      const raw = await findResponse(projectId, d.id);
      if (Object.entries(d.after).some(([k, v]) => !sameValue(raw.readableSnapshot?.[k], v))) return { ok: false, message: STALE };
    }
    for (const d of undo.done) await updateFormResponse(d.id, d.before);
    return { ok: true };
  },
};

// ---------------------------------------------------------------- 客資系統設定
const FIELD_GROUPS = { 洽談紀錄欄位: 'fields', 貴賓表單欄位: 'vipFormFields' };
const REMINDERS = [
  ['counterLine', 'counterDuplicate', 'lineNotify', '櫃台 LINE 提醒'], ['counterEmail', 'counterDuplicate', 'emailNotify', '櫃台 EMAIL 提醒'],
  ['salesLine', 'salesDuplicate', 'lineNotify', '銷售 LINE 提醒'], ['salesEmail', 'salesDuplicate', 'emailNotify', '銷售 EMAIL 提醒'],
];
const MODES = { single: '單選', multiple: '複選' };
const FIELD_PROPS = [['options', '選項'], ['isRequired', '必填'], ['allowCustom', '允許自訂輸入'], ['selectionMode', '選取模式']];
const viewProp = (prop, v) => (prop === 'options' ? joined(v) : prop === 'selectionMode' ? MODES[v] || '' : !!v);

// 陣列以資料庫為準（逐項合併會讓刪掉的預設選項又出現）
const loadSettings = async projectId => mergeWith(JSON.parse(JSON.stringify(DEFAULT_SETTINGS)), await fetchCustomerSettings(projectId),
  (_, stored) => (Array.isArray(stored) ? stored : undefined));

/** 一列＝一個設定位置；path 用來讀寫 */
function readPath(settings, path) {
  if (path[0] === 'fields' || path[0] === 'vipFormFields') return viewProp(path[2], settings[path[0]][path[1]]?.[path[2]]);
  if (path[0] === 'reminderSettings') return !!settings.reminderSettings?.[path[1]]?.[path[2]];
  return path[1] === 'coverImage' ? (path[2] === 'show' ? !!settings.vipFormConfig?.coverImage?.show : settings.vipFormConfig?.coverImage?.url || '') : settings.vipFormConfig?.projectWebsiteUrl || '';
}

export const crmSettings = {
  async prepare({ items, projectId, user, loadFile }) {
    requireAdmin(await me(user));
    const settings = await loadSettings(projectId);
    let cover = false;
    const rows = [];
    for (const [i, item] of items.entries()) {
      const changes = [];
      const add = (key, label, path, value, extra) => {
        const before = readPath(settings, path);
        if (!sameValue(before, value)) changes.push({ field: field(key, label, before, value, extra), path });
      };
      let title = item.section;
      const group = FIELD_GROUPS[item.section];
      if (group) {
        const hit = Object.entries(settings[group]).find(([k, f]) => k === item.fieldName || f.label === item.fieldName);
        if (!hit) throw new Error(`${item.section}沒有「${item.fieldName || ''}」；現有：${Object.values(settings[group]).map(f => f.label).join('、')}`);
        title += `－${hit[1].label}`;
        for (const [prop, label] of FIELD_PROPS) {
          if (item[prop] === undefined) continue;
          const value = prop === 'options' ? joined(split(item.options)) : item[prop];
          add(prop, label, [group, hit[0], prop], value, typeof value === 'boolean' ? { type: 'boolean' } : {});
        }
      } else if (item.section === '重複提醒') {
        for (const [param, who, how, label] of REMINDERS) if (item[param] !== undefined) add(param, label, ['reminderSettings', who, how], item[param], { type: 'boolean' });
      } else {
        if (item.websiteUrl !== undefined) add('websiteUrl', '建案網站', ['vipFormConfig', 'projectWebsiteUrl'], item.websiteUrl);
        if (item.showCover !== undefined) add('showCover', '顯示封面圖片', ['vipFormConfig', 'coverImage', 'show'], item.showCover, { type: 'boolean' });
        if (item.coverImage) {
          const file = await loadFile(item.coverImage);
          if (!file.type.startsWith('image/')) throw new Error('封面請上傳圖片');
          cover = true;
          changes.push({ field: field('coverImage', '封面圖片', readPath(settings, ['vipFormConfig', 'coverImage', 'url']), file.name, { editable: false }), path: ['vipFormConfig', 'coverImage', 'url'] });
        }
      }
      if (!changes.length) throw new Error(`${title} 沒有要變更的內容`);
      rows.push({ key: `${i}`, title, fields: changes.map(c => c.field), data: { paths: changes.map(c => [c.field.key, c.path]), attachment: item.coverImage || null } });
    }
    return { rows, warnings: ['影響本案客資系統與貴賓表單', ...(cover ? ['舊封面圖片會刪除'] : [])], irreversible: cover };
  },
  async execute({ rows, projectId, user, loadFile }) {
    requireAdmin(await me(user));
    const settings = await loadSettings(projectId);
    const before = JSON.parse(JSON.stringify({ fields: settings.fields, vipFormFields: settings.vipFormFields, reminderSettings: settings.reminderSettings, vipFormConfig: settings.vipFormConfig }));
    const touched = new Map();
    let cover = false;
    let oldCover = '';
    const applied = [];
    const failed = [];
    for (const row of rows) {
      const paths = Object.fromEntries(row.data.paths);
      if (row.fields.some(f => !sameValue(f.before, readPath(before, paths[f.key])))) { failed.push(`${row.title}：${STALE}`); continue; }
      for (const f of row.fields) {
        const [group, a, b] = paths[f.key];
        if (FIELD_GROUPS[row.title.split('－')[0]]) {
          settings[group][a][b] = b === 'options' ? split(f.after) : b === 'selectionMode' ? (f.after === '單選' ? 'single' : 'multiple') : !!f.after;
          touched.set(`${group}.${a}`, [group, a]);
          continue;
        }
        if (group === 'reminderSettings') settings.reminderSettings[a][b] = !!f.after;
        else if (f.key === 'websiteUrl') settings.vipFormConfig.projectWebsiteUrl = f.after || null;
        else if (f.key === 'showCover') settings.vipFormConfig.coverImage.show = !!f.after;
        else {
          oldCover = settings.vipFormConfig.coverImage.storagePath;
          const { url, path } = await uploadAttachmentImage(projectId, await loadFile(row.data.attachment));
          Object.assign(settings.vipFormConfig.coverImage, { url, storagePath: path });
          cover = true;
        }
        touched.set(group, [group]);
      }
      applied.push(`${row.title}：已更新`);
    }
    if (!touched.size) return { applied, failed };
    // 只送有改到的部分，避免蓋掉其他設定
    const pick = source => [...touched.values()].reduce((out, [group, key]) => {
      if (key) (out[group] ||= {})[key] = source[group][key];
      else out[group] = source[group];
      return out;
    }, {});
    const after = JSON.parse(JSON.stringify(pick(settings)));
    await saveCustomerSettings(projectId, { ...after, projectId });
    if (cover && oldCover) await deleteAttachmentImage(oldCover).catch(() => failed.push('舊封面圖片刪除失敗'));
    return { applied, failed, undo: cover ? null : { before: pick(before), after, touched: [...touched.values()] } };
  },
  async undo({ undo, projectId }) {
    const settings = await loadSettings(projectId);
    const at = (source, [group, key]) => (key ? source[group]?.[key] : source[group]);
    if (undo.touched.some(t => JSON.stringify(at(settings, t)) !== JSON.stringify(at(undo.after, t)))) return { ok: false, message: STALE };
    await saveCustomerSettings(projectId, { ...undo.before, projectId });
    return { ok: true };
  },
};

// ---------------------------------------------------------------- Google Sheet 同步
const TARGETS = { 客戶資料: 'customers', 聯絡名單: 'leads', 表單回覆: 'form' };
const idFromUrl = input => String(input || '').match(/\/d\/([a-zA-Z0-9-_]+)/)?.[1] || String(input || '').trim();
const urlOf = id => (id ? `https://docs.google.com/spreadsheets/d/${id}/edit` : '');

function checkSheetRole(self, projectId, target) {
  if (target === 'form') requireSystem(self, projectId, SALES_SYSTEM);
  else if (target === 'leads' && !self.manage(projectId)) throw new Error('只有櫃台可以同步聯絡名單');
  else if (target === 'customers' && !self.counter(projectId)) throw new Error('只有櫃台可以同步客戶資料');
}
async function bindingOf(projectId, target, formId) {
  if (target === 'form') {
    const c = (await readDoc('customFormTemplates', formId))?.syncConfig || {};
    return { id: c.spreadsheetId || '', tab: c.sheetName || '', title: '', auto: true };
  }
  const data = (await readDoc('projects', projectId)) || {};
  const k = SHEET_FIELDS[target];
  return { id: data[k.id] || '', tab: data[k.tab] || '', title: data[k.title] || '', auto: data[k.auto] !== false };
}

export const sheetSync = {
  async prepare({ items, projectId, user }) {
    const item = items[0];
    const target = TARGETS[item.target];
    checkSheetRole(await me(user), projectId, target);
    const form = target === 'form' ? await findForm(projectId, item.formName) : null;
    const binding = await bindingOf(projectId, target, form?.id);
    const rebind = !!(item.url || item.tabName);
    const syncNow = item.syncNow ?? (rebind || item.auto === undefined);
    if (target === 'form' && item.auto !== undefined) throw new Error('表單回覆同步沒有自動同步開關');
    let next = { ...binding, auto: item.auto ?? binding.auto };
    if (rebind) {
      const url = item.url || urlOf(binding.id);
      if (!url) throw new Error('請提供試算表網址');
      const res = await listGoogleSheets(url);
      const id = res.spreadsheetId || idFromUrl(url);
      const names = res.sheetNames || [];
      const tab = item.tabName || (names.includes(binding.tab) && id === binding.id ? binding.tab : names.length === 1 ? names[0] : '');
      if (!names.includes(tab)) throw new Error(`請指定工作表：${names.join('、')}`);
      next = { ...next, id, tab, title: res.title || '', url };
    }
    if (!next.id || !next.tab) throw new Error('尚未綁定試算表，請提供網址與工作表');
    const fields = [
      field('sheet', '試算表', urlOf(binding.id), urlOf(next.id), { editable: false }),
      field('tab', '工作表', binding.tab, next.tab, { editable: false }),
      ...(target === 'form' ? [] : [field('auto', '自動同步', binding.auto, next.auto, { type: 'boolean', editable: false })]),
      info('syncNow', '立即同步', syncNow ? '是' : '否'),
    ];
    return {
      rows: [{ key: form?.id || target, title: `${item.target}${form ? `－${formTitle(form)}` : ''}`, fields, data: { target, formId: form?.id || null, binding, next, rebind, syncNow } }],
      warnings: syncNow ? [`同步會覆蓋「${next.tab}」的所有內容`] : [],
      highRisk: true, irreversible: syncNow,
    };
  },
  async execute({ rows, projectId, user }) {
    const self = await me(user);
    const { target, formId, binding, next, rebind, syncNow } = rows[0].data;
    checkSheetRole(self, projectId, target);
    const now = await bindingOf(projectId, target, formId);
    if (now.id !== binding.id || now.tab !== binding.tab) return { applied: [], failed: [STALE] };
    if (target === 'form') {
      await syncCustomFormSubmissionsToSheet({ projectId, formId, spreadsheetId: next.id, sheetName: next.tab, formatData: true });
      return { applied: [`${rows[0].title}：已同步`], failed: [] };
    }
    if (rebind) await saveSheetBinding(projectId, target, { spreadsheetId: next.id, tab: next.tab, title: next.title, auto: next.auto, url: next.url });
    else if (next.auto !== binding.auto) await setSheetAutoSync(projectId, target, next.auto);
    if (!syncNow) return { applied: [`${rows[0].title}：已更新設定`], failed: [], undo: { target, binding, next } };
    const res = await syncBoundSheetNow(projectId, target);
    return { applied: [`${rows[0].title}：已同步 ${res?.count ?? 0} 筆`], failed: [] };
  },
  async undo({ undo, projectId }) {
    const { target, binding, next } = undo;
    const now = await bindingOf(projectId, target);
    if (now.id !== next.id || now.tab !== next.tab || now.auto !== next.auto) return { ok: false, message: STALE };
    await saveSheetBinding(projectId, target, { spreadsheetId: binding.id, tab: binding.tab, title: binding.title, auto: binding.auto, url: urlOf(binding.id) });
    return { ok: true };
  },
};
