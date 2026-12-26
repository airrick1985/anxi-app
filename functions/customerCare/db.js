// 簽約客戶管理：資料位置與共用存取
// careProjects/{projectId}：本案設定與初始化狀態
//   units/{unitId}          客服狀態（待交接、已移交、客服負責中、退戶）、負責客服、交接事項
//   threads/{LINE 帳號雜湊}  與一位客戶的對話；messages 為訊息
//   notices/{id}            批次通知與繳款提醒；results 為每位收件人的結果
//   cases、todos、notes、docs（給客戶看的文件）、assets、templates、logs
// careSignals/{projectId}：只有版本號，前端監聽它來得知要重新讀取
// Firestore 規則目前允許前端讀取所有集合，所以姓名、電話、對話、備註、檔名一律加密後才寫入。

const crypto = require('crypto');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { getDb, toMillis, toIso } = require('../lineAi/db');
const { encrypt, decrypt } = require('../lineAi/crypto');

const PROJECTS = 'careProjects';
const SIGNALS = 'careSignals';
const PREFS = 'careStaffPrefs';
const BATCH_LIMIT = 400;

const projectRef = (db, projectId) => db.collection(PROJECTS).doc(projectId);
const sub = name => (db, projectId) => projectRef(db, projectId).collection(name);
const col = {
  units: sub('units'), threads: sub('threads'), notices: sub('notices'), cases: sub('cases'), todos: sub('todos'),
  notes: sub('notes'), docs: sub('docs'), assets: sub('assets'), templates: sub('templates'), logs: sub('logs'),
};

const text = v => String(v ?? '').trim();
const newId = () => crypto.randomBytes(10).toString('hex');
const isDocId = v => typeof v === 'string' && v.length > 0 && v.length <= 200 && !v.includes('/') && v !== '.' && v !== '..';

const seal = value => encrypt(JSON.stringify(value));
async function open(payload) {
  if (!payload) return null;
  try { return JSON.parse(await decrypt(payload)); } catch (e) {
    console.error(`[customerCare] 解密失敗: ${e.message}`);
    return null;
  }
}

/** 通知前端本案資料有變動；失敗不影響操作（前端另有定時更新） */
async function bump(db, projectId) {
  await db.collection(SIGNALS).doc(projectId).set({ rev: Date.now() }).catch(e => console.warn(`[customerCare] 更新版本號失敗: ${e.message}`));
}

async function commitAll(db, writes) {
  for (let i = 0; i < writes.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    writes.slice(i, i + BATCH_LIMIT).forEach(write => write(batch));
    await batch.commit();
  }
}

/** 限制同時進行的數量，逐一處理 */
async function eachLimit(items, limit, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
}

module.exports = {
  getDb, toMillis, toIso, FieldValue, Timestamp, PROJECTS, SIGNALS, PREFS, projectRef, col,
  text, newId, isDocId, seal, open, bump, commitAll, eachLimit,
};
