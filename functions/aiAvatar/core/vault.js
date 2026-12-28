// AI 助理存放在 Firestore／Storage 的內容一律加密：正式資料庫的規則允許前端直接讀寫，對話、操作內容與公司知識不能是明文。
// 內容連同存放位置一起加密（AES-GCM），所以從別的文件搬過來、或直接改資料庫偽造的內容都解不開。
// 金鑰沿用 LINEAI_ENC_KEY（Secret Manager）。
const zlib = require('node:zlib');
const { encryptBuffer, decryptBuffer } = require('../../lineAi/crypto');

const PREFIX = 'v1:';

/** @param {string} where 存放位置，例如 aiAvatarLogs/{id}#undo；解密時要一致 */
async function seal(where, value) {
  if (value === undefined || value === null) return null;
  return PREFIX + (await encryptBuffer(zlib.gzipSync(JSON.stringify([where, value])))).toString('base64');
}

/** 解不開（被竄改、位置不符、空值）一律回傳 null */
async function open(where, sealed) {
  if (typeof sealed !== 'string' || !sealed.startsWith(PREFIX)) return null;
  try {
    const [place, value] = JSON.parse(zlib.gunzipSync(await decryptBuffer(Buffer.from(sealed.slice(PREFIX.length), 'base64'))).toString('utf8'));
    return place === where ? value : null;
  } catch (e) {
    console.error(`[aiAvatar] ${where} 解密失敗: ${e.message}`);
    return null;
  }
}

module.exports = { seal, open, encryptBuffer, decryptBuffer };
