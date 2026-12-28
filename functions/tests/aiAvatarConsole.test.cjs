// AI 助理管理後台：僅超級管理員；設定、對話、操作紀錄、公司知識
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHarness } = require('./helpers/avatarHarness.cjs');
const { handleAdmin } = require('../aiAvatar/admin');
const settings = require('../salesAi/settings');
const { seal } = require('../aiAvatar/core/vault');
const { Timestamp } = require('@google-cloud/firestore');

const registry = {
  domains: [{ id: 'sales', label: '銷控' }],
  tools: new Map([['find', { name: 'find', label: '查戶別', domain: 'sales' }]]),
  operations: new Map([['sales.update', { id: 'sales.update', label: '改戶別', domain: 'sales', risk: 'normal', irreversible: false }]]),
};
const at = day => Timestamp.fromDate(new Date(`2026-12-${day}T12:00:00+08:00`));

async function setup() {
  const h = createHarness({ domains: [], seed: {
    'aiAvatarThreads/t1': { userKey: 'u1', userName: '王小明', titleEnc: await seal('aiAvatarThreads/t1#title', '查車位'), projectId: 'p1', updatedAt: at('20') },
    'aiAvatarThreads/t2': { userKey: 'u2', userName: '陳大華', titleEnc: await seal('aiAvatarThreads/t2#title', '其他'), projectId: 'p2', updatedAt: at('21'), deleted: true },
    'aiAvatarThreads/t2/messages/m1': { role: 'user', type: 'text', bodyEnc: await seal('aiAvatarThreads/t2/messages/m1', { text: '裝潢退款怎麼算', payload: null }), order: 1 },
    'aiAvatarLogs/l1': { userKey: 'u1', userName: '王小明', projectId: 'p1', label: '改戶別', status: 'success', rowsEnc: await seal('aiAvatarLogs/l1#rows', [{ title: 'A1' }]), createdAt: at('20') },
    'aiAvatarLogs/l2': { userKey: 'u2', userName: '陳大華', projectId: 'p2', label: '改車位', status: 'success', undoStatus: 'undone', createdAt: at('22') },
  } });
  h.user('boss', { roles: ['超級管理員'] });
  h.user('mgr', { roles: ['系統管理員'] });
  settings.invalidateGlobalCache();
  const call = (action, data = {}, userKey = 'boss', sessionId = 's') => handleAdmin({ data: { action, userKey, sessionId, ...data } }, { db: h.db, registry });
  return { h, call };
}

test('非超級管理員與失效的登入一律拒絕', async () => {
  const { h, call } = await setup();
  const before = h.store.size;
  for (const action of ['getSettings', 'saveSettings', 'listThreads', 'getThread', 'listLogs', 'getLog', 'exportLogs', 'listKnowledge', 'getKnowledge', 'saveKnowledge', 'deleteKnowledge', 'testKnowledge']) {
    await assert.rejects(call(action, { threadId: 't1', logId: 'l1' }, 'mgr'), { code: 'permission-denied' }, action);
    await assert.rejects(call(action, {}, 'boss', 'bad'), { code: 'unauthenticated' }, action);
  }
  assert.equal(h.store.size, before);
});

test('儲存設定：只留存在的工具與操作、限制範圍、寫管理紀錄', async () => {
  const { h, call } = await setup();
  const { settings: saved } = await call('saveSettings', { settings: { batchThreshold: 999, disabledTools: ['find', 'nope'], disabledOperations: ['sales.update', 'x'], style: '簡短', quickPrompts: [{ label: 'a', text: 'b' }, { label: '', text: 'c' }] } });
  assert.equal(saved.batchThreshold, 200);
  assert.deepEqual(saved.disabledTools, ['find']);
  assert.deepEqual(saved.disabledOperations, ['sales.update']);
  assert.equal(saved.quickPrompts.length, 1);
  assert.equal(h.store.get('systemSettings/aiAssistant').avatar.style, '簡短');
  assert.ok([...h.store.keys()].some(key => key.startsWith('aiAdminLogs/')));
  assert.equal((await call('getSettings')).settings.style, '簡短', '快取已清除');
  await assert.rejects(call('saveSettings', { settings: { profileId: '沒有的模型' } }), { code: 'invalid-argument' });
});

test('對話紀錄：含已移除、篩選、關鍵字查內容', async () => {
  const { call } = await setup();
  const all = (await call('listThreads')).threads;
  assert.deepEqual(all.map(t => [t.id, t.deleted]), [['t2', true], ['t1', false]]);
  assert.deepEqual((await call('listThreads', { person: '王' })).threads.map(t => t.id), ['t1']);
  assert.deepEqual((await call('listThreads', { projectId: 'p2' })).threads.map(t => t.id), ['t2']);
  assert.deepEqual((await call('listThreads', { keyword: '裝潢退款' })).threads.map(t => t.id), ['t2']);
  assert.equal((await call('getThread', { threadId: 't2' })).messages.length, 1);
  await assert.rejects(call('getThread', { threadId: 'a/b' }), { code: 'invalid-argument' });
});

test('操作紀錄：篩選、日期、內容與匯出', async () => {
  const { call } = await setup();
  assert.deepEqual((await call('listLogs')).logs.map(l => l.id), ['l2', 'l1']);
  assert.deepEqual((await call('listLogs', { status: 'undone' })).logs.map(l => l.id), ['l2']);
  assert.deepEqual((await call('listLogs', { from: '2026-12-21', to: '2026-12-22' })).logs.map(l => l.id), ['l2']);
  assert.deepEqual((await call('listLogs', { keyword: 'a1' })).logs.map(l => l.id), ['l1']);
  assert.equal((await call('getLog', { logId: 'l1' })).log.rows[0].title, 'A1');
  const out = await call('exportLogs', { person: '王' });
  assert.equal(out.logs.length, 1);
  assert.equal(out.truncated, false);
});

test('公司知識：新增、停用、搜尋測試、刪除', async () => {
  const { h, call } = await setup();
  await assert.rejects(call('saveKnowledge', { entry: { title: '', content: 'x' } }), { code: 'invalid-argument' });
  const { id } = await call('saveKnowledge', { entry: { title: '裝潢退款', content: '須附切結書', projectIds: ['p1'] } });
  assert.equal((await call('listKnowledge')).entries[0].id, id);
  assert.equal((await call('testKnowledge', { query: '裝潢退款', projectId: 'p1' })).hits.length, 1);
  assert.equal((await call('testKnowledge', { query: '裝潢退款', projectId: 'p2' })).hits.length, 0);
  await call('saveKnowledge', { entry: { id, enabled: false } });
  assert.equal((await call('getKnowledge', { id })).entry.content, '須附切結書');
  assert.equal((await call('testKnowledge', { query: '裝潢退款', projectId: 'p1' })).hits.length, 0);
  await call('deleteKnowledge', { id });
  assert.ok(!h.store.has(`aiAvatarKnowledge/${id}`));
  await assert.rejects(call('getKnowledge', { id }), { code: 'not-found' });
});
