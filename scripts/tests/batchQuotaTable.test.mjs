import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  MODE, autoCapacity, compressDates, describeDates, groupsFromRules, newRow, normalizeSlots, planSave,
  rowToSlot, rulesFromGroups, slotToRow, tableColumns, validateGroups,
} from '../../src/utils/batchQuotaTable.js';

const { slotRemaining } = createRequire(import.meta.url)('../../functions/utils/slotRemaining.js');

const MENU = [{ method: '自驗', subOptions: [] }, { method: '代驗', subOptions: ['A公司', 'B公司'] }];
const COLS = tableColumns(MENU);
const none = { total: 0, ofMethod: () => 0, ofSub: () => 0 };
const slot = (over = {}) => ({ capacity: 3, methods: ['自驗', '代驗'], methodLimits: {}, subOptionLimits: {}, ...over });
const day = (over) => ({ slots: { '10:00': slot(over), '14:00': slot(over) } });

test('tableColumns：方式一欄，子選項各一欄', () => {
  assert.deepEqual(COLS.map(c => c.key), ['m:自驗', 'm:代驗', 's:代驗:A公司', 's:代驗:B公司']);
  assert.equal(COLS[1].hasSubs, true);
});

test('slotToRow：不限／限額／不開放', () => {
  const row = slotToRow('10:00', slot({ methods: ['自驗'], methodLimits: { 自驗: 2 }, subOptionLimits: { B公司: 0 } }), COLS);
  assert.deepEqual(row.cells['m:自驗'], { mode: MODE.limit, limit: 2 });
  assert.equal(row.cells['m:代驗'].mode, MODE.closed);
  assert.equal(row.cells['s:代驗:A公司'].mode, MODE.unlimited);
  assert.equal(row.cells['s:代驗:B公司'].mode, MODE.closed);
});

test('slotToRow：有勾方式但名額 0，照客戶實際看到的顯示為不開放', () => {
  const legacy = slot({ methodLimits: { 自驗: 0 } });
  assert.equal(slotRemaining(legacy, '自驗', '', none), null); // 後端：不列給客戶
  assert.equal(slotToRow('10:00', legacy, COLS).cells['m:自驗'].mode, MODE.closed);
});

test('rowToSlot：沒改過的列原樣寫回（含表上沒有的欄位）', () => {
  const source = slot({ methodLimits: { 對保文件簽署: 0, 自驗: 0 }, maxCapacity: 5, note: 'x' });
  assert.deepEqual(rowToSlot(slotToRow('10:00', source, COLS), COLS), source);
});

test('rowToSlot：改過的列依三選一寫入，保留已不在選單上的方式設定', () => {
  const row = slotToRow('10:00', slot({ methods: ['自驗', '代驗', '舊方式'], methodLimits: { 對保文件簽署: 0, 自驗: 0 } }), COLS);
  row.cells['m:自驗'] = { mode: MODE.unlimited, limit: null };
  row.cells['s:代驗:A公司'] = { mode: MODE.limit, limit: 2 };
  row.cells['s:代驗:B公司'] = { mode: MODE.closed, limit: null };
  row.dirty = true;
  const out = rowToSlot(row, COLS);
  assert.deepEqual(out.methods, ['舊方式', '自驗', '代驗']);
  assert.deepEqual(out.methodLimits, { 對保文件簽署: 0 }); // 自驗的 0 移除＝不限
  assert.deepEqual(out.subOptionLimits, { A公司: 2, B公司: 0 });
  assert.equal(slotRemaining(out, '自驗', '', none), 3);
  assert.equal(slotRemaining(out, '代驗', 'B公司', none), null);
});

test('rowToSlot：不開放的方式不留在 methods，後端不列出', () => {
  const row = newRow('09:00', 4, COLS);
  row.cells['m:代驗'] = { mode: MODE.closed, limit: null };
  const out = rowToSlot(row, COLS);
  assert.deepEqual(out.methods, ['自驗']);
  assert.equal(slotRemaining(out, '代驗', 'A公司', none), null);
  assert.equal(slotRemaining(out, '自驗', '', none), 4);
});

test('autoCapacity：全部都有限額才自動合計', () => {
  const row = newRow('09:00', 1, COLS);
  assert.equal(autoCapacity(row, COLS), null); // 都不限
  row.cells['m:自驗'] = { mode: MODE.limit, limit: 2 };
  assert.equal(autoCapacity(row, COLS), null); // 代驗的子選項還是不限
  row.cells['s:代驗:A公司'] = { mode: MODE.limit, limit: 3 };
  row.cells['s:代驗:B公司'] = { mode: MODE.closed, limit: null };
  assert.equal(autoCapacity(row, COLS), 5);
  row.cells['m:代驗'] = { mode: MODE.closed, limit: null };
  assert.equal(autoCapacity(row, COLS), 2);
});

test('groupsFromRules：設定相同的日期歸一組，區間外不列', () => {
  const rules = {
    '2026-12-14': day(), '2026-12-15': day(), '2026-12-16': day(), '2026-12-17': day({ capacity: 5 }),
    '2026-12-18': { slots: {} },
  };
  const groups = groupsFromRules(rules, COLS, d => d >= '2026-12-15');
  assert.deepEqual(groups.map(g => g.dates), [['2026-12-15', '2026-12-16'], ['2026-12-17']]);
  assert.deepEqual(groups[0].rows.map(r => r.time), ['10:00', '14:00']);
});

test('rulesFromGroups：沒改過＝內容不變；區間外沿用；沒被選到的日期消失', () => {
  const rules = { '2026-12-14': { ...day(), ruleId: 'r14' }, '2026-12-15': { ...day(), ruleId: 'r15' }, '2026-12-16': { ...day(), ruleId: 'r16' } };
  const inRange = d => d >= '2026-12-15';
  const groups = groupsFromRules(rules, COLS, inRange);
  assert.equal(Object.keys(planSave({ saved: rules, current: rulesFromGroups(groups, COLS, rules, inRange) }).resolutions).length, 0);
  groups[0].dates = ['2026-12-15'];
  const out = rulesFromGroups(groups, COLS, rules, inRange);
  assert.deepEqual(Object.keys(out).sort(), ['2026-12-14', '2026-12-15']);
  assert.equal(out['2026-12-15'].ruleId, 'r15');
  assert.equal(out['2026-12-14'], rules['2026-12-14']);
});

test('normalizeSlots：忽略鍵與方式的順序', () => {
  const a = { '10:00': { capacity: 3, methods: ['自驗', '代驗'], methodLimits: { a: 1, b: 2 } } };
  const b = { '10:00': { methodLimits: { b: 2, a: 1 }, methods: ['代驗', '自驗'], capacity: 3 } };
  assert.equal(normalizeSlots(a), normalizeSlots(b));
});

test('describeDates／compressDates', () => {
  const dates = ['2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31'];
  assert.equal(describeDates(dates), '12/15–12/24 週一～五、12/28–12/31 週一～五');
  assert.equal(describeDates(['2026-12-19']), '12/19（六）');
  assert.equal(describeDates(['2026-12-19', '2026-12-20', '2026-12-21']), '12/19–12/21 每天');
  assert.equal(describeDates(['2026-12-22', '2026-12-26']), '12/22–12/26 週二、六');
  assert.equal(compressDates([]).length, 0);
});

test('planSave：只處理有變的日期；共用的拆開、自己的更新、新日期依內容決定', () => {
  const saved = {
    '2026-12-15': { ...day(), ruleId: 'r15' }, '2026-12-16': { ...day(), ruleId: 'r16' },
    '2026-12-17': { ...day(), ruleId: 'r17' }, '2026-12-18': { ...day(), ruleId: 'r18' },
  };
  const current = {
    '2026-12-15': { ...day({ capacity: 4 }), ruleId: 'r15' }, // 與複驗共用 → 拆開
    '2026-12-16': { ...day({ capacity: 4 }), ruleId: 'r16' }, // 只有自己 → 更新
    '2026-12-17': { ...day(), ruleId: 'r17' },                // 沒變
    '2026-12-21': day(),                                      // 新日期，別的批次有相同內容 → 共用
    '2026-12-22': day({ capacity: 9 }),                       // 新日期，別的批次內容不同 → 自己一份
    '2026-12-23': day(),                                      // 新日期，沒有人用
  };                                                          // 12/18 被取消
  const conflicts = [
    { date: '2026-12-15', existingRule: { ruleId: 'r15', rule: day().slots, sharedBy: ['複驗(001)'] } },
    { date: '2026-12-21', existingRule: { ruleId: 'x21', rule: day().slots, sharedBy: ['複驗(001)'] } },
    { date: '2026-12-22', existingRule: { ruleId: 'x22', rule: day().slots, sharedBy: ['複驗(001)'] } },
  ];
  const { resolutions, split } = planSave({ saved, current, conflicts });
  assert.deepEqual(resolutions, {
    '2026-12-15': { mode: 'create_independent' },
    '2026-12-16': { mode: 'update_shared', targetRuleId: 'r16' },
    '2026-12-18': { mode: 'remove' },
    '2026-12-21': { mode: 'link', targetRuleId: 'x21' },
    '2026-12-22': { mode: 'create_independent' },
    '2026-12-23': { mode: 'create_shared' },
  });
  assert.deepEqual(split, [{ date: '2026-12-15', sharedBy: ['複驗(001)'] }]);
});

test('planSave：自己另有一份設定時，別的批次的共用設定不影響', () => {
  const saved = { '2026-12-15': { ...day(), ruleId: 'mine' } };
  const current = { '2026-12-15': { ...day({ capacity: 4 }), ruleId: 'mine' } };
  const conflicts = [{ date: '2026-12-15', existingRule: { ruleId: 'theirs', rule: day().slots, sharedBy: ['初驗(003)'] } }];
  assert.deepEqual(planSave({ saved, current, conflicts }).resolutions, { '2026-12-15': { mode: 'update_shared', targetRuleId: 'mine' } });
});

test('validateGroups：只檢查改過的列', () => {
  const legacy = slotToRow('10:00', { capacity: 0, methods: [] }, COLS);
  assert.equal(validateGroups([{ dates: ['2026-12-15'], rows: [legacy] }]), '');
  const bad = newRow('09:00', 0, COLS);
  bad.capacity = 0;
  assert.match(validateGroups([{ dates: ['2026-12-15'], rows: [bad] }]), /09:00 的名額/);
  const limit = newRow('09:00', 2, COLS);
  limit.cells['m:自驗'] = { mode: MODE.limit, limit: null };
  assert.match(validateGroups([{ dates: ['2026-12-15'], rows: [limit] }]), /限額/);
  assert.equal(validateGroups([{ dates: [], rows: [bad] }]), ''); // 沒有日期的組不會寫入
});
