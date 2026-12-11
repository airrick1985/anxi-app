// 合約製作「圖面」頁：圖檔依頁面順序插入 PDF（合約附圖仍接在最後）
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { mergeAttachments, buildContractPdf, collectDrawingFiles } = require('../../functions/contractDocument.js');
const { PDFDocument } = require('../../functions/node_modules/pdf-lib');

const A4 = [595.28, 841.89];
const A3 = [841.89, 1190.55];
const LETTER = [612, 792];

function crc32(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function makePng(w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 2;   // RGB
  const raw = Buffer.alloc((w * 3 + 1) * h, 0x80);
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;   // 每列 filter 0
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

async function makePdf(sizes) {
  const doc = await PDFDocument.create();
  // 空白頁沒有內容串流，pdf-lib 無法嵌入：畫個框
  sizes.forEach(size => doc.addPage(size).drawRectangle({ x: 10, y: 10, width: 50, height: 50, borderWidth: 2 }));
  return Buffer.from(await doc.save());
}

async function pageSizes(buffer) {
  const doc = await PDFDocument.load(buffer);
  return doc.getPages().map(p => `${Math.round(p.getWidth())}x${Math.round(p.getHeight())}r${p.getRotation().angle}`);
}

const LETTER_KEY = '612x792r0';
const A4_LAND = '842x595r0';
const A4_PORT = '595x842r0';
const A3_PORT = '842x1191r0';

test('圖面插在指定位置，同一位置照順序；合約附圖接在最後', async () => {
  const base = await makePdf([LETTER, LETTER, LETTER]);
  const out = await mergeAttachments(base, [
    { kind: 'image', fileName: '橫圖', buffer: makePng(200, 100), paperSize: 'A4', insertAt: 1 },
    { kind: 'pdf', fileName: 'A3 圖', buffer: await makePdf([A3]), paperSize: 'A3', insertAt: 1 },
    { kind: 'image', fileName: '直圖', buffer: makePng(100, 200), paperSize: 'A4', insertAt: 3, rotation: 90 },
    { fileName: 'legacy.pdf', mimeType: 'application/pdf', buffer: await makePdf([A4, A4]) },
  ]);
  assert.deepEqual(await pageSizes(out), [
    LETTER_KEY, A4_LAND, A3_PORT, LETTER_KEY, LETTER_KEY, '595x842r90', A4_PORT, A4_PORT,
  ]);
});

test('插入位置亂序傳入時仍依位置排列', async () => {
  const base = await makePdf([LETTER, LETTER]);
  const out = await mergeAttachments(base, [
    { kind: 'image', fileName: '後', buffer: makePng(100, 200), paperSize: 'A4', insertAt: 2 },
    { kind: 'image', fileName: '前', buffer: makePng(200, 100), paperSize: 'A4', insertAt: 0 },
  ]);
  assert.deepEqual(await pageSizes(out), [A4_LAND, LETTER_KEY, LETTER_KEY, A4_PORT]);
});

test('kind 優先於檔名：名稱以 .pdf 結尾的圖片仍當圖片嵌入', async () => {
  const base = await makePdf([LETTER]);
  const out = await mergeAttachments(base, [
    { kind: 'image', fileName: '平面圖.pdf', buffer: makePng(200, 100), paperSize: 'A4', insertAt: 1 },
  ]);
  assert.deepEqual(await pageSizes(out), [LETTER_KEY, A4_LAND]);
});

test('PDF 圖面依頁碼範圍取頁', async () => {
  const base = await makePdf([LETTER]);
  const out = await mergeAttachments(base, [
    { kind: 'pdf', fileName: '三頁', buffer: await makePdf([A4, A3, A4]), paperSize: 'A3', pageRange: '2-3', insertAt: 0 },
  ]);
  // 第 3 頁是 A4，放在 A3 紙上不放大（紙張照圖面頁設定）
  assert.deepEqual(await pageSizes(out), [A3_PORT, A3_PORT, LETTER_KEY]);
});

const notesPage = id => ({
  id, type: 'contractNotes', paper: { size: 'Letter', orientation: 'portrait' },
  data: { notes: [{ content: 'test', fontSize: 10 }] },
});

test('buildContractPdf：圖面出現在頁面順序中的位置，重複頁數整組複製', async () => {
  const pages = [
    notesPage('n1'),
    { id: 'd1', type: 'contractDrawings', paper: { size: 'A4' }, pageCopies: 2, data: {} },
    notesPage('n2'),
    { id: 'd2', type: 'contractDrawings', paper: { size: 'A4' }, data: {} },
  ];
  const out = await buildContractPdf({ pages }, [], {
    d1: [{ kind: 'image', fileName: 'a', buffer: makePng(200, 100), paperSize: 'A4' }],
    d2: [{ kind: 'image', fileName: 'b', buffer: makePng(100, 200), paperSize: 'A4' }],
  });
  assert.deepEqual(await pageSizes(out), [LETTER_KEY, A4_LAND, A4_LAND, LETTER_KEY, A4_PORT]);
});

test('buildContractPdf：只有圖面頁（列印單張）也能產出', async () => {
  const pages = [{ id: 'd1', type: 'contractDrawings', paper: { size: 'A4' }, data: {} }];
  const out = await buildContractPdf({ pages }, [], {
    d1: [{ kind: 'image', fileName: 'a', buffer: makePng(200, 100), paperSize: 'A4' }],
  });
  assert.deepEqual(await pageSizes(out), [A4_LAND]);
});

test('collectDrawingFiles：只取本建案路徑，失敗的記入 warnings，類型依儲存檔副檔名', async () => {
  const store = {
    'contractDocDrawings/p1/a.png': makePng(20, 10),
    'contractDocDrawings/p1/b.pdf': await makePdf([A4]),
    'contractDocDrawings/p2/x.png': makePng(20, 10),
  };
  const asked = [];
  const download = async (path) => {
    asked.push(path);
    if (!store[path]) throw new Error('not found');
    return store[path];
  };
  const pages = [
    { id: 'n1', type: 'contractNotes', data: {} },
    {
      id: 'd1', type: 'contractDrawings', paper: { size: 'A3' },
      data: { selection: [
        { fileId: 'a', fileName: '平面圖.pdf', path: 'contractDocDrawings/p1/a.png', rotation: 90 },
        { fileId: 'b', fileName: '設備表', path: 'contractDocDrawings/p1/b.pdf', pageRange: '1' },
        { fileId: 'x', fileName: '別案的圖', path: 'contractDocDrawings/p2/x.png' },
        { fileId: 'y', fileName: '跳脫', path: 'contractDocDrawings/p1/../p2/x.png' },
        { fileId: 'z', fileName: '已刪除', path: 'contractDocDrawings/p1/z.png' },
      ] },
    },
    { id: 'd2', type: 'contractDrawings', data: { selection: [] } },
  ];
  const { filesByPage, warnings } = await collectDrawingFiles(pages, 'p1', download);
  assert.deepEqual(Object.keys(filesByPage), ['d1']);
  assert.deepEqual(filesByPage.d1.map(f => [f.fileId, f.kind, f.paperSize, f.rotation, f.pageRange]), [
    ['a', 'image', 'A3', 90, null],
    ['b', 'pdf', 'A3', 0, '1'],
  ]);
  assert.deepEqual(warnings, ['別案的圖', '跳脫', '已刪除']);
  assert.ok(!asked.some(p => p.includes('p2')), '不可向 Storage 要別的建案的檔案');
});
