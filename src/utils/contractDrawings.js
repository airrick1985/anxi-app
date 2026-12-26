// 合約製作「圖面」頁：範本上傳一組圖檔／PDF，每戶勾選要附哪幾張。
// 上傳前在瀏覽器把各種格式轉成 PDF 產製用得上的 JPG／PNG（PDF 原樣保留），並產生一張預覽圖。
//
// 範本：page.options.images = [{ id, name, fileName, kind: 'image'|'pdf', path, url, previewPath, previewUrl,
//                                width, height, pageCount, size, defaultSelected, rotation, pageRange }]
//       更換圖檔時 id 不變（各戶的勾選綁 id），只換檔案相關欄位；fileName 是來源檔名，供重新上傳時比對同名
// 每戶：contractDocData.drawingOverrides = { [pageId]: { [imageId]: { selected?, rotation?, pageRange? } } }
//       只存與範本不同的部分，沒存的一律跟著範本（範本之後新增的圖也會照預設帶入）。
import { loadImage, canvasToBlob, releaseCanvas, convertHeicToJpeg } from './filePreview';

export const DRAWING_PAGE_TYPE = 'contractDrawings';
export const DRAWING_STORAGE_ROOT = 'contractDocDrawings';

export const DRAWING_ACCEPT = 'image/*,application/pdf,.pdf,.heic,.heif,.tif,.tiff,.svg,.bmp,.webp,.avif,.jfif';

const PRINT_MAX_EDGE = 4800;          // 約 A3 300dpi
const PREVIEW_EDGE = 1400;
const VECTOR_EDGE = 3000;             // SVG 點陣化後的長邊
const CANVAS_MAX_PIXELS = 16_000_000; // iOS Safari 單一 canvas 上限約 16.7M 像素
const PNG_MAX_PIXELS = 6_000_000;     // 超過改存 JPG：大張 PNG 嵌入 PDF 很慢
const PNG_MAX_BYTES = 4 * 1024 * 1024;
const TIFF_MAX_PIXELS = 80_000_000;
export const DRAWING_PDF_MAX_BYTES = 20 * 1024 * 1024;

const RASTER_EXTS = ['jpg', 'jpeg', 'jfif', 'png', 'webp', 'gif', 'bmp', 'avif', 'ico'];

function fileExt(name) {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
  return m ? m[1].toLowerCase() : '';
}

function baseName(name) {
  return String(name || '').replace(/\.[a-z0-9]+$/i, '').trim() || '未命名';
}

function newId() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

/** 'pdf' | 'heic' | 'tiff' | 'svg' | 'jpeg' | 'image' | null（不支援） */
export function detectDrawingKind(file) {
  const ext = fileExt(file?.name);
  const type = String(file?.type || '').toLowerCase();
  if (type === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (ext === 'heic' || ext === 'heif' || type === 'image/heic' || type === 'image/heif') return 'heic';
  if (ext === 'tif' || ext === 'tiff' || type === 'image/tiff') return 'tiff';
  if (ext === 'svg' || type === 'image/svg+xml') return 'svg';
  if (type === 'image/jpeg' || ext === 'jpg' || ext === 'jpeg' || ext === 'jfif') return 'jpeg';
  if (type.startsWith('image/') || RASTER_EXTS.includes(ext)) return 'image';
  return null;
}

function fitScale(w, h, maxEdge) {
  let scale = Math.min(1, maxEdge / Math.max(w, h));
  if (w * h * scale * scale > CANVAS_MAX_PIXELS) scale = Math.sqrt(CANVAS_MAX_PIXELS / (w * h));
  return scale;
}

function drawToCanvas(source, sw, sh, w, h, { opaque = false } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (opaque) {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, sw, sh, 0, 0, w, h);
  return canvas;
}

function hasTransparency(canvas) {
  // 只抽樣檢查：全圖掃描在大圖上太慢
  const ctx = canvas.getContext('2d');
  const stepX = Math.max(1, Math.floor(canvas.width / 64));
  const stepY = Math.max(1, Math.floor(canvas.height / 64));
  for (let y = 0; y < canvas.height; y += stepY) {
    const row = ctx.getImageData(0, y, canvas.width, 1).data;
    for (let x = 3; x < row.length; x += 4 * stepX) {
      if (row[x] < 250) return true;
    }
  }
  return false;
}

/**
 * 把可繪製來源（<img>／ImageBitmap／canvas）轉成列印檔與預覽圖。
 * lossy：來源本來就是有損格式（JPG／HEIC）→ 存 JPG；否則小張存 PNG、大張存高品質 JPG。
 */
async function encodeDrawable(source, sw, sh, { lossy = false, targetEdge = 0 } = {}) {
  const scale = targetEdge
    ? Math.min(targetEdge / Math.max(sw, sh), Math.sqrt(CANVAS_MAX_PIXELS / (sw * sh)))
    : fitScale(sw, sh, PRINT_MAX_EDGE);
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));

  let canvas = drawToCanvas(source, sw, sh, w, h);
  let blob = null;
  let ext = 'jpg';
  if (!lossy && w * h <= PNG_MAX_PIXELS) {
    const png = await canvasToBlob(canvas, 'image/png');
    if (png.size <= PNG_MAX_BYTES) {
      blob = png;
      ext = 'png';
    }
  }
  if (!blob) {
    if (hasTransparency(canvas)) {
      // 透明底轉 JPG 會變黑，先鋪白底
      const flat = drawToCanvas(canvas, w, h, w, h, { opaque: true });
      releaseCanvas(canvas);
      canvas = flat;
    }
    blob = await canvasToBlob(canvas, 'image/jpeg', lossy ? 0.92 : 0.95);
  }

  const pScale = Math.min(1, PREVIEW_EDGE / Math.max(w, h));
  const pw = Math.max(1, Math.round(w * pScale));
  const ph = Math.max(1, Math.round(h * pScale));
  const pCanvas = drawToCanvas(canvas, w, h, pw, ph, { opaque: true });
  const previewBlob = await canvasToBlob(pCanvas, 'image/jpeg', 0.85);
  releaseCanvas(pCanvas);
  releaseCanvas(canvas);

  return { kind: 'image', blob, ext, previewBlob, width: w, height: h, pageCount: 0 };
}

async function prepareRaster(blob, { lossy = false, vector = false } = {}) {
  const { img, url } = await loadImage(blob);
  try {
    // 沒有寬高的 SVG 取不到尺寸時，以 A4 橫式比例點陣化
    const sw = img.naturalWidth || 2000;
    const sh = img.naturalHeight || 1414;
    return await encodeDrawable(img, sw, sh, { lossy, targetEdge: vector ? VECTOR_EDGE : 0 });
  } finally {
    URL.revokeObjectURL(url);
  }
}

let utifModule = null;
async function prepareTiff(file) {
  if (!utifModule) utifModule = import('utif');
  const mod = await utifModule;
  const UTIF = mod.default || mod;
  const buffer = await file.arrayBuffer();
  // 縮圖（NewSubfileType bit0）不算一頁
  const ifds = UTIF.decode(buffer).filter(ifd => !(ifd.t254 && (ifd.t254[0] & 1)));
  if (!ifds.length) throw new Error('TIFF 內沒有影像');
  const out = [];
  for (const ifd of ifds) {
    UTIF.decodeImage(buffer, ifd);
    const { width, height } = ifd;
    if (!width || !height) continue;
    if (width * height > TIFF_MAX_PIXELS) throw new Error('TIFF 尺寸過大');
    const rgba = UTIF.toRGBA8(ifd);
    const imageData = new ImageData(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height);
    // 直接縮到列印尺寸再上 canvas，避免超過 canvas 像素上限
    const scale = fitScale(width, height, PRINT_MAX_EDGE);
    const bw = Math.max(1, Math.round(width * scale));
    const bh = Math.max(1, Math.round(height * scale));
    const bitmap = await createImageBitmap(imageData, { resizeWidth: bw, resizeHeight: bh, resizeQuality: 'high' });
    try {
      out.push(await encodeDrawable(bitmap, bw, bh));
    } finally {
      bitmap.close?.();
    }
  }
  if (!out.length) throw new Error('TIFF 解碼失敗');
  return out;
}

async function preparePdf(file) {
  if (file.size > DRAWING_PDF_MAX_BYTES) throw new Error('PDF 超過 20MB');
  const { openPdfBytes } = await import('./contractPrint/pdfjsLoader');
  let doc;
  try {
    doc = await openPdfBytes(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    throw new Error(e?.name === 'PasswordException' ? 'PDF 有密碼保護' : 'PDF 無法讀取');
  }
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: PREVIEW_EDGE / Math.max(base.width, base.height) });
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const previewBlob = await canvasToBlob(canvas, 'image/jpeg', 0.85);
    const width = canvas.width;
    const height = canvas.height;
    releaseCanvas(canvas);
    return {
      kind: 'pdf',
      blob: new Blob([file], { type: 'application/pdf' }),
      ext: 'pdf',
      previewBlob,
      width,
      height,
      pageCount: doc.numPages,
    };
  } finally {
    doc.destroy();
  }
}

/**
 * 把使用者選的檔案轉成可上傳的項目（多頁 TIFF 會拆成多張）。
 * @returns {Promise<Array<{ name, kind, blob, ext, previewBlob, width, height, pageCount }>>}
 */
export async function prepareDrawingFile(file) {
  const kind = detectDrawingKind(file);
  if (!kind) throw new Error('不支援的格式');
  const name = baseName(file.name);
  let items;
  if (kind === 'pdf') items = [await preparePdf(file)];
  else if (kind === 'tiff') items = await prepareTiff(file);
  else if (kind === 'heic') items = [await prepareRaster(await convertHeicToJpeg(file), { lossy: true })];
  else if (kind === 'svg') {
    // 部分瀏覽器要正確的 MIME 才肯把 SVG 當圖片解碼
    const svg = file.type === 'image/svg+xml' ? file : new Blob([file], { type: 'image/svg+xml' });
    items = [await prepareRaster(svg, { vector: true })];
  } else items = [await prepareRaster(file, { lossy: kind === 'jpeg' })];
  return items.map((it, i) => ({ ...it, name: items.length > 1 ? `${name}-${i + 1}` : name }));
}

/** 圖面項目中跟著檔案走的欄位（更換圖檔時整組換掉） */
function drawingFileFields(prepared, uploaded) {
  return {
    fileName: prepared.name,
    kind: prepared.kind,
    path: uploaded.path,
    url: uploaded.url,
    previewPath: uploaded.previewPath,
    previewUrl: uploaded.previewUrl,
    width: prepared.width,
    height: prepared.height,
    pageCount: prepared.pageCount || 0,
    size: prepared.blob.size,
  };
}

/** 上傳完成後寫進範本的圖面項目 */
export function buildDrawingImage(prepared, uploaded) {
  return {
    id: uploaded.id,
    name: prepared.name,
    ...drawingFileFields(prepared, uploaded),
    defaultSelected: true,
    rotation: 0,
    pageRange: null,
  };
}

/**
 * 更換圖檔（就地修改）：id、名稱、預設勾選、旋轉照舊，各戶已存的勾選才對得上；
 * 頁碼範圍在新檔裡一頁都沒有時清掉。
 */
export function replaceDrawingFile(img, prepared, uploaded) {
  Object.assign(img, drawingFileFields(prepared, uploaded));
  if (img.kind !== 'pdf' || !pageRangeHasPages(img.pageRange, img.pageCount)) img.pageRange = null;
  return img;
}

/** 頁碼範圍在該 PDF 裡是否至少有一頁（空白＝全部；規則同 functions/contractDocument.js 的 parsePageRange） */
export function pageRangeHasPages(rangeText, pageCount) {
  const text = String(rangeText || '').trim();
  if (!text || !pageCount) return true;
  return text.split(/[,，]/).some((part) => {
    const m = part.trim().match(/^(\d+)(?:\s*[-~]\s*(\d+))?$/);
    if (!m) return false;
    const from = Math.max(1, Number(m[1]));
    const to = Math.min(pageCount, Number(m[2] ?? m[1]));
    return from <= to;
  });
}

function nameKey(name) {
  return String(name || '').trim().normalize('NFC').toLowerCase();
}

/** 同名的圖面（先比來源檔名，再比圖面名稱）；excludeIds 為已配對過的 */
export function findSameNameDrawing(images = [], name, excludeIds = new Set()) {
  const key = nameKey(name);
  if (!key) return null;
  const rest = images.filter(i => !excludeIds.has(i.id));
  return rest.find(i => nameKey(i.fileName) === key) || rest.find(i => nameKey(i.name) === key) || null;
}

/** 上傳前判斷這個檔案會不會覆蓋既有的圖（多頁 TIFF 拆開後名稱帶 -1、-2…） */
export function findDrawingForFile(images, file, excludeIds) {
  const base = baseName(file?.name);
  return findSameNameDrawing(images, base, excludeIds)
    || (detectDrawingKind(file) === 'tiff' ? findSameNameDrawing(images, `${base}-1`, excludeIds) : null);
}

export function newDrawingImageId() {
  return newId();
}

function normRotation(deg) {
  return ((Math.round(Number(deg) || 0) % 360) + 360) % 360;
}

/** 範本圖面 + 本戶覆寫 → 每張圖的實際狀態（順序照範本） */
export function resolveDrawingItems(page, pageOverrides = {}) {
  const images = Array.isArray(page?.options?.images) ? page.options.images : [];
  return images.map((img) => {
    const ov = pageOverrides?.[img.id] || {};
    const pageRange = (ov.pageRange !== undefined ? ov.pageRange : img.pageRange) || null;
    return {
      ...img,
      selected: ov.selected !== undefined ? ov.selected === true : img.defaultSelected !== false,
      rotation: normRotation(ov.rotation !== undefined ? ov.rotation : img.rotation),
      pageRange,
      // 更換成頁數較少的 PDF 後，本戶原本的頁碼可能已不存在
      pageRangeInvalid: img.kind === 'pdf' && !pageRangeHasPages(pageRange, img.pageCount),
    };
  });
}

/** 給 AttachmentViewer 的項目：檔名補上副檔名（下載用），旋轉照傳入的狀態 */
export function toDrawingViewerItems(items = []) {
  return items.map((img) => {
    const ext = fileExt(img.path) || (img.kind === 'pdf' ? 'pdf' : 'jpg');
    const name = String(img.name || '').trim() || '圖面';
    return {
      name: fileExt(name) === ext ? name : `${name}.${ext}`,
      url: img.url,
      contentType: { pdf: 'application/pdf', png: 'image/png' }[ext] || 'image/jpeg',
      size: img.size,
      rotation: normRotation(img.rotation),
    };
  });
}

/**
 * 寫入本戶覆寫：與範本相同的值不存（之後範本改了會跟著變）。回傳新的 pageOverrides。
 */
export function patchDrawingOverride(page, pageOverrides = {}, imageId, patch = {}) {
  const img = (page?.options?.images || []).find(i => i.id === imageId);
  if (!img) return pageOverrides;
  const next = { ...(pageOverrides?.[imageId] || {}), ...patch };
  if (next.selected !== undefined && next.selected === (img.defaultSelected !== false)) delete next.selected;
  if (next.rotation !== undefined && normRotation(next.rotation) === normRotation(img.rotation)) delete next.rotation;
  if (next.pageRange !== undefined && (next.pageRange || null) === (img.pageRange || null)) delete next.pageRange;
  const out = { ...pageOverrides };
  if (Object.keys(next).length) out[imageId] = next;
  else delete out[imageId];
  return out;
}

/** 存檔前清掉已不存在的頁面／圖片的覆寫 */
export function pruneDrawingOverrides(overrides = {}, pages = []) {
  const out = {};
  pages.filter(p => p.type === DRAWING_PAGE_TYPE).forEach((p) => {
    const ids = new Set((p.options?.images || []).map(i => i.id));
    const kept = Object.fromEntries(Object.entries(overrides?.[p.id] || {}).filter(([id]) => ids.has(id)));
    if (Object.keys(kept).length) out[p.id] = kept;
  });
  return out;
}

/** 設定裡所有圖面檔案的 Storage 路徑（原檔＋預覽） */
export function collectDrawingPaths(config) {
  const paths = new Set();
  (config?.pages || []).filter(p => p.type === DRAWING_PAGE_TYPE).forEach((p) => {
    (p.options?.images || []).forEach((img) => {
      if (img.path) paths.add(img.path);
      if (img.previewPath) paths.add(img.previewPath);
    });
  });
  return paths;
}

/** 全域範本不帶圖：清空所有圖面頁的圖（就地修改傳入的設定複本） */
export function stripDrawingImages(config) {
  (config?.pages || []).filter(p => p.type === DRAWING_PAGE_TYPE).forEach((p) => {
    p.options = { ...(p.options || {}), images: [] };
  });
  return config;
}

/**
 * 套用全域範本時保留本建案已上傳的圖：依序填入新設定的圖面頁；
 * 新設定的圖面頁不夠放時，把原本的圖面頁接在最後，不讓已上傳的圖消失。
 */
export function carryOverDrawings(nextPages = [], prevPages = []) {
  const prev = prevPages.filter(p => p.type === DRAWING_PAGE_TYPE && (p.options?.images || []).length);
  const slots = nextPages.filter(p => p.type === DRAWING_PAGE_TYPE);
  slots.forEach((p) => { p.options = { ...(p.options || {}), images: [] }; });
  prev.forEach((old, i) => {
    if (slots[i]) {
      slots[i].id = old.id;   // 沿用頁面 id，各戶已存的勾選才對得上
      slots[i].options.images = old.options.images;
    } else {
      nextPages.push(JSON.parse(JSON.stringify(old)));
    }
  });
  return nextPages;
}
