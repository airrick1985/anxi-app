// 客戶官方 LINE：各建案的官方帳號（lineCustomerChannels/{projectId}），由「銷控系統 → 後台設定 → 官方 LINE」維護
// 一個建案一個官方帳號；金鑰放 Secret Manager。與 LINE AI 助理的官方帳號（lineAiChannels）互不相干。
// 綁定以 botUserId 辨識屬於哪個官方帳號：換帳號後舊綁定失效，換回來又有效。

const { getDb } = require('../lineAi/db');
const { LineClient } = require('../lineAi/line');
const { REGION } = require('../lineAi/settings');
const secrets = require('../salesAi/secrets');

const CHANNELS = 'lineCustomerChannels';
const PROJECT_ID = process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || 'apps-script-api-443402';
const WEBHOOK_URL = `https://${REGION}-${PROJECT_ID}.cloudfunctions.net/customerLineWebhook`;
const APP_URL = 'https://anxismart.com';
const CACHE_TTL_MS = 30 * 1000;

let cache = null;
const invalidate = () => { cache = null; };

/** 各實例快取 30 秒；儲存設定時清除本實例快取 */
function listChannels({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.value;
  const value = getDb().collection(CHANNELS).get().then(snap => snap.docs.map(d => ({ ...d.data(), projectId: d.id })));
  cache = { at: Date.now(), value };
  value.catch(invalidate);
  return value;
}

const channelOfProject = async (projectId, opts) => (await listChannels(opts)).find(c => c.projectId === projectId) || null;

async function channelByBotUserId(botUserId) {
  const match = c => c.botUserId === botUserId;
  // 剛設定的官方帳號：快取裡找不到時重讀一次
  return (await listChannels()).find(match) || (await listChannels({ fresh: true })).find(match) || null;
}

const secretNames = projectId => ({ token: `LINECUST_${projectId}_TOKEN`, secret: `LINECUST_${projectId}_SECRET` });
const channelSecret = projectId => secrets.getSecret(secretNames(projectId).secret);
const clientFor = async projectId => new LineClient(await secrets.getSecret(secretNames(projectId).token));

module.exports = { CHANNELS, WEBHOOK_URL, APP_URL, invalidate, listChannels, channelOfProject, channelByBotUserId, secretNames, channelSecret, clientFor };
