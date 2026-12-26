// 簽約客戶管理：載入真正的 functions/index.js（假 Firestore、封鎖對外連線、LINE／簡訊／Storage 換成記錄）
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const axios = require('axios');
const { db, loadIndex, blockedConnections } = require('./helpers/loadIndexOffline.cjs');

const secrets = require('../salesAi/secrets');
const SECRETS = { LINEAI_ENC_KEY: crypto.randomBytes(32).toString('base64'), LINECUST_p1_TOKEN: 'tok', LINECUST_p1_SECRET: 'sec' };
secrets.getSecret = async name => SECRETS[name] || '';
process.env.EVERY8D_UID = 'uid'; process.env.EVERY8D_PWD = 'pwd';

const files = new Map();
const storage = require('firebase-admin/storage');
const storagePath = require.resolve('firebase-admin/storage');
require.cache[storagePath].exports = new Proxy(storage, { get: (t, k) => (k === 'getStorage' ? () => ({ bucket: () => ({ file: name => ({
  save: async (buf) => { files.set(name, buf); }, download: async () => { if (!files.has(name)) throw new Error('missing'); return [files.get(name)]; }, delete: async () => { files.delete(name); },
}) }) }) : t[k]) });

const { LineClient, LineApiError } = require('../lineAi/line');
const calls = { reply: [], push: [], staff: [], sms: [], read: [], menu: [] };
const fail = { push: null, reply: null, sms: null };
let quota = { type: 'limited', limit: 200, used: 0 };
let content = { buffer: Buffer.from([0xFF, 0xD8, 0xFF, 1, 2, 3, 4, 5, 6, 7]), contentType: 'image/jpeg' };
LineClient.prototype.userProfile = async id => ({ displayName: `LINE-${id}`, pictureUrl: `https://pic/${id}` });
LineClient.prototype.reply = async (token, messages) => { if (fail.reply) throw fail.reply; calls.reply.push({ token, messages }); };
LineClient.prototype.push = async (to, messages) => { calls.staff.push({ to, messages }); };
LineClient.prototype.quota = async () => quota;
LineClient.prototype.content = async () => content;
const retryKeys = new Set();
LineClient.prototype.send = async function send(method, path, body, label, headers = {}) {
  if (path === '/message/push') {
    if (fail.push) { const e = typeof fail.push === 'function' ? fail.push(body) : fail.push; if (e) throw e; }
    const key = headers['X-Line-Retry-Key'];
    if (retryKeys.has(key)) throw new LineApiError('conflict', 409);
    retryKeys.add(key);
    calls.push.push(body);
    return {};
  }
  if (path === '/chat/markAsRead') { calls.read.push(body.markAsReadToken); return {}; }
  if (/richmenu/.test(path)) { calls.menu.push(`${method} ${path}`); if (path === '/richmenu') calls.menuBody = body; return { richMenuId: 'menu1' }; }
  throw new Error(`unexpected ${method} ${path}`);
};
axios.post = async (url, body) => {
  if (/e8d/.test(url)) { if (fail.sms) throw fail.sms; calls.sms.push(body.RecipientDataList[0]); return { data: { Result: true } }; }
  if (/richmenu/.test(url)) return { data: {} };
  throw new Error(`unexpected post ${url}`);
};
axios.get = async (url, opts) => {
  if (/verify/.test(url)) { if (!/^cust-/.test(opts.params.access_token)) throw Object.assign(new Error('bad'), { response: { status: 400 } }); return { data: { client_id: '2008257338', expires_in: 100 } }; }
  if (/v2\/profile/.test(url)) return { data: { userId: opts.headers.Authorization.slice('Bearer cust-'.length) } };
  throw new Error(`unexpected get ${url}`);
};

const quiet = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {}; console.warn = () => {}; console.error = () => {};
const index = loadIndex();
test.after(() => Object.assign(console, quiet));

const { store } = db;
const { Timestamp } = require('@google-cloud/firestore');
const channels = require('../customerLine/channels');
const bindings = require('../customerLine/store');
const hooks = require('../customerCare/hooks');
const { handleFile } = require('../customerCare/assets');
const { taipeiToday } = require('../utils/paymentRecordStatus');
db.now = () => Timestamp.now();

const day = n => taipeiToday(new Date(Date.now() + n * 86400000));
const CARE = '簽約客戶管理';
const household = (unitId, buyerName, extra = {}) => ({ projectId: 'p1', unitId, building: unitId[0], floor: unitId.slice(-1), buyerName, buyerPhone: '0912345678', salesperson: ['業務甲'], salesStatus_backend: '已簽約', paymentRecords: [], ...extra });
const user = (name, session, lineId, roles = []) => ({ name, roles, activeSessionId: session, lineId });
const perm = (...systems) => ({ permissions: { p1: { systems } } });

async function bind(unitId, lineUserId, extra = {}) {
  const profileEnc = await require('../lineAi/crypto').encrypt(JSON.stringify({ lineUserId, name: `LINE-${lineUserId}`, pictureUrl: null }));
  store.set(`lineCustomerBindings/p1_${unitId}`, { projectId: 'p1', unitId, status: 'bound', botUserId: 'Ubot', userHash: await bindings.userHash('Ubot', lineUserId), profileEnc, via: 'qr', boundAt: Timestamp.now(), blocked: false, ...extra });
}

async function seed(extra = {}) {
  store.clear(); files.clear(); retryKeys.clear(); channels.invalidate();
  Object.values(calls).filter(Array.isArray).forEach((list) => { list.length = 0; });
  Object.assign(fail, { push: null, reply: null, sms: null });
  quota = { type: 'limited', limit: 200, used: 0 };
  Object.entries({
    'projects/p1': { name: '測試建案', isPublished: true },
    'lineCustomerChannels/p1': { displayName: '測試官方', basicId: '@test', botUserId: 'Ubot' },
    'users/admin': user('管理員', 's', 'Uadmin', ['系統管理員']), 'users/care1': user('客服甲', 's', 'Ucare1'), 'users/care2': user('客服乙', 's', 'Ucare2'),
    'users/sales': user('業務甲', 's', 'Usales'), 'users/old': user('舊權限', 's', 'Uold'), 'users/quote': user('報價丙', 's', 'Uquote'),
    'userPermissions/care1': perm(CARE), 'userPermissions/care2': perm(CARE), 'userPermissions/sales': perm('銷控系統'), 'userPermissions/old': perm('客戶管理', '客資系統-銷售'), 'userPermissions/quote': perm('報價系統'), 'userPermissions/admin': perm(CARE),
    'salesHouseholds/p1_A1': household('A1', '王小明', { paymentRecords: [
      { id: 'r0', period: '訂金', date: day(-60), amount: 100000, expectedAmount: 100000 }, { id: 'r1', period: '第1期', note: '內部：客戶難搞', expectedDate: day(7), expectedAmount: 500000 }, { id: 'r2', period: '第2期', expectedDate: day(90), expectedAmount: 300000 }] }),
    'salesHouseholds/p1_A2': household('A2', '林美麗', { buyerPhone: '0922333444', paymentRecords: [{ id: 'r9', period: '第1期', expectedDate: day(-5), expectedAmount: 200000 }] }),
    'salesHouseholds/p1_A3': household('A3', '陳大同', { buyerPhone: '02-23456789' }), 'salesHouseholds/p1_B1': household('B1', '王小明'), 'salesHouseholds/p1_C1': household('C1', null, { salesStatus_backend: '' }),
    ...extra,
  }).forEach(([k, v]) => store.set(k, v));
  await call('boot');
}
const call = (action, data = {}, key = 'care1') => index.customerCareApi.run({ data: { action, projectId: 'p1', userKey: key, sessionId: 's', ...data } });
const portal = (action, data = {}, lineUserId = 'U1') => index.customerCarePortal.run({ data: { action, projectId: 'p1', accessToken: `cust-${lineUserId}`, ...data } });
const schedule = () => require('../customerCare/schedule').runSchedule();
let seq = 0;
async function event(e) {
  seq += 1;
  const { encrypt } = require('../lineAi/crypto');
  const data = { botUserId: 'Ubot', eventEnc: await encrypt(JSON.stringify({ timestamp: Date.now(), replyToken: `rt${seq}`, ...e })) };
  await index.customerLineProcessEvent.run({ data: { id: `e${seq}`, data: () => data, ref: { delete: async () => {} } } });
}
const say = (userId, message, extra = {}) => event({ type: 'message', source: { type: 'user', userId }, message: { id: `m${seq + 1}`, type: 'text', markAsReadToken: `read${seq + 1}`, ...(typeof message === 'string' ? { text: message } : message) }, ...extra });
const threadOf = async (id) => (await call('threads')).threads.find(t => t.id === id);
const hashOf = id => bindings.userHash('Ubot', id);
const cid = () => `client_${++seq}_xx`;
const unitDoc = id => store.get(`careProjects/p1/units/${id}`);
const row = async id => (await call('overview')).rows.find(r => r.unitId === id);
const PRIVATE = /王小明|林美麗|0912345678|0922333444|請問|內部備註內容|難搞|LINE-U/;
const careDump = () => JSON.stringify([...store.entries()].filter(([k]) => /^care/.test(k)));

test('權限：只有「簽約客戶管理」能用；舊的「客戶管理」、銷控、報價都不行；試用帳號不行；銷售只能移交', async () => {
  await seed();
  for (const key of ['sales', 'old', 'quote']) for (const action of ['boot', 'overview', 'threads', 'unit', 'logs', 'send', 'noticeCreate']) await assert.rejects(call(action, { unitId: 'A1' }, key), /簽約客戶管理/, `${key} ${action}`);
  await assert.rejects(call('overview', { sessionId: 'x' }), /登入/);
  store.set('users/trial', { ...user('試用', 's', 'Ut'), isTrial: true }); store.set('userPermissions/trial', perm(CARE));
  await assert.rejects(call('overview', {}, 'trial'), /試用/);
  assert.equal((await call('boot', {}, 'admin')).projectName, '測試建案');
  assert.deepEqual((await call('projects')).projects.map(p => p.id), ['p1']);
  assert.deepEqual((await call('projects', {}, 'old')).projects, []);
  await assert.rejects(call('handover', { unitId: 'A1', note: 'x' }, 'old'), /權限/);
  await assert.rejects(call('nope'), /不支援/);
  await assert.rejects(call('constructor'), /不支援/);
});

test('本案還沒有人有客服權限：銷售端不顯示移交，也不建立任何資料', async () => {
  await seed();
  [...store.keys()].filter(k => /^care/.test(k)).forEach(k => store.delete(k));
  for (const key of ['admin', 'care1', 'care2']) store.set(`userPermissions/${key}`, perm('銷控系統'));
  assert.deepEqual(await call('handoverInfo', { unitId: 'A1' }, 'sales'), { enabled: false });
  assert.deepEqual([...store.keys()].filter(k => /^care/.test(k)), []);
  store.set('userPermissions/care1', perm(CARE));
  assert.equal((await call('handoverInfo', { unitId: 'A1' }, 'sales')).enabled, true);
});

test('上線時已簽約的戶別算已接手；之後簽約的要移交、接手；總覽不回傳未簽約戶的個資', async () => {
  await seed();
  assert.equal((await row('A1')).state, 'active');
  const empty = await row('C1');
  assert.deepEqual(Object.keys(empty).sort(), ['building', 'customer', 'floor', 'salesStatus', 'unitId']);
  await assert.rejects(call('unit', { unitId: 'C1' }), /不是已簽約/);
  store.set('salesHouseholds/p1_C1', household('C1', '趙新客'));
  assert.equal((await row('C1')).state, 'pending');
  assert.equal((await call('handoverInfo', { unitId: 'C1' }, 'sales')).customer, true);
  const info = await call('handover', { unitId: 'C1', note: '客戶要求下班後聯絡' }, 'quote');
  assert.deepEqual([info.state, info.note, info.byName], ['handed', '客戶要求下班後聯絡', '報價丙']);
  assert.deepEqual(calls.staff.map(s => s.to).sort(), ['Ucare1', 'Ucare2']);
  assert.match(JSON.stringify(calls.staff[0].messages), /客戶要求下班後聯絡/);
  await call('accept', { unitIds: ['C1'] });
  const r = await row('C1');
  assert.deepEqual([r.state, r.assigneeName], ['active', '客服甲']);
  await call('assign', { unitIds: ['A1', 'A2'], assigneeKey: 'care2' });
  assert.equal((await row('A2')).assigneeName, '客服乙');
  await assert.rejects(call('assign', { unitIds: ['A1'], assigneeKey: 'sales' }), /簽約客戶管理/);
  assert.equal(PRIVATE.test(careDump()), false);
});

test('來訊：加密儲存、通知負責客服、10 分鐘內合併；關閉通知改通知其他人；已讀', async () => {
  await seed();
  await bind('A1', 'U1');
  await call('assign', { unitIds: ['A1'], assigneeKey: 'care1' });
  await say('U1', '請問何時對保');
  const id = await hashOf('U1');
  const t = await threadOf(id);
  assert.deepEqual([t.unitIds, t.needsReply, t.pendingCount, t.preview], [['A1'], true, 1, '請問何時對保']);
  assert.deepEqual(calls.staff.map(s => s.to), ['Ucare1']);
  assert.match(JSON.stringify(calls.staff[0].messages), /careThread/);
  await say('U1', '在嗎');
  assert.equal(calls.staff.length, 1);
  assert.equal((await row('A1')).pendingCount, 2);
  await schedule();
  assert.equal(calls.staff.length, 1);
  const key = `careProjects/p1/threads/${id}`;
  store.set(key, { ...store.get(key), notifyDueAt: Timestamp.fromMillis(Date.now() - 1) });
  await schedule(); await schedule();
  assert.equal(calls.staff.length, 2);
  await call('mute', { muted: true });
  store.set(key, { ...store.get(key), notifyDueAt: Timestamp.fromMillis(Date.now() - 1) });
  await schedule();
  assert.equal(calls.staff.at(-1).to, 'Ucare2');
  const { messages } = await call('messages', { threadId: id });
  assert.deepEqual(messages.map(m => m.body.text), ['請問何時對保', '在嗎']);
  assert.equal(calls.read.length, 1);
  assert.equal(PRIVATE.test(careDump()), false);
});

test('回覆：45 秒內用免費回覆；憑證失效改主動發送；重複送出只發一次；失敗可重送；標記已處理', async () => {
  await seed();
  await bind('A1', 'U1');
  await say('U1', '請問');
  const threadId = await hashOf('U1');
  const first = { threadId, items: [{ type: 'text', text: '您好' }], clientId: cid() };
  assert.equal((await call('send', first)).messages[0].status, 'sent');
  assert.deepEqual([calls.reply.length, calls.push.length, (await threadOf(threadId)).needsReply], [1, 0, false]);
  await call('send', first);
  assert.deepEqual([calls.reply.length, calls.push.length], [1, 0]);
  await call('send', { threadId, items: [{ text: '第二則' }], clientId: cid() });
  assert.equal(calls.push.length, 1);
  await say('U1', '再問');
  fail.reply = new LineApiError('Invalid reply token', 400);
  await call('send', { threadId, items: [{ text: '第三則' }], clientId: cid() });
  assert.equal(calls.push.length, 2);
  await say('U1', '又問');
  fail.reply = new LineApiError('timeout', null);
  const broken = { threadId, items: [{ text: '第四則' }], clientId: cid() };
  const failed = await call('send', broken);
  assert.equal(failed.messages[0].status, 'failed');
  assert.equal(calls.push.length, 2);
  assert.equal((await threadOf(threadId)).needsReply, true);
  assert.equal((await call('send', broken)).messages[0].status, 'sent');
  assert.equal(calls.push.length, 3);
  assert.equal((await call('messages', { threadId })).messages.filter(m => m.body.text === '第四則').length, 1);
  await say('U1', '最後'); await call('markHandled', { threadId });
  assert.equal((await threadOf(threadId)).needsReply, false);
  await assert.rejects(call('send', { threadId, items: [{ text: ' ' }], clientId: cid() }), /請輸入訊息/);
  await assert.rejects(call('send', { unitId: 'A2', items: [{ text: 'x' }], clientId: cid() }), /還沒有綁定/);
  assert.ok((await call('logs')).logs.some(l => l.action === 'send-failed'));
});

const fetchFile = async (url, headers = {}) => {
  const res = { headers: {}, code: 200, body: null, set(k, v) { this.headers[k] = v; }, status(c) { this.code = c; return this; }, type() { return this; }, send(b) { this.body = b; return this; }, end() { return this; } };
  await handleFile({ method: 'GET', query: Object.fromEntries(new URL(url).searchParams), get: k => headers[k.toLowerCase()] }, res);
  return res;
};

test('圖片與檔案：加密保存、簽章網址、分段讀取、收回時刪除；文件用卡片傳送並記錄開啟', async () => {
  await seed();
  await bind('A1', 'U1');
  await say('U1', { type: 'image', id: 'img1' });
  const threadId = await hashOf('U1');
  const [m] = (await call('messages', { threadId })).messages;
  assert.equal(m.type, 'image');
  assert.equal([...files.values()][0].includes(content.buffer), false);
  const ok = await fetchFile(m.asset.url);
  assert.deepEqual([ok.code, ok.headers['Content-Type'], ok.body.equals(content.buffer)], [200, 'image/jpeg', true]);
  const part = await fetchFile(m.asset.url, { range: 'bytes=2-4' });
  assert.deepEqual([part.code, part.headers['Content-Range'], part.body.length], [206, 'bytes 2-4/10', 3]);
  assert.equal((await fetchFile(m.asset.url.replace(/k=.{4}/, 'k=0000'))).code, 404);
  assert.equal((await fetchFile(m.asset.url.replace('s=s', 's=c'))).code, 404);
  assert.equal((await fetchFile(m.asset.url.replace(/e=\d+/, 'e=99999999999999'))).code, 404);
  await event({ type: 'unsend', source: { type: 'user', userId: 'U1' }, unsend: { messageId: 'img1' } });
  assert.equal((await call('messages', { threadId })).messages[0].type, 'unsent');
  assert.equal(files.size, 0);
  assert.equal((await fetchFile(m.asset.url)).code, 404);
  const pdf = await call('upload', { name: '合約附件.pdf', mime: 'application/pdf', base64: Buffer.from('%PDF-1.4 test').toString('base64') });
  await call('send', { threadId, items: [{ type: 'asset', assetId: pdf.id }], clientId: cid() });
  const sent = (calls.reply[0] || calls.push[0]).messages[0];
  assert.equal(sent.type, 'flex');
  const url = sent.contents.footer.contents[0].action.uri;
  assert.match(url, /openExternalBrowser=1/);
  assert.equal((await fetchFile(url)).code, 200);
  assert.equal((await call('messages', { threadId })).messages.at(-1).asset.openCount, 1);
  await assert.rejects(call('upload', { name: 'x.exe', base64: 'AAAA' }), /不支援/);
  await assert.rejects(call('upload', { name: 'x.svg', base64: 'AAAA' }), /不支援/);
});

const targets = (...ids) => ids.map(unitId => ({ unitId }));
test('兩個客服同時按重送：只有一個成功，簡訊不會重複發', async () => {
  await seed();
  fail.sms = Object.assign(new Error('拒絕'), { response: { status: 500 } });
  const { id } = await call('noticeCreate', { clientId: cid(), type: 'text', title: '停水通知', body: '{姓名} 您好', targets: [{ unitId: 'A2' }], sms: true });
  const failed = (await call('notice', { id })).results.filter(r => r.status === 'failed');
  assert.equal(failed.length, 1); assert.equal(calls.sms.length, 0);
  fail.sms = null;
  const tries = await Promise.allSettled([call('noticeRetry', { id }), call('noticeRetry', { id }, 'care2')]);
  assert.deepEqual(tries.map(t => t.status).sort(), ['fulfilled', 'rejected']);
  assert.equal(calls.sms.length, 1);
  assert.equal((await call('notice', { id })).notice.counts.sent, 1);
});

test('批次通知：預覽、同一人多戶合併、簡訊、略過原因、額度不足不發、重複送出不重發', async () => {
  await seed();
  await bind('A1', 'U1'); await bind('B1', 'U1');
  const data = { type: 'text', title: '工程進度', body: '{建案} 本月進度', targets: targets('A1', 'B1', 'A2', 'A3', 'C1'), sms: true };
  const p = await call('noticePreview', data);
  assert.deepEqual(p.recipients.map(r => [r.channel, r.unitIds]), [['line', ['A1', 'B1']], ['sms', ['A2']]]);
  assert.deepEqual(p.skipped.map(s => s.unitId), ['A3', 'C1']);
  assert.match(p.skipped[0].reason, /手機號碼無效/);
  assert.deepEqual([p.usage, p.quota.remaining, p.sample.texts], [{ line: 1, sms: 1 }, 200, ['測試建案 本月進度']]);
  await call('noticeTest', data);
  assert.equal(calls.staff.at(-1).to, 'Ucare1');
  const clientId = cid();
  const { id } = await call('noticeCreate', { ...data, clientId });
  await call('noticeCreate', { ...data, clientId });
  assert.deepEqual([calls.push.length, calls.sms.length, calls.sms[0].Param], [1, 1, '【測試建案】測試建案 本月進度']);
  const d = await call('notice', { id });
  assert.deepEqual([d.notice.status, d.notice.counts.sent, d.notice.counts.skipped], ['done', 2, 2]);
  assert.equal((await call('messages', { threadId: await hashOf('U1') })).messages[0].type, 'notice');
  quota = { type: 'limited', limit: 200, used: 200 };
  const low = await call('noticeCreate', { ...data, clientId: cid() });
  const failed = (await call('notice', { id: low.id })).notice;
  assert.deepEqual([failed.status, calls.push.length], ['failed', 1]);
  assert.match(failed.error, /剩 0 則/);
  quota = { type: 'none' };
  await call('noticeRetry', { id: low.id });
  assert.equal(calls.push.length, 2);
  await call('noticeCreate', { ...data, body: '{姓名} {戶別}', sms: false, clientId: cid() });
  assert.deepEqual(calls.push.at(-1).messages.map(m => m.text), ['王小明 A1', '王小明 B1']);
  assert.equal(PRIVATE.test(careDump()), false);
});

test('發送失敗與中斷：只重送失敗的人；中斷的簡訊標示無法確定、不重發', async () => {
  await seed();
  await bind('A1', 'U1'); await bind('A2', 'U2');
  fail.push = body => (body.to === 'U2' ? new LineApiError('server error', 500) : null);
  const { id } = await call('noticeCreate', { type: 'text', body: '通知', targets: targets('A1', 'A2'), clientId: cid() });
  assert.deepEqual((await call('notice', { id })).results.map(r => [r.unitIds[0], r.status]), [['A2', 'failed'], ['A1', 'sent']]);
  fail.push = null;
  await call('noticeRetry', { id });
  assert.deepEqual(calls.push.map(p => p.to), ['U1', 'U2']);
  store.delete('lineCustomerBindings/p1_A2');
  const sms = await call('noticeCreate', { type: 'text', body: '簡訊', sms: true, targets: targets('A1', 'A2'), clientId: cid() });
  const base = `careProjects/p1/notices/${sms.id}`;
  store.set(`${base}/results/s_A2`, { ...store.get(`${base}/results/s_A2`), status: 'sending' });
  store.set(base, { ...store.get(base), status: 'sending', leaseUntil: Timestamp.fromMillis(Date.now() - 1) });
  await schedule();
  assert.equal(calls.sms.length, 1);
  assert.equal((await call('notice', { id: sms.id })).results.find(r => r.unitIds[0] === 'A2').status, 'uncertain');
});

test('預約發送：到時間才發、依當下資料決定；可取消', async () => {
  await seed();
  await bind('A1', 'U1');
  const at = new Date(Date.now() + 3600000).toISOString();
  const a = await call('noticeCreate', { type: 'payment', body: '', targets: targets('A1', 'A2'), scheduledAt: at, clientId: cid() });
  const b = await call('noticeCreate', { type: 'text', body: '取消我', targets: targets('A1'), scheduledAt: at, clientId: cid() });
  await call('noticeCancel', { id: b.id });
  await schedule();
  assert.equal(calls.push.length, 0);
  await bind('A2', 'U2');
  const key = `careProjects/p1/notices/${a.id}`;
  for (const id of [a.id, b.id]) store.set(`careProjects/p1/notices/${id}`, { ...store.get(`careProjects/p1/notices/${id}`), scheduledAt: Timestamp.fromMillis(Date.now() - 1) });
  await schedule(); await schedule();
  assert.deepEqual(calls.push.map(p => p.to).sort(), ['U1', 'U2']);
  assert.equal(store.get(key).status, 'done');
  const card = JSON.stringify(calls.push.find(p => p.to === 'U1').messages);
  assert.match(card, /第1期/); assert.match(card, /NT\$ 500,000/); assert.doesNotMatch(card, /難搞/);
  await assert.rejects(call('noticeCancel', { id: a.id }), /已經開始發送/);
  await assert.rejects(call('noticeCreate', { type: 'text', body: 'x', targets: targets('A1'), scheduledAt: new Date(0).toISOString(), clientId: cid() }), /需晚於現在/);
});

test('繳款提醒：預設關閉；到期前 7 天自動發、同一天只發一次、暫停的不發；逾期只列清單', async () => {
  await seed();
  await bind('A1', 'U1'); await bind('A2', 'U2');
  const { runAutoReminder } = require('../customerCare/notices');
  const noon = new Date(`${day(0)}T12:00:00+08:00`);
  assert.equal(await runAutoReminder(db, 'p1', noon), null);
  await call('settingsSave', { reminder: { enabled: true }, bankInfo: '測試銀行 123' });
  assert.equal(await runAutoReminder(db, 'p1', new Date(`${day(0)}T09:00:00+08:00`)), null);
  await call('remindPaused', { unitId: 'A1', paused: true });
  assert.equal(await runAutoReminder(db, 'p1', noon), null);
  store.set('careProjects/p1', { ...store.get('careProjects/p1'), autoReminderDay: null });
  await call('remindPaused', { unitId: 'A1', paused: false });
  assert.ok(await runAutoReminder(db, 'p1', noon));
  assert.equal(await runAutoReminder(db, 'p1', noon), null);
  store.set('careProjects/p1', { ...store.get('careProjects/p1'), autoReminderDay: null });
  await runAutoReminder(db, 'p1', noon);
  assert.deepEqual(calls.push.map(p => p.to), ['U1']);
  assert.match(JSON.stringify(calls.push[0].messages), /測試銀行 123/);
  assert.match(JSON.stringify(calls.push[0].messages), /myHome=p1&tab=payments&unit=A1"/);
  const { rows } = await call('overdue');
  assert.deepEqual(rows.map(r => [r.unitId, r.recordId, r.daysLate, r.remindedAt]), [['A2', 'r9', 5, null]]);
  await call('noticeCreate', { kind: 'overdue', type: 'payment', targets: [{ unitId: 'A2', recordId: 'r9' }], clientId: cid() });
  assert.equal(calls.push.at(-1).to, 'U2');
  assert.ok((await call('overdue')).rows[0].remindedAt);
});

test('客戶自助查詢：只看得到自己的戶別、沒有內部資料；匯款證明與提出問題會通知客服', async () => {
  await seed();
  await bind('A1', 'U1');
  await call('noteAdd', { unitId: 'A1', text: '內部備註內容' });
  const pdf = await call('upload', { name: '合約.pdf', base64: Buffer.from('%PDF-1.4').toString('base64') });
  assert.deepEqual(await call('docAdd', { unitIds: ['A1'], docs: [{ assetId: pdf.id, title: '合約影本' }] }), { notifyError: null });
  assert.equal(calls.push.length, 0, '沒有勾選就不通知');
  await assert.rejects(portal('home', { accessToken: 'zzz' }), /重新開啟/);
  assert.deepEqual([(await portal('home', {}, 'U9')).bound, (await portal('home', {}, 'U9')).units], [false, []]);
  const home = await portal('home');
  assert.deepEqual([home.units.map(u => u.unitId), home.units[0].planned.map(r => r.period), home.units[0].docs.map(d => d.title)], [['A1'], ['第1期', '第2期'], ['合約影本']]);
  assert.doesNotMatch(JSON.stringify(home), /內部備註|難搞|客服甲/);
  const file = await portal('upload', { name: '匯款.jpg', base64: content.buffer.toString('base64') });
  const clientId = cid();
  await assert.rejects(portal('proof', { unitId: 'A2', recordId: 'r9', assetId: file.id, clientId }), /沒有綁定/);
  await assert.rejects(portal('proof', { unitId: 'A1', recordId: 'r1', assetId: pdf.id, clientId }), /重新上傳/);
  const after = await portal('proof', { unitId: 'A1', recordId: 'r1', assetId: file.id, clientId });
  await portal('proof', { unitId: 'A1', recordId: 'r1', assetId: file.id, clientId });
  assert.ok(after.units[0].proofs.r1);
  const threadId = await hashOf('U1');
  const { messages } = await call('messages', { threadId });
  assert.deepEqual(messages.map(m => [m.type, m.kind, m.recordId, m.unitId]), [['image', 'proof', 'r1', 'A1']]);
  assert.match((await threadOf(threadId)).preview, /匯款證明/);
  calls.staff.length = 0;
  const withCase = await portal('caseCreate', { unitId: 'A1', title: '廚房漏水', text: '水槽下方', type: '驗屋修繕', assetIds: [] });
  assert.equal(calls.staff.length, 2);
  const [c] = (await call('cases', { open: true })).cases;
  assert.deepEqual([c.no, c.title, c.source], [1, '廚房漏水', 'customer']);
  await call('caseUpdate', { id: c.id, text: '內部：先問工務', public: false });
  const updated = await call('caseUpdate', { id: c.id, text: '師傅週五到', status: 'waiting', public: true, notify: true });
  assert.equal(updated.notifyError, null);
  assert.equal(calls.push.length, 1);
  assert.match(JSON.stringify(calls.push[0]), /myHome=p1&tab=cases&unit=A1"/);
  const mine = (await portal('home')).units[0].cases[0];
  assert.deepEqual([mine.status, mine.updates.map(u => u.text)], ['waiting', ['師傅週五到']]);
  await portal('caseReply', { id: c.id, text: '好的' });
  assert.equal((await call('case', { id: c.id })).status, 'doing');
  await assert.rejects(portal('caseReply', { id: c.id, text: 'x' }, 'U9'), /沒有綁定/);
  assert.equal(withCase.units[0].cases.length, 1);
});

test('文件通知：多個檔案合成一則並寫進對話；未綁定、封鎖、發送失敗時文件仍保留並回報原因', async () => {
  await seed();
  await bind('A1', 'U1');
  await bind('A3', 'U3', { blocked: true });
  const pdf = async name => (await call('upload', { name, base64: Buffer.from('%PDF-1.4').toString('base64') })).id;
  const docs = [{ assetId: await pdf('合約.pdf'), title: '合約影本' }, { assetId: await pdf('平面圖.pdf'), title: '' }];
  await assert.rejects(call('docAdd', { unitIds: ['A1'], docs: [], notify: true }), /請選擇檔案/);
  await assert.rejects(call('docAdd', { unitIds: ['A1'], docs: [docs[0], { assetId: 'nope' }], notify: true }), /檔案已不存在/);
  assert.equal((await call('unit', { unitId: 'A1' })).docs.length, 0, '有檔案失效時整批都不新增');
  assert.deepEqual(await call('docAdd', { unitIds: ['A1'], docs, notify: true }), { notifyError: null });
  assert.equal(calls.push.length, 1);
  const sent = JSON.stringify(calls.push[0]);
  assert.match(sent, /合約影本/); assert.match(sent, /平面圖\.pdf/); assert.match(sent, /myHome=p1&tab=docs&unit=A1"/);
  const { messages } = await call('messages', { threadId: await hashOf('U1') });
  assert.deepEqual(messages.map(m => [m.type, m.byName, m.body.title, m.body.text]), [['notice', '客服甲', '新文件', '合約影本\n平面圖.pdf']]);
  assert.match((await call('docAdd', { unitIds: ['A2'], docs, notify: true })).notifyError, /A2 客戶沒有綁定/);
  assert.match((await call('docAdd', { unitIds: ['A3'], docs, notify: true })).notifyError, /A3 客戶已封鎖/);
  fail.push = new LineApiError('You have reached your monthly limit.', 429);
  assert.match((await call('docAdd', { unitIds: ['A1'], docs: [docs[0]], notify: true })).notifyError, /額度已用完/);
  assert.deepEqual([(await call('unit', { unitId: 'A2' })).docs.length, (await call('unit', { unitId: 'A3' })).docs.length, (await call('unit', { unitId: 'A1' })).docs.length], [2, 2, 3]);
  const actions = (await call('logs', { unitId: 'A1' })).logs.map(l => l.action).filter(a => /^doc/.test(a)).sort();
  assert.deepEqual(actions, ['doc-add', 'doc-add', 'doc-notify', 'doc-notify-failed']);
});

test('銀行貸款：客戶端標示為銀行撥款，不能上傳匯款證明', async () => {
  await seed();
  await bind('B1', 'U5');
  store.set('salesHouseholds/p1_B1', household('B1', '王小明', { paymentRecords: [{ id: 'bk', period: '銀行貸款', expectedDate: day(-3), expectedAmount: 8000000 }, { id: 'n1', period: '交屋款', expectedDate: day(20), expectedAmount: 100000 }] }));
  const { planned } = (await portal('home', {}, 'U5')).units[0];
  assert.deepEqual(planned.map(r => [r.id, r.state]), [['bk', 'bank'], ['n1', 'upcoming']]);
  const file = await portal('upload', { name: '匯款.jpg', base64: content.buffer.toString('base64') }, 'U5');
  await assert.rejects(portal('proof', { unitId: 'B1', recordId: 'bk', assetId: file.id, clientId: cid() }, 'U5'), /銀行撥款/);
  await portal('proof', { unitId: 'B1', recordId: 'n1', assetId: file.id, clientId: cid() }, 'U5');
});

test('退戶：移出總覽、舊買方不能再查詢；新買方看不到舊資料；復原後恢復', async () => {
  await seed();
  await bind('A1', 'U1');
  await call('noteAdd', { unitId: 'A1', text: '內部備註內容' });
  await call('caseCreate', { unitId: 'A1', title: '舊案件' });
  await call('assign', { unitIds: ['A1'], assigneeKey: 'care2' });
  const before = store.get('salesHouseholds/p1_A1');
  await index.cancelPurchase.run({ data: { projectId: 'p1', unitId: 'A1', docId: 'p1_A1', operatorName: '業務甲', cancellationDate: day(0), reason: 'x', cancellationReason: 'x' } });
  assert.equal(unitDoc('A1').state, 'closed');
  assert.equal((await row('A1')).customer, false);
  assert.equal((await portal('home')).bound, false);
  const cancelled = [...store.keys()].find(k => /^cancelledPurchases\//.test(k)).split('/')[1];
  store.set('salesHouseholds/p1_A1', household('A1', '新買方'));
  const fresh = await row('A1');
  assert.deepEqual([fresh.state, fresh.assigneeKey, fresh.openCases], ['pending', null, 0]);
  const detail = await call('unit', { unitId: 'A1' });
  assert.deepEqual([detail.notes, detail.cases], [[], []]);
  store.set('salesHouseholds/p1_A1', { ...before, buyerName: null, salesStatus_backend: null });
  await index.restoreCancelledPurchase.run({ data: { projectId: 'p1', cancelledDocId: cancelled, operatorName: '管理員', keepRecord: true } });
  assert.deepEqual([unitDoc('A1').state, unitDoc('A1').assigneeKey], ['active', 'care2']);
  assert.equal((await call('unit', { unitId: 'A1' })).notes.length, 1);
  assert.equal((await portal('home')).bound, true);
});

test('待辦提醒、LINE 選單、綁定與封鎖紀錄、刪除對話限管理員、紀錄查詢', async () => {
  await seed();
  await bind('A1', 'U1');
  await call('todoSave', { unitId: 'A1', title: '聯絡對保', dueAt: new Date(Date.now() + 60000).toISOString() });
  const todo = [...store.keys()].find(k => /todos\//.test(k));
  store.set(todo, { ...store.get(todo), remindAt: Timestamp.fromMillis(Date.now() - 1) });
  await schedule(); await schedule();
  assert.deepEqual(calls.staff.map(s => s.to), ['Ucare1']);
  assert.equal((await row('A1')).openTodos, 1);
  await call('todoSave', { id: todo.split('/').pop(), done: true });
  assert.equal((await row('A1')).openTodos, 0);
  await call('menu', { on: true, image: content.buffer.toString('base64') });
  assert.ok(calls.menu.includes('post /richmenu/bulk/link'));
  const { size, areas } = calls.menuBody;
  assert.deepEqual(areas.map(a => new URL(a.action.uri).searchParams.get('tab')), ['payments', 'docs', 'bookings', 'cases']);
  assert.deepEqual(areas.map(a => a.bounds.x), [0, 625, 1250, 1875]);
  assert.equal(areas.at(-1).bounds.x + areas.at(-1).bounds.width, size.width);
  await hooks.onBound(db, { projectId: 'p1', botUserId: 'Ubot' }, { unitId: 'A2', profile: { lineUserId: 'U2', name: 'x', pictureUrl: null } });
  assert.ok(calls.menu.includes('post /user/U2/richmenu/menu1'));
  await say('U1', '請問');
  await event({ type: 'unfollow', source: { type: 'user', userId: 'U1' } });
  const threadId = await hashOf('U1');
  assert.equal((await threadOf(threadId)).blocked, true);
  assert.equal((await row('A1')).line, 'blocked');
  await assert.rejects(call('purge', { threadId }), /系統管理員/);
  await call('purge', { threadId }, 'admin');
  assert.equal([...store.keys()].some(k => k.includes(`threads/${threadId}`)), false);
  const { logs } = await call('logs', { actions: ['purge', 'todo-create'] });
  assert.deepEqual(logs.map(l => l.action).sort(), ['purge', 'todo-create']);
  assert.equal((await call('logs', { unitId: 'a1', operatorKey: 'care1', from: day(0), to: day(0) })).logs.every(l => l.operatorKey === 'care1' && l.unitIds.includes('A1')), true);
  assert.equal((await call('logs', { from: day(1), to: day(2) })).logs.length, 0);
});

test('AI 建議與潤稿：個資換成代號才送出，結果換回原文；內部備註不送', async () => {
  await seed({ 'lineAiAgents/a1': { name: '助理', enabled: true, provider: 'anthropic', model: 'x', secretName: 'AIKEY' } });
  SECRETS.AIKEY = 'k';
  const provider = require('../salesAi/providers').getProvider('anthropic');
  const original = provider.chat;
  let prompt = '';
  provider.chat = async (req) => { prompt = JSON.stringify(req.messages) + req.system; return { text: '[姓名1] 您好，下一期是 [電話1]', toolCalls: [], usage: { totalTokens: 5 } }; };
  try {
    require('../lineAi/settings').invalidate();
    await bind('A1', 'U1');
    await say('U1', '我是王小明，電話 0912-345-678，何時繳款');
    const r = await call('assist', { mode: 'suggest', threadId: await hashOf('U1') });
    assert.equal(r.text, '王小明 您好，下一期是 0912-345-678');
    assert.doesNotMatch(prompt, /王小明|0912|難搞|LINE-U1/);
    assert.match(prompt, /第1期/); assert.match(prompt, new RegExp(day(7)));
    assert.equal((await call('assist', { mode: 'polish', unitId: 'A1', text: '王小明 你好 電話 0922000111 {戶別}' })).text, '王小明 您好，下一期是 0922000111');
    await assert.rejects(call('assist', { mode: 'polish', text: '' }), /請先輸入/);
  } finally { provider.chat = original; }
});

test('沒有任何對外連線', () => assert.deepEqual(blockedConnections, []));
