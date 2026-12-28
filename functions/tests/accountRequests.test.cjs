// 帳號申請：載入真正的 functions/index.js（假 Firestore、封鎖對外連線、LINE／Email 換成記錄）
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const axios = require('axios');
const nodemailer = require('nodemailer');
const { Timestamp } = require('@google-cloud/firestore');
const { db, loadIndex, blockedConnections } = require('./helpers/loadIndexOffline.cjs');

const secrets = require('../salesAi/secrets');
const SECRETS = { LINEAI_ENC_KEY: crypto.randomBytes(32).toString('base64'), P1_TOKEN: 'bot-p1', P2_TOKEN: 'bot-p2' };
secrets.getSecret = async name => SECRETS[name] || '';
secrets.setSecret = async (name, value) => { SECRETS[name] = value; };
process.env.ANXISMART_LINE_CRM_TOKEN = 'bot-sys';

const friends = new Set(); // `${憑證} ${LINE ID}`
const pushes = [];
const mails = [];
const fail = { mail: false, push: null };
const httpError = status => Object.assign(new Error(`HTTP ${status}`), { response: { status, data: {} } });
const bearer = opts => opts.headers.Authorization.slice('Bearer '.length);
axios.get = async (url, opts) => {
  if (/oauth2\/v2\.1\/verify/.test(url)) {
    if (!/^line-/.test(opts.params.access_token)) throw httpError(400);
    return { data: { client_id: opts.params.access_token.startsWith('line-other') ? '999' : '2008257338', expires_in: 100 } };
  }
  if (/line\.me\/v2\/profile$/.test(url)) return { data: { userId: bearer(opts).slice(5), displayName: `暱稱${bearer(opts).slice(5)}` } };
  const bot = url.match(/\/v2\/bot\/profile\/(.+)$/);
  if (bot) { if (friends.has(`${bearer(opts)} ${bot[1]}`)) return { data: {} }; throw httpError(404); }
  if (/\/v2\/bot\/info$/.test(url)) {
    if (!/^bot-/.test(bearer(opts))) throw httpError(401);
    return { data: { userId: `U${bearer(opts)}`, basicId: '@x', displayName: `帳號 ${bearer(opts)}` } };
  }
  throw new Error(`unexpected get ${url}`);
};
axios.post = async (url, body, opts) => {
  if (!/\/message\/push$/.test(url)) throw new Error(`unexpected post ${url}`);
  if (fail.push && fail.push(bearer(opts))) throw httpError(400);
  pushes.push({ token: bearer(opts), to: body.to, message: body.messages[0], text: JSON.stringify(body.messages[0]), key: opts.headers['X-Line-Retry-Key'] });
  return { data: {} };
};
nodemailer.createTransport = () => ({ sendMail: async (mail) => { if (fail.mail) throw new Error('smtp'); mails.push(mail); return {}; } });

const quiet = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {}; console.warn = () => {}; console.error = () => {};
const index = loadIndex();
test.after(() => Object.assign(console, quiet));

const { store } = db;
let clock = 1_800_000_000_000;
db.now = () => Timestamp.fromMillis(clock);
const realNow = Timestamp.now;
Timestamp.now = () => { clock += 1000; return Timestamp.fromMillis(clock); };
test.after(() => { Timestamp.now = realNow; });

function seed() {
  store.clear(); friends.clear(); pushes.length = 0; mails.length = 0; fail.mail = false; fail.push = null;
  delete SECRETS.STAFFLINE_p1_sales_TOKEN;
  const put = (k, v) => store.set(k, v);
  put('projects/p1', { name: '甲案', lineChannelAccessTokenSecretName: 'P1_TOKEN' });
  put('projects/p2', { name: '乙案', lineChannelAccessTokenSecretName: 'P2_TOKEN' });
  put('projects/p3', { name: '丙案' });
  put('projects/TESTA', { name: '測試建案A', lineChannelAccessTokenSecretName: 'P1_TOKEN' });
  const fn = (name, extra = {}) => put(`systemFunctions/${name}`, { name, ...extra });
  fn('人員管理'); fn('驗屋系統'); fn('驗屋預約管理-檢視'); fn('銷控系統'); fn('簽約客戶管理'); fn('LINE通知驗屋報告未下載', { quotaPerProject: { p1: 1 } });
  put('roles/a', { name: '客服', fieldPermissions: { UserManagement: { permissions: 'R' } } });
  put('roles/b', { name: '客服主管', fieldPermissions: { UserManagement: { permissions: 'RU' } } });
  const user = (key, name, lineId, systems, extra = {}) => {
    put(`users/${key}`, { name, phone: key, roles: [], activeSessionId: 's', ...(lineId ? { lineId } : {}), ...extra });
    if (systems) put(`userPermissions/${key}`, { userName: name, permissions: systems });
  };
  const p1 = systems => ({ p1: { projectName: '甲案', systems } });
  user('admin', '系管', 'Uadmin', null, { roles: ['系統管理員'] });
  user('insp', '驗屋主管', 'Uinsp', p1(['人員管理', '驗屋系統', '驗屋預約管理-檢視', 'LINE通知驗屋報告未下載']), { roles: ['客服', '客服主管'] });
  user('sale', '銷售主管', 'Usale', p1(['人員管理', '銷控系統']));
  user('viewer', '唯讀客服', 'Uviewer', p1(['人員管理', '驗屋系統']), { roles: ['客服'] });
  user('left', '離職', null, p1(['人員管理', '驗屋系統']), { disabled: true, lineIdDisabled: 'Uleft' });
  user('0911000111', '老同事', 'Uold', { p2: { projectName: '乙案', systems: ['銷控系統'] } }, { email: 'old@example.com' });
  user('0911000222', '未綁定', null, { p1: { projectName: '甲案', systems: ['驗屋系統', '人員管理'] } });
}
const call = data => index.accountRequestApi.run({ data });
const applicant = (id, action, data = {}) => call({ action, liffAccessToken: `line-${id}`, ...data });
const staff = (userKey, action, data = {}) => call({ action, userKey, sessionId: 's', ...data });
const FORM = { projectId: 'p1', kind: 'inspection', name: ' 王 小明 ', phone: '0912-345-678', email: 'Ming@Example.com' };
const codeIs = (code, reason) => e => e.code === code && (reason === undefined || e.details?.reason === reason);
const submit = async (id = 'Unew', data = {}) => { await applicant(id, 'applySubmit', { ...FORM, ...data }); const { items } = await staff('admin', 'list'); return items[items.length - 1]; };

test.beforeEach(seed);

test('連結有帶建案就用它；沒帶時以好友關係判斷來自哪些建案', async () => {
  let r = await applicant('Unew', 'applyStart', { projectId: 'p1', kind: 'sales' });
  assert.deepEqual(r.projects.map(p => [p.projectId, p.projectName, p.kind, p.state]), [['p1', '甲案', 'sales', 'none']]);
  assert.equal(r.account, null);

  assert.deepEqual((await applicant('Unew', 'applyStart')).projects, []);
  friends.add('bot-p2 Unew');
  assert.deepEqual((await applicant('Unew', 'applyStart')).projects.map(p => [p.projectId, p.kind]), [['p2', 'inspection']]);
  friends.add('bot-p1 Unew');
  r = await applicant('Unew', 'applyStart', { projectId: '不存在' });
  assert.deepEqual(r.projects.map(p => p.projectId).sort(), ['p1', 'p2'], '試用建案不列出');
  assert.equal((await applicant('Uleft', 'applyStart', { projectId: 'p1' })).status, 'disabled');
  assert.deepEqual((await applicant('Unew', 'applyStart', { projectId: 'TESTA' })).projects.map(p => p.projectId).includes('TESTA'), false);
});

test('LINE 憑證無效或屬於其他 Channel 時拒絕', async () => {
  await assert.rejects(call({ action: 'applyStart', liffAccessToken: 'bad' }), codeIs('unauthenticated'));
  await assert.rejects(applicant('other-1', 'applyStart'), codeIs('unauthenticated'));
  await assert.rejects(call({ action: 'applyStart' }), codeIs('unauthenticated'));
});

test('送出後加密存放，只通知有「人員管理」與該功能權限、且角色可改權限的人', async () => {
  friends.add('bot-p1 Uinsp');
  await applicant('Unew', 'applySubmit', FORM);
  const [key, saved] = [...store.entries()].find(([k]) => k.startsWith('accountRequests/'));
  const raw = JSON.stringify([key, saved, [...store.entries()].filter(([k]) => k.startsWith('accountRequestLogs/'))]);
  for (const secret of ['Unew', '小明', '0912345678', 'example.com']) assert.equal(raw.toLowerCase().includes(secret.toLowerCase()), false, secret);
  assert.deepEqual(pushes.map(p => [p.token, p.to]), [['bot-p1', 'Uinsp']]);
  assert.match(pushes[0].text, /王 小明/); assert.match(pushes[0].text, /0912345678/); assert.match(pushes[0].text, /accountReview=/);
  assert.equal(saved.notifiedCount, 1);

  // 審核前修改：不重複通知、仍是同一筆
  await applicant('Unew', 'applySubmit', { ...FORM, name: '王大明' });
  assert.equal(pushes.length, 1);
  const { items } = await staff('insp', 'list');
  assert.deepEqual(items.map(i => [i.name, i.phone, i.email]), [['王大明', '0912345678', 'ming@example.com']]);
  // 改由銷控帳號申請：審核人不同，要通知
  friends.add('bot-sys Usale');
  await applicant('Unew', 'applySubmit', { ...FORM, kind: 'sales' });
  assert.deepEqual(pushes.slice(1).map(p => [p.token, p.to]), [['bot-sys', 'Usale']]);
});

test('沒有符合的審核人，或都沒綁 LINE 時改通知系統管理員', async () => {
  friends.add('bot-sys Uadmin');
  await applicant('Unew', 'applySubmit', { ...FORM, projectId: 'p2' });
  assert.deepEqual(pushes.map(p => p.to), ['Uadmin']);
  pushes.length = 0;
  store.set('users/insp', { ...store.get('users/insp'), lineId: undefined });
  await applicant('Unew2', 'applySubmit', { ...FORM, phone: '0912345679' });
  assert.deepEqual(pushes.map(p => p.to), ['Uadmin']);
});

test('欄位檢查、已有帳號的手機、停用帳號、試用建案、申請過多', async () => {
  for (const [patch, field] of [[{ name: ' ' }, 'name'], [{ phone: '0212345678' }, 'phone'], [{ email: 'a@b' }, 'email']]) {
    await assert.rejects(applicant('Unew', 'applySubmit', { ...FORM, ...patch }), e => e.code === 'invalid-argument' && e.details.field === field);
  }
  await assert.rejects(applicant('Unew', 'applySubmit', { ...FORM, phone: '0911000222' }), codeIs('already-exists', 'has-account'));
  await assert.rejects(applicant('Uleft', 'applySubmit', FORM), codeIs('permission-denied', 'disabled'));
  await assert.rejects(applicant('Unew', 'applySubmit', { ...FORM, projectId: 'TESTA' }), codeIs('not-found'));
  assert.equal([...store.keys()].some(k => k.startsWith('accountRequests/')), false);
  const { normalizePhone } = require('../accountRequests/apply');
  assert.deepEqual(['+886 912 345 678', '886912345678', '８８６', '０９１２３４５６７８'].map(normalizePhone), ['0912345678', '0912345678', '', '0912345678']);

  for (let i = 0; i < 6; i += 1) store.set(`projects/x${i}`, { name: `案${i}` });
  for (let i = 0; i < 5; i += 1) await applicant('Unew', 'applySubmit', { ...FORM, projectId: `x${i}` });
  await assert.rejects(applicant('Unew', 'applySubmit', { ...FORM, projectId: 'x5' }), codeIs('resource-exhausted'));
});

test('清單、內容、核准都限有資格的審核人', async () => {
  const { id, version } = await submit();
  assert.equal((await staff('insp', 'count')).pendingCount, 1);
  for (const key of ['sale', 'viewer', '0911000111']) {
    assert.deepEqual((await staff(key, 'list')).items, [], key);
    assert.equal((await staff(key, 'count')).pendingCount, 0, key);
    for (const action of ['detail', 'approve', 'reject']) await assert.rejects(staff(key, action, { id, version, ...FORM, systems: ['銷控系統'] }), codeIs('permission-denied'), `${key} ${action}`);
  }
  await assert.rejects(call({ action: 'list', userKey: 'insp', sessionId: '別的' }), codeIs('unauthenticated'));
  await assert.rejects(staff('left', 'list'), codeIs('permission-denied'));
  await assert.rejects(staff('insp', '__proto__'), codeIs('invalid-argument'));
  // LINE 內審核：以審核人的 LINE 身分
  assert.equal((await applicant('Uinsp', 'list')).items.length, 1);
  await assert.rejects(applicant('Unew', 'list'), codeIs('permission-denied'));
});

test('審核畫面只列審核人能給的權限；可比照人員排除管理員、停用與不能給的權限', async () => {
  const { id } = await submit();
  const d = await staff('insp', 'detail', { id });
  assert.deepEqual(d.functions.map(f => f.name).sort(), ['LINE通知驗屋報告未下載', '人員管理', '驗屋系統', '驗屋預約管理-檢視'].sort());
  assert.deepEqual(d.functions.filter(f => f.limit).map(f => [f.limit, f.used]), [[1, 1]]);
  const refs = Object.fromEntries(d.references.map(r => [r.key, r.systems]));
  assert.deepEqual(Object.keys(refs).sort(), ['0911000222', 'insp', 'sale', 'viewer']);
  assert.deepEqual(refs.viewer, ['人員管理', '驗屋系統']);
  assert.deepEqual(refs.sale, ['人員管理'], '審核人沒有的「銷控系統」不帶出');
  assert.equal((await staff('admin', 'detail', { id })).functions.length, 6);
});

test('核准：建立帳號、綁定 LINE、寄初始密碼、通知申請人，並可用該密碼登入', async () => {
  const { id, version } = await submit();
  friends.add('bot-p1 Unew');
  pushes.length = 0;
  const r = await staff('insp', 'approve', { id, version, name: '王小明', phone: '0912345678', email: 'ming@example.com', companyName: '甲公司', systems: ['驗屋系統', '驗屋預約管理-檢視'] });
  assert.deepEqual(r, { ok: true, joining: false, name: '王小明', emailSent: true, lineSent: true });
  const user = store.get('users/0912345678');
  assert.deepEqual([user.name, user.phone, user.email, user.companyName, user.lineId, user.roles, user.lastModifiedByPhone], ['王小明', '0912345678', 'ming@example.com', '甲公司', 'Unew', [], 'insp']);
  assert.deepEqual(store.get('userPermissions/0912345678').permissions, { p1: { projectName: '甲案', systems: ['驗屋系統', '驗屋預約管理-檢視'] } });
  assert.equal(mails.length, 1); assert.equal(mails[0].to, 'ming@example.com'); assert.ok(mails[0].html.includes(user.password));
  assert.equal(pushes.length, 1); assert.equal(pushes[0].text.includes(user.password), false, 'LINE 不含密碼'); assert.match(pushes[0].text, /mi\*\*\*@example\.com/);
  const login = await index.handleLogin.run({ data: { key: '0912345678', password: user.password, sessionId: 'x' } });
  assert.equal(login.status, 'success'); assert.equal(login.user.detailedPermissions.length, 2);
  const stored = JSON.stringify([...store.entries()].filter(([k]) => k.startsWith('accountRequest')));
  assert.equal(stored.includes(user.password), false);
  assert.ok([...store.entries()].some(([k, v]) => k.startsWith('accountRequestLogs/') && v.action === 'approve' && v.operatorKey === 'insp' && v.systems.length === 2));
  // 核准後：待審消失、紀錄可查、不能重複審核、申請人看到已開通
  assert.equal((await staff('insp', 'count')).pendingCount, 0);
  assert.deepEqual((await staff('insp', 'list', { status: 'done' })).items.map(i => [i.status, i.reviewerName, i.systems.length]), [['approved', '驗屋主管', 2]]);
  await assert.rejects(staff('insp', 'reject', { id, version }), codeIs('failed-precondition', 'reviewed'));
  assert.equal((await applicant('Unew', 'applyStart', { projectId: 'p1', kind: 'inspection' })).projects[0].state, 'active');
});

test('核准的限制：至少一項、不能給自己沒有的、名額、資料剛更新、手機已有帳號', async () => {
  const { id, version } = await submit();
  const go = (patch, who = 'insp') => staff(who, 'approve', { id, version, name: '王小明', phone: '0912345678', email: 'ming@example.com', systems: ['驗屋系統'], ...patch });
  await assert.rejects(go({ systems: [] }), codeIs('invalid-argument'));
  await assert.rejects(go({ systems: ['驗屋系統', '銷控系統'] }), codeIs('permission-denied'));
  await assert.rejects(go({ systems: ['不存在'] }, 'admin'), codeIs('permission-denied'));
  await assert.rejects(go({ systems: ['LINE通知驗屋報告未下載'] }), codeIs('resource-exhausted', 'quota'));
  await assert.rejects(go({ systems: ['LINE通知驗屋報告未下載'] }, 'admin'), codeIs('resource-exhausted', 'quota'), '系統管理員也受名額限制');
  await assert.rejects(go({ version: version - 1 }), codeIs('aborted', 'changed'));
  await assert.rejects(go({ phone: '0911000222' }), codeIs('already-exists', 'has-account'));
  await assert.rejects(go({ email: '' }), codeIs('invalid-argument'));
  assert.equal(store.has('users/0912345678'), false);
  assert.equal(mails.length + pushes.filter(p => p.to === 'Unew').length, 0);
});

test('信件與 LINE 沒送達時帳號仍開通，並回報給審核人', async () => {
  const { id, version } = await submit();
  fail.mail = true;
  const r = await staff('insp', 'approve', { id, version, name: '王小明', phone: '0912345678', email: 'ming@example.com', systems: ['驗屋系統'] });
  assert.deepEqual([r.ok, r.emailSent, r.lineSent], [true, false, false]);
  assert.ok(store.has('users/0912345678'));
});

test('已有帳號：直接申請加入，核准後只增加該建案權限，不改帳號資料、不寄密碼', async () => {
  const start = await applicant('Uold', 'applyStart', { projectId: 'p1', kind: 'inspection' });
  assert.equal(start.account.name, '老同事'); assert.equal(start.projects[0].state, 'none');
  assert.equal((await applicant('Uold', 'applyStart', { projectId: 'p2', kind: 'sales' })).projects[0].state, 'active');
  assert.equal((await applicant('Uold', 'applyStart', { projectId: 'p2', kind: 'inspection' })).projects[0].state, 'none', '同建案的其他功能可申請');
  await applicant('Uold', 'applySubmit', { projectId: 'p1', kind: 'inspection', name: '冒名', phone: '0999999999' });
  const { items: [item] } = await staff('insp', 'list');
  assert.deepEqual([item.name, item.phone], ['老同事', '0911000111']);
  const before = { ...store.get('users/0911000111') };
  const d = await staff('insp', 'detail', { id: item.id });
  assert.equal(d.joining, true);
  const r = await staff('insp', 'approve', { id: item.id, version: item.version, name: '改名', phone: '0900000000', systems: ['驗屋系統'] });
  assert.equal(r.joining, true); assert.equal(mails.length, 0);
  assert.deepEqual(store.get('users/0911000111'), before);
  assert.deepEqual(store.get('userPermissions/0911000111').permissions, { p2: { projectName: '乙案', systems: ['銷控系統'] }, p1: { projectName: '甲案', systems: ['驗屋系統'] } });
});

test('送出後才由管理員建好帳號並綁定：改為加入建案，不會蓋掉帳號', async () => {
  const { id, version } = await submit();
  store.set('users/0912345678', { name: '王小明', phone: '0912345678', password: 'old', lineId: 'Unew', roles: ['客服'] });
  const r = await staff('insp', 'approve', { id, version, name: '王小明', phone: '0912345678', email: 'ming@example.com', systems: ['驗屋系統'] });
  assert.equal(r.joining, true);
  assert.deepEqual([store.get('users/0912345678').password, store.get('users/0912345678').roles], ['old', ['客服']]);
});

test('退回：通知原因，申請人看得到並可修改重送，重送會再通知審核人', async () => {
  const { id, version } = await submit();
  friends.add('bot-p1 Unew'); friends.add('bot-p1 Uinsp');
  pushes.length = 0;
  assert.deepEqual(await staff('insp', 'reject', { id, version, reason: '請填真實姓名' }), { ok: true, name: '王 小明', lineSent: true });
  assert.match(pushes[0].text, /請填真實姓名/); assert.match(pushes[0].text, /applyProject=p1&applyKind=inspection/);
  const [state] = (await applicant('Unew', 'applyStart', { projectId: 'p1', kind: 'inspection' })).projects;
  assert.deepEqual([state.state, state.reason, state.form.phone], ['rejected', '請填真實姓名', '0912345678']);
  pushes.length = 0;
  const again = await submit('Unew', { name: '王曉明' });
  assert.equal(again.id, id); assert.equal(again.reason, ''); assert.notEqual(again.version, version);
  assert.deepEqual(pushes.map(p => p.to), ['Uinsp']);
  assert.equal((await staff('insp', 'list', { status: 'done' })).items.length, 0);
});

test('申請連結與連接銷控 LINE 帳號', async () => {
  const mine = await staff('insp', 'links');
  assert.deepEqual([mine.canConnect, mine.projects.map(p => p.id)], [false, ['p1']]);
  assert.deepEqual(mine.projects[0].kinds.map(k => [k.kind, k.connected]), [['inspection', true], ['sales', false], ['care', false]]);
  assert.match(mine.projects[0].kinds[1].url, /^https:\/\/liff\.line\.me\/2008257338-vZNMxJr0\?applyProject=p1&applyKind=sales$/);
  await assert.rejects(staff('viewer', 'links'), codeIs('permission-denied'));
  await assert.rejects(staff('insp', 'setAccount', { projectId: 'p1', kind: 'sales', accessToken: 'bot-sales' }), codeIs('permission-denied'));

  await assert.rejects(staff('admin', 'setAccount', { projectId: 'p1', kind: 'sales', accessToken: 'bad' }), codeIs('failed-precondition'));
  store.set('lineCustomerChannels/p1', { botUserId: 'Ubot-customer' });
  await assert.rejects(staff('admin', 'setAccount', { projectId: 'p1', kind: 'sales', accessToken: 'bot-customer' }), codeIs('failed-precondition'));
  const r = await staff('admin', 'setAccount', { projectId: 'p1', kind: 'sales', accessToken: 'bot-sales' });
  assert.deepEqual(r.projects.find(p => p.id === 'p1').kinds[1].accountName, '帳號 bot-sales');
  await assert.rejects(staff('admin', 'setAccount', { projectId: 'p2', kind: 'sales', accessToken: 'bot-sales' }), codeIs('already-exists'));
  assert.equal(JSON.stringify([...store.entries()]).includes('"bot-sales"'), false, '憑證不寫入資料庫');

  // 從銷控帳號申請：好友比對得出銷控，通知由該帳號發給銷售主管
  friends.add('bot-sales Unew'); friends.add('bot-sales Usale');
  assert.deepEqual((await applicant('Unew', 'applyStart')).projects.map(p => [p.projectId, p.kind]), [['p1', 'sales']]);
  await applicant('Unew', 'applySubmit', { ...FORM, kind: 'sales' });
  assert.deepEqual(pushes.map(p => [p.token, p.to]), [['bot-sales', 'Usale']]);
  await staff('admin', 'setAccount', { projectId: 'p1', kind: 'sales', remove: true });
  assert.deepEqual((await applicant('Unew', 'applyStart')).projects, []);
});

test('沒有對外連線', () => assert.deepEqual(blockedConnections, []));
