// 客戶官方 LINE：Webhook（LINE Developers 填這個網址，所有建案的官方帳號共用）
// 驗簽 → 留下綁定碼、客戶私訊、加好友、封鎖 → 加密寫入 lineCustomerEvents 後立即回 200，由觸發器處理後刪除。
// 事件內含 LINE userId、對話與綁定碼，所以整筆加密。

const { FieldValue } = require('firebase-admin/firestore');
const { getDb } = require('../lineAi/db');
const { verifySignature } = require('../lineAi/line');
const { encrypt, decrypt } = require('../lineAi/crypto');
const secrets = require('../salesAi/secrets');
const { channelByBotUserId, channelSecret, clientFor } = require('./channels');
const { wantsEvent, handleEvent } = require('./events');

const EVENTS = 'lineCustomerEvents';

async function handleWebhook(req, res) {
  if (req.method !== 'POST') { res.status(200).send('OK'); return; }
  const body = req.body || {};
  const channel = body.destination ? await channelByBotUserId(String(body.destination)) : null;
  if (!channel) {
    console.warn(`[customerLineWebhook] 未登記的官方帳號：${body.destination || '(無 destination)'}`);
    res.status(404).send('Unknown channel');
    return;
  }
  const signature = req.get('x-line-signature');
  let valid = verifySignature(req.rawBody, signature, await channelSecret(channel.projectId));
  if (!valid) {
    // 後台剛更新 Channel Secret 時，本實例的金鑰快取可能還是舊的
    secrets.clearCache();
    valid = verifySignature(req.rawBody, signature, await channelSecret(channel.projectId));
  }
  if (!valid) {
    console.warn(`[customerLineWebhook] 簽章驗證失敗：${channel.projectId}`);
    res.status(401).send('Invalid signature');
    return;
  }
  const events = (Array.isArray(body.events) ? body.events : []).filter(wantsEvent);
  const col = getDb().collection(EVENTS);
  await Promise.all(events.map(async (event) => {
    const ref = event.webhookEventId ? col.doc(String(event.webhookEventId)) : col.doc();
    // LINE 重送同一事件時 webhookEventId 相同，create 失敗即略過
    await ref.create({ botUserId: channel.botUserId, eventEnc: await encrypt(JSON.stringify(event)), receivedAt: FieldValue.serverTimestamp() })
      .catch((e) => { if (e.code !== 6) throw e; });
  }));
  res.status(200).send('OK');
}

async function processQueued({ botUserId, eventEnc }) {
  const channel = await channelByBotUserId(botUserId);
  if (!channel) return;
  await handleEvent(channel, JSON.parse(await decrypt(eventEnc)), await clientFor(channel.projectId));
}

module.exports = { EVENTS, handleWebhook, processQueued };
