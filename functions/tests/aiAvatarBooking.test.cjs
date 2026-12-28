// AI 分身：驗屋預約查詢工具與權限
const test = require('node:test');
const assert = require('node:assert/strict');
const { Timestamp } = require('@google-cloud/firestore');
const { createHarness } = require('./helpers/avatarHarness.cjs');
const booking = require('../aiAvatar/domains/booking');

const at = d => Timestamp.fromDate(new Date(`${d}T00:00:00+08:00`));
const opts = { projectId: 'p1' };

function setup() {
  const h = createHarness({
    domains: [booking],
    seed: {
      'projects/p1': {
        name: '測試一', isPublished: true, inspectionStaff: ['阿明'],
        bookingMenu: [{ title: '初驗', methods: [{ title: '屋主自驗' }] }],
        pageSettingsByItem: { 初驗: { pageTitle: '標題' } },
      },
      'households/p1_A1': { projectId: 'p1', unitId: 'A1', initialInspectionBatch: '1', buyerName: '陳買方' },
      'households/p1_A2': { projectId: 'p1', unitId: 'A2', initialInspectionBatch: '1' },
      'bookingBatches/b1': { projectId: 'p1', batchCode: '1', bookingType: '初驗', isDeleted: false, bookingStart: '2099-03-01', bookingEnd: '2099-03-31', applicationStart: at('2020-01-01'), applicationEnd: at('2099-02-01') },
      'batchRuleLinks/l1': { batchId: 'b1', ruleId: 'r1', date: '2099-03-02', projectId: 'p1', isDeleted: false },
      'dateRules/r1': { projectId: 'p1', date: '2099-03-02', isDeleted: false, slots: { '10:00': { capacity: 2, methods: ['屋主自驗'] } } },
      'appointments/ap1': {
        projectId: 'p1', unitId: 'A2', bookingType: '初驗', batchCode: '1', status: '預約中', appointmentDate: at('2099-03-02'), appointmentTimeSlot: '10:00',
        inspectionMethod: '屋主自驗', bookerName: '林先生', inspectors: '阿明',
        scheduleHistory: [{ id: 'h1', at: at('2099-01-05'), fromDate: '2099-03-01', fromTime: '09:00', toDate: '2099-03-02', toTime: '10:00', by: '王' }],
      },
      'appointments/ap2': { projectId: 'p2', unitId: 'Z9', bookingType: '初驗', status: '預約中', appointmentDate: at('2099-03-02'), appointmentTimeSlot: '10:00' },
      'inspectorLeaves/x': { projectId: 'p1', date: '2099-03-02', staffName: '阿明', type: 'am', kind: 'leave' },
      'calendarNotes/n': { projectId: 'p1', date: '2099-03-02', note: '公休', groupId: 'g1' },
    },
  });
  h.user('edit', { permissions: { p1: ['AI 分身', '驗屋預約管理-修改'] } });
  h.user('view', { permissions: { p1: ['AI 分身', '驗屋預約管理-檢視'] } });
  h.user('none', { permissions: { p1: ['AI 分身'] } });
  return h;
}

const range = { dateFrom: '2099-03-01', dateTo: '2099-03-31' };
const CALLS = {
  booking_find_appointments: {}, booking_changes: {}, booking_batches: {}, booking_slots: range,
  booking_unbooked_units: { bookingType: '初驗' }, booking_staff: { view: '名單' }, booking_calendar_notes: range, booking_settings: { section: '一般' },
};

test('權限：沒有驗屋預約權限不能用；檢視只能查部分', async () => {
  const h = setup();
  for (const [name, args] of Object.entries(CALLS)) {
    assert.match((await h.tool('none', name, args, opts)).error, /沒有/);
    const viewed = await h.tool('view', name, args, opts);
    if (['booking_batches', 'booking_settings'].includes(name)) assert.match(viewed.error, /沒有/);
  }
  const denied = await h.propose('view', 'booking.set_system_switch', [{ open: false }], opts);
  assert.ok(denied.error);
  assert.equal(denied.proposal, undefined);
});

test('預約、改期紀錄', async () => {
  const h = setup();
  const found = await h.tool('view', 'booking_find_appointments', { keyword: '林' }, opts);
  assert.equal(found.all.length, 1);
  assert.equal(found.all[0].預約日期, '2099-03-02');
  assert.equal(found.all[0].驗屋人員, '阿明');
  const changes = await h.tool('view', 'booking_changes', {}, opts);
  assert.equal(changes.all[0].紀錄編號, 'h1');
});

test('批次與時段名額', async () => {
  const h = setup();
  const batches = await h.tool('edit', 'booking_batches', {}, opts);
  assert.deepEqual([batches.all[0].批次狀態, batches.all[0].總名額, batches.all[0].剩餘名額, batches.all[0].指派戶數], ['開放中', 2, 1, 2]);
  const detail = await h.tool('view', 'booking_slots', { ...range, unitId: 'A1' }, opts);
  assert.equal(detail.all[0].剩餘, 1);
  const summary = await h.tool('view', 'booking_slots', range, opts);
  assert.equal(summary.all[0].已約, 1);
});

test('未預約戶別、人員、備註、設定', async t => {
  const h = setup();
  t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => [{ date: '20990301', isHoliday: true, description: '測試假日' }] }));
  assert.deepEqual((await h.tool('view', 'booking_unbooked_units', { bookingType: '初驗' }, opts)).all.map(r => r.戶別), ['A1']);
  assert.equal((await h.tool('view', 'booking_staff', { view: '名單' }, opts)).all[0].驗屋人員, '阿明');
  assert.equal((await h.tool('view', 'booking_staff', { view: '排休' }, opts)).all[0].類型, '上休');
  assert.equal((await h.tool('view', 'booking_staff', { view: '工作量' }, opts)).all[0].戶別, 'A2');
  assert.deepEqual((await h.tool('view', 'booking_calendar_notes', range, opts)).all.map(r => r.類型), ['國定假日', '行事曆備註']);
  assert.equal((await h.tool('edit', 'booking_settings', { section: '一般' }, opts)).預約系統總開關, '啟用中');
});

test('系統管理員限定的欄位與同步', async () => {
  const h = setup();
  for (const item of [{ checkDuplicate: 'ON' }, { googleSheetId: 'x' }]) {
    const res = await h.propose('edit', 'booking.update_settings', [item], opts);
    assert.equal(res.proposal, undefined);
  }
  assert.equal((await h.propose('edit', 'booking.sync_sheet', [{ target: '預約資料' }], opts)).proposal, undefined);
  h.user('role-only', { roles: ['系統管理員'], permissions: { p1: ['AI 分身'] } }); // 有角色但沒有本建案的預約修改權限：頁面進不去
  assert.equal((await h.propose('role-only', 'booking.sync_sheet', [{ target: '預約資料' }], opts)).proposal, undefined);
  h.user('admin', { roles: ['系統管理員'], permissions: { p1: ['AI 分身', '驗屋預約管理-修改'] } });
  assert.ok((await h.propose('admin', 'booking.sync_sheet', [{ target: '預約資料' }], opts)).proposal);
});
