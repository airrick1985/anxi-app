import test from 'node:test';
import assert from 'node:assert/strict';
import {
  batchIssues, checkBatchQuota, countAssignedUnits, householdBatchCode, quotaTargets, slotRemaining,
} from '../../src/utils/batchQuotaHealth.js';
import { createRequire } from 'node:module';

const { slotRemaining: backendSlotRemaining } = createRequire(import.meta.url)('../../functions/utils/slotRemaining.js');

const TODAY = '2026-12-11';
const BATCH = {
  id: 'b1', projectId: 'p1', batchCode: '1', bookingType: '初驗', quotaMode: 'shared',
  bookingStart: '2026-12-01', bookingEnd: '2026-12-31',
};
const MENU = [{ method: '自驗', subOptions: [] }, { method: '代驗', subOptions: ['A公司', 'B公司'] }];
const check = (over = {}) => checkBatchQuota({ batch: BATCH, menuMethods: MENU, rules: {}, today: TODAY, ...over });
const keys = issues => issues.map(i => i.key);
const appt = (date, timeSlot, method, subOption = '') =>
  ({ date, timeSlot, bookingType: '初驗', batchCode: '1', method, subOption });

test('quotaTargets：方式有子選項時以子選項為單位', () => {
  assert.deepEqual(quotaTargets(MENU).map(t => t.label), ['自驗', '代驗－A公司', '代驗－B公司']);
});

test('slotRemaining：沒勾方式或名額 0 不列出', () => {
  const none = { total: 0, byMethod: {}, bySub: {} };
  assert.equal(slotRemaining({ capacity: 4, methods: ['代驗'] }, '自驗', '', none), null);
  assert.equal(slotRemaining({ capacity: 0, methods: ['自驗'] }, '自驗', '', none), null);
  assert.equal(slotRemaining({ capacity: 4, methods: ['自驗'], methodLimits: { 自驗: 0 } }, '自驗', '', none), null);
  assert.equal(slotRemaining({ capacity: 4, methods: ['代驗'], subOptionLimits: { A公司: 0 } }, '代驗', 'A公司', none), null);
  assert.equal(slotRemaining(4, '自驗', '', none), null);
});

test('slotRemaining：子選項名額 > 方式名額 > 時段名額', () => {
  const counts = { total: 3, byMethod: { 自驗: 1, 代驗: 2 }, bySub: { A公司: 2 } };
  const slot = { capacity: 6, methods: ['自驗', '代驗'], methodLimits: { 自驗: 2 }, subOptionLimits: { A公司: 3 } };
  assert.equal(slotRemaining(slot, '代驗', 'A公司', counts), 1);
  assert.equal(slotRemaining(slot, '自驗', '', counts), 1);
  assert.equal(slotRemaining({ capacity: 6, methods: ['自驗'] }, '自驗', '', counts), 3);
  // 沒設子選項名額、有時段總名額上限：共用上限
  assert.equal(slotRemaining({ capacity: 6, maxCapacity: 5, methods: ['代驗'], subOptionLimits: { A公司: 3 } },
    '代驗', 'B公司', counts), 3);
});

test('slotRemaining：方式不限＋有時段總名額上限，照樣列出', () => {
  assert.equal(slotRemaining({ capacity: 6, maxCapacity: 6, methods: ['自驗'] }, '自驗', '', {}), 6);
  assert.equal(slotRemaining({ capacity: 6, maxCapacity: 4, methods: ['自驗'] }, '自驗', '', { total: 1 }), 3);
});

test('slotRemaining：與後端 functions/utils/slotRemaining.js 逐項相同', () => {
  const pick = (list, i) => list[i % list.length];
  let checked = 0;
  for (let i = 0; i < 20000; i++) {
    const slot = {
      methods: pick([['A', 'B'], ['A'], ['B']], i),
      capacity: pick([0, 1, 2, 4, undefined], i >> 1),
      maxCapacity: pick([undefined, null, 0, 2, 5], i >> 2),
      methodLimits: pick([undefined, {}, { A: 0 }, { A: 2 }, { B: 3 }, { A: 1, B: 3 }, { A: null }], i >> 3),
      subOptionLimits: pick([undefined, {}, { x: 0 }, { x: 2 }, { y: 1 }, { x: null }, { x: 1, y: 0 }], i >> 5),
    };
    const method = pick(['A', 'B'], i >> 7);
    const subOption = pick(['', 'x', 'y'], i >> 8);
    const byMethod = { A: pick([0, 1, 2], i >> 9), B: pick([0, 1, 3], i >> 10) };
    const bySub = { x: pick([0, 1, 2], i >> 11), y: pick([0, 1], i >> 12) };
    const total = byMethod.A + byMethod.B;
    const backend = backendSlotRemaining(slot, method, subOption,
      { total, ofMethod: m => byMethod[m] || 0, ofSub: s => bySub[s] || 0 });
    assert.equal(slotRemaining(slot, method, subOption, { total, byMethod, bySub }), backend,
      JSON.stringify({ slot, method, subOption, byMethod, bySub }));
    checked += 1;
  }
  assert.equal(checked, 20000);
});

test('批次沒有任何日期規則：無名額', () => {
  const result = check();
  assert.deepEqual(result.none, ['自驗', '代驗－A公司', '代驗－B公司']);
  assert.deepEqual(keys(batchIssues(result)), ['empty']);
});

test('部分方式／子選項沒有名額', () => {
  const rules = { '2026-12-20': { slots: { '09:00': { capacity: 4, methods: ['自驗', '代驗'], subOptionLimits: { A公司: 2, B公司: 0 } } } } };
  const result = check({ rules });
  assert.deepEqual(result.none, ['代驗－B公司']);
  const issues = batchIssues(result);
  assert.deepEqual(keys(issues), ['none']);
  assert.equal(issues[0].label, '1 項無名額');
  assert.deepEqual(issues[0].items, ['代驗－B公司']);
});

test('方式沒被勾在任何時段：無名額', () => {
  const rules = { '2026-12-20': { slots: { '09:00': { capacity: 4, methods: ['自驗'] } } } };
  assert.deepEqual(check({ rules }).none, ['代驗－A公司', '代驗－B公司']);
});

test('全部可約：不提醒', () => {
  const rules = { '2026-12-20': { slots: { '09:00': { capacity: 4, methods: ['自驗', '代驗'], subOptionLimits: { A公司: 2, B公司: 2 } } } } };
  const result = check({ rules });
  assert.ok(result.targets.every(t => t.state === 'ok'));
  assert.deepEqual(batchIssues(result, { unitCount: 5 }), []);
});

test('個別方式約滿不提醒，全部約滿才提醒', () => {
  const menuMethods = [{ method: '自驗', subOptions: [] }, { method: '代驗', subOptions: [] }];
  const rules = { '2026-12-20': { slots: { '09:00': { capacity: 2, methods: ['自驗', '代驗'], methodLimits: { 自驗: 1, 代驗: 1 } } } } };
  const one = check({ rules, menuMethods, appointments: [appt('2026-12-20', '09:00', '自驗')] });
  assert.deepEqual(one.full, ['自驗']);
  assert.deepEqual(batchIssues(one), []);
  const all = check({
    rules, menuMethods,
    appointments: [appt('2026-12-20', '09:00', '自驗'), appt('2026-12-20', '09:00', '代驗')],
  });
  assert.deepEqual(keys(batchIssues(all)), ['full']);
});

test('有名額的日期都是今天以前：日期已過', () => {
  const menuMethods = [{ method: '自驗', subOptions: [] }];
  const rules = {
    '2026-12-10': { slots: { '09:00': { capacity: 2, methods: ['自驗'] } } },
    '2026-12-11': { slots: { '09:00': { capacity: 2, methods: ['自驗'] } } },
  };
  const result = check({ rules, menuMethods });
  assert.deepEqual(result.past, ['自驗']);
  assert.deepEqual(keys(batchIssues(result)), ['past']);
});

test('日期不在可預約區間視同約不到', () => {
  const menuMethods = [{ method: '自驗', subOptions: [] }];
  const rules = { '2027-01-05': { slots: { '09:00': { capacity: 2, methods: ['自驗'] } } } };
  assert.deepEqual(check({ rules, menuMethods }).past, ['自驗']);
});

test('獨立名額只算本批次的預約', () => {
  const menuMethods = [{ method: '自驗', subOptions: [] }];
  const rules = { '2026-12-20': { slots: { '09:00': { capacity: 1, methods: ['自驗'] } } } };
  const other = { ...appt('2026-12-20', '09:00', '自驗'), batchCode: '2' };
  assert.deepEqual(check({ rules, menuMethods, appointments: [other] }).full, ['自驗']);
  const isolated = check({ batch: { ...BATCH, quotaMode: 'isolated' }, rules, menuMethods, appointments: [other] });
  assert.deepEqual(isolated.full, []);
});

test('跨日期總名額：0 視為無名額，用完視為約滿', () => {
  const menuMethods = [{ method: '代驗', subOptions: ['A公司'] }];
  const rules = {
    '2026-12-20': { slots: { '09:00': { capacity: 4, methods: ['代驗'], subOptionLimits: { A公司: 2 } } } },
    '2026-12-21': { slots: { '09:00': { capacity: 4, methods: ['代驗'], subOptionLimits: { A公司: 2 } } } },
  };
  const closed = { ...BATCH, subOptionTotalLimits: [{ method: '代驗', subOption: 'A公司', limit: 0 }] };
  assert.deepEqual(check({ batch: closed, batches: [closed], rules, menuMethods }).none, ['代驗－A公司']);
  const one = { ...BATCH, subOptionTotalLimits: [{ method: '代驗', subOption: 'A公司', limit: 1 }] };
  const used = check({
    batch: one, batches: [one], rules, menuMethods,
    appointments: [appt('2026-12-20', '09:00', '代驗', 'A公司')],
  });
  assert.deepEqual(used.full, ['代驗－A公司']);
});

test('預約項目沒有方式：不檢查名額', () => {
  assert.deepEqual(batchIssues(check({ menuMethods: [] })), []);
});

test('戶別指派：customBatches 優先，其餘比照後端', () => {
  assert.equal(householdBatchCode({ customBatches: { 初驗: '3' }, initialInspectionBatch: '1' }, '初驗'), '3');
  assert.equal(householdBatchCode({ initialInspectionBatch: '1' }, '初驗'), '1');
  assert.equal(householdBatchCode({ reInspectionBatch: '2' }, '複驗'), '2');
  assert.equal(householdBatchCode({ reInspectionBatch: '2' }, '交屋'), '2');
  assert.equal(householdBatchCode({}, '交屋'), '');
  const households = [{ initialInspectionBatch: 1 }, { initialInspectionBatch: '2' }, { customBatches: { 初驗: '1' } }];
  assert.equal(countAssignedUnits(households, BATCH), 2);
});

test('未指派戶別', () => {
  const menuMethods = [{ method: '自驗', subOptions: [] }];
  const rules = { '2026-12-20': { slots: { '09:00': { capacity: 2, methods: ['自驗'] } } } };
  const result = check({ rules, menuMethods });
  assert.deepEqual(keys(batchIssues(result, { unitCount: 0 })), ['noUnits']);
  assert.deepEqual(batchIssues(result, { unitCount: null }), []);
  assert.deepEqual(keys(batchIssues(check(), { unitCount: 0 })), ['empty', 'noUnits']);
});
