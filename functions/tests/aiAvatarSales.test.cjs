// AI 分身：銷控與報價的查詢權限、修改戶別的預覽／寫入／復原
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHarness } = require('./helpers/avatarHarness.cjs');
const agent = require('../aiAvatar/agent');
const sales = require('../aiAvatar/domains/sales');

const AVATAR = 'AI 分身';
const unit = (unitId, extra = {}) => ({
  projectId: 'p1', unitId, building: unitId[0], floor: unitId.split('-')[1], layout: '三房', area_house_ping: 30,
  salesStatus_backend: '', price_list_house_only: 1000, price_list_house_total: 1000, price_floor_house_only: 900, price_floor_house_total: 900, ...extra,
});

const harness = () => createHarness({
  domains: [sales],
  seed: {
    'salesHouseholds/p1_A-3': unit('A-3'),
    'salesHouseholds/p1_A-4': unit('A-4'),
    'salesHouseholds/p1_B-3': unit('B-3', { salesStatus_backend: '簽約', buyerName: '王一', price_transaction_house: 980 }),
    'salesParkings/x1': { projectId: 'p1', spotId: 'B1-1', price_list: 150, price_floor: 120, buyerUnitId: null, status_backend: '' },
    'salesParameters/s1': { projectId: 'p1', type: '銷控狀態', statusName: '簽約' },
    'cancelledPurchases/c1': { projectId: 'p1', unitId: 'A-9', buyerName: '李二', cancelReasons: ['個人因素'], cancellationDate: '2026-12-01' },
    'scheduledUpdates/j1': { projectId: 'p1', status: 'pending', type: 'price', config: {}, runAt: 1800000000000 },
    'projects/p1/quoteApprovalRequests/q1': { unitIds: ['A-3'] },
    'quoteRemarks/p1': { content: '<p>備註</p>' },
    'salesDrawings/d1': { projectId: 'p1', name: '一樓' },
    'subscriptions/sub1': { projectName: '測試一', cycles: [] },
  },
})
  .user('sales', { permissions: { p1: [AVATAR, '銷控系統'] } })
  .user('quote', { permissions: { p1: [AVATAR, '報價系統'] } })
  .user('other', { permissions: { p1: [AVATAR, '驗屋系統'] } })
  .user('boss', { roles: ['超級管理員'], permissions: { p1: [AVATAR] } });
const P = { projectId: 'p1' };

const CONTROL_TOOLS = ['sales_images', 'sales_units', 'sales_parkings', 'sales_summary', 'sales_status_changes', 'sales_cancelled_records', 'sales_scheduled_updates', 'sales_quote_approvals', 'sales_quote_settings', 'sales_drawings'];

test('查詢工具：銷控人員可查，其他人被擋', async () => {
  const h = harness();
  for (const name of [...CONTROL_TOOLS, 'sales_quote_units']) {
    const args = name === 'sales_status_changes' ? { from: '2026-12-01' } : {};
    const r = await h.tool('sales', name, args, P);
    assert.ok(!r.error, `${name}：${r.error}`);
    assert.match((await h.tool('other', name, args, P)).error, /沒有/, name);
  }
  assert.equal((await h.tool('sales', 'sales_units', { status: '可售' }, P)).all.length, 2);
  assert.equal((await h.tool('sales', 'sales_parkings', { available: true }, P)).all[0].車位編號, 'B1-1');
});

test('報價系統只看得到可報價戶別；報價單紀錄限超級管理員', async () => {
  const h = harness();
  const rows = (await h.tool('quote', 'sales_quote_units', {}, P)).all;
  assert.equal(rows.length, 3);
  assert.ok(!JSON.stringify(rows).includes('底價'));
  assert.match((await h.tool('quote', 'sales_units', {}, P)).error, /沒有/);
  assert.ok(!(await h.tool('boss', 'sales_quote_records', {}, P)).error);
  assert.match((await h.tool('sales', 'sales_quote_records', {}, P)).error, /沒有/);
});

async function propose(h, items) {
  const r = await h.propose('sales', 'sales.update_unit', items, P);
  assert.ok(r.proposal, JSON.stringify(r));
  return r;
}
const run = async (h, fn, r, extra = {}) => agent[fn](await h.context('sales', P), { proposalId: r.proposal.proposalId || r.proposal.id, ...extra });
const get = (h, id) => h.store.get(`salesHouseholds/p1_${id}`);

test('批次改價：百分比與每坪加價 → 寫入 → 復原', async () => {
  const h = harness();
  const r = await propose(h, [{ unitId: 'A-3', listPercent: 3 }, { unitId: 'A-4', listPerPing: 1 }]);
  const { preview: { rows } } = await run(h, 'handlePrepare', r);
  const done = await run(h, 'handleRun', r, { rows, password: 'pw' });
  assert.equal(done.status, 'success', JSON.stringify(done));
  assert.equal(get(h, 'A-3').price_list_house_only, 1030);
  assert.equal(get(h, 'A-3').price_list_house_total, 1030);
  assert.equal(get(h, 'A-4').price_list_house_only, 1030);
  await run(h, 'handleUndo', r);
  assert.equal(get(h, 'A-3').price_list_house_only, 1000);
  assert.equal(get(h, 'A-4').price_list_house_total, 1000);
});

test('預覽之後被別人改過：不覆蓋', async () => {
  const h = harness();
  const r = await propose(h, [{ unitId: 'A-3', listDelta: 10 }]);
  const { preview: { rows } } = await run(h, 'handlePrepare', r);
  get(h, 'A-3').price_list_house_only = 1234;
  const done = await run(h, 'handleRun', r, { rows, password: 'pw' });
  assert.equal(get(h, 'A-3').price_list_house_only, 1234);
  assert.match(JSON.stringify(done), /已被其他人修改/);
});

test('沒有銷控權限不能提出修改', async () => {
  const h = harness();
  const r = await h.propose('quote', 'sales.update_unit', [{ unitId: 'A-3', listDelta: 10 }], P);
  assert.ok(!r.proposal);
});

test('改狀態＋配車位：寫入異動紀錄與車位，復原', async () => {
  const h = harness();
  h.store.set('salesPersonnel/e1', { projectId: 'p1', name: '小明' });
  const r = await propose(h, [{ unitId: 'A-3', salesStatus_backend: '簽約', salesperson: ['小明'], buyerName: '張三', price_transaction_house: 990, assignParkings: [{ spotId: 'B1-1', price: '140' }] }]);
  const { preview: { rows } } = await run(h, 'handlePrepare', r);
  const done = await run(h, 'handleRun', r, { rows, password: 'pw' });
  assert.equal(done.status, 'success', JSON.stringify(done));
  assert.equal(get(h, 'A-3').salesStatus_backend, '簽約');
  assert.equal(h.store.get('salesParkings/x1').buyerUnitId, 'A-3');
  await run(h, 'handleUndo', r);
  assert.equal(get(h, 'A-3').salesStatus_backend, '');
  assert.ok(!h.store.get('salesParkings/x1').buyerUnitId);
});

test('Excel 上傳欄位：面積與匯款帳戶可改、露臺價連動、復原', async () => {
  const h = harness();
  const r = await propose(h, [{ unitId: 'A-3', area_main_ping: 20, houseBankAccount: '0012' }]);
  const { preview: { rows } } = await run(h, 'handlePrepare', r);
  const done = await run(h, 'handleRun', r, { rows, password: 'pw' });
  assert.equal(done.status, 'success', JSON.stringify(done));
  assert.equal(get(h, 'A-3').area_main_ping, 20);
  assert.equal(get(h, 'A-3').houseBankAccount, '0012');
  assert.equal(get(h, 'A-3').price_list_house_total, 1000);
  await run(h, 'handleUndo', r);
  assert.ok(!('area_main_ping' in get(h, 'A-3')));
  assert.ok(!('houseBankAccount' in get(h, 'A-3')));
});

test('報價設定類操作要同時有報價系統；報價單操作限超級管理員', async () => {
  const h = harness().user('both', { permissions: { p1: [AVATAR, '銷控系統', '報價系統'] } });
  const ids = async k => { const c = await h.context(k, P); return c.registry.operationsFor(c.access).map(o => o.id); };
  assert.ok((await ids('both')).includes('sales.save_quote_plan'));
  assert.ok(!(await ids('sales')).includes('sales.save_quote_plan'));
  assert.ok((await ids('quote')).includes('sales.notify_quote_approval'));
  assert.ok(!(await ids('quote')).includes('sales.update_unit_images'));
  assert.ok((await ids('boss')).includes('sales.save_case_quote'));
  assert.ok(!(await ids('both')).includes('sales.save_case_quote'));
});
