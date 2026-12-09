/**
 * 下載銷控表 —「價格表」版型 PDF 產製（docs/銷控網格下載PDF-spec.md §7）
 *
 * 前端 src/utils/salesPriceSheet.js 算好整張表格模型（欄寬、列高、每格文字與樣式）與縮放，
 * 後端只負責照畫（單頁），不重算任何價格。
 *
 * doc payload：
 * {
 *   template: 'priceSheet', projectName, priceLabel,
 *   page:  { paperW, paperH, scale, x0, y0 },          // pt
 *   sheet: { cols:[pt], rows:[pt],                      // 縮放前欄寬／列高
 *            styles: { key: { size, bold, italic, color, fill, align, border } },
 *            cells:  [ { r, c, rs, cs, s, t, fill } ],  // t 顯示文字；fill 覆寫底色（狀態顏色）
 *            frames: [ { r1, c1, r2, c2 } ] }           // 粗框
 * }
 */

const PDFDocument = require("pdfkit");
const path = require("path");

const FONT_REGULAR = path.join(__dirname, "assets", "fonts", "NotoSansTC-Regular.otf");
const FONT_BOLD = path.join(__dirname, "assets", "fonts", "NotoSansTC-Bold.otf");

const MAX_COLS = 400;
const MAX_ROWS = 2000;
const MAX_CELLS = 60000;
const LINE_H = 1.25;
const BASELINE_RATIO = 0.99; // 同 salesGridDocument.js：比照瀏覽器排版的基線位置
const TEXT_PAD = 2;          // 文字左右留白（縮放前 pt）

function safeColor(color, fallback) {
  return (typeof color === "string" && /^#[0-9a-fA-F]{3,8}$/.test(color)) ? color : fallback;
}

function num(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/** payload 結構檢查；不合格丟 Error（呼叫端轉成 invalid-argument） */
function validatePriceSheetDoc(doc) {
  const sheet = doc && doc.sheet;
  const page = doc && doc.page;
  if (!sheet || !page) throw new Error("缺少 sheet 或 page。");
  const { cols, rows, cells } = sheet;
  if (!Array.isArray(cols) || !Array.isArray(rows) || !Array.isArray(cells)) throw new Error("表格資料格式不正確。");
  if (cols.length === 0 || rows.length === 0) throw new Error("表格沒有內容。");
  if (cols.length > MAX_COLS || rows.length > MAX_ROWS || cells.length > MAX_CELLS) throw new Error("表格過大。");
  if (![...cols, ...rows].every(v => Number.isFinite(Number(v)) && Number(v) > 0)) throw new Error("欄寬或列高不正確。");
  if (!(num(page.paperW) > 0) || !(num(page.paperH) > 0) || !(num(page.scale) > 0)) throw new Error("頁面設定不正確。");
  for (const cell of cells) {
    const r = Number(cell && cell.r);
    const c = Number(cell && cell.c);
    const rs = num(cell && cell.rs, 1);
    const cs = num(cell && cell.cs, 1);
    if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0 || rs < 1 || cs < 1
      || r + rs > rows.length || c + cs > cols.length) {
      throw new Error("儲存格位置超出表格範圍。");
    }
  }
}

function prefix(list, scale, origin) {
  const out = [origin];
  list.forEach((v, i) => out.push(out[i] + Number(v) * scale));
  return out;
}

/** 產製價格表 PDF，回傳 Buffer */
async function buildPriceSheetPdf(doc) {
  validatePriceSheetDoc(doc);
  const { page, sheet } = doc;
  const paperW = num(page.paperW);
  const paperH = num(page.paperH);
  const scale = num(page.scale, 1);
  const X = prefix(sheet.cols, scale, num(page.x0));
  const Y = prefix(sheet.rows, scale, num(page.y0));
  const styles = (sheet.styles && typeof sheet.styles === "object") ? sheet.styles : {};

  const pdf = new PDFDocument({ size: [paperW, paperH], margin: 0 });
  const chunks = [];
  pdf.on("data", (c) => chunks.push(c));
  const done = new Promise((resolve) => pdf.on("end", () => resolve(Buffer.concat(chunks))));
  pdf.registerFont("TC", FONT_REGULAR);
  pdf.registerFont("TC-Bold", FONT_BOLD);

  const thinW = Math.max(0.25, 0.5 * scale);
  const frameW = Math.max(0.7, 1.3 * scale);
  const pad = TEXT_PAD * scale;

  // 先底色、再細框、再文字、最後粗框（粗框不被相鄰格的底色蓋掉）
  const boxes = sheet.cells.map((cell) => {
    const style = styles[cell.s] || {};
    const rs = num(cell.rs, 1);
    const cs = num(cell.cs, 1);
    return {
      cell, style,
      x: X[cell.c], y: Y[cell.r],
      w: X[cell.c + cs] - X[cell.c], h: Y[cell.r + rs] - Y[cell.r],
    };
  });

  for (const b of boxes) {
    const fill = safeColor(b.cell.fill, null) || safeColor(b.style.fill, null);
    if (fill) pdf.rect(b.x, b.y, b.w, b.h).fill(fill);
  }

  pdf.lineWidth(thinW).strokeColor("#000000");
  for (const b of boxes) {
    if (b.style.border === false) continue;
    pdf.rect(b.x, b.y, b.w, b.h).stroke();
  }

  for (const b of boxes) {
    const text = String(b.cell.t ?? "");
    if (!text) continue;
    const font = b.style.bold ? "TC-Bold" : "TC";
    let size = num(b.style.size, 12) * scale;
    pdf.font(font).fontSize(size);
    const maxW = Math.max(1, b.w - pad * 2);
    const textW = pdf.widthOfString(text);
    if (textW > maxW) { // 放不下就縮字，不截斷、不超出格子
      size = size * maxW / textW;
      pdf.fontSize(size);
    }
    const maxSize = (b.h - pad) / LINE_H; // 列高不足時也縮
    if (size > maxSize && maxSize > 0) {
      size = maxSize;
      pdf.fontSize(size);
    }
    const ascent = (pdf._font && pdf._font.ascender ? pdf._font.ascender / 1000 : 1.16) * size;
    const lineH = size * LINE_H;
    const ty = b.y + (b.h - lineH) / 2 + size * BASELINE_RATIO - ascent;
    const align = ["left", "right"].includes(b.style.align) ? b.style.align : "center";
    pdf.fillColor(safeColor(b.style.color, "#000000"));
    pdf.text(text, b.x + pad, ty, {
      width: b.w - pad * 2, align, lineBreak: false, oblique: !!b.style.italic,
    });
  }

  pdf.lineWidth(frameW).strokeColor("#000000");
  for (const f of Array.isArray(sheet.frames) ? sheet.frames : []) {
    const r1 = Number(f.r1), c1 = Number(f.c1), r2 = Number(f.r2), c2 = Number(f.c2);
    if (![r1, c1, r2, c2].every(Number.isInteger)) continue;
    if (r1 < 0 || c1 < 0 || r2 < r1 || c2 < c1 || r2 >= sheet.rows.length || c2 >= sheet.cols.length) continue;
    pdf.rect(X[c1], Y[r1], X[c2 + 1] - X[c1], Y[r2 + 1] - Y[r1]).stroke();
  }

  pdf.end();
  return done;
}

module.exports = { buildPriceSheetPdf, validatePriceSheetDoc };
