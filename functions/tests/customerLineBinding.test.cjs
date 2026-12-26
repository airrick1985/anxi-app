// 客戶 LINE 綁定：載入真正的 functions/index.js（假 Firestore、封鎖對外連線、LINE API 換成記錄），
// 走完表單／QR Code → 官方帳號 webhook → 綁定 → 封鎖 → 解除、退戶、復原。
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { db, loadIndex, blockedConnections } = require('./helpers/loadIndexOffline.cjs');

const secrets = require('../salesAi/secrets');
const SECRETS = { LINEAI_ENC_KEY: crypto.randomBytes(32).toString('base64'), LINECUST_fuyu665_TOKEN: 'tok', LINECUST_fuyu665_SECRET: 'sec' };
secrets.getSecret = async name => SECRETS[name] || '';
secrets.setSecret = async (name, value) => { SECRETS[name] = value; };
secrets.getSecretStatus = async name => ({ exists: !!SECRETS[name] });

const { LineClient } = require('../lineAi/line');
const sent = { reply: [], push: [] };
let replyFails = false;
LineClient.prototype.userProfile = async id => ({ displayName: `LINE-${id}`, pictureUrl: `https://pic/${id}` });
LineClient.prototype.reply = async (token, messages) => { if (replyFails) throw new Error('expired'); sent.reply.push(messages[0].text); };
LineClient.prototype.push = async (to, messages) => { sent.push.push({ to, message: messages[0] }); };

const quiet = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {}; console.warn = () => {}; console.error = () => {};
const index = loadIndex();
test.after(() => Object.assign(console, quiet));

const { store } = db;
const channels = require('../customerLine/channels');
const DAY = 86400000;
const { Timestamp } = require('@google-cloud/firestore');
const ts = ms => Timestamp.fromMillis(ms);

const FORM = {
  projectId: 'fuyu665', title: '客戶資料卡', isActive: true, notificationExcludedUserKeys: ['0903'],
  fields: [
    { id: 'n', type: 'system', systemKey: 'buyerName', label: '買方姓名' },
    { id: 'p', type: 'text', label: '連絡電話' },
    { id: 'e', type: 'text', label: 'EMAIL' },
  ],
};
const seed = (extra = {}) => {
  store.clear();
  channels.invalidate();
  sent.reply.length = 0; sent.push.length = 0; replyFails = false;
  Object.entries({
    'projects/fuyu665': { name: '富宇森之樹' },
    'lineCustomerChannels/fuyu665': { displayName: '富宇森之樹', basicId: '@tree', botUserId: 'Ubot' },
    'customFormTemplates/form1': FORM,
    'formShareLinks/l1': { token: 'tA1', projectId: 'fuyu665', formId: 'form1', unitId: 'A1-5F', expiresAt: null, createdAt: ts(Date.now() - DAY) },
    'formShareLinks/l2': { token: 'tGen', projectId: 'fuyu665', formId: 'form1', unitId: null, expiresAt: null, createdAt: ts(Date.now() - DAY) },
    'salesHouseholds/fuyu665_A1-5F': { projectId: 'fuyu665', unitId: 'A1-5F', building: 'A1', buyerName: null, buyerPhone: null, salespersonUserKey: ['0901'], salesperson: ['業務甲'] },
    'salesHouseholds/fuyu665_A1-6F': { projectId: 'fuyu665', unitId: 'A1-6F', building: 'A1', buyerName: '林美麗', buyerPhone: '0922000000', salesperson: [] },
    'salesHouseholds/fuyu665_A1-7F': { projectId: 'fuyu665', unitId: 'A1-7F', building: 'A1', buyerName: null },
    'users/0900': { name: '管理', roles: ['超級管理員'], activeSessionId: 's0', lineId: 'Uadmin' },
    'users/0901': { name: '業務甲', roles: [], activeSessionId: 's1', lineId: 'Usales' },
    'users/0902': { name: '銷控乙', roles: [], activeSessionId: 's2', lineId: 'Uctrl' },
    'users/0903': { name: '被排除', roles: [], activeSessionId: 's3', lineId: 'Uexcluded' },
    'users/0904': { name: '報價丙', roles: [], activeSessionId: 's4', lineId: 'Uquote' },
    'userPermissions/0900': { permissions: { fuyu665: { systems: ['銷控系統'] } } },
    'userPermissions/0902': { permissions: { fuyu665: { systems: ['銷控系統'] } } },
    'userPermissions/0903': { permissions: { fuyu665: { systems: ['銷控系統'] } } },
    'userPermissions/0904': { permissions: { fuyu665: { systems: ['報價系統'] } } },
    ...extra,
  }).forEach(([k, v]) => store.set(k, v));
};
const api = (action, data = {}) => index.customerLineBinding.run({ data: { action, ...data } });
const staff = (action, data = {}, key = '0902', session = 's2') => api(action, { projectId: 'fuyu665', userKey: key, sessionId: session, ...data });
const submit = async (id, { unitId = 'A1-5F', token = 'tA1', name = '王小明', phone = '0912345678', email = 'a@b.c', submittedAt = Date.now() } = {}) => {
  const doc = {
    projectId: 'fuyu665', formId: 'form1', unitId, tokenUsed: token, submittedAt: ts(submittedAt),
    data: { n: name, p: phone, e: email }, readableSnapshot: { 買方姓名: name, 連絡電話: phone, EMAIL: email },
  };
  const before = store.get(`customFormSubmissions/${id}`);
  store.set(`customFormSubmissions/${id}`, doc);
  await index.applyCustomerCardToSales.run({ params: { submissionId: id }, data: { before: { data: () => before }, after: { id, data: () => doc } } });
  return doc;
};

let seq = 0;
/** 模擬 LINE 平台：簽章 → webhook → 觸發器逐筆處理 */
async function line(event, { secret = 'sec', bot = 'Ubot' } = {}) {
  seq += 1;
  const body = { destination: bot, events: [{ webhookEventId: `ev${seq}`, replyToken: `r${seq}`, timestamp: Date.now(), ...event }] };
  const rawBody = Buffer.from(JSON.stringify(body));
  const signature = crypto.createHmac('sha256', secret).update(rawBody).digest('base64');
  let status = null;
  await require('../customerLine/webhook').handleWebhook(
    { method: 'POST', body, rawBody, get: () => signature },
    { status(code) { status = code; return { send() {} }; } },
  );
  const queued = [...store.keys()].filter(k => k.startsWith('lineCustomerEvents/'));
  for (const key of queued) {
    const data = store.get(key);
    // 佇列只存加密後的事件（userId、綁定碼都在 eventEnc 裡）
    assert.deepEqual(Object.keys(data).sort(), ['botUserId', 'eventEnc', 'receivedAt']);
    assert.throws(() => JSON.parse(data.eventEnc));
    await index.customerLineProcessEvent.run({ data: { id: key.split('/')[1], data: () => data, ref: db.doc(key) } });
  }
  return { status, queued: queued.length };
}
const say = (userId, text, opts) => line({ type: 'message', source: { type: 'user', userId }, message: { type: 'text', id: `m${seq}`, text } }, opts);
const messageOf = invite => decodeURIComponent(invite.messageUrl.split('/?')[1]);
const binding = unit => store.get(`lineCustomerBindings/fuyu665_${unit}`);

test('表單送出：空白欄位自動帶入，取得綁定連結；客戶傳送後完成綁定並通知同仁', async () => {
  seed();
  await submit('s1');
  const h = store.get('salesHouseholds/fuyu665_A1-5F');
  assert.equal(h.buyerName, '王小明');
  assert.equal(h.buyerPhone, '0912345678');
  assert.equal(h.buyerEmail, 'a@b.c');

  const invite = await api('formInvite', { submissionId: 's1', token: 'tA1' });
  assert.equal(invite.status, 'active');
  assert.equal(invite.addFriendUrl, 'https://line.me/R/ti/p/%40tree');
  assert.match(invite.messageUrl, /^https:\/\/line\.me\/R\/oaMessage\/%40tree\/\?/);
  assert.equal(messageOf(invite), `綁定 A1-5F\n綁定碼 ${invite.code}`);
  // 重新整理沿用同一個綁定碼
  assert.equal((await api('formInvite', { submissionId: 's1', token: 'tA1' })).code, invite.code);

  await say('Ucustomer', messageOf(invite));
  assert.deepEqual(sent.reply, ['A1-5F 王○明\n綁定成功']);
  assert.equal(binding('A1-5F').status, 'bound');
  // 該戶銷售與有銷控權限的人；排除管理員、表單排除名單、只有報價權限的人
  assert.deepEqual(sent.push.map(p => p.to).sort(), ['Uctrl', 'Usales']);
  assert.match(sent.push[0].message.altText, /富宇森之樹.*A1-5F 客戶已綁定官方 LINE/);
  assert.equal(JSON.stringify(sent.push[0].message).includes('與銷控不同'), false);
  // 不建立 LINE AI 對話，事件處理完即刪除
  assert.equal([...store.keys()].some(k => /^(lineAi|lineCustomerEvents\/)/.test(k)), false);
});

test('資料庫裡沒有明碼的 LINE userId、名稱與綁定碼', async () => {
  seed();
  await submit('s1');
  const invite = await api('formInvite', { submissionId: 's1', token: 'tA1' });
  await say('Ucustomer', messageOf(invite));
  const dump = JSON.stringify([...store.entries()].filter(([k]) => k.startsWith('lineCustomer')));
  assert.ok(dump.length > 100);
  ['Ucustomer', invite.code, 'https://pic'].forEach(secret => assert.equal(dump.includes(secret), false, secret));
});

test('一戶一人：其他 LINE 不能再綁；本人重複傳送回覆已綁定；用過的碼失效', async () => {
  seed();
  await submit('s1');
  const invite = await api('formInvite', { submissionId: 's1', token: 'tA1' });
  await say('U1', messageOf(invite));
  await say('U1', messageOf(invite));
  await say('U2', messageOf(invite));
  assert.match(sent.reply[1], /已經綁定這個 LINE 帳號/);
  assert.match(sent.reply[2], /已由其他 LINE 帳號綁定/);
  await submit('s2', { name: '王太太' });
  assert.equal((await api('formInvite', { submissionId: 's2', token: 'tA1' })).status, 'bound');
  assert.equal((await staff('unitStatus', { unitId: 'A1-5F' })).binding.lineName, 'LINE-U1');
});

test('一人多戶：同一個 LINE 可以綁兩戶，封鎖時兩戶都標示，重新加好友恢復', async () => {
  seed();
  await submit('s1');
  await say('U1', messageOf(await api('formInvite', { submissionId: 's1', token: 'tA1' })));
  const { invites } = await staff('createInvites', { unitIds: ['A1-6F'] });
  const info = await api('inviteInfo', { code: invites[0].url.split('/bind/')[1] });
  await say('U1', messageOf(info));
  assert.equal(binding('A1-6F').status, 'bound');
  sent.push.length = 0;
  await line({ type: 'unfollow', source: { type: 'user', userId: 'U1' } });
  let rows = (await staff('overview')).rows;
  assert.deepEqual(rows.map(r => [r.unitId, r.status]), [['A1-5F', 'blocked'], ['A1-6F', 'blocked']]);
  assert.ok(sent.push.some(p => /已封鎖/.test(p.message.altText)));
  await line({ type: 'follow', source: { type: 'user', userId: 'U1' } });
  rows = (await staff('overview')).rows;
  assert.deepEqual(rows.map(r => r.status), ['bound', 'bound']);
});

test('QR Code：只給有買方且未綁定的戶別；重複產生相同，重新產生後舊碼失效', async () => {
  seed();
  const first = await staff('createInvites', { unitIds: ['A1-6F', 'A1-7F'] });
  assert.deepEqual(first.skipped, [{ unitId: 'A1-7F', reason: '沒有買方姓名' }]);
  assert.equal(first.invites[0].maskedName, '林○麗');
  const url = first.invites[0].url;
  assert.match(url, /^https:\/\/anxismart\.com\/#\/bind\/[A-Z2-9]{10}$/);
  assert.equal((await staff('createInvites', { unitIds: ['A1-6F'] })).invites[0].url, url);
  const renewed = (await staff('createInvites', { unitIds: ['A1-6F'], renew: true })).invites[0].url;
  assert.notEqual(renewed, url);
  const old = url.split('/bind/')[1];
  assert.equal((await api('inviteInfo', { code: old })).status, 'invalid');
  await say('U1', `綁定碼 ${old}`);
  assert.match(sent.reply[0], /無效或已過期/);
  const info = await api('inviteInfo', { code: renewed.split('/bind/')[1].toLowerCase() });
  assert.deepEqual([info.status, info.unitId, info.maskedName, info.projectName], ['active', 'A1-6F', '林○麗', '富宇森之樹']);
});

test('不提供綁定、不自動帶入：通用連結、別人的 token、退戶前產生的連結', async () => {
  seed();
  await submit('g', { token: 'tGen' });
  assert.equal(store.get('salesHouseholds/fuyu665_A1-5F').buyerName, null);
  assert.deepEqual(await api('formInvite', { submissionId: 'g', token: 'tGen' }), { enabled: false });
  assert.deepEqual(await api('formInvite', { submissionId: 'g', token: 'tA1' }), { enabled: false });
  assert.deepEqual(await api('formInvite', { submissionId: 'none', token: 'tA1' }), { enabled: false });

  const cancelled = { projectId: 'fuyu665', unitId: 'A1-5F' };
  store.set('cancelledPurchases/fuyu665_A1-5F_20990101000000', cancelled);
  await submit('s1');
  assert.equal(store.get('salesHouseholds/fuyu665_A1-5F').buyerName, null);
  assert.deepEqual(await api('formInvite', { submissionId: 's1', token: 'tA1' }), { enabled: false });
  // 已復原的退戶不算
  store.set('cancelledPurchases/fuyu665_A1-5F_20990101000000', { ...cancelled, _isRestored: true });
  assert.equal((await api('formInvite', { submissionId: 's1', token: 'tA1' })).status, 'active');
});

test('建案沒有設定官方帳號：表單照常送出，不顯示綁定', async () => {
  seed();
  store.delete('lineCustomerChannels/fuyu665');
  channels.invalidate();
  await submit('s1');
  assert.deepEqual(await api('formInvite', { submissionId: 's1', token: 'tA1' }), { enabled: false });
  await assert.rejects(staff('createInvites', { unitIds: ['A1-6F'] }), /尚未設定官方 LINE/);
});

test('資料不同：不覆蓋銷控，總覽標示差異，綁定通知提醒確認', async () => {
  seed({ 'salesHouseholds/fuyu665_A1-5F': { projectId: 'fuyu665', unitId: 'A1-5F', buyerName: '王小明', buyerPhone: '0900000000', salespersonUserKey: ['0901'] } });
  await submit('s1');
  const h = store.get('salesHouseholds/fuyu665_A1-5F');
  assert.equal(h.buyerPhone, '0900000000');
  assert.equal(h.buyerEmail, 'a@b.c');
  assert.deepEqual((await staff('overview')).rows.find(r => r.unitId === 'A1-5F').card.diff, ['電話']);
  await say('U1', messageOf(await api('formInvite', { submissionId: 's1', token: 'tA1' })));
  assert.match(JSON.stringify(sent.push[0].message), /客戶填寫的電話與銷控不同/);
});

test('解除綁定：舊的綁定碼全部作廢，換人用新的 QR Code 綁定', async () => {
  seed();
  await submit('s1');
  await submit('s2', { name: '王小明' });
  const a = await api('formInvite', { submissionId: 's1', token: 'tA1' });
  const b = await api('formInvite', { submissionId: 's2', token: 'tA1' });
  await say('U1', messageOf(a));
  const after = await staff('unbind', { unitId: 'A1-5F' });
  assert.equal(after.status, 'filled');
  assert.deepEqual(after.logs.map(l => l.action).sort(), ['autofill', 'bind', 'unbind']);
  assert.equal(after.logs.find(l => l.action === 'unbind').operatorName, '銷控乙');
  await say('U1', messageOf(b));
  assert.match(sent.reply.at(-1), /無效或已過期/);
  await assert.rejects(staff('unbind', { unitId: 'A1-5F' }), /目前沒有綁定/);
  const { invites } = await staff('createInvites', { unitIds: ['A1-5F'] });
  await say('U2', `綁定碼：${invites[0].url.split('/bind/')[1]}`);
  assert.equal(binding('A1-5F').status, 'bound');
});

test('退戶自動解除；復原同一筆退戶時恢復，已有新綁定則不動', async () => {
  seed();
  await submit('s1');
  await say('U1', messageOf(await api('formInvite', { submissionId: 's1', token: 'tA1' })));
  const hash = binding('A1-5F').userHash;
  const cancel = () => index.cancelPurchase.run({ data: { projectId: 'fuyu665', unitId: 'A1-5F', operatorName: '業務甲' } });
  const restore = id => index.restoreCancelledPurchase.run({ data: { projectId: 'fuyu665', cancelledDocId: id, operatorName: '業務甲' } });
  const cancelledId = () => [...store.keys()].filter(k => k.startsWith('cancelledPurchases/')).pop().split('/')[1];

  assert.equal((await cancel()).status, 'success');
  assert.equal(binding('A1-5F').status, 'none');
  assert.equal(binding('A1-5F').userHash, null);
  assert.equal((await staff('unitStatus', { unitId: 'A1-5F' })).binding, null);
  assert.equal((await restore(cancelledId())).status, 'success');
  assert.equal(binding('A1-5F').status, 'bound');
  assert.equal(binding('A1-5F').userHash, hash);

  await cancel();
  const id = cancelledId();
  const other = { ...binding('A1-5F'), status: 'bound', userHash: 'other' };
  store.set('lineCustomerBindings/fuyu665_A1-5F', other);
  await restore(id);
  assert.equal(binding('A1-5F').userHash, 'other');
});

test('權限：需要有效登入與本案銷控權限', async () => {
  seed();
  await assert.rejects(api('overview', { projectId: 'fuyu665' }), /重新登入/);
  await assert.rejects(staff('overview', {}, '0902', 'wrong'), /重新登入/);
  await assert.rejects(staff('overview', {}, '0904', 's4'), /銷控系統/);
  await assert.rejects(staff('overview', { projectId: 'other' }), /銷控系統/);
  assert.equal((await staff('overview', {}, '0900', 's0')).enabled, true);
});

test('沒有使用簽約客戶管理的建案：一般訊息處理後不留存；偽造簽章被拒；回覆逾時改用主動發送', async () => {
  seed();
  assert.deepEqual(await say('U1', '請問幾點開門'), { status: 200, queued: 1 });
  assert.deepEqual([...store.keys()].filter(k => /^(lineCustomerEvents|careProjects)\//.test(k)), []);
  assert.equal(sent.reply.length, 0);
  assert.equal((await line({ type: 'follow', source: { type: 'user', userId: 'U1' } }, { secret: 'bad' })).status, 401);
  replyFails = true;
  await say('U1', '綁定碼 ABCDEFGHJK');
  assert.deepEqual(sent.push.map(p => p.to), ['U1']);
});

const BOTS = { tok: { userId: 'Ubot', basicId: '@tree', displayName: '富宇森之樹' }, tok2: { userId: 'Ubot', basicId: '@tree', displayName: '富宇森之樹' }, newTok: { userId: 'Unew', basicId: '@new', displayName: '新帳號' } };
LineClient.prototype.botInfo = async function botInfo() {
  const info = BOTS[this.headers.Authorization.slice(7)];
  if (!info) throw new Error('invalid token');
  return info;
};
let endpoint = null;
LineClient.prototype.getWebhook = async () => ({ endpoint, active: true });
LineClient.prototype.setWebhook = async (url) => { endpoint = url; };
const testResults = [];
LineClient.prototype.testWebhook = async () => testResults.shift() || { success: true };
LineClient.prototype.quota = async () => ({ type: 'limited', limit: 200, used: 3 });

test('官方帳號設定：需要本案銷控權限；第一次設定、連線、只換金鑰', async () => {
  seed();
  store.delete('lineCustomerChannels/fuyu665');
  delete SECRETS.LINECUST_fuyu665_TOKEN; delete SECRETS.LINECUST_fuyu665_SECRET;
  for (const action of ['account', 'accountSave', 'accountConnect', 'accountRemove']) {
    await assert.rejects(staff(action, {}, '0904', 's4'), /銷控系統/, action);
    await assert.rejects(api(action, { projectId: 'fuyu665' }), /重新登入/, action);
  }
  assert.deepEqual(await staff('account'), { account: null });
  await assert.rejects(staff('accountSave', { accessToken: 'tok' }), /請輸入 Channel Secret/);
  await assert.rejects(staff('accountSave', { channelSecret: 'sec', accessToken: 'bad' }), /Access Token 無法使用/);
  assert.equal(store.has('lineCustomerChannels/fuyu665'), false);

  const saved = await staff('accountSave', { channelSecret: 'sec', accessToken: 'tok' });
  assert.deepEqual(saved.account, { displayName: '富宇森之樹', basicId: '@tree', pictureUrl: null, boundCount: 0 });
  assert.equal(saved.webhook.endpoint, null);
  assert.match(saved.webhookUrl, /\/customerLineWebhook$/);
  const linked = await staff('accountConnect');
  assert.deepEqual([linked.webhook.endpoint, linked.test.success], [saved.webhookUrl, true]);
  assert.equal(JSON.stringify([...store.entries()]).includes('"tok"'), false);

  // 函式剛啟動時 LINE 會回逾時：自動再測一次；其他失敗照實回報
  testResults.push({ success: false, reason: 'REQUEST_TIMEOUT' });
  assert.equal((await staff('accountConnect')).test.success, true);
  testResults.push({ success: false, statusCode: 401, reason: 'ERROR_STATUS_CODE' });
  assert.equal((await staff('accountConnect')).test.statusCode, 401);

  // 輸入錯誤時原本的金鑰不能被蓋掉
  await assert.rejects(staff('accountSave', { channelSecret: 'other', accessToken: 'bad' }), /無法使用/);
  assert.deepEqual([SECRETS.LINECUST_fuyu665_TOKEN, SECRETS.LINECUST_fuyu665_SECRET], ['tok', 'sec']);
  await staff('accountSave', { accessToken: 'tok2' });
  assert.deepEqual([SECRETS.LINECUST_fuyu665_TOKEN, SECRETS.LINECUST_fuyu665_SECRET], ['tok2', 'sec']);
  // 一個官方帳號只能用在一個建案
  await assert.rejects(staff('accountSave', { projectId: 'fuyu1015', channelSecret: 'sec', accessToken: 'tok' }, '0900', 's0'), /已用在其他建案/);
  SECRETS.LINECUST_fuyu665_TOKEN = 'tok';
});

test('換成其他官方帳號：先確認；舊綁定失效可重新綁定，換回原帳號又有效', async () => {
  seed();
  await submit('s1');
  await say('U1', messageOf(await api('formInvite', { submissionId: 's1', token: 'tA1' })));
  assert.equal((await staff('account')).account.boundCount, 1);
  await assert.rejects(staff('accountSave', { accessToken: 'newTok' }), /Channel Secret 也要一起輸入/);
  assert.deepEqual(await staff('accountSave', { channelSecret: 'sec2', accessToken: 'newTok' }), { needConfirm: true, displayName: '新帳號', boundCount: 1 });
  assert.equal(SECRETS.LINECUST_fuyu665_TOKEN, 'tok');
  const swapped = await staff('accountSave', { channelSecret: 'sec2', accessToken: 'newTok', replace: true });
  assert.deepEqual([swapped.account.basicId, swapped.account.boundCount], ['@new', 0]);
  assert.equal((await staff('unitStatus', { unitId: 'A1-5F' })).status, 'filled');

  await staff('accountSave', { channelSecret: 'sec', accessToken: 'tok' });
  assert.equal((await staff('unitStatus', { unitId: 'A1-5F' })).status, 'bound');

  await staff('accountSave', { channelSecret: 'sec2', accessToken: 'newTok', replace: true });
  assert.equal((await say('U1', '綁定碼 ABCDEFGHJK')).status, 404);
  const invite = await api('formInvite', { submissionId: 's1', token: 'tA1' });
  assert.equal(invite.status, 'active');
  await say('Uother', messageOf(invite), { bot: 'Unew', secret: 'sec2' });
  const now = await staff('unitStatus', { unitId: 'A1-5F' });
  assert.deepEqual([now.status, now.binding.lineName], ['bound', 'LINE-Uother']);

  assert.deepEqual(await staff('accountRemove'), { account: null });
  assert.equal((await staff('overview')).enabled, false);
  Object.assign(SECRETS, { LINECUST_fuyu665_TOKEN: 'tok', LINECUST_fuyu665_SECRET: 'sec' });
});

test('表單通知帶得到「連絡電話」', async () => {
  seed();
  const doc = await submit('s1');
  const axios = require('axios');
  const original = axios.post;
  const posts = [];
  axios.post = async (url, body) => { posts.push(body); return { data: {} }; };
  try {
    await index.notifyOnFormSubmission.run({ params: { submissionId: 's1' }, data: { id: 's1', data: () => doc, ref: db.doc('customFormSubmissions/s1') } });
  } finally { axios.post = original; }
  assert.ok(posts.length > 0);
  assert.match(JSON.stringify(posts[0]), /王小明 0912345678/);
});

test('雲端執行官方 LINE 函式時只載入需要的模組，且四支都能取得', () => {
  const { execFileSync } = require('node:child_process');
  const out = execFileSync(process.execPath, ['-e', "const m=require('./index.js');console.log('@@'+JSON.stringify([Object.keys(m).filter(k=>m[k].__endpoint).sort(),Object.keys(require.cache).some(k=>/node_modules.(googleapis|xlsx|pdfkit)./.test(k))]));process.exit(0)"], {
    cwd: require('node:path').join(__dirname, '..'), env: { ...process.env, FUNCTION_TARGET: 'customerLineWebhook' }, encoding: 'utf8',
  });
  assert.deepEqual(JSON.parse(out.split('@@')[1]), [['applyCustomerCardToSales', 'customerLineBinding', 'customerLineProcessEvent', 'customerLineWebhook'], false]);
});

test('沒有嘗試連到外部', () => { assert.deepEqual(blockedConnections, []); });
