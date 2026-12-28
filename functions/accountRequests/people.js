// 帳號申請：系統帳號、審核資格與名額
// 審核資格＝該建案同時有「人員管理」與該功能任一權限，且角色設定沒有把「系統權限」欄位設為唯讀／隱藏（與人員管理頁相同）；
// 系統管理員可審核全部。前端傳來的角色、權限一律不採信。

const { SUSPENDED_LINE_FIELD } = require('../utils/accountGuard');
const { ADMIN_ROLES } = require('../lineAi/auth');
const { FieldPath, text } = require('./store');
const { MANAGE_SYSTEM, matchesKind } = require('./constants');

const rolesOf = data => (Array.isArray(data?.roles) ? data.roles : []);
const isAdminUser = data => rolesOf(data).some(r => ADMIN_ROLES.includes(r));
const systemsOf = (permissions, projectId) => (Array.isArray(permissions?.[projectId]?.systems) ? permissions[projectId].systems : []);
const holdersOf = (db, projectId, system) => db.collection('userPermissions').where(new FieldPath('permissions', projectId, 'systems'), 'array-contains', system);

/** 以 LINE 帳號找系統帳號；停用中的帳號 lineId 暫存在別的欄位 */
async function accountByLine(db, lineId, get = q => q.get()) {
  const users = db.collection('users');
  const active = await get(users.where('lineId', '==', lineId).limit(1));
  if (!active.empty) {
    const data = active.docs[0].data();
    return { userKey: active.docs[0].id, name: data.name || active.docs[0].id, isAdmin: isAdminUser(data), disabled: data.disabled === true };
  }
  const suspended = await get(users.where(SUSPENDED_LINE_FIELD, '==', lineId).limit(1));
  return suspended.empty ? null : { userKey: suspended.docs[0].id, name: suspended.docs[0].data().name || '', isAdmin: false, disabled: true };
}

async function permissionsOf(db, userKey) {
  const snap = await db.collection('userPermissions').doc(userKey).get();
  return snap.data()?.permissions || {};
}

async function loadRoleFields(db) {
  const snap = await db.collection('roles').get();
  return snap.docs.map(d => d.data()).sort((a, b) => (text(a.name) < text(b.name) ? -1 : 1));
}

/** 角色的「系統權限」欄位；多個角色依名稱順序合併，與人員管理頁一致 */
function canWritePermissions(roles, roleFields) {
  let value = '';
  for (const role of roleFields) if (roles.includes(role.name)) value = role.fieldPermissions?.UserManagement?.permissions ?? value;
  return !['R', 'H'].includes(value);
}

/** 審核者的範圍：grantable(projectId) 為 null 代表不限 */
async function reviewerScope(db, user) {
  if (user.isAdmin) return { isAdmin: true, canReview: () => true, canManage: () => true, grantable: () => null };
  const [permissions, roleFields] = await Promise.all([permissionsOf(db, user.userKey), loadRoleFields(db)]);
  const writable = !user.isTrial && canWritePermissions(user.roles, roleFields);
  const canManage = projectId => writable && systemsOf(permissions, projectId).includes(MANAGE_SYSTEM);
  return {
    isAdmin: false,
    canManage,
    canReview: (projectId, kind) => canManage(projectId) && systemsOf(permissions, projectId).some(s => matchesKind(kind, s)),
    grantable: projectId => systemsOf(permissions, projectId),
  };
}

const lineIdOf = data => (text(data.lineId).startsWith('U') ? text(data.lineId) : '');

/** 要通知的審核人 LINE ID：符合資格的人；一個都通知不到時改為系統管理員 */
async function reviewerLineIds(db, projectId, kind) {
  const [managers, roleFields] = await Promise.all([holdersOf(db, projectId, MANAGE_SYSTEM).get(), loadRoleFields(db)]);
  const matched = managers.docs.filter(d => systemsOf(d.data().permissions, projectId).some(s => matchesKind(kind, s)));
  const users = matched.length ? await db.getAll(...matched.map(d => db.collection('users').doc(d.id))) : [];
  const ids = users.filter(u => u.exists).map(u => u.data())
    .filter(u => u.disabled !== true && u.isTrial !== true && !isAdminUser(u) && canWritePermissions(rolesOf(u), roleFields))
    .map(lineIdOf).filter(Boolean);
  if (ids.length) return [...new Set(ids)];
  const admins = await db.collection('users').where('roles', 'array-contains-any', ADMIN_ROLES).get();
  return [...new Set(admins.docs.map(d => d.data()).filter(u => u.disabled !== true).map(lineIdOf).filter(Boolean))];
}

module.exports = { accountByLine, permissionsOf, reviewerScope, reviewerLineIds, systemsOf, holdersOf, isAdminUser, rolesOf, canWritePermissions };
