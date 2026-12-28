// AI 分身端到端：真正的前端 store ＋ 真正的後端 agent，共用同一個假資料庫；只有模型回覆是指定的。
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createClient } from './helpers/loadClientModule.mjs';

const require = createRequire(path.resolve(import.meta.dirname, '../../functions/package.json'));
const agent = require('./aiAvatar/agent');
const { say, use, dumpAvatar } = require('./tests/helpers/avatarHarness.cjs');
const { invalidateGlobalCache } = require('./salesAi/settings');

const P = 'p1';
const wire = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v))); // callable 只能傳 JSON
const until = async (check, label) => { for (let i = 0; i < 400; i++) { if (check()) return; await new Promise(r => setTimeout(r, 10)); } throw new Error(`等不到：${label}`); };

let app;
let client;
const queue = [];
const asked = [];
const get = p => client.store.get(p);
const grant = systems => client.store.set('userPermissions/u1', { permissions: { [P]: { projectName: '測試一', systems: ['AI 分身', ...systems] } } });

async function setup() {
  invalidateGlobalCache();
  client = createClient({
    'users/u1': { name: '小明', roles: [], activeSessionId: 's', password: 'pw' },
    'projects/p1': { name: '測試一' },
    'salesHouseholds/p1_A-1': { projectId: P, unitId: 'A-1', building: 'A', floor: 1, salesStatus_backend: '', price_list_house_total: 1000, price_floor_house_total: 900 },
    'salesParameters/s1': { projectId: P, type: '銷控狀態', statusName: '簽約' },
    'leads/l1': { projectId: P, name: '王先生', phone: '0912000001', status: '未聯絡', isDeleted: false, salesName: '小明' },
  }, {
    aiAvatarAgent: async (data, response) => wire(await agent.handleAgent({ data: wire(data), acceptsStreaming: !!response }, response, {
      db: client.db, callModel: async (_, req) => { asked.push(req.messages.at(-1)); return queue.shift() || say('完成'); },
    })),
  });
  grant(['銷控系統', '客資系統-櫃台']);
  app ||= await client.load('scripts/tests/helpers/avatarAppEntry.mjs');
  client.activate();
  queue.length = 0; asked.length = 0;
  return app.login({ key: 'u1', name: '小明', roles: [], permissions: { [P]: { projectName: '測試一', systems: ['AI 分身', '銷控系統', '客資系統-櫃台'] } } }, 's');
}
const propose = (operationId, items) => use(['propose_operation', { operationId, project: P, itemsJson: JSON.stringify(items) }]);
async function ask(store, text, ...replies) {
  queue.push(...replies);
  store.manualProjectId = P;
  assert.equal(await store.send(text), true, store.error);
  const card = store.messages.filter(m => m.type === 'proposal').at(-1);
  if (card) await until(() => !card.payload.ui.busy, '預覽卡');
  return card;
}
const detail = id => use(['get_operation_details', { operationIds: [id] }]);

test('後端操作：說話 → 預覽卡 → 在卡片上改值 → 確認寫入 → 左側更新 → 復原', { timeout: 60000 }, async () => {
  const store = await setup();
  let refreshed = 0;
  app.useAiContext(() => ({ projectId: P, page: '銷控系統' }), { refresh: () => { refreshed++; } });
  const card = await ask(store, 'A-1 改簽約，成交 950', detail('sales.update_unit'), propose('sales.update_unit', [{ unitId: 'A-1', salesStatus_backend: '簽約', price_transaction_house: 950 }]), say('請確認'));
  assert.ok(card, JSON.stringify(store.messages));
  assert.equal(card.payload.ui.error, '');
  assert.equal(get('salesHouseholds/p1_A-1').salesStatus_backend, '', '確認前不可寫入');
  const price = card.payload.ui.preview.rows[0].fields.find(f => f.key === 'price_transaction_house');
  price.after = 960;
  const r = await store.confirm(card);
  assert.equal(r.ok, true, r.message);
  assert.equal(card.payload.result.status, 'success', JSON.stringify(card.payload.result));
  assert.equal(get('salesHouseholds/p1_A-1').price_transaction_house, 960);
  assert.equal(get('salesHouseholds/p1_A-1').salesStatus_backend, '簽約');
  await until(() => refreshed === 1, '左側畫面更新');
  assert.equal((await store.confirm(card)).ok, false, '同一張卡不可執行兩次');

  await store.undo(card);
  assert.equal(card.payload.undone, true, card.payload.ui.error);
  assert.equal(get('salesHouseholds/p1_A-1').salesStatus_backend || '', '');
  await until(() => refreshed >= 2, '復原後更新');
});

test('前端操作＋第二道確認：密碼錯誤不執行，正確才寫入，重開對話仍看得到結果', { timeout: 60000 }, async () => {
  const store = await setup();
  const card = await ask(store, '刪掉王先生的名單', detail('leads.trash_lead'), propose('leads.trash_lead', [{ lead: 'l1' }]), say('請確認'));
  assert.equal(card.payload.ui.error, '');
  assert.equal(store.needsPassword(card.payload), true);
  assert.match((await store.confirm(card)).reason, /^password-/);
  assert.match((await store.confirm(card, { password: '亂打' })).reason, /^password-/);
  assert.equal(get('leads/l1').isDeleted, false);
  assert.equal((await store.confirm(card, { password: 'pw' })).ok, true);
  assert.equal(get('leads/l1').isDeleted, true);

  const id = store.threadId;
  store.newThread();
  await store.openThread(id);
  const again = store.messages.find(m => m.type === 'proposal');
  assert.equal(again.payload.status, 'done');
  assert.equal(again.payload.result.canUndo, true);
  await store.undo(again);
  assert.equal(get('leads/l1').isDeleted, false, again.payload.ui.error);
  assert.ok(!(await dumpAvatar(client.store)).includes('亂打'), '密碼不可留在任何紀錄');
});

test('預覽後權限被收回：確認時擋下，不寫入', { timeout: 60000 }, async () => {
  const store = await setup();
  const card = await ask(store, 'A-1 改簽約', detail('sales.update_unit'), propose('sales.update_unit', [{ unitId: 'A-1', salesStatus_backend: '簽約' }]), say('請確認'));
  grant([]);
  const r = await store.confirm(card);
  assert.equal(r.ok, false);
  assert.match(r.message, /權限/);
  assert.equal(get('salesHouseholds/p1_A-1').salesStatus_backend, '');
});

test('沒有權限的操作：模型硬要提案也不會出現預覽卡', { timeout: 60000 }, async () => {
  const store = await setup();
  const card = await ask(store, '停用小華的帳號', detail('admin.set_account_status'), propose('admin.set_account_status', [{ user: 'x', disabled: true }]), say('您沒有這個權限'));
  assert.equal(card, undefined);
  assert.ok(asked.some(m => JSON.stringify(m).includes('權限')));
});

test('預覽失敗：原因回給模型修正一次', { timeout: 60000 }, async () => {
  const store = await setup();
  queue.push(detail('leads.trash_lead'), propose('leads.trash_lead', [{ lead: '不存在' }]), say('請確認'), say('找不到這筆名單，請提供電話。'));
  store.manualProjectId = P;
  await store.send('刪掉名單');
  await until(() => store.messages.some(m => m.text === '找不到這筆名單，請提供電話。'), '自動修正回覆');
  assert.equal(store.messages.filter(m => m.role === 'user').length, 1, '系統的自動修正不顯示成使用者訊息');
});
