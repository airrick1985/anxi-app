import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/firebase';

export const loadDoc = async (path, id) => {
  const snap = await getDoc(doc(db, path, id));
  return snap.exists() ? { ...snap.data(), _docId: snap.id } : null;
};

export const loadByProject = async (path, projectId) => {
  const snap = await getDocs(query(collection(db, path), where('projectId', '==', projectId)));
  return snap.docs.map(d => ({ ...d.data(), _docId: d.id }));
};

const pad = n => String(n).padStart(2, '0');
/** 與頁面相同：以瀏覽器時區顯示日期 */
export const toDay = v => {
  const d = v?.toDate ? v.toDate() : new Date(v);
  return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const localDate = day => new Date(`${day}T00:00:00`);

export const assertOk = (res, message = '儲存失敗') => {
  if (res?.status !== 'success') throw new Error(res?.message || message);
  return res;
};
