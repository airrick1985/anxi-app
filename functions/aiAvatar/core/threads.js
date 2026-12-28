// 對話串：aiAvatarThreads/{threadId}（＋messages 子集合）。全部經由後端讀寫，前端不直接碰 Firestore。
// 本人刪除只是從自己的清單移除，超級管理員仍可查閱（依設計決策：超管可看所有人的完整對話）。

const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');

const THREADS = 'aiAvatarThreads';
const MAX_MESSAGE_BYTES = 700 * 1024;

const iso = v => (v instanceof Timestamp || typeof v?.toDate === 'function' ? v.toDate().toISOString() : v || null);
const threadPayload = d => {
  const t = d.data();
  return {
    id: d.id, title: t.title || '新對話', projectId: t.projectId || null, projectName: t.projectName || '',
    userKey: t.userKey, userName: t.userName || '', updatedAt: iso(t.updatedAt), createdAt: iso(t.createdAt),
    messageCount: t.messageCount || 0, deleted: t.deleted === true,
  };
};

async function loadOwned(db, access, threadId) {
  if (!threadId || typeof threadId !== 'string' || threadId.includes('/')) throw new HttpsError('invalid-argument', '缺少對話編號');
  const ref = db.collection(THREADS).doc(threadId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().userKey !== access.userKey || snap.data().deleted) throw new HttpsError('not-found', '找不到這個對話');
  return { ref, snap };
}

async function create(db, access, { title, projectId, projectName }) {
  const ref = db.collection(THREADS).doc();
  await ref.set({
    userKey: access.userKey, userName: access.name, title: String(title || '新對話').replace(/\s+/g, ' ').slice(0, 30),
    projectId: projectId || null, projectName: projectName || '', messageCount: 0, deleted: false,
    createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(),
  });
  return ref;
}

/** payload 以 JSON 字串儲存：避開 Firestore 不支援巢狀陣列的限制，也方便控制大小 */
async function append(db, ref, messages) {
  if (!messages.length) return [];
  const batch = db.batch();
  const base = Date.now();
  const saved = messages.map((m, i) => {
    const doc = ref.collection('messages').doc(m.id || ref.collection('messages').doc().id);
    let payload = m.payload === undefined ? null : JSON.stringify(m.payload);
    if (payload && Buffer.byteLength(payload) > MAX_MESSAGE_BYTES) payload = JSON.stringify(shrink(m.payload));
    batch.set(doc, { role: m.role, type: m.type, text: m.text || '', payload, order: base + i, createdAt: FieldValue.serverTimestamp() });
    return { ...m, id: doc.id, createdAt: base + i };
  });
  batch.set(ref, { updatedAt: FieldValue.serverTimestamp(), messageCount: FieldValue.increment(messages.length) }, { merge: true });
  await batch.commit();
  return saved;
}

/** 過大的表格只留前面的列，重新開啟對話時會標示未完整保留 */
function shrink(payload) {
  if (!payload || !Array.isArray(payload.rows)) return { truncated: true };
  let rows = payload.rows;
  while (rows.length > 1 && Buffer.byteLength(JSON.stringify(rows)) > MAX_MESSAGE_BYTES - 20000) rows = rows.slice(0, Math.floor(rows.length / 2));
  return { ...payload, rows, truncated: true };
}

const messagePayload = d => {
  const m = d.data();
  let payload = null;
  try { payload = m.payload ? JSON.parse(m.payload) : null; } catch { payload = null; }
  return { id: d.id, role: m.role, type: m.type, text: m.text || '', payload, createdAt: m.order || null };
};

async function readMessages(ref, limit = 200) {
  const snap = await ref.collection('messages').orderBy('order', 'desc').limit(limit).get();
  return snap.docs.map(messagePayload).reverse();
}

async function patchMessage(ref, messageId, patch) {
  if (!messageId) return;
  const doc = ref.collection('messages').doc(messageId);
  const snap = await doc.get();
  if (!snap.exists) return;
  const current = messagePayload(snap).payload || {};
  await doc.set({ payload: JSON.stringify({ ...current, ...patch }) }, { merge: true });
}

async function list(db, access, { limit = 100 } = {}) {
  const snap = await db.collection(THREADS).where('userKey', '==', access.userKey).get();
  return snap.docs.map(threadPayload).filter(t => !t.deleted)
    .sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))).slice(0, limit);
}

async function rename(db, access, threadId, title) {
  const t = String(title || '').trim().slice(0, 60);
  if (!t) throw new HttpsError('invalid-argument', '名稱不可空白');
  const { ref } = await loadOwned(db, access, threadId);
  await ref.set({ title: t }, { merge: true });
}

async function remove(db, access, threadId) {
  const { ref } = await loadOwned(db, access, threadId);
  await ref.set({ deleted: true, deletedAt: FieldValue.serverTimestamp() }, { merge: true });
}

module.exports = { THREADS, loadOwned, create, append, readMessages, patchMessage, list, rename, remove, threadPayload };
