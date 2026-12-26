// Excel 批次：一列一期。先比對差異給使用者看，確認後在交易內重新比對一次才寫入。
//
// 每列：{ row, action, unitId, period, expectedDate, expectedAmount, date, amount, interest, note, key }
//   空白＝不變；「清空」＝清除；key 是下載時的「紀錄編號|內容指紋」，指紋不同代表下載後有人改過。

const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { interestOf, isPaidRecord, isPlannedRecord, paymentRecordVersion } = require('../utils/paymentRecordStatus');
const { newSheetSyncBatchId } = require('../utils/sheetSyncSkip');
const { isDocId, toIso, toMillis, eachLimit } = require('../customerCare/db');
const { RecordError, FIELDS, mergeRecord, touchesPaid, changedFields, text } = require('./record');
const { changeUnit, undoLog, logsRef, reasonRequired, settleFiles, addBatchCareLog } = require('./store');
const { listUnits } = require('./table');

const MAX_ROWS = 5000;
const CONCURRENCY = 8;
const STALE_MS = 10 * 60 * 1000;
const ACTIONS = ['新增', '修改', '刪除'];
const CLEAR = ['清空', '清除'];
const batchesRef = (db, projectId) => db.collection('projects').doc(projectId).collection('paymentBatches');

const unitKey = value => text(value).toUpperCase().replace(/\s+/g, '');
const view = r => (r ? Object.fromEntries(FIELDS.map(f => [f, r[f] ?? null])) : null);

function patchOf(row) {
  const patch = {};
  for (const field of FIELDS) {
    const value = text(row[field]);
    if (value) patch[field] = CLEAR.includes(value) ? null : (['expectedAmount', 'amount', 'interest'].includes(field) ? Number(value.replace(/[,\s元]/g, '')) : value);
  }
  return patch;
}

const samePeriod = (r, period) => text(r?.period || r?.note) === text(period);

const duplicated = () => new RecordError('檔案裡有兩列是同一筆紀錄，要新增請在動作欄填「新增」');

/** 一列要做什麼；records 是套用前面幾列之後的清單 */
function planRow(row, records, usedIds, options) {
  const action = text(row.action);
  if (action && !ACTIONS.includes(action)) throw new RecordError('動作只能填新增、修改或刪除');
  const [recordId, seen] = text(row.key).split('|');
  const patch = patchOf(row);
  let current = null;
  if (recordId && action !== '新增') {
    current = records.find(r => r?.id === recordId);
    if (!current && !usedIds.has(recordId)) throw new RecordError('這筆紀錄已刪除，或不屬於這一戶');
    if (!current) throw duplicated();
  } else if (['修改', '刪除'].includes(action)) {
    const matched = records.filter(r => r?.id && samePeriod(r, row.period));
    if (!text(row.period) || matched.length !== 1) throw new RecordError(matched.length > 1 ? `有 ${matched.length} 筆同期別，請用下載的檔案修改` : '找不到這一期');
    [current] = matched;
  }
  if (current) {
    if (usedIds.has(current.id)) throw duplicated();
    const ver = paymentRecordVersion(current);
    const base = { recordId: current.id, ver, conflict: !!seen && seen !== ver, before: current };
    if (action === '刪除') return { ...base, kind: 'delete', after: null };
    const after = mergeRecord(current, patch, options);
    return { ...base, kind: changedFields(current, after).length ? 'edit' : 'same', after };
  }
  if (!text(row.period) || CLEAR.includes(text(row.period))) throw new RecordError('請填期別');
  const after = mergeRecord(null, patch, { ...options, source: 'import' });
  if (records.some(r => r && FIELDS.every(f => text(r[f]) === text(after[f])))) throw new RecordError('已有相同的紀錄');
  if (action !== '新增' && records.some(r => samePeriod(r, row.period))) throw new RecordError(`已有「${text(row.period)}」，要再加一筆請在動作欄填「新增」`);
  return { recordId: after.id, ver: '', conflict: false, kind: 'add', before: null, after };
}

const applyItem = (records, item) => {
  if (item.kind === 'add') return [...records, item.after];
  if (item.kind === 'delete') return records.filter(r => r !== item.before);
  return records.map(r => (r === item.before ? item.after : r));
};

/** 一戶的所有列 */
function planUnit(rows, records, options) {
  const usedIds = new Set();
  const items = [];
  let next = records;
  for (const row of rows) {
    try {
      const item = { row: row.row, ...planRow(row, next, usedIds, options) };
      usedIds.add(item.recordId);
      if (item.kind !== 'same') next = applyItem(next, item);
      items.push(item);
    } catch (e) {
      if (!(e instanceof RecordError)) throw e;
      items.push({ row: row.row, kind: 'error', error: e.message, ver: '', conflict: false, before: null, after: null });
    }
  }
  return { items, records: next };
}

/** 各期本金合計（元）：已繳加待繳，不含利息 */
const principalTotal = records => (records || []).reduce((sum, r) => {
  if (isPaidRecord(r)) return sum + Number(r.amount) - interestOf(r);
  return isPlannedRecord(r) ? sum + (Number(r.expectedAmount) || 0) - interestOf(r) : sum;
}, 0);

function cleanRows(rows) {
  const list = (Array.isArray(rows) ? rows : []).filter(r => r && typeof r === 'object');
  if (!list.length) throw new HttpsError('invalid-argument', '檔案裡沒有資料');
  if (list.length > MAX_ROWS) throw new HttpsError('invalid-argument', `一次最多 ${MAX_ROWS} 列`);
  return list.map(r => ({ ...Object.fromEntries([...FIELDS, 'action', 'unitId', 'key'].map(f => [f, text(r[f])])), row: Number(r.row) || 0 }));
}

function groupByUnit(rows, units) {
  const byKey = new Map(units.map(u => [unitKey(u.unitId), u]));
  const groups = new Map();
  const errors = [];
  for (const row of rows) {
    const unit = byKey.get(unitKey(row.unitId));
    if (!unit) { errors.push({ row: row.row, unitId: row.unitId, kind: 'error', error: row.unitId ? '找不到這一戶，或還沒有買方' : '請填戶別', period: row.period }); continue; }
    if (!groups.has(unit.unitId)) groups.set(unit.unitId, { unit, rows: [] });
    groups.get(unit.unitId).rows.push(row);
  }
  return { groups: [...groups.values()], errors };
}

const options = ctx => ({ nowIso: new Date().toISOString(), by: ctx.user.name });

async function preview(db, ctx, data) {
  const rows = cleanRows(data.rows);
  const { groups, errors } = groupByUnit(rows, await listUnits(db, ctx, { forImport: true }));
  const items = [...errors];
  const totals = [];
  let same = 0;
  for (const { unit, rows: unitRows } of groups) {
    const result = planUnit(unitRows, unit.records, options(ctx));
    for (const item of result.items) {
      if (item.kind === 'same') { same += 1; continue; }
      items.push({
        row: item.row, unitId: unit.unitId, buyerName: unit.buyerName, kind: item.kind, error: item.error || '', conflict: item.conflict, ver: item.ver,
        period: text((item.after || item.before)?.period) || unitRows.find(r => r.row === item.row)?.period || '', paid: item.kind !== 'error' && touchesPaid(item),
        before: view(item.before), after: view(item.after), fields: item.before && item.after ? changedFields(item.before, item.after) : [],
      });
    }
    const total = principalTotal(result.records);
    if (unit.dealYuan > 0 && result.items.some(i => !['same', 'error'].includes(i.kind)) && Math.abs(total - unit.dealYuan) >= 1) totals.push({ unitId: unit.unitId, total, deal: unit.dealYuan });
  }
  return { items: items.sort((a, b) => a.row - b.row), same, totals };
}

/** 有設定 Google Sheet 的建案：逐戶不同步，整批寫完由 paymentBatchSheetSync 同步一次 */
async function sheetPlan(db, projectId) {
  const { salesSheetId, salesSheetTabName } = (await db.collection('projects').doc(projectId).get()).data() || {};
  return salesSheetId && salesSheetTabName ? newSheetSyncBatchId() : null;
}

/** accept：使用者確認要寫入的列 [{ row, ver }]；預覽後又被改過的列不寫入，列在 skipped */
async function apply(db, ctx, data) {
  if (!/^[A-Za-z0-9_-]{8,60}$/.test(text(data.clientId))) throw new HttpsError('invalid-argument', '缺少批次編號');
  const accept = new Map((Array.isArray(data.accept) ? data.accept : []).map(a => [Number(a?.row), text(a?.ver)]));
  const rows = cleanRows(data.rows).filter(r => accept.has(r.row));
  if (!rows.length) throw new HttpsError('invalid-argument', '沒有要寫入的資料');
  const { groups, errors } = groupByUnit(rows, await listUnits(db, ctx, { forImport: true }));
  const reason = text(data.reason);
  // 先整批檢查：缺原因就一筆都不寫
  if (!reason && groups.some(g => planUnit(g.rows, g.unit.records, options(ctx)).items.some(i => i.kind !== 'error' && touchesPaid(i)))) throw reasonRequired();

  const ref = batchesRef(db, ctx.projectId).doc(data.clientId);
  try {
    await ref.create({
      status: 'running', fileName: text(data.fileName).slice(0, 120), reason, via: ctx.via, operatorKey: ctx.user.userKey, operatorName: ctx.user.name,
      at: FieldValue.serverTimestamp(), counts: null, unitCount: 0, undoneAt: null, sheetSync: null,
    });
  } catch (e) {
    if (e.code === 6) throw new HttpsError('already-exists', '這次上傳已經處理過了，請重新整理');
    throw e;
  }
  const skipSheet = await sheetPlan(db, ctx.projectId);
  const counts = { add: 0, edit: 0, delete: 0 };
  const skipped = errors.map(e => ({ row: e.row, unitId: e.unitId, reason: e.error }));
  const changed = [];
  const changedUnits = [];
  await eachLimit(groups, CONCURRENCY, async ({ unit, rows: unitRows }) => {
    let done = [];
    let stale = [];
    try {
      const result = await changeUnit(db, ctx, unit.unitId, (records) => {
        // 預覽後又被改過、或現在已經不能套用的列跳過，其他列照常寫入
        stale = planUnit(unitRows, records, options(ctx)).items.filter(i => i.kind === 'error' || i.ver !== accept.get(i.row));
        const plan = planUnit(unitRows.filter(r => !stale.some(i => i.row === r.row)), records, options(ctx));
        done = plan.items.filter(i => !['same', 'error'].includes(i.kind));
        return plan.records;
      }, { action: 'payment-import', reason, batchId: ref.id, skipSheet });
      stale.forEach(i => skipped.push({ row: i.row, unitId: unit.unitId, reason: i.error || '剛才又被修改過，沒有寫入' }));
      done.forEach((i) => { counts[i.kind] += 1; });
      changed.push(...result.changes);
      if (result.changes.length) changedUnits.push(unit.unitId);
    } catch (e) {
      console.error(`[payments] 匯入 ${ctx.projectId}/${unit.unitId} 失敗: ${e.message}`);
      unitRows.forEach(r => skipped.push({ row: r.row, unitId: unit.unitId, reason: e instanceof HttpsError ? e.message : '寫入失敗，請再試一次' }));
    }
  });
  await ref.set({ status: 'done', counts, unitCount: changedUnits.length, sheetSync: skipSheet && changed.length ? skipSheet : null, doneAt: FieldValue.serverTimestamp() }, { merge: true });
  const files = await settleFiles(changed);
  if (changed.length) await addBatchCareLog(db, ctx, { action: 'payment-import', unitIds: changedUnits, summary: [countText(counts), reason && `原因：${reason}`].filter(Boolean).join('\n') });
  return { batchId: ref.id, counts, skipped: skipped.sort((x, y) => x.row - y.row), ...files };
}

const countText = c => [['add', '新增'], ['edit', '修改'], ['delete', '刪除']].filter(([k]) => c[k]).map(([k, name]) => `${name} ${c[k]} 筆`).join('、');

async function list(db, ctx) {
  const { docs } = await batchesRef(db, ctx.projectId).orderBy('at', 'desc').limit(50).get();
  return docs.map((d) => {
    const b = d.data();
    // 寫到一半中斷：已寫入的仍可整批復原
    const interrupted = b.status === 'running' && Date.now() - (toMillis(b.at) || 0) > STALE_MS;
    return {
      id: d.id, status: interrupted ? 'interrupted' : b.status, fileName: b.fileName, reason: b.reason, operatorName: b.operatorName, at: toIso(b.at), counts: b.counts,
      undoneAt: toIso(b.undoneAt), undoneByName: b.undoneByName || '', undoable: !b.undoneAt && (interrupted || b.status === 'done'),
    };
  });
}

/** 整批復原；之後又改過的不蓋掉，列在 skipped */
async function undo(db, ctx, data) {
  if (!isDocId(data.batchId)) throw new HttpsError('invalid-argument', '缺少批次');
  const ref = batchesRef(db, ctx.projectId).doc(data.batchId);
  const batch = (await ref.get()).data();
  if (!batch) throw new HttpsError('not-found', '找不到這次上傳');
  const { docs } = await logsRef(db, ctx.projectId).where('batchId', '==', data.batchId).get();
  const logs = docs.filter(d => d.data().action === 'payment-import' && !d.data().undoneAt);
  if (batch.undoneAt || !logs.length) throw new HttpsError('failed-precondition', '這次上傳已經復原過了');
  const skipSheet = await sheetPlan(db, ctx.projectId);
  const skipped = [];
  const unitIds = [];
  let undone = 0;
  await eachLimit(logs, CONCURRENCY, async (d) => {
    const { unitId, changes } = d.data();
    try {
      const result = await undoLog(db, ctx, d.id, { partial: true, batchId: data.batchId, skipSheet });
      undone += result.changes.length;
      if (result.changes.length) unitIds.push(unitId);
      result.skipped.forEach(c => skipped.push({ unitId, period: text((c.after || c.before)?.period), reason: '之後又修改過' }));
    } catch (e) {
      console.error(`[payments] 復原 ${ctx.projectId}/${unitId} 失敗: ${e.message}`);
      changes.forEach(c => skipped.push({ unitId, period: text((c.after || c.before)?.period), reason: e instanceof HttpsError ? e.message : '復原失敗' }));
    }
  });
  await ref.set({ undoneAt: Timestamp.now(), undoneByName: ctx.user.name, ...(skipSheet && undone ? { sheetSync: skipSheet } : {}) }, { merge: true });
  if (undone) await addBatchCareLog(db, ctx, { action: 'payment-undo', unitIds, summary: `復原 Excel 上傳：${undone} 筆` });
  return { undone, skipped };
}

module.exports = { planUnit, principalTotal, preview, apply, list, undo };
