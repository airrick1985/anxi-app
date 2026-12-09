/**
 * 銷控網格下載 PDF — 版面/分頁計算模組（docs/銷控網格下載PDF-spec.md §3.3）
 *
 * 前端預覽（SalesGridDownloadDialog.vue）與後端 payload 共用同一份 page plan（pt 單位），
 * 後端 salesGridDocument.js 照 plan 直接繪製不重算，確保預覽＝PDF。
 *
 * 版面基準：畫面格子 120×90(px)、gap 12×10(px)，全部乘同一 scale 等比縮放。
 */

// 紙張尺寸（pt）
export const PAPER_SIZES = {
  A4: { w: 595.28, h: 841.89 },
  A3: { w: 841.89, h: 1190.55 },
};

const MARGIN = 16;            // 頁邊界（約 5.6mm，兼顧一般印表機可列印範圍）
const HEADER_H = 30;          // 頁首列高
const FLOOR_HEADER_W = 32;    // 樓層表頭欄寬
const BUILDING_HEADER_H = 22; // 棟別表頭列高
const LEGEND_FONT = 9;
const LEGEND_ROW_H = 16;
const MAX_SCALE = 1.5;        // 小網格避免格子過度放大

// 總銷統計表（網格右側；固定 pt 不隨 scale 縮放，同圖例）
const SUMMARY_FONT = 9;
const SUMMARY_ROW_H = 17;
const SUMMARY_PAD_X = 6;      // 每格左右內距
const SUMMARY_GAP = 10;       // 與網格的水平間距
const SUMMARY_LABEL_MIN_W = 56;
const SUMMARY_VALUE_MIN_W = 60;

// 畫面基準尺寸（px，1px 視為 1pt）
const BASE_CELL_W = 120;
const BASE_CELL_H = 90;
const BASE_GAP_X = 12;
const BASE_GAP_Y = 10;

/** pt → mm（UI 提示用） */
export function ptToMm(pt) {
  return pt * 0.352778;
}

/** 陣列切段 */
function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** 圖例 item 估寬：CJK 字寬 ≈ 字級，item = 色塊10 + 間隔4 + 文字 + 尾距14（與後端 salesGridDocument.js 同公式） */
export function legendItemWidth(name, fontSize = LEGEND_FONT) {
  return 10 + 4 + String(name || '').length * fontSize + 14;
}

/** 圖例依估寬分行（預覽與後端共用同一換行結果） */
export function groupLegendRows(legendItems, contentW, fontSize = LEGEND_FONT) {
  const rows = [];
  let line = [];
  let lineW = 0;
  for (const item of legendItems || []) {
    const w = legendItemWidth(item.statusName, fontSize);
    if (lineW + w > contentW && line.length > 0) {
      rows.push({ items: line, width: lineW });
      line = [];
      lineW = 0;
    }
    line.push(item);
    lineW += w;
  }
  if (line.length > 0) rows.push({ items: line, width: lineW });
  return rows;
}

/** 文字估寬：CJK（含全形）≈ 字級，其他字元 ≈ 字級 × 0.6 */
export function estimateTextWidth(text, fontSize) {
  let w = 0;
  for (const ch of String(text ?? '')) {
    w += ch.codePointAt(0) >= 0x2e80 ? fontSize : fontSize * 0.6;
  }
  return w;
}

// 格內文字（畫面 px 基準，乘 scale；與後端 salesGridDocument.js 同值）
export const CELL_PAD = 3;        // 文字與格線的最小留白
export const CELL_LINE_H = 1.25;  // 行高＝字級 × 1.25
export const TAG_TOP_INSET = 16;  // 有文字標籤時，內容區上緣內縮
export const TAG_MIN_CELL_W = 40; // 格寬小於此值（pt）不畫標籤與露台點

// 粗體行（戶別編號、總價、已售）估寬略放大
const BOLD_LINE_KEYS = new Set(['unit', 'total', 'sold']);
const estimateLineWidth = (text, size, key) => estimateTextWidth(text, size) * (BOLD_LINE_KEYS.has(key) ? 1.06 : 1);

/** 格內文字行（順序、字級與後端 cellLines 一致） */
export function cellLines(cell, fonts) {
  const lines = [{ key: 'unit', text: cell.unitId, size: fonts.unitName }];
  if (cell.soldOnly) {
    lines.push({ key: 'sold', text: '已售', size: fonts.sold });
  } else if (cell.lines) {
    if (cell.lines.total) lines.push({ key: 'total', text: cell.lines.total, size: fonts.total });
    if (cell.lines.breakdown) lines.push({ key: 'breakdown', text: cell.lines.breakdown, size: fonts.sub });
    if (cell.lines.area) lines.push({ key: 'area', text: cell.lines.area, size: fonts.sub });
    if (cell.lines.unit) lines.push({ key: 'unit-price', text: cell.lines.unit, size: fonts.sub });
  }
  return lines.map(l => ({ ...l, text: String(l.text ?? '') }));
}

/**
 * 格內文字縮放：行數太多（露台拆分＋文字標籤）或文字太寬時等比縮字，保證不超出格子。
 * 高度：全部行同比例縮；寬度：只縮超寬的那一行（行高不變）。
 * 後端 fitCellLines 同公式（寬度改用實際字寬）。
 * @returns {{ topInset:number, lines:Array<{ key, text, size, lineH }> }}
 */
export function fitCellLines(cell, plan, measure = estimateLineWidth) {
  const scale = plan.scale;
  const pad = CELL_PAD * scale;
  const hasTags = Array.isArray(cell.tags) && cell.tags.length > 0 && plan.cellW >= TAG_MIN_CELL_W;
  const topInset = hasTags ? TAG_TOP_INSET * scale : 0;
  const lines = cellLines(cell, plan.fonts);

  const blockH = lines.reduce((s, l) => s + l.size * CELL_LINE_H, 0);
  const availH = plan.cellH - topInset - pad * 2;
  const fitV = blockH > availH && blockH > 0 ? Math.max(0, availH) / blockH : 1;
  const maxW = Math.max(1, plan.cellW - pad * 2);

  return {
    topInset,
    lines: lines.map((l) => {
      const base = l.size * fitV;
      const w = measure(l.text, base, l.key);
      return { ...l, size: w > maxW ? base * maxW / w : base, lineH: base * CELL_LINE_H };
    }),
  };
}

/** 總銷統計表尺寸（欄寬依最長字串估算；後端照 plan 畫不重算） */
function measureSummary(summaryRows) {
  if (!Array.isArray(summaryRows) || summaryRows.length === 0) return null;
  const colW = (key, minW) => Math.max(
    minW,
    ...summaryRows.map(r => Math.ceil(estimateTextWidth(r[key], SUMMARY_FONT) + SUMMARY_PAD_X * 2)),
  );
  const labelW = colW('label', SUMMARY_LABEL_MIN_W);
  const valueW = colW('value', SUMMARY_VALUE_MIN_W);
  return { w: labelW + valueW, labelW, valueW, rowH: SUMMARY_ROW_H, font: SUMMARY_FONT };
}

/** 估算圖例高度 */
function estimateLegend(legendItems, contentW) {
  if (!legendItems || legendItems.length === 0) return { rows: 0, height: 0 };
  const rows = groupLegendRows(legendItems, contentW).length;
  return { rows, height: rows * LEGEND_ROW_H + 6 };
}

/**
 * 建立完整 page plan
 * @param {object} opts
 * @param {'A4'|'A3'} opts.paper
 * @param {'portrait'|'landscape'} opts.orientation
 * @param {number} opts.rowsPerPage  每頁樓層數（1 ~ floors.length）
 * @param {number} opts.colsPerPage  每頁棟別數（1 ~ buildings.length）
 * @param {Array}  opts.buildings    棟別（畫面順序，左→右）
 * @param {Array}  opts.floors       樓層（畫面順序，高→低）
 * @param {Function} opts.getCell    (floor, building) => 格子資料物件 或 null（空格）
 * @param {Array}  opts.legendItems  [{ statusName, colorCode }]
 * @param {Array}  [opts.summaryRows] 總銷統計表列 [{ label, value, highlight }]；有值時網格右側保留表格空間
 * @returns {object} pagePlan（pt 單位）
 */
export function buildPagePlan({ paper, orientation, rowsPerPage, colsPerPage, buildings, floors, getCell, legendItems, summaryRows = null }) {
  const size = PAPER_SIZES[paper] || PAPER_SIZES.A4;
  const paperW = orientation === 'portrait' ? size.w : size.h;
  const paperH = orientation === 'portrait' ? size.h : size.w;

  const R = Math.max(1, Math.min(rowsPerPage, floors.length));
  const C = Math.max(1, Math.min(colsPerPage, buildings.length));

  const contentW = paperW - MARGIN * 2;
  const legend = estimateLegend(legendItems, contentW);
  const contentH = paperH - MARGIN * 2 - HEADER_H - legend.height;

  // 總銷統計表：網格可用寬先扣掉「表寬 + 間距」
  const summary = measureSummary(summaryRows);
  const summaryReserveW = summary ? summary.w + SUMMARY_GAP : 0;

  // 網格總寬 = floorHeaderW + s×(gapX + C×cellW + (C−1)×gapX) = floorHeaderW + s×(120C+12C)
  // 網格總高 = buildingHeaderH + s×(gapY + R×cellH + (R−1)×gapY) = buildingHeaderH + s×(90R+10R)
  const scaleW = (contentW - summaryReserveW - FLOOR_HEADER_W) / ((BASE_CELL_W + BASE_GAP_X) * C);
  const scaleH = (contentH - BUILDING_HEADER_H) / ((BASE_CELL_H + BASE_GAP_Y) * R);
  const scale = Math.min(scaleW, scaleH, MAX_SCALE);

  const cellW = BASE_CELL_W * scale;
  const cellH = BASE_CELL_H * scale;
  const gapX = BASE_GAP_X * scale;
  const gapY = BASE_GAP_Y * scale;

  // 網格（＋間距＋統計表）整體水平置中（以滿版 chunk 寬計，所有頁一致）
  const gridW = FLOOR_HEADER_W + gapX + C * cellW + (C - 1) * gapX;
  const gridLeft = MARGIN + Math.max(0, (contentW - (gridW + summaryReserveW)) / 2);
  const gridTop = MARGIN + HEADER_H;
  const summaryPlan = summary
    ? { x: gridLeft + gridW + SUMMARY_GAP, y: gridTop, ...summary }
    : null;

  const fonts = {
    title: 13,
    meta: 9,
    header: Math.min(16, Math.max(6, 15 * scale)),  // 棟別/樓層表頭
    unitName: 16 * scale,
    total: 16 * scale,   // 總價：紅色粗體、不帶「萬」
    sub: 12 * scale,
    sold: 14 * scale,
    tag: 9 * scale,      // 文字標籤（右上角小 chip，與畫面 9px 對應）
    legend: LEGEND_FONT,
  };

  // 分頁：先橫後直（同一樓層段先走完全部棟別段，再往低樓層段）
  const floorChunks = chunk(floors, R);
  const buildingChunks = chunk(buildings, C);
  const totalPages = floorChunks.length * buildingChunks.length;

  const pages = [];
  let pageNo = 0;
  for (const floorChunk of floorChunks) {
    for (const buildingChunk of buildingChunks) {
      pageNo += 1;
      const cells = [];
      for (const floor of floorChunk) {
        for (const building of buildingChunk) {
          cells.push(getCell(floor, building) || { empty: true });
        }
      }
      pages.push({
        pageNo,
        totalPages,
        buildings: buildingChunk,
        floors: floorChunk,
        cells,
      });
    }
  }

  return {
    paperW, paperH,
    margin: MARGIN,
    headerH: HEADER_H,
    legendH: legend.height,
    legendRowH: LEGEND_ROW_H,
    floorHeaderW: FLOOR_HEADER_W,
    buildingHeaderH: BUILDING_HEADER_H,
    cellW, cellH, gapX, gapY, scale,
    gridLeft, gridTop,
    summary: summaryPlan, // { x, y, w, labelW, valueW, rowH, font } | null
    fonts,
    cellWidthMm: ptToMm(cellW),
    totalPages,
    pages,
  };
}
