// 離線跑真正的 functions/index.js（假 Firestore、封鎖對外連線），測改期紀錄與還原。
const test = require('node:test');
const assert = require('node:assert/strict');
const { Timestamp } = require('@google-cloud/firestore');
const { db, loadIndex, blockedConnections } = require('./helpers/loadIndexOffline.cjs');
const { MAX_ENTRIES, appendScheduleHistory, restoredStatus } = require('../bookingScheduleHistory');

const saved = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {}; console.warn = () => {}; console.error = () => {};
const index = loadIndex();
test.after(() => Object.assign(console, saved));

const TAIPEI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayStr = (offset) => TAIPEI.format(new Date(Date.now() + offset * 86400000));
const midnight = (s) => Timestamp.fromDate(new Date(`${s}T00:00:00+08:00`));
const APPT = 'appointments/a1';

function reset(status, dateOffset, extra = {}) {
  db.store.clear();
  db.store.set('projects/p1', { name: '測試建案' });
  db.store.set('households/p1_A1', { projectId: 'p1', unitId: 'A1', building: 'A', customBatches: { 交屋: 'B1' } });
  db.store.set('bookingBatches/b1', { projectId: 'p1', batchCode: 'B1', bookingType: '交屋', isDeleted: false });
  db.store.set('dateRules/r1', { isDeleted: false, slots: { '10:00': { methods: ['屋主自驗'], capacity: 1 }, '14:00': { methods: ['屋主自驗'], capacity: 1 } } });
  for (const off of [5, 9]) db.store.set(`batchRuleLinks/l${off}`, { batchId: 'b1', date: dayStr(off), ruleId: 'r1', isDeleted: false });
  db.store.set(APPT, {
    projectId: 'p1', unitId: 'A1', bookingType: '交屋', batchCode: 'B1', inspectionMethod: '屋主自驗',
    status, isDeleted: false, appointmentDate: midnight(dayStr(dateOffset)), appointmentTimeSlot: '10:00', ...extra,
  });
}
const call = (data) => index.inspectionCalendarApi.run({
  data: { action: 'updateAppointment', data: { appointmentId: 'a1', householdDocId: 'p1_A1', householdPayload: {}, silent: true, ...data } },
});
const edit = (bookingPayload, force = false) => call({ bookingPayload: { ...bookingPayload, lastModifiedByName: '王小明' }, force });
const restore = (id, force = false) => call({ bookingPayload: { lastModifiedByName: '陳小華' }, restoreHistoryId: id, force });
const appt = () => db.store.get(APPT);
const now = () => ({ date: TAIPEI.format(appt().appointmentDate.toDate()), time: appt().appointmentTimeSlot, status: appt().status });

test('改日期時段 → 記下修改前後、狀態與修改人，並回傳給前端', async () => {
  reset('預約中', 5);
  const res = await edit({ appointmentDate: dayStr(9), appointmentTimeSlot: '14:00' });
  const [entry] = appt().scheduleHistory;
  assert.equal(appt().scheduleHistory.length, 1);
  assert.deepEqual(
    [entry.fromDate, entry.fromTime, entry.fromStatus, entry.toDate, entry.toTime, entry.by],
    [dayStr(5), '10:00', '預約中', dayStr(9), '14:00', '王小明'],
  );
  assert.ok(!Number.isNaN(Date.parse(entry.at)));
  assert.equal((res.data || res).scheduleChange.id, entry.id);
});

test('只改備註、或送出相同日期 → 不留紀錄', async () => {
  reset('預約中', 5);
  const res = await edit({ bookingRemarks: '補充' });
  await edit({ appointmentDate: dayStr(5), appointmentTimeSlot: '10:00' });
  assert.equal(appt().scheduleHistory, undefined);
  assert.equal((res.data || res).scheduleChange, undefined);
});

test('還原 → 回到原日期時段，並留下還原紀錄', async () => {
  reset('預約中', 5);
  await edit({ appointmentDate: dayStr(9), appointmentTimeSlot: '14:00' });
  await restore(appt().scheduleHistory[0].id);
  assert.deepEqual(now(), { date: dayStr(5), time: '10:00', status: '預約中' });
  assert.equal(appt().scheduleHistory.length, 2);
  assert.equal(appt().scheduleHistory[1].restored, true);
  assert.equal(appt().scheduleHistory[1].by, '陳小華');
});

test('已完成誤改到未來再還原 → 狀態回到已完成（過去日期不受批次規則限制）', async () => {
  reset('已完成', -30);
  await edit({ appointmentDate: dayStr(5) });
  assert.equal(now().status, '預約中');
  await restore(appt().scheduleHistory[0].id);
  assert.deepEqual(now(), { date: dayStr(-30), time: '10:00', status: '已完成' });
});

test('隔幾次修改後可跳回較早的一筆', async () => {
  reset('預約中', 5);
  await edit({ appointmentDate: dayStr(9) });
  await edit({ appointmentTimeSlot: '14:00' });
  await restore(appt().scheduleHistory[0].id);
  assert.deepEqual(now(), { date: dayStr(5), time: '10:00', status: '預約中' });
});

test('原時段已被別人約走 → 擋下，強制後可還原', async () => {
  reset('預約中', 5);
  await edit({ appointmentDate: dayStr(9) });
  db.store.set('appointments/other', { projectId: 'p1', unitId: 'A2', bookingType: '交屋', status: '預約中', isDeleted: false, appointmentDate: midnight(dayStr(5)), appointmentTimeSlot: '10:00' });
  const { id } = appt().scheduleHistory[0];
  await assert.rejects(restore(id), /SLOT_FULL/);
  assert.equal(now().date, dayStr(9));
  await restore(id, true);
  assert.equal(now().date, dayStr(5));
});

test('已取消的預約、找不到的紀錄 → 不可還原', async () => {
  reset('預約中', 5);
  await edit({ appointmentDate: dayStr(9) });
  await assert.rejects(restore('不存在'), /找不到這筆修改紀錄/);
  const { id } = appt().scheduleHistory[0];
  db.store.set(APPT, { ...appt(), status: '取消' });
  await assert.rejects(restore(id, true), /已取消/);
  assert.equal(now().date, dayStr(9));
});

test('還原後的狀態：未來／過去／今天', () => {
  const at = (time) => new Date(`2026-12-21T${time}:00+08:00`);
  const s = (fromDate, fromStatus, time = '14:00') => restoredStatus({ fromDate, fromStatus }, at(time));
  assert.equal(s('2026-12-22', '已完成'), '預約中');
  assert.equal(s('2026-12-20', '預約中'), '已完成');
  assert.equal(s('2026-12-21', '預約中'), '預約中');
  assert.equal(s('2026-12-21', '已完成'), '已完成');
  assert.equal(s('2026-12-21', '預約中', '20:30'), '已完成'); // 當天排程已跑完
  assert.equal(s('2026-12-21', '預約中', '00:05'), '預約中');
});

test(`只保留最近 ${MAX_ENTRIES} 筆`, () => {
  let history;
  for (let i = 0; i < MAX_ENTRIES + 3; i++) history = appendScheduleHistory(history, { from: { date: `d${i}` }, to: {} }).history;
  assert.equal(history.length, MAX_ENTRIES);
  assert.equal(history.at(-1).fromDate, `d${MAX_ENTRIES + 2}`);
});

test('測試過程沒有任何對外連線', () => assert.deepEqual(blockedConnections, []));
