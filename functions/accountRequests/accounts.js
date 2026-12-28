// 帳號申請：各建案的同仁用 LINE 帳號
// 驗屋沿用「驗屋預約 → 批次管理 → 管理員專屬設定」的 LINE 驗屋小助理；銷控、客服由系統管理員在「人員管理 → 申請 → 申請連結」連接。
// 給客戶加的官方 LINE（lineCustomerChannels）不能用在這裡。

const { HttpsError } = require('firebase-functions/v2/https');
const { LineClient } = require('../lineAi/line');
const secrets = require('../salesAi/secrets');
const { isFriend } = require('../notifications/projectLine');
const { isTrialProject } = require('../utils/trialGuard');
const { ACCOUNTS, FieldValue, text } = require('./store');
const { KINDS, isKind } = require('./constants');

const CUSTOMER_CHANNELS = 'lineCustomerChannels';
const accountId = (projectId, kind) => `${projectId}_${kind}`;
const secretNameOf = (projectId, kind) => `STAFFLINE_${projectId}_${kind}_TOKEN`;

/** 已連接的 LINE 帳號：[{ projectId, kind, secretName, displayName }] */
async function listAccounts(db, projects) {
  const snap = await db.collection(ACCOUNTS).get();
  return [
    ...projects.filter(p => text(p.lineChannelAccessTokenSecretName))
      .map(p => ({ projectId: p.id, kind: 'inspection', secretName: text(p.lineChannelAccessTokenSecretName), displayName: '' })),
    ...snap.docs.map(d => d.data()).filter(a => a.kind !== 'inspection' && isKind(a.kind) && projects.some(p => p.id === a.projectId))
      .map(a => ({ projectId: a.projectId, kind: a.kind, secretName: secretNameOf(a.projectId, a.kind), displayName: a.displayName || '' })),
  ];
}

async function listProjects(db) {
  const snap = await db.collection('projects').get();
  const rows = snap.docs.map(d => ({ id: d.id, name: d.data().name || d.id, lineChannelAccessTokenSecretName: d.data().lineChannelAccessTokenSecretName || '' }));
  const trial = await Promise.all(rows.map(p => isTrialProject(p.id)));
  return rows.filter((p, i) => !trial[i]);
}

/** 該建案、該功能的 LINE 帳號憑證；沒連接或讀不到時為空字串 */
async function tokenOf(db, projectId, kind) {
  if (kind !== 'inspection') {
    const snap = await db.collection(ACCOUNTS).doc(accountId(projectId, kind)).get();
    return snap.exists ? secrets.getSecret(secretNameOf(projectId, kind)) : '';
  }
  const project = await db.collection('projects').doc(projectId).get();
  return secrets.getSecret(text(project.data()?.lineChannelAccessTokenSecretName));
}

/** 申請人加了哪些 LINE 帳號的好友；LINE 不會告訴頁面是從哪個帳號打開的，連結沒帶建案時以此判斷 */
async function friendAccounts(accounts, lineId, checkFriend = isFriend) {
  const flags = await Promise.all(accounts.map(async (account) => {
    const token = await secrets.getSecret(account.secretName);
    return token ? (await checkFriend(token, lineId)) === true : false;
  }));
  return accounts.filter((_, i) => flags[i]);
}

async function connect(db, user, projectId, kind, accessToken) {
  if (kind === 'inspection') throw new HttpsError('invalid-argument', '驗屋小助理請在「批次管理 → 驗屋報告上傳設定」設定');
  const token = text(accessToken);
  if (!token) throw new HttpsError('invalid-argument', '請輸入 Channel access token');
  let info;
  try { info = await new LineClient(token).botInfo(); } catch (e) {
    throw new HttpsError('failed-precondition', `Channel access token 無法使用：${e.message}`);
  }
  const [customer, used] = await Promise.all([
    db.collection(CUSTOMER_CHANNELS).where('botUserId', '==', info.userId).limit(1).get(),
    db.collection(ACCOUNTS).where('botUserId', '==', info.userId).get(),
  ]);
  const name = info.displayName || info.basicId;
  if (!customer.empty) throw new HttpsError('failed-precondition', `「${name}」是給客戶加的官方 LINE，不能用來申請同仁帳號`);
  if (used.docs.some(d => d.id !== accountId(projectId, kind))) throw new HttpsError('already-exists', `「${name}」已用在其他建案或功能`);
  try { await secrets.setSecret(secretNameOf(projectId, kind), token); } catch (e) {
    throw new HttpsError('internal', `儲存失敗：${e.message}`);
  }
  await db.collection(ACCOUNTS).doc(accountId(projectId, kind)).set({
    projectId, kind, botUserId: info.userId, basicId: info.basicId || '', displayName: name, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.userKey,
  });
  return { displayName: name };
}

const disconnect = (db, projectId, kind) => db.collection(ACCOUNTS).doc(accountId(projectId, kind)).delete();

const kindLabel = kind => KINDS[kind].label;

module.exports = { listProjects, listAccounts, tokenOf, friendAccounts, connect, disconnect, kindLabel };
