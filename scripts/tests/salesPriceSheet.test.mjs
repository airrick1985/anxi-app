/**
 * 下載銷控表：「價格表」版型模型、Excel／PDF 輸出，以及原版型格內文字縮放
 * 執行：node --test scripts/tests/salesPriceSheet.test.mjs
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  buildPriceSheet, fitPriceSheet, splitFloorBlocks, groupParkings, colName, cellAddr, sumFormula,
} from '../../src/utils/salesPriceSheet.js';
import { buildPriceSheetWorkbook } from '../../src/utils/salesPriceSheetExcel.js';
import { computeSalesSummary } from '../../src/utils/salesGridSummary.js';
import { fitCellLines, CELL_PAD } from '../../src/utils/salesGridLayout.js';

const require = createRequire(import.meta.url);
const { buildPriceSheetPdf, validatePriceSheetDoc } = require('../../functions/salesPriceSheetDocument.js');
const { buildSalesGridPdf } = require('../../functions/salesGridDocument.js');

/* ---------- 測試資料：6 棟 × 2~21F，部分樓層有露台，13 間店面，148 個車位 ---------- */
function sampleData() {
  const households = [];
  const B = ['A', 'B', 'C', 'D', 'E', 'F'];
  const statuses = ['未售', '未售', '簽約', '小訂', '未售', '補足', '保留'];
  for (let f = 21; f >= 2; f--) {
    B.forEach((b, j) => {
      if (f === 2 && j !== 2 && j !== 3) return;
      const area = [47.64, 52.13, 54.69, 54.67, 54.67, 55.52][j];
      const house = Math.round(area * (58 + (f - 3) * 0.4 + j * 0.2));
      let tArea = 0;
      if (f >= 18 && j >= 2) tArea = 3 + j * 0.4;
      if (f === 15 && j === 1) tArea = 0.57;
      if (f === 3 && j < 2) tArea = 24.67 - j * 9;
      if (f === 2) tArea = 4.64 - (j - 2);
      const terr = Math.round(tArea * 21.9);
      const status = statuses[(f * 3 + j) % statuses.length];
      households.push({
        unitId: `${b}-${f}F`, building: b, floor: String(f), layout: '3房',
        area_house_ping: area.toFixed(2), area_terrace_ping: tArea || '',
        price_list_house_total: house + terr + 200, price_list_house_only: house + 200, price_list_terrace: terr,
        price_floor_house_total: house + terr, price_floor_house_only: house, price_floor_terrace: terr,
        price_transaction_house: ['小訂', '補足', '簽約'].includes(status) ? house + terr - 30 : '',
        salesStatus_backend: status,
      });
    });
  }
  for (let i = 0; i < 13; i++) {
    const area = 20 + (i % 5) * 2.3;
    households.push({
      unitId: `店S${i + 1}`, building: 'S', floor: '1', layout: '店面', area_house_ping: area,
      price_list_house_total: Math.round(area * 110), price_floor_house_total: Math.round(area * 105.5),
      salesStatus_backend: i % 4 === 0 ? '簽約' : '未售',
    });
  }
  const parkings = [];
  const add = (floor, size, price, n) => {
    for (let i = 0; i < n; i++) parkings.push({ spotId: `${floor}-${size}-${price}-${i}`, floor, size, type: '', price_list: price + 20, price_floor: price });
  };
  add('B2', '275*600', 285, 2); add('B2', '250*550', 285, 25); add('B2', '250*600', 285, 2);
  add('B3', '275*600', 260, 2); add('B3', '250*550', 255, 28);
  add('B4', '250*550', 235, 28); add('B4', '250*600', 235, 2);
  add('B5', '250*550', 215, 30); add('B6', '250*550', 165, 28); add('B6', '230*550', 150, 1);
  const legendItems = [['未售', '#FFFFFF'], ['小訂', '#FFF59D'], ['補足', '#A5D6A7'], ['簽約', '#EF9A9A'], ['保留', '#90CAF9']]
    .map(([statusName, colorCode]) => ({ statusName, colorCode }));
  return { households, parkings, legendItems, statusColorMap: new Map(legendItems.map(l => [l.statusName, l.colorCode])) };
}

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;

/** 極簡公式計算：SUM(位址／範圍…)、a*b、a+b、IFERROR(a/b,0)；只支援本模型產生的寫法 */
function evalFormula(f, valueAt) {
  const colIdx = (name) => [...name].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  const parse = (a) => { const m = /^([A-Z]+)(\d+)$/.exec(a); return { c: colIdx(m[1]), r: Number(m[2]) - 1 }; };
  const ref = (a) => { const { r, c } = parse(a); return valueAt(r, c); };
  const sumArgs = (args) => args.split(',').reduce((s, part) => {
    if (!part.includes(':')) return s + ref(part);
    const [a, b] = part.split(':').map(parse);
    let t = 0;
    for (let r = a.r; r <= b.r; r++) for (let c = a.c; c <= b.c; c++) t += valueAt(r, c);
    return s + t;
  }, 0);
  const iferr = /^IFERROR\(([A-Z]+\d+)\/([A-Z]+\d+),0\)$/.exec(f);
  if (iferr) { const d = ref(iferr[2]); return d ? ref(iferr[1]) / d : 0; }
  const mul = /^([A-Z]+\d+)\*([A-Z]+\d+)$/.exec(f);
  if (mul) return ref(mul[1]) * ref(mul[2]);
  return f.split('+').reduce((s, term) => {
    const m = /^SUM\((.+)\)$/.exec(term);
    return s + (m ? sumArgs(m[1]) : ref(term));
  }, 0);
}

function valueMap(sheet) {
  const map = new Map(sheet.cells.map(c => [`${c.r}|${c.c}`, c]));
  return (r, c) => {
    const cell = map.get(`${r}|${c}`);
    return cell && typeof cell.v === 'number' ? cell.v : 0;
  };
}

/* ---------- 基本工具 ---------- */

test('欄名與位址', () => {
  assert.equal(colName(0), 'A');
  assert.equal(colName(25), 'Z');
  assert.equal(colName(26), 'AA');
  assert.equal(colName(27), 'AB');
  assert.equal(cellAddr(3, 2), 'C4');
});

test('加總公式超過 200 個引數會分段', () => {
  const addrs = Array.from({ length: 450 }, (_, i) => `A${i + 1}`);
  const f = sumFormula(addrs);
  assert.equal(f.split('+').length, 3);
  assert.equal(sumFormula(['A1', 'B2']), 'SUM(A1,B2)');
});

test('樓層分塊：有露台的樓層較高，切點讓各塊高度接近', () => {
  // 8 層各 5 列（40）＋ 12 層各 2 列（24）→ 兩塊時最高那塊要盡量矮
  const heights = [...Array(8).fill(5), ...Array(12).fill(2)];
  const two = splitFloorBlocks(heights, 2);
  assert.equal(two.length, 2);
  assert.deepEqual(two.flat(), heights.map((_, i) => i));
  const sizes = two.map(idx => idx.reduce((s, i) => s + heights[i], 0));
  assert.equal(Math.max(...sizes), 34); // 6 層×5＝30 → 剩 34；或 7 層×5＝35 → 取 34
  assert.equal(splitFloorBlocks(heights, 1).length, 1);
  assert.equal(splitFloorBlocks(heights, 3).length, 3);
  assert.equal(splitFloorBlocks([2, 2], 3).length, 2); // 塊數不超過樓層數
  assert.deepEqual(splitFloorBlocks([], 2), []);
});

/* ---------- 模型 ---------- */

test('統計數字與總銷統計同口徑（三種價格）', () => {
  const d = sampleData();
  for (const priceMode of ['list', 'floor', 'transaction']) {
    const sheet = buildPriceSheet({ projectName: '測試', ...d, priceMode });
    const s = computeSalesSummary({ households: d.households, parkings: d.parkings, priceDisplayMode: priceMode });
    assert.ok(near(sheet.summary.home.area, s.home.area), `${priceMode} 住家坪`);
    assert.ok(near(sheet.summary.home.total, s.home.total), `${priceMode} 住家總銷`);
    assert.ok(near(sheet.summary.store.area, s.store.area), `${priceMode} 店面坪`);
    assert.ok(near(sheet.summary.store.total, s.store.total), `${priceMode} 店面總銷`);
    assert.ok(near(sheet.summary.parking.total, s.parking.total), `${priceMode} 車位`);
    assert.ok(near(sheet.summary.terrace, s.terrace), `${priceMode} 露台`);
    assert.ok(near(sheet.summary.grandTotal, s.grandTotal), `${priceMode} 全案`);
  }
});

test('儲存格不重疊、不超出範圍，粗框在範圍內', () => {
  const d = sampleData();
  for (const blocks of [1, 2, 3]) {
    const sheet = buildPriceSheet({ projectName: '測試', ...d, priceMode: 'floor', blocks, showColor: true });
    assert.equal(sheet.blocks, blocks);
    const used = new Set();
    for (const cell of sheet.cells) {
      assert.ok(cell.r >= 0 && cell.c >= 0 && cell.r + cell.rs <= sheet.rows.length && cell.c + cell.cs <= sheet.cols.length, `超出範圍 ${JSON.stringify(cell)}`);
      for (let r = cell.r; r < cell.r + cell.rs; r++) {
        for (let c = cell.c; c < cell.c + cell.cs; c++) {
          const key = `${r}|${c}`;
          assert.ok(!used.has(key), `重疊 ${cellAddr(r, c)}（blocks=${blocks}）`);
          used.add(key);
        }
      }
    }
    for (const f of sheet.frames) {
      assert.ok(f.r1 <= f.r2 && f.c1 <= f.c2 && f.r2 < sheet.rows.length && f.c2 < sheet.cols.length);
    }
  }
});

test('每戶顯示坪數、單價、總價；露台另列；沒有戶的位置為灰格', () => {
  const d = sampleData();
  const sheet = buildPriceSheet({ projectName: '測試', ...d, priceMode: 'floor', blocks: 1 });
  const at = (r, c) => sheet.cells.find(x => x.r === r && x.c === c);
  assert.equal(sheet.title, '測試底價表');
  assert.equal(at(2, 1).t, 'A');
  assert.equal(at(3, 0).t, '21F');
  assert.equal(at(3, 0).rs, 5); // 21F 有露台 → 5 列
  const a21 = d.households.find(h => h.unitId === 'A-21F');
  assert.equal(at(3, 1).t, '47.64');
  assert.equal(at(3, 2).t, (a21.price_floor_house_only / 47.64).toFixed(2));
  assert.equal(at(4, 1).t, String(a21.price_floor_house_only));
  assert.equal(at(4, 1).cs, 2);
  assert.equal(at(5, 1).s, 'gray'); // A 棟 21F 沒有露台
  const c21 = d.households.find(h => h.unitId === 'C-21F');
  assert.equal(at(5, 5).t, '21F露台坪');
  assert.equal(at(6, 5).t, Number(c21.area_terrace_ping).toFixed(2));
  assert.equal(at(7, 5).t, String(c21.price_floor_terrace));
  // 2F 只有 C、D 兩戶 → A 棟 2F 為灰格
  const floor2 = sheet.cells.find(x => x.t === '2F');
  assert.equal(at(floor2.r, 1).s, 'gray');
  // 沒有狀態顏色時不帶 fill、沒有圖例
  assert.ok(sheet.cells.every(c => !c.fill));
  assert.ok(!sheet.cells.some(c => c.s === 'legend'));
});

test('狀態顏色：非白色狀態的戶別格上色並附圖例', () => {
  const d = sampleData();
  const sheet = buildPriceSheet({ projectName: '測試', ...d, priceMode: 'floor', blocks: 2, showColor: true });
  const signed = d.households.find(h => h.salesStatus_backend === '簽約' && h.layout !== '店面');
  const unsold = d.households.find(h => h.salesStatus_backend === '未售' && h.layout !== '店面');
  const totalCell = (h) => sheet.cells.find(c => c.s === 'total' && c.v === h.price_floor_house_only && c.t === String(h.price_floor_house_only)
    && (c.fill || '') === (h.salesStatus_backend === '簽約' ? '#EF9A9A' : ''));
  assert.ok(totalCell(signed), '簽約戶有底色');
  assert.ok(totalCell(unsold), '未售（白色）不上色');
  const legend = sheet.cells.filter(c => c.s === 'legend');
  assert.deepEqual(legend.map(c => c.t), ['未售', '小訂', '補足', '簽約', '保留']);
});

test('公式算出來的值等於模型的值（Excel 重算後與 PDF 一致）', () => {
  const d = sampleData();
  for (const [priceMode, blocks] of [['floor', 2], ['list', 3], ['transaction', 1]]) {
    const sheet = buildPriceSheet({ projectName: '測試', ...d, priceMode, blocks });
    const valueAt = valueMap(sheet);
    const formulas = sheet.cells.filter(c => c.f);
    assert.ok(formulas.length > 20);
    // 依相依順序：先小計／欄合計，再統計表
    for (const cell of formulas) {
      const got = evalFormula(cell.f, valueAt);
      assert.ok(Math.abs(got - cell.v) < 0.011, `${cellAddr(cell.r, cell.c)} =${cell.f} → ${got}，模型 ${cell.v}`);
    }
  }
});

test('每戶的坪數／單價／總價不帶公式，只有合計類帶', () => {
  const d = sampleData();
  const sheet = buildPriceSheet({ projectName: '測試', ...d, priceMode: 'floor' });
  const plain = ['area', 'unit', 'total', 'terrArea', 'terrUnit', 'terrTotal', 'storeArea', 'storeUnit', 'storeTotal', 'pkPrice'];
  assert.ok(sheet.cells.filter(c => plain.includes(c.s)).every(c => !c.f));
  assert.ok(sheet.cells.filter(c => ['sumArea', 'sumAvg', 'sumTotal', 'pkTotal'].includes(c.s) && c.t).every(c => c.f));
});

test('車位：同樓層、尺寸、價格併成一列', () => {
  const d = sampleData();
  const groups = groupParkings(d.parkings, d.households, 'floor');
  assert.equal(groups.length, 10);
  assert.equal(groups.reduce((s, g) => s + g.count, 0), 148);
  assert.deepEqual(groups.filter(g => g.floor === 'B3').map(g => [g.size, g.price, g.count]), [['275*600', 260, 2], ['250*550', 255, 28]]);
  assert.equal(groupParkings(d.parkings, d.households, 'list')[0].price, 305);
});

test('車位表與統計可關閉；沒有店面與車位時省略對應列', () => {
  const d = sampleData();
  const off = buildPriceSheet({ projectName: '測試', ...d, showParking: false, showSummary: false });
  assert.ok(!off.cells.some(c => c.s.startsWith('pk') || c.s.startsWith('sm')));
  const homes = d.households.filter(h => h.layout !== '店面');
  const plain = buildPriceSheet({ projectName: '測試', households: homes, parkings: [] });
  const labels = plain.cells.filter(c => c.s.startsWith('smLabel')).map(c => c.t);
  assert.deepEqual(labels, ['住家總售坪', '住家總銷', '住家均價', '露台價格', '全案總銷']);
  // 關掉車位表時，車位總銷仍計入統計（只是沒有公式可連）
  const noTable = buildPriceSheet({ projectName: '測試', ...d, showParking: false });
  const pk = noTable.cells.find(c => c.t === '車位總銷');
  const value = noTable.cells.find(c => c.r === pk.r && c.c === pk.c + 3);
  assert.ok(!value.f);
  assert.equal(value.t, `${Math.round(noTable.summary.parking.total)}萬`);
});

test('樓層無法解析或位置重複的戶列在下方，數字仍計入', () => {
  const d = sampleData();
  const odd = [
    { unitId: 'X-B1', building: 'X', floor: 'B1', layout: '2房', area_house_ping: 10, price_list_house_total: 500 },
    { unitId: 'A-21F-2', building: 'A', floor: '21', layout: '2房', area_house_ping: 20, price_list_house_total: 900 },
  ];
  const sheet = buildPriceSheet({ projectName: '測試', households: [...d.households, ...odd], parkings: [], priceMode: 'list' });
  assert.ok(sheet.cells.some(c => c.s === 'storeHead' && c.t === 'X-B1'));
  assert.ok(sheet.cells.some(c => c.s === 'storeHead' && c.t === 'A-21F-2'));
  const s = computeSalesSummary({ households: [...d.households, ...odd], parkings: [], priceDisplayMode: 'list' });
  assert.ok(near(sheet.summary.home.total, s.home.total));
  assert.ok(near(sheet.summary.home.area, s.home.area));
});

test('沒有資料也不會壞', () => {
  const sheet = buildPriceSheet({ projectName: '空', households: [], parkings: [] });
  assert.ok(sheet.cols.length >= 13);
  const page = fitPriceSheet(sheet, { paper: 'A4', orientation: 'landscape' });
  assert.ok(page.scale > 0);
});

test('縮放進一頁', () => {
  const d = sampleData();
  const sheet = buildPriceSheet({ projectName: '測試', ...d, blocks: 2 });
  for (const [paper, orientation] of [['A4', 'landscape'], ['A3', 'landscape'], ['A4', 'portrait']]) {
    const p = fitPriceSheet(sheet, { paper, orientation });
    assert.ok(p.x0 + p.width * p.scale <= p.paperW - 16 + 0.01);
    assert.ok(p.y0 + p.height * p.scale <= p.paperH - 16 + 0.01);
  }
});

/* ---------- Excel ---------- */

test('Excel：數值、公式、合併、單頁列印設定', async () => {
  const ExcelJS = require('exceljs');
  const d = sampleData();
  const sheet = buildPriceSheet({ projectName: '測試', ...d, priceMode: 'floor', blocks: 2, showColor: true });
  const wb = buildPriceSheetWorkbook(ExcelJS, sheet, { paper: 'A3', orientation: 'landscape' });
  const buffer = await wb.xlsx.writeBuffer();
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(buffer);
  const ws = back.worksheets[0];
  assert.equal(ws.name, '測試底價表');
  assert.equal(ws.getCell('A1').value, '測試底價表');
  assert.equal(ws.getCell('B4').value, 47.64);
  assert.equal(typeof ws.getCell('B5').value, 'number');
  const formulaCell = sheet.cells.find(c => c.s === 'sumTotal' && c.f);
  const v = ws.getCell(cellAddr(formulaCell.r, formulaCell.c)).value;
  assert.equal(v.formula, formulaCell.f);
  assert.equal(v.result, formulaCell.v);
  assert.equal(ws.pageSetup.paperSize, 8);
  assert.equal(ws.pageSetup.orientation, 'landscape');
  assert.equal(ws.pageSetup.fitToPage, true);
  assert.ok(ws.getCell('A4').isMerged);
  const signed = sheet.cells.find(c => c.fill === '#EF9A9A');
  assert.equal(ws.getCell(cellAddr(signed.r, signed.c)).fill.fgColor.argb, 'FFEF9A9A');
});

/* ---------- PDF ---------- */

function toPayload(sheet, page) {
  return JSON.parse(JSON.stringify({
    template: 'priceSheet', projectName: '測試', priceLabel: sheet.priceLabel,
    page: { paperW: page.paperW, paperH: page.paperH, scale: page.scale, x0: page.x0, y0: page.y0 },
    sheet: { cols: sheet.cols, rows: sheet.rows, styles: sheet.styles, frames: sheet.frames, cells: sheet.cells.map(({ r, c, rs, cs, s, t, fill }) => ({ r, c, rs, cs, s, t, fill })) },
  }));
}

test('PDF：產出單頁 PDF', async () => {
  const d = sampleData();
  const sheet = buildPriceSheet({ projectName: '測試', ...d, priceMode: 'floor', showColor: true });
  const buffer = await buildPriceSheetPdf(toPayload(sheet, fitPriceSheet(sheet)));
  assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
  assert.equal((buffer.toString('latin1').match(/\/Type \/Page\b/g) || []).length, 1);
});

test('PDF：不合格的資料會被擋下', () => {
  const d = sampleData();
  const sheet = buildPriceSheet({ projectName: '測試', ...d });
  const good = toPayload(sheet, fitPriceSheet(sheet));
  assert.doesNotThrow(() => validatePriceSheetDoc(good));
  assert.throws(() => validatePriceSheetDoc({ ...good, sheet: null }));
  assert.throws(() => validatePriceSheetDoc({ ...good, page: { ...good.page, scale: 0 } }));
  assert.throws(() => validatePriceSheetDoc({ ...good, sheet: { ...good.sheet, cells: [{ r: 0, c: 999, rs: 1, cs: 1 }] } }));
  assert.throws(() => validatePriceSheetDoc({ ...good, sheet: { ...good.sheet, cols: ['x'] } }));
});

/* ---------- 原版型：格內文字縮放 ---------- */

const plan = (scale) => ({
  scale, cellW: 120 * scale, cellH: 90 * scale,
  fonts: { unitName: 16 * scale, total: 16 * scale, sub: 12 * scale, sold: 14 * scale },
});

test('銷控網格：行數太多時縮字，整塊文字不超出格子', () => {
  const cell = {
    unitId: 'A1-21F', tags: [{ text: '保留戶' }], hasTerrace: true,
    lines: { total: '12,345', breakdown: '11,100+1,245', area: '123.45坪', unit: '100.0萬/坪' },
  };
  for (const scale of [1.5, 1, 0.6, 0.25]) {
    const p = plan(scale);
    const fit = fitCellLines(cell, p);
    const blockH = fit.lines.reduce((s, l) => s + l.lineH, 0);
    assert.ok(fit.topInset + blockH <= p.cellH - CELL_PAD * scale * 2 + 1e-6, `scale ${scale}`);
    assert.equal(fit.lines.length, 5);
    assert.ok(fit.lines[0].size < p.fonts.unitName); // 有縮
  }
});

test('銷控網格：放得下時字級不變；單行太寬只縮那一行', () => {
  const p = plan(1);
  const normal = fitCellLines({ unitId: 'A1-3F', tags: [], lines: { total: '1,234', area: '30.5坪', unit: '40.5萬/坪' } }, p);
  assert.deepEqual(normal.lines.map(l => l.size), [16, 16, 12, 12]);
  assert.equal(normal.topInset, 0);
  const wide = fitCellLines({ unitId: '特別長的戶別編號A棟一二三四', tags: [], lines: { total: '1,234' } }, p);
  assert.ok(wide.lines[0].size < 16);
  assert.equal(wide.lines[0].lineH, 20); // 行高不變
  assert.equal(wide.lines[1].size, 16);
});

test('銷控網格 PDF：露台拆分＋文字標籤的格子仍可產出', async () => {
  const p = plan(0.6);
  const doc = {
    projectName: '測試', titleSuffix: '', generatedAt: '', priceModeLabel: '底價',
    layout: { paperW: 841.89, paperH: 595.28, margin: 16, headerH: 30, legendH: 0, legendRowH: 16, floorHeaderW: 32, buildingHeaderH: 22, cellW: p.cellW, cellH: p.cellH, gapX: 7, gapY: 6, gridLeft: 16, gridTop: 46, scale: 0.6, fonts: { ...p.fonts, title: 13, meta: 9, header: 9, tag: 5.4, legend: 9 } },
    legend: [],
    pages: [{ pageNo: 1, totalPages: 1, buildings: ['A棟名稱很長很長'], floors: [21], cells: [{ unitId: 'A1-21F', bgColor: '#fff', hasTerrace: true, tags: [{ text: '保留戶', bgColor: '#1565C0', textColor: '#fff' }], lines: { total: '12,345', breakdown: '11,100+1,245', area: '123.45坪', unit: '100.0萬/坪' } }] }],
  };
  const buffer = await buildSalesGridPdf(doc);
  assert.equal(buffer.subarray(0, 5).toString(), '%PDF-');
});

/* ---------- 底價調整明細分頁 ---------- */

import {
  pickDoneJobs, buildFloorAdjust, nameFloorSheets, buildFloorAdjustSheet, buildFloorAdjustSheets, taipeiYmd,
} from '../../src/utils/floorPriceHistory.js';

const T = (iso) => Date.parse(iso); // 測試用時間（+08:00）
const historyFixture = () => {
  const households = [
    { unitId: 'A-21F', building: 'A', floor: '21', area_house_ping: '47.64', price_floor_terrace: '' },
    { unitId: 'A-20F', building: 'A', floor: '20', area_house_ping: '47.64' },
    { unitId: 'C-21F', building: 'C', floor: '21', area_house_ping: '27.00', price_floor_terrace: 123 },
    { unitId: 'B-3F', building: 'B', floor: '3', area_house_ping: '52.13' },
  ];
  const parkings = [{ spotId: 'B2-01', floor: 'B2', size: '250*550' }, { spotId: 'B3-07', floor: 'B3', size: '275*600' }];
  const jobs = [
    { id: 'j1', status: 'done', type: 'price', finishedAt: T('2026-11-09T10:00:30+08:00'), runAt: T('2026-11-09T10:00:00+08:00'), summary: '房屋 底價 +0.8萬/坪' },
    { id: 'j2', status: 'done', type: 'price', finishedAt: T('2026-11-16T10:00:20+08:00'), summary: '房屋 底價 +1萬/坪；車位 底價 +5萬' },
    { id: 'j3', status: 'reverted', type: 'price', finishedAt: T('2026-11-20T10:00:00+08:00'), summary: '已還原的' },
    { id: 'j4', status: 'pending', type: 'price', runAt: T('2026-12-20T10:00:00+08:00'), summary: '還沒執行' },
    { id: 'j5', status: 'done', type: 'price', finishedAt: T('2026-11-16T15:30:00+08:00'), summary: '房屋 表價 +1萬/坪' },
    { id: 'j6', status: 'done', type: 'excel', finishedAt: T('2026-11-16T23:30:00+08:00'), summary: 'Excel 排程：1 戶、2 個欄位' },
  ];
  const changes = {
    j1: [
      { kind: 'household', id: 'A-21F', fields: { price_floor_house_only: { from: 3096, to: 3134 }, price_floor_house_total: { from: 3096, to: 3134 } } },
      { kind: 'household', id: 'A-20F', fields: { price_floor_house_only: { from: 3110, to: 3148 }, price_floor_house_total: { from: 3110, to: 3148 } } },
      { kind: 'household', id: 'C-21F', fields: { price_floor_house_only: { from: 1792, to: 1817 }, price_floor_house_total: { from: 1915, to: 1940 } } },
    ],
    j2: [
      { kind: 'household', id: 'B-3F', fields: { price_floor_house_only: { from: 3044, to: 3096 }, price_list_house_only: { from: 3300, to: 3352 } } },
      { kind: 'parking', id: 'B3-07', fields: { price_floor: { from: 260, to: 265 }, price_list: { from: 280, to: 285 } } },
      { kind: 'parking', id: 'B2-01', fields: { price_floor: { from: 285, to: 290 } } },
    ],
    j5: [{ kind: 'household', id: 'A-21F', fields: { price_list_house_only: { from: 3300, to: 3348 }, price_list_house_total: { from: 3300, to: 3348 } } }],
    // Excel 排程：只記到含露台的總價與露台價
    j6: [{ kind: 'household', id: 'C-21F', fields: { price_floor_house_total: { from: 1940, to: 1990 }, price_floor_terrace: { from: 123, to: 130 } } }],
  };
  return { households, parkings, jobs, changes };
};

test('底價調整：只取已執行、未還原的排程，新的在前', () => {
  const { jobs } = historyFixture();
  assert.deepEqual(pickDoneJobs(jobs).map(j => j.id), ['j6', 'j5', 'j2', 'j1']);
  assert.deepEqual(pickDoneJobs(null), []);
});

test('底價調整：整理出調整前後，沒動到底價的排程不列', () => {
  const { households, parkings, jobs, changes } = historyFixture();
  const byId = Object.fromEntries(jobs.map(j => [j.id, j]));
  const a = buildFloorAdjust(byId.j1, changes.j1, { households, parkings });
  assert.deepEqual(a.houses.map(h => [h.id, h.building, h.floor, h.area, h.from, h.to]), [
    ['A-21F', 'A', '21', 47.64, 3096, 3134],
    ['A-20F', 'A', '20', 47.64, 3110, 3148],
    ['C-21F', 'C', '21', 27, 1792, 1817],
  ]);
  assert.equal(a.hasTerrace, false);
  assert.equal(a.parkings.length, 0);
  const b = buildFloorAdjust(byId.j2, changes.j2, { households, parkings });
  assert.deepEqual(b.parkings, [
    { id: 'B2-01', floor: 'B2', size: '250*550', from: 285, to: 290 },
    { id: 'B3-07', floor: 'B3', size: '275*600', from: 260, to: 265 },
  ]);
  assert.equal(buildFloorAdjust(byId.j5, changes.j5, { households, parkings }), null); // 只調表價
  // 只有含露台總價：房屋底價＝總價−露台，露台有變另列
  const c = buildFloorAdjust(byId.j6, changes.j6, { households, parkings });
  assert.deepEqual([c.houses[0].from, c.houses[0].to, c.houses[0].terrace], [1817, 1860, { from: 123, to: 130 }]);
  assert.equal(c.hasTerrace, true);
});

test('底價調整：分頁名 YYYYMMDD底價調整（台灣日期），同日較晚的加序號', () => {
  assert.equal(taipeiYmd(T('2026-11-16T23:30:00+08:00')), '20261116');
  assert.equal(taipeiYmd(Date.parse('2026-11-16T16:30:00Z')), '20261117'); // UTC 16:30 已是台灣隔天
  const entries = nameFloorSheets([{ at: T('2026-11-16T23:30:00+08:00') }, { at: T('2026-11-16T10:00:00+08:00') }, { at: T('2026-11-09T10:00:00+08:00') }]);
  assert.deepEqual(entries.map(e => e.name), ['20261116底價調整(2)', '20261116底價調整', '20261109底價調整']);
});

test('底價調整：分頁內容、合計公式與值一致', () => {
  const { households, parkings, jobs, changes } = historyFixture();
  const sheets = buildFloorAdjustSheets(jobs.filter(j => changes[j.id]).map(job => ({ job, changes: changes[job.id] })), { households, parkings, projectName: '測試' });
  assert.deepEqual(sheets.map(s => s.name), ['20261116底價調整(2)', '20261116底價調整', '20261109底價調整']);

  const s1 = sheets[2];
  const at = (r, c) => s1.cells.find(x => x.r === r && x.c === c);
  assert.equal(at(0, 0).t, '測試底價調整');
  assert.equal(at(1, 0).t, '執行時間：2026/11/09 10:00');
  assert.equal(at(2, 0).t, '調整內容：房屋 底價 +0.8萬/坪');
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(c => at(4, c).t), ['戶別', '棟別', '樓層', '坪數', '調整前底價', '調整後底價', '價差', '調整前單價', '調整後單價', '單價差']);
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(c => at(5, c).t), ['A-21F', 'A', '21', '47.64', '3096', '3134', '+38', '64.99', '65.79', '+0.80']);
  assert.equal(at(8, 0).t, '合計 3 戶');
  assert.deepEqual([3, 4, 5, 6].map(c => at(8, c).v), [122.28, 7998, 8099, 101]);
  assert.equal(at(8, 4).f, 'SUM(E6:E8)');
  const valueAt = valueMap(s1);
  for (const cell of s1.cells.filter(c => c.f)) {
    const f = cell.f.includes('-') && !cell.f.startsWith('IFERROR') ? null : cell.f;
    const got = f ? evalFormula(f, valueAt) : (() => { const [a, b] = cell.f.split('-'); return evalFormula(a, valueAt) - evalFormula(b, valueAt); })();
    assert.ok(Math.abs(got - cell.v) < 0.011, `${cellAddr(cell.r, cell.c)} =${cell.f} → ${got}，模型 ${cell.v}`);
  }

  // 有車位的那一頁：房屋表下方接車位表
  const s2 = sheets[1];
  const texts = s2.cells.map(c => c.t);
  for (const t of ['車位', '尺寸', 'B2-01', '250*550', '285', '290', '+5', '合計 2 個', '合計 1 戶']) assert.ok(texts.includes(t), `缺 ${t}`);
  // 露台有變的那一頁多三欄
  const s3 = sheets[0];
  assert.equal(s3.cols.length, 13);
  assert.ok(s3.cells.some(c => c.t === '露台調整後'));
  assert.equal(buildFloorAdjustSheet({ name: 'x', at: T('2026-11-09T10:00:00+08:00'), summary: '', houses: [], parkings: [{ id: 'P1', floor: 'B1', size: '', from: 100, to: 110 }], hasTerrace: false }, '測試').cells.some(c => c.t === '戶別'), false);
});

test('Excel：價格表後面接底價調整分頁', async () => {
  const ExcelJS = require('exceljs');
  const d = sampleData();
  const { households, parkings, jobs, changes } = historyFixture();
  const extraSheets = buildFloorAdjustSheets(jobs.filter(j => changes[j.id]).map(job => ({ job, changes: changes[job.id] })), { households, parkings, projectName: '測試' });
  const sheet = buildPriceSheet({ projectName: '測試', ...d, priceMode: 'floor' });
  const wb = buildPriceSheetWorkbook(ExcelJS, sheet, { extraSheets });
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(await wb.xlsx.writeBuffer());
  assert.deepEqual(back.worksheets.map(w => w.name), ['測試底價表', '20261116底價調整(2)', '20261116底價調整', '20261109底價調整']);
  const ws = back.getWorksheet('20261109底價調整');
  assert.equal(ws.getCell('A6').value, 'A-21F');
  assert.equal(ws.getCell('E6').value, 3096);
  assert.equal(ws.getCell('F6').value, 3134);
  assert.equal(ws.getCell('G6').value, 38);
  assert.equal(ws.getCell('G6').numFmt, '+0;-0;0');
  assert.deepEqual(ws.getCell('E9').value, { formula: 'SUM(E6:E8)', result: 7998 });
  assert.equal(ws.pageSetup.orientation, 'portrait');
  assert.equal(ws.pageSetup.fitToHeight, 0);
  // 沒有附加分頁時只有價格表
  const plain = buildPriceSheetWorkbook(ExcelJS, sheet, {});
  assert.equal(plain.worksheets.length, 1);
});
