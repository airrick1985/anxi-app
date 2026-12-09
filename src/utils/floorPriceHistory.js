/**
 * 下載銷控表「價格表」Excel — 底價調整明細分頁（docs/銷控網格下載PDF-spec.md §11）
 *
 * 每一次已執行、未還原、且有動到底價的調價排程一頁，分頁名「YYYYMMDD底價調整」。
 * 資料來自排程的異動紀錄（scheduledUpdates/{jobId}/changes：{ kind, id, fields: { 欄位: { from, to } } }）。
 * 輸出與 salesPriceSheet.js 相同的表格模型，由 salesPriceSheetExcel.js 寫入。
 * 底價口徑同價格表：房屋底價＝不含露台，露台另列。純函式、不依賴 Vue。
 */
import { cellAddr, sumFormula } from './salesPriceSheet.js';

export const FLOOR_SHEET_SUFFIX = '底價調整';

const RED = '#FF0000';
const CYAN = '#00FFFF';
const YELLOW = '#FFFF00';

export const FLOOR_SHEET_STYLES = {
  title: { size: 16, bold: true, align: 'left', border: false },
  info: { size: 11, color: '#333333', align: 'left', border: false },
  head: { size: 11, bold: true, fill: CYAN },
  text: { size: 11 },
  num: { size: 11 },
  after: { size: 11, bold: true, color: '#0000FF' },
  diff: { size: 11, color: RED },
  sumLabel: { size: 11, bold: true, fill: YELLOW },
  sumNum: { size: 11, bold: true, fill: YELLOW },
  sumDiff: { size: 11, bold: true, color: RED, fill: YELLOW },
};

const ROW_H = 20;
const TITLE_H = 30;

const toNum = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const round2 = (v) => Math.round(v * 100) / 100;
const naturalCompare = (a, b) => String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true, sensitivity: 'base' });

function taipeiParts(ms) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(ms));
  return Object.fromEntries(parts.map(p => [p.type, p.value]));
}
/** 台灣時間 YYYYMMDD */
export function taipeiYmd(ms) {
  const p = taipeiParts(ms);
  return `${p.year}${p.month}${p.day}`;
}
const taipeiDateTime = (ms) => {
  const p = taipeiParts(ms);
  return `${p.year}/${p.month}/${p.day} ${p.hour}:${p.minute}`;
};

/** 排程實際生效的時間 */
export const jobTime = (job) => Number(job?.finishedAt) || Number(job?.runAt) || 0;

/** 要列出的排程：已執行、未還原；新的在前 */
export function pickDoneJobs(jobs) {
  return (Array.isArray(jobs) ? jobs : [])
    .filter(j => j && j.status === 'done' && jobTime(j) > 0)
    .sort((a, b) => jobTime(b) - jobTime(a));
}

/**
 * 單一排程的底價調整（沒有動到底價回傳 null）
 * @param {object} job      排程（serializeJob 的結果）
 * @param {Array}  changes  該排程的異動紀錄
 * @param {{ households?:Array, parkings?:Array }} ctx 目前的戶別／車位（補棟別、樓層、坪數、尺寸）
 */
export function buildFloorAdjust(job, changes, ctx = {}) {
  const unitOf = new Map((ctx.households || []).filter(Boolean).map(h => [String(h.unitId), h]));
  const spotOf = new Map((ctx.parkings || []).filter(Boolean).map(p => [String(p.spotId), p]));
  const houses = [];
  const parkings = [];

  for (const change of Array.isArray(changes) ? changes : []) {
    const fields = (change && change.fields) || {};
    const id = String(change?.id ?? '');
    if (change?.kind === 'parking') {
      const c = fields.price_floor;
      if (!c) continue;
      const from = toNum(c.from);
      const to = toNum(c.to);
      if (from === to) continue;
      const spot = spotOf.get(id) || {};
      parkings.push({ id, floor: String(spot.floor ?? ''), size: String(spot.size ?? ''), from, to });
      continue;
    }
    if (change?.kind !== 'household') continue;
    const only = fields.price_floor_house_only;
    const total = fields.price_floor_house_total;
    const terr = fields.price_floor_terrace;
    if (!only && !total && !terr) continue;
    const unit = unitOf.get(id) || {};
    // 露台底價：這次有改用異動紀錄，沒改用目前的值（前後相同）
    const terrNow = toNum(unit.price_floor_terrace) || 0;
    const tFrom = terr ? (toNum(terr.from) || 0) : terrNow;
    const tTo = terr ? (toNum(terr.to) || 0) : terrNow;
    let from;
    let to;
    if (only) {
      from = toNum(only.from);
      to = toNum(only.to);
    } else if (total) {
      from = toNum(total.from) === null ? null : round2(toNum(total.from) - tFrom);
      to = toNum(total.to) === null ? null : round2(toNum(total.to) - tTo);
    } else {
      continue; // 沒有房屋底價的前後值可用
    }
    if (from === to && tFrom === tTo) continue;
    houses.push({
      id,
      building: String(unit.building ?? ''),
      floor: String(unit.floor ?? ''),
      area: toNum(unit.area_house_ping),
      from, to,
      terrace: terr && tFrom !== tTo ? { from: tFrom, to: tTo } : null,
    });
  }
  if (houses.length === 0 && parkings.length === 0) return null;

  houses.sort((a, b) => naturalCompare(a.building, b.building)
    || (parseInt(b.floor, 10) || 0) - (parseInt(a.floor, 10) || 0) || naturalCompare(a.id, b.id));
  parkings.sort((a, b) => naturalCompare(a.floor, b.floor) || naturalCompare(a.id, b.id));
  return {
    jobId: job?.id || '',
    at: jobTime(job),
    summary: String(job?.summary || ''),
    houses,
    parkings,
    hasTerrace: houses.some(h => h.terrace),
  };
}

/** 分頁名：YYYYMMDD底價調整；同一天有多次時，較晚的加 (2)、(3)… */
export function nameFloorSheets(entries) {
  const count = new Map();
  [...entries].sort((a, b) => a.at - b.at).forEach((entry) => {
    const base = `${taipeiYmd(entry.at)}${FLOOR_SHEET_SUFFIX}`;
    const n = (count.get(base) || 0) + 1;
    count.set(base, n);
    entry.name = n === 1 ? base : `${base}(${n})`;
  });
  return entries;
}

const priceFmt = (values) => (values.every(v => v === null || Number.isInteger(v)) ? '0' : '0.00');
const diffFmt = (z) => (z === '0' ? '+0;-0;0' : '+0.00;-0.00;0.00');
const fmtNum = (v, z) => (v === null ? '' : (z === '0' ? String(Math.round(v)) : v.toFixed(2)));
const fmtDiff = (v, z) => (v === null ? '' : `${v > 0 ? '+' : ''}${fmtNum(v, z)}`);

/**
 * 一次調整的分頁模型
 * @param {object} entry        buildFloorAdjust 的結果（已由 nameFloorSheets 命名）
 * @param {string} projectName
 */
export function buildFloorAdjustSheet(entry, projectName = '') {
  const T = entry.hasTerrace;
  // 戶別｜棟別｜樓層｜坪數｜調整前｜調整後｜價差｜調整前單價｜調整後單價｜單價差｜（露台調整前｜露台調整後｜露台價差）
  const cols = [84, 56, 56, 68, 76, 76, 68, 84, 84, 68, ...(T ? [84, 84, 76] : [])];
  const nCols = cols.length;
  const rows = [];
  const cells = [];
  const frames = [];
  const put = (r, c, s, t, extra = {}) => {
    while (rows.length <= r + (extra.rs || 1) - 1) rows.push(ROW_H);
    cells.push({ r, c, rs: 1, cs: 1, s, t: t == null ? '' : String(t), ...extra });
  };
  const text = (r, c, s, value, extra = {}) => put(r, c, s, value, { v: value, ...extra });
  const num = (r, c, s, value, z, extra = {}) => {
    if (value === null) put(r, c, s, '', extra);
    else put(r, c, s, fmtNum(value, z), { v: value, z, ...extra });
  };
  // 價差：正數帶 +；z 為對應價格欄的格式
  const dif = (r, c, s, value, z, extra = {}) => {
    if (value === null) put(r, c, s, '', extra);
    else put(r, c, s, fmtDiff(value, z), { v: value, z: diffFmt(z), ...extra });
  };

  const title = `${projectName}底價調整`;
  rows.push(TITLE_H);
  put(0, 0, 'title', title, { cs: nCols, v: title });
  const when = `執行時間：${taipeiDateTime(entry.at)}`;
  text(1, 0, 'info', when, { cs: nCols });
  const how = `調整內容：${entry.summary || '-'}`;
  text(2, 0, 'info', how, { cs: nCols });

  let r = 4;
  rows[3] = ROW_H;

  /* ---------- 房屋 ---------- */
  if (entry.houses.length > 0) {
    const zP = priceFmt(entry.houses.flatMap(h => [h.from, h.to]));
    const zT = T ? priceFmt(entry.houses.flatMap(h => (h.terrace ? [h.terrace.from, h.terrace.to] : []))) : '0';
    const heads = ['戶別', '棟別', '樓層', '坪數', '調整前底價', '調整後底價', '價差', '調整前單價', '調整後單價', '單價差',
      ...(T ? ['露台調整前', '露台調整後', '露台價差'] : [])];
    heads.forEach((h, c) => text(r, c, 'head', h));
    const headR = r;
    const first = r + 1;
    entry.houses.forEach((h, i) => {
      const rr = first + i;
      const diff = h.from !== null && h.to !== null ? round2(h.to - h.from) : null;
      const upFrom = h.area && h.from !== null ? round2(h.from / h.area) : null;
      const upTo = h.area && h.to !== null ? round2(h.to / h.area) : null;
      text(rr, 0, 'text', h.id);
      text(rr, 1, 'text', h.building);
      text(rr, 2, 'text', h.floor);
      num(rr, 3, 'num', h.area, '0.00');
      num(rr, 4, 'num', h.from, zP);
      num(rr, 5, 'after', h.to, zP);
      dif(rr, 6, 'diff', diff, zP);
      num(rr, 7, 'num', upFrom, '0.00');
      num(rr, 8, 'num', upTo, '0.00');
      dif(rr, 9, 'diff', upFrom !== null && upTo !== null ? round2(upTo - upFrom) : null, '0.00');
      if (T) {
        const t = h.terrace;
        num(rr, 10, 'num', t ? t.from : null, zT);
        num(rr, 11, 'after', t ? t.to : null, zT);
        dif(rr, 12, 'diff', t ? round2(t.to - t.from) : null, zT);
      }
    });
    const last = first + entry.houses.length - 1;
    const sumR = last + 1;
    const colSum = (c) => sumFormula([`${cellAddr(first, c)}:${cellAddr(last, c)}`]);
    const total = (pick) => round2(entry.houses.reduce((s, h) => s + (pick(h) || 0), 0));
    const area = total(h => h.area);
    const before = total(h => h.from);
    const after = total(h => h.to);
    text(sumR, 0, 'sumLabel', `合計 ${entry.houses.length} 戶`, { cs: 3 });
    num(sumR, 3, 'sumNum', area, '0.00', { f: colSum(3) });
    num(sumR, 4, 'sumNum', before, zP, { f: colSum(4) });
    num(sumR, 5, 'sumNum', after, zP, { f: colSum(5) });
    dif(sumR, 6, 'sumDiff', round2(after - before), zP, { f: `${cellAddr(sumR, 5)}-${cellAddr(sumR, 4)}` });
    const avgFrom = area ? round2(before / area) : 0;
    const avgTo = area ? round2(after / area) : 0;
    num(sumR, 7, 'sumNum', avgFrom, '0.00', { f: `IFERROR(${cellAddr(sumR, 4)}/${cellAddr(sumR, 3)},0)` });
    num(sumR, 8, 'sumNum', avgTo, '0.00', { f: `IFERROR(${cellAddr(sumR, 5)}/${cellAddr(sumR, 3)},0)` });
    dif(sumR, 9, 'sumDiff', round2(avgTo - avgFrom), '0.00', { f: `${cellAddr(sumR, 8)}-${cellAddr(sumR, 7)}` });
    if (T) {
      const tb = total(h => h.terrace?.from);
      const ta = total(h => h.terrace?.to);
      num(sumR, 10, 'sumNum', tb, zT, { f: colSum(10) });
      num(sumR, 11, 'sumNum', ta, zT, { f: colSum(11) });
      dif(sumR, 12, 'sumDiff', round2(ta - tb), zT, { f: `${cellAddr(sumR, 11)}-${cellAddr(sumR, 10)}` });
    }
    frames.push({ r1: headR, c1: 0, r2: headR, c2: nCols - 1 }, { r1: headR, c1: 0, r2: sumR, c2: nCols - 1 }, { r1: sumR, c1: 0, r2: sumR, c2: nCols - 1 });
    r = sumR + 2;
  }

  /* ---------- 車位：車位｜樓層｜尺寸（兩欄）｜調整前｜調整後｜價差 ---------- */
  if (entry.parkings.length > 0) {
    const zP = priceFmt(entry.parkings.flatMap(p => [p.from, p.to]));
    const headR = r;
    text(r, 0, 'head', '車位');
    text(r, 1, 'head', '樓層');
    text(r, 2, 'head', '尺寸', { cs: 2 });
    text(r, 4, 'head', '調整前底價');
    text(r, 5, 'head', '調整後底價');
    text(r, 6, 'head', '價差');
    const first = r + 1;
    entry.parkings.forEach((p, i) => {
      const rr = first + i;
      text(rr, 0, 'text', p.id);
      text(rr, 1, 'text', p.floor);
      text(rr, 2, 'text', p.size, { cs: 2 });
      num(rr, 4, 'num', p.from, zP);
      num(rr, 5, 'after', p.to, zP);
      dif(rr, 6, 'diff', p.from !== null && p.to !== null ? round2(p.to - p.from) : null, zP);
    });
    const last = first + entry.parkings.length - 1;
    const sumR = last + 1;
    const before = round2(entry.parkings.reduce((s, p) => s + (p.from || 0), 0));
    const after = round2(entry.parkings.reduce((s, p) => s + (p.to || 0), 0));
    text(sumR, 0, 'sumLabel', `合計 ${entry.parkings.length} 個`, { cs: 4 });
    num(sumR, 4, 'sumNum', before, zP, { f: sumFormula([`${cellAddr(first, 4)}:${cellAddr(last, 4)}`]) });
    num(sumR, 5, 'sumNum', after, zP, { f: sumFormula([`${cellAddr(first, 5)}:${cellAddr(last, 5)}`]) });
    dif(sumR, 6, 'sumDiff', round2(after - before), zP, { f: `${cellAddr(sumR, 5)}-${cellAddr(sumR, 4)}` });
    frames.push({ r1: headR, c1: 0, r2: headR, c2: 6 }, { r1: headR, c1: 0, r2: sumR, c2: 6 }, { r1: sumR, c1: 0, r2: sumR, c2: 6 });
  }

  for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = ROW_H;
  return { name: entry.name, title, cols, rows, cells, frames, styles: FLOOR_SHEET_STYLES, list: true };
}

/**
 * 由排程清單與各排程的異動紀錄組出全部分頁（新的在前）
 * @param {Array<{ job:object, changes:Array }>} details
 */
export function buildFloorAdjustSheets(details, { households, parkings, projectName = '' } = {}) {
  const entries = (details || [])
    .map(d => buildFloorAdjust(d.job, d.changes, { households, parkings }))
    .filter(Boolean)
    .sort((a, b) => b.at - a.at);
  nameFloorSheets(entries);
  return entries.map(e => buildFloorAdjustSheet(e, projectName));
}
