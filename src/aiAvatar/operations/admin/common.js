// 後台操作共用的小工具
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/firebase';
import { SUPER_ADMIN } from './scope.js';

export const str = v => String(v ?? '').trim();
export const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
export const conflict = () => new Error('資料已被其他人修改');
export const get = (row, key) => row.fields.find(f => f.key === key);
export const after = (row, key) => get(row, key)?.after;
export const field = (key, label, type, before, value, extra = {}) => ({ key, label, type, before, after: value, ...extra });
/** 只顯示、不可改的欄位 */
export const info = (key, label, value, before = null) => field(key, label, 'text', before, value, { editable: false });

export function assertSuper(user) {
  if (!user.roles?.includes(SUPER_ADMIN)) throw new Error('僅限超級管理員');
}

export async function read(collection, id, label) {
  const snap = id && !String(id).includes('/') ? await getDoc(doc(db, collection, id)) : null;
  if (!snap?.exists()) throw new Error(`找不到${label}：${id}`);
  return snap.data();
}

/** 對話中的附件 → File；回傳欄位供預覽卡顯示檔名 */
export async function attachmentNames(loadFile, ids) {
  return Promise.all((ids || []).map(async id => (await loadFile(id)).name));
}
export const loadFiles = (loadFile, ids) => Promise.all((ids || []).map(id => loadFile(id)));
