// Excel 批次寫入時逐戶不同步 Google Sheet，整批寫完（或整批復原）後在這裡同步一次。
// 需要 index.js 的同步程式，所以不放在 paymentRecordsApi（避免冷啟動載入整份 index.js）。
const { onDocumentWritten } = require('firebase-functions/v2/firestore');

/** @param {{ syncSalesSheet: Function, notifyFailure: Function, getDb: Function, secrets: string[] }} deps */
const createPaymentBatchSheetSync = ({ syncSalesSheet, notifyFailure, getDb, secrets }) => onDocumentWritten({
  document: 'projects/{projectId}/paymentBatches/{batchId}', database: 'anxi-app', region: 'asia-east1', memory: '512MiB', timeoutSeconds: 300, secrets,
}, async (event) => {
  const token = event.data?.after?.data()?.sheetSync;
  if (!token || token === event.data.before?.data()?.sheetSync) return;
  const { projectId } = event.params;
  const db = getDb();
  const { salesSheetId, salesSheetTabName } = (await db.collection('projects').doc(projectId).get()).data() || {};
  if (!salesSheetId || !salesSheetTabName) return;
  try {
    await syncSalesSheet({ db, projectId, spreadsheetId: salesSheetId, sheetName: salesSheetTabName });
  } catch (e) {
    console.error(`[paymentBatchSheetSync] ${projectId} 同步失敗:`, e);
    await notifyFailure(db, projectId, 'sales', e.message, { spreadsheetId: salesSheetId, sheetName: salesSheetTabName });
  }
});

module.exports = { createPaymentBatchSheetSync };
