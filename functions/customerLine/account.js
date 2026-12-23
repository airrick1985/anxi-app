// 客戶官方 LINE：建案的官方帳號設定（銷控系統 → 後台設定 → 官方 LINE；權限由 api.js 檢查）

const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue } = require('firebase-admin/firestore');
const { LineClient } = require('../lineAi/line');
const secrets = require('../salesAi/secrets');
const C = require('./channels');
const { BINDINGS, isBound } = require('./store');
const { text } = require('./card');

const ACCOUNT_LOGS = 'lineCustomerAccountLogs';

const addAccountLog = (db, user, projectId, action, detail) => db.collection(ACCOUNT_LOGS)
  .add({ projectId, action, detail, userKey: user.userKey, userName: user.name, at: FieldValue.serverTimestamp() });

async function boundCount(db, projectId, channel) {
  const snap = await db.collection(BINDINGS).where('projectId', '==', projectId).get();
  return snap.docs.filter(d => isBound(d.data(), channel.botUserId)).length;
}

async function read(db, projectId) {
  const channel = await C.channelOfProject(projectId, { fresh: true });
  if (!channel) return { account: null };
  const [bound, line] = await Promise.all([
    boundCount(db, projectId, channel),
    C.clientFor(projectId).then(async client => ({
      webhook: await client.getWebhook().catch(e => ({ error: e.message })),
      quota: await client.quota().catch(e => ({ error: e.message })),
    })).catch(e => ({ webhook: { error: e.message }, quota: null })),
  ]);
  return {
    account: { displayName: channel.displayName, basicId: channel.basicId, pictureUrl: channel.pictureUrl || null, boundCount: bound },
    webhookUrl: C.WEBHOOK_URL, ...line,
  };
}

async function botInfo(accessToken) {
  try {
    const info = await new LineClient(accessToken).botInfo();
    return { botUserId: info.userId, basicId: info.basicId, displayName: info.displayName || info.basicId, pictureUrl: info.pictureUrl || null };
  } catch (e) {
    throw new HttpsError('failed-precondition', `Access Token 無法使用：${e.message}`);
  }
}

/** @returns 換成另一個官方帳號且已有客戶綁定時，先回 needConfirm，不儲存 */
async function save(db, user, projectId, { channelSecret, accessToken, replace }) {
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(projectId)) throw new HttpsError('invalid-argument', '建案代碼不正確');
  const secret = text(channelSecret);
  const token = text(accessToken);
  const all = await C.listChannels({ fresh: true });
  const current = all.find(c => c.projectId === projectId) || null;
  if (!secret && !token) throw new HttpsError('invalid-argument', '請輸入 Channel Secret 與 Access Token');
  if (!current && (!secret || !token)) throw new HttpsError('invalid-argument', '請輸入 Channel Secret 與 Access Token');

  // 先確認 Token 可用再寫入，輸入錯誤時不會蓋掉原本能用的金鑰
  const patch = { updatedAt: FieldValue.serverTimestamp(), updatedBy: user.userKey };
  if (token) {
    const info = await botInfo(token);
    if (all.some(c => c.projectId !== projectId && c.botUserId === info.botUserId)) {
      throw new HttpsError('already-exists', `「${info.displayName}」已用在其他建案，一個官方帳號只能用在一個建案`);
    }
    if (current && current.botUserId !== info.botUserId) {
      if (!secret) throw new HttpsError('invalid-argument', '換成其他官方帳號時，Channel Secret 也要一起輸入');
      const bound = await boundCount(db, projectId, current);
      if (bound && replace !== true) return { needConfirm: true, displayName: info.displayName, boundCount: bound };
    }
    Object.assign(patch, info);
  }
  const names = C.secretNames(projectId);
  try {
    if (token) await secrets.setSecret(names.token, token);
    if (secret) await secrets.setSecret(names.secret, secret);
  } catch (e) {
    throw new HttpsError('internal', `儲存金鑰失敗：${e.message}`);
  }
  await db.collection(C.CHANNELS).doc(projectId).set(patch, { merge: true });
  C.invalidate();
  await addAccountLog(db, user, projectId, 'save', { displayName: patch.displayName || current.displayName, tokenUpdated: !!token, secretUpdated: !!secret });
  return read(db, projectId);
}

async function connect(db, user, projectId) {
  if (!await C.channelOfProject(projectId, { fresh: true })) throw new HttpsError('failed-precondition', '本案尚未設定官方 LINE');
  try {
    const client = await C.clientFor(projectId);
    await client.setWebhook(C.WEBHOOK_URL);
    let test = await client.testWebhook(C.WEBHOOK_URL);
    // 第一次測試時函式可能還在啟動，LINE 會先判定逾時；啟動後再測一次才準
    if (!test?.success && test?.reason === 'REQUEST_TIMEOUT') test = await client.testWebhook(C.WEBHOOK_URL);
    await addAccountLog(db, user, projectId, 'connect', { success: test?.success === true });
    return { ...(await read(db, projectId)), test };
  } catch (e) {
    throw new HttpsError('failed-precondition', e.message);
  }
}

/** 綁定資料保留：之後設定回同一個官方帳號時，原本的綁定仍有效 */
async function remove(db, user, projectId) {
  const channel = await C.channelOfProject(projectId, { fresh: true });
  if (channel) {
    await db.collection(C.CHANNELS).doc(projectId).delete();
    C.invalidate();
    await addAccountLog(db, user, projectId, 'remove', { displayName: channel.displayName });
  }
  return { account: null };
}

module.exports = { read, save, connect, remove };
