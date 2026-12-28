// 繳款憑證：上傳到戶別的 Drive 資料夾、改名、移到垃圾桶、從垃圾桶復原
const { Readable } = require('stream');
const { HttpsError } = require('firebase-functions/v2/https');
const { text } = require('./record');
const { ownerProps } = require('../utils/driveOwner');

const MAX_SIZE = 10 * 1024 * 1024;
const DRIVE_SECRETS = ['DRIVE_CLIENT_ID', 'DRIVE_CLIENT_SECRET', 'DRIVE_REFRESH_TOKEN'];

let client = null;
function drive() {
  if (!client) {
    // 只載入 Drive，不載入整套 googleapis（縮短冷啟動）
    const { drive: createDrive } = require('googleapis/build/src/apis/drive');
    const { OAuth2Client } = require('google-auth-library');
    const auth = new OAuth2Client(process.env.DRIVE_CLIENT_ID, process.env.DRIVE_CLIENT_SECRET, 'https://developers.google.com/oauthplayground');
    auth.setCredentials({ refresh_token: process.env.DRIVE_REFRESH_TOKEN });
    client = createDrive({ version: 'v3', auth });
  }
  return client;
}

/** 檔名：{YYYYMMDD}-{戶別}-{金額}-{期別 備註}.{副檔名} */
function proofName(unitId, record, ext) {
  const label = [record.period, record.note].map(text).filter(Boolean).join(' ').replace(/[\\/:*?"<>|\r\n]/g, '').trim().slice(0, 30);
  return `${[text(record.date).replace(/-/g, ''), unitId, String(record.amount), label].filter(Boolean).join('-')}.${ext}`;
}

function sniff(buffer) {
  const head = buffer.subarray(0, 12).toString('latin1');
  if (head.startsWith('\xFF\xD8\xFF')) return ['image/jpeg', 'jpg'];
  if (head.startsWith('\x89PNG')) return ['image/png', 'png'];
  if (head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP') return ['image/webp', 'webp'];
  if (head.startsWith('%PDF')) return ['application/pdf', 'pdf'];
  return null;
}

function driveError(e) {
  if (e instanceof HttpsError) return e;
  if (e?.response?.data?.error === 'invalid_grant') {
    client = null;
    return new HttpsError('unavailable', 'Google Drive 授權已過期，請聯絡系統管理員');
  }
  console.error(`[payments] Drive 失敗: ${e?.message}`);
  return new HttpsError('unavailable', '憑證上傳失敗，請稍後再試');
}

/** 上傳憑證；record 只用來組檔名 */
async function uploadProof(projectId, household, unitId, record, base64) {
  if (!household?.driveFolderUrl) throw new HttpsError('failed-precondition', `${unitId} 尚未設定「戶別資料夾位置」，無法上傳憑證`);
  const folderId = String(household.driveFolderUrl).match(/[-\w]{25,}/)?.[0];
  if (!folderId) throw new HttpsError('failed-precondition', `${unitId} 的「戶別資料夾位置」不是有效的 Google Drive 連結`);
  const buffer = Buffer.from(String(base64).replace(/^data:[^,]*,/, ''), 'base64');
  if (buffer.length > MAX_SIZE) throw new HttpsError('invalid-argument', '憑證上限 10MB');
  const type = sniff(buffer);
  if (!type) throw new HttpsError('invalid-argument', '憑證只接受 JPG、PNG、WEBP 或 PDF');
  try {
    const { data } = await drive().files.create({
      requestBody: { name: proofName(unitId, record, type[1]), parents: [folderId], appProperties: ownerProps(projectId) },
      media: { mimeType: type[0], body: Readable.from(buffer) }, fields: 'id, name, webViewLink', supportsAllDrives: true,
    });
    return { fileId: data.id, fileName: data.name, webViewLink: data.webViewLink, mimeType: type[0], uploadedAt: new Date().toISOString() };
  } catch (e) { throw driveError(e); }
}

const extOf = file => (String(file?.fileName || '').match(/\.(\w+)$/)?.[1] || 'jpg').toLowerCase();
/** 內容改變後的憑證資料：先寫進紀錄，Drive 上的檔名在寫入成功後才改 */
const renamedFile = (unitId, record) => ({ ...record.file, fileName: proofName(unitId, record, extOf(record.file)) });

/** 改名與移到垃圾桶失敗都不影響紀錄，回報 false 由畫面提醒 */
async function rename(fileId, name) {
  try {
    await drive().files.update({ fileId, requestBody: { name }, supportsAllDrives: true });
    return true;
  } catch (e) {
    console.warn(`[payments] 憑證改名失敗 ${fileId}: ${e.message}`);
    return false;
  }
}

async function setTrashed(fileId, trashed) {
  try {
    await drive().files.update({ fileId, requestBody: { trashed }, supportsAllDrives: true });
    return true;
  } catch (e) {
    console.warn(`[payments] 憑證${trashed ? '移至垃圾桶' : '復原'}失敗 ${fileId}: ${e.message}`);
    return false;
  }
}

module.exports = { DRIVE_SECRETS, uploadProof, renamedFile, rename, setTrashed, proofName, sniff };
