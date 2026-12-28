// AI 分身：身份與權限
// 能力完全由後端依帳號的角色與「建案 × 系統功能」勾選算出；前端傳來的角色、權限、建案一律不信任。
// 有勾「AI 分身」的建案才在 AI 的範圍內；其他建案對 AI 而言不存在。

const { HttpsError } = require('firebase-functions/v2/https');
const { authenticate } = require('../salesAi/auth');

const AVATAR_SYSTEM = 'AI 分身';
const SUPER_ADMIN = '超級管理員';
const SYSTEM_ADMIN = '系統管理員';

const toList = v => (Array.isArray(v) ? v : v ? [v] : []);

/** 依帳號資料組出權限物件（純函式，方便測試） */
function buildAccess(user, permissions) {
  const projects = new Map();
  for (const [projectId, p] of Object.entries(permissions || {})) {
    const systems = Array.isArray(p?.systems) ? p.systems : [];
    if (!systems.includes(AVATAR_SYSTEM)) continue;
    projects.set(projectId, { projectId, projectName: p.projectName || projectId, systems: new Set(systems) });
  }
  const roles = Array.isArray(user.roles) ? user.roles : [];

  const hasRole = role => toList(role).some(r => roles.includes(r));
  const hasSystem = (projectId, system) => {
    const p = projects.get(projectId);
    return !!p && toList(system).some(s => p.systems.has(s));
  };
  const hasAnySystem = system => [...projects.keys()].some(id => hasSystem(id, system));

  /**
   * 是否符合需求。roles 與 systems 任一成立即可；check 為額外條件，必須同時成立。
   * projectId 有值時只看該建案；為 null 時（與建案無關的功能）任一建案有勾即可。
   */
  const can = (requires, projectId = null) => {
    if (!requires || typeof requires !== 'object') return false;
    if (projectId && !projects.has(projectId)) return false;
    const listed = !!(requires.roles || requires.systems);
    if (!listed && !requires.login) return false; // 沒寫需求一律視為不可用，避免漏設變成全開
    if (listed) {
      const byRole = requires.roles && hasRole(requires.roles);
      const bySystem = requires.systems && (projectId ? hasSystem(projectId, requires.systems) : hasAnySystem(requires.systems));
      if (!byRole && !bySystem) return false;
    }
    return typeof requires.check === 'function' ? !!requires.check(access, projectId) : true;
  };

  const access = {
    user: { ...user, roles },
    userKey: user.userKey,
    name: user.name,
    roles,
    isSuperAdmin: hasRole(SUPER_ADMIN),
    isAdmin: hasRole([SUPER_ADMIN, SYSTEM_ADMIN]),
    isTrial: user.isTrial === true,
    projects,
    enabled: projects.size > 0 && user.isTrial !== true,
    hasRole,
    hasSystem,
    hasAnySystem,
    can,
    /** 符合需求的建案 */
    projectsFor: requires => [...projects.values()].filter(p => can(requires, p.projectId)),
  };
  return access;
}

async function loadAccess(db, { userKey, sessionId }) {
  const user = await authenticate(db, { userKey, sessionId });
  const snap = await db.collection('userPermissions').doc(user.userKey).get();
  return buildAccess(user, snap.exists ? snap.data()?.permissions : {});
}

function requireEnabled(access) {
  if (!access.enabled) throw new HttpsError('permission-denied', '您沒有使用 AI 分身的權限，請洽管理員。');
}

module.exports = { AVATAR_SYSTEM, SUPER_ADMIN, SYSTEM_ADMIN, buildAccess, loadAccess, requireEnabled };
