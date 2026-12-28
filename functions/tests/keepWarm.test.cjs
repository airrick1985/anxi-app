const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { warmUp, TARGETS } = require('../keepWarm');

test('每支函式只送一次 OPTIONS，不帶資料', async () => {
  const calls = [];
  const results = await warmUp({ projectId: 'demo', fetchImpl: async (url, options) => { calls.push({ url, options }); return { status: 204 }; } });
  assert.deepEqual(calls.map(c => c.url), TARGETS.map(name => `https://asia-east1-demo.cloudfunctions.net/${name}`));
  assert.ok(calls.every(c => c.options.method === 'OPTIONS' && c.options.body === undefined));
  assert.ok(results.every(r => r.ok));
});

test('其中一支失敗不影響其他支，也不會丟出錯誤', async () => {
  const results = await warmUp({
    projectId: 'demo', targets: ['a', 'b', 'c'],
    fetchImpl: async (url) => { if (url.endsWith('/a')) throw new Error('timeout'); return { status: url.endsWith('/b') ? 500 : 204 }; },
  });
  assert.deepEqual(results.map(r => r.ok), [false, false, true]);
});

test('暖機對象都是 onCall，且沒有改寫 region', () => {
  const source = fs.readFileSync(path.join(__dirname, '../index.js'), 'utf8');
  for (const name of TARGETS) {
    const line = source.match(new RegExp(`^exports\\.${name} = .*$`, 'm'))?.[0] || '';
    assert.match(line, /= onCall\(/, name);
  }
});
