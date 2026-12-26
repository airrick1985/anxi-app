// 簽約客戶管理：網址與固定值
const { REGION } = require('../lineAi/settings');

const PROJECT_ID = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || 'apps-script-api-443402';
const FILE_URL = `https://${REGION}-${PROJECT_ID}.cloudfunctions.net/customerCareFile`;
// LIFF ID 與前端 src/utils/liffApps.js 的 LIFF_IDS 相同；共用 LIFF 只能用 query 分流
const LIFF_STAFF = '2008257338-n5Gp6pT3'; // customerManagement
const LIFF_CUSTOMER = '2008257338-gmEaYQzA'; // form（客戶填表用的同一個入口）
const DEFAULT_GLOBAL_LIFF_CHANNEL = '2008257338';

const staffUrl = (projectId, params = {}) => `https://liff.line.me/${LIFF_STAFF}?${new URLSearchParams({ careProjectId: projectId, ...params })}`;
/** unitId：客戶有多戶時直接開到那一戶 */
const portalUrl = (projectId, tab = '', unitId = '') => `https://liff.line.me/${LIFF_CUSTOMER}?${new URLSearchParams({ myHome: projectId, ...(tab ? { tab } : {}), ...(unitId ? { unit: unitId } : {}) })}`;

const MAX_FILE_BYTES = 20 * 1024 * 1024;
const TEXT_LIMIT = 5000; // LINE 單則文字上限

module.exports = { FILE_URL, LIFF_STAFF, LIFF_CUSTOMER, DEFAULT_GLOBAL_LIFF_CHANNEL, staffUrl, portalUrl, MAX_FILE_BYTES, TEXT_LIMIT };
