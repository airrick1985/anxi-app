/**
 * 下載銷控表 —「價格表」版型（docs/銷控網格下載PDF-spec.md §7）
 *
 * 把全案戶別／車位排成一張試算表式的價格表（每戶 [坪數｜單價]／總價、露台、欄合計、
 * 店面、車位表、總銷統計），輸出與繪製方式無關的「表格模型」：
 *   預覽（SalesPriceSheetPanel.vue）、Excel（salesPriceSheetExcel.js）、
 *   PDF（functions/salesPriceSheetDocument.js）三邊都只照模型畫，不各自重算。
 *
 * 價格口徑同 salesGridSummary.js：每戶總價＝不含露台的房屋價，露台另列；金額單位萬。
 * 純函式、不依賴 Vue。
 */
import { getHouseholdPrice, getParkingPrice } from './salesGridSummary.js';
import { buildUnitStatusMap } from './salesStatusGroups.js';
import { PAPER_SIZES, estimateTextWidth } from './salesGridLayout.js';

export const PRICE_SHEET_LABELS = { list: '表價', floor: '底價', transaction: '成交價' };
export const MAX_BLOCKS = 3;

// 版面（pt，縮放前）
const LABEL_W = 50;   // 樓層欄
const HALF_W = 56;    // 每戶佔兩欄，每欄寬
const ROW_H = 20;
const TITLE_H = 42;
const DATE_H = 16;
const MIN_COLS = 13;  // 車位表 7 欄＋間隔 1 欄＋統計表 5 欄
const PAGE_MARGIN = 16;
const MAX_SCALE = 1.4;

const RED = '#FF0000';
const BLUE = '#0000FF';
const CYAN = '#00FFFF';
const YELLOW = '#FFFF00';

/** 樣式表（size 為縮放前字級 pt；border 預設 true） */
export const PRICE_SHEET_STYLES = {
  title: { size: 24, bold: true, color: RED, border: false },
  date: { size: 10, color: '#555555', align: 'right', border: false },
  head: { size: 13, bold: true, fill: CYAN },
  floor: { size: 12, bold: true },
  area: { size: 12 },
  unit: { size: 12, color: RED },
  total: { size: 12, bold: true, color: BLUE },
  terrLabel: { size: 10, fill: '#C6E0B4' },
  terrArea: { size: 12 },
  terrUnit: { size: 12, color: RED },
  terrTotal: { size: 12, bold: true, color: '#5B9BD5' },
  gray: { fill: '#808080' },
  sumLabel: { size: 11, bold: true, italic: true },
  sumArea: { size: 11, bold: true, italic: true },
  sumAvg: { size: 11, bold: true, italic: true, color: RED },
  sumTotal: { size: 11, bold: true, italic: true, color: BLUE },
  storeHead: { size: 11, bold: true, italic: true, color: BLUE, fill: CYAN },
  storeArea: { size: 11, bold: true, italic: true, color: BLUE },
  storeUnit: { size: 11, bold: true, italic: true, color: RED },
  storeTotal: { size: 11, bold: true, color: BLUE },
  pkFloor: { size: 12, bold: true },
  pkText: { size: 11 },
  pkPrice: { size: 11, color: RED },
  pkNum: { size: 11 },
  pkTotal: { size: 12, bold: true, fill: YELLOW },
  smLabel: { size: 12, bold: true },
  smValue: { size: 12 },
  smLabelHi: { size: 12, bold: true, color: RED, fill: YELLOW },
  smValueHi: { size: 12, bold: true, color: RED, fill: YELLOW },
  legend: { size: 10 },
};

const toNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const round2 = (v) => Math.round(v * 100) / 100;
const fmt2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
const fmt0 = (v) => String(Math.round(v));
const naturalCompare = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });
const isWhite = (c) => !c || /^#?f{3}(f{3})?$/i.test(String(c).trim());

/** 欄號（0 起算）→ Excel 欄名 */
export function colName(c) {
  let n = c + 1;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}
/** (列, 欄)（0 起算）→ Excel 位址 */
export const cellAddr = (r, c) => `${colName(c)}${r + 1}`;

/** 加總公式；Excel 的 SUM 最多 255 個引數，超過就分段相加 */
export function sumFormula(addrs) {
  const parts = [];
  for (let i = 0; i < addrs.length; i += 200) parts.push(`SUM(${addrs.slice(i, i + 200).join(',')})`);
  return parts.join('+');
}

const parseFloor = (floor) => {
  const n = parseInt(floor, 10);
  return Number.isFinite(n) ? n : null;
};

/**
 * 樓層切成 k 塊（連續），讓最高那一塊盡量矮（有露台的樓層較高）。
 * @param {number[]} heights 每層樓佔的列數
 * @returns {number[][]} 每塊的樓層索引
 */
export function splitFloorBlocks(heights, k) {
  const n = heights.length;
  const K = Math.max(1, Math.min(k, n, MAX_BLOCKS));
  if (n === 0) return [];
  const prefix = [0];
  heights.forEach((h, i) => prefix.push(prefix[i] + h));
  const sum = (a, b) => prefix[b] - prefix[a];
  let best = null;
  const tryCuts = (cuts) => {
    const bounds = [0, ...cuts, n];
    const sizes = bounds.slice(1).map((b, i) => sum(bounds[i], b));
    const max = Math.max(...sizes);
    const spread = sizes.reduce((s, v) => s + v * v, 0);
    if (!best || max < best.max || (max === best.max && spread < best.spread)) best = { max, spread, bounds };
  };
  if (K === 1) tryCuts([]);
  else if (K === 2) for (let a = 1; a < n; a++) tryCuts([a]);
  else for (let a = 1; a < n - 1; a++) for (let b = a + 1; b < n; b++) tryCuts([a, b]);
  return best.bounds.slice(1).map((b, i) => {
    const out = [];
    for (let x = best.bounds[i]; x < b; x++) out.push(x);
    return out;
  });
}

/** 單戶數字：房屋價（不含露台）、露台價、坪數 */
function unitNumbers(h, priceMode) {
  const price = getHouseholdPrice(h, priceMode);
  const area = toNum(h.area_house_ping);
  const terraceArea = toNum(h.area_terrace_ping);
  return {
    area,
    house: price.total - price.terrace,
    terrace: price.terrace,
    terraceArea,
  };
}

/** 車位分組：同樓層、尺寸、類型、價格併成一列 */
export function groupParkings(parkings, households, priceMode) {
  const statusOf = buildUnitStatusMap(households);
  const groups = new Map();
  for (const p of (Array.isArray(parkings) ? parkings : []).filter(Boolean)) {
    const price = round2(getParkingPrice(p, priceMode, statusOf.get(p.buyerUnitId)));
    const floor = String(p.floor ?? '').trim();
    const size = String(p.size ?? '').trim();
    const type = String(p.type ?? '').trim();
    const key = JSON.stringify([floor, size, type, price]);
    const g = groups.get(key) || { floor, size, type, price, count: 0 };
    g.count += 1;
    groups.set(key, g);
  }
  return [...groups.values()].sort((a, b) =>
    naturalCompare(a.floor, b.floor) || b.price - a.price || naturalCompare(b.size, a.size) || naturalCompare(a.type, b.type));
}

/**
 * 建立價格表模型
 * @param {object} opts
 * @param {string} opts.projectName
 * @param {Array}  opts.households      全案戶別
 * @param {Array}  opts.parkings        全案車位
 * @param {'list'|'floor'|'transaction'} opts.priceMode
 * @param {number} [opts.blocks=2]      樓層並排塊數（1~3）
 * @param {boolean} [opts.showColor]    戶別格依銷控狀態上色＋圖例
 * @param {Map|object} [opts.statusColorMap]
 * @param {Array}  [opts.legendItems]   [{ statusName, colorCode }]
 * @param {boolean} [opts.showParking=true]
 * @param {boolean} [opts.showSummary=true]
 * @param {string} [opts.dateText]
 * @returns {{ title, cols:number[], rows:number[], cells:Array, frames:Array, styles:object, summary:object, blocks:number }}
 *   cell: { r, c, rs, cs, s, t, v?, f?, z?, fill? } — t 顯示文字；v 數值／文字；f Excel 公式；z 數字格式
 */
export function buildPriceSheet(opts = {}) {
  const {
    projectName = '', priceMode = 'list', blocks = 2,
    showColor = false, legendItems = [], showParking = true, showSummary = true, dateText = '',
  } = opts;
  const households = (Array.isArray(opts.households) ? opts.households : []).filter(Boolean);
  const colorOf = (status) => {
    if (!showColor) return null;
    const m = opts.statusColorMap;
    const c = m instanceof Map ? m.get(status) : (m ? m[status] : null);
    return isWhite(c) ? null : c;
  };

  /* ---------- 分類：網格戶（住家、樓層可解析、位置不重複）／下方列出的戶（店面與其他） ---------- */
  const grid = new Map(); // `${floor}|${building}` → household
  const extras = [];
  for (const h of households) {
    const floor = parseFloor(h.floor);
    const building = String(h.building ?? '').trim();
    const key = `${floor}|${building}`;
    if (h.layout === '店面' || floor === null || !building || grid.has(key)) extras.push(h);
    else grid.set(key, h);
  }
  extras.sort((a, b) => (a.layout === '店面' ? 0 : 1) - (b.layout === '店面' ? 0 : 1) || naturalCompare(a.unitId, b.unitId));

  const buildingSet = new Set();
  const floorSet = new Set();
  for (const key of grid.keys()) {
    const [f, b] = [key.slice(0, key.indexOf('|')), key.slice(key.indexOf('|') + 1)];
    floorSet.add(Number(f));
    buildingSet.add(b);
  }
  const buildings = [...buildingSet].sort(naturalCompare);
  const floors = [...floorSet].sort((a, b) => b - a);
  const nB = buildings.length;

  const floorHasTerrace = floors.map(f => buildings.some(b => toNum(grid.get(`${f}|${b}`)?.area_terrace_ping) > 0));
  const floorRows = floorHasTerrace.map(t => (t ? 5 : 2));
  const blockFloors = splitFloorBlocks(floorRows, blocks);
  const K = Math.max(1, blockFloors.length);

  /* ---------- 欄 ---------- */
  const blockW = 1 + 2 * nB;
  const gridCols = K * blockW;
  const totalCols = Math.max(gridCols, MIN_COLS);
  const cols = [];
  for (let c = 0; c < totalCols; c++) cols.push(c < gridCols && c % blockW === 0 ? LABEL_W : HALF_W);
  // 每戶位置（兩欄一組）：先每塊的每棟，不足再用補上的欄
  const slots = [];
  for (let k = 0; k < K; k++) for (let j = 0; j < nB; j++) slots.push(k * blockW + 1 + 2 * j);
  for (let c = gridCols; c + 1 < totalCols; c += 2) slots.push(c);
  if (slots.length === 0) for (let c = 0; c + 1 < totalCols; c += 2) slots.push(c);

  const rows = [];
  const cells = [];
  const frames = [];
  const put = (r, c, s, t, extra = {}) => {
    const cell = { r, c, rs: 1, cs: 1, s, t: t == null ? '' : String(t), ...extra };
    cells.push(cell);
    return cell;
  };
  const num = (r, c, s, value, z, extra = {}) => put(r, c, s, z === '0' ? fmt0(value) : fmt2(value), { v: z === '0' ? value : round2(value), z, ...extra });
  const ensureRows = (n) => { while (rows.length < n) rows.push(ROW_H); };

  /* ---------- 標題、日期 ---------- */
  const label = PRICE_SHEET_LABELS[priceMode] || PRICE_SHEET_LABELS.list;
  const title = `${projectName}${label}表`;
  rows.push(TITLE_H, DATE_H);
  put(0, 0, 'title', title, { cs: totalCols, v: title });
  put(1, 0, 'date', dateText, { cs: totalCols, v: dateText });

  /* ---------- 網格 ---------- */
  const HEAD_R = 2;
  const BODY_R = 3;
  const maxBlockRows = Math.max(0, ...blockFloors.map(idx => idx.reduce((s, i) => s + floorRows[i], 0)));
  const TOTAL_R = BODY_R + maxBlockRows;
  const hasGrid = nB > 0 && floors.length > 0;
  const sum = { homeArea: 0, homeTotal: 0, storeArea: 0, storeTotal: 0, terrace: 0, parking: 0, parkingCount: 0 };
  const refs = { homeArea: [], homeTotal: [], storeArea: [], storeTotal: [], terrace: [] };

  if (hasGrid) {
    ensureRows(TOTAL_R + 2);
    blockFloors.forEach((floorIdx, k) => {
      const c0 = k * blockW;
      put(HEAD_R, c0, 'head', '');
      buildings.forEach((b, j) => put(HEAD_R, c0 + 1 + 2 * j, 'head', b, { cs: 2, v: b }));
      frames.push({ r1: HEAD_R, c1: c0, r2: HEAD_R, c2: c0 + blockW - 1 });

      const colRefs = buildings.map(() => ({ area: [], total: [], areaSum: 0, totalSum: 0 }));
      let r = BODY_R;
      for (const i of floorIdx) {
        const floor = floors[i];
        const rc = floorRows[i];
        put(r, c0, 'floor', `${floor}F`, { rs: rc, v: `${floor}F` });
        frames.push({ r1: r, c1: c0, r2: r + rc - 1, c2: c0 + blockW - 1 });
        buildings.forEach((b, j) => {
          const c = c0 + 1 + 2 * j;
          const h = grid.get(`${floor}|${b}`);
          if (!h) {
            put(r, c, 'gray', '', { rs: rc, cs: 2 });
            return;
          }
          const n = unitNumbers(h, priceMode);
          const fill = colorOf(h.salesStatus_backend);
          const fx = fill ? { fill } : {};
          num(r, c, 'area', n.area, '0.00', fx);
          if (n.area > 0) num(r, c + 1, 'unit', n.house / n.area, '0.00', fx);
          else put(r, c + 1, 'unit', '-', fx);
          num(r + 1, c, 'total', n.house, '0', { cs: 2, ...fx });
          colRefs[j].area.push(cellAddr(r, c));
          colRefs[j].total.push(cellAddr(r + 1, c));
          colRefs[j].areaSum += n.area;
          colRefs[j].totalSum += n.house;
          sum.homeArea += n.area;
          sum.homeTotal += n.house;
          sum.terrace += n.terrace;
          if (rc === 5) {
            if (n.terraceArea > 0) {
              const text = `${floor}F露台坪`;
              put(r + 2, c, 'terrLabel', text, { cs: 2, v: text });
              num(r + 3, c, 'terrArea', n.terraceArea, '0.00', fx);
              if (n.terrace) num(r + 3, c + 1, 'terrUnit', n.terrace / n.terraceArea, '0.00', fx);
              else put(r + 3, c + 1, 'terrUnit', '-', fx);
              if (n.terrace) {
                num(r + 4, c, 'terrTotal', n.terrace, '0', { cs: 2, ...fx });
                refs.terrace.push(cellAddr(r + 4, c));
              } else {
                put(r + 4, c, 'terrTotal', '-', { cs: 2, ...fx });
              }
            } else {
              put(r + 2, c, 'gray', '', { rs: 3, cs: 2 });
              if (n.terrace) refs.terrace.push(null); // 沒有露台坪數卻有露台價：統計改用數值
            }
          } else if (n.terrace) {
            refs.terrace.push(null);
          }
        });
        r += rc;
      }

      // 欄合計：[總坪｜均價]／總價
      put(TOTAL_R, c0, 'sumLabel', '合計', { rs: 2, v: '合計' });
      buildings.forEach((b, j) => {
        const c = c0 + 1 + 2 * j;
        const cr = colRefs[j];
        if (cr.area.length === 0) {
          put(TOTAL_R, c, 'sumArea', '', { rs: 2, cs: 2 });
          return;
        }
        num(TOTAL_R, c, 'sumArea', cr.areaSum, '0.00', { f: sumFormula(cr.area) });
        if (cr.areaSum > 0) {
          num(TOTAL_R, c + 1, 'sumAvg', cr.totalSum / cr.areaSum, '0.00', {
            f: `IFERROR(${cellAddr(TOTAL_R + 1, c)}/${cellAddr(TOTAL_R, c)},0)`,
          });
        } else {
          put(TOTAL_R, c + 1, 'sumAvg', '-');
        }
        num(TOTAL_R + 1, c, 'sumTotal', cr.totalSum, '0', { cs: 2, f: sumFormula(cr.total) });
        refs.homeArea.push(cellAddr(TOTAL_R, c));
        refs.homeTotal.push(cellAddr(TOTAL_R + 1, c));
      });
      frames.push({ r1: TOTAL_R, c1: c0, r2: TOTAL_R + 1, c2: c0 + blockW - 1 });
    });
  }

  /* ---------- 店面與其他（未排進網格的戶）：戶別／[坪｜單價]／總價，橫向排、滿了換列 ---------- */
  let nextR = rows.length;
  if (extras.length > 0) {
    nextR += 1; // 空一列
    extras.forEach((h, i) => {
      const band = Math.floor(i / slots.length);
      const c = slots[i % slots.length];
      const r = nextR + band * 3;
      ensureRows(r + 3);
      const isStore = h.layout === '店面';
      const n = unitNumbers(h, priceMode);
      const fill = colorOf(h.salesStatus_backend);
      const fx = fill ? { fill } : {};
      const name = String(h.unitId ?? '');
      put(r, c, 'storeHead', name, { cs: 2, v: name });
      num(r + 1, c, 'storeArea', n.area, '0.00', fx);
      if (n.area > 0) num(r + 1, c + 1, 'storeUnit', n.house / n.area, '0.00', fx);
      else put(r + 1, c + 1, 'storeUnit', '-', fx);
      num(r + 2, c, 'storeTotal', n.house, '0', { cs: 2, ...fx });
      frames.push({ r1: r, c1: c, r2: r + 2, c2: c + 1 });
      refs[isStore ? 'storeArea' : 'homeArea'].push(cellAddr(r + 1, c));
      refs[isStore ? 'storeTotal' : 'homeTotal'].push(cellAddr(r + 2, c));
      sum[isStore ? 'storeArea' : 'homeArea'] += n.area;
      sum[isStore ? 'storeTotal' : 'homeTotal'] += n.house;
      sum.terrace += n.terrace;
      if (n.terrace) refs.terrace.push(null);
    });
    nextR = rows.length;
  }

  /* ---------- 車位表（左）與總銷統計（右） ---------- */
  const groups = groupParkings(opts.parkings, households, priceMode);
  for (const g of groups) {
    sum.parking += g.price * g.count;
    sum.parkingCount += g.count;
  }
  const drawParking = showParking && groups.length > 0;
  const baseR = nextR + 1; // 空一列
  let bottomR = nextR;
  let parkingTotalRef = null;

  if (drawParking) {
    let r = baseR;
    ensureRows(baseR + groups.length + 1);
    let i = 0;
    while (i < groups.length) {
      let n = 1;
      while (i + n < groups.length && groups[i + n].floor === groups[i].floor) n += 1;
      const floorText = groups[i].floor || '-';
      put(r, 0, 'pkFloor', floorText, { rs: n, v: floorText });
      frames.push({ r1: r, c1: 0, r2: r + n - 1, c2: 6 });
      for (let x = 0; x < n; x++) {
        const g = groups[i + x];
        const rr = r + x;
        put(rr, 1, 'pkText', g.size, { cs: 2, v: g.size });
        put(rr, 3, 'pkText', g.type || '價位', { v: g.type || '價位' });
        num(rr, 4, 'pkPrice', g.price, Number.isInteger(g.price) ? '0' : '0.00');
        put(rr, 5, 'pkNum', String(g.count), { v: g.count, z: '0' });
        num(rr, 6, 'pkNum', g.price * g.count, '0', { f: `${cellAddr(rr, 4)}*${cellAddr(rr, 5)}` });
      }
      r += n;
      i += n;
    }
    put(r, 0, 'pkFloor', '車位', { v: '車位' });
    put(r, 1, 'pkText', '合計', { cs: 4, v: '合計' });
    put(r, 5, 'pkNum', String(sum.parkingCount), { v: sum.parkingCount, z: '0', f: `SUM(${cellAddr(baseR, 5)}:${cellAddr(r - 1, 5)})` });
    num(r, 6, 'pkTotal', sum.parking, '0', { f: `SUM(${cellAddr(baseR, 6)}:${cellAddr(r - 1, 6)})` });
    parkingTotalRef = cellAddr(r, 6);
    frames.push({ r1: r, c1: 0, r2: r, c2: 6 });
    bottomR = Math.max(bottomR, r + 1);
  }

  const grand = sum.homeTotal + sum.storeTotal + sum.parking + sum.terrace;
  if (showSummary) {
    const c0 = drawParking ? 8 : 0;
    const terraceByRef = refs.terrace.length > 0 && refs.terrace.every(Boolean);
    const sumOf = sumFormula;
    const items = [];
    const push = (key, text, value, z, f, hi = false) => items.push({ key, text, value, z, f, hi });
    push('homeArea', '住家總售坪', sum.homeArea, '0.00"坪"', refs.homeArea.length ? sumOf(refs.homeArea) : null);
    push('homeTotal', '住家總銷', sum.homeTotal, '0"萬"', refs.homeTotal.length ? sumOf(refs.homeTotal) : null);
    push('homeAvg', '住家均價', sum.homeArea ? sum.homeTotal / sum.homeArea : null, '0.00"萬/坪"', 'avg:homeTotal:homeArea', true);
    if (refs.storeTotal.length > 0) {
      push('storeArea', '店面總售坪', sum.storeArea, '0.00"坪"', sumOf(refs.storeArea));
      push('storeTotal', '店面總銷', sum.storeTotal, '0"萬"', sumOf(refs.storeTotal));
      push('storeAvg', '店面均價', sum.storeArea ? sum.storeTotal / sum.storeArea : null, '0.00"萬/坪"', 'avg:storeTotal:storeArea', true);
    }
    if (sum.parkingCount > 0) push('parkingTotal', '車位總銷', sum.parking, '0"萬"', parkingTotalRef);
    if (sum.terrace) push('terraceTotal', '露台價格', sum.terrace, '0"萬"', terraceByRef ? sumOf(refs.terrace) : null);
    push('grandTotal', '全案總銷', grand, '0"萬"', 'grand', true);

    ensureRows(baseR + items.length);
    const addrOf = {};
    items.forEach((it, i) => { addrOf[it.key] = cellAddr(baseR + i, c0 + 3); });
    const unitText = { '0.00"坪"': v => `${fmt2(v)}坪`, '0"萬"': v => `${fmt0(v)}萬`, '0.00"萬/坪"': v => `${fmt2(v)}萬/坪` };
    items.forEach((it, i) => {
      const r = baseR + i;
      let f = it.f;
      if (f && f.startsWith('avg:')) {
        const [, total, area] = f.split(':');
        f = `IFERROR(${addrOf[total]}/${addrOf[area]},0)`;
      } else if (f === 'grand') {
        f = ['homeTotal', 'storeTotal', 'parkingTotal', 'terraceTotal'].filter(k => addrOf[k]).map(k => addrOf[k]).join('+');
      }
      put(r, c0, it.hi ? 'smLabelHi' : 'smLabel', it.text, { cs: 3, v: it.text });
      const extra = { cs: 2, z: it.z };
      if (it.value === null) {
        put(r, c0 + 3, it.hi ? 'smValueHi' : 'smValue', '-', { cs: 2 });
      } else {
        const v = it.z.startsWith('0.00') ? round2(it.value) : it.value;
        put(r, c0 + 3, it.hi ? 'smValueHi' : 'smValue', unitText[it.z](it.value), { ...extra, v, ...(f ? { f } : {}) });
      }
    });
    frames.push({ r1: baseR, c1: c0, r2: baseR + items.length - 1, c2: c0 + 4 });
    bottomR = Math.max(bottomR, baseR + items.length);
  }

  /* ---------- 狀態圖例 ---------- */
  const legend = showColor ? (legendItems || []).filter(it => it && it.statusName) : [];
  if (legend.length > 0) {
    const perRow = Math.max(1, Math.floor(totalCols / 2));
    const r0 = bottomR + 1;
    legend.forEach((it, i) => {
      const r = r0 + Math.floor(i / perRow);
      ensureRows(r + 1);
      put(r, (i % perRow) * 2, 'legend', it.statusName, {
        cs: 2, v: it.statusName, ...(isWhite(it.colorCode) ? {} : { fill: it.colorCode }),
      });
    });
  }

  return {
    title,
    priceLabel: label,
    cols,
    rows,
    cells,
    frames,
    styles: PRICE_SHEET_STYLES,
    blocks: K,
    floorCount: floors.length,
    summary: {
      home: { area: sum.homeArea, total: sum.homeTotal },
      store: { area: sum.storeArea, total: sum.storeTotal },
      parking: { count: sum.parkingCount, total: sum.parking },
      terrace: sum.terrace,
      grandTotal: grand,
    },
  };
}

/**
 * 整張表縮放進一頁
 * @returns {{ paperW, paperH, scale, x0, y0, width, height, minFont }}（pt；minFont 為內文字級縮放後的大小）
 */
export function fitPriceSheet(sheet, { paper = 'A4', orientation = 'landscape' } = {}) {
  const size = PAPER_SIZES[paper] || PAPER_SIZES.A4;
  const paperW = orientation === 'portrait' ? size.w : size.h;
  const paperH = orientation === 'portrait' ? size.h : size.w;
  const width = sheet.cols.reduce((s, v) => s + v, 0);
  const height = sheet.rows.reduce((s, v) => s + v, 0);
  const availW = paperW - PAGE_MARGIN * 2;
  const availH = paperH - PAGE_MARGIN * 2;
  const scale = Math.min(MAX_SCALE, width > 0 ? availW / width : 1, height > 0 ? availH / height : 1);
  return {
    paperW, paperH, scale,
    x0: PAGE_MARGIN + Math.max(0, (availW - width * scale) / 2),
    y0: PAGE_MARGIN,
    width, height,
    minFont: PRICE_SHEET_STYLES.area.size * scale,
  };
}

/** 欄／列的起點座標（縮放前，含終點） */
export function prefixSums(list) {
  const out = [0];
  list.forEach((v, i) => out.push(out[i] + v));
  return out;
}

/** 格內字級（縮放前）：文字太寬時縮到格內；與後端 salesPriceSheetDocument.js 同規則（後端用實際字寬） */
export function fitSheetFont(text, baseSize, cellW, bold = false) {
  const maxW = Math.max(1, cellW - 4);
  const w = estimateTextWidth(text, baseSize) * (bold ? 1.06 : 1);
  return w > maxW ? baseSize * maxW / w : baseSize;
}
