// 簽約客戶管理：客戶頁（一戶的完整資料）與戶別相關的共用讀取
const { bindingRef, readProfile, isBound } = require('../customerLine/store');
const { channelOfProject } = require('../customerLine/channels');
const { normalizeSalespersons } = require('../utils/salesperson');
const { dealTotalWan } = require('../utils/dealTotal');
const { col, text, open, toIso } = require('./db');
const units = require('./units');
const tasks = require('./tasks');
const { proofTimes } = require('./proofs');
const { unitLogs } = require('./logs');

const dateText = (v) => {
  if (!v) return null;
  if (typeof v.toDate === 'function') return v.toDate().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
  return String(v).slice(0, 10).replace(/\//g, '-') || null;
};

/** 這一戶的預約（不含已取消），由新到舊 */
async function bookingsOf(db, projectId, unitId) {
  const { docs } = await db.collection('appointments').where('projectId', '==', projectId).where('unitId', '==', unitId).get();
  return docs.map(d => d.data()).filter(a => a.bookingType && !/取消|刪除/.test(text(a.status)))
    .map(a => ({ type: text(a.bookingType), date: dateText(a.appointmentDate), timeSlot: text(a.appointmentTimeSlot), status: text(a.status), method: text(a.inspectionMethod) }))
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

async function lineOf(db, projectId, unitId) {
  const [channel, snap] = await Promise.all([channelOfProject(projectId), bindingRef(db, projectId, unitId).get()]);
  if (!channel || !isBound(snap.data(), channel.botUserId)) return { ready: !!channel, state: 'none', threadId: null, name: '', pictureUrl: null, boundAt: null };
  const profile = await readProfile(snap.data());
  return { ready: true, state: units.lineState(snap.data()), threadId: snap.data().userHash, name: profile?.name || '', pictureUrl: profile?.pictureUrl || null, boundAt: toIso(snap.data().boundAt) };
}

const isoMap = value => Object.fromEntries(Object.entries(value || {}).map(([k, v]) => [k, toIso(v)]));

async function unitDetail(db, projectId, unitId) {
  const { household: h, unit } = await units.requireCustomerUnit(db, projectId, unitId);
  const id = unit.unitId;
  const [parkings, line, bookings, docs, cases, todos, notes, logs, note] = await Promise.all([
    db.collection('salesParkings').where('projectId', '==', projectId).where('buyerUnitId', '==', id).get(), lineOf(db, projectId, id), bookingsOf(db, projectId, id),
    tasks.listDocs(db, projectId, id, unit.cycle), tasks.listCases(db, projectId, { unitId: id }), tasks.listTodos(db, projectId, { unitId: id }), tasks.listNotes(db, projectId, id, unit.cycle),
    unitLogs(db, projectId, id), open(unit.handover?.noteEnc),
  ]);
  const address = [h.buyerMailingAddressCity, h.buyerMailingAddressDistrict, h.buyerMailingAddressDetail].map(text).join('');
  return {
    unitId: id, building: text(h.building), floor: text(h.floor), salesStatus: text(h.salesStatus_backend),
    state: units.stateOf(unit), assigneeKey: unit.assigneeKey || null, assigneeName: unit.assigneeName || '', remindPaused: unit.remindPaused === true,
    acceptedByName: unit.acceptedByName || '', acceptedAt: toIso(unit.acceptedAt), handover: unit.handover ? { note: note || '', byName: unit.handover.byName || '', at: toIso(unit.handover.at) } : null,
    buyer: {
      name: text(h.buyerName), phone: text(h.buyerPhone), email: text(h.buyerEmail), address, salesperson: normalizeSalespersons(h.salesperson), signedAt: dateText(h.payment_contract_date),
      parkings: parkings.docs.map(d => text(d.data().spotId || d.data().number)).filter(Boolean),
    },
    driveFolderUrl: text(h.driveFolderUrl),
    dealWan: dealTotalWan(h, parkings.docs.map(d => d.data())),
    payments: { ...units.paymentList(h.paymentRecords), records: (h.paymentRecords || []).filter(Boolean), summary: units.paymentSummary(h.paymentRecords) }, proofs: proofTimes(unit), reminded: isoMap(unit.reminded),
    line, bookings, docs, cases, todos, notes, logs,
  };
}

module.exports = { unitDetail, bookingsOf, lineOf };
