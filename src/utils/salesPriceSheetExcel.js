/**
 * 下載銷控表 —「價格表」版型 Excel 輸出
 * 照 salesPriceSheet.js 的表格模型寫入：每戶坪數／單價／總價為數值，合計類儲存格帶公式（模型的 f）。
 * 可附加其他分頁（底價調整明細）。
 */
import { prefixSums } from './salesPriceSheet.js';

const FONT_NAME = '微軟正黑體';
const PAPER_CODE = { A4: 9, A3: 8 };

const argb = (hex) => {
  let h = String(hex || '').replace('#', '');
  if (h.length === 3) h = h.split('').map(ch => ch + ch).join('');
  return `FF${h.slice(0, 6).toUpperCase()}`;
};
// pt → Excel 欄寬（字元數；預設字型一個字元約 7px）
const ptToColWidth = (pt) => Math.max(1, Math.round(((pt / 0.75 - 5) / 7) * 100) / 100);

/** 分頁名：去掉 Excel 不允許的字元、最長 31 字、不與現有分頁重複 */
function safeSheetName(wb, raw) {
  const base = String(raw || '').replace(/[\\/?*[\]:]/g, '').slice(0, 31) || '工作表';
  let name = base;
  for (let n = 2; wb.getWorksheet(name); n++) {
    const tail = `(${n})`;
    name = base.slice(0, 31 - tail.length) + tail;
  }
  return name;
}

/**
 * 把一個表格模型寫成一個分頁
 * @param {boolean} [opts.onePage=true] 縮成一頁；false＝只縮成一頁寬（清單可以很長）
 */
export function addModelSheet(wb, sheet, { paper = 'A4', orientation = 'landscape', sheetName = '', onePage = true } = {}) {
  const ws = wb.addWorksheet(safeSheetName(wb, sheetName || sheet.name || sheet.title || '價格表'), {
    views: [{ showGridLines: false }],
    pageSetup: {
      paperSize: PAPER_CODE[paper] || 9,
      orientation,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: onePage ? 1 : 0,
      horizontalCentered: true,
      margins: { left: 0.2, right: 0.2, top: 0.2, bottom: 0.2, header: 0, footer: 0 },
    },
  });

  sheet.cols.forEach((w, i) => { ws.getColumn(i + 1).width = ptToColWidth(w); });
  sheet.rows.forEach((h, i) => { ws.getRow(i + 1).height = h; });

  const thin = { style: 'thin', color: { argb: 'FF000000' } };
  const medium = { style: 'medium', color: { argb: 'FF000000' } };
  const borders = new Map(); // 'r|c' → { top, left, bottom, right }
  const borderAt = (r, c) => {
    const key = `${r}|${c}`;
    if (!borders.has(key)) borders.set(key, {});
    return borders.get(key);
  };

  for (const cell of sheet.cells) {
    const style = sheet.styles[cell.s] || {};
    const r2 = cell.r + cell.rs - 1;
    const c2 = cell.c + cell.cs - 1;
    if (cell.rs > 1 || cell.cs > 1) ws.mergeCells(cell.r + 1, cell.c + 1, r2 + 1, c2 + 1);

    const target = ws.getCell(cell.r + 1, cell.c + 1);
    if (cell.f) target.value = { formula: cell.f, result: cell.v };
    else if (cell.v !== undefined && cell.v !== null) target.value = cell.v;
    else if (cell.t) target.value = cell.t;
    if (cell.z) target.numFmt = cell.z;

    const fill = cell.fill || style.fill;
    for (let r = cell.r; r <= r2; r++) {
      for (let c = cell.c; c <= c2; c++) {
        const x = ws.getCell(r + 1, c + 1);
        x.font = {
          name: FONT_NAME, size: style.size || 12, bold: !!style.bold, italic: !!style.italic,
          color: { argb: argb(style.color || '#000000') },
        };
        x.alignment = { horizontal: style.align || 'center', vertical: 'middle', shrinkToFit: style.border !== false };
        if (fill) x.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: argb(fill) } };
        if (style.border !== false) Object.assign(borderAt(r, c), { top: thin, left: thin, bottom: thin, right: thin });
      }
    }
  }

  // 粗框：只改框線落在外緣的那幾邊
  for (const f of sheet.frames || []) {
    for (let c = f.c1; c <= f.c2; c++) {
      borderAt(f.r1, c).top = medium;
      borderAt(f.r2, c).bottom = medium;
    }
    for (let r = f.r1; r <= f.r2; r++) {
      borderAt(r, f.c1).left = medium;
      borderAt(r, f.c2).right = medium;
    }
  }
  for (const [key, border] of borders) {
    const [r, c] = key.split('|').map(Number);
    ws.getCell(r + 1, c + 1).border = border;
  }

  const lastCol = prefixSums(sheet.cols).length - 1;
  ws.pageSetup.printArea = `A1:${ws.getColumn(lastCol).letter}${sheet.rows.length}`;
  return ws;
}

/**
 * 價格表活頁簿：第一頁是價格表，後面接附加分頁（底價調整明細，直式、可多頁）
 * ExcelJS 由呼叫端傳入（前端動態載入、測試可直接給）
 * @param {Array} [opts.extraSheets] 其他表格模型（floorPriceHistory.js）
 * @returns {import('exceljs').Workbook}
 */
export function buildPriceSheetWorkbook(ExcelJS, sheet, { paper = 'A4', orientation = 'landscape', sheetName = '', extraSheets = [] } = {}) {
  const wb = new ExcelJS.Workbook();
  wb.calcProperties.fullCalcOnLoad = true; // 開啟時重算公式
  addModelSheet(wb, sheet, { paper, orientation, sheetName });
  for (const extra of extraSheets || []) {
    addModelSheet(wb, extra, { paper: 'A4', orientation: 'portrait', onePage: false });
  }
  return wb;
}

/** 前端下載用：回傳 xlsx Blob */
export async function priceSheetToXlsxBlob(sheet, options) {
  const mod = await import('exceljs');
  const ExcelJS = mod.default || mod;
  const wb = buildPriceSheetWorkbook(ExcelJS, sheet, options);
  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
