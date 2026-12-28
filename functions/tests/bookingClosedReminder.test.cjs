const test = require('node:test');
const assert = require('node:assert/strict');
const { createFakeDb } = require('./helpers/fakeFirestore.cjs');
const { avoidQuietHours, dueReminders, buildMessage, runReminders } = require('../bookingClosedReminder');

const at = text => Date.parse(`${text}+08:00`);
const MIN = 60 * 1000;
const batch = {
  projectId: 'p1', bookingType: '對保', batchCode: '1', isDeleted: false,
  applicationStart: new Date(at('2026-12-28T10:00:00')), applicationEnd: new Date(at('2027-01-10T18:00:00')),
};
const stages = (data, nowMs) => dueReminders(data, nowMs).map(item => item.stage);

test('深夜延到早上 8 點', () => {
  assert.equal(avoidQuietHours(at('2026-12-28T10:00:00')), at('2026-12-28T10:00:00'));
  assert.equal(avoidQuietHours(at('2026-12-28T00:00:00')), at('2026-12-28T08:00:00'));
  assert.equal(avoidQuietHours(at('2026-12-28T07:59:00')), at('2026-12-28T08:00:00'));
  assert.equal(avoidQuietHours(at('2026-12-28T08:00:00')), at('2026-12-28T08:00:00'));
  assert.equal(avoidQuietHours(at('2026-12-28T21:59:00')), at('2026-12-28T21:59:00'));
  assert.equal(avoidQuietHours(at('2026-12-28T22:00:00')), at('2026-12-29T08:00:00'));
});

test('前一天與開放當下各提醒一次，超過 1 小時不補發', () => {
  assert.deepEqual(stages(batch, at('2026-12-27T09:59:00')), []);
  assert.deepEqual(stages(batch, at('2026-12-27T10:00:00')), ['dayBefore']);
  assert.deepEqual(stages(batch, at('2026-12-27T11:00:00')), []);
  assert.deepEqual(stages(batch, at('2026-12-28T10:00:00')), ['opening']);
  assert.deepEqual(stages(batch, at('2026-12-28T11:00:00')), []);
});

test('半夜開放的批次在早上 8 點提醒；沒有時區的舊字串視為台灣時間', () => {
  const midnight = { ...batch, applicationStart: '2026-12-28T00:00' };
  assert.deepEqual(stages(midnight, at('2026-12-27T00:00:00')), []);
  assert.deepEqual(stages(midnight, at('2026-12-27T08:00:00')), ['dayBefore']);
  assert.deepEqual(stages(midnight, at('2026-12-28T00:00:00')), []);
  assert.deepEqual(stages(midnight, at('2026-12-28T08:00:00')), ['opening']);
});

test('刪除、手動截止、已過結束時間、沒設時間的批次不提醒', () => {
  const now = at('2026-12-28T10:00:00');
  for (const patch of [{ isDeleted: true }, { openOverride: 'closed' }, { applicationEnd: new Date(now - 1) }, { applicationStart: null }]) {
    assert.deepEqual(stages({ ...batch, ...patch }, now), []);
  }
});

const seed = (overrides = {}) => createFakeDb({
  'projects/p1': { name: '甲案', isPublished: false },
  'projects/p2': { name: '乙案', isPublished: true },
  'bookingBatches/b1': batch,
  'bookingBatches/b2': { ...batch, batchCode: '2' },
  'bookingBatches/b3': { ...batch, projectId: 'p2' },
  'users/admin': { roles: ['系統管理員'], lineId: 'Uadmin' },
  'users/staff': { lineId: 'Ustaff' },
  'users/viewer': { lineId: 'Uviewer' },
  'users/other': { lineId: 'Uother' },
  'users/left': { lineId: 'Uleft', disabled: true },
  'users/noLine': {},
  'userPermissions/admin': { permissions: { p1: { systems: ['驗屋預約管理-修改'] } } },
  'userPermissions/staff': { permissions: { p1: { systems: ['驗屋預約管理-修改'] } } },
  'userPermissions/viewer': { permissions: { p1: { systems: ['驗屋預約管理-檢視'] } } },
  'userPermissions/other': { permissions: { p2: { systems: ['驗屋預約管理-修改'] } } },
  'userPermissions/left': { permissions: { p1: { systems: ['驗屋預約管理-修改'] } } },
  'userPermissions/noLine': { permissions: { p1: { systems: ['驗屋預約管理-修改'] } } },
  ...overrides,
});
const run = async (db, nowMs, fail = () => false, isBlocked = async () => false, friends = [], strangers = []) => {
  const sent = [];
  await runReminders({
    db, nowMs, token: 'token', adminLineId: ' Urick ', isBlocked,
    getProjectToken: async name => (name ? `token:${name}` : null),
    // friends：已加建案帳號；strangers：沒加系統通知帳號
    checkFriend: async (token, to) => (token === 'token' ? !strangers.includes(to) : friends.includes(to)),
    push: async (token, to, message, options) => {
      const error = fail(to, token);
      if (error) throw error instanceof Error ? error : new Error('line down');
      sent.push({ to, token, message, options });
    },
  });
  return sent;
};
const logIds = db => [...db.store.keys()].filter(key => key.includes('/notificationLogs/'));

test('只通知總開關關閉的建案；收件人為管理員與修改權限者，同建案合併一則且不重發', async () => {
  const db = seed();
  const now = at('2026-12-28T10:02:00');
  const sent = await run(db, now);
  assert.deepEqual(sent.map(item => item.to).sort(), ['Uadmin', 'Urick', 'Ustaff']);
  const text = JSON.stringify(sent[0].message);
  for (const part of ['甲案', '對保（1）', '對保（2）', '批次已開放']) assert.ok(text.includes(part), part);
  assert.equal(new Set(sent.map(item => item.options.retryKey)).size, 3);
  assert.equal(logIds(db).length, 2);
  assert.deepEqual(await run(db, now + 5 * MIN), []);
});

test('已開啟、項目已刪除、試用建案不發', async () => {
  const now = at('2026-12-28T10:02:00');
  assert.deepEqual(await run(seed({ 'projects/p1': { name: '甲案', isPublished: true } }), now), []);
  assert.deepEqual(await run(seed({ 'projects/p1': { name: '甲案', isPublished: false, bookingMenu: [{ title: '對保', deleted: true }] } }), now), []);
  const trial = seed();
  assert.deepEqual(await run(trial, now, undefined, async () => true), []);
  assert.equal(logIds(trial).length, 0);
});

test('全部失敗會在下次重試，部分失敗不重發', async () => {
  const now = at('2026-12-28T10:02:00');
  const db = seed();
  assert.equal((await run(db, now, () => true)).length, 0);
  assert.equal(logIds(db).length, 0);
  assert.equal((await run(db, now + 5 * MIN, to => to === 'Ustaff')).length, 2);
  assert.equal((await run(db, now + 10 * MIN)).length, 0);
  assert.equal(db.store.get(logIds(db)[0]).failedCount, 1);
});

test('訊息：按鈕用手機瀏覽器開啟批次管理，批次過多時收合', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ label: `初驗（${i}）`, startMs: at('2026-12-28T10:00:00') }));
  const message = buildMessage({ projectId: 'p1', projectName: '甲案', stage: 'dayBefore', items });
  assert.equal(message.contents.footer.contents[0].action.uri, 'https://anxismart.com/?openExternalBrowser=1#/inspection-management/p1/rules');
  assert.ok(JSON.stringify(message).includes('另有 2 個批次'));
  assert.ok(message.altText.length <= 400);
});

const withChannel = () => seed({ 'projects/p1': { name: '甲案', isPublished: false, lineChannelAccessTokenSecretName: 'P1' } });
const route = sent => Object.fromEntries(sent.map(item => [item.to, item.token]));

test('已加建案驗屋帳號的人由該帳號發，其他人由系統通知帳號發，每人一則', async () => {
  const db = withChannel();
  const sent = await run(db, at('2026-12-28T10:02:00'), undefined, undefined, ['Ustaff']);
  assert.equal(sent.length, 3);
  assert.deepEqual(route(sent), { Ustaff: 'token:P1', Uadmin: 'token', Urick: 'token' });
  assert.equal(db.store.get(logIds(db)[0]).projectChannelCount, 1);
});

test('建案沒設定驗屋帳號時全部由系統通知帳號發', async () => {
  const sent = await run(seed(), at('2026-12-28T10:02:00'), undefined, undefined, ['Ustaff']);
  assert.deepEqual([...new Set(sent.map(item => item.token))], ['token']);
});

test('建案帳號被 LINE 拒絕時改用系統通知帳號；沒有回應時不換帳號，避免重複', async () => {
  const now = at('2026-12-28T10:02:00');
  const rejected = Object.assign(new Error('quota'), { response: { status: 429 } });
  const viaProject = error => (to, token) => (token === 'token:P1' ? error : false);
  const retried = await run(withChannel(), now, viaProject(rejected), undefined, ['Ustaff']);
  assert.deepEqual(route(retried), { Ustaff: 'token', Uadmin: 'token', Urick: 'token' });
  const db = withChannel();
  const timedOut = await run(db, now, viaProject(new Error('timeout')), undefined, ['Ustaff']);
  assert.deepEqual(timedOut.map(item => item.to).sort(), ['Uadmin', 'Urick']);
  assert.equal(db.store.get(logIds(db)[0]).failedCount, 1);
});

test('兩邊都沒加好友的人不發送，紀錄標示人數且不重試；查不出好友狀態時仍由系統通知帳號發', async () => {
  const db = withChannel();
  const now = at('2026-12-28T10:02:00');
  const sent = await run(db, now, undefined, undefined, ['Ustaff'], ['Uadmin']);
  assert.deepEqual(route(sent), { Ustaff: 'token:P1', Urick: 'token' });
  const log = db.store.get(logIds(db)[0]);
  assert.deepEqual([log.recipientCount, log.projectChannelCount, log.systemChannelCount, log.notFriendCount, log.failedCount], [3, 1, 1, 1, 0]);
  assert.deepEqual(await run(db, now + 5 * MIN), []);
  const unknown = [];
  await runReminders({
    db: withChannel(), nowMs: now, token: 'token', isBlocked: async () => false,
    getProjectToken: async () => 'token:P1', checkFriend: async () => null, push: async (token, to) => { unknown.push([to, token]); },
  });
  assert.deepEqual(unknown.sort(), [['Uadmin', 'token'], ['Ustaff', 'token']]);
});
