// 帳號申請：沒有系統帳號的同仁由建案 LINE 帳號申請，審核後開通
// - 申請人（applyStart、applySubmit）：以 LIFF access token 確認 LINE 身分
// - 審核人（其餘操作）：網頁版用 session，LINE 內用 LIFF access token；資格見 people.js 的 reviewerScope

const { onCall } = require('../utils/accountGuard');
const { HttpsError } = require('firebase-functions/v2/https');
const { SYSTEM_NOTIFY_TOKEN_ENV } = require('../lineAi/settings');
const { authenticate } = require('../lineAi/auth');
const { getDb } = require('./store');
const apply = require('./apply');
const review = require('./review');

const APPLY_ACTIONS = { applyStart: apply.start, applySubmit: apply.submit };
const REVIEW_ACTIONS = {
  list: review.list, count: review.count, detail: review.detail, approve: review.approve, reject: review.reject, links: review.links, setAccount: review.setAccount,
};
const pick = (actions, name) => (Object.prototype.hasOwnProperty.call(actions, name) ? actions[name] : null);

async function handle(request) {
  const data = request.data || {};
  const db = getDb();
  const applyAction = pick(APPLY_ACTIONS, data.action);
  const reviewAction = pick(REVIEW_ACTIONS, data.action);
  if (!applyAction && !reviewAction) throw new HttpsError('invalid-argument', '不支援的操作');
  try {
    if (applyAction) return await applyAction(db, data);
    const user = await authenticate(data);
    if (user.isTrial) throw new HttpsError('permission-denied', '試用帳號無法使用');
    return await reviewAction(db, user, data);
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    // 只記 stack：連線錯誤的物件內含 LINE 憑證
    console.error(`[accountRequestApi] ${data.action}:`, e?.stack || e);
    throw new HttpsError('internal', '系統忙碌，請再試一次');
  }
}

const accountRequestApi = onCall({
  region: 'asia-east1', memory: '512MiB', timeoutSeconds: 60, secrets: [SYSTEM_NOTIFY_TOKEN_ENV, 'SENDER_EMAIL', 'GMAIL_APP_PASSWORD'],
}, handle);

module.exports = { accountRequestApi };
