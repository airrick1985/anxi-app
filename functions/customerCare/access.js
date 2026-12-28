// 簽約客戶管理：權限與人員
// 「簽約客戶管理」是獨立權限，與「銷控系統」分開；人員管理裡原有的「客戶管理」屬於銷售階段，不能用來進入這裡。
// 系統管理員不必勾選。前端傳來的角色一律不採信。

const axios = require('axios');
const { HttpsError } = require('firebase-functions/v2/https');
const { authenticate, loadPermissions, ADMIN_ROLES } = require('../lineAi/auth');
const { DEFAULT_GLOBAL_LIFF_CHANNEL } = require('./constants');
const { text, isDocId, PREFS } = require('./db');

const CARE_SYSTEM = '簽約客戶管理';
const SALES_SYSTEMS = ['銷控系統', '報價系統', CARE_SYSTEM];

function requireProject(data) {
  const projectId = text(data.projectId);
  if (!isDocId(projectId)) throw new HttpsError('invalid-argument', '缺少建案');
  return projectId;
}

async function requireSystems(data, systems, message) {
  const projectId = requireProject(data);
  const user = await authenticate(data);
  if (user.isTrial) throw new HttpsError('permission-denied', '試用帳號無法使用簽約客戶管理');
  if (!user.isAdmin) {
    const own = (await loadPermissions(user))?.[projectId]?.systems || [];
    if (!systems.some(s => own.includes(s))) throw new HttpsError('permission-denied', message);
  }
  return { user, projectId };
}

const requireCare = data => requireSystems(data, [CARE_SYSTEM], '您沒有此建案的「簽約客戶管理」權限');
const requireSalesSide = data => requireSystems(data, SALES_SYSTEMS, '您沒有此建案的銷控權限');

/** 本案有「簽約客戶管理」權限的人員（排除停用與試用帳號） */
async function listStaff(db, projectId) {
  const perms = await db.collection('userPermissions').where(`permissions.${projectId}.systems`, 'array-contains-any', [CARE_SYSTEM]).get();
  if (perms.empty) return [];
  const users = await db.getAll(...perms.docs.map(d => db.collection('users').doc(d.id)));
  return users.filter(u => u.exists && u.data().disabled !== true && u.data().isTrial !== true).map((u) => {
    const data = u.data();
    const lineId = text(data.lineId);
    return {
      userKey: u.id, name: data.name || u.id, lineId: lineId.startsWith('U') ? lineId : null,
      isAdmin: (data.roles || []).some(r => ADMIN_ROLES.includes(r)),
    };
  }).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
}

async function mutedKeys(db, projectId, keys) {
  if (!keys.length) return new Set();
  const snaps = await db.getAll(...keys.map(k => db.collection(PREFS).doc(k)));
  return new Set(snaps.filter(s => s.exists && (s.data().muted || []).includes(projectId)).map(s => s.id));
}

/**
 * 要通知的客服：負責客服優先；沒有指定、已沒有權限、沒綁 LINE 或自己關閉通知時，改通知其他有權限的人
 * 系統管理員預設不通知，除非他就是負責客服
 */
async function notifyTargets(db, projectId, assigneeKeys = []) {
  const staff = (await listStaff(db, projectId)).filter(s => s.lineId);
  const muted = await mutedKeys(db, projectId, staff.map(s => s.userKey));
  const available = staff.filter(s => !muted.has(s.userKey));
  const owners = available.filter(s => assigneeKeys.includes(s.userKey));
  return owners.length ? owners : available.filter(s => !s.isAdmin);
}

/** LIFF access token → LINE 個人資料（userId、displayName） */
async function verifyLineProfile(accessToken) {
  if (typeof accessToken !== 'string' || !accessToken || accessToken.length > 4096) throw new HttpsError('unauthenticated', 'LINE 登入已失效，請重新開啟');
  try {
    const { data } = await axios.get('https://api.line.me/oauth2/v2.1/verify', { params: { access_token: accessToken }, timeout: 8000 });
    if (String(data.client_id) !== DEFAULT_GLOBAL_LIFF_CHANNEL || !(data.expires_in > 0)) throw new HttpsError('unauthenticated', 'LINE 登入已失效，請重新開啟');
    const profile = await axios.get('https://api.line.me/v2/profile', { headers: { Authorization: `Bearer ${accessToken}` }, timeout: 8000 });
    return profile.data;
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    // 不記錄 axios error：config 內含 access token
    if ([400, 401, 403].includes(e.response?.status)) throw new HttpsError('unauthenticated', 'LINE 登入已失效，請重新開啟');
    throw new HttpsError('unavailable', 'LINE 驗證服務暫時無法連線，請稍後再試');
  }
}

/** 客戶自助查詢：LIFF access token → LINE userId */
const verifyCustomer = async accessToken => (await verifyLineProfile(accessToken)).userId;

module.exports = { CARE_SYSTEM, requireCare, requireSalesSide, requireProject, listStaff, mutedKeys, notifyTargets, verifyLineProfile, verifyCustomer };
