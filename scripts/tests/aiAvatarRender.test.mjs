// AI 回覆的顯示：不可載入外部資源、不可執行程式、站外連結不可點擊
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

// jsdom 只要裝了 canvas 就會載入原生模組，本機未必有編譯；這裡用不到
const require = createRequire(import.meta.url);
require.cache[require.resolve('canvas')] = { exports: {} };
const { JSDOM } = require('jsdom');

globalThis.window = new JSDOM('<!DOCTYPE html>').window;
const { renderReply } = await import('../../src/aiAvatar/render.js');

test('夾帶的圖片、影音、SVG、樣式、程式一律移除', () => {
  const bad = [
    '![x](https://evil.example/?d=0912000001)', '<img src=https://evil.example/a.png>', '<img srcset="https://evil.example/a 1x">',
    '<svg><image href="https://evil.example/a"/></svg>', '<video poster="https://evil.example/a"></video>', '<audio src="https://evil.example/a">',
    '<div style="background:url(https://evil.example/a)">x</div>', '<style>@import "https://evil.example/a"</style>', '<link rel=stylesheet href="https://evil.example/a">',
    '<iframe src="https://evil.example"></iframe>', '<p onclick="fetch(1)" onmouseover="x()">hi</p>', '<table background="https://evil.example/a"><tr><td>1</td></tr></table>', '<script>1</script>', '<form action="https://evil.example"><input></form>',
  ];
  for (const text of bad) {
    const doc = new JSDOM(renderReply(text)).window.document;
    const attrs = [...doc.body.querySelectorAll('*')].flatMap(e => [...e.attributes].map(a => a.name));
    assert.deepEqual(attrs.filter(a => a !== 'align'), [], text);
    assert.equal(doc.body.querySelector('img,svg,video,audio,style,link,iframe,script,form,input,object,embed'), null, text);
  }
});

test('連結：站外顯示網址但不可點，站內可點', () => {
  assert.equal(renderReply('[看這裡](https://evil.example/?d=1)').includes('href'), false);
  assert.match(renderReply('[看這裡](https://evil.example/?d=1)'), /看這裡（https:\/\/evil\.example/);
  assert.equal(renderReply('[x](javascript:alert(1))').includes('href'), false);
  assert.equal(renderReply('[x](https://anxismart.com.evil.example/)').includes('href='), false);
  assert.match(renderReply('[銷控](https://anxismart.com/#/sales)'), /<a [^>]*href="https:\/\/anxismart\.com\/#\/sales"/);
});

test('一般 Markdown 正常顯示', () => {
  assert.match(renderReply('**重點**\n- 一\n- 二\n\n|A|B|\n|-|-|\n|1|2|'), /<strong>重點<\/strong>[\s\S]*<li>一<\/li>[\s\S]*<td>1<\/td>/);
});
