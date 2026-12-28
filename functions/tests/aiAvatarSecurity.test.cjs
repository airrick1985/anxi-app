// AI 分身：攻擊手法的回歸測試。全部走真正的入口 handleAgent，模擬使用者直接呼叫後端、不經過畫面。
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, say, dumpAvatar } = require('./helpers/avatarHarness.cjs');
const agent = require('../aiAvatar/agent');
const { invalidateGlobalCache } = require('../salesAi/settings');
const { seal, open } = require('../aiAvatar/core/vault');
const { logAt } = require('../aiAvatar/core/proposals');

const unit = (projectId, unitId) => ({ projectId, unitId, building: 'A', floor: '3', salesStatus_backend: '', price_list_house_total: 1000, price_floor_house_total: 900 });
function setup() {
  invalidateGlobalCache();
  const h = createHarness({ seed: {
    'salesHouseholds/p1_A-1': unit('p1', 'A-1'), 'salesHouseholds/p1_A-2': unit('p1', 'A-2'), 'salesHouseholds/p2_B-1': unit('p2', 'B-1'),
    'salesParameters/s1': { projectId: 'p1', type: '銷控狀態', statusName: '簽約' },
  } }).user('rep', { permissions: { p1: ['AI 分身', '銷控系統', '客資系統-櫃台'] } }).user('other', { permissions: { p1: ['AI 分身', '銷控系統'] } });
  const call = (action, data = {}, userKey = 'rep') => agent.handleAgent({ data: { userKey, sessionId: 's', projectId: 'p1', ...data, action } }, null, { db: h.db, registry: h.registry, callModel: async () => say('好') });
  const card = async (items, operationId = 'sales.update_unit') => (await h.propose('rep', operationId, items, { projectId: 'p1' })).proposal;
  return { h, call, card, get: p => h.store.get(p) };
}
const price = v => [{ key: 'price_floor_house_total', after: v }];

test('後端執行的操作：前端不可自行標記開始、回報完成或夾帶復原資料', async () => {
  const { h, call, card, get } = setup();
  const p = await card([{ unitId: 'A-1', buyerName: '王' }]);
  const forged = [{ unitId: 'A-1', docs: [{ path: 'users/rep', fields: [{ k: 'roles', from: ['超級管理員'], to: '[]' }] }] }];
  await assert.rejects(call('authorize', { proposalId: p.proposalId, rows: [{ key: 'A-1', title: 'A-1', fields: [] }] }), /由後端執行/);
  assert.equal(get(`aiAvatarProposals/${p.proposalId}`).status, 'pending', '被擋下時狀態不可改變');
  await assert.rejects(call('complete', { proposalId: p.proposalId, result: { status: 'success', undo: forged } }), /由後端執行/);
  await assert.rejects(call('undoDone', { proposalId: p.proposalId, ok: true }), /由後端執行/);
  await assert.rejects(call('undo', { proposalId: p.proposalId }));
  // 就算復原資料真的被竄改，也不能寫到戶別與車位以外、或別的建案
  for (const docs of [forged[0].docs, [{ path: 'salesHouseholds/p2_B-1', fields: [{ k: 'price_list_house_total', from: 1, to: '1000' }] }]]) {
    h.store.set(`aiAvatarLogs/${p.proposalId}`, { userKey: 'rep', undoEnc: JSON.stringify([{ unitId: 'A-1', docs }]) });
    await assert.rejects(call('undo', { proposalId: p.proposalId }), /無法復原/, '沒有金鑰就偽造不了');
    h.store.set(`aiAvatarLogs/${p.proposalId}`, { userKey: 'rep', undoEnc: await seal(logAt(p.proposalId, 'undo'), [{ unitId: 'A-1', docs }]) });
    assert.equal((await call('undo', { proposalId: p.proposalId })).undone, false);
  }
  assert.deepEqual(get('users/rep').roles, []);
  assert.equal(get('salesHouseholds/p2_B-1').price_list_house_total, 1000);
});

test('執行內容綁定預覽：不可換戶、加欄位、改唯讀欄位、重複列', async () => {
  const { call, card, get } = setup();
  const p = await card([{ unitId: 'A-1', buyerName: '王' }]);
  const { preview } = await call('prepare', { proposalId: p.proposalId });
  const [row] = preview.rows;
  const run = rows => call('run', { proposalId: p.proposalId, rows });
  await assert.rejects(run([{ ...row, key: 'A-2' }]), /內容與預覽不符/);
  await assert.rejects(run([row, row]), /內容與預覽不符/);
  await assert.rejects(run([{ ...row, fields: [...row.fields, { key: 'price_floor_house_only', before: null, after: 1 }] }]), /重新提出/);
  await assert.rejects(run([]), /沒有要執行/);
  assert.equal(get(`aiAvatarProposals/${p.proposalId}`).status, 'pending');
  assert.equal(get('salesHouseholds/p1_A-1').buyerName, undefined);
  const r = await run([{ ...row, fields: row.fields.map(f => (f.key === 'buyerName' ? { ...f, after: '李' } : f)) }]);
  assert.equal(r.result.status, 'success', JSON.stringify(r));
  assert.equal(get('salesHouseholds/p1_A-1').buyerName, '李');
  assert.equal(get('salesHouseholds/p1_A-2').buyerName, undefined);
  await assert.rejects(run([row]), /已執行過/);
});

test('同時送出兩次確認，只會執行一次', async () => {
  const { h, call, card } = setup();
  const p = await card([{ unitId: 'A-1', buyerName: '王' }]);
  const { preview } = await call('prepare', { proposalId: p.proposalId });
  const results = await Promise.allSettled([1, 2, 3].map(() => call('run', { proposalId: p.proposalId, rows: preview.rows })));
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.ok(h.store.get(`aiAvatarLogs/${p.proposalId}`));
});

test('批次一定要密碼：不能靠少報筆數或旗標繞過', async () => {
  const { call, card, get } = setup();
  const p = await card([{ unitId: 'A-1', buyerName: '王' }, { unitId: 'A-2', buyerName: '王' }]);
  const { preview } = await call('prepare', { proposalId: p.proposalId });
  for (const extra of [{}, { highRisk: false }, { risk: 'normal' }, { password: '' }, { password: '錯' }]) {
    await assert.rejects(call('run', { proposalId: p.proposalId, rows: preview.rows, ...extra }), e => /^password-/.test(e.details?.reason), JSON.stringify(extra));
  }
  assert.equal(get('salesHouseholds/p1_A-1').buyerName, undefined);
  assert.equal((await call('run', { proposalId: p.proposalId, rows: preview.rows, password: 'pw' })).result.status, 'success');
});

test('別人的預覽卡、對話、附件一律找不到', async () => {
  const { call, card } = setup();
  const p = await card([{ unitId: 'A-1', buyerName: '王' }]);
  for (const action of ['prepare', 'authorize', 'run', 'complete', 'cancel', 'renew', 'undo', 'undoDone', 'prepareFailed']) {
    await assert.rejects(call(action, { proposalId: p.proposalId, rows: [] }, 'other'), /找不到這張預覽卡/, action);
  }
  const { threadId } = await call('chat', { message: '嗨' });
  for (const action of ['thread', 'renameThread', 'deleteThread', 'attachment', 'answered']) {
    await assert.rejects(call(action, { threadId, title: 'x', attachmentId: 'f1', messageId: 'm' }, 'other'), /找不到/, action);
  }
  await assert.rejects(call('chat', { message: '嗨', threadId }, 'other'), /找不到/);
});

test('前端執行的操作：沒有進行中的復原就不能回報復原結果', async () => {
  const { h, call, card } = setup();
  h.store.set('leads/l1', { projectId: 'p1', name: '王', phone: '0912', isDeleted: false });
  const p = await card([{ lead: 'l1' }], 'leads.trash_lead');
  await call('authorize', { proposalId: p.proposalId, rows: [{ key: 'l1', title: '王', fields: [] }], password: 'pw' });
  await call('complete', { proposalId: p.proposalId, result: { status: 'success', applied: ['王'], undo: { ids: ['l1'] } } });
  await assert.rejects(call('undoDone', { proposalId: p.proposalId, ok: false }), /沒有進行中/);
  assert.equal(h.store.get(`aiAvatarLogs/${p.proposalId}`).runner, 'client');
  assert.equal((await call('undo', { proposalId: p.proposalId })).undo.ids[0], 'l1');
  assert.equal((await call('undoDone', { proposalId: p.proposalId, ok: true })).undone, true);
});

test('執行結果裡的分享連結不進入模型', () => {
  const messages = agent.toModelMessages([{ role: 'model', type: 'proposal', payload: { label: '產生連結', items: [{}], status: 'done', result: { status: 'success', applied: ['A-1：https://anxismart.com/#/s/SECRETTOKEN'] } } }], {});
  assert.ok(!JSON.stringify(messages).includes('SECRETTOKEN'));
});

test('資料庫裡沒有明文：對話、預覽卡內容、紀錄都加密；搬到別的位置或竄改就解不開', async () => {
  const { h, call, card, get } = setup();
  const p = await card([{ unitId: 'A-1', buyerName: '王大明' }]);
  const { preview } = await call('prepare', { proposalId: p.proposalId });
  await call('run', { proposalId: p.proposalId, rows: preview.rows });
  await call('chat', { message: '王大明的電話是多少，把小明的密碼改成 Abc12345' });
  const raw = JSON.stringify([...h.store].filter(([k]) => k.startsWith('aiAvatar')));
  for (const word of ['王大明', '電話是多少', 'Abc12345']) assert.ok(!raw.includes(word), word);
  const plain = await dumpAvatar(h.store);
  assert.ok(plain.includes('王大明') && plain.includes('電話是多少'));
  assert.ok(!plain.includes('Abc12345'), '訊息裡打出的密碼不保存');
  // 把別人的預覽內容搬過來、或改掉一個字
  const other = await card([{ unitId: 'A-2', buyerName: '李' }]);
  const { itemsEnc } = get(`aiAvatarProposals/${other.proposalId}`);
  h.store.set(`aiAvatarProposals/${other.proposalId}`, { ...get(`aiAvatarProposals/${other.proposalId}`), itemsEnc: get(`aiAvatarProposals/${p.proposalId}`).itemsEnc });
  await assert.rejects(call('prepare', { proposalId: other.proposalId }), /無法驗證/);
  assert.equal(await open(`aiAvatarProposals/${other.proposalId}#items`, `${itemsEnc.slice(0, -6)}AAAAA=`), null);
});

test('只有「請佣獎金」的人不能拉回既有請佣單，獎金可以；有銷控權限的可以', async () => {
  const { h } = setup();
  h.user('comm', { permissions: { p1: ['AI 分身', '請佣獎金'] } }).user('mgr', { permissions: { p1: ['AI 分身', '請佣獎金', '銷控系統'] } });
  const propose = (user, op, item) => h.propose(user, op, [{ unitId: 'A-1', recordId: 'r1', ...item }], { projectId: 'p1' });
  for (const op of ['finance.submit_commission', 'finance.submit_commission_refund']) {
    const r = await propose('comm', op, { type: 'claim' });
    assert.equal(r.proposal, undefined); assert.match(JSON.stringify(r.details), /銷控系統/);
    assert.ok((await propose('comm', op, { type: 'bonus' })).proposal);
    assert.ok((await propose('mgr', op, { type: 'claim' })).proposal);
    assert.ok((await propose('comm', op, { type: 'claim', recordId: undefined })).proposal, '新送出不受影響');
  }
});
