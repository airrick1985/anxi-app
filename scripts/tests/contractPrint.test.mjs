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
const { buildPrintValues, PRINT_FIELDS } = await load('src/utils/contractPrint/fields.js');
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
