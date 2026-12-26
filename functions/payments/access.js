// 繳款紀錄的權限：銷控系統或簽約客戶管理都可以改同一份資料；從哪個頁面操作就檢查哪個權限
const { HttpsError } = require('firebase-functions/v2/https');
const { authenticate, loadPermissions } = require('../lineAi/auth');
const { CARE_SYSTEM, requireProject } = require('../customerCare/access');

const SALES_SYSTEM = '銷控系統';

async function requirePayments(data) {
  const projectId = requireProject(data);
  const via = data.scope === 'care' ? 'care' : 'sales';
  const system = via === 'care' ? CARE_SYSTEM : SALES_SYSTEM;
  const user = await authenticate(data);
  if (via === 'care' && user.isTrial) throw new HttpsError('permission-denied', '試用帳號無法使用簽約客戶管理');
  if (!user.isAdmin && !((await loadPermissions(user))?.[projectId]?.systems || []).includes(system)) {
    throw new HttpsError('permission-denied', `您沒有此建案的「${system}」權限`);
  }
  return { projectId, user, via };
}

module.exports = { requirePayments, SALES_SYSTEM };
