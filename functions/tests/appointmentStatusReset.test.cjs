// 離線跑真正的 functions/index.js（假 Firestore、封鎖對外連線），測後台改預約日期時的狀態處理。
const test = require('node:test');
const assert = require('node:assert/strict');
const { Timestamp } = require('@google-cloud/firestore');
const { db, loadIndex, blockedConnections } = require('./helpers/loadIndexOffline.cjs');

const saved = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {}; console.warn = () => {}; console.error = () => {};
const index = loadIndex();
test.after(() => Object.assign(console, saved));

const TAIPEI = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayStr = (offset) => TAIPEI.format(new Date(Date.now() + offset * 86400000));
const midnight = (s) => Timestamp.fromDate(new Date(`${s}T00:00:00+08:00`));
const APPT = 'appointments/p1_A6-13_handover';

function reset(status, dateOffset = -30) {
  db.store.clear();
  db.store.set('projects/p1', { name: '測試建案' });
  db.store.set('households/p1_A6-13', { projectId: 'p1', unitId: 'A6-13', building: 'A6', 交屋: false, customBatches: { 交屋: '3-2' } });
  db.store.set('bookingBatches/b1', { projectId: 'p1', batchCode: '3-2', bookingType: '交屋', isDeleted: false });
  db.store.set('dateRules/r1', { isDeleted: false, slots: { '10:00': { methods: ['屋主自驗'], capacity: 5 } } });
  for (const off of [-5, 0, 5, 9]) {
    db.store.set(`batchRuleLinks/l${off}`, { batchId: 'b1', date: dayStr(off), ruleId: 'r1', isDeleted: false });
  }
  db.store.set(APPT, {
    projectId: 'p1', unitId: 'A6-13', bookingType: '交屋', batchCode: '3-2', inspectionMethod: '屋主自驗',
    status, isDeleted: false, appointmentDate: midnight(dayStr(dateOffset)), appointmentTimeSlot: '10:00',
  });
}

const edit = (bookingPayload, force = false) => index.inspectionCalendarApi.run({
  data: { action: 'updateAppointment', data: {
    appointmentId: 'p1_A6-13_handover', bookingPayload, householdDocId: 'p1_A6-13', householdPayload: {}, force, silent: true,
  } },
});
const statusNow = () => db.store.get(APPT).status;
const dateNow = () => TAIPEI.format(db.store.get(APPT).appointmentDate.toDate());

test('已完成的交屋預約改到未來日期 → 自動改回預約中（A6-13 的情況）', async () => {
  reset('已完成');
  await edit({ appointmentDate: dayStr(5), lastModifiedByName: '測試' });
  assert.equal(dateNow(), dayStr(5));
  assert.equal(statusNow(), '預約中');
});

test('已完成的預約改到今天 → 預約中（晚上 20:10 排程會再改成已完成）', async () => {
  reset('已完成');
  await edit({ appointmentDate: dayStr(0) });
  assert.equal(statusNow(), '預約中');
});

test('已完成的預約改到過去日期 → 維持已完成', async () => {
  reset('已完成');
  await edit({ appointmentDate: dayStr(-5) });
  assert.equal(dateNow(), dayStr(-5));
  assert.equal(statusNow(), '已完成');
});

test('操作者同一次編輯明確設定狀態 → 以操作者為準', async () => {
  reset('已完成');
  await edit({ appointmentDate: dayStr(5), status: '已完成' });
  assert.equal(statusNow(), '已完成');
});

test('只改備註、不改日期 → 已完成維持不變', async () => {
  reset('已完成');
  await edit({ bookingRemarks: '補充說明' });
  assert.equal(statusNow(), '已完成');
});

test('原本就是預約中的預約改日期 → 仍是預約中', async () => {
  reset('預約中', 5);
  await edit({ appointmentDate: dayStr(9) });
  assert.equal(dateNow(), dayStr(9));
  assert.equal(statusNow(), '預約中');
});

test('預約中的預約改到過去日期 → 自動改為已完成', async () => {
  reset('預約中', 5);
  await edit({ appointmentDate: dayStr(-5) });
  assert.equal(dateNow(), dayStr(-5));
  assert.equal(statusNow(), '已完成');
});

test('已完成 → 誤改到未來 → 手動改回原日期 → 回到已完成', async () => {
  reset('已完成');
  await edit({ appointmentDate: dayStr(9) });
  assert.equal(statusNow(), '預約中');
  await edit({ appointmentDate: dayStr(-30) }, true); // 原日期不在批次內，後台確認後強制儲存
  assert.equal(dateNow(), dayStr(-30));
  assert.equal(statusNow(), '已完成');
});

test('預約中 → 誤改到過去 → 手動改回未來 → 回到預約中', async () => {
  reset('預約中', 5);
  await edit({ appointmentDate: dayStr(-5) });
  await edit({ appointmentDate: dayStr(5) });
  assert.equal(statusNow(), '預約中');
});

test('過去的預約中只改時段、已取消的改日期 → 狀態不變', async () => {
  reset('預約中', -5);
  await edit({ appointmentTimeSlot: '11:00' }, true);
  assert.equal(statusNow(), '預約中');
  reset('取消', 5);
  await edit({ appointmentDate: dayStr(-5) }, true);
  assert.equal(statusNow(), '取消');
});

test('強制儲存（force）也會改回預約中', async () => {
  reset('已完成');
  await edit({ appointmentDate: dayStr(5) }, true);
  assert.equal(statusNow(), '預約中');
});

test('測試過程沒有任何對外連線', () => {
  assert.deepEqual(blockedConnections, []);
});
