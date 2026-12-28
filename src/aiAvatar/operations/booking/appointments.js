// 預約的新增、修改、取消、改期還原：一律呼叫頁面使用的後端函式（名額檢查與通知在後端）
import {
  addAppointmentAdmin, updateAppointment, restoreAppointmentSchedule, cancelAppointment,
  getCancelNotifyRecipients, inspectionCalendarApiRouter,
} from '@/api';
import { runRows, sameValue, describeRow, changedFields } from '@/aiAvatar/registry';
import { BOOKING_NOTIFY_FIELDS } from '@/utils/bookingChanges';
import { LEAVE_TYPE_LABELS } from '@/utils/inspectorLeaveUtils';
import {
  field, getField, after, changed, clone, listBy, readDoc, readProject, readAppointment, householdId, inspectorList, slotKey,
  taipeiMidnight, toTaipeiDateStr, activeItems, findItem, activeMethods, batchCodeOf,
} from './shared';

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const today = () => toTaipeiDateStr(new Date());
const cleanMessage = e => new Error(String(e?.message || '執行失敗').replace(/SLOT_FULL:\s*/, ''));

/** 與後端新增／改期相同的批次、日期、時段、名額檢查（僅供預覽提示，寫入時後端仍會重查） */
async function slotProblem({ project, household, projectId, type, date, time, method, excludeId, pending = 0, grouped = false }) {
  const code = batchCodeOf(household, type);
  if (!code) return `此戶別的「${type}」未指派批次`;
  const [batch] = await listBy('bookingBatches', ['projectId', '==', projectId], ['batchCode', '==', code], ['bookingType', '==', type], ['isDeleted', '==', false]);
  if (!batch) return `找不到對應的有效預約批次（${code}）`;
  const [link] = await listBy('batchRuleLinks', ['batchId', '==', batch.id], ['date', '==', date], ['isDeleted', '==', false]);
  if (!link) return `日期 ${date} 不在批次 ${code} 的可預約範圍內`;
  const rule = await readDoc('dateRules', link.ruleId);
  if (!rule || rule.isDeleted) return `日期 ${date} 的時段設定已刪除`;
  const slot = rule.slots?.[time];
  if (!slot) return `時段 ${time} 在 ${date} 沒有開放`;
  if (method && !(slot.methods || []).includes(method)) return `時段 ${time} 不適用於「${method}」`;
  const group = grouped ? (project.bookingCapacityGroups || []).find(g => g?.types?.includes(type))?.types || [type] : null;
  const booked = (await listBy('appointments', ['projectId', '==', projectId], ['appointmentDate', '==', taipeiMidnight(date)], ['appointmentTimeSlot', '==', time], ['status', '==', '預約中']))
    .filter(a => a.id !== excludeId && (!group || group.includes(a.bookingType))).length + pending;
  if (booked >= (slot.capacity || 0)) return `時段 ${date} ${time} 名額已滿（已約 ${booked}／${slot.capacity || 0}）`;
  return '';
}

/** 通知收件欄位：預約人＋副本（系統管理員必寄） */
async function recipients(projectId, appointmentId) {
  const res = await getCancelNotifyRecipients(projectId, appointmentId);
  if (res?.status !== 'success') throw new Error(res?.message || '無法讀取通知收件人');
  return res;
}
const notifyFields = (res, item) => {
  const options = res.ccRecipients.map(r => ({ title: r.name || r.email, value: r.email }));
  return [
    field('notifyBooker', '通知預約人', null, item.notifyBooker ?? !!res.booker?.email, 'boolean'),
    field('notifyCc', '副本收件人', [], item.notifyCc ? item.notifyCc.filter(e => options.some(o => o.value === e)) : options.map(o => o.value), 'multiselect', { options }),
  ];
};
const mandatoryWarning = res => (res.mandatoryRecipients?.length ? [`有通知時一定會寄副本給：${res.mandatoryRecipients.map(r => r.name || r.email).join('、')}`] : []);
const notifyOf = row => ({ toBooker: after(row, 'notifyBooker') === true, cc: after(row, 'notifyCc') || [] });

// ---- 新增 ----
const ADD_KEYS = ['bookingType', 'appointmentDate', 'appointmentTimeSlot', 'inspectionMethod', 'subOption', 'bookerName', 'bookerPhone', 'bookerEmail', 'bookerIdNumber', 'inspectionCompanyName', 'agentName', 'agentPhone', 'agentIdNumber', 'agentRelationship', 'bookingRemarks'];

const add = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    const hasMenu = activeItems(project).length > 0;
    const leaves = (await listBy('inspectorLeaves', ['projectId', '==', projectId])).filter(l => l.kind !== 'note');
    const pending = new Map();
    const rows = [];
    const warnings = [];
    for (const [index, item] of items.entries()) {
      const household = await readDoc('households', householdId(projectId, item.unitId));
      const data = item.sameAsBuyer && household ? {
        ...item, bookerName: item.bookerName || household.buyerName, bookerPhone: item.bookerPhone || household.buyerPhone,
        bookerEmail: item.bookerEmail || household.buyerEmail, bookerIdNumber: item.bookerIdNumber || household.buyerIdNumber,
      } : item;
      const time = slotKey(data.time);
      const menuItem = findItem(project, data.bookingType);
      const method = activeMethods(menuItem).find(m => m.title === data.inspectionMethod);
      const customFields = (method?.customFields || []).filter(f => !f.deleted);
      const unknown = (data.customFields || []).filter(c => !customFields.some(f => f.label === c.label));
      let blocked = '';
      if (!household) blocked = `找不到戶別 ${data.unitId}`;
      else if (hasMenu && !menuItem) blocked = `沒有「${data.bookingType}」這個預約項目`;
      else if (hasMenu && !method) blocked = `「${data.bookingType}」的方式只有：${activeMethods(menuItem).map(m => m.title).join('、')}`;
      else if (method?.subOptions?.length && !method.subOptions.includes(data.subOption)) blocked = `請選擇子項目：${method.subOptions.join('、')}`;
      else if (unknown.length) blocked = `沒有額外欄位：${unknown.map(c => c.label).join('、')}`;
      else if (!data.bookerName || !data.bookerPhone || !data.bookerEmail) blocked = '缺少預約人姓名、電話或 Email';

      const key = `${data.date}|${time}`;
      if (!blocked) {
        const problem = await slotProblem({ project, household, projectId, type: data.bookingType, date: data.date, time, method: data.inspectionMethod, pending: pending.get(key) || 0 });
        if (problem && !data.force) blocked = `${problem}（要排入請指定強制新增）`;
        else {
          if (problem) warnings.push(`${data.unitId}：${problem}，將強制新增`);
          pending.set(key, (pending.get(key) || 0) + 1);
        }
        const same = (await listBy('appointments', ['projectId', '==', projectId], ['unitId', '==', data.unitId]))
          .find(a => !a.isDeleted && a.status === '預約中' && a.bookingType === data.bookingType);
        if (same) warnings.push(`${data.unitId} 已有預約中的${data.bookingType}（${toTaipeiDateStr(same.appointmentDate)} ${same.appointmentTimeSlot}）`);
        if (data.date < today()) warnings.push(`${data.unitId}：預約日期已過`);
        const missing = customFields.filter(f => ['text', 'textarea', 'radio', 'checkbox', 'date', 'address'].includes(f.type) && !(data.customFields || []).some(c => c.label === f.label));
        if (missing.length) warnings.push(`${data.unitId} 未填：${missing.map(f => f.label).join('、')}`);
        if (method?.triggerAuthFlow) warnings.push(`${data.unitId}：「${method.title}」的授權書流程不會啟動，請另備授權書`);
        for (const name of data.inspectors || []) {
          const leave = leaves.find(l => l.date === data.date && l.staffName === name);
          if (leave) warnings.push(`${name} 在 ${data.date} ${LEAVE_TYPE_LABELS[leave.type] || '排休'}`);
        }
      }
      const methodOptions = activeMethods(menuItem).map(m => m.title);
      const values = { ...data, appointmentDate: data.date, appointmentTimeSlot: time };
      const fields = [
        ...ADD_KEYS.filter(k => values[k] || ['bookerName', 'bookerPhone', 'bookerEmail'].includes(k)).map(k => {
          const label = { bookingType: '預約項目', appointmentDate: '預約日期', appointmentTimeSlot: '預約時段', inspectionMethod: '選擇方式', subOption: '子項目', bookerIdNumber: '預約人身分證', agentIdNumber: '受託人身分證', bookingRemarks: '預約備註' }[k]
            || BOOKING_NOTIFY_FIELDS.find(f => f[0] === k)?.[1] || k;
          const type = k === 'appointmentDate' ? 'date' : k === 'inspectionMethod' && methodOptions.length ? 'select' : 'text';
          return field(k, label, null, values[k], type, { ...(type === 'select' ? { options: methodOptions } : {}), ...(['bookingType', 'subOption'].includes(k) ? { editable: false } : {}) });
        }),
        ...(data.inspectors?.length ? [field('inspectors', '驗屋人員', [], data.inspectors, 'multiselect', { options: [...new Set([...(project.inspectionStaff || []), ...data.inspectors])] })] : []),
        // 自訂欄位照實列出，寫入的內容都要在卡片上看得到
        ...(data.customFields || []).map((c, i) => field(`custom:${i}`, c.label, null, Array.isArray(c.value) ? c.value.join('、') : typeof c.value === 'object' && c.value ? Object.values(c.value).filter(Boolean).join(' ') : c.value, 'text', { editable: false })),
        field('notify', '寄送預約成功通知', null, data.notify !== false, 'boolean'),
        ...(data.force ? [field('force', '強制新增', null, true, 'boolean')] : []),
      ];
      const values2 = data.customFields || [];
      const details = Object.fromEntries(values2.map(c => [customFields.find(f => f.label === c.label)?.id, c.value]).filter(([id]) => id));
      rows.push({
        key: `${data.unitId}|${index}`, title: `${data.unitId} ${data.bookingType}`, subtitle: household?.buyerName || '', fields, blocked: blocked || undefined,
        data: { unitId: data.unitId, address: household?.address || '', details, display: values2 },
      });
    }
    warnings.unshift('勾選「寄送預約成功通知」的預約，會寄 Email 給預約人及「驗屋系統信件副本」人員');
    return { rows, warnings: [...new Set(warnings)], highRisk: true };
  },

  async execute({ rows, projectId, user, onProgress }) {
    const added = [];
    let lastAt = new Map();
    const { applied, failed } = await runRows(rows, async row => {
      const unitId = row.data.unitId;
      // 預約文件 ID 以「秒＋戶別」組成，同戶同一秒會互相覆蓋
      const wait = 1100 - (Date.now() - (lastAt.get(unitId) || 0));
      if (wait > 0) await sleep(wait);
      const value = k => after(row, k) ?? '';
      const time = slotKey(value('appointmentTimeSlot'));
      if (!time) throw new Error('時段格式要是 HH:mm');
      const list = () => listBy('appointments', ['projectId', '==', projectId], ['unitId', '==', unitId]);
      const beforeIds = new Set((await list()).map(a => a.id));
      const payload = {
        projectId,
        force: after(row, 'force') === true,
        silent: after(row, 'notify') !== true,
        newBookingData: {
          ...Object.fromEntries(ADD_KEYS.map(k => [k, value(k)])), unitId, address: row.data.address, appointmentTimeSlot: time,
          bookingMethodDetails: row.data.details, bookingMethodDetailsDisplay: row.data.display,
          createdByName: user?.name || '', lastModifiedByName: user?.name || '',
        },
      };
      let note = '';
      let error = null;
      try {
        const result = await addAppointmentAdmin(payload);
        if (result?.status !== 'success') error = new Error(result?.message || '預約失敗');
      } catch (e) { error = e; }
      lastAt.set(unitId, Date.now());
      const created = (await list()).find(a => !beforeIds.has(a.id) && a.status !== '取消');
      if (error) {
        if (!created) throw cleanMessage(error);
        note = '（預約已建立，但通知信可能未寄出）';
      }
      const inspectors = after(row, 'inspectors') || [];
      if (created && inspectors.length) {
        try { await inspectionCalendarApiRouter({ action: 'updateAppointmentInspectors', data: { appointmentId: created.id, inspectors } }); } catch { note += '（驗屋人員指派失敗）'; }
      }
      if (created) added.push({ id: created.id, unitId, bookingType: created.bookingType, date: toTaipeiDateStr(created.appointmentDate), time: created.appointmentTimeSlot });
      return `${row.title}：已新增 ${value('appointmentDate')} ${time}${note}`;
    }, { onProgress });
    return { applied, failed, undo: added.length ? { items: added } : undefined };
  },

  // 復原＝取消剛新增的預約，不寄給預約人
  async undo({ undo, projectId }) {
    const problems = [];
    for (const x of undo.items) {
      const a = await readAppointment(projectId, x.id).catch(() => null);
      if (!a || a.status !== '預約中' || toTaipeiDateStr(a.appointmentDate) !== x.date || a.appointmentTimeSlot !== x.time) { problems.push(`${x.unitId} 的預約已被更動`); continue; }
      const res = await cancelAppointment(x.id, projectId, x.unitId, x.bookingType, { toBooker: false, cc: [] });
      if (res?.status !== 'success') problems.push(`${x.unitId}：${res?.message || '取消失敗'}`);
    }
    return problems.length ? { ok: false, message: problems.join('；') } : { ok: true };
  },
};

// ---- 修改／改期 ----
const UPDATE_PARAMS = {
  date: 'appointmentDate', time: 'appointmentTimeSlot', bookingType: 'bookingType', inspectionMethod: 'inspectionMethod',
  bookerName: 'bookerName', bookerPhone: 'bookerPhone', bookerEmail: 'bookerEmail', bookerIdNumber: 'bookerIdNumber',
  inspectionCompanyName: 'inspectionCompanyName', agentName: 'agentName', agentPhone: 'agentPhone',
};
const LABELS = Object.fromEntries(BOOKING_NOTIFY_FIELDS);
const valueOf = (appointment, key) => (key === 'appointmentDate' ? toTaipeiDateStr(appointment.appointmentDate) : appointment[key] ?? '');
const snapshotOf = (appointment, keys) => Object.fromEntries(keys.map(k => [k, valueOf(appointment, k)]));
const titleOf = a => `${a.unitId} ${a.bookingType}`;

/** 把改期／修改寫回原值；現況要仍是改後的值。一律不寄通知 */
async function revert({ undo, projectId, user }) {
  const problems = [];
  for (const x of undo.items) {
    const a = await readAppointment(projectId, x.id).catch(() => null);
    if (!a || a.status === '取消' || Object.entries(x.after).some(([k, v]) => !sameValue(valueOf(a, k), v))) { problems.push(`${x.unitId} 的預約已被更動`); continue; }
    try {
      await updateAppointment(x.id, { ...x.before, lastModifiedByName: user?.name || '' }, householdId(projectId, x.unitId), {}, false, true);
    } catch (e) { problems.push(`${x.unitId}：${cleanMessage(e).message}`); }
  }
  return problems.length ? { ok: false, message: problems.join('；') } : { ok: true };
}

/** 寫入後記錄改前改後（含自動調整的狀態），供復原 */
async function undoItem(projectId, id, before) {
  const now = await readAppointment(projectId, id);
  const keys = Object.keys(before).filter(k => !sameValue(before[k], valueOf(now, k)));
  return { id, unitId: now.unitId, before: Object.fromEntries(keys.map(k => [k, before[k]])), after: snapshotOf(now, keys) };
}

const resultNote = result => (result?.notify?.error ? '（修改通知寄送失敗）' : result?.notify?.sent ? '（已寄通知）' : '');

const update = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    const rows = [];
    const warnings = [];
    let mandatory = [];
    for (const item of items) {
      const a = await readAppointment(projectId, item.appointmentId);
      const fields = [];
      for (const [param, key] of Object.entries(UPDATE_PARAMS)) {
        if (item[param] === undefined) continue;
        const value = key === 'appointmentTimeSlot' ? slotKey(item[param]) : item[param];
        if (sameValue(valueOf(a, key), value)) continue;
        fields.push(field(key, LABELS[key] || key, valueOf(a, key), value, key === 'appointmentDate' ? 'date' : 'text'));
      }
      const next = { ...snapshotOf(a, Object.values(UPDATE_PARAMS)), ...Object.fromEntries(fields.map(f => [f.key, f.after])) };
      let blocked = '';
      if (a.status === '取消') blocked = '已取消的預約不能修改';
      else if (!fields.length) blocked = '沒有要修改的內容';
      else if (activeItems(project).length && fields.some(f => ['bookingType', 'inspectionMethod'].includes(f.key))) {
        const menuItem = findItem(project, next.bookingType);
        if (!menuItem) blocked = `沒有「${next.bookingType}」這個預約項目`;
        else if (!activeMethods(menuItem).some(m => m.title === next.inspectionMethod)) blocked = `「${next.bookingType}」的方式只有：${activeMethods(menuItem).map(m => m.title).join('、')}`;
      }
      const moved = fields.some(f => ['appointmentDate', 'appointmentTimeSlot'].includes(f.key));
      if (!blocked && moved) {
        const household = await readDoc('households', householdId(projectId, a.unitId));
        const problem = household
          ? await slotProblem({ project, household, projectId, type: next.bookingType, date: next.appointmentDate, time: next.appointmentTimeSlot, method: next.inspectionMethod, excludeId: a.id, grouped: true })
          : `找不到戶別 ${a.unitId}`;
        if (problem && !item.force) blocked = `${problem}（要改請指定強制儲存）`;
        else if (problem) warnings.push(`${a.unitId}：${problem}，將強制儲存`);
        if (a.status === '已完成' && next.appointmentDate >= today()) warnings.push(`${a.unitId}：狀態會由已完成改回預約中`);
        if (a.status === '預約中' && next.appointmentDate < today()) warnings.push(`${a.unitId}：改到過去日期，狀態會改為已完成`);
      }
      if (!blocked && fields.some(f => LABELS[f.key])) {
        const res = await recipients(projectId, a.id);
        mandatory = mandatoryWarning(res);
        fields.push(field('notify', '寄送修改通知', null, item.notify === true, 'boolean'), ...notifyFields(res, item));
      }
      if (item.force) fields.push(field('force', '強制儲存', null, true, 'boolean'));
      rows.push({ key: a.id, title: titleOf(a), subtitle: a.bookerName || '', fields, blocked: blocked || undefined });
    }
    if (rows.some(r => getField(r, 'notify'))) warnings.push('勾選「寄送修改通知」才會寄 Email', ...mandatory);
    return { rows, warnings: [...new Set(warnings)], highRisk: true };
  },

  async execute({ rows, projectId, user, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const a = await readAppointment(projectId, row.key);
      if (a.status === '取消') throw new Error('預約已取消');
      const edits = row.fields.filter(f => Object.values(UPDATE_PARAMS).includes(f.key));
      if (edits.some(f => !sameValue(valueOf(a, f.key), f.before))) throw new Error('資料已被其他人修改');
      const payload = Object.fromEntries(edits.filter(changed).map(f => [f.key, f.after ?? '']));
      if (!Object.keys(payload).length) throw new Error('沒有要修改的內容');
      if ('appointmentTimeSlot' in payload && !slotKey(payload.appointmentTimeSlot)) throw new Error('時段格式要是 HH:mm');
      const before = snapshotOf(a, [...new Set([...Object.keys(payload), 'status'])]);
      const notify = after(row, 'notify') === true ? notifyOf(row) : null;
      let result;
      try {
        result = await updateAppointment(a.id, { ...payload, lastModifiedByName: user?.name || '' }, householdId(projectId, a.unitId), {}, after(row, 'force') === true, !notify, notify);
      } catch (e) { throw cleanMessage(e); }
      undo.push(await undoItem(projectId, a.id, before));
      return `${describeRow({ ...row, fields: edits })}${resultNote(result)}`;
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },

  undo: revert,
};

// ---- 備註與驗屋人員（不寄通知） ----
const note = {
  async prepare({ items, projectId }) {
    const project = await readProject(projectId);
    const leaves = (await listBy('inspectorLeaves', ['projectId', '==', projectId])).filter(l => l.kind !== 'note');
    const rows = [];
    const warnings = [];
    for (const item of items) {
      const a = await readAppointment(projectId, item.appointmentId);
      const household = await readDoc('households', householdId(projectId, a.unitId));
      const fields = [];
      const current = inspectorList(a.inspectors);
      if (item.inspectors) {
        fields.push(field('inspectors', '驗屋人員', current, item.inspectors, 'multiselect', { options: [...new Set([...(project.inspectionStaff || []), ...current, ...item.inspectors])] }));
        const date = toTaipeiDateStr(a.appointmentDate);
        for (const name of item.inspectors) {
          const leave = leaves.find(l => l.date === date && l.staffName === name);
          if (leave) warnings.push(`${name} 在 ${date} ${LEAVE_TYPE_LABELS[leave.type] || '排休'}`);
        }
      }
      if (item.bookingRemarks !== undefined) fields.push(field('bookingRemarks', '預約備註', a.bookingRemarks || '', item.bookingRemarks, 'textarea'));
      if (item.importantRemarks !== undefined) {
        if (!household) throw new Error(`找不到戶別 ${a.unitId}`);
        fields.push(field('importantRemarks', '重要備註', household.remarks || '', item.importantRemarks, 'textarea'));
      }
      rows.push({ key: a.id, title: titleOf(a), subtitle: `${toTaipeiDateStr(a.appointmentDate)} ${a.appointmentTimeSlot || ''}`, fields, blocked: fields.some(changed) ? undefined : '沒有要修改的內容' });
    }
    return { rows, warnings: [...new Set(warnings)] };
  },

  async execute({ rows, projectId, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const a = await readAppointment(projectId, row.key);
      const household = await readDoc('households', householdId(projectId, a.unitId));
      const current = { inspectors: inspectorList(a.inspectors), bookingRemarks: a.bookingRemarks || '', importantRemarks: household?.remarks || '' };
      const edits = row.fields.filter(changed);
      if (!edits.length) throw new Error('沒有要修改的內容');
      if (edits.some(f => !sameValue(current[f.key], f.before))) throw new Error('資料已被其他人修改');
      const values = Object.fromEntries(edits.map(f => [f.key, f.after ?? (f.key === 'inspectors' ? [] : '')]));
      await writeNote(projectId, a, values);
      undo.push({ id: a.id, unitId: a.unitId, before: Object.fromEntries(edits.map(f => [f.key, current[f.key]])), after: values });
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: undo } : undefined };
  },

  async undo({ undo, projectId }) {
    const problems = [];
    for (const x of undo.items) {
      const a = await readAppointment(projectId, x.id).catch(() => null);
      const household = a && await readDoc('households', householdId(projectId, a.unitId));
      const current = a && { inspectors: inspectorList(a.inspectors), bookingRemarks: a.bookingRemarks || '', importantRemarks: household?.remarks || '' };
      if (!a || Object.entries(x.after).some(([k, v]) => !sameValue(current[k], v))) { problems.push(`${x.unitId} 的資料已被更動`); continue; }
      await writeNote(projectId, a, x.before);
    }
    return problems.length ? { ok: false, message: problems.join('；') } : { ok: true };
  },
};

async function writeNote(projectId, a, values) {
  if ('inspectors' in values) await inspectionCalendarApiRouter({ action: 'updateAppointmentInspectors', data: { appointmentId: a.id, inspectors: values.inspectors } });
  const booking = 'bookingRemarks' in values ? { bookingRemarks: values.bookingRemarks } : {};
  const household = 'importantRemarks' in values ? { remarks: values.importantRemarks } : {};
  if (Object.keys(booking).length || Object.keys(household).length) {
    await updateAppointment(a.id, booking, householdId(projectId, a.unitId), household, false, true);
  }
}

// ---- 取消 ----
const cancel = {
  async prepare({ items, projectId }) {
    const rows = [];
    let mandatory = [];
    for (const item of items) {
      const a = await readAppointment(projectId, item.appointmentId);
      const res = await recipients(projectId, a.id);
      mandatory = mandatoryWarning(res);
      rows.push({
        key: a.id, title: titleOf(a), subtitle: `${toTaipeiDateStr(a.appointmentDate)} ${a.appointmentTimeSlot || ''} ${a.bookerName || ''}`,
        fields: [field('status', '狀態', a.status, '取消', 'text', { editable: false }), ...notifyFields(res, item)],
        blocked: a.status === '取消' ? '預約已取消' : undefined,
      });
    }
    return { rows, warnings: ['取消後無法復原', '勾選的收件人會收到取消通知 Email', ...mandatory], highRisk: true, irreversible: true };
  },

  async execute({ rows, projectId, onProgress }) {
    const { applied, failed } = await runRows(rows, async row => {
      const a = await readAppointment(projectId, row.key);
      if (a.status !== getField(row, 'status').before) throw new Error('資料已被其他人修改');
      const res = await cancelAppointment(a.id, projectId, a.unitId, a.bookingType, notifyOf(row));
      if (res?.status !== 'success') throw new Error(res?.message || '取消失敗');
      return `${row.title}：已取消`;
    }, { onProgress });
    return { applied, failed };
  },
};

// ---- 還原改期 ----
const restore = {
  async prepare({ items, projectId }) {
    const rows = [];
    let mandatory = [];
    for (const item of items) {
      const a = await readAppointment(projectId, item.appointmentId);
      const history = a.scheduleHistory || [];
      const entry = item.historyId ? history.find(e => e.id === item.historyId) : history[history.length - 1];
      const res = await recipients(projectId, a.id);
      mandatory = mandatoryWarning(res);
      let blocked = '';
      if (a.status === '取消') blocked = '已取消的預約無法還原';
      else if (!entry?.fromDate) blocked = '沒有可還原的改期紀錄';
      rows.push({
        key: a.id, title: titleOf(a), subtitle: a.bookerName || '', blocked: blocked || undefined, data: { historyId: entry?.id },
        fields: blocked ? [] : [
          field('appointmentDate', '預約日期', toTaipeiDateStr(a.appointmentDate), entry.fromDate, 'date', { editable: false }),
          field('appointmentTimeSlot', '預約時段', a.appointmentTimeSlot || '', entry.fromTime || a.appointmentTimeSlot || '', 'text', { editable: false }),
          field('notify', '寄送修改通知', null, item.notify === true, 'boolean'), ...notifyFields(res, item),
          ...(item.force ? [field('force', '強制還原', null, true, 'boolean')] : []),
        ],
      });
    }
    return { rows, warnings: ['還原到過去日期會改為已完成，今天之後改為預約中', '勾選「寄送修改通知」才會寄 Email', ...mandatory], highRisk: true };
  },

  async execute({ rows, projectId, user, onProgress }) {
    const undo = [];
    const { applied, failed } = await runRows(rows, async row => {
      const a = await readAppointment(projectId, row.key);
      const edits = row.fields.filter(f => ['appointmentDate', 'appointmentTimeSlot'].includes(f.key));
      if (edits.some(f => !sameValue(valueOf(a, f.key), f.before))) throw new Error('資料已被其他人修改');
      const before = snapshotOf(a, ['appointmentDate', 'appointmentTimeSlot', 'status']);
      const notify = after(row, 'notify') === true ? notifyOf(row) : null;
      let result;
      try {
        result = await restoreAppointmentSchedule({ appointmentId: a.id, householdDocId: householdId(projectId, a.unitId), historyId: row.data.historyId, modifiedByName: user?.name, force: after(row, 'force') === true, notify });
      } catch (e) { throw cleanMessage(e); }
      undo.push(await undoItem(projectId, a.id, before));
      return `${describeRow({ ...row, fields: changedFields({ fields: edits }) })}${resultNote(result)}`;
    }, { onProgress });
    return { applied, failed, undo: undo.length ? { items: clone(undo) } : undefined };
  },

  undo: revert,
};

export default {
  'booking.add_appointment': add,
  'booking.update_appointment': update,
  'booking.update_note': note,
  'booking.cancel_appointment': cancel,
  'booking.restore_schedule': restore,
};
