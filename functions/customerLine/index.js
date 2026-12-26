// 客戶 LINE 綁定：Cloud Functions 匯出
// - customerLineBinding：綁定連結、狀態、總覽、解除綁定、官方帳號設定
// - customerLineWebhook／customerLineProcessEvent：接收並處理官方帳號事件
// - applyCustomerCardToSales：客戶送出或修改客戶資料卡時，把銷控空白的買方欄位補上

const { onCall } = require('../utils/accountGuard');
const { onRequest } = require('firebase-functions/v2/https');
const { onDocumentCreated, onDocumentWritten } = require('firebase-functions/v2/firestore');
const { FieldValue } = require('firebase-admin/firestore');
const { getDb } = require('../lineAi/db');
const { SYSTEM_NOTIFY_TOKEN_ENV } = require('../lineAi/settings');
const store = require('./store');
const { handleApi } = require('./api');
const { EVENTS, handleWebhook, processQueued } = require('./webhook');
const { isCustomerDataCardForm, extractBuyer, compareBuyer } = require('./card');

const base = { region: 'asia-east1', memory: '512MiB' };

/** 只處理鎖定戶別的連結；已有的資料不覆蓋，姓名不同時整筆不帶入 */
async function applyCard(db, submissionId, submission) {
  if (!submission || submission.isDeleted === true) return null;
  const { projectId, unitId, formId } = submission;
  if (!projectId || !unitId || !formId) return null;
  const form = await db.collection('customFormTemplates').doc(formId).get();
  if (!form.exists || !isCustomerDataCardForm(form.data())) return null;
  if (!await store.lockedLinkOf(db, submission)) return null;
  const buyer = extractBuyer(form.data(), submission);
  const ref = db.collection('salesHouseholds').doc(`${projectId}_${unitId}`);
  const filled = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) return [];
    const result = compareBuyer(buyer, snap.data());
    if (!result.filled.length) return [];
    tx.update(ref, { ...result.updates, updatedAt: FieldValue.serverTimestamp() });
    return result.filled;
  });
  if (filled.length) await store.addLog(db, { projectId, unitId, action: 'autofill', detail: filled.join('、') });
  return filled;
}

const answers = d => JSON.stringify([d?.data || null, d?.readableSnapshot || null, d?.isDeleted === true]);

const applyCustomerCardToSales = onDocumentWritten({ ...base, document: 'customFormSubmissions/{submissionId}', database: 'anxi-app' }, async (event) => {
  const after = event.data?.after?.data();
  // 通知旗標等中繼欄位更新也會觸發，內容沒變就不處理
  if (!after || answers(event.data?.before?.data()) === answers(after)) return;
  const id = event.data.after.id;
  try {
    const filled = await applyCard(getDb(), id, after);
    if (filled?.length) console.log(`[customerLine] ${after.projectId}/${after.unitId} 自動帶入：${filled.join('、')}`);
  } catch (e) {
    console.error(`[customerLine] 自動帶入買方資料失敗 ${id}: ${e.message}`);
  }
});

const customerLineBinding = onCall({ ...base, timeoutSeconds: 120 }, handleApi);

const customerLineWebhook = onRequest({ ...base, timeoutSeconds: 30, invoker: 'public', concurrency: 40 }, handleWebhook);

// 客戶傳來的圖片、影片會下載到記憶體再加密，所以限制同時處理的數量
const customerLineProcessEvent = onDocumentCreated({ ...base, document: `${EVENTS}/{eventId}`, database: 'anxi-app', memory: '1GiB', concurrency: 10, timeoutSeconds: 120, secrets: [SYSTEM_NOTIFY_TOKEN_ENV] }, async (event) => {
  const data = event.data?.data();
  if (!data) return;
  try {
    await processQueued(data);
  } catch (e) {
    console.error(`[customerLine] 處理事件失敗 ${event.data.id}: ${e.message}`);
  } finally {
    await event.data.ref.delete();
  }
});

module.exports = { customerLineBinding, applyCustomerCardToSales, customerLineWebhook, customerLineProcessEvent, applyCard };
