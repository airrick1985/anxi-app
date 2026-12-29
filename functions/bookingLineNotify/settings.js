// 預約異動 LINE 通知：設定與通知人員
// bookingLineNotify/{建案}：{ items: { [預約項目]: { enabled, events[], users[], aliases[] } } }
// 不放在 projects：預約頁會把整份建案設定傳給客戶端，後台「儲存設定」也會整份覆寫。
const { FieldPath } = require('firebase-admin/firestore');
const { matchesKind } = require('../accountRequests/constants');
const { EVENTS } = require('./events');

const COLLECTION = 'bookingLineNotify';
const DEFAULT_EVENTS = EVENTS.filter(event => event !== 'adminCreate');
const MAX_USERS = 50;

const text = value => String(value ?? '').trim();
const strings = value => [...new Set((Array.isArray(value) ? value : []).map(text).filter(Boolean))];

const normalizeItem = (item = {}) => ({
  enabled: item?.enabled === true,
  events: Array.isArray(item?.events) ? EVENTS.filter(event => item.events.includes(event)) : DEFAULT_EVENTS,
  users: strings(item?.users).slice(0, MAX_USERS),
});

const settingsRef = (db, projectId) => db.collection(COLLECTION).doc(projectId);

async function loadItems(db, projectId) {
  const snap = await settingsRef(db, projectId).get();
  return (snap.exists && snap.data()?.items) || {};
}

/** 項目改名後，已建立的預約仍是舊名稱，用 aliases 找到改名後的設定 */
function itemFor(items, title) {
  const own = Object.prototype.hasOwnProperty.call(items, title) ? items[title] : null;
  return normalizeItem(own || Object.values(items).find(item => strings(item?.aliases).includes(title)));
}

const systemsOf = (permissions, projectId) => (Array.isArray(permissions?.[projectId]?.systems) ? permissions[projectId].systems : []);
const hasInspection = (permissions, projectId) => systemsOf(permissions, projectId).some(system => matchesKind('inspection', system));
const lineIdOf = user => (text(user?.lineId).startsWith('U') ? text(user.lineId) : '');
const isUsable = user => !!user && user.disabled !== true && user.isTrial !== true;

const getAll = (db, collection, keys) => (keys.length ? db.getAll(...keys.map(key => db.collection(collection).doc(key))) : []);

/** 可選人員：該建案有任一驗屋相關權限的啟用帳號 */
async function listCandidates(db, projectId) {
  const permissions = await db.collection('userPermissions').where(new FieldPath('permissions', projectId, 'systems'), '!=', null).get();
  const keys = permissions.docs.filter(doc => hasInspection(doc.data().permissions, projectId)).map(doc => doc.id);
  return (await getAll(db, 'users', keys))
    .filter(doc => doc.exists && isUsable(doc.data()))
    .map(doc => ({ key: doc.id, name: text(doc.data().name) || doc.id, lineId: lineIdOf(doc.data()) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
}

/** 指定帳號的 LINE ID；發送當下重新確認權限，已停用、沒綁定或權限被取消的人不發 */
async function lineIdsOf(db, projectId, keys) {
  const [users, permissions] = await Promise.all([getAll(db, 'users', keys), getAll(db, 'userPermissions', keys)]);
  return [...new Set(users
    .filter((doc, i) => doc.exists && isUsable(doc.data()) && permissions[i].exists && hasInspection(permissions[i].data().permissions, projectId))
    .map(doc => lineIdOf(doc.data())).filter(Boolean))];
}

module.exports = { COLLECTION, normalizeItem, settingsRef, loadItems, itemFor, systemsOf, listCandidates, lineIdsOf, strings, text, MAX_USERS };
