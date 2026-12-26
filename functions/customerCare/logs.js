// 簽約客戶管理：操作紀錄（只新增，沒有修改或刪除的操作）；內容可能含客戶姓名，所以加密
const { FieldValue, Timestamp, toMillis, toIso, col, seal, open, text, isDocId } = require('./db');

const PAGE = 100;
const MAX_SCAN = 2000;

async function logData({ user, action, unitId = null, unitIds = null, threadId = null, summary = '' }) {
  return {
    action, unitId, unitIds: unitIds || (unitId ? [unitId] : []), threadId,
    operatorKey: user?.userKey || null, operatorName: user?.name || '系統',
    summaryEnc: summary ? await seal(summary) : null, at: FieldValue.serverTimestamp(),
  };
}

const addLog = async (db, projectId, entry) => col.logs(db, projectId).add(await logData(entry));

const present = async d => ({
  id: d.id, action: d.data().action, unitIds: d.data().unitIds || [], threadId: d.data().threadId || null,
  operatorKey: d.data().operatorKey, operatorName: d.data().operatorName, summary: await open(d.data().summaryEnc) || '', at: toIso(d.data().at),
});

const dayMs = (ymd, end) => (/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || '')) ? new Date(`${ymd}T${end ? '23:59:59.999' : '00:00:00'}+08:00`).getTime() : null);

/**
 * 依時間由新到舊；人員、戶別、類型在這裡過濾，避免每種組合都要建索引
 * before 是上一頁最後一筆的 id：同一毫秒有多筆時也不會漏
 */
async function listLogs(db, projectId, { from, to, before, operatorKey, unitId, actions } = {}) {
  const fromMs = dayMs(from, false);
  const toMs = dayMs(to, true);
  const keyword = text(unitId).toUpperCase();
  const wanted = Array.isArray(actions) && actions.length ? new Set(actions) : null;
  const matches = data => (!operatorKey || data.operatorKey === operatorKey)
    && (!keyword || (data.unitIds || []).some(u => String(u).toUpperCase().includes(keyword)))
    && (!wanted || wanted.has(data.action));
  let cursor = isDocId(before) ? await col.logs(db, projectId).doc(before).get() : null;
  const found = [];
  let more = true;
  for (let scanned = 0; more && found.length < PAGE && scanned < MAX_SCAN;) {
    let query = col.logs(db, projectId).orderBy('at', 'desc');
    if (fromMs) query = query.where('at', '>=', Timestamp.fromMillis(fromMs));
    if (toMs) query = query.where('at', '<=', Timestamp.fromMillis(toMs));
    if (cursor?.exists) query = query.startAfter(cursor);
    const { docs } = await query.limit(PAGE + 1).get();
    more = docs.length > PAGE;
    for (const d of docs.slice(0, PAGE)) {
      if (found.length === PAGE) { more = true; break; }
      cursor = d;
      scanned += 1;
      if (matches(d.data())) found.push(d);
    }
  }
  return { logs: await Promise.all(found.map(present)), next: more && cursor ? cursor.id : null };
}

/** 一戶的紀錄（客戶頁用） */
async function unitLogs(db, projectId, unitId, limit = 60) {
  const snap = await col.logs(db, projectId).where('unitIds', 'array-contains', unitId).get();
  const docs = snap.docs.sort((a, b) => (toMillis(b.data().at) || 0) - (toMillis(a.data().at) || 0)).slice(0, limit);
  return Promise.all(docs.map(present));
}

module.exports = { addLog, logData, listLogs, unitLogs };
