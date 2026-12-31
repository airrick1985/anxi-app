/** MacGrid 剪貼簿：Tab 分隔文字，和 Excel／Google 試算表互相複製貼上 */

/** 含 Tab、換行或開頭是引號的格子要用引號包住，貼到 Excel 才會留在同一格 */
const quote = (text) => (/[\t\n\r]/.test(text) || text.startsWith('"') ? `"${text.replace(/"/g, '""')}"` : text);

export const toTsv = (rows) => rows.map(r => r.map(c => quote(String(c ?? ''))).join('\t')).join('\n');

export const toCsv = (rows) => rows
  .map(r => r.map((c) => {
    const s = String(c ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }).join(','))
  .join('\r\n');

/** Tab 分隔文字 → 二維陣列；去掉 Excel 在最後多加的空行，保留中間的空白列與空白格（位置才不會錯開） */
export function parseTsv(text) {
  const src = String(text ?? '').replace(/\r\n?/g, '\n');
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  let wasQuoted = false;
  const endCell = () => { row.push(cell); cell = ''; wasQuoted = false; };
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (src[i + 1] === '"') { cell += '"'; i += 1; } else quoted = false;
    } else if (ch === '"' && cell === '' && !wasQuoted && closesQuote(src, i)) {
      quoted = true;
      wasQuoted = true;
    } else if (ch === '\t') endCell();
    else if (ch === '\n') { endCell(); rows.push(row); row = []; } else cell += ch;
  }
  endCell();
  rows.push(row);
  const last = rows[rows.length - 1];
  if (rows.length > 1 && last.length === 1 && last[0] === '') rows.pop();
  return rows;
}

// 開頭的引號要有對應的結尾（後面接 Tab、換行或結束）才當成包住的格子；否則是內容本身的引號（例：5" 管線）
function closesQuote(src, start) {
  for (let i = start + 1; i < src.length; i += 1) {
    if (src[i] !== '"') continue;
    if (src[i + 1] === '"') { i += 1; continue; }
    return i + 1 >= src.length || src[i + 1] === '\t' || src[i + 1] === '\n';
  }
  return false;
}

/**
 * 貼上的目標範圍（顯示順序的列／欄編號）
 * 單一值：填滿所有選取的格子。多格：選取範圍剛好是資料的整數倍就重複填滿，否則從左上角展開成資料大小。
 * @param {string[][]} data
 * @param {{r0,r1,c0,c1}[]} ranges 選取範圍（最後一個是目前的）
 * @param {{ rows: number, cols: number }} size 表格大小，超出的部分不貼
 * @returns {{ cells: { r, c, text }[], area: {r0,r1,c0,c1}[] }}
 */
export function planPaste(data, ranges, size) {
  const cells = [];
  if (data.length === 0 || ranges.length === 0) return { cells, area: [] };
  if (data.length === 1 && data[0].length === 1) {
    const seen = new Set();
    for (const g of ranges) {
      for (let r = g.r0; r <= g.r1; r += 1) {
        for (let c = g.c0; c <= g.c1; c += 1) {
          const key = `${r},${c}`;
          if (seen.has(key)) continue;
          seen.add(key);
          cells.push({ r, c, text: data[0][0] });
        }
      }
    }
    return { cells, area: ranges };
  }
  const g = ranges[ranges.length - 1];
  const dataCols = Math.max(...data.map(r => r.length));
  const fit = (span, unit) => (span >= unit && span % unit === 0 ? span : unit);
  const rows = Math.min(fit(g.r1 - g.r0 + 1, data.length), size.rows - g.r0);
  const cols = Math.min(fit(g.c1 - g.c0 + 1, dataCols), size.cols - g.c0);
  for (let i = 0; i < rows; i += 1) {
    const src = data[i % data.length];
    for (let j = 0; j < cols; j += 1) {
      const text = src[j % dataCols];
      if (text !== undefined) cells.push({ r: g.r0 + i, c: g.c0 + j, text });
    }
  }
  return { cells, area: [{ r0: g.r0, r1: g.r0 + rows - 1, c0: g.c0, c1: g.c0 + cols - 1 }] };
}

/** 選取範圍 → 要複製的列與欄；多個範圍時取聯集，沒選到的格子留空 */
export function planCopy(ranges) {
  const rows = new Set();
  const cols = new Set();
  for (const g of ranges) {
    for (let r = g.r0; r <= g.r1; r += 1) rows.add(r);
    for (let c = g.c0; c <= g.c1; c += 1) cols.add(c);
  }
  const has = (r, c) => ranges.some(g => r >= g.r0 && r <= g.r1 && c >= g.c0 && c <= g.c1);
  const asc = (a, b) => a - b;
  return { rows: [...rows].sort(asc), cols: [...cols].sort(asc), has };
}
