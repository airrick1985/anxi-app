// 繳款紀錄的寫入：銷控與客服都走這裡。同一個交易內檢查「改已繳要填原因」、寫回戶別、留下修改紀錄。
//
// projects/{projectId}/paymentLogs/{id}：每次修改的前後內容，復原也靠它；cancel_{退戶編號} 是退戶的分界，
// 分界之前屬於前一位買方，不顯示也不能復原。
// 本案有使用簽約客戶管理時，同時寫一筆到客服的「紀錄」。

const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { isPaidRecord } = require('../utils/paymentRecordStatus');
const { SHEET_SYNC_SKIP_FIELD } = require('../utils/sheetSyncSkip');
const { col, isDocId, toMillis, toIso, bump, eachLimit } = require('../customerCare/db');
const { logData } = require('../customerCare/logs');
const { isActive } = require('../customerCare/hooks');
const { householdRef, statusOverrides, isCustomer } = require('../customerCare/units');
const { diffRecords, touchesPaid, sameContent, summaryOf, text, fileIdOf } = require('./record');
const proof = require('./proof');

const REASON_MAX = 200;
const MAX_UNIT_LOGS = 200;
const logsRef = (db, projectId) => db.collection('projects').doc(projectId).collection('paymentLogs');

const reasonRequired = () => new HttpsError('failed-precondition', '修改或刪除已繳款，請填寫原因', { reason: 'reason-required' });
const notFound = () => new HttpsError('not-found', '找不到這筆繳款紀錄，可能已被刪除，請重新整理');

/** 修改紀錄的內容；changes 是 [{ id, before, after }] */
function logEntry(ctx, { unitId, action, changes, reason = '', batchId = null, ...extra }) {
  return {
    unitId, action, changes: changes.map(c => ({ id: c.id, before: c.before || null, after: c.after || null })), summary: summaryOf(changes), reason, batchId,
    operatorKey: ctx.user.userKey || null, operatorName: ctx.user.name || '系統', via: ctx.via, at: FieldValue.serverTimestamp(), undoneAt: null, ...extra,
  };
}

const careLog = (ctx, { unitId, action, changes, reason }) => logData({
  user: ctx.user, action, unitId, summary: [summaryOf(changes), reason && `原因：${reason}`].filter(Boolean).join('\n'),
});

/** 內容改變時憑證檔名也跟著改；Drive 上的檔名在寫入成功後由 settleFiles 更新 */
function withFileNames(unitId, records, before) {
  const old = new Map(before.filter(r => r?.id).map(r => [r.id, r]));
  return records.map((r) => {
    const prev = old.get(r?.id);
    if (!prev || !fileIdOf(r) || fileIdOf(prev) !== fileIdOf(r) || !isPaidRecord(r) || proof.proofName(unitId, prev, '') === proof.proofName(unitId, r, '')) return r;
    return { ...r, file: proof.renamedFile(unitId, r) };
  });
}

/** 讀取戶別並確認可以操作；上傳檔案前先檢查用，寫入時交易內會再檢查一次 */
async function loadUnit(db, ctx, unitId) {
  const id = text(unitId);
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少戶別');
  const [snap, overrides] = await Promise.all([householdRef(db, ctx.projectId, id).get(), ctx.via === 'care' ? statusOverrides(db, ctx.projectId) : null]);
  if (!snap.exists) throw new HttpsError('not-found', `找不到戶別 ${id}`);
  if (overrides && !isCustomer(snap.data(), overrides)) throw new HttpsError('failed-precondition', `${id} 目前不是已簽約的客戶`);
  return { unitId: id, household: snap.data(), records: (snap.data().paymentRecords || []).filter(Boolean) };
}

/**
 * 修改一戶的繳款紀錄。
 * @param {{ projectId: string, user: object, via: 'care'|'sales' }} ctx
 * @param {(records: object[], household: object, tx: object) => object[]|null} fn 回傳新的清單；null 代表不變。可能重跑，不要有副作用
 * @param {{ action: string, reason?: string, batchId?: string, skipSheet?: string, log?: object }} options
 */
async function changeUnit(db, ctx, unitId, fn, { action, reason = '', batchId = null, skipSheet = null, log = {} }) {
  const id = text(unitId);
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少戶別');
  const why = text(reason).slice(0, REASON_MAX);
  const [careActive, overrides] = await Promise.all([isActive(db, ctx.projectId), ctx.via === 'care' ? statusOverrides(db, ctx.projectId) : null]);
  const ref = householdRef(db, ctx.projectId, id);
  const result = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw new HttpsError('not-found', `找不到戶別 ${id}`);
    const household = snap.data();
    if (overrides && !isCustomer(household, overrides)) throw new HttpsError('failed-precondition', `${id} 目前不是已簽約的客戶`);
    const before = Array.isArray(household.paymentRecords) ? household.paymentRecords : [];
    const next = await fn(before, household, tx);
    const records = next && withFileNames(id, next, before);
    const changes = records ? diffRecords(before, records) : [];
    if (!changes.length) return { household, records: before, changes, logId: null };
    if (!why && changes.some(touchesPaid)) throw reasonRequired();
    const entry = { unitId: id, action, changes, reason: why, batchId, ...log };
    const care = careActive && !batchId ? await careLog(ctx, entry) : null;
    const logDoc = logsRef(db, ctx.projectId).doc();
    tx.update(ref, { paymentRecords: records, ...(skipSheet ? { [SHEET_SYNC_SKIP_FIELD]: skipSheet } : {}) });
    tx.set(logDoc, logEntry(ctx, entry));
    if (care) tx.set(col.logs(db, ctx.projectId).doc(), care);
    return { household, records, changes, logId: logDoc.id };
  });
  if (careActive && result.changes.length && !batchId) await bump(db, ctx.projectId);
  return result;
}

/** 紀錄寫入後整理 Drive 憑證：刪掉的移到垃圾桶、復原的拿回來、內容改了就改檔名。更換憑證時舊檔保留 */
async function settleFiles(changes, uploaded = []) {
  const result = { fileWarning: false, renameWarning: false };
  await eachLimit(changes, 5, async ({ before, after }) => {
    const [from, to] = [fileIdOf(before), fileIdOf(after)];
    if (from && !to) result.fileWarning = !(await proof.setTrashed(from, true)) || result.fileWarning;
    else if (!from && to && !uploaded.includes(to)) result.fileWarning = !(await proof.setTrashed(to, false)) || result.fileWarning;
    else if (from && from === to && before.file.fileName !== after.file.fileName) result.renameWarning = !(await proof.rename(to, after.file.fileName)) || result.renameWarning;
  });
  return result;
}

// ───────── 修改紀錄與復原 ─────────

/** 這一戶目前買方的起點：最近一次沒有被復原的退戶時間 */
const cycleStart = docs => Math.max(0, ...docs.filter(d => d.data().action === 'cancelled' && !d.data().restored).map(d => toMillis(d.data().at) || 0));

async function unitLogDocs(db, projectId, unitId) {
  const { docs } = await logsRef(db, projectId).where('unitId', '==', unitId).get();
  const from = cycleStart(docs);
  return docs.filter(d => d.data().action !== 'cancelled' && (toMillis(d.data().at) || Date.now()) > from);
}

const findById = (records, id) => (records || []).find(r => r?.id === id) || null;
const canUndo = (log, records) => !log.undoneAt && log.action !== 'payment-undo' && log.changes.every(c => sameContent(findById(records, c.id), c.after));

async function listUnitLogs(db, ctx, unitId) {
  const id = text(unitId);
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少戶別');
  const [docs, household] = await Promise.all([unitLogDocs(db, ctx.projectId, id), householdRef(db, ctx.projectId, id).get()]);
  const records = household.data()?.paymentRecords;
  return docs.sort((a, b) => (toMillis(b.data().at) || 0) - (toMillis(a.data().at) || 0)).slice(0, MAX_UNIT_LOGS).map((d) => {
    const log = d.data();
    return {
      id: d.id, action: log.action, summary: log.summary, reason: log.reason || '', operatorName: log.operatorName, at: toIso(log.at), batchId: log.batchId || null,
      undone: !!log.undoneAt, undoable: canUndo(log, records),
    };
  });
}

/** 還原一筆修改；復原後的時間要更新，正在編輯的人才會發現內容變了 */
function revertChange(records, change, nowIso) {
  const index = records.findIndex(r => r?.id === change.id);
  if (!change.before) return records.filter((_, i) => i !== index);
  const restored = { ...change.before, updatedAt: nowIso };
  return index < 0 ? [...records, restored] : records.map((r, i) => (i === index ? restored : r));
}

/**
 * 復原一次修改。partial：之後又改過的跳過並回報（Excel 整批復原）；否則只要有一筆改過就不復原
 * @returns {{ records, changes, skipped: object[] }}
 */
async function undoLog(db, ctx, logId, { partial = false, batchId = null, skipSheet = null } = {}) {
  if (!isDocId(logId)) throw new HttpsError('invalid-argument', '缺少修改紀錄');
  const ref = logsRef(db, ctx.projectId).doc(logId);
  const first = (await ref.get()).data();
  if (!first || first.action === 'cancelled') throw new HttpsError('not-found', '找不到這筆修改紀錄');
  if (!(await unitLogDocs(db, ctx.projectId, first.unitId)).some(d => d.id === logId)) throw new HttpsError('failed-precondition', '這是前一位買方的紀錄，不能復原');
  let skipped = [];
  const result = await changeUnit(db, ctx, first.unitId, async (records, household, tx) => {
    const log = (await tx.get(ref)).data();
    if (log.undoneAt || log.action === 'payment-undo') throw new HttpsError('failed-precondition', '這次修改已經復原過了');
    skipped = log.changes.filter(c => !sameContent(findById(records, c.id), c.after));
    if (skipped.length && !partial) throw new HttpsError('failed-precondition', '之後又修改過，不能復原');
    const nowIso = new Date().toISOString();
    const next = log.changes.filter(c => !skipped.includes(c)).reverse().reduce((list, c) => revertChange(list, c, nowIso), records);
    if (skipped.length < log.changes.length) tx.set(ref, { undoneAt: Timestamp.now(), undoneByName: ctx.user.name || '' }, { merge: true });
    return next;
  }, { action: 'payment-undo', reason: '復原先前的修改', batchId, skipSheet, log: { undoOf: logId } });
  return { ...result, skipped, unitId: first.unitId, ...await settleFiles(result.changes) };
}

// ───────── 其他功能的銜接 ─────────

/** 不經過 changeUnit 的寫入（批次新增預計繳款）：補上同樣的修改紀錄 */
const addLogToTx = (db, ctx, tx, entry) => tx.set(logsRef(db, ctx.projectId).doc(), logEntry(ctx, entry));

/** 整批操作：客服的「紀錄」只留一筆，明細在各戶的修改紀錄 */
async function addBatchCareLog(db, ctx, { action, unitIds, summary }) {
  if (!await isActive(db, ctx.projectId)) return;
  await col.logs(db, ctx.projectId).add(await logData({ user: ctx.user, action, unitIds, summary }));
  await bump(db, ctx.projectId);
}

const cancelDocId = cancelledDocId => `cancel_${cancelledDocId}`;
/** 退戶：之前的修改紀錄屬於前一位買方 */
function addCancelToBatch(db, batch, { projectId, unitId, cancelledDocId }) {
  batch.set(logsRef(db, projectId).doc(cancelDocId(cancelledDocId)), { unitId, action: 'cancelled', restored: false, at: FieldValue.serverTimestamp() });
}
async function onRestored(db, { projectId, cancelledDocId }) {
  const ref = logsRef(db, projectId).doc(cancelDocId(cancelledDocId));
  try { if ((await ref.get()).exists) await ref.set({ restored: true }, { merge: true }); } catch (e) { console.error(`[payments] 復原退戶後處理失敗: ${e.message}`); }
}

module.exports = {
  logsRef, reasonRequired, notFound, loadUnit, changeUnit, settleFiles, listUnitLogs, undoLog, addLogToTx, addBatchCareLog, addCancelToBatch, onRestored,
};
