// 合約套印：內建繁體字型（分片）輸出、底色、車位尺寸欄位
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '../..');
async function load(entry) {
  const { outputFiles } = await build({
    entryPoints: [path.join(root, entry)],
    bundle: true, write: false, format: 'esm', platform: 'browser', logLevel: 'silent',
    alias: { '@': path.join(root, 'src') },
    define: { 'import.meta.env.BASE_URL': '"/"' },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
}
const { WEB_FACES, parseSlices, slicesFor } = await load('src/utils/contractPrint/webFonts.js');
const { buildPdf } = await load('src/utils/contractPrint/pdfExport.js');
const { buildPrintValues, listCount, PRINT_FIELDS } = await load('src/utils/contractPrint/fields.js');
const { formatValue, toFixedDp } = await load('src/utils/contractPrint/cnNumber.js');
const { composePdf, remapObjects, structureChanged } = await load('src/utils/contractPrint/pages.js');
const { withDealParkings } = await load('src/utils/unitDocContext.js');
const { transactionTotalOf } = await load('src/composables/usePriceFormula.js');
const fontkit = (await import('@pdf-lib/fontkit')).default;
const { PDFDocument, PDFRawStream, decodePDFRawStream } = await import('pdf-lib');

const dirOf = face => path.join(root, 'public/fonts', face.dir);
const cssOf = face => readFileSync(path.join(dirOf(face), `${face.dir}.css`), 'utf8');
const partsOf = (face, text) => slicesFor(parseSlices(cssOf(face)), text)
  .map(s => new Uint8Array(readFileSync(path.join(dirOf(face), s.file))));

async function blank() {
  const doc = await PDFDocument.create();
  doc.addPage([200, 100]);
  return doc.save();
}
async function contentOf(bytes) {
  const doc = await PDFDocument.load(bytes);
  return doc.context.enumerateIndirectObjects()
    .filter(([, o]) => o instanceof PDFRawStream)
    .map(([, o]) => Buffer.from(decodePDFRawStream(o).decode()).toString('latin1')).join('\n');
}
const TO_PDF = { 1: [1, 0, 0, -1, 0, 100] };
const obj = over => ({ page: 1, x: 10, y: 50, size: 14, color: '#0000ff', text: '王小明', ...over });

test('內建字型：樣式表存在、字族名稱相符、分片檔都在', () => {
  for (const face of WEB_FACES) {
    const css = cssOf(face);
    assert.ok(css.includes(`font-family:'${face.css}'`), face.ps);
    const slices = parseSlices(css);
    assert.ok(slices.length > 50, face.ps);
    for (const s of slices) {
      assert.ok(existsSync(path.join(dirOf(face), s.file)), s.file);
      assert.ok(s.ranges.every(([a, b]) => a > 0 && b >= a), s.file);
    }
  }
});

test('內建字型：國字大寫、罕用字、英數混排都轉成向量，不用圖片', async () => {
  const text = '參仟伍佰拾萬元整 550.5㎡ 堃喆 A7-3F（一）';
  for (const face of WEB_FACES) {
    const { bytes, stats } = await buildPdf({
      fontkit, srcBytes: await blank(), toPdf: TO_PDF,
      objects: [obj({ text, font: face.ps })],
      fonts: { [face.ps]: { parts: partsOf(face, text), ps: face.ps } },
    });
    assert.deepEqual(stats, { text: 0, outline: 1, raster: 0, skipped: 0 }, face.ps);
    // 每個可見的字都要畫出外框（至少一個 moveTo）
    const moves = (await contentOf(bytes)).match(/ m\n/g).length;
    assert.ok(moves >= [...text.replace(/\s/g, '')].length, `${face.ps} ${moves}`);
  }
});

test('底色：畫在所有文字之前；沒有底色或沒有文字時不畫', async () => {
  const face = WEB_FACES[0];
  const box = { x: 10, y: 38, w: 42, h: 16 };
  const run = async objects => contentOf((await buildPdf({
    fontkit, srcBytes: await blank(), toPdf: TO_PDF, objects,
    fonts: { [face.ps]: { parts: partsOf(face, '王小明'), ps: face.ps } },
  })).bytes);
  const withBg = await run([obj({ font: face.ps }), obj({ x: 60, font: face.ps, bg: '#ffffff', box })]);
  assert.ok(withBg.includes('1 1 1 rg'));
  assert.ok(withBg.indexOf('1 1 1 rg') < withBg.indexOf('0 0 1 rg'));
  assert.ok(!(await run([obj({ font: face.ps })])).includes('1 1 1 rg'));
  assert.ok(!(await run([obj({ font: face.ps, text: ' ', bg: '#ffffff', box })])).includes('1 1 1 rg'));
});

test('車位尺寸：長、寬分成兩個欄位（公尺），各種寫法與多車位', () => {
  const keys = PRINT_FIELDS.filter(f => f.label.startsWith('車位尺寸')).map(f => f.key);
  assert.deepEqual(keys, ['parkLength', 'parkWidth']);
  const allParkings = [
    { spotId: 'B2-1', size: '250x550' }, { spotId: 'B2-2', size: '600＊275' }, { spotId: 'B2-3', size: '' },
  ];
  const unitData = { unitId: 'A1', 持有車位: allParkings.map(p => ({ spotId: p.spotId, price_transaction: 100 })) };
  const v = buildPrintValues({ unitData, allParkings, config: {} });
  assert.deepEqual(v.parkLength, ['5.5', '6', '']);
  assert.deepEqual(v.parkWidth, ['2.5', '2.75', '']);
});

test('成交車位以車位資料為準：總價含車位、過時快照與別戶車位不計、沒有成交價用表價', () => {
  const parkings = [
    { spotId: 'B2-152', buyerUnitId: 'A7-3F', status_backend: '簽約', size: '250x550', price_transaction: 300 },
    { spotId: 'B2-153', buyerUnitId: 'A7-3F', status_backend: '簽約', price_list: 260 },
    { spotId: 'B2-154', buyerUnitId: 'A7-5F', status_backend: '簽約', price_transaction: 280 },
    { spotId: 'B2-155', buyerUnitId: 'A7-3F', status_backend: '保留', price_transaction: 280 },
  ];
  const unit = { unitId: 'A7-3F', salesStatus_backend: '簽約', price_transaction_house: 3237, 持有車位: [{ spotId: 'B9-99', price_transaction: 999 }] };
  const out = withDealParkings(unit, parkings);
  assert.deepEqual(out.持有車位.map(p => [p.車位編號, p.車位成交價, p.車位尺寸]), [['B2-152', 300, '250x550'], ['B2-153', 260, '標準']]);
  assert.equal(transactionTotalOf(out), 3797);
  assert.equal(unit.持有車位.length, 1);   // 不改動原始資料
  assert.equal(withDealParkings(null, parkings), null);
});

test('小數位數：數字、千分位、國字都可選 0～4 位；沒指定時維持原本結果', () => {
  const f = (v, fmt, dp, field) => formatValue(v, { fmt, ...(dp == null ? {} : { dp }) }, field);
  assert.equal(f(8, 'cnum', 2), '捌點零零');
  assert.deepEqual([0, 1, 2, 3, 4].map(d => f('8.00', 'number', d)), ['8', '8.0', '8.00', '8.000', '8.0000']);
  assert.deepEqual([0, 1, 2, 3, 4].map(d => f(12.3456, 'cnum', d)),
    ['壹拾貳', '壹拾貳點參', '壹拾貳點參伍', '壹拾貳點參肆陸', '壹拾貳點參肆伍陸']);
  assert.equal(f(1234.5, 'comma', 3), '1,234.500');
  assert.equal(f(8, 'cnumLower', 2), '八點〇〇');
  assert.equal(f(-0.5, 'cnumLower', 1), '負〇點五');
  assert.equal(f(9.996, 'cnum', 2), '壹拾點零零'); // 進位到整數
  // 沒指定：國字照原值、國字小寫只取整數、數字沿用欄位預設
  assert.equal(f(8, 'cnum', null, { dp: 2 }), '捌');
  assert.equal(f(107.52, 'cnum', null, { dp: 2 }), '壹佰零柒點伍貳');
  assert.equal(f(12.7, 'cnumLower', null), '十二');
  assert.equal(f(8, 'number', null, { dp: 2 }), '8.00');
  assert.equal(f(8.5, 'number', null), '8.5');
  // 其他格式不受影響
  assert.equal(f(35370000, 'cmoney', 2), '參仟伍佰參拾柒萬元整');
  assert.equal(f('', 'cnum', 2), '');
  assert.deepEqual([toFixedDp(1.005, 2), toFixedDp(8.135, 2), toFixedDp(-0.001, 2), toFixedDp(35370000, 0)], ['1.01', '8.14', '0.00', '35370000']);
});

// 用頁寬辨識是哪一頁
async function pagesPdf(widths) {
  const doc = await PDFDocument.create();
  for (const w of widths) doc.addPage([w, 100]);
  return doc.save();
}
const widthsOf = async bytes => (await PDFDocument.load(bytes)).getPages().map(p => p.getWidth());

test('頁面重組：插入、複製、空白頁、排序後，頁面順序與欄位頁碼都正確', async () => {
  const doc = await pagesPdf([101, 102, 103]);
  const other = await pagesPdf([201, 202]);
  const objects = [
    { id: 'a', page: 1, group: 'g', text: '1' }, { id: 'b', page: 1, group: 'g', text: '2' },
    { id: 'c', page: 2, text: '3' }, { id: 'd', page: 3, text: '4' },
  ];
  const entries = [
    { src: 'doc', n: 3, origin: 3 }, // 移到最前面
    { src: 'x', n: 2, objects: [{ id: 'z', page: 2, text: 'Z', bind: { field: 'parkNo', index: 2 } }] },
    { src: 'doc', n: 1, origin: 1 },
    { src: 'doc', n: 1, objects: objects.filter(o => o.page === 1) }, // 複製第 1 頁
    { blank: { w: 301, h: 100 } },
    { src: 'x', n: 1, detect: true },
    { src: 'doc', n: 2, origin: 2, removed: true },
  ];
  assert.deepEqual(await widthsOf(await composePdf(entries, { doc, x: other })), [103, 202, 101, 101, 301, 201, 102]);
  const r = remapObjects(entries, objects);
  assert.deepEqual(r.removedPages, [7]);
  assert.deepEqual(r.detectPages, [6]);
  const at = n => r.objects.filter(o => o.page === n);
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7].map(n => at(n).map(o => o.text).join('')), ['4', 'Z', '12', '12', '', '', '3']);
  assert.deepEqual(at(3).map(o => o.id), ['a', 'b']); // 原本的物件編號不變
  assert.equal(new Set(r.objects.map(o => o.id)).size, r.objects.length); // 編號不重複
  assert.ok(at(4)[0].group && at(4)[0].group === at(4)[1].group && at(4)[0].group !== 'g'); // 複製頁自成一組
  assert.deepEqual(at(2)[0].bind, { field: 'parkNo', index: 2 });
  assert.equal(objects[2].page, 2); // 不改動原物件
});

test('頁面重組：只選部分頁建立範本；沒有換順序時不重組', async () => {
  const doc = await pagesPdf([101, 102, 103, 104]);
  const picked = [2, 4].map(n => ({ src: 'pdf', n, origin: n }));
  assert.deepEqual(await widthsOf(await composePdf(picked, { pdf: doc })), [102, 104]);
  assert.deepEqual(remapObjects(picked, [{ id: 'a', page: 1 }, { id: 'b', page: 4 }]).objects, [{ id: 'b', page: 2 }]);
  const same = [1, 2].map(n => ({ src: 'doc', n, origin: n, removed: n === 2 }));
  assert.equal(structureChanged(same, 2), false);
  assert.equal(structureChanged([...same].reverse(), 2), true);
  assert.equal(structureChanged([...same, { blank: {} }], 2), true);
});

test('車位筆數：依本戶成交車位數，沒有車位為 0', () => {
  const unitData = { unitId: 'A', salesStatus_backend: '簽約' };
  const lot = (id, over) => ({ spotId: id, buyerUnitId: 'A', status_backend: '簽約', ...over });
  const values = buildPrintValues({ unitData, allParkings: [lot('B1-1'), lot('B1-2'), lot('B1-3', { buyerUnitId: 'B' })] });
  assert.equal(listCount(values, 'park'), 2);
  assert.deepEqual(values.parkNo, ['1', '2']);
  assert.equal(listCount(buildPrintValues({ unitData, allParkings: [] }), 'park'), 0);
});
