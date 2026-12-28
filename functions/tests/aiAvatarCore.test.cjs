// AI 助理核心：權限、資料過濾、提案流程、第二道確認、復原
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, say, use, readLog } = require('./helpers/avatarHarness.cjs');
const agent = require('../aiAvatar/agent');
const proposals = require('../aiAvatar/core/proposals');
const { analyze, rowsToItems, createStore } = require('../aiAvatar/core/datasets');
const { validate } = require('../aiAvatar/core/schema');
const { clean } = require('../aiAvatar/core/sanitize');
const { build } = require('../aiAvatar/registry');

const quiet = { error: console.error, warn: console.warn };
console.error = () => {}; console.warn = () => {};
test.after(() => Object.assign(console, quiet));

let serverState;
const domain = {
  id: 'sales', label: '銷售',
  tools: [
    { name: 'sales_units', label: '查詢戶別', description: 'd', requires: { systems: ['銷控系統'] }, parameters: { type: 'object', properties: { status: { type: 'string' } } },
      handler: async ctx => ({ rows: [{ 戶別: `${ctx.projectId}-A1`, 表價: 1000, 密碼: 'x', password: 'secret' }, { 戶別: `${ctx.projectId}-A2`, 表價: 2000 }] }) },
    { name: 'admin_users', label: '查詢人員', description: 'd', projectScoped: false, requires: { roles: ['超級管理員'] }, handler: async () => ({ rows: [{ 姓名: '甲', password: 'p' }] }) },
  ],
  operations: [
    { id: 'sales.update', label: '修改', description: 'd', requires: { systems: ['銷控系統'] }, params: { type: 'object', properties: { unitId: { type: 'string', title: '戶別' }, price: { type: 'number', title: '表價' } }, required: ['unitId'] } },
    { id: 'sales.cancel', label: '退戶', description: 'd', risk: 'high', irreversible: true, requires: { systems: ['銷控系統'] }, params: { type: 'object', properties: { unitId: { type: 'string', title: '戶別' } }, required: ['unitId'] } },
    { id: 'sales.server', label: '後端執行', description: 'd', requires: { systems: ['銷控系統'] }, params: { type: 'object', properties: { v: { type: 'number', title: '值' } }, required: ['v'] },
      server: {
        prepare: async (ctx, items) => ({ rows: items.map((x, i) => ({ key: String(i), title: `第 ${i}`, fields: [{ key: 'v', label: '值', before: serverState, after: x.v }] })) }),
        execute: async (ctx, { rows }) => { const before = serverState; serverState = rows[0].fields[0].after; return { status: 'success', applied: ['值已更新'], failed: [], undo: { before } }; },
        undo: async (ctx, undo) => { serverState = undo.before; return { ok: true }; },
      } },
    { id: 'admin.grant', label: '改權限', description: 'd', projectScoped: false, risk: 'high', requires: { roles: ['超級管理員'] }, params: { type: 'object', properties: { phone: { type: 'string', title: '手機' } }, required: ['phone'] } },
  ],
  pages: [{ id: 'sales_control', label: '銷控系統', requires: { systems: ['銷控系統'] } }],
};
const harness = () => createHarness({ domains: [domain] })
  .user('boss', { roles: ['超級管理員'], permissions: { p1: ['AI 助理', '銷控系統'], p2: ['AI 助理', '銷控系統'] } })
  .user('rep', { permissions: { p1: ['AI 助理', '銷控系統'], p2: ['銷控系統'] } })
  .user('noAvatar', { permissions: { p1: ['銷控系統'] } })
  .user('other', { permissions: { p1: ['AI 助理', '驗屋系統'] } });
const reason = r => e => { assert.equal(e.details?.reason, r); return true; };

test('沒有「AI 助理」權限、試用帳號、停用帳號、過期登入都不能用', async () => {
  const h = harness().user('trial', { isTrial: true, permissions: { p1: ['AI 助理'] } }).user('off', { disabled: true, permissions: { p1: ['AI 助理'] } });
  await assert.rejects(h.context('noAvatar'), /沒有使用 AI 助理的權限/);
  await assert.rejects(h.context('trial'), /沒有使用 AI 助理的權限/);
  await assert.rejects(h.context('off'), /停用/);
  await assert.rejects(h.context('rep', { sessionId: 'old' }), /重新登入/);
});

test('只看得到有勾選的建案與有權限的工具；偽造建案編號無效', async () => {
  const h = harness();
  const names = async key => { const c = await h.context(key); return c.registry.toolsFor(c.access).map(t => t.name); };
  assert.deepEqual(await names('rep'), ['sales_units']);
  assert.deepEqual(await names('boss'), ['sales_units', 'admin_users']);
  assert.deepEqual(await names('other'), []);
  assert.equal((await h.context('rep', { projectId: 'p2' })).projectId, null, 'p2 沒勾 AI 助理');
  assert.match((await h.tool('rep', 'sales_units', { projects: ['p2'] })).error, /沒有這項權限/);
  const mixed = await h.tool('rep', 'sales_units', { projects: ['p1', 'p2'] });
  assert.deepEqual(mixed.all.map(r => r['戶別']), ['p1-A1', 'p1-A2']);
  assert.match(mixed.warnings[0], /p2/);
});

test('跨建案查詢合併結果；機密欄位一律移除', async () => {
  const h = harness();
  const r = await h.tool('boss', 'sales_units', { projects: ['*'] });
  assert.equal(r.total, 4);
  assert.deepEqual([...new Set(r.all.map(x => x['建案']))], ['測試一', '測試二']);
  assert.ok(!JSON.stringify(r).includes('secret') && !('密碼' in r.all[0]));
  assert.ok(!('password' in (await h.tool('boss', 'admin_users')).all[0]));
  assert.match((await h.tool('boss', 'sales_units', {})).error, /projects/);
  assert.match((await h.tool('boss', 'sales_units', { projects: ['p1'], hack: 1 })).error, /沒有「hack」/);
});

test('提案：沒權限、參數錯誤、筆數過多都不會產生預覽卡', async () => {
  const h = harness();
  assert.match((await h.propose('rep', 'admin.grant', [{ phone: '1' }])).error, /沒有權限/);
  assert.match((await h.propose('rep', 'sales.update', [{ unitId: 'A1' }], { projectId: 'p2' })).error, /請指定/);
  const bad = await h.propose('rep', 'sales.update', [{ price: 'abc', foo: 1 }], { projectId: 'p1' });
  assert.match(bad.details[0].message, /表價必須是數字.*沒有「foo」.*缺少戶別/);
  assert.match((await h.propose('rep', 'sales.update', Array.from({ length: 201 }, () => ({ unitId: 'A' })), { projectId: 'p1' })).error, /最多 200/);
  assert.equal([...h.store.keys()].filter(k => k.startsWith('aiAvatarProposals')).length, 0);
  const good = await h.propose('rep', 'sales.update', [{ unitId: 'A1', price: '3,450' }], { projectId: 'p1' });
  assert.equal(good.proposal.items[0].price, 3450);
  assert.equal(good.proposal.risk, 'normal');
});

test('確認執行：重新檢查權限、只能執行一次、別人的卡不能用', async () => {
  const h = harness();
  const { proposal } = await h.propose('rep', 'sales.update', [{ unitId: 'A1', price: 1 }], { projectId: 'p1' });
  const rows = [{ key: 'A1', title: 'A1', fields: [{ key: 'price', label: '表價', before: 0, after: 1 }] }];
  await assert.rejects(proposals.authorize(await h.context('boss'), { proposalId: proposal.proposalId, rows }), /找不到/);
  h.user('rep', { permissions: { p1: ['AI 助理'] } });
  await assert.rejects(proposals.authorize(await h.context('rep'), { proposalId: proposal.proposalId, rows }), /沒有這項操作的權限|權限/);
  h.user('rep', { permissions: { p1: ['AI 助理', '銷控系統'] } });
  await proposals.authorize(await h.context('rep'), { proposalId: proposal.proposalId, rows });
  await assert.rejects(proposals.authorize(await h.context('rep'), { proposalId: proposal.proposalId, rows }), /執行過/);
  const log = await readLog(h.store, proposal.proposalId);
  assert.equal(log.status, 'executing');
  assert.equal(log.rows[0].fields[0].after, 1);
});

test('高風險與批次要登入密碼；前端不能調低風險；錯 5 次鎖定', async () => {
  const h = harness();
  const high = (await h.propose('rep', 'sales.cancel', [{ unitId: 'A1' }], { projectId: 'p1' })).proposal;
  assert.equal(high.risk, 'high');
  const rows = [{ key: 'A1', title: 'A1' }];
  const go = async (id, extra) => proposals.authorize(await h.context('rep'), { proposalId: id, rows, highRisk: false, ...extra });
  await assert.rejects(go(high.proposalId, {}), reason('password-missing'));
  for (let i = 0; i < 4; i++) await assert.rejects(go(high.proposalId, { password: 'no' }), reason('password-wrong'));
  await assert.rejects(go(high.proposalId, { password: 'no' }), reason('password-locked'));
  await assert.rejects(go(high.proposalId, { password: 'pw' }), reason('password-locked'), '鎖定期間正確密碼也不行');
  h.store.delete('aiAvatarPasswordAttempts/rep');
  await go(high.proposalId, { password: 'pw' });
  const batch = (await h.propose('rep', 'sales.update', [{ unitId: 'A1' }, { unitId: 'A2' }], { projectId: 'p1' })).proposal;
  assert.equal(batch.risk, 'high');
  await go(batch.proposalId, {}); // 使用者取消勾選到剩一筆，就不算批次
});

test('後端執行的操作：預覽 → 執行 → 記錄 → 復原，且不能重複復原', async () => {
  const h = harness(); serverState = 5;
  const { proposal } = await h.propose('rep', 'sales.server', [{ v: 9 }], { projectId: 'p1' });
  assert.equal(proposal.runner, 'server');
  const ctx = () => h.context('rep');
  const p = await agent.handlePrepare(await ctx(), { proposalId: proposal.proposalId });
  assert.deepEqual(p.preview.rows[0].fields[0], { key: 'v', label: '值', before: 5, after: 9 });
  const r = await agent.handleRun(await ctx(), { proposalId: proposal.proposalId, rows: p.preview.rows });
  assert.deepEqual([serverState, r.result.status, r.result.canUndo], [9, 'success', true]);
  await agent.handleUndo(await ctx(), { proposalId: proposal.proposalId });
  assert.equal(serverState, 5);
  await assert.rejects(agent.handleUndo(await ctx(), { proposalId: proposal.proposalId }), /已經復原/);
  assert.equal(h.store.get(`aiAvatarLogs/${proposal.proposalId}`).undoStatus, 'undone');
});

test('對話：工具結果回給模型、預覽卡存進對話、未授權的工具呼叫被擋', async () => {
  const h = harness();
  const r = await h.chat('rep', { message: '把 A1 改 1200', projectId: 'p1' }, [
    use(['admin_users', {}], ['sales_units', {}]),
    use(['propose_operation', { operationId: 'sales.update', itemsJson: '[{"unitId":"A1","price":1200}]' }]),
    use(['propose_operation', { operationId: 'sales.update', itemsJson: '[{"unitId":"A1","price":1200}]' }]),
    say('請確認預覽卡'),
  ]);
  const toolResults = r.requests[1].messages.filter(m => m.role === 'tool').map(m => m.result);
  assert.match(toolResults[0].error, /沒有權限/);
  assert.equal(toolResults[1].total, 2);
  assert.deepEqual(r.requests[2].messages.at(-1).result.itemParameters.required, ['unitId'], '沒看過參數就提案會先拿到參數說明');
  assert.deepEqual(r.messages.map(m => m.type), ['text', 'proposal']);
  assert.equal(r.messages[1].id, r.messages[1].payload.proposalId);
  assert.ok(!r.requests[0].tools.some(t => t.name === 'admin_users'));
  assert.ok(!r.requests[0].system.includes('admin.grant') && r.requests[0].system.includes('sales.update'));
  assert.ok(!r.requests[0].system.includes('p2'), '沒勾 AI 助理的建案不可出現');

  const again = await h.chat('rep', { message: '好了嗎', threadId: r.threadId, projectId: 'p1' }, [say('還沒')]);
  assert.match(JSON.stringify(again.requests[0].messages), /等待使用者確認/);
  await assert.rejects(h.chat('boss', { message: '偷看', threadId: r.threadId }, []), /找不到這個對話/);
  assert.equal(h.store.get('projects/p1').aiTokenUsed, 75);
});

test('模型失敗時留下訊息，不會整段消失；步驟過多時收尾作答', async () => {
  const h = harness();
  const r = await h.chat('rep', { message: '測試', projectId: 'p1' }, [new Error('boom')]);
  assert.deepEqual([r.messages.length, r.messages[0].payload.error], [1, true]);
  const loop = await h.chat('rep', { message: '一直查', projectId: 'p1' }, [...Array.from({ length: 14 }, () => use(['sales_units', {}])), say('先回覆到這裡')]);
  assert.equal(loop.messages.at(-1).text, '先回覆到這裡');
  assert.equal(loop.requests.at(-1).toolChoice, 'none');
  assert.equal(loop.requests.at(-1).tools.length, loop.requests[0].tools.length);
});

test('統計與批次計算', () => {
  const s = createStore();
  const ds = s.add({ rows: [{ 棟: 'A', 價: 1000 }, { 棟: 'A', 價: '2,000' }, { 棟: 'B', 價: 505 }] });
  assert.deepEqual(analyze(ds, { groupBy: ['棟'], metrics: [{ op: 'sum', column: '價', as: '合計' }, { op: 'count' }], sort: [{ column: '合計', desc: true }] }).rows, [{ 棟: 'A', 合計: 3000, 筆數: 2 }, { 棟: 'B', 合計: 505, 筆數: 1 }]);
  assert.deepEqual(rowsToItems(ds, { map: { b: '棟' }, computed: { p: { column: '價', op: 'percent', value: 3 } }, filters: [{ column: '價', op: 'lt', value: '2000' }] }), [{ b: 'A', p: 1030 }, { b: 'B', p: 520 }]);
  assert.throws(() => analyze(ds, { groupBy: ['樓'] }), /沒有欄位「樓」/);
  assert.throws(() => s.get('ds9'), /找不到資料集/);
});

test('參數驗證與資料清理', () => {
  const schema = { type: 'object', properties: { d: { type: 'string', format: 'date', title: '日期' }, s: { type: 'string', enum: ['小訂'], title: '狀態', nullable: true } } };
  assert.deepEqual(validate(schema, { d: '2026/01/05', s: null }).value, { d: '2026-01-05', s: null });
  assert.match(validate(schema, { d: null }).errors[0], /日期不可為空/);
  assert.match(validate(schema, { s: '亂填' }).errors[0], /只能是：小訂/);
  const c = clean({ a: { password: 1, lineId: 'U1', channelAccessToken: 't', aiTokenUsed: 5 }, at: new Date('2026-01-04T16:00:00Z'), b: undefined });
  assert.deepEqual(c, { a: { aiTokenUsed: 5 }, at: '2026/01/05' });
});

test('登記檢查：缺權限需求或缺中文標題會直接報錯', () => {
  assert.throws(() => build([{ id: 'x', operations: [{ id: 'x.a', label: 'a', description: 'b', requires: {}, params: { type: 'object', properties: { q: { type: 'string' } } } }] }]), /缺少 title/);
  assert.throws(() => build([{ id: 'x', tools: [{ name: 'x_a', label: 'a', description: 'b', handler() {} }] }]), /缺少/);
});

test('附件：只能引用這個對話上傳的圖片／PDF；頁面不可匯出的資料表格也不可下載', async () => {
  const d = { id: 'sales', label: '銷售',
    tools: [{ name: 'sales_locked', label: '查詢', description: 'd', requires: { systems: ['銷控系統'] }, handler: async () => ({ rows: [{ a: 1 }], noExport: true }) }],
    operations: [{ id: 'sales.upload', label: '上傳', description: 'd', requires: { systems: ['銷控系統'] }, params: { type: 'object', properties: { file: { type: 'string', format: 'attachment', title: '檔案' } }, required: ['file'] } }] };
  const h = createHarness({ domains: [d] }).user('rep', { permissions: { p1: ['AI 助理', '銷控系統'], p2: ['AI 助理', '銷控系統'] } });
  assert.match((await h.propose('rep', 'sales.upload', [{ file: 'abcd' }], { projectId: 'p1' })).details[0].message, /請使用者先上傳/);
  for (const projects of [['p1'], ['*']]) {
    const r = await h.chat('rep', { message: '查', projectId: 'p1' }, [use(['sales_locked', { projects }]), use(['analyze_data', { datasetId: 'ds1', columns: ['a'] }]), use(['show_table', { datasetId: 'ds2', title: 't' }]), say('好')]);
    assert.equal(r.messages.find(m => m.type === 'table').payload.noExport, true);
  }
});
