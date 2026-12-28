// 工作台草稿抽成 commissionDraft 後結果不變：比對值由抽出前的 CommissionWorkbench.vue 函式產生
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createClient } from './helpers/loadClientModule.mjs';
import { runScenario } from './helpers/commissionDraftScenario.mjs';

test('請佣與獎金的送出內容、金額與抽出前相同', async () => {
  const expected = JSON.parse(fs.readFileSync(new URL('./fixtures/commissionDraft.json', import.meta.url), 'utf8'));
  const service = await createClient().load('src/services/finance/commissionDraft.js');
  assert.deepEqual(runScenario(service), expected);
});
