// 附件：圖片／PDF 加密存 Storage 並交給模型看；Excel／CSV 由前端解析成列後送上來，成為可統計、可批次修改的資料集
const { HttpsError } = require('firebase-functions/v2/https');
const { getStorage } = require('firebase-admin/storage');
const { encryptBuffer, decryptBuffer } = require('./vault');

const MAX_FILES = 5;
const MAX_MEDIA_BYTES = 8 * 1024 * 1024;
const MAX_SHEET_ROWS = 5000;
const MEDIA = { 'image/jpeg': 'image', 'image/png': 'image', 'image/webp': 'image', 'application/pdf': 'pdf' };

const ID = /^[A-Za-z0-9_-]{4,40}$/;
const pathOf = (access, threadId, id) => `ai-avatar/${access.userKey}/${threadId}/${id}`;

function parse(list) {
  const files = Array.isArray(list) ? list : [];
  if (files.length > MAX_FILES) throw new HttpsError('invalid-argument', `一次最多 ${MAX_FILES} 個檔案`);
  return files.map(f => {
    const id = String(f?.id || '');
    const name = String(f?.name || '檔案').slice(0, 120);
    if (!ID.test(id)) throw new HttpsError('invalid-argument', '附件編號錯誤');
    if (f.kind === 'sheet') {
      const sheets = (Array.isArray(f.sheets) ? f.sheets : []).slice(0, 10).map(s => ({
        name: String(s?.name || '工作表').slice(0, 60),
        rows: (Array.isArray(s?.rows) ? s.rows : []).filter(r => r && typeof r === 'object' && !Array.isArray(r)).slice(0, MAX_SHEET_ROWS),
      })).filter(s => s.rows.length);
      if (!sheets.length) throw new HttpsError('invalid-argument', `「${name}」沒有可讀取的資料`);
      return { id, name, kind: 'sheet', sheets };
    }
    const kind = MEDIA[f?.mimeType];
    if (!kind) throw new HttpsError('invalid-argument', `不支援「${name}」的格式`);
    const data = String(f.data || '');
    if (!data || data.length * 0.75 > MAX_MEDIA_BYTES) throw new HttpsError('invalid-argument', `「${name}」超過 8MB`);
    return { id, name, kind, mimeType: f.mimeType, data };
  });
}

async function save(access, threadId, files) {
  const bucket = getStorage().bucket();
  await Promise.all(files.map(async f => {
    const file = bucket.file(pathOf(access, threadId, f.id));
    const body = f.kind === 'sheet' ? Buffer.from(JSON.stringify(f.sheets)) : Buffer.from(f.data, 'base64');
    await file.save(await encryptBuffer(body), { resumable: false, contentType: 'application/octet-stream', metadata: { cacheControl: 'private, no-store' } });
  }));
}

async function read(access, threadId, meta) {
  const buf = await decryptBuffer((await getStorage().bucket().file(pathOf(access, threadId, meta.id)).download())[0]);
  return meta.kind === 'sheet' ? { ...meta, sheets: JSON.parse(buf.toString('utf8')) } : { ...meta, data: buf.toString('base64') };
}

const metaOf = f => ({ id: f.id, name: f.name, kind: f.kind, mimeType: f.mimeType || null, sheets: f.kind === 'sheet' ? f.sheets.map(s => ({ name: s.name, count: s.rows.length })) : undefined });

/** 試算表登記成資料集：file_<附件>_<第幾張工作表> */
function registerSheets(store, file) {
  return file.sheets.map((s, i) => store.add({ rows: s.rows, title: `${file.name}／${s.name}` }, `file_${file.id}_${i + 1}`));
}

module.exports = { parse, save, read, metaOf, registerSheets, MAX_FILES };
