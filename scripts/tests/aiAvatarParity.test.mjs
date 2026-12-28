// 前後端登記一致：後端每個操作與頁面，前端都要有對應；反之亦然
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { createClient } from './helpers/loadClientModule.mjs';

const require = createRequire(new URL('../../functions/package.json', import.meta.url));
const { getRegistry, DOMAIN_IDS } = require('./aiAvatar/registry.js');
const registry = getRegistry();
const client = createClient();

test('每個前端執行的操作都有 prepare／execute；可復原的有 undo', { timeout: 60000 }, async () => {
  for (const domain of DOMAIN_IDS) {
    const ops = (await client.load(`src/aiAvatar/operations/${domain}.js`)).default;
    const expected = [...registry.operations.values()].filter(o => o.domain === domain && !o.server);
    assert.deepEqual(Object.keys(ops).sort(), expected.map(o => o.id).sort(), `${domain} 操作不一致`);
    for (const o of expected) {
      assert.equal(typeof ops[o.id].prepare, 'function', `${o.id} 缺 prepare`);
      assert.equal(typeof ops[o.id].execute, 'function', `${o.id} 缺 execute`);
      assert.ok(o.irreversible || typeof ops[o.id].undo === 'function', `${o.id} 沒有 undo，也沒有標示 irreversible`);
    }
  }
});

test('每個頁面都有路由，且路由名稱存在', async () => {
  const router = fs.readFileSync(new URL('../../src/router/index.js', import.meta.url), 'utf8');
  for (const domain of DOMAIN_IDS) {
    const pages = (await client.load(`src/aiAvatar/pages/${domain}.js`)).default;
    const expected = [...registry.pages.values()].filter(p => p.domain === domain);
    assert.deepEqual(Object.keys(pages).sort(), expected.map(p => p.id).sort(), `${domain} 頁面不一致`);
    for (const p of expected) {
      const to = pages[p.id]({ projectId: 'p1', params: Object.fromEntries(Object.keys(p.params || {}).map(k => [k, 'x'])) });
      assert.ok(to?.name && router.includes(`name: '${to.name}'`), `${p.id} 的路由 ${to?.name} 不存在`);
    }
  }
});

test('說明文件：每個領域都有', () => {
  for (const domain of DOMAIN_IDS) assert.ok(fs.existsSync(new URL(`../../functions/aiAvatar/knowledge/${domain}.md`, import.meta.url)), `缺少 knowledge/${domain}.md`);
});
