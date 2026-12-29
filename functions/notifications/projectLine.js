// 以建案自己的 LINE 帳號發送；收件人沒加它好友、或帳號無法發送時，改用系統通知帳號（ANXI銷售系統）
const axios = require('axios');
const { pushLine, lineRetryKey } = require('./paymentDueNotifier');

/** 收件人是否加了該帳號好友，查不出來回傳 null。推播給非好友時 LINE 不會回報錯誤，要先用個人資料查詢判斷（404 為非好友） */
async function isFriend(token, lineId) {
  try {
    await axios.get(`https://api.line.me/v2/bot/profile/${encodeURIComponent(lineId)}`, {
      headers: { Authorization: `Bearer ${token}` }, timeout: 10000,
    });
    return true;
  } catch (error) {
    if (error.response?.status === 404) return false;
    console.warn('[projectLine] 查詢好友狀態失敗:', error.response?.status || error.message);
    return null;
  }
}

/** 發給一位收件人，回傳使用的帳號：'project' 建案帳號、'system' 系統通知帳號、'none' 兩邊都沒加好友，沒有發送；silent：送達但手機不響 */
async function sendTo(lineId, message, { projectToken, token, seed, silent = false, push = pushLine, checkFriend = isFriend }) {
  if (projectToken && await checkFriend(projectToken, lineId)) {
    try {
      await push(projectToken, lineId, message, { retryKey: lineRetryKey(`${seed}|project|${lineId}`), silent });
      return 'project';
    } catch (error) {
      // 沒有回應時可能其實已送達，不換帳號重發；LINE 明確拒絕（例如當月則數用完）才改用系統通知帳號
      if (!error.response) throw error;
      console.warn('[projectLine] 建案帳號發送失敗，改用系統通知帳號:', error.response.status);
    }
  }
  if (await checkFriend(token, lineId) === false) return 'none';
  await push(token, lineId, message, { retryKey: lineRetryKey(`${seed}|${lineId}`), silent });
  return 'system';
}

module.exports = { isFriend, sendTo };
