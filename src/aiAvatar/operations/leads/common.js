// 客資與賞屋操作的共用讀取與權限
import { db } from '@/firebase';
import { Timestamp, collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { sameValue } from '../../registry.js';

export const COUNTER = '客資系統-櫃台';
export const SALES = '客資系統-銷售';

export const toList = v => (Array.isArray(v) ? v : v ? [v] : []);
export const last = v => (Array.isArray(v) ? v[v.length - 1] ?? '' : v ?? '');
export const joined = v => toList(v).filter(Boolean).join('、');
export const split = v => [...new Set(String(v ?? '').split(/[、,，\n]/).map(x => x.trim()).filter(Boolean))];

export const dataOf = snap => snap.docs.map(d => ({ id: d.id, ...d.data() }));
export const readDoc = async (...path) => {
  const snap = await getDoc(doc(db, ...path));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
};
export const listWhere = async (name, ...filters) =>
  dataOf(await getDocs(query(collection(db, name), ...filters.map(f => where(...f)))));

/** Timestamp ↔ 毫秒：復原資料只能放純資料 */
export const toMillis = v => (v?.toMillis ? v.toMillis() : v?.seconds ? v.seconds * 1000 : v ? new Date(v).getTime() : null);
export const fromMillis = ms => Timestamp.fromMillis(ms);

/** 操作者在本案的身分（權限以資料庫為準） */
export async function me(user) {
  const permissions = (await readDoc('userPermissions', user.key))?.permissions || {};
  const admin = (user.roles || []).some(r => r === '系統管理員' || r === '超級管理員');
  const counter = projectId => !!permissions[projectId]?.systems?.includes(COUNTER);
  return { ...user, permissions, admin, counter, manage: projectId => admin || counter(projectId), systems: projectId => permissions[projectId]?.systems || [] };
}

/** 本案具客資權限的人員（不含超級管理員，比照頁面） */
export async function loadStaff(projectId) {
  const lists = await Promise.all([SALES, COUNTER].map(system =>
    listWhere('userPermissions', [`permissions.${projectId}.systems`, 'array-contains', system])));
  const ids = [...new Set(lists.flat().map(x => x.id))];
  const users = await Promise.all(ids.map(id => readDoc('users', id)));
  return users.filter(u => u && !(u.roles || []).includes('超級管理員'))
    .map(u => ({ id: u.id, name: u.name || u.id, roles: u.roles || [], disabled: u.disabled === true }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
}

export function findStaff(staff, name) {
  const hits = staff.filter(s => !s.disabled && (s.name === name || s.id === name));
  if (hits.length !== 1) {
    throw new Error(hits.length ? `有多位「${name}」，請改用帳號指定` : `本案沒有可指派的銷售「${name}」；可選：${staff.filter(s => !s.disabled).map(s => s.name).join('、')}`);
  }
  return hits[0];
}

const pickOne = (hits, key, what, describe) => {
  if (!hits.length) throw new Error(`找不到${what}「${key}」，或您沒有權限`);
  if (hits.length > 1) throw new Error(`「${key}」有多筆${what}：${hits.slice(0, 8).map(describe).join('；')}。請指定編號`);
  return hits[0];
};

/** 本案名單；銷售只找得到自己的 */
export function leadFinder(projectId, user) {
  let cache = null;
  return async (key, { deleted = false } = {}) => {
    cache ||= await listWhere('leads', ['projectId', '==', projectId]);
    const visible = cache.filter(l => !!l.isDeleted === deleted && (user.manage(projectId) || l.assignedTo === user.key));
    const exact = visible.filter(l => l.id === key);
    const hits = exact.length ? exact : visible.filter(l => l.phone === key || l.name === key);
    return pickOne(hits, key, deleted ? '回收站名單' : '名單', l => `${l.name || '未填姓名'} ${l.phone}（${l.assignedName || '未指派'}，編號 ${l.id}）`);
  };
}

/** 本案客戶；銷售只找得到自己名下的 */
export function guestFinder(projectId, user, { seeAll = user.counter(projectId) } = {}) {
  let cache = null;
  return async key => {
    cache ||= await listWhere('vipGuests', ['allProjectIds', 'array-contains', projectId]);
    const visible = cache.filter(g => seeAll || (g.submissions || []).some(s =>
      s['銷售人員'] && s['銷售人員電話'] === user.key && !(g.deletedSales || []).includes(s['銷售人員'])));
    const exact = visible.filter(g => g.id === key);
    const hits = exact.length ? exact : visible.filter(g => g.phone === key || g.latestName === key);
    return pickOne(hits, key, '客戶', g => `${g.latestName} ${g.phone}（編號 ${g.id}）`);
  };
}

export const salesNamesOf = guest => [...new Set((guest.submissions || []).map(s => s['銷售人員']).filter(Boolean))];

/** 卡片欄位；只給有要改的 */
export const field = (key, label, before, after, extra = {}) => ({ key, label, before: before ?? '', after: after ?? '', type: 'text', ...extra });
export const info = (key, label, value) => field(key, label, '', value, { editable: false });
export const afterOf = row => Object.fromEntries(row.fields.map(f => [f.key, f.after]));
export const changed = (row, key) => { const f = row.fields.find(x => x.key === key); return !!f && !sameValue(f.before, f.after); };
export const STALE = '資料已被其他人修改';
