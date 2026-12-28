// 各功能的權限，與頁面及後端的檢查一致
const ADMINS = ['超級管理員', '系統管理員'];
const CARE_SYSTEM = '簽約客戶管理';

const sendingSystems = (access, projectId) => [...(access.projects.get(projectId)?.systems || [])]
  .filter(s => s.startsWith('寄信-')).map(s => s.slice(3));

module.exports = {
  ADMINS,
  CARE_SYSTEM,
  sendingSystems,
  CARE: { systems: [CARE_SYSTEM], roles: ADMINS },
  CARE_ADMIN: { roles: ADMINS },
  BINDING: { systems: ['銷控系統', CARE_SYSTEM], roles: ADMINS },
  HANDOVER: { systems: ['銷控系統', '報價系統', CARE_SYSTEM], roles: ADMINS },
  LINE_AI: { systems: ['LINE AI 助理'], roles: ['超級管理員'] },
  ACTIVITY_VIEW: { systems: ['銷控系統', '報價系統'], roles: ADMINS },
  ACTIVITY_MANAGE: { systems: ['銷控系統'], roles: ADMINS },
  // queryCustomerData 與客戶資料表都不因管理員角色放行
  GUEST: { systems: ['客資系統-銷售', '客資系統-櫃台'] },
  SEND_MESSAGE: { login: true, check: (access, projectId) => !!projectId && sendingSystems(access, projectId).length > 0 },
  LOGIN: { login: true },
};
