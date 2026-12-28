import { collection, query, where, getDocs, doc, getDoc, Timestamp } from 'firebase/firestore';
import { db } from '@/firebase';
import { sameValue } from '../../registry';

export const readDoc = async (name, id) => {
  const snap = await getDoc(doc(db, name, id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
};

export const listByProject = async (name, projectId) =>
  (await getDocs(query(collection(db, name), where('projectId', '==', projectId)))).docs.map(d => ({ id: d.id, ...d.data() }));

export const findByProject = async (name, projectId, field, value) => {
  const snap = await getDocs(query(collection(db, name), where('projectId', '==', projectId), where(field, '==', value)));
  return snap.docs.length ? { id: snap.docs[0].id, ...snap.docs[0].data() } : null;
};

export const ok = (res, fallback = '儲存失敗') => {
  if (res?.status !== 'success') throw new Error(res?.message || fallback);
  return res;
};

export const values = row => Object.fromEntries(row.fields.map(f => [f.key, f.after]));

/** 使用者改過的欄位若與現況對不上，代表預覽之後有人改過 */
export const assertUnchanged = (row, current) => {
  const moved = row.fields.filter(f => f.editable !== false && f.key in current && !sameValue(current[f.key], f.before));
  if (moved.length) throw new Error(`${moved.map(f => f.label).join('、')}已被其他人修改`);
};

export const dateKey = v => {
  if (!v) return null;
  if (typeof v === 'string') return v.slice(0, 10).replace(/\//g, '-');
  const ms = typeof v.toMillis === 'function' ? v.toMillis() : typeof v.seconds === 'number' ? v.seconds * 1000 : typeof v._seconds === 'number' ? v._seconds * 1000 : new Date(v).getTime();
  return Number.isFinite(ms) ? new Date(ms + 8 * 3600000).toISOString().slice(0, 10) : null;
};

// 復原資料只能是純 JSON
export const encode = v => (v instanceof Timestamp ? { __ms: v.toMillis() } : v instanceof Date ? { __ms: v.getTime() } : v === undefined ? null : v);
export const decode = v => (v && typeof v === 'object' && v.__ms !== undefined ? Timestamp.fromMillis(v.__ms) : v);

/** 逐筆復原：任何一筆對不上就回報 */
export async function undoEach(list, fn) {
  const failed = [];
  for (const entry of list) {
    try { await fn(entry); } catch (e) { failed.push(`${entry.title}：${e.message}`); }
  }
  return failed.length ? { ok: false, message: failed.join('；') } : { ok: true };
}
