// AI 分身：簽約客戶與訊息的查詢工具與權限（假 Firestore）
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const lineDb = require('../lineAi/db');
let current;
lineDb.getDb = () => current;
const secrets = require('../salesAi/secrets');
const SECRETS = { LINEAI_ENC_KEY: crypto.randomBytes(32).toString('base64'), LINECUST_p1_TOKEN: 'tok', LINECUST_p1_SECRET: 'sec' };
secrets.getSecret = async name => SECRETS[name] || '';
const { LineClient } = require('../lineAi/line');
LineClient.prototype.send = async () => ({});
LineClient.prototype.quota = async () => ({ type: 'limited', limit: 200, used: 5 });

const { createHarness } = require('./helpers/avatarHarness.cjs');
const domain = require('../aiAvatar/domains/customer');
const channels = require('../customerLine/channels');
const { encrypt } = require('../lineAi/crypto');
const { Timestamp } = require('@google-cloud/firestore');

const P = { projectId: 'p1' };
async function setup() {
  const h = createHarness({ domains: [domain], seed: {
    'lineCustomerChannels/p1': { displayName: '測試官方', basicId: '@t', botUserId: 'Ubot' },
    'salesHouseholds/p1_A1': { projectId: 'p1', unitId: 'A1', building: 'A', floor: '1', buyerName: '王小明', buyerPhone: '0912345678', salesStatus_backend: '已簽約', paymentRecords: [] },
    'activityMessages/m1': { projectId: 'p1', title: '週年慶', fileName: 'a.pdf', downloadURL: 'https://x/a.pdf' },
    'activityMessages/m2': { projectId: 'p1', title: '隱藏的', hidden: true },
    'messages/msg1': { subject: '會議', body: '<p>內容</p>', senderName: '主管', projectName: '測試一', sentTimestamp: Timestamp.now() },
    'messageStatus/st1': { messageId: 'msg1', recipientPhone: 'care', isDeleted: false, readTimestamp: null },
    'messageStatus/st2': { messageId: 'msg1', recipientPhone: 'other', isDeleted: false, readTimestamp: null },
    'vipGuests/g1': { searchablePhones: ['0911000001'], searchableNames: ['陳大文'], latestName: '陳大文', projectId: 'p1', allProjectIds: ['p1'], submissions: [] },
    'lineAiConversations/v1': { channelId: 'c1', type: 'user', displayName: '張先生', viewerKeys: ['care'], assignState: 'assigned', lastMessageAt: Timestamp.now() },
    'lineAiConversations/v2': { channelId: 'c1', type: 'user', displayName: '別人的', viewerKeys: ['x'], assignState: 'assigned', lastMessageAt: Timestamp.now() },
    'userPermissions/u9': { permissions: { p1: { projectName: '測試一', systems: ['收信-客服'] } } },
    'users/u9': { name: '收件人' },
  } });
  current = h.db;
  channels.invalidate();
  h.user('care', { permissions: { p1: ['AI 分身', '簽約客戶管理', 'LINE AI 助理', '寄信-客服', '客資系統-銷售', '銷控系統'] } });
  h.user('none', { permissions: { p1: ['AI 分身'] } });
  h.user('quote', { permissions: { p1: ['AI 分身', '報價系統'] } });
  current.store.set('lineCustomerBindings/p1_A1', { projectId: 'p1', unitId: 'A1', status: 'bound', botUserId: 'Ubot', userHash: 'h', profileEnc: await encrypt(JSON.stringify({ lineUserId: 'Usecretid', name: '小明' })), boundAt: Timestamp.now() });
  return h;
}

const CASES = [
  ['customer_care_units', {}],
  ['customer_care_unit', { unitId: 'A1' }],
  ['customer_care_cases', {}],
  ['customer_care_todos', {}],
  ['customer_care_threads', {}],
  ['customer_care_notices', { view: 'list' }],
  ['customer_care_info', { view: 'quota' }],
  ['customer_line_bindings', {}],
  ['customer_line_ai_conversations', {}],
  ['customer_messages', {}],
  ['customer_message_recipients', {}],
  ['customer_activity_messages', {}],
  ['customer_query_guests', { query: '0911000001' }],
];

test('每個工具：有權限可查、不含密文與 LINE ID、客戶資料不可匯出', async () => {
  const h = await setup();
  assert.deepEqual(CASES.map(c => c[0]).sort(), domain.tools.map(t => t.name).sort());
  for (const [name, args] of CASES) {
    const result = await h.tool('care', name, args, P);
    assert.ok(!result.error, `${name}: ${result.error}`);
    assert.doesNotMatch(JSON.stringify(result), /Usecretid|profileEnc|Enc"/, name);
  }
});

test('沒有權限的人用不到（訊息中心只看本人收件匣除外）', async () => {
  const h = await setup();
  for (const [name, args] of CASES.filter(c => c[0] !== 'customer_messages')) {
    const result = await h.tool('none', name, args, P);
    assert.ok(result.error, `${name} 不該可用`);
  }
  const inbox = await h.tool('none', 'customer_messages', {}, P);
  assert.ok(!inbox.error);
  assert.equal(inbox.all?.length || 0, 0);
});

test('內容正確：本人訊息、可見對話、隱藏活動訊息、個人資料', async () => {
  const h = await setup();
  assert.equal((await h.tool('care', 'customer_care_units', {}, P)).all[0]['戶別'], 'A1');
  assert.equal((await h.tool('care', 'customer_messages', {}, P)).all.length, 1);
  const talks = (await h.tool('care', 'customer_line_ai_conversations', {}, P)).all;
  assert.deepEqual([talks.length, JSON.stringify(talks).includes('別人的')], [1, false]);
  assert.equal((await h.tool('care', 'customer_activity_messages', {}, P)).all.length, 2);
  assert.equal((await h.tool('quote', 'customer_activity_messages', {}, P)).all.length, 1);
  assert.match(JSON.stringify(await h.tool('care', 'customer_messages', { view: 'profile' }, P)), /care/);
});

test('操作權限：沒有權限不能提案', async () => {
  const h = await setup();
  for (const id of ['customer.add_note', 'customer.send_message', 'customer.purge_thread', 'customer.add_activity']) {
    const result = await h.propose('none', id, [{}], P);
    assert.ok(result.error && !result.proposal, id);
  }
  assert.ok((await h.propose('care', 'customer.purge_thread', [{ threadId: 'x' }], P)).error, '刪除對話僅管理員');
});
