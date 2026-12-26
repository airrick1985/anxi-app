// 簽約客戶管理：檔案（客服上傳、客戶傳來的圖片與檔案）
// 內容加密後放在 Storage，只能透過 customerCareFile 以簽章網址讀取。
//   s=c：給客戶的網址（長期有效，LINE 顯示圖片與客戶開檔案都用它），一般檔案會記錄開啟次數
//   s=s：給客服畫面用，隔天失效

const crypto = require('crypto');
const { getStorage } = require('firebase-admin/storage');
const { HttpsError } = require('firebase-functions/v2/https');
const { encryptBuffer, decryptBuffer, hmac } = require('../lineAi/crypto');
const { getDb, col, text, newId, isDocId, seal, open, FieldValue, toIso } = require('./db');
const { FILE_URL, MAX_FILE_BYTES } = require('./constants');

const DAY_MS = 24 * 60 * 60 * 1000;
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png' };
const VIDEO_TYPES = { 'video/mp4': 'mp4' };
const BLOCKED_EXT = ['exe', 'bat', 'cmd', 'com', 'msi', 'scr', 'ps1', 'vbs', 'jar', 'js', 'html', 'htm', 'svg', 'xhtml', 'xml'];
const MIME_BY_EXT = {
  pdf: 'application/pdf', doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', txt: 'text/plain', csv: 'text/csv', zip: 'application/zip',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', gif: 'image/gif', mp4: 'video/mp4', mov: 'video/quicktime', m4a: 'audio/mp4',
};
// 瀏覽器直接顯示的類型；其他一律下載，避免惡意檔案在本網域執行
const INLINE = /^(image\/(jpeg|png|gif|webp)|video\/mp4|video\/quicktime|audio\/(mp4|x-m4a)|application\/pdf)$/;

const bucket = () => getStorage().bucket();
const objectPath = (projectId, assetId, preview = false) => `customerCare/${projectId}/${assetId}${preview ? '_p' : ''}`;
const extOf = name => (String(name).match(/\.([A-Za-z0-9]{1,8})$/)?.[1] || '').toLowerCase();
const cleanName = name => text(name).replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '').slice(0, 120) || '檔案';

function sniff(buffer) {
  if (buffer[0] === 0xFF && buffer[1] === 0xD8 && buffer[2] === 0xFF) return 'image/jpeg';
  if (buffer.subarray(0, 4).toString('latin1') === '\x89PNG') return 'image/png';
  if (buffer.subarray(0, 4).toString('latin1') === '%PDF') return 'application/pdf';
  if (buffer.subarray(4, 8).toString('latin1') === 'ftyp') return 'video/mp4';
  return null;
}

const kindOf = mime => (IMAGE_TYPES[mime] ? 'image' : (VIDEO_TYPES[mime] ? 'video' : 'file'));

async function writeObject(path, buffer) {
  await bucket().file(path).save(await encryptBuffer(buffer), { resumable: false, contentType: 'application/octet-stream', metadata: { cacheControl: 'private, no-store' } });
}

/**
 * 儲存檔案。圖片以內容判斷格式：LINE 只接受 JPEG／PNG，其他格式當一般檔案處理
 * @returns {{ id, name, mime, size, kind }}
 */
async function saveAsset(db, projectId, { buffer, name, mime, preview = null, source, user = null, threadId = null }) {
  if (!buffer?.length) throw new HttpsError('invalid-argument', '檔案是空的');
  if (buffer.length > MAX_FILE_BYTES) throw new HttpsError('invalid-argument', `單檔上限 ${MAX_FILE_BYTES / 1024 / 1024}MB`);
  let fileName = cleanName(name);
  const ext = extOf(fileName);
  if (source !== 'customer' && BLOCKED_EXT.includes(ext)) throw new HttpsError('invalid-argument', `不支援 .${ext} 檔案`);
  const real = sniff(buffer);
  const type = real || (MIME_BY_EXT[ext] && !IMAGE_TYPES[MIME_BY_EXT[ext]] ? MIME_BY_EXT[ext] : null) || (/^(audio|video)\/[\w.+-]+$/.test(mime || '') ? mime : 'application/octet-stream');
  const kind = kindOf(type);
  if (!ext && (IMAGE_TYPES[type] || VIDEO_TYPES[type])) fileName += `.${IMAGE_TYPES[type] || VIDEO_TYPES[type]}`;
  const id = newId();
  const hasPreview = !!preview?.length && !!IMAGE_TYPES[sniff(preview)] && preview.length <= 1024 * 1024;
  await Promise.all([writeObject(objectPath(projectId, id), buffer), hasPreview ? writeObject(objectPath(projectId, id, true), preview) : null]);
  await col.assets(db, projectId).doc(id).set({
    nameEnc: await seal(fileName), mime: type, size: buffer.length, kind, hasPreview, source, threadId,
    createdByKey: user?.userKey || null, createdAt: FieldValue.serverTimestamp(), openCount: 0, lastOpenAt: null,
  });
  return { id, name: fileName, mime: type, size: buffer.length, kind, hasPreview };
}

function decodeBase64(value, label = '檔案') {
  if (typeof value !== 'string' || !value) throw new HttpsError('invalid-argument', `缺少${label}`);
  if (value.length > MAX_FILE_BYTES * 1.4) throw new HttpsError('invalid-argument', `單檔上限 ${MAX_FILE_BYTES / 1024 / 1024}MB`);
  return Buffer.from(value.replace(/^data:[^,]*,/, ''), 'base64');
}

const sign = async (projectId, assetId, scope, expires) => (await hmac(`file:${projectId}:${assetId}:${scope}:${expires || ''}`)).slice(0, 40);

async function urlFor(projectId, assetId, { scope = 's', preview = false } = {}) {
  // 客服網址的到期時間取整天，同一天內網址相同，瀏覽器才能快取
  const expires = scope === 's' ? String((Math.floor(Date.now() / DAY_MS) + 2) * DAY_MS) : '';
  const params = new URLSearchParams({ p: projectId, a: assetId, s: scope, ...(expires ? { e: expires } : {}), k: await sign(projectId, assetId, scope, expires) });
  if (preview) params.set('v', 'p');
  return `${FILE_URL}?${params}`;
}

async function getAsset(db, projectId, assetId) {
  if (!isDocId(assetId)) return null;
  const snap = await col.assets(db, projectId).doc(assetId).get();
  if (!snap.exists || snap.data().deleted === true) return null;
  const { nameEnc, ...data } = snap.data();
  return { id: snap.id, ...data, name: await open(nameEnc) || '檔案' };
}

async function presentAsset(projectId, asset, scope = 's') {
  if (!asset) return null;
  return {
    id: asset.id, name: asset.name, mime: asset.mime, size: asset.size, kind: asset.kind,
    url: await urlFor(projectId, asset.id, { scope }), previewUrl: asset.hasPreview ? await urlFor(projectId, asset.id, { scope, preview: true }) : null,
    openCount: asset.openCount || 0, lastOpenAt: toIso(asset.lastOpenAt),
  };
}

/** 客戶收回訊息時刪除內容 */
async function removeAsset(db, projectId, assetId) {
  await Promise.all([false, true].map(p => bucket().file(objectPath(projectId, assetId, p)).delete({ ignoreNotFound: true })));
  await col.assets(db, projectId).doc(assetId).set({ deleted: true, nameEnc: null }, { merge: true });
}

const readObject = async (projectId, assetId, preview) => decryptBuffer((await bucket().file(objectPath(projectId, assetId, preview)).download())[0]);

const sameKey = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** 檔案網址的入口；影片需要支援 Range，iPhone 才能播放 */
async function handleFile(req, res) {
  res.set('Access-Control-Allow-Origin', '*');
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'no-referrer');
  const { p, a, s, e = '', k = '', v } = req.query || {};
  const fail = (code, message) => { res.set('Cache-Control', 'no-store'); res.status(code).type('text/plain; charset=utf-8').send(message); };
  if (![p, a].every(isDocId) || !['c', 's'].includes(s) || typeof k !== 'string') { fail(404, '找不到檔案'); return; }
  if (!sameKey(k, await sign(p, a, s, s === 's' ? String(e) : ''))) { fail(404, '找不到檔案'); return; }
  if (s === 's' && Number(e) < Date.now()) { fail(410, '連結已過期，請回到系統重新開啟'); return; }
  const db = getDb();
  const asset = await getAsset(db, p, a);
  if (!asset) { fail(404, '檔案已不存在'); return; }
  const preview = v === 'p' && asset.hasPreview;
  const buffer = await readObject(p, a, preview);
  const range = String(req.get('range') || '').match(/^bytes=(\d*)-(\d*)$/);
  if (s === 'c' && asset.kind === 'file' && req.method === 'GET' && !range && !/line-poker|bot|crawler|preview/i.test(req.get('user-agent') || '')) {
    await col.assets(db, p).doc(a).set({ openCount: FieldValue.increment(1), lastOpenAt: FieldValue.serverTimestamp() }, { merge: true }).catch(() => {});
  }
  const type = preview ? sniff(buffer) || 'image/jpeg' : asset.mime;
  res.set('Content-Type', type);
  res.set('Content-Disposition', `${INLINE.test(type) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(asset.name)}`);
  res.set('Cache-Control', 'private, max-age=86400');
  res.set('Accept-Ranges', 'bytes');
  if (range && (range[1] || range[2])) {
    const size = buffer.length;
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) { res.set('Content-Range', `bytes */${size}`); res.status(416).end(); return; }
    res.set('Content-Range', `bytes ${start}-${end}/${size}`);
    res.status(206).send(buffer.subarray(start, end + 1));
    return;
  }
  res.status(200).send(buffer);
}

module.exports = { saveAsset, decodeBase64, getAsset, presentAsset, removeAsset, urlFor, handleFile, kindOf, cleanName };
