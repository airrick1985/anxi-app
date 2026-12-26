// 繳款紀錄：Cloud Functions 匯出
const { onCall } = require('../utils/accountGuard');
const { DRIVE_SECRETS } = require('./proof');
const { handleApi } = require('./api');

// 憑證以 base64 上傳、Excel 一次可能更新上百戶；限制併發避免記憶體用完
const paymentRecordsApi = onCall({ region: 'asia-east1', memory: '1GiB', timeoutSeconds: 540, concurrency: 20, secrets: DRIVE_SECRETS }, handleApi);

module.exports = { paymentRecordsApi };
