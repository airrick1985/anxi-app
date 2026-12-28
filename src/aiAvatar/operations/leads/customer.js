// 客戶資料（vipGuests）：新增、基本資料、洽談紀錄、刪除／復原、歸屬裁決
import {
  submitCustomerSheet, updateCustomerProfile, addInteractionLog, updateInteractionLog, deleteInteractionLog,
  softDeleteCustomer, restoreCustomer, hardDeleteCustomer, arbitrateVipGuestSales,
} from '@/api';
import { runRows, sameValue } from '../../registry.js';
import {
  me, loadStaff, findStaff, guestFinder, readDoc, salesNamesOf, field, info, afterOf, joined, split, last, toList, STALE,
} from './common.js';

const guestTitle = g => `${g.latestName || '未知'} ${g.phone || ''}`.trim();
const readGuest = async id => {
  const g = await readDoc('vipGuests', id);
  if (!g) throw new Error('找不到客戶');
  return g;
};
const todayUtc = () => new Date().toISOString().split('T')[0];

// ---------------------------------------------------------------- 新增客戶
export const addCustomer = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    const staff = await loadStaff(projectId);
    const manage = self.manage(projectId);
    const rows = [];
    for (const [i, item] of items.entries()) {
      const phone = String(item.phone).trim();
      let sales;
      if (manage) {
        if (!item.salesName) throw new Error('請指定銷售人員');
        // 管理員帳號不列入可指派人員
        sales = findStaff(staff.filter(s => !s.roles.includes('系統管理員')), item.salesName);
      } else {
        if (item.salesName && item.salesName !== self.name) throw new Error('銷售只能把客戶指定給自己');
        sales = { id: self.key, name: self.name };
      }
      const docId = `${projectId}_${phone.replace(/[.#$[\]/]/g, '_')}`;
      const old = await readDoc('vipGuests', docId);
      rows.push({
        key: `${docId}#${i}`, title: `${item.name} ${phone}`, subtitle: old ? `電話已存在（${old.latestName}），會併入原客戶` : '新客戶',
        fields: [
          field('name', '姓名', '', item.name, { required: true }),
          info('phone', '電話', phone),
          manage
            ? field('salesName', '銷售人員', '', sales.name, { type: 'select', options: staff.filter(s => !s.disabled).map(s => s.name) })
            : info('salesName', '銷售人員', sales.name),
          field('visitDate', '拜訪日期', '', item.visitDate || todayUtc(), { type: 'date' }),
        ],
        data: { docId, salesId: sales.id },
      });
    }
    return { rows, warnings: ['會依建案設定以 LINE 通知相關人員'] };
  },
  async execute({ rows, projectId, user }) {
    const self = await me(user);
    const staff = await loadStaff(projectId);
    const created = [];
    const result = await runRows(rows, async row => {
      const v = afterOf(row);
      const sales = self.manage(projectId) ? findStaff(staff, v.salesName) : { id: self.key, name: self.name };
      const existed = !!(await readDoc('vipGuests', row.data.docId));
      const res = await submitCustomerSheet(projectId, {
        姓名: v.name, 電話: v.phone, 銷售人員: sales.name, 銷售人員電話: sales.id, 拜訪日期: v.visitDate || todayUtc(),
      }, null, 'public_form');
      if (res.status !== 'success') throw new Error(res.message || '新增失敗');
      // 只有全新的客戶能完整復原（刪除整份文件限櫃台）
      if (!existed && self.counter(projectId)) created.push({ docId: res.docId, salesName: sales.name, title: row.title });
      return `新增客戶 ${row.title}（${sales.name}）`;
    });
    return { applied: result.applied, failed: result.failed, undo: created.length ? { created } : null };
  },
  async undo({ undo, projectId, user }) {
    for (const c of undo.created) {
      const g = await readDoc('vipGuests', c.docId);
      if (!g) continue;
      if ((g.submissions || []).length > 1 || (g.interactionLogs || []).length) return { ok: false, message: `${c.title} 之後已有新資料，未復原` };
    }
    for (const c of undo.created) {
      if (!(await readDoc('vipGuests', c.docId))) continue;
      await softDeleteCustomer(projectId, c.docId, c.salesName, user.key);
      await hardDeleteCustomer(projectId, c.docId, c.docId, user.key);
    }
    return { ok: true };
  },
};

// ---------------------------------------------------------------- 基本資料
const PROFILE = { gender: '性別', age: '年齡', occupation: '職業', company: '任職公司', city: '居住城市', district: '居住鄉鎮市區', address: '居住詳細地址' };
const profileValue = (guest, key) => {
  const v = guest.profile?.[key];
  return Array.isArray(v) && !Object.values(PROFILE).includes(key) ? joined(v) : String(last(v));
};

async function saveProfile(projectId, guest, values, user) {
  const payload = { latestName: values.latestName ?? guest.latestName };
  for (const [key, value] of Object.entries(values)) if (key !== 'latestName') payload[`profile.${key}`] = value;
  // 後端依其他聯絡人重建搜尋索引，沿用現值
  const others = guest.otherPhones?.length ? guest.otherPhones : guest.profile?.otherPhones;
  if (others?.length) payload.otherPhones = others;
  await updateCustomerProfile(projectId, guest.id, payload, user.key);
}

export const updateCustomer = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    const find = guestFinder(projectId, self);
    const settings = (await readDoc('customerFieldSettings', projectId)) || {};
    const vip = Object.values(settings.vipFormFields || {}).filter(f => f?.label);
    const rows = [];
    for (const item of items) {
      const guest = await find(item.customer);
      const wanted = {};
      for (const [param, key] of Object.entries(PROFILE)) if (item[param] !== undefined) wanted[key] = item[param];
      for (const d of item.demands || []) {
        if (!vip.some(f => f.label === d.label)) throw new Error(`沒有「${d.label}」欄位；可用：${vip.map(f => f.label).join('、')}`);
        wanted[d.label] = d.value;
      }
      const fields = Object.entries(wanted)
        .map(([key, value]) => field(key, key, profileValue(guest, key), value))
        .filter(f => !sameValue(f.before, f.after));
      if (item.name && item.name !== guest.latestName) fields.unshift(field('latestName', '姓名', guest.latestName, item.name, { required: true }));
      if (!fields.length) throw new Error(`${guestTitle(guest)} 沒有要變更的內容`);
      rows.push({ key: guest.id, title: guestTitle(guest), fields });
    }
    return { rows };
  },
  async execute({ rows, projectId, user }) {
    const done = [];
    const result = await runRows(rows, async row => {
      const guest = await readGuest(row.key);
      const current = key => (key === 'latestName' ? guest.latestName : profileValue(guest, key));
      if (row.fields.some(f => !sameValue(f.before, current(f.key)))) throw new Error(STALE);
      const values = afterOf(row);
      if ('latestName' in values && !values.latestName) throw new Error('姓名為必填');
      // 原本是多選陣列的需求欄位維持陣列
      for (const key of Object.keys(values)) {
        if (Array.isArray(guest.profile?.[key]) && !Object.values(PROFILE).includes(key)) values[key] = split(values[key]);
      }
      await saveProfile(projectId, guest, values, user);
      done.push({
        id: row.key, title: row.title,
        before: Object.fromEntries(row.fields.map(f => [f.key, f.key === 'latestName' ? guest.latestName : guest.profile?.[f.key] ?? ''])),
        after: Object.fromEntries(row.fields.map(f => [f.key, f.after])),
      });
    });
    return { applied: result.applied, failed: result.failed, undo: done.length ? { done } : null };
  },
  async undo({ undo, projectId, user }) {
    const list = [];
    for (const d of undo.done) {
      const guest = await readGuest(d.id);
      const current = key => (key === 'latestName' ? guest.latestName : profileValue(guest, key));
      if (Object.entries(d.after).some(([k, v]) => !sameValue(current(k), v))) return { ok: false, message: `${d.title} 之後又被修改，未復原` };
      list.push([guest, d]);
    }
    for (const [guest, d] of list) await saveProfile(projectId, guest, d.before, user);
    return { ok: true };
  },
};

// ---------------------------------------------------------------- 洽談紀錄
const LOG_FIELDS = [
  ['date', '日期', 'date'], ['startTime', '開始時間'], ['endTime', '結束時間'], ['content', '洽談內容', 'textarea'],
  ['interactionType', '互動方式'], ['visitors', '來人數'], ['rating', '等級'], ['keyTags', '重點標籤'], ['noPurchaseReason', '未買原因'],
];
const TAGS = ['interactionType', 'visitors', 'rating', 'keyTags', 'noPurchaseReason'];
const ARRAY_TAGS = ['keyTags', 'noPurchaseReason'];
const PURCHASED_VISIT = '已購回訪';

const logView = log => Object.fromEntries(LOG_FIELDS.map(([k]) => [k, TAGS.includes(k) ? joined(log?.tags?.[k]) : log?.[k] || '']));
const logFieldsOf = settings => settings.fields || {};

/** 由卡片的值組出寫入內容，驗證規則同洽談紀錄視窗 */
function logPayload(values, fieldSettings, base = {}) {
  const tags = { ...(base.tags || {}) };
  for (const k of TAGS) {
    if (values[k] === undefined) continue;
    const list = split(values[k]);
    tags[k] = ARRAY_TAGS.includes(k) || Array.isArray(base.tags?.[k]) ? list : list.join('、');
  }
  if (tags.interactionType === PURCHASED_VISIT) tags.noPurchaseReason = [PURCHASED_VISIT];
  const pick = k => values[k] ?? base[k] ?? '';
  const payload = { date: pick('date') || todayUtc(), startTime: pick('startTime'), endTime: pick('endTime'), content: pick('content'), tags };
  if (!payload.content) throw new Error('請填洽談內容');
  if (payload.startTime && payload.endTime && payload.endTime < payload.startTime) throw new Error('結束時間不可早於開始時間');
  const missing = ['visitors', 'interactionType', 'noPurchaseReason', 'rating'].filter(k => fieldSettings[k] && !toList(tags[k]).length);
  if (missing.length) throw new Error(`缺少必填欄位：${missing.map(k => LOG_FIELDS.find(f => f[0] === k)[1]).join('、')}`);
  return payload;
}

const logCardField = ([k, label, type], before, after) => field(k, label, before, after, { type: type || 'text' });
const canEditLog = (self, projectId, log) => self.counter(projectId) || log.recorderName === self.name;
const findLog = (guest, logId) => {
  const log = (guest.interactionLogs || []).find(l => l.logId === logId);
  if (!log) throw new Error(`${guestTitle(guest)} 沒有這筆洽談紀錄`);
  return log;
};

export const addLog = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    const find = guestFinder(projectId, self);
    const fieldSettings = logFieldsOf((await readDoc('customerFieldSettings', projectId)) || {});
    const rows = [];
    for (const [i, item] of items.entries()) {
      const guest = await find(item.customer);
      const view = logView(logPayload(item, fieldSettings));
      rows.push({
        key: `${guest.id}#${i}`, title: guestTitle(guest), subtitle: '新增洽談紀錄',
        fields: LOG_FIELDS.filter(([k]) => view[k]).map(f => logCardField(f, '', view[f[0]])),
        data: { docId: guest.id },
      });
    }
    return { rows };
  },
  async execute({ rows, projectId, projectName, user }) {
    const fieldSettings = logFieldsOf((await readDoc('customerFieldSettings', projectId)) || {});
    const done = [];
    const result = await runRows(rows, async row => {
      const payload = logPayload(afterOf(row), fieldSettings);
      const before = new Set(((await readGuest(row.data.docId)).interactionLogs || []).map(l => l.logId));
      await addInteractionLog(projectId, row.data.docId, payload, user.name, user.key, projectId, projectName);
      const added = ((await readGuest(row.data.docId)).interactionLogs || []).find(l => !before.has(l.logId) && l.content === payload.content);
      if (added) done.push({ docId: row.data.docId, logId: added.logId, content: added.content, title: row.title });
      return `${row.title}：已新增洽談紀錄`;
    });
    return { applied: result.applied, failed: result.failed, undo: done.length ? { done } : null };
  },
  async undo({ undo, projectId, user }) {
    for (const d of undo.done) {
      const log = (await readGuest(d.docId)).interactionLogs?.find(l => l.logId === d.logId);
      if (!log || log.content !== d.content || log.counterNotes?.length) return { ok: false, message: `${d.title} 的紀錄已被異動，未刪除` };
    }
    for (const d of undo.done) await deleteInteractionLog(projectId, d.docId, d.logId, user.key);
    return { ok: true };
  },
};

export const updateLog = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    const find = guestFinder(projectId, self);
    const fieldSettings = logFieldsOf((await readDoc('customerFieldSettings', projectId)) || {});
    const rows = [];
    for (const item of items) {
      const guest = await find(item.customer);
      const log = findLog(guest, item.logId);
      if (!canEditLog(self, projectId, log)) throw new Error('只能修改自己記錄的洽談紀錄');
      const before = logView(log);
      const after = logView(logPayload(item, fieldSettings, log));
      const fields = LOG_FIELDS.filter(([k]) => !sameValue(before[k], after[k])).map(f => logCardField(f, before[f[0]], after[f[0]]));
      if (!fields.length) throw new Error('洽談紀錄沒有要變更的內容');
      rows.push({ key: log.logId, title: guestTitle(guest), subtitle: before.date, fields, data: { docId: guest.id } });
    }
    return { rows };
  },
  async execute({ rows, projectId, user }) {
    const fieldSettings = logFieldsOf((await readDoc('customerFieldSettings', projectId)) || {});
    const self = await me(user);
    const done = [];
    const result = await runRows(rows, async row => {
      const log = findLog(await readGuest(row.data.docId), row.key);
      if (!canEditLog(self, projectId, log)) throw new Error('只能修改自己記錄的洽談紀錄');
      const view = logView(log);
      if (row.fields.some(f => !sameValue(f.before, view[f.key]))) throw new Error(STALE);
      const payload = logPayload(afterOf(row), fieldSettings, log);
      await updateInteractionLog(projectId, row.data.docId, row.key, payload, user.name, user.key);
      done.push({
        docId: row.data.docId, logId: row.key, title: row.title, after: logView(payload),
        before: { date: log.date || '', startTime: log.startTime || '', endTime: log.endTime || '', content: log.content || '', tags: log.tags || {} },
        recorder: { name: log.recorderName || '', phone: log.recorderPhone || '' },
      });
    });
    return { applied: result.applied, failed: result.failed, undo: done.length ? { done } : null };
  },
  async undo({ undo, projectId }) {
    for (const d of undo.done) {
      if (!sameValue(logView(findLog(await readGuest(d.docId), d.logId)), d.after)) return { ok: false, message: `${d.title} 的紀錄之後又被修改，未復原` };
    }
    // 連同原記錄人一起還原
    for (const d of undo.done) await updateInteractionLog(projectId, d.docId, d.logId, d.before, d.recorder.name, d.recorder.phone);
    return { ok: true };
  },
};

export const deleteLog = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    const find = guestFinder(projectId, self);
    const rows = [];
    for (const item of items) {
      const guest = await find(item.customer);
      const log = findLog(guest, item.logId);
      if (!canEditLog(self, projectId, log)) throw new Error('只能刪除自己記錄的洽談紀錄');
      rows.push({
        key: log.logId, title: guestTitle(guest), subtitle: `${log.date || ''} ${log.recorderName || ''}`,
        fields: [field('content', '刪除的紀錄', log.content, '', { editable: false })],
        data: { docId: guest.id },
      });
    }
    return { rows, warnings: ['刪除後無法復原（含櫃台備註附件）'], irreversible: true };
  },
  async execute({ rows, projectId, user }) {
    const result = await runRows(rows, async row => {
      const log = findLog(await readGuest(row.data.docId), row.key);
      if (!sameValue(log.content, row.fields[0].before)) throw new Error(STALE);
      await deleteInteractionLog(projectId, row.data.docId, row.key, user.key);
      return `${row.title}：已刪除洽談紀錄`;
    });
    return { applied: result.applied, failed: result.failed };
  },
};

// ---------------------------------------------------------------- 刪除（隱藏）／復原
const visibility = hiding => ({
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    if (!self.counter(projectId)) throw new Error('只有櫃台可以刪除或復原客戶');
    const find = guestFinder(projectId, self);
    const rows = [];
    for (const item of items) {
      const guest = await find(item.customer);
      const hidden = guest.deletedSales || [];
      const names = salesNamesOf(guest).filter(n => hidden.includes(n) !== hiding);
      const picked = item.salesName ? names.filter(n => n === item.salesName) : names;
      if (picked.length !== 1) {
        throw new Error(picked.length ? `${guestTitle(guest)} 有多位銷售：${picked.join('、')}，請指定` : `${guestTitle(guest)} 沒有可${hiding ? '刪除' : '復原'}的銷售`);
      }
      rows.push({
        key: `${guest.id}|${picked[0]}`, title: guestTitle(guest), subtitle: picked[0],
        fields: [field('state', `${picked[0]} 的清單`, hiding ? '顯示' : '已隱藏', hiding ? '已隱藏' : '顯示', { editable: false })],
        data: { docId: guest.id, salesName: picked[0] },
      });
    }
    return { rows };
  },
  async execute({ rows, projectId, user }) {
    const done = [];
    const result = await runRows(rows, async row => {
      const { docId, salesName } = row.data;
      if (((await readGuest(docId)).deletedSales || []).includes(salesName) === hiding) throw new Error(STALE);
      await (hiding ? softDeleteCustomer(projectId, docId, salesName, user.key) : restoreCustomer(projectId, docId, salesName));
      done.push({ docId, salesName });
    });
    return { applied: result.applied, failed: result.failed, undo: done.length ? { done } : null };
  },
  async undo({ undo, projectId, user }) {
    for (const { docId, salesName } of undo.done) {
      if (((await readGuest(docId)).deletedSales || []).includes(salesName) !== hiding) return { ok: false, message: '客戶狀態已變更，未復原' };
    }
    for (const { docId, salesName } of undo.done) {
      await (hiding ? restoreCustomer(projectId, docId, salesName) : softDeleteCustomer(projectId, docId, salesName, user.key));
    }
    return { ok: true };
  },
});
export const hideCustomer = visibility(true);
export const showCustomer = visibility(false);

// ---------------------------------------------------------------- 歸屬裁決
async function arbitrate(projectId, docId, salesId, key) {
  const res = await arbitrateVipGuestSales(projectId, docId, salesId, key);
  if (res?.status !== 'success') throw new Error(res?.message || '變更歸屬失敗');
}

export const arbitrateCustomer = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    const find = guestFinder(projectId, self, { seeAll: self.manage(projectId) });
    const rows = [];
    const staffCache = new Map();
    for (const item of items) {
      const guest = await find(item.customer);
      // 歸屬以客戶的主建案為準
      const main = guest.projectId || projectId;
      if (!self.manage(main)) throw new Error('只有該建案櫃台可以變更歸屬');
      if (!staffCache.has(main)) staffCache.set(main, await loadStaff(main));
      const staff = staffCache.get(main);
      const sales = findStaff(staff, item.salesName);
      const others = salesNamesOf(guest).filter(n => n !== sales.name && !(guest.deletedSales || []).includes(n));
      rows.push({
        key: guest.id, title: guestTitle(guest), subtitle: others.length ? `${others.join('、')} 的清單將不再顯示` : '',
        fields: [field('salesName', '歸屬銷售', guest.latestSalesName, sales.name, { type: 'select', options: staff.filter(s => !s.disabled).map(s => s.name) })],
        data: { main, fromId: guest.latestSalesPhone || '' },
      });
    }
    return { rows, warnings: ['其他銷售的客戶清單將不再顯示該客戶'] };
  },
  async execute({ rows, user }) {
    const done = [];
    const result = await runRows(rows, async row => {
      const guest = await readGuest(row.key);
      if (!sameValue(guest.latestSalesName, row.fields[0].before) || (guest.latestSalesPhone || '') !== row.data.fromId) throw new Error(STALE);
      const sales = findStaff(await loadStaff(row.data.main), row.fields[0].after);
      await arbitrate(row.data.main, row.key, sales.id, user.key);
      done.push({ docId: row.key, main: row.data.main, toId: sales.id, fromId: row.data.fromId, hidden: guest.deletedSales || [], title: row.title });
    });
    const restorable = done.filter(d => d.fromId);
    return { applied: result.applied, failed: result.failed, undo: restorable.length ? { done: restorable } : null };
  },
  async undo({ undo, user }) {
    for (const d of undo.done) {
      if ((await readGuest(d.docId)).latestSalesPhone !== d.toId) return { ok: false, message: `${d.title} 的歸屬已再次變更，未復原` };
    }
    for (const d of undo.done) {
      // 裁決回原銷售後，再把隱藏名單調回裁決前的狀態
      await arbitrate(d.main, d.docId, d.fromId, user.key);
      const now = (await readGuest(d.docId)).deletedSales || [];
      for (const name of now.filter(n => !d.hidden.includes(n))) await restoreCustomer(d.main, d.docId, name);
      for (const name of d.hidden.filter(n => !now.includes(n))) await softDeleteCustomer(d.main, d.docId, name, user.key);
    }
    return { ok: true };
  },
};
