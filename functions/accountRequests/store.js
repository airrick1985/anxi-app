// 帳號申請：資料位置與加解密
// accountRequests/{LINE 帳號＋建案的雜湊}：同一人在同一建案只有一筆，重新申請會覆蓋；經過留在 accountRequestLogs
// Firestore 規則目前允許前端讀取所有集合，所以姓名、電話、Email、LINE 帳號、退回原因一律加密後才寫入。

const { FieldValue, Timestamp, FieldPath } = require('firebase-admin/firestore');
const { getDb, toMillis, toIso } = require('../lineAi/db');
const { encrypt, decrypt, hmac } = require('../lineAi/crypto');

const REQUESTS = 'accountRequests';
const LOGS = 'accountRequestLogs';
const ACCOUNTS = 'staffLineAccounts';

const text = v => String(v ?? '').trim();
const isDocId = v => typeof v === 'string' && /^[^/]{1,200}$/.test(v) && v !== '.' && v !== '..';

const seal = value => encrypt(JSON.stringify(value));
const open = async payload => JSON.parse(await decrypt(payload));

const lineHash = lineId => hmac(`accountRequest|${lineId}`);
const requestId = async (lineId, projectId) => (await hmac(`accountRequest|${lineId}|${projectId}`)).slice(0, 40);

/** 稽核紀錄；失敗不影響操作 */
async function addLog(db, entry) {
  await db.collection(LOGS).add({ ...entry, at: FieldValue.serverTimestamp() })
    .catch(e => console.error(`[accountRequests] 寫入紀錄失敗: ${e.message}`));
}

module.exports = { REQUESTS, LOGS, ACCOUNTS, getDb, FieldValue, Timestamp, FieldPath, toMillis, toIso, text, isDocId, seal, open, lineHash, requestId, addLog };
