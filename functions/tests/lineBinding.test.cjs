// LINE 綁定：載入真正的 functions/index.js（假 Firestore、封鎖對外連線、寄信換成記錄），
// 驗證遮罩 Email、未設定 Email、60 秒重寄限制、驗證連結可重點（回應中斷後仍顯示成功）與失敗原因。
const test = require('node:test');
const assert = require('node:assert/strict');
const nodemailer = require('nodemailer');
const { db, loadIndex } = require('./helpers/loadIndexOffline.cjs');

const sent = [];
let mailFails = false;
nodemailer.createTransport = () => ({
  sendMail: async (mail) => {
    if (mailFails) throw new Error('SMTP down');
    sent.push(mail);
  },
});

const quiet = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {}; console.warn = () => {}; console.error = () => {};
const index = loadIndex();
test.after(() => Object.assign(console, quiet));

const { store } = db;
const at = ms => ({ toDate: () => new Date(ms), toMillis: () => ms });
const seed = (extra = {}) => {
  store.clear();
  sent.length = 0;
  mailFails = false;
  Object.entries({
    'users/0986180530': { name: '楊喬竣', email: 's5eetess@gmail.com' },
    'users/0911000000': { name: '沒信箱' },
    'users/0922000000': { name: '短帳號', email: 'ab@yhaoo.com.tw' },
    ...extra,
  }).forEach(([key, value]) => store.set(key, value));
};
const call = (name, data) => index[name].run({ data });
const rejects = (promise, code, reason) => assert.rejects(promise, (error) => {
  assert.equal(error.code, code);
  if (reason) assert.equal(error.details?.reason, reason);
  return true;
});
const tokens = () => [...store.keys()].filter(key => key.startsWith('lineBindingTokens/'));

test('舊的免驗證綁定已移除；綁定流程函式都是 512MiB', () => {
  assert.equal(index.bindLineIdToUser, undefined);
  ['verifyUserByPhone', 'checkLineBindingStatus', 'initiateLineBindingVerification', 'finalizeLineBinding']
    .forEach(name => assert.equal(index[name].__endpoint.availableMemoryMb, 512, name));
});

test('驗證手機：回傳遮罩 Email（保留完整網域），未設定 Email 回空白', async () => {
  seed();
  assert.deepEqual(await call('verifyUserByPhone', { phone: '0986180530' }), { status: 'success', name: '楊喬竣', maskedEmail: 's5***@gmail.com' });
  assert.equal((await call('verifyUserByPhone', { phone: '0922000000' })).maskedEmail, 'a***@yhaoo.com.tw');
  assert.equal((await call('verifyUserByPhone', { phone: '0911000000' })).maskedEmail, '');
});

test('寄驗證信：未設定 Email 明確告知；成功回傳遮罩 Email；60 秒內重寄被擋', async () => {
  seed();
  await rejects(call('initiateLineBindingVerification', { phone: '0911000000', lineId: 'Ux' }), 'failed-precondition', 'no-email');
  await rejects(call('initiateLineBindingVerification', { phone: '0900999999', lineId: 'Ux' }), 'not-found');

  const result = await call('initiateLineBindingVerification', { phone: '0986180530', lineId: 'Uyang' });
  assert.deepEqual(result, { status: 'success', message: '驗證信已寄出', maskedEmail: 's5***@gmail.com', resendAfter: 60 });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].to, 's5eetess@gmail.com');
  assert.equal(tokens().length, 1);

  await assert.rejects(call('initiateLineBindingVerification', { phone: '0986180530', lineId: 'Uyang' }), (error) => {
    assert.equal(error.code, 'resource-exhausted');
    assert.equal(error.details.reason, 'cooldown');
    assert.ok(error.details.retryAfter > 0 && error.details.retryAfter <= 60);
    assert.match(error.message, /秒後再重新寄送/);
    return true;
  });
  assert.equal(sent.length, 1);

  // 超過 60 秒可重寄，舊連結在有效期內仍可用
  const [key] = tokens();
  store.set(key, { ...store.get(key), createdAt: at(Date.now() - 61000) });
  await call('initiateLineBindingVerification', { phone: '0986180530', lineId: 'Uyang' });
  assert.equal(sent.length, 2);
  assert.equal(tokens().length, 2);
});

test('寄驗證信：過期連結順便清掉；寄信失敗時不留下連結並回傳 send-failed', async () => {
  seed({
    'lineBindingTokens/old': { phone: '0986180530', lineId: 'Uyang', status: 'pending', createdAt: at(Date.now() - 3600000), expiresAt: at(Date.now() - 2700000) },
  });
  mailFails = true;
  await rejects(call('initiateLineBindingVerification', { phone: '0986180530', lineId: 'Uyang' }), 'unavailable', 'send-failed');
  assert.deepEqual(tokens(), []);
});

test('完成綁定：成功後連結標記已使用；重點同一連結仍顯示成功（回應中斷的情況）', async () => {
  seed();
  await call('initiateLineBindingVerification', { phone: '0986180530', lineId: 'Uyang' });
  const token = tokens()[0].split('/')[1];
  assert.match(sent[0].html, new RegExp(`verify-line-binding\\?token=${token}`));

  const first = await call('finalizeLineBinding', { token });
  assert.equal(first.status, 'success');
  assert.equal(first.name, '楊喬竣');
  assert.equal(store.get('users/0986180530').lineId, 'Uyang');
  assert.equal(store.get(`lineBindingTokens/${token}`).status, 'used');

  const again = await call('finalizeLineBinding', { token });
  assert.equal(again.status, 'success');
  assert.equal(again.alreadyBound, true);

  // 之後被解除綁定或改綁別的 LINE：舊連結不會再綁回去
  store.set('users/0986180530', { ...store.get('users/0986180530'), lineId: 'Uother' });
  await rejects(call('finalizeLineBinding', { token }), 'failed-precondition', 'used');
  assert.equal(store.get('users/0986180530').lineId, 'Uother');
});

test('完成綁定：無效、過期各自回傳原因', async () => {
  seed({
    'lineBindingTokens/expired': { phone: '0986180530', lineId: 'Uyang', status: 'pending', createdAt: at(Date.now() - 1800000), expiresAt: at(Date.now() - 900000) },
    'lineBindingTokens/ghost': { phone: '0900999999', lineId: 'Uyang', status: 'pending', createdAt: at(Date.now()), expiresAt: at(Date.now() + 900000) },
  });
  await rejects(call('finalizeLineBinding', { token: 'nope' }), 'not-found', 'invalid');
  await rejects(call('finalizeLineBinding', { token: 'expired' }), 'failed-precondition', 'expired');
  assert.equal(store.has('lineBindingTokens/expired'), false);
  await rejects(call('finalizeLineBinding', { token: 'ghost' }), 'not-found', 'invalid');
  assert.equal(store.get('users/0986180530').lineId, undefined);
});
