// 客戶 LINE 綁定：官方帳號 webhook 事件（綁定碼訊息、加好友、封鎖）
// 由 webhook.js 呼叫；其他客戶私訊轉給「簽約客戶管理」，沒有使用該功能的建案不儲存。

const { getDb } = require('../lineAi/db');
const store = require('./store');
const { extractBuyer, compareBuyer, maskName } = require('./card');
const { notifyStaff } = require('./notify');
const care = require('../customerCare/hooks');
const { wantsMessage } = require('../customerCare/threads');

const CODE_RE = new RegExp(`綁定碼[\\s:：]*([${store.CODE_ALPHABET}]{${store.CODE_LENGTH}})(?![A-Z0-9])`, 'i');

function codeFromEvent(event) {
  if (event?.type !== 'message' || event.source?.type !== 'user' || event.message?.type !== 'text') return null;
  const m = String(event.message.text || '').match(CODE_RE);
  return m ? m[1].toUpperCase() : null;
}

function wantsEvent(event) {
  if (event?.source?.type !== 'user') return false;
  return event.type === 'follow' || event.type === 'unfollow' || codeFromEvent(event) !== null || wantsMessage(event);
}

const REPLY = {
  invalid: '綁定碼無效或已過期，請重新開啟表單或 QR Code，或洽服務人員。',
  busy: '系統忙碌中，請稍後再傳送一次綁定碼。',
  bound: ({ unitId, masked }) => `${unitId} ${masked}\n綁定成功`.replace(/ \n/, '\n'),
  already: ({ unitId }) => `${unitId} 已經綁定這個 LINE 帳號`,
  taken: ({ unitId }) => `${unitId} 已由其他 LINE 帳號綁定，如需更換請洽服務人員。`,
};

async function respond(client, event, lineUserId, text) {
  const messages = [{ type: 'text', text }];
  try {
    await client.reply(event.replyToken, messages);
  } catch (e) {
    // 回覆憑證逾時才改用主動發送（會計入訊息額度），否則客戶不知道有沒有綁成功
    console.warn(`[customerLine] 回覆失敗，改用主動發送: ${e.message}`);
    await client.push(lineUserId, messages).catch(err => console.error(`[customerLine] 主動發送也失敗: ${err.message}`));
  }
}

async function unitContext(db, { projectId, unitId, submissionId = null }) {
  const [project, household, submission] = await Promise.all([
    db.collection('projects').doc(projectId).get(),
    db.collection('salesHouseholds').doc(`${projectId}_${unitId}`).get(),
    submissionId ? db.collection('customFormSubmissions').doc(submissionId).get() : null,
  ]);
  const h = household.exists ? household.data() : {};
  const sub = submission?.exists ? submission.data() : null;
  let buyer = null;
  if (sub?.formId) {
    const form = await db.collection('customFormTemplates').doc(sub.formId).get();
    if (form.exists) buyer = extractBuyer(form.data(), sub);
  }
  return {
    projectName: project.exists ? project.data().name || projectId : projectId,
    buyerName: h.buyerName || buyer?.name || '',
    formId: sub?.formId || null,
    mismatch: buyer ? compareBuyer(buyer, h).diff.filter(label => ['姓名', '電話'].includes(label)) : [],
  };
}

async function handleCode(db, channel, event, client, code) {
  const lineUserId = event.source.userId;
  let outcome;
  let profile;
  try {
    const p = await client.userProfile(lineUserId).catch((e) => {
      console.warn(`[customerLine] 讀取客戶 LINE 資料失敗: ${e.message}`);
      return {};
    });
    profile = { lineUserId, name: p.displayName || '', pictureUrl: p.pictureUrl || null };
    outcome = await store.bindWithCode(db, { code, channel, profile });
    outcome.lineName = p.displayName || '';
  } catch (e) {
    console.error(`[customerLine] 綁定失敗: ${e.message}`);
    await respond(client, event, lineUserId, REPLY.busy);
    return;
  }
  if (outcome.result === 'invalid') {
    await respond(client, event, lineUserId, REPLY.invalid);
    return;
  }
  const { projectId, unitId, result } = outcome;
  // 已經綁定完成：之後的讀取或通知出錯都不能讓客戶以為失敗
  const ctx = await unitContext(db, outcome).catch((e) => {
    console.error(`[customerLine] 讀取戶別資料失敗 ${projectId}/${unitId}: ${e.message}`);
    return { projectName: '', buyerName: '', formId: null, mismatch: [] };
  });
  await respond(client, event, lineUserId, REPLY[result]({ unitId, masked: maskName(ctx.buyerName) }));
  if (result === 'bound') {
    await care.onBound(db, channel, { unitId, profile });
    await notifyStaff(db, { type: 'bind', projectId, unitId, lineName: outcome.lineName, ...ctx });
  }
}

async function handleBlockChange(db, channel, event) {
  const lineUserId = event.source?.userId;
  if (!lineUserId) return;
  const blocked = event.type === 'unfollow';
  const units = await store.setBlocked(db, { botUserId: channel.botUserId, lineUserId, blocked });
  await care.onBlockChange(db, channel, lineUserId, blocked);
  if (!blocked) return;
  for (const { projectId, unitId } of units.filter(u => u.projectId === channel.projectId)) {
    const [ctx, binding] = await Promise.all([unitContext(db, { projectId, unitId }), store.bindingRef(db, projectId, unitId).get()]);
    const profile = await store.readProfile(binding.data());
    await notifyStaff(db, { type: 'block', projectId, unitId, lineName: profile?.name || '', ...ctx });
  }
}

async function handleEvent(channel, event, client) {
  if (!wantsEvent(event)) return;
  const db = getDb();
  const code = codeFromEvent(event);
  if (code) await handleCode(db, channel, event, client, code);
  else if (wantsMessage(event)) await care.onMessage(db, channel, event, client);
  else await handleBlockChange(db, channel, event);
}

module.exports = { handleEvent, wantsEvent, codeFromEvent };
