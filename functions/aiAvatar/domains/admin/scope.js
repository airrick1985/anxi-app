// 人員管理的可管理範圍（對齊 UserManagement.vue，並比頁面嚴格：一般管理員只看得到、改得到
// 自己有「人員管理」的建案）。前端執行端的同一套規則在 src/aiAvatar/operations/admin/scope.js。

const { SUPER_ADMIN, SYSTEM_ADMIN } = require('../../access');

const MANAGE = '人員管理';
const FIELDS = ['phone', 'name', 'email', 'password', 'companyName', 'companyTaxId', 'roles', 'permissions'];

const rolesOf = u => (Array.isArray(u?.roles) ? u.roles : []);
const isAdminUser = u => rolesOf(u).some(r => r === SUPER_ADMIN || r === SYSTEM_ADMIN);
const docs = snap => snap.docs.map(d => ({ ...d.data(), id: d.id }));

async function loadScope(ctx) {
  const { db, access } = ctx;
  const god = access.isAdmin;
  const [roleSnap, fnSnap] = await Promise.all([db.collection('roles').get(), db.collection('systemFunctions').get()]);
  const roleDefs = docs(roleSnap);
  const functions = docs(fnSnap).filter(f => f.name).sort((a, b) => String(a.name).localeCompare(String(b.name), 'zh-Hant'));

  const fieldPerms = {};
  for (const def of roleDefs) {
    if (access.roles.includes(def.name)) Object.assign(fieldPerms, def.fieldPermissions?.UserManagement || {});
  }
  if (access.isSuperAdmin) FIELDS.forEach(f => { fieldPerms[f] = 'RU'; });

  const projects = [...access.projects.values()];
  const manageProjects = god ? projects : projects.filter(p => p.systems.has(MANAGE));
  const assignableRoles = access.isSuperAdmin
    ? roleDefs.map(r => r.name)
    : god ? [...new Set(roleDefs.filter(r => access.roles.includes(r.name)).flatMap(r => r.grantableRoles || []))] : [];

  return {
    god, roleDefs, functions, fieldPerms, projects, manageProjects, assignableRoles,
    canRead: field => fieldPerms[field] !== 'H',
    canWrite: (field, isNew) => access.isSuperAdmin || fieldPerms[field] === 'RU' || (isNew && fieldPerms[field] === 'C'),
    canEditPermissions: access.isSuperAdmin || !['R', 'H'].includes(fieldPerms.permissions),
    // 一般管理員不能授予自己沒有的權限
    grantableSystems: project => (god ? functions.map(f => f.name) : [...project.systems]),
    findProject: value => projects.find(p => p.projectId === value || p.projectName === value) || null,
  };
}

/** 全部帳號與權限（頁面本身也是整批讀取），依可見範圍過濾 */
async function loadUsers(ctx, scope) {
  const [userSnap, permSnap] = await Promise.all([ctx.db.collection('users').get(), ctx.db.collection('userPermissions').get()]);
  const permissions = new Map(permSnap.docs.map(d => [d.id, d.data().permissions || {}]));
  const all = userSnap.docs.map(d => ({ ...d.data(), key: d.id }));
  const users = all.filter(u => visible(ctx.access, scope, u, permissions.get(u.key)));
  return { users, all, permissions };
}

function visible(access, scope, user, perms) {
  if (user.key === access.userKey || access.isSuperAdmin) return true;
  if (rolesOf(user).includes(SUPER_ADMIN)) return false;
  if (scope.god) return true;
  return scope.manageProjects.some(p => perms?.[p.projectId]);
}

/** 不能修改這個人的原因；可以修改回傳空字串 */
function editBlock(access, scope, user, perms) {
  if (access.isSuperAdmin) return '';
  if (rolesOf(user).includes(SUPER_ADMIN)) return '僅超級管理員可修改超級管理員';
  if (scope.god) return '';
  if (user.key === access.userKey) return '';
  if (isAdminUser(user)) return '無法編輯管理員';
  if (!scope.manageProjects.some(p => perms?.[p.projectId])) return '不在您的管理範圍';
  return '';
}

module.exports = { MANAGE, FIELDS, rolesOf, isAdminUser, loadScope, loadUsers, visible, editBlock };
