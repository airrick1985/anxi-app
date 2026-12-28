// 驗屋預約操作共用：讀取現況、欄位與日期格式
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/firebase';
import { sameValue } from '@/aiAvatar/registry';
import { toTaipeiDateStr } from '@/utils/bookingChanges';
import { toMs } from '@/utils/bookingSystemStatus';

export { toTaipeiDateStr };

export const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
export const field = (key, label, before, after, type = 'text', extra = {}) => ({ key, label, before: before ?? null, after: after ?? null, type, ...extra });
export const getField = (row, key) => row.fields.find(f => f.key === key);
export const after = (row, key) => getField(row, key)?.after;
export const changed = f => !!f && !sameValue(f.before, f.after);

export const readDoc = async (...path) => {
  const snap = await getDoc(doc(db, ...path));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
};
export const listBy = async (name, ...filters) => {
  const snap = await getDocs(query(collection(db, name), ...filters.map(f => where(...f))));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
};

export const readProject = async projectId => {
  const project = await readDoc('projects', projectId);
  if (!project) throw new Error('找不到建案資料');
  return project;
};

/** 預約必須屬於目前建案，避免改到沒有權限的建案 */
export async function readAppointment(projectId, id) {
  const appointment = id ? await readDoc('appointments', id) : null;
  if (!appointment || appointment.projectId !== projectId || appointment.isDeleted) throw new Error(`找不到預約 ${id}`);
  return appointment;
}

export const householdId = (projectId, unitId) => `${projectId}_${unitId}`;
export const inspectorList = v => String(v || '').split(',').map(s => s.trim()).filter(Boolean);
export const slotKey = v => String(v || '').match(/^(\d{2}:\d{2})/)?.[1] || '';
export const taipeiMidnight = d => new Date(`${d}T00:00:00+08:00`);

export const activeItems = project => (project.bookingMenu || []).filter(i => !i.deleted);
export const findItem = (project, title) => activeItems(project).find(i => i.title === title);
export const activeMethods = item => (item?.methods || []).filter(m => !m.deleted);
export const batchCodeOf = (household, type) => household.customBatches?.[type]
  || (type === '初驗' ? household.initialInspectionBatch : household.reInspectionBatch) || '';

const TIME = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'short' });
/** 各種時間型別 → 台灣時間 YYYY-MM-DD HH:mm */
export const toMinute = value => { const ms = toMs(value); return ms === null ? '' : TIME.format(new Date(ms)); };
export const fromMinute = text => (text ? new Date(`${String(text).replace(' ', 'T')}:00+08:00`) : null);
