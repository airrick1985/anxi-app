// 全案價格快照：Firestore 讀寫與 scheduledUpdateApi 的快照 action（比對與還原規則見 ./priceSnapshot.js）
//
// 集合 priceSnapshots/{snapshotId}
//   projectId, source: 'beforeJob' | 'afterJob' | 'manual' | 'beforeRestore', auto（自動快照不可刪）, note,
//   unitCount, parkingCount, chunkCount, jobId／jobType／jobSummary／jobRunAt（排程快照）,
//   restoreOf／restoreOfAt（還原前快照：被還原的快照）, restores（用此快照還原的紀錄，最近 20 筆）, createdAt, createdBy
//   子集合 chunks/{h0000 | p0000}：{ kind, index, rows }，每塊最多 400 列（避免單一文件超過 1MB）
// 排程文件記 snapshotBeforeId／snapshotAfterId；自動快照失敗只記 snapshotBeforeError／snapshotAfterError，不影響排程。
// 權限由 scheduledUpdateApi 入口的 getAccess 統一檢查（本檔只處理同建案的快照）。

const { HttpsError } = require('firebase-functions/v2/https');
const { FieldPath, FieldValue, Timestamp } = require('@google-cloud/firestore');
const {
  buildSnapshotRows, chunkSnapshotRows, mergeSnapshotChunks, diffSnapshot, defaultRestoreIds, planSnapshotRestore,
} = require('./priceSnapshot');

const COLLECTION = 'priceSnapshots';
const CHUNK_ROWS = 400;
const CHUNKS_PER_BATCH = 8;
const WRITES_PER_BATCH = 400;
const LIST_LIMIT = 300;
const RESTORE_LOG_LIMIT = 20;
const SKIP_LIMIT = 500;
const SYSTEM_ACTOR = { userKey: '', name: '系統' };

const snapshotsCol = (db) => db.collection(COLLECTION);
const text = (v) => (v === null || v === undefined ? '' : String(v).trim());
const serverTime = () => FieldValue.serverTimestamp();
const millisOf = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : null);

function toPlain(v) {
  if (v === null || v === undefined) return null;
  if (v && typeof v.toMillis === 'function') return { _ts: v.toMillis() };
  if (v instanceof Date) return { _ts: v.getTime() };
  if (Array.isArray(v)) return v.map(toPlain);
  if (typeof v === 'object') {
    const out = {};
    for (const [k, val] of Object.entries(v)) out[k] = toPlain(val);
    return out;
  }
  return v;
}

function sanitizeIds(list, limit = 5000) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map(text).filter(Boolean))].slice(0, limit);
}

async function loadEntries(db, collection, projectId, idField) {
  const snap = await db.collection(collection).where('projectId', '==', projectId).get();
  return snap.docs.map(d => ({ docId: d.id, data: d.data() || {} })).filter(e => text(e.data[idField]));
}

const loadCurrent = (db, projectId) => Promise.all([
  loadEntries(db, 'salesHouseholds', projectId, 'unitId'),
  loadEntries(db, 'salesParkings', projectId, 'spotId'),
]);

async function deleteSnapshotChunks(db, ref) {
  const snap = await ref.collection('chunks').get();
  for (let i = 0; i < snap.docs.length; i += WRITES_PER_BATCH) {
    const batch = db.batch();
    snap.docs.slice(i, i + WRITES_PER_BATCH).forEach(d => batch.delete(d.ref));
    await batch.commit();
  }
}

/**
 * 建立全案價格快照：先寫分塊、最後寫主文件（清單只看主文件，出現就代表內容完整）。
 * @param {object} opts { projectId, source, createdBy, note?, job?: { id, type, summary, runAt },
 *   restoreOf?: { id, createdAt }, households?, parkings?（已載入的 {docId, data}，省一次讀取） }
 */
async function createPriceSnapshot(db, opts) {
  const [households, parkings] = opts.households && opts.parkings
    ? [opts.households, opts.parkings]
    : await loadCurrent(db, opts.projectId);
  const rows = buildSnapshotRows(households, parkings);
  const chunks = chunkSnapshotRows(rows, CHUNK_ROWS);
  const ref = snapshotsCol(db).doc();
  try {
    for (let i = 0; i < chunks.length; i += CHUNKS_PER_BATCH) {
      const batch = db.batch();
      chunks.slice(i, i + CHUNKS_PER_BATCH).forEach(c => {
        batch.set(ref.collection('chunks').doc(c.id), { kind: c.kind, index: c.index, rows: c.rows });
      });
      await batch.commit();
    }
    const job = opts.job || null;
    const restoreOf = opts.restoreOf || null;
    await ref.set({
      projectId: opts.projectId,
      source: opts.source,
      auto: opts.source !== 'manual',
      note: text(opts.note).slice(0, 200),
      unitCount: rows.households.length,
      parkingCount: rows.parkings.length,
      chunkCount: chunks.length,
      jobId: job ? job.id : null,
      jobType: job ? (job.type || 'price') : null,
      jobSummary: job ? text(job.summary).slice(0, 300) : null,
      jobRunAt: job && job.runAt ? job.runAt : null,
      restoreOf: restoreOf ? restoreOf.id : null,
      restoreOfAt: restoreOf && restoreOf.createdAt ? restoreOf.createdAt : null,
      restores: [],
      createdAt: serverTime(),
      createdBy: opts.createdBy || SYSTEM_ACTOR,
    });
  } catch (err) {
    await deleteSnapshotChunks(db, ref).catch(() => {});
    throw err;
  }
  return { id: ref.id, unitCount: rows.households.length, parkingCount: rows.parkings.length };
}

/**
 * 排程自動快照（phase: 'before' 執行前／'after' 執行後）。失敗只記 log 與錯誤訊息，不會丟錯（排程準時執行優先）。
 * 執行前快照：已有快照、或已有寫入紀錄（失敗重試）時不再建立。
 */
async function takeJobSnapshot(db, jobRef, job, phase) {
  const idField = phase === 'before' ? 'snapshotBeforeId' : 'snapshotAfterId';
  const errorField = phase === 'before' ? 'snapshotBeforeError' : 'snapshotAfterError';
  try {
    if (phase === 'before') {
      if (job.snapshotBeforeId) return null;
      const written = await jobRef.collection('changes').limit(1).get();
      if (!written.empty) return null;
    }
    const snap = await createPriceSnapshot(db, {
      projectId: job.projectId,
      source: phase === 'before' ? 'beforeJob' : 'afterJob',
      createdBy: SYSTEM_ACTOR,
      job: { id: jobRef.id, type: job.type, summary: job.summary, runAt: job.runAt },
    });
    await jobRef.update({ [idField]: snap.id, [errorField]: null });
    return snap.id;
  } catch (err) {
    console.error(`[priceSnapshots] 排程 ${jobRef.id} 執行${phase === 'before' ? '前' : '後'}快照失敗:`, err);
    await jobRef.update({ [errorField]: String((err && err.message) || err).slice(0, 300) }).catch(() => {});
    return null;
  }
}

// ───────────────────────── API ─────────────────────────

function serializeSnapshot(id, s) {
  const plain = toPlain(s);
  plain.createdAt = millisOf(s.createdAt);
  plain.jobRunAt = millisOf(s.jobRunAt);
  plain.restoreOfAt = millisOf(s.restoreOfAt);
  plain.restores = (Array.isArray(s.restores) ? s.restores : []).map(r => ({ ...toPlain(r), at: millisOf(r.at) }));
  plain.deletable = s.source === 'manual';
  return { id, ...plain };
}

async function getOwnSnapshot(db, projectId, snapshotId) {
  const id = text(snapshotId);
  if (!id) throw new HttpsError('invalid-argument', '缺少快照。');
  const ref = snapshotsCol(db).doc(id);
  const data = (await ref.get()).data();
  if (!data || data.projectId !== projectId) throw new HttpsError('not-found', '找不到快照。');
  return { ref, snapshot: data };
}

async function loadSnapshotRows(ref) {
  const snap = await ref.collection('chunks').get();
  return mergeSnapshotChunks(snap.docs.map(d => d.data() || {}));
}

/** 只用 projectId 篩選（不需複合索引），時間排序在記憶體做 */
async function handleSnapshotList({ db, projectId }) {
  const snap = await snapshotsCol(db).where('projectId', '==', projectId).get();
  const list = snap.docs.map(d => serializeSnapshot(d.id, d.data() || {}));
  list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return { status: 'success', snapshots: list.slice(0, LIST_LIMIT) };
}

async function handleSnapshotCreate({ db, projectId, access, data }) {
  const created = await createPriceSnapshot(db, {
    projectId,
    source: 'manual',
    note: data.note,
    createdBy: { userKey: access.userKey, name: access.name },
  });
  return { status: 'success', snapshotId: created.id, unitCount: created.unitCount, parkingCount: created.parkingCount };
}

/** 快照內容＋與目前資料的差異 */
async function handleSnapshotDetail({ db, projectId, data }) {
  const { ref, snapshot } = await getOwnSnapshot(db, projectId, data.snapshotId);
  const [rows, [households, parkings]] = await Promise.all([loadSnapshotRows(ref), loadCurrent(db, projectId)]);
  const diff = diffSnapshot(rows, buildSnapshotRows(households, parkings));
  return {
    status: 'success',
    snapshot: serializeSnapshot(ref.id, snapshot),
    households: rows.households,
    parkings: rows.parkings,
    diff,
    defaults: defaultRestoreIds(diff),
  };
}

/** 只有手動快照可刪（連同分塊） */
async function handleSnapshotDelete({ db, projectId, data }) {
  const { ref, snapshot } = await getOwnSnapshot(db, projectId, data.snapshotId);
  if (snapshot.source !== 'manual') throw new HttpsError('failed-precondition', '自動快照不可刪除。');
  await deleteSnapshotChunks(db, ref);
  await ref.delete();
  return { status: 'success' };
}

function updateArgs(update) {
  const args = [];
  for (const [key, value] of Object.entries(update)) args.push(new FieldPath(key), value);
  args.push(new FieldPath('updatedAt'), serverTime());
  return args;
}

/**
 * 還原到快照：以還原當下的資料重新比對，只改勾選項目的表價、底價（戶別總價重算）。
 * 有要寫入的項目時，先自動存一份「還原前」快照；還原前快照失敗就不寫入。
 */
async function handleSnapshotRestore({ db, projectId, access, data }) {
  const { ref, snapshot } = await getOwnSnapshot(db, projectId, data.snapshotId);
  const unitIds = sanitizeIds(data.unitIds);
  const spotIds = sanitizeIds(data.spotIds);
  if (!unitIds.length && !spotIds.length) throw new HttpsError('invalid-argument', '請勾選要還原的戶別或車位。');
  const [rows, [households, parkings]] = await Promise.all([loadSnapshotRows(ref), loadCurrent(db, projectId)]);
  const plan = planSnapshotRestore(rows, { households, parkings }, { unitIds, spotIds });
  const by = { userKey: access.userKey, name: access.name };
  let preSnapshotId = null;
  if (plan.writes.length) {
    const pre = await createPriceSnapshot(db, {
      projectId,
      source: 'beforeRestore',
      createdBy: by,
      restoreOf: { id: ref.id, createdAt: snapshot.createdAt || null },
      households,
      parkings,
    });
    preSnapshotId = pre.id;
    for (let i = 0; i < plan.writes.length; i += WRITES_PER_BATCH) {
      const batch = db.batch();
      plan.writes.slice(i, i + WRITES_PER_BATCH).forEach(w => batch.update(db.collection(w.collection).doc(w.docId), ...updateArgs(w.update)));
      await batch.commit();
    }
    const record = {
      at: Timestamp.now(),
      by,
      unitsRestored: plan.unitsRestored,
      parkingsRestored: plan.parkingsRestored,
      newlyDealtCount: plan.newlyDealt.length,
      skippedCount: plan.skipped.length,
      skipped: plan.skipped.slice(0, 100),
      preSnapshotId,
    };
    await db.runTransaction(async tx => {
      const current = (await tx.get(ref)).data();
      if (!current) return;
      const restores = Array.isArray(current.restores) ? current.restores : [];
      tx.update(ref, { restores: [...restores, record].slice(-RESTORE_LOG_LIMIT) });
    });
  }
  return {
    status: 'success',
    unitsRestored: plan.unitsRestored,
    parkingsRestored: plan.parkingsRestored,
    skipped: plan.skipped.slice(0, SKIP_LIMIT),
    skippedCount: plan.skipped.length,
    preSnapshotId,
  };
}

module.exports = {
  createPriceSnapshot,
  takeJobSnapshot,
  handleSnapshotList,
  handleSnapshotCreate,
  handleSnapshotDetail,
  handleSnapshotDelete,
  handleSnapshotRestore,
};
