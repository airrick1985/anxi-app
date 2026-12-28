// 簽約客戶管理：戶別（已簽約的客戶）、交接、負責客服
//
// 已簽約的判定沿用銷控狀態分類（建案可在銷控設定覆蓋）。每戶的客服狀態存在 units/{unitId}：
//   沒有文件或 closed → 待交接（銷售尚未移交）；handed → 已移交，等客服接手；active → 客服負責中
// cycle 代表「這一任買方」：退戶後換新的 cycle，備註、案件、文件都帶 cycle，新買方不會看到前一位的資料。

const { HttpsError } = require('firebase-functions/v2/https');
const { classifyCommitment, buildCommitmentOverrides } = require('../utils/salesStatusGroups');
const { summarizePaymentRecords, splitPaymentRecords, recordDueState, taipeiToday, isPaidRecord } = require('../utils/paymentRecordStatus');
const { normalizeSalespersons } = require('../utils/salesperson');
const bindings = require('../customerLine/store');
const { channelOfProject } = require('../customerLine/channels');
const { col, projectRef, text, newId, isDocId, seal, open, toMillis, toIso, FieldValue, commitAll } = require('./db');
const { logData } = require('./logs');

const UNIT_FIELDS = [
  'unitId', 'building', 'floor', 'buyerName', 'buyerPhone', 'salesperson', 'salespersonUserKey', 'salesStatus_backend', 'paymentRecords',
];
const OPEN_CASE = ['new', 'doing', 'waiting'];
const MAX_UNITS = 500;

const householdRef = (db, projectId, unitId) => db.collection('salesHouseholds').doc(`${projectId}_${unitId}`);

async function statusOverrides(db, projectId) {
  const snap = await db.collection('salesParameters').where('projectId', '==', projectId).get();
  return buildCommitmentOverrides(snap.docs.map(d => d.data()));
}

const isCustomer = (household, overrides) => classifyCommitment(household?.salesStatus_backend, overrides) === 'signed';

async function loadHouseholds(db, projectId) {
  const snap = await db.collection('salesHouseholds').where('projectId', '==', projectId).select(...UNIT_FIELDS).get();
  return snap.docs.map(d => d.data()).filter(h => isDocId(text(h.unitId)));
}

const stateOf = unit => (unit && ['handed', 'active'].includes(unit.state) ? unit.state : 'pending');

/** 第一次使用時，把當時已簽約的戶別都算成客服已接手；之後新簽約的才需要移交 */
async function ensureInit(db, projectId) {
  const ref = projectRef(db, projectId);
  const snap = await ref.get();
  if (snap.exists && snap.data().initializedAt) return;
  const [households, overrides, existing] = await Promise.all([loadHouseholds(db, projectId), statusOverrides(db, projectId), col.units(db, projectId).get()]);
  const known = new Set(existing.docs.map(d => d.id));
  await commitAll(db, households.filter(h => isCustomer(h, overrides) && !known.has(text(h.unitId))).map(h => batch => batch.set(
    col.units(db, projectId).doc(text(h.unitId)),
    { unitId: text(h.unitId), state: 'active', via: 'init', cycle: newId(), assigneeKey: null, assigneeName: '', createdAt: FieldValue.serverTimestamp() },
  )));
  await ref.set({ initializedAt: FieldValue.serverTimestamp() }, { merge: true });
}

/** 取得戶別的客服狀態；還沒有文件時建立（待交接） */
async function ensureUnit(db, projectId, unitId) {
  const ref = col.units(db, projectId).doc(unitId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (snap.exists) return { ref, ...snap.data() };
    const data = { unitId, state: 'pending', cycle: newId(), assigneeKey: null, assigneeName: '', createdAt: FieldValue.serverTimestamp() };
    tx.set(ref, data);
    return { ref, ...data };
  });
}

/** 只有已簽約的戶別才能操作；回傳銷控資料與客服狀態 */
async function requireCustomerUnit(db, projectId, unitId) {
  const id = text(unitId);
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少戶別');
  const [snap, overrides] = await Promise.all([householdRef(db, projectId, id).get(), statusOverrides(db, projectId)]);
  if (!snap.exists) throw new HttpsError('not-found', '找不到這一戶');
  if (!isCustomer(snap.data(), overrides)) throw new HttpsError('failed-precondition', `${id} 目前不是已簽約的客戶`);
  return { household: snap.data(), unit: await ensureUnit(db, projectId, id) };
}

// ───────── 繳款 ─────────

/** 給客戶看的期別名稱：備註可能是內部註記，不使用 */
const publicPeriod = record => text(record?.period) || '款項';

function paymentSummary(records, today = taipeiToday()) {
  const s = summarizePaymentRecords(records, today);
  let state = s.dueState;
  if (state === 'none' && s.paidCount) state = 'cleared';
  return {
    state, paidYuan: s.paidYuan, pendingYuan: s.pendingYuan, overdueCount: s.overdueCount, plannedCount: s.plannedCount,
    next: s.next ? {
      recordId: s.next.record.id, period: publicPeriod(s.next.record), expectedDate: s.next.record.expectedDate,
      amount: Number(s.next.record.expectedAmount) || null, label: s.next.label, daysLeft: s.next.daysLeft,
    } : null,
  };
}

const presentRecord = (r, today) => ({
  id: r.id, period: text(r.period), note: text(r.note), expectedDate: r.expectedDate || null, expectedAmount: Number(r.expectedAmount) || null,
  date: r.date || null, amount: Number(r.amount) || null, paid: isPaidRecord(r), ...recordDueState(r, today),
  file: r.file?.webViewLink ? { name: r.file.fileName || '憑證', url: r.file.webViewLink } : null,
});

function paymentList(records, today = taipeiToday()) {
  const { planned, paid } = splitPaymentRecords(records);
  return { planned: planned.map(r => presentRecord(r, today)), paid: paid.map(r => presentRecord(r, today)) };
}

// ───────── 總覽 ─────────

async function bindingMap(db, projectId) {
  const [channel, snap] = await Promise.all([
    channelOfProject(projectId), db.collection(bindings.BINDINGS).where('projectId', '==', projectId).get(),
  ]);
  const map = new Map();
  if (channel) snap.docs.forEach((d) => { if (bindings.isBound(d.data(), channel.botUserId)) map.set(d.data().unitId, d.data()); });
  return { channel, map };
}

const lineState = binding => (!binding ? 'none' : (binding.blocked === true ? 'blocked' : 'bound'));

/** 客戶上傳、還沒處理的匯款證明 [紀錄 id, 內容] */
const openProofs = unit => Object.entries(unit?.proofs || {}).filter(([, v]) => v?.at && !v.dismissedAt);
function proofCount(unit, records) {
  const open = openProofs(unit);
  if (!open.length) return 0;
  const planned = new Set(splitPaymentRecords(records).planned.map(r => String(r.id)));
  return open.filter(([id]) => planned.has(id)).length;
}

async function overview(db, projectId, { init = true } = {}) {
  if (init) await ensureInit(db, projectId); // 只讀查詢（全站 AI 助理）不建立資料
  const [households, overrides, units, { channel, map }, threads, cases, todos] = await Promise.all([
    loadHouseholds(db, projectId), statusOverrides(db, projectId), col.units(db, projectId).get(), bindingMap(db, projectId),
    col.threads(db, projectId).select('needsReply', 'pendingCount', 'lastAt').get(),
    col.cases(db, projectId).where('status', 'in', OPEN_CASE).get(), col.todos(db, projectId).where('done', '==', false).get(),
  ]);
  const unitMap = new Map(units.docs.map(d => [d.id, d.data()]));
  const threadMap = new Map(threads.docs.map(d => [d.id, d.data()]));
  const countOf = (snap) => {
    const map2 = new Map();
    snap.docs.forEach((d) => {
      const { unitId, cycle } = d.data();
      if (unitId && unitMap.get(unitId)?.cycle === cycle) map2.set(unitId, (map2.get(unitId) || 0) + 1);
    });
    return map2;
  };
  const caseCount = countOf(cases);
  const todoCount = countOf(todos);
  const today = taipeiToday();
  const rows = households.map((h) => {
    const unitId = text(h.unitId);
    const base = { unitId, building: text(h.building), floor: text(h.floor), salesStatus: text(h.salesStatus_backend), customer: isCustomer(h, overrides) };
    if (!base.customer) return base; // 還沒簽約：不是客服的客戶，不回傳個資
    const unit = unitMap.get(unitId);
    const binding = map.get(unitId);
    const thread = binding ? threadMap.get(binding.userHash) : null;
    return {
      ...base, buyerName: text(h.buyerName), buyerPhone: text(h.buyerPhone), salesperson: normalizeSalespersons(h.salesperson),
      state: stateOf(unit), assigneeKey: unit?.assigneeKey || null, assigneeName: unit?.assigneeName || '', remindPaused: unit?.remindPaused === true,
      line: lineState(binding), threadId: binding?.userHash || null,
      needsReply: thread?.needsReply === true, pendingCount: thread?.needsReply ? thread.pendingCount || 1 : 0, lastAt: toIso(thread?.lastAt),
      pay: paymentSummary(h.paymentRecords, today), openCases: caseCount.get(unitId) || 0, openTodos: todoCount.get(unitId) || 0, proofs: proofCount(unit, h.paymentRecords),
    };
  });
  return { channelName: channel?.displayName || '', lineReady: !!channel, rows };
}

/** 交屋進度：回傳預約與交屋開關，狀態由前端用交屋控管表同一套規則推導 */
async function handoverProgress(db, projectId) {
  const [project, households, appointments] = await Promise.all([
    db.collection('projects').doc(projectId).get(),
    db.collection('households').where('projectId', '==', projectId).select('unitId', '交屋').get(),
    db.collection('appointments').where('projectId', '==', projectId).select('unitId', 'bookingType', 'appointmentDate', 'appointmentTimeSlot', 'status').get(),
  ]);
  const p = project.data() || {};
  const units = {};
  const at = id => (units[id] = units[id] || { handover: null, bookings: {} });
  households.docs.forEach((d) => { if (d.data().unitId) at(d.data().unitId).handover = d.data()['交屋'] ?? null; });
  appointments.docs.forEach((d) => {
    const a = d.data();
    if (!a.unitId || !a.bookingType || /取消|刪除/.test(text(a.status))) return;
    const list = (at(a.unitId).bookings[a.bookingType] = at(a.unitId).bookings[a.bookingType] || []);
    list.push({ date: toIso(a.appointmentDate), timeSlot: text(a.appointmentTimeSlot), status: text(a.status) });
  });
  return { config: { bookingMenu: (p.bookingMenu || []).map(i => ({ title: i?.title, deleted: i?.deleted === true })), bookingTypes: p.bookingTypes || null, handoverBoard: p.handoverBoard || null }, units };
}

// ───────── 交接與指派 ─────────

const unitIdsOf = (value) => {
  const ids = [...new Set((Array.isArray(value) ? value : [value]).map(text).filter(isDocId))];
  if (!ids.length) throw new HttpsError('invalid-argument', '請選擇戶別');
  if (ids.length > MAX_UNITS) throw new HttpsError('invalid-argument', `一次最多 ${MAX_UNITS} 戶`);
  return ids;
};

/** 銷售移交：填交接事項；客服已接手的戶別也能補充 */
async function handover(db, projectId, user, { unitId, note }) {
  const message = text(note).slice(0, 2000);
  const { household, unit } = await requireCustomerUnit(db, projectId, unitId);
  const state = unit.state === 'active' ? 'active' : 'handed';
  if (state === 'active' && !message) throw new HttpsError('invalid-argument', '請輸入交接事項');
  await unit.ref.set({
    state,
    handover: { noteEnc: message ? await seal(message) : null, byKey: user.userKey, byName: user.name, at: FieldValue.serverTimestamp() },
  }, { merge: true });
  await col.logs(db, projectId).add(await logData({ user, action: state === 'active' ? 'handover-note' : 'handover', unitId: unit.unitId, summary: message }));
  return { household, unit: { ...unit, state }, note: message, first: unit.state !== 'handed' && state === 'handed' };
}

async function handoverInfo(db, projectId, unitId) {
  const id = text(unitId);
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少戶別');
  await ensureInit(db, projectId);
  const [household, overrides, snap] = await Promise.all([householdRef(db, projectId, id).get(), statusOverrides(db, projectId), col.units(db, projectId).doc(id).get()]);
  const unit = snap.exists ? snap.data() : null;
  const current = unit && unit.state !== 'closed' ? unit : null;
  return {
    customer: household.exists && isCustomer(household.data(), overrides), state: stateOf(current), assigneeName: current?.assigneeName || '',
    note: await open(current?.handover?.noteEnc) || '', byName: current?.handover?.byName || '', at: toIso(current?.handover?.at),
  };
}

/** 指派負責客服，或接手；assignee 為 null 代表不指定 */
async function assign(db, projectId, user, { unitIds, assignee, accept = false }) {
  const ids = unitIdsOf(unitIds);
  const units = await Promise.all(ids.map(id => ensureUnit(db, projectId, id)));
  const writes = [];
  for (const unit of units) {
    const patch = {};
    if (accept && unit.state !== 'active') Object.assign(patch, { state: 'active', acceptedByKey: user.userKey, acceptedByName: user.name, acceptedAt: FieldValue.serverTimestamp() });
    if (assignee !== undefined) Object.assign(patch, { assigneeKey: assignee?.userKey || null, assigneeName: assignee?.name || '' });
    if (!Object.keys(patch).length) continue;
    writes.push(batch => batch.set(unit.ref, patch, { merge: true }));
  }
  if (!writes.length) return 0;
  await commitAll(db, writes);
  await col.logs(db, projectId).add(await logData({
    user, action: accept ? 'accept' : 'assign', unitIds: ids, summary: assignee === undefined ? '' : (assignee ? `負責客服：${assignee.name}` : '取消指定負責客服'),
  }));
  return writes.length;
}

async function setRemindPaused(db, projectId, user, { unitId, paused }) {
  const { unit } = await requireCustomerUnit(db, projectId, unitId);
  await unit.ref.set({ remindPaused: paused === true }, { merge: true });
  await col.logs(db, projectId).add(await logData({ user, action: paused ? 'remind-pause' : 'remind-resume', unitId: unit.unitId }));
}

// ───────── 退戶與復原 ─────────

/** 退戶：結束這一任買方的客服狀態，與退戶寫在同一個 batch */
async function addCloseToBatch(db, batch, { projectId, unitId, cancelledDocId, operatorName }) {
  const ref = col.units(db, projectId).doc(unitId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().state === 'closed') return false;
  const { state, cycle, assigneeKey = null, assigneeName = '', handover: note = null, remindPaused = false } = snap.data();
  batch.set(ref, {
    state: 'closed', cycle: newId(), assigneeKey: null, assigneeName: '', handover: null, remindPaused: false,
    released: { cancelledDocId, state, cycle, assigneeKey, assigneeName, handover: note, remindPaused }, closedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  batch.set(col.logs(db, projectId).doc(), await logData({ user: { name: operatorName }, action: 'cancelled', unitId }));
  return true;
}

/** 復原退戶：戶別還沒交接給新買方時恢復原本的狀態 */
async function restoreClosed(db, { projectId, unitId, cancelledDocId, operatorName }) {
  const ref = col.units(db, projectId).doc(unitId);
  const restored = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() : null;
    if (data?.state !== 'closed' || data.released?.cancelledDocId !== cancelledDocId) return false;
    const { cancelledDocId: _omit, ...previous } = data.released;
    tx.set(ref, { ...previous, released: null, closedAt: null }, { merge: true });
    return true;
  });
  if (restored) await col.logs(db, projectId).add(await logData({ user: { name: operatorName }, action: 'restored', unitId }));
  return restored;
}

module.exports = {
  openProofs,
  OPEN_CASE, householdRef, statusOverrides, isCustomer, loadHouseholds, stateOf, ensureInit, ensureUnit, requireCustomerUnit, publicPeriod,
  paymentSummary, paymentList, bindingMap, lineState, overview, handoverProgress, unitIdsOf, handover, handoverInfo, assign, setRemindPaused,
  addCloseToBatch, restoreClosed, toMillis,
};
