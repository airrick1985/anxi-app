// 簽約客戶管理：Cloud Functions 匯出
// - customerCareApi：員工操作（權限「簽約客戶管理」；銷售移交用銷控權限）
// - customerCarePortal：客戶由官方 LINE 開啟的自助查詢
// - customerCareFile：檔案網址（簽章驗證）
// - customerCareSchedule：每分鐘處理預約發送、繳款提醒、來訊與待辦通知
// 客戶傳來的訊息由 customerLineProcessEvent 轉進來，見 hooks.js

const { onCall } = require('../utils/accountGuard');
const { onRequest } = require('firebase-functions/v2/https');
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { SYSTEM_NOTIFY_TOKEN_ENV } = require('../lineAi/settings');
const { handleApi } = require('./api');
const { handlePortal } = require('./portal');
const { handleFile } = require('./assets');
const { runSchedule } = require('./schedule');

const region = 'asia-east1';
const secrets = [SYSTEM_NOTIFY_TOKEN_ENV, 'EVERY8D_UID', 'EVERY8D_PWD'];

// 檔案以 base64 上傳並加密，需要較多記憶體；限制併發避免同時多個大檔案用完
const customerCareApi = onCall({ region, memory: '1GiB', timeoutSeconds: 300, concurrency: 20, secrets }, handleApi);
const customerCarePortal = onCall({ region, memory: '1GiB', timeoutSeconds: 120, concurrency: 20, secrets: [SYSTEM_NOTIFY_TOKEN_ENV] }, handlePortal);
const customerCareFile = onRequest({ region, memory: '1GiB', timeoutSeconds: 60, concurrency: 16, invoker: 'public' }, async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) { res.status(405).send('Method not allowed'); return; }
  try { await handleFile(req, res); } catch (e) {
    console.error(`[customerCareFile] ${e.message}`);
    if (!res.headersSent) res.status(500).type('text/plain; charset=utf-8').send('暫時無法開啟，請稍後再試');
  }
});
const customerCareSchedule = onSchedule({ schedule: 'every 1 minutes', timeZone: 'Asia/Taipei', region, memory: '1GiB', timeoutSeconds: 300, maxInstances: 1, secrets }, runSchedule);

module.exports = { customerCareApi, customerCarePortal, customerCareFile, customerCareSchedule };
