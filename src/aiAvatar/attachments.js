// AI 助理：附件在前端先處理好再送出（格式見 functions/aiAvatar/core/attachments.js）
// 圖片縮到長邊 2000px 的 JPEG；試算表解析成列；PDF 原檔
export const MAX_FILES = 5;
const MAX_MEDIA_BYTES = 8 * 1024 * 1024;
const MAX_ROWS = 5000;
const MAX_EDGE = 2000;
export const MAX_TOTAL_CHARS = 9 * 1024 * 1024; // callable 單次請求上限 10MB
export const ACCEPT = 'image/*,.pdf,.xlsx,.xls,.csv';

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');

const readDataUrl = blob => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(new Error('檔案讀取失敗'));
  r.readAsDataURL(blob);
});

async function readImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`無法讀取「${file.name}」`));
      el.src = url;
    });
    const scale = Math.min(1, MAX_EDGE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff'; // 透明底轉 JPEG 會變黑
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
  } finally { URL.revokeObjectURL(url); }
}

const pad = n => String(n).padStart(2, '0');

/** 標題列：前 10 列中文字欄最多的那一列（避開上方的大標題、製表日期） */
function headerIndex(grid) {
  let best = 0; let score = 0;
  grid.slice(0, 10).forEach((row, i) => {
    const n = row.filter(v => typeof v === 'string' && v.trim()).length;
    if (n > score) { score = n; best = i; }
  });
  return best;
}

export function gridToRows(grid) {
  if (!grid.length) return [];
  const at = headerIndex(grid);
  const body = grid.slice(at + 1).filter(r => r.some(v => v !== '' && v !== null && v !== undefined));
  const width = Math.max(grid[at].length, ...body.slice(0, 200).map(r => r.length));
  const seen = new Map();
  const columns = [];
  for (let i = 0; i < width; i++) {
    let name = String(grid[at][i] ?? '').replace(/\s+/g, ' ').trim();
    if (!name && !body.some(r => r[i] !== '' && r[i] !== undefined)) continue;
    name ||= `欄${i + 1}`;
    const n = (seen.get(name) || 0) + 1;
    seen.set(name, n);
    columns.push([i, n > 1 ? `${name}(${n})` : name]);
  }
  return body.slice(0, MAX_ROWS).map(r => Object.fromEntries(columns.map(([i, name]) => [name, r[i] ?? ''])));
}

async function readSheets(file) {
  const XLSX = await import('xlsx');
  const buffer = await file.arrayBuffer();
  let book;
  if (/\.csv$/i.test(file.name)) {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch { text = new TextDecoder('big5').decode(buffer); }
    // raw：保留原字串，電話開頭的 0 不被轉成數字吃掉
    book = XLSX.read(text.replace(/^\uFEFF/, ''), { type: 'string', raw: true });
  } else {
    book = XLSX.read(buffer, { type: 'array', cellNF: true });
  }
  return book.SheetNames.slice(0, 10).map(name => {
    const ws = book.Sheets[name];
    for (const [address, cell] of Object.entries(ws)) {
      if (address[0] === '!' || cell.t !== 'n' || !cell.z || !XLSX.SSF.is_date(cell.z) || cell.v < 1) continue;
      const d = XLSX.SSF.parse_date_code(cell.v);
      cell.t = 's';
      cell.v = `${d.y}-${pad(d.m)}-${pad(d.d)}${d.H || d.M ? ` ${pad(d.H)}:${pad(d.M)}` : ''}`;
      delete cell.w;
    }
    return { name, rows: gridToRows(XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '' })) };
  }).filter(s => s.rows.length);
}

export async function readAttachment(file) {
  const name = file.name || `貼上的圖片-${Date.now()}.png`;
  const base = { id: newId(), name };
  if (/\.(xlsx|xls|csv)$/i.test(name)) {
    const sheets = await readSheets(file);
    if (!sheets.length) throw new Error(`「${name}」沒有可讀取的資料`);
    return { ...base, kind: 'sheet', sheets, size: JSON.stringify(sheets).length };
  }
  if (file.type.startsWith('image/')) {
    const data = await readImage(file);
    return { ...base, kind: 'image', mimeType: 'image/jpeg', data, size: data.length };
  }
  if (file.type === 'application/pdf' || /\.pdf$/i.test(name)) {
    if (file.size > MAX_MEDIA_BYTES) throw new Error(`「${name}」超過 8MB`);
    const data = (await readDataUrl(file)).split(',')[1] || '';
    return { ...base, kind: 'pdf', mimeType: 'application/pdf', data, size: data.length };
  }
  throw new Error(`不支援「${name}」的格式`);
}
