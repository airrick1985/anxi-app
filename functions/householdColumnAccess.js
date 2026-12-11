/**
 * 驗屋預約「戶別資料總表」欄位權限
 *
 * 具「戶別資料總表管理」權限（或系統管理員）的人，設定本建案各人員在總表上可檢視／可編輯的欄位。
 *
 * - getHouseholdColumnAccess({ userKey, projectId })：可設定的人員名單＋目前設定
 * - saveHouseholdColumnAccess({ userKey, projectId, entries: [{ targetUserKey, access }] })：寫入／清除設定
 *
 * 存放：projects/{projectId}.householdColumnAccess[targetUserKey] = { readonly: string[], hidden: string[], updatedBy, updatedAt }
 *   沒列到的欄位＝可編輯；access 為 null 或兩個清單都空＝刪除這筆（回到全部可編輯）。
 * 可設定的人員＝本建案有「驗屋預約管理-修改」者，扣掉不受限制的人（系統管理員、具「戶別資料總表管理」）與已停用帳號。
 * 管控在前端（總表表格）套用；這裡只負責「誰可以改設定」。
 */

const { HttpsError } = require('firebase-functions/v2/https');
// onCall 執行前先擋下已停用的操作者（人員管理一鍵停用）
const { onCall } = require('./utils/accountGuard');
const { Firestore, FieldPath, FieldValue } = require('@google-cloud/firestore');

const ADMIN_ROLES = ['超級管理員', '系統管理員'];
const EDIT_SYSTEM = '驗屋預約管理-修改';
const MANAGE_SYSTEM = '戶別資料總表管理';
const ACCESS_FIELD = 'householdColumnAccess';
const MAX_ENTRIES = 200;
const MAX_KEYS = 1000;
const MAX_KEY_LENGTH = 300;
const IN_QUERY_LIMIT = 30;

let dbInstance = null;
const getDb = () => dbInstance || (dbInstance = new Firestore({ databaseId: 'anxi-app' }));

const raw = (value) => (value === null || value === undefined ? '' : String(value).trim());
const isAdmin = (roles) => Array.isArray(roles) && roles.some(r => ADMIN_ROLES.includes(r));

function requireProjectId(value) {
  const id = typeof value === 'string' ? value.trim() : '';
  if (!id || id.length > 100 || /[/\\]/.test(id)) throw new HttpsError('invalid-argument', '建案識別不正確。');
  return id;
}

function requireUserKey(value, message) {
  const key = raw(value);
  if (!key || key.length > 64 || key.includes('/') || key === '.' || key === '..') throw new HttpsError('invalid-argument', message);
  return key;
}

/** 操作者必須是系統管理員或具本建案「戶別資料總表管理」 */
async function assertManager(db, userKey, projectId) {
  const key = raw(userKey);
  if (!key || key.includes('/')) throw new HttpsError('unauthenticated', '缺少使用者識別，請重新登入。');
  const [userSnap, permSnap] = await Promise.all([
    db.collection('users').doc(key).get(),
    db.collection('userPermissions').doc(key).get(),
  ]);
  if (!userSnap.exists) throw new HttpsError('permission-denied', '找不到使用者資料。');
  const user = userSnap.data() || {};
  const systems = permSnap.exists ? (permSnap.data()?.permissions?.[projectId]?.systems || []) : [];
  if (!isAdmin(user.roles) && !systems.includes(MANAGE_SYSTEM)) {
    throw new HttpsError('permission-denied', `您沒有此建案的「${MANAGE_SYSTEM}」權限。`);
  }
  return { userKey: key, name: raw(user.name) || key };
}

function cleanKeyList(value) {
  if (!Array.isArray(value)) return [];
  const keys = [];
  const seen = new Set();
  for (const item of value) {
    if (typeof item !== 'string' || !item || item.length > MAX_KEY_LENGTH || seen.has(item)) continue;
    seen.add(item);
    keys.push(item);
    if (keys.length >= MAX_KEYS) break;
  }
  return keys;
}

/** 整理成儲存格式；全部可編輯回傳 null。同時列在兩邊的欄位以隱藏為準 */
function sanitizeAccess(access) {
  if (!access || typeof access !== 'object') return null;
  const hidden = cleanKeyList(access.hidden);
  const hiddenSet = new Set(hidden);
  const readonly = cleanKeyList(access.readonly).filter(k => !hiddenSet.has(k));
  return readonly.length === 0 && hidden.length === 0 ? null : { readonly, hidden };
}

/** 只回傳前端需要的內容（不含 updatedBy／updatedAt） */
function publicAccessMap(stored) {
  const result = {};
  if (!stored || typeof stored !== 'object') return result;
  for (const [key, value] of Object.entries(stored)) {
    const clean = sanitizeAccess(value);
    if (clean) result[key] = clean;
  }
  return result;
}

async function listMembers(db, projectId) {
  const permSnap = await db.collection('userPermissions')
    .where(`permissions.${projectId}.systems`, 'array-contains', EDIT_SYSTEM)
    .get();
  const systemsByKey = new Map(permSnap.docs.map(d => [d.id, d.data()?.permissions?.[projectId]?.systems || []]));
  const keys = [...systemsByKey.keys()];
  const members = [];
  for (let i = 0; i < keys.length; i += IN_QUERY_LIMIT) {
    const chunk = keys.slice(i, i + IN_QUERY_LIMIT);
    const usersSnap = await db.collection('users').where(FieldPath.documentId(), 'in', chunk).get();
    usersSnap.forEach((d) => {
      const data = d.data() || {};
      if (data.disabled === true) return;
      if (isAdmin(data.roles) || systemsByKey.get(d.id).includes(MANAGE_SYSTEM)) return;
      members.push({ userKey: d.id, name: raw(data.name) || raw(data.displayName) || d.id });
    });
  }
  members.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant') || a.userKey.localeCompare(b.userKey));
  return members;
}

async function getHouseholdColumnAccessCore(db, data) {
  const projectId = requireProjectId(data.projectId);
  await assertManager(db, data.userKey, projectId);
  const [members, projectSnap] = await Promise.all([
    listMembers(db, projectId),
    db.collection('projects').doc(projectId).get(),
  ]);
  if (!projectSnap.exists) throw new HttpsError('not-found', '找不到建案。');
  return { members, access: publicAccessMap(projectSnap.data()?.[ACCESS_FIELD]) };
}

async function saveHouseholdColumnAccessCore(db, data) {
  const projectId = requireProjectId(data.projectId);
  const operator = await assertManager(db, data.userKey, projectId);
  const entries = Array.isArray(data.entries) ? data.entries : [];
  if (entries.length === 0) throw new HttpsError('invalid-argument', '沒有要儲存的設定。');
  if (entries.length > MAX_ENTRIES) throw new HttpsError('invalid-argument', '一次儲存的人數過多。');

  // 同一人出現多次以最後一筆為準
  const byTarget = new Map();
  for (const entry of entries) {
    const targetUserKey = requireUserKey(entry?.targetUserKey, '人員識別不正確。');
    byTarget.set(targetUserKey, sanitizeAccess(entry?.access));
  }

  // 交易內讀出整份設定、換掉這幾個人的再整份寫回：人員 key（手機號碼）不必寫進點號路徑，同時儲存也不會互相蓋掉
  const projectRef = db.collection('projects').doc(projectId);
  const stored = await db.runTransaction(async (tx) => {
    const projectSnap = await tx.get(projectRef);
    if (!projectSnap.exists) throw new HttpsError('not-found', '找不到建案。');
    const current = projectSnap.data()?.[ACCESS_FIELD];
    const next = current && typeof current === 'object' ? { ...current } : {};
    for (const [targetUserKey, access] of byTarget) {
      if (access) next[targetUserKey] = { ...access, updatedBy: operator.userKey, updatedAt: FieldValue.serverTimestamp() };
      else delete next[targetUserKey];
    }
    tx.update(projectRef, { [ACCESS_FIELD]: next });
    return next;
  });
  return { status: 'success', access: publicAccessMap(stored) };
}

const wrap = (label, core) => async (request) => {
  try {
    return await core(getDb(), request.data || {});
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error(`[${label}] 失敗:`, error);
    throw new HttpsError('internal', `欄位權限處理失敗：${error.message}`);
  }
};

const OPTIONS = { region: 'asia-east1', memory: '512MiB' };

exports.getHouseholdColumnAccess = onCall(OPTIONS, wrap('getHouseholdColumnAccess', getHouseholdColumnAccessCore));
exports.saveHouseholdColumnAccess = onCall(OPTIONS, wrap('saveHouseholdColumnAccess', saveHouseholdColumnAccessCore));

// 供測試使用
exports.sanitizeAccess = sanitizeAccess;
exports.getHouseholdColumnAccessCore = getHouseholdColumnAccessCore;
exports.saveHouseholdColumnAccessCore = saveHouseholdColumnAccessCore;
