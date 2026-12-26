// 合約製作「圖面」：更換圖檔（id 與各戶設定不變）、同名比對、頁碼範圍檢查
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

const root = path.resolve(import.meta.dirname, '../..');
const { outputFiles } = await build({
  entryPoints: [path.join(root, 'src/utils/contractDrawings.js')],
  bundle: true, write: false, format: 'esm', platform: 'browser', packages: 'external', logLevel: 'silent',
  alias: { '@': path.join(root, 'src') },
});
const {
  buildDrawingImage, replaceDrawingFile, pageRangeHasPages, findSameNameDrawing, findDrawingForFile,
  resolveDrawingItems, collectDrawingPaths,
} = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`);
const { parsePageRange } = createRequire(import.meta.url)('../../functions/contractDocument.js');

const prepared = (name, over = {}) => ({
  name, kind: 'image', blob: { size: 10 }, width: 100, height: 50, pageCount: 0, ...over,
});
const uploaded = id => ({ id, path: `p/${id}`, url: `u/${id}`, previewPath: `p/${id}_preview`, previewUrl: `u/${id}_preview` });

test('更換圖檔：id、名稱、預設勾選、旋轉不變，檔案欄位全換，各戶設定仍對得上', () => {
  const img = buildDrawingImage(prepared('平面圖'), uploaded('a'));
  Object.assign(img, { name: '1F 平面', defaultSelected: false, rotation: 90 });
  const page = { id: 'pg', type: 'contractDrawings', options: { images: [img] } };
  const overrides = { a: { selected: true, rotation: 180 } };

  replaceDrawingFile(img, prepared('平面圖v2', { width: 300, height: 400 }), uploaded('b'));

  assert.equal(img.id, 'a');
  assert.equal(img.name, '1F 平面');
  assert.equal(img.fileName, '平面圖v2');
  assert.equal(img.defaultSelected, false);
  assert.equal(img.rotation, 90);
  assert.deepEqual([img.width, img.height], [300, 400]);
  assert.deepEqual([...collectDrawingPaths({ pages: [page] })], ['p/b', 'p/b_preview']);
  const [item] = resolveDrawingItems(page, overrides);
  assert.equal(item.selected, true);
  assert.equal(item.rotation, 180);
  assert.equal(item.path, 'p/b');
});

test('更換後頁碼：新檔仍有該頁就保留，沒有或改成圖片就清掉；各戶頁碼失效時標記', () => {
  const pdf = n => prepared('配置', { kind: 'pdf', pageCount: n });
  const img = buildDrawingImage(pdf(9), uploaded('a'));
  const page = { id: 'pg', type: 'contractDrawings', options: { images: [img] } };
  img.pageRange = '3-5';
  replaceDrawingFile(img, pdf(4), uploaded('b'));
  assert.equal(img.pageRange, '3-5');
  assert.equal(resolveDrawingItems(page, { a: { pageRange: '8' } })[0].pageRangeInvalid, true);
  assert.equal(resolveDrawingItems(page, { a: { pageRange: '2' } })[0].pageRangeInvalid, false);
  replaceDrawingFile(img, pdf(2), uploaded('c'));
  assert.equal(img.pageRange, null);
  img.pageRange = '1';
  replaceDrawingFile(img, prepared('配置'), uploaded('d'));
  assert.equal(img.pageRange, null);
  assert.equal(resolveDrawingItems(page, { a: { pageRange: '8' } })[0].pageRangeInvalid, false);
});

test('頁碼範圍判斷與後端 parsePageRange 一致', () => {
  for (const text of [null, '', ' ', '1', '0', '4', '1-3', '2~9', '5-9', '3-1', '1-', 'abc', ',', '9,2', '1，3', ' 2 - 3 ', '0-1', '0-0']) {
    assert.equal(pageRangeHasPages(text, 3), parsePageRange(text, 3).length > 0, `範圍「${text}」`);
  }
});

test('同名比對：先來源檔名再圖面名稱，不分大小寫與 Unicode 組字，已配對的不重複', () => {
  const images = [
    { id: '1', name: 'B', fileName: 'x' },
    { id: '2', name: '改過的名稱', fileName: 'b' },
    { id: '3', name: 'Café' },              // 舊資料沒有 fileName
    { id: '4', name: '總圖-1', fileName: '總圖-1' },
  ];
  assert.equal(findSameNameDrawing(images, 'B').id, '2');
  assert.equal(findSameNameDrawing(images, 'b', new Set(['2'])).id, '1');
  assert.equal(findSameNameDrawing(images, 'b', new Set(['1', '2'])), null);
  assert.equal(findSameNameDrawing(images, 'CAFE\u0301').id, '3');
  assert.equal(findSameNameDrawing(images, ''), null);
  assert.equal(findDrawingForFile(images, { name: 'B.PDF' }).id, '2');
  assert.equal(findDrawingForFile(images, { name: '總圖.tif' }).id, '4');
  assert.equal(findDrawingForFile(images, { name: '總圖.pdf' }), null);
});
