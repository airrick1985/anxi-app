// 預約異動 LINE 通知：載入真正的 functions/index.js（假 Firestore、封鎖對外連線、LINE 換成記錄）
const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { Timestamp } = require('@google-cloud/firestore');
const { db, loadIndex, blockedConnections } = require('./helpers/loadIndexOffline.cjs');

const secrets = require('../salesAi/secrets');
secrets.getSecret = async name => ({ P1_TOKEN: 'bot-p1' }[name] || '');
process.env.ANXISMART_LINE_CRM_TOKEN = 'bot-sys';

const friends = new Set();
const pushes = [];
let failPush = null;
const httpError = status => Object.assign(new Error(`HTTP ${status}`), { response: { status, data: {} } });
const bearer = opts => opts.headers.Authorization.slice('Bearer '.length);
axios.get = async (url, opts) => {
  const bot = url.match(/\/v2\/bot\/profile\/(.+)$/);
  if (bot && friends.has(`${bearer(opts)} ${bot[1]}`)) return { data: {} };
  throw httpError(404);
};
axios.post = async (url, body, opts) => {
  if (failPush?.(body.to, bearer(opts))) throw httpError(400);
  pushes.push({ token: bearer(opts), to: body.to, silent: body.notificationDisabled === true, message: body.messages[0], text: JSON.stringify(body.messages[0]), key: opts.headers['X-Line-Retry-Key'] });
  return { data: {} };
};

const saved = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {}; console.warn = () => {}; console.error = () => {};
const index = loadIndex();
const { notifyBookingChange } = require('../bookingLineNotify');
const { classify } = require('../bookingLineNotify/events');
const { isNight, dayText } = require('../bookingLineNotify/message');
test.after(() => Object.assign(console, saved));

const midnight = day => Timestamp.fromDate(new Date(`${day}T00:00:00+08:00`));
const DAYTIME = Date.parse('2026-12-29T10:00:00+08:00');
const ALL = ['customerCreate', 'customerCancel', 'adminUpdate', 'adminCancel', 'adminCreate'];
const booking = (patch = {}) => ({
  projectId: 'p1', unitId: 'A1-12F', bookingType: '初驗', bookingCode: 'AAA111', inspectionMethod: '屋主自驗', status: '預約中', source: 'bookingPage',
  appointmentDate: midnight('2026-12-30'), appointmentTimeSlot: '10:00', bookerName: '王小明', bookerPhone: '0912-345-678', bookerIdNumber: 'A123456789', ...patch,
});
const VIEW = { permissions: { p1: { systems: ['驗屋預約管理-檢視'] } } };
const EDIT = { permissions: { p1: { systems: ['驗屋預約管理-修改'] } } };

test.beforeEach(() => {
  db.store.clear();
  pushes.length = 0;
  failPush = null;
  friends.clear();
  ['bot-p1 Uwang', 'bot-sys Uwang', 'bot-sys Ulin', 'bot-sys Uedit'].forEach(f => friends.add(f));
  Object.entries({
    'projects/p1': { name: '富宇瑀玥', lineChannelAccessTokenSecretName: 'P1_TOKEN' },
    'users/wang': { name: '王組長', lineId: 'Uwang' }, 'userPermissions/wang': VIEW,
    'users/lin': { name: '林專員', lineId: 'Ulin' }, 'userPermissions/lin': VIEW,
    'users/edit': { name: '陳管理', lineId: 'Uedit', activeSessionId: 's1' }, 'userPermissions/edit': EDIT,
    'users/noline': { name: '未綁定' }, 'userPermissions/noline': VIEW,
    'users/stranger': { name: '沒加好友', lineId: 'Ustranger' }, 'userPermissions/stranger': VIEW,
    'users/left': { name: '停用', lineId: 'Uleft', disabled: true }, 'userPermissions/left': VIEW,
    'users/sales': { name: '銷售', lineId: 'Usales' }, 'userPermissions/sales': { permissions: { p1: { systems: ['銷控系統'] } } },
    'users/viewer': { name: '檢視', lineId: 'Uviewer', activeSessionId: 's2' }, 'userPermissions/viewer': VIEW,
    'bookingLineNotify/p1': { items: {
      初驗: { enabled: true, events: ALL, users: ['wang', 'lin'] },
      複驗: { enabled: true, events: ['adminUpdate'], users: ['lin', 'edit'] },
      對保: { enabled: false, events: ALL, users: ['wang'] },
    } },
  }).forEach(([path, data]) => db.store.set(path, data));
});

const send = (before, after, nowMs = DAYTIME) => notifyBookingChange({ db, appointmentId: 'p1_x', eventId: 'e1', before, after, nowMs });
const receivers = () => pushes.map(p => p.to).sort();

test('時機判斷：來源、取消人與不通知的情況', () => {
  const kind = (before, after) => classify(before, after)?.event ?? null;
  const old = booking();
  const at = ms => Timestamp.fromMillis(ms);
  assert.equal(kind(undefined, old), 'customerCreate');
  assert.equal(kind(undefined, booking({ source: 'admin' })), 'adminCreate');
  assert.equal(kind(undefined, booking({ isTest: true })), null);
  assert.equal(kind(undefined, booking({ source: 'admin', status: '已完成' })), null);
  assert.equal(kind(old, undefined), null);
  assert.equal(kind(old, booking({ status: '取消', cancelledAt: at(1), cancelledSource: 'customer' })), 'customerCancel');
  assert.equal(kind(old, booking({ status: '取消', cancelledAt: at(1), cancelledSource: 'admin' })), 'adminCancel');
  // 之前由客戶取消、復原後再由後台直接改狀態：不可沿用舊的取消人
  assert.equal(kind(booking({ cancelledAt: at(1), cancelledSource: 'customer' }), booking({ status: '取消', cancelledAt: at(1), cancelledSource: 'customer' })), 'adminCancel');
  assert.equal(kind(old, booking({ status: '已完成' })), null, '每日自動完成');
  assert.equal(kind(booking({ status: '已完成' }), booking({ status: '已完成', appointmentDate: midnight('2026-12-01') })), null, '更正舊紀錄');
  assert.equal(kind(old, booking({ bookingRemarks: '備註', bookerPhone: '0900', inspectors: '甲' })), null, '非重要變更');
  // 同一天但存成 08:00 的舊資料、帶說明的時段不算變更
  assert.equal(kind(booking({ appointmentDate: Timestamp.fromDate(new Date('2026-12-30T08:00:00+08:00')), appointmentTimeSlot: '10:00 (剩 2)' }), old), null);
  for (const patch of [{ appointmentDate: midnight('2027-01-05') }, { appointmentTimeSlot: '14:00' }, { inspectionMethod: '委託代驗' }, { bookingSubOption: 'A公司' }, { bookingType: '複驗' }]) {
    assert.equal(kind(old, booking(patch)), 'adminUpdate', JSON.stringify(patch));
  }
  assert.equal(kind(booking({ status: '取消' }), old), 'adminUpdate', '取消後恢復');
});

test('夜間界線與日期文字', () => {
  const at = time => Date.parse(`2026-12-29T${time}:00+08:00`);
  assert.deepEqual(['07:59', '08:00', '21:59', '22:00', '00:00'].map(t => isNight(at(t))), [true, false, false, true, true]);
  assert.equal(dayText('2027-01-05'), '1/5（二）');
});

test('客戶預約：建案帳號優先，沒加好友改用系統帳號；不含身分證，通知預覽不含姓名電話', async () => {
  await send(undefined, booking());
  assert.deepEqual(pushes.map(p => `${p.token} ${p.to}`).sort(), ['bot-p1 Uwang', 'bot-sys Ulin']);
  const [{ text, message, silent }] = pushes;
  for (const part of ['[富宇瑀玥] 新預約・初驗', 'A1-12F', '12/30（三）', '10:00', '屋主自驗', '王小明', 'tel:0912345678']) assert.ok(text.includes(part), part);
  assert.ok(!text.includes('A123456789'));
  assert.ok(!/王小明|0912/.test(message.altText), message.altText);
  assert.equal(silent, false);
  assert.match(message.contents.footer.contents[0].action.uri, /^https:\/\/liff\.line\.me\/2008257338-o8grV0ZD\?bookingProject=p1&booking=p1_x$/);
});

test('夜間靜音；同一事件重送使用相同金鑰', async () => {
  await send(undefined, booking(), Date.parse('2026-12-29T00:05:00+08:00'));
  assert.ok(pushes.every(p => p.silent));
  const keys = pushes.map(p => p.key).sort();
  pushes.length = 0;
  await send(undefined, booking());
  assert.deepEqual(pushes.map(p => p.key).sort(), keys);
});

test('後台修改：顯示修改前後與操作人；改項目時兩邊人員都通知、同一人一則', async () => {
  await send(booking(), booking({ appointmentDate: midnight('2027-01-05'), appointmentTimeSlot: '14:00', bookingType: '複驗', lastModifiedByName: '陳管理' }));
  assert.deepEqual(receivers(), ['Uedit', 'Ulin', 'Uwang']);
  for (const part of ['預約修改・複驗', '初驗 → 複驗', '12/30（三） → 1/5（二）', '10:00 → 14:00', '陳管理']) assert.ok(pushes[0].text.includes(part), part);
});

test('關閉的項目、沒勾的時機、沒設定的建案不通知', async () => {
  await send(undefined, booking({ bookingType: '對保' }));
  await send(undefined, booking({ bookingType: '複驗' }));
  await send(undefined, booking({ bookingType: '沒設定' }));
  await send(undefined, booking({ projectId: 'p2' }));
  assert.equal(pushes.length, 0);
});

test('停用、未綁定、沒加好友、權限被取消的人不發；單一失敗不影響其他人', async () => {
  db.store.set('bookingLineNotify/p1', { items: { 初驗: { enabled: true, events: ALL, users: ['wang', 'lin', 'noline', 'stranger', 'left', 'sales', 'gone'] } } });
  assert.deepEqual(await send(undefined, booking()), { selected: 7, project: 1, system: 1, notFriend: 1, failed: 0 });
  assert.deepEqual(receivers(), ['Ulin', 'Uwang']);
  pushes.length = 0;
  failPush = to => to === 'Ulin';
  assert.equal((await send(undefined, booking())).failed, 1);
  assert.deepEqual(receivers(), ['Uwang']);
});

test('試用建案不對外發送', async () => {
  db.store.set('systemSettings/trial', { blockOutbound: true, projectIds: ['p1'] });
  require('../utils/trialGuard').clearTrialSettingsCache();
  await send(undefined, booking());
  assert.equal(pushes.length, 0);
  db.store.delete('systemSettings/trial');
  require('../utils/trialGuard').clearTrialSettingsCache();
});

const api = (action, data = {}, who = { userKey: 'edit', sessionId: 's1' }) => index.bookingLineNotifyApi.run({ data: { action, projectId: 'p1', ...who, ...data } });

test('設定 API：需有修改權限；名單只含有驗屋權限的啟用帳號，且不回傳 LINE ID', async () => {
  await assert.rejects(api('get', {}, { userKey: 'viewer', sessionId: 's2' }), /權限/);
  await assert.rejects(api('get', {}, { userKey: 'edit', sessionId: 'x' }), /登入/);
  await assert.rejects(api('get', {}, {}), /登入/);
  await assert.rejects(api('constructor'), /不支援/);
  await assert.rejects(api('get', { projectId: 'p2' }), /權限/);
  const { people, items } = await api('get');
  assert.deepEqual(people.map(p => p.key).sort(), ['edit', 'lin', 'noline', 'stranger', 'viewer', 'wang']);
  assert.equal(people.find(p => p.key === 'noline').bound, false);
  assert.ok(!JSON.stringify(people).includes('Uwang'));
  assert.deepEqual(items.複驗, { enabled: true, events: ['adminUpdate'], users: ['lin', 'edit'] });
  assert.deepEqual((await api('reach')).notFriends.sort(), ['stranger', 'viewer']);
});

test('儲存只改指定項目，過濾不合法的時機與人員', async () => {
  await api('save', { items: { 對保: { enabled: true, events: ['customerCreate', 'x'], users: ['wang', 'sales', 'wang'] } } });
  const { items, updatedByName } = db.store.get('bookingLineNotify/p1');
  assert.deepEqual(items.對保, { enabled: true, events: ['customerCreate'], users: ['wang'] });
  assert.equal(items.初驗.users.length, 2);
  assert.equal(updatedByName, '陳管理');
  await assert.rejects(api('save', { items: {} }), /不正確/);
});

test('項目改名：設定跟著搬，已建立的舊名稱預約仍會通知', async () => {
  await api('rename', { from: '初驗', to: '第一次驗屋' });
  const { items } = db.store.get('bookingLineNotify/p1');
  assert.equal(items.初驗, undefined);
  await api('save', { items: { 第一次驗屋: { enabled: true, events: ALL, users: ['wang'] } } });
  await send(undefined, booking());
  await send(undefined, booking({ bookingType: '第一次驗屋' }));
  assert.deepEqual(receivers(), ['Uwang', 'Uwang']);
});

test('測試：發給勾選的人，各自回報結果；不能發給沒有權限的人', async () => {
  const resultsOf = async (keys, who) => Object.fromEntries((await api('test', { title: '初驗', keys }, who)).results.map(r => [r.key, r.result]));
  assert.deepEqual(await resultsOf(['wang', 'lin', 'noline', 'stranger', 'sales', 'left', 'nobody', 'wang']), {
    wang: 'project', lin: 'system', noline: 'unbound', stranger: 'none', sales: 'denied', left: 'denied', nobody: 'denied',
  });
  assert.deepEqual(pushes.map(p => p.to).sort(), ['Ulin', 'Uwang']);
  assert.ok(pushes.every(p => p.text.includes('【測試】') && p.text.includes('這不是真的預約') && p.text.includes('陳管理'))); // 標明是測試、誰發的
  for (const keys of [undefined, [], 'wang']) await assert.rejects(api('test', { title: '初驗', keys }), /請選擇/);

  // 一人失敗不影響其他人
  pushes.length = 0; failPush = to => to === 'Ulin';
  assert.deepEqual(await resultsOf(['lin', 'edit']), { lin: 'failed', edit: 'system' });
});

test('測試：系統管理員沒有建案權限也能發給自己', async () => {
  db.store.set('users/boss', { name: '系統管理員', roles: ['系統管理員'], activeSessionId: 's9', lineId: 'Uboss' });
  const who = { userKey: 'boss', sessionId: 's9' };
  const settings = await api('get', {}, who);
  assert.deepEqual(settings.self, { key: 'boss', name: '系統管理員', bound: true });
  assert.ok(!settings.people.some(p => p.key === 'boss') && !JSON.stringify(settings).includes('Uboss'));
  assert.ok((await api('reach', {}, who)).notFriends.includes('boss'));
  friends.add('bot-sys Uboss');
  assert.deepEqual((await api('test', { title: '初驗', keys: ['boss'] }, who)).results, [{ key: 'boss', result: 'system' }]);
});

test('取消會記錄是客戶還是後台，並對應到正確的通知', async () => {
  db.store.set('households/p1_A1-12F', { projectId: 'p1', unitId: 'A1-12F' });
  const cancel = async (run) => {
    const before = booking({ bookerEmail: '' });
    db.store.set('appointments/p1_x', before);
    await run();
    const after = db.store.get('appointments/p1_x');
    assert.equal(after.status, '取消');
    return classify(before, after);
  };
  assert.deepEqual(await cancel(() => index.bookingApi.run({ data: { action: 'cancelBooking', data: { projectId: 'p1', bookingCode: 'AAA111' } } })),
    { event: 'customerCancel', operator: '', changes: {} });
  assert.deepEqual(await cancel(() => index.inspectionCalendarApi.run({ data: { action: 'cancelAppointment', data: {
    appointmentId: 'p1_x', projectId: 'p1', unitId: 'A1-12F', bookingType: '初驗', operatorName: '林專員', notify: { toBooker: false, cc: [] },
  } } })), { event: 'adminCancel', operator: '林專員', changes: {} });
});

test('後台修改經過真正的 API 會產生對應的變更', async () => {
  const before = booking();
  db.store.set('appointments/p1_x', before);
  db.store.set('households/p1_A1-12F', { projectId: 'p1', unitId: 'A1-12F' });
  await index.inspectionCalendarApi.run({ data: { action: 'updateAppointment', data: {
    appointmentId: 'p1_x', bookingPayload: { appointmentDate: '2099-01-05', appointmentTimeSlot: '14:00', lastModifiedByName: '陳管理' }, householdDocId: 'p1_A1-12F', householdPayload: {}, force: true, silent: true,
  } } });
  assert.deepEqual(classify(before, db.store.get('appointments/p1_x')), {
    event: 'adminUpdate', operator: '陳管理', changes: { appointmentDate: { from: '2026-12-30', to: '2099-01-05' }, appointmentTimeSlot: { from: '10:00', to: '14:00' } },
  });
});

test('沒有對外連線', () => assert.deepEqual(blockedConnections, []));
