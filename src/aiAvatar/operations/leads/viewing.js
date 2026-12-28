// 賞屋預約與表單回覆
import { createPinia, getActivePinia, setActivePinia } from 'pinia';
import { useReservationStore } from '@/store/reservationStore';
import { normalizeReminder, reminderFromPrefs } from '@/utils/viewingReminder';
import { findVipOwner, findLeadOwner, ownerOptions, isRestrictedSales, isSelfOwner, otherOwnersOf } from '@/services/leads/viewingOwnership';
import { setFormResponseDeleted, createFormShareLink } from '@/services/leads/formResponses';
import { runRows, sameValue } from '../../registry.js';
import { me, readDoc, listWhere, toMillis, field, info, afterOf, STALE } from './common.js';

// 沿用行事曆頁的 store（含同步聯絡名單、自動建名單）
function reservationStore() {
  if (!getActivePinia()) setActivePinia(createPinia());
  return useReservationStore();
}

const TYPES = ['新客', '回訪', '簽約'];
const UNASSIGNED = '不指定';
const NOTICE = '會以 LINE 通知指定銷售與櫃台（未指定銷售時通知全部銷售與櫃台）';
const LABELS = { customerName: '客戶姓名', customerPhone: '電話', time: '預約時間', type: '類型', unitId: '戶別', salesName: '銷售', note: '備註' };

const pad = n => String(n).padStart(2, '0');
const formatTime = v => {
  const ms = toMillis(v);
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const parseTime = s => {
  const d = new Date(String(s).replace(' ', 'T'));
  if (Number.isNaN(d.getTime())) throw new Error('預約時間格式錯誤');
  return d;
};
const viewOf = r => ({
  customerName: r.customerName || '', customerPhone: r.customerPhone || '', time: formatTime(r.reservationTime), type: r.type || '',
  unitId: r.unitId || '', salesName: r.salesName || UNASSIGNED, note: r.note || '',
});

async function salesOf(projectId) {
  const store = reservationStore();
  await store.fetchProjectSales(projectId);
  return { store, all: store.salesList, visible: store.visibleSalesList };
}

function pickSales(sales, name, currentId = null) {
  if (!name || name === UNASSIGNED) return { id: null, name: UNASSIGNED, phone: '' };
  const hits = sales.all.filter(s => (s.name === name || s.id === name) && (s.id === currentId || sales.visible.some(v => v.id === s.id)));
  if (hits.length !== 1) throw new Error(`本案無法指定銷售「${name}」；可選：${sales.visible.map(s => s.name).join('、')}`);
  return hits[0];
}

/** 受限銷售不可把歸屬他人的電話預約給自己 */
async function assertOwnership(store, sales, projectId, phone, self) {
  if (!isRestrictedSales(self, projectId)) return;
  const [vip, lead] = await Promise.all([store.checkVipGuestPhone(projectId, phone), store.checkLeadAssignee(projectId, phone)]);
  const options = ownerOptions(findVipOwner(vip, sales.all), findLeadOwner(lead, sales.all));
  const others = otherOwnersOf(self, options);
  if (others.length && !isSelfOwner(self, options, vip)) throw new Error(`此電話是 ${[...new Set(others.map(o => o.name))].join('、')} 的客戶，無法預約`);
}

async function checkNew(store, sales, projectId, v, self) {
  if (!v.customerName) throw new Error('請填客戶姓名');
  if (!/^09\d{8}$/.test(v.customerPhone)) throw new Error('電話需為 09 開頭 10 碼');
  const conflict = await store.checkPhoneConflict(projectId, v.customerPhone);
  if (conflict) throw new Error(`此電話已有預約（${formatTime(conflict.reservationTime)} ${conflict.salesName || UNASSIGNED}，編號 ${conflict.id}），請改用修改預約`);
  await assertOwnership(store, sales, projectId, v.customerPhone, self);
}

async function timeWarning(store, salesId, time, excludeId, title) {
  const hits = await store.findSalesTimeConflicts(salesId, time, excludeId);
  return hits.length ? `${title}：該銷售前後 1 小時另有 ${hits.length} 筆預約` : null;
}

const salesOptions = sales => [UNASSIGNED, ...sales.visible.map(s => s.name)];
const card = (k, before, after, sales) => field(k, LABELS[k], before, after, {
  ...(k === 'time' ? { type: 'datetime', required: true } : {}),
  ...(k === 'salesName' ? { type: 'select', options: salesOptions(sales) } : {}),
});

export const addReservation = {
  async prepare({ items, projectId, user }) {
    const self = await me(user);
    const sales = await salesOf(projectId);
    const prefs = (await readDoc('users', self.key))?.preferences?.viewingReminder || {};
    const rows = [];
    const warnings = [NOTICE, '同電話的聯絡名單會改為「已約賞屋」；全新客戶且有指定銷售時自動建立名單'];
    for (const [i, item] of items.entries()) {
      const phone = String(item.customerPhone).replace(/[\s-]/g, '');
      const own = sales.visible.find(s => s.id === self.key);
      const person = item.salesName ? pickSales(sales, item.salesName) : own || pickSales(sales, null);
      const v = {
        customerName: item.customerName, customerPhone: phone, time: formatTime(parseTime(item.time)), type: item.type || '新客',
        unitId: (item.type === '簽約' && item.unitId) || '', salesName: person.name, note: item.note || '',
      };
      await checkNew(sales.store, sales, projectId, v, self);
      const conflict = person.id && await timeWarning(sales.store, person.id, parseTime(v.time), null, v.customerName);
      if (conflict) warnings.push(conflict);
      if (parseTime(v.time) < new Date()) warnings.push(`${v.customerName}：預約時間已經過了`);
      const reminder = { ...reminderFromPrefs(prefs), ...(item.remind === undefined ? {} : { enabled: item.remind }) };
      rows.push({
        key: `new-${i}`, title: `${v.customerName} ${phone}`, subtitle: reminder.enabled ? 'LINE 預約前提醒' : '',
        fields: Object.keys(LABELS).filter(k => v[k]).map(k => card(k, '', v[k], sales)),
        data: { reminder },
      });
    }
    return { rows, warnings };
  },
  async execute({ rows, projectId, user }) {
    const self = await me(user);
    const sales = await salesOf(projectId);
    const ids = [];
    const result = await runRows(rows, async row => {
      const v = { note: '', unitId: '', ...afterOf(row) };
      await checkNew(sales.store, sales, projectId, v, self);
      const person = pickSales(sales, v.salesName);
      const res = await sales.store.addReservation({
        projectId, customerName: v.customerName, customerPhone: v.customerPhone, reservationTime: parseTime(v.time),
        type: v.type || '新客', unitId: v.type === '簽約' ? v.unitId.trim() : '', note: v.note,
        salesId: person.id, salesName: person.name, salesPhone: person.phone || '',
        lineReminder: normalizeReminder(row.data.reminder), operatorId: self.key, operatorName: self.name,
      });
      if (!res.success) throw new Error(res.error || '新增失敗');
      ids.push({ id: res.id, time: v.time, title: row.title });
      return `${row.title}：已預約 ${v.time}（${person.name}）${res.autoAssignedLead ? '，已自動建立名單' : ''}`;
    });
    return { applied: result.applied, failed: result.failed, undo: ids.length ? { ids } : null };
  },
  async undo({ undo, user }) {
    const store = reservationStore();
    for (const x of undo.ids) {
      const r = await readDoc('viewing_reservations', x.id);
      if (!r || r.status !== 'active' || formatTime(r.reservationTime) !== x.time) return { ok: false, message: `${x.title} 的預約已被異動，未取消` };
    }
    for (const x of undo.ids) {
      const res = await store.cancelReservation(x.id, 'AI 分身復原新增', user.name);
      if (!res.success) return { ok: false, message: res.error };
    }
    return { ok: true, message: '預約已取消（會通知取消；名單狀態與自動建立的名單保留）' };
  },
};

async function findReservation(projectId, id) {
  const r = await readDoc('viewing_reservations', id);
  if (!r || r.projectId !== projectId || r.status !== 'active') throw new Error('找不到這筆有效預約');
  return r;
}

/** 表單值 → store.updateReservation 的欄位（只寫有變動的） */
function patchOf(values, sales, current, self) {
  const data = { projectId: current.projectId, operatorId: self.key, operatorName: self.name };
  for (const k of ['customerName', 'customerPhone', 'note']) if (k in values) data[k] = values[k] || '';
  if ('time' in values) data.reservationTime = parseTime(values.time);
  if ('type' in values) data.type = values.type || '新客';
  const type = data.type || current.type;
  if ('unitId' in values || 'type' in values) data.unitId = type === '簽約' ? String(values.unitId ?? current.unitId ?? '').trim() : '';
  if ('salesName' in values) {
    const person = pickSales(sales, values.salesName, current.salesId);
    Object.assign(data, { salesId: person.id, salesName: person.name, salesPhone: person.phone || '' });
  }
  return data;
}

export const updateReservation = {
  async prepare({ items, projectId, user }) {
    await me(user);
    const sales = await salesOf(projectId);
    const rows = [];
    const warnings = [];
    let timeChanged = false;
    for (const item of items) {
      const r = await findReservation(projectId, item.reservationId);
      const before = viewOf(r);
      const wanted = { ...item };
      if (wanted.time) wanted.time = formatTime(parseTime(wanted.time));
      if (wanted.salesName) wanted.salesName = pickSales(sales, wanted.salesName, r.salesId).name;
      const fields = Object.keys(LABELS).filter(k => wanted[k] !== undefined && !sameValue(before[k], wanted[k])).map(k => card(k, before[k], wanted[k], sales));
      if (!fields.length) throw new Error(`${before.customerName} 的預約沒有要變更的內容`);
      if (fields.some(f => f.key === 'time')) {
        timeChanged = true;
        const salesId = wanted.salesName ? pickSales(sales, wanted.salesName, r.salesId).id : r.salesId;
        const conflict = salesId && await timeWarning(sales.store, salesId, parseTime(wanted.time), r.id, before.customerName);
        if (conflict) warnings.push(conflict);
      }
      rows.push({ key: r.id, title: `${before.customerName} ${before.customerPhone}`, subtitle: before.time, fields });
    }
    return { rows, warnings: [...(timeChanged ? [NOTICE] : []), '聯絡名單會寫入「預約異動」紀錄', ...warnings], highRisk: timeChanged };
  },
  async execute({ rows, projectId, user }) {
    const self = await me(user);
    const sales = await salesOf(projectId);
    const done = [];
    const result = await runRows(rows, async row => {
      const current = await findReservation(projectId, row.key);
      const view = viewOf(current);
      if (row.fields.some(f => !sameValue(f.before, view[f.key]))) throw new Error(STALE);
      const values = afterOf(row);
      if (values.customerPhone !== undefined) {
        if (!/^09\d{8}$/.test(values.customerPhone)) throw new Error('電話需為 09 開頭 10 碼');
        await assertOwnership(sales.store, sales, projectId, values.customerPhone, self);
      }
      const res = await sales.store.updateReservation(row.key, patchOf(values, sales, current, self));
      if (!res.success) throw new Error(res.error || '修改失敗');
      done.push({
        id: row.key, title: row.title, after: viewOf(await findReservation(projectId, row.key)),
        keys: row.fields.map(f => f.key),
        before: {
          customerName: current.customerName || '', customerPhone: current.customerPhone || '', note: current.note || '', type: current.type || '',
          unitId: current.unitId || '', salesId: current.salesId || null, salesName: current.salesName || '', salesPhone: current.salesPhone || '',
          time: toMillis(current.reservationTime),
        },
      });
    });
    return { applied: result.applied, failed: result.failed, undo: done.length ? { done } : null };
  },
  async undo({ undo, projectId, user }) {
    const store = reservationStore();
    for (const d of undo.done) {
      const view = viewOf(await findReservation(projectId, d.id));
      if (d.keys.some(k => !sameValue(view[k], d.after[k]))) return { ok: false, message: `${d.title} 的預約之後又被修改，未復原` };
    }
    for (const d of undo.done) {
      const { time, ...rest } = d.before;
      const res = await store.updateReservation(d.id, { ...rest, projectId, reservationTime: new Date(time), operatorId: user.key, operatorName: user.name });
      if (!res.success) return { ok: false, message: res.error };
    }
    return { ok: true };
  },
};

export const cancelReservation = {
  async prepare({ items, projectId, user }) {
    await me(user);
    const rows = [];
    for (const item of items) {
      const v = viewOf(await findReservation(projectId, item.reservationId));
      rows.push({
        key: item.reservationId, title: `${v.customerName} ${v.customerPhone}`, subtitle: `${v.time} ${v.salesName}`,
        fields: [
          field('status', '狀態', '有效', '取消', { editable: false }),
          field('reason', '取消原因', '', item.reason || '使用者手動取消'),
        ],
      });
    }
    return { rows, warnings: [NOTICE, '取消後無法復原；已加入個人行事曆的行程需自行刪除'], irreversible: true };
  },
  async execute({ rows, projectId, user }) {
    const store = reservationStore();
    const result = await runRows(rows, async row => {
      await findReservation(projectId, row.key);
      const res = await store.cancelReservation(row.key, String(afterOf(row).reason || '').trim() || '使用者手動取消', user.name);
      if (!res.success) throw new Error(res.error || '取消失敗');
      return `${row.title}：已取消預約`;
    });
    return { applied: result.applied, failed: result.failed };
  },
};

// ---------------------------------------------------------------- 表單回覆
const formName = f => f.formName || f.title || f.name || '';

async function findResponse(projectId, id) {
  const r = await readDoc('customFormSubmissions', id);
  if (!r || r.projectId !== projectId) throw new Error('找不到這筆表單回覆');
  return r;
}

const responseVisibility = removing => ({
  async prepare({ items, projectId }) {
    const rows = [];
    for (const item of items) {
      const r = await findResponse(projectId, item.responseId);
      if (!!r.isDeleted === removing) throw new Error(removing ? '這筆回覆已在刪除紀錄' : '這筆回覆沒有被刪除');
      const form = await readDoc('customFormTemplates', r.formId);
      rows.push({
        key: r.id, title: `${r.unitId || r.readableSnapshot?.['戶別'] || '未指定戶別'} ${form ? formName(form) : ''}`, subtitle: formatTime(r.submittedAt),
        fields: [field('state', '狀態', removing ? '回覆清單' : '刪除紀錄', removing ? '刪除紀錄' : '回覆清單', { editable: false })],
      });
    }
    return { rows };
  },
  async execute({ rows, projectId }) {
    const result = await runRows(rows, async row => {
      if (!!(await findResponse(projectId, row.key)).isDeleted === removing) throw new Error(STALE);
      await setFormResponseDeleted(row.key, removing);
    });
    return { applied: result.applied, failed: result.failed, undo: result.done.length ? { ids: result.done.map(d => d.row.key) } : null };
  },
  async undo({ undo, projectId }) {
    for (const id of undo.ids) if (!!(await findResponse(projectId, id)).isDeleted !== removing) return { ok: false, message: '回覆狀態已變更，未復原' };
    for (const id of undo.ids) await setFormResponseDeleted(id, !removing);
    return { ok: true };
  },
});
export const deleteResponse = responseVisibility(true);
export const restoreResponse = responseVisibility(false);

export const createFormLink = {
  async prepare({ items, projectId }) {
    const forms = await listWhere('customFormTemplates', ['projectId', '==', projectId]);
    const rows = items.map((item, i) => {
      const hits = forms.filter(f => f.id === item.formName || formName(f) === item.formName);
      if (hits.length !== 1) throw new Error(`找不到唯一的表單「${item.formName}」；現有：${forms.map(formName).join('、') || '（無）'}`);
      return {
        key: `${hits[0].id}#${i}`, title: `${formName(hits[0])}${item.unitId ? ` ${item.unitId}` : ''}`,
        fields: [info('unit', '限定戶別', item.unitId || '不限'), field('days', '有效天數', '', item.expireDays || '', { type: 'number' })],
        data: { formId: hits[0].id, unitId: item.unitId || null },
      };
    });
    return { rows, warnings: ['連結不會自動傳給客戶'], irreversible: true };
  },
  async execute({ rows, projectId }) {
    const result = await runRows(rows, async row => {
      const days = Number(afterOf(row).days) || 0;
      const url = await createFormShareLink({
        projectId, formId: row.data.formId, unitId: row.data.unitId,
        expiresAt: days > 0 ? new Date(Date.now() + days * 86400000) : null,
      });
      return `${row.title}：${url}`;
    });
    return { applied: result.applied, failed: result.failed };
  },
};

// ---------------------------------------------------------------- 預約前提醒
const reminderText = r => (r.enabled ? r.offsets.join('、') : '');

export const setReminder = {
  async prepare({ items, projectId }) {
    const rows = [];
    for (const item of items) {
      const r = await findReservation(projectId, item.reservationId);
      const before = normalizeReminder(r.lineReminder);
      const offsets = item.offsets ? String(item.offsets).split(/[、,，]/).map(Number) : before.offsets;
      if (offsets.some(n => !Number.isInteger(n) || n <= 0)) throw new Error('提前時間請用分鐘數，例如「30、60」');
      const after = normalizeReminder({ enabled: item.enabled ?? true, offsets });
      rows.push({
        key: r.id, title: `${r.customerName} ${r.customerPhone}`, subtitle: formatTime(r.reservationTime),
        fields: [
          field('enabled', 'LINE 提醒', !!before.enabled, !!after.enabled, { type: 'boolean' }),
          field('offsets', '提前分鐘數', before.offsets.join('、'), after.offsets.join('、')),
        ],
      });
    }
    return { rows, warnings: ['提醒發給負責銷售（不指定時發給建立者）'] };
  },
  async execute({ rows, projectId }) {
    const store = reservationStore();
    const done = [];
    const result = await runRows(rows, async row => {
      const before = normalizeReminder((await findReservation(projectId, row.key)).lineReminder);
      if (before.offsets.join('、') !== row.fields[1].before || !!before.enabled !== !!row.fields[0].before) throw new Error(STALE);
      const v = afterOf(row);
      const next = normalizeReminder({ enabled: !!v.enabled, offsets: String(v.offsets).split(/[、,，]/).map(Number) });
      const res = await store.updateReservationReminder(row.key, next);
      if (!res.success) throw new Error(res.error || '儲存失敗');
      done.push({ id: row.key, before, after: next });
    });
    return { applied: result.applied, failed: result.failed, undo: done.length ? { done } : null };
  },
  async undo({ undo, projectId }) {
    for (const d of undo.done) {
      if (reminderText(normalizeReminder((await findReservation(projectId, d.id)).lineReminder)) !== reminderText(d.after)) return { ok: false, message: STALE };
    }
    for (const d of undo.done) await reservationStore().updateReservationReminder(d.id, d.before);
    return { ok: true };
  },
};
