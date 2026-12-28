// 人員管理的可管理範圍（執行端）。規則與 functions/aiAvatar/domains/admin/scope.js 相同：
// 對齊人員管理頁，且一般管理員只能管理自己有「人員管理」（並在 AI 分身範圍內）的建案。
import { fetchUserManagementInitialData, fetchUserDetailsForAdmin } from '@/api';

export const SUPER_ADMIN = '超級管理員';
export const SYSTEM_ADMIN = '系統管理員';
const MANAGE = '人員管理';
const AVATAR = 'AI 分身';

export const isAdminRoles = roles => (roles || []).some(r => r === SUPER_ADMIN || r === SYSTEM_ADMIN);
export const sameList = (a, b) => JSON.stringify([...(a || [])].sort()) === JSON.stringify([...(b || [])].sort());

export async function loadScope(user) {
  const result = await fetchUserManagementInitialData(user.key);
  if (result.status !== 'success') throw new Error(result.message || '讀取人員資料失敗');
  const data = result.data;
  const roles = user.roles || [];
  const isSuper = roles.includes(SUPER_ADMIN);
  const god = isAdminRoles(roles);

  const fieldPerms = {};
  for (const def of data.roles) if (roles.includes(def.name)) Object.assign(fieldPerms, def.fieldPermissions?.UserManagement || {});

  const projects = Object.entries(data.adminScope || {})
    .filter(([, p]) => p?.systems?.includes(AVATAR))
    .map(([id, p]) => ({ id, name: p.projectName || data.projects.find(x => x.id === id)?.name || id, systems: p.systems }));
  const manageProjects = god ? projects : projects.filter(p => p.systems.includes(MANAGE));
  const functions = data.systemFunctions.filter(f => f.name);
  const permissions = data.allUserPermissionsMap || {};
  const users = new Map(data.manageableUsers.map(u => [u.phone, u]));

  const canWrite = (field, isNew = false) => isSuper || fieldPerms[field] === 'RU' || (isNew && fieldPerms[field] === 'C');
  const scope = {
    user, isSuper, god, fieldPerms, projects, manageProjects, functions, permissions, users,
    roleDefs: data.roles,
    canWrite,
    canEditPermissions: isSuper || !['R', 'H'].includes(fieldPerms.permissions),
    assignableRoles: isSuper ? data.roles.map(r => r.name)
      : god ? [...new Set(data.roles.filter(r => roles.includes(r.name)).flatMap(r => r.grantableRoles || []))] : [],
    grantable: project => {
      const all = functions.map(f => f.name);
      return god ? all : all.filter(n => project.systems.includes(n));
    },
    project(value) {
      const found = manageProjects.find(p => p.id === value || p.name === value);
      if (!found) throw new Error(`沒有「${value}」的人員管理權限`);
      return found;
    },
    editBlock(phone, targetRoles, perms) {
      if (isSuper) return '';
      if ((targetRoles || []).includes(SUPER_ADMIN)) return '僅超級管理員可修改超級管理員';
      if (god || phone === user.key) return '';
      if (isAdminRoles(targetRoles)) return '無法編輯管理員';
      if (!manageProjects.some(p => perms?.[p.id])) return '不在您的管理範圍';
      return '';
    },
    /** 名額：回傳 take(功能, 建案)，已滿回傳錯誤文字；管理員角色不受限也不佔名額 */
    quota() {
      const used = new Map();
      return (system, project) => {
        const limit = Number(functions.find(f => f.name === system)?.quotaPerProject?.[project.id]) || 0;
        if (limit <= 0) return '';
        const key = `${project.id}|${system}`;
        if (!used.has(key)) {
          used.set(key, Object.entries(permissions).filter(([phone, p]) => p[project.id]?.systems?.includes(system) && !isAdminRoles(users.get(phone)?.roles)).length);
        }
        if (used.get(key) >= limit) return `「${system}」在「${project.name}」已達名額上限 ${limit} 人`;
        used.set(key, used.get(key) + 1);
        return '';
      };
    },
  };
  return scope;
}

/** 讀取一位既有人員並檢查能否修改。回傳的 basicInfo 含密碼，只可在執行端使用，不可放進預覽卡或復原資料 */
export async function loadTarget(scope, phone) {
  const result = await fetchUserDetailsForAdmin(phone, scope.user.key);
  if (result.status !== 'success') throw new Error(result.message || '找不到這位人員');
  const detail = result.data;
  const name = detail.basicInfo.name || phone;
  const blocked = scope.editBlock(phone, detail.basicInfo.roles, detail.permissions);
  if (blocked) throw new Error(`${name}：${blocked}`);
  return { phone, name, info: detail.basicInfo, permissions: detail.permissions || {}, account: detail.account || {} };
}
