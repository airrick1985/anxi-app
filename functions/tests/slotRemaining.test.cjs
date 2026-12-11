const test = require('node:test');
const assert = require('node:assert/strict');
const { slotRemaining } = require('../utils/slotRemaining');

const counts = ({ total = 0, methods = {}, subs = {} } = {}) =>
  ({ total, ofMethod: m => methods[m] || 0, ofSub: s => subs[s] || 0 });

test('沒勾這個方式不列出', () => {
  assert.equal(slotRemaining({ capacity: 4, methods: ['代驗'] }, '自驗', '', counts()), null);
  assert.equal(slotRemaining({ capacity: 4 }, '自驗', '', counts()), null);
  assert.equal(slotRemaining(null, '自驗', '', counts()), null);
});

test('子選項名額：0 不列出，其餘扣掉已約', () => {
  const slot = { capacity: 6, methods: ['代驗'], subOptionLimits: { A公司: 3, B公司: 0 } };
  assert.equal(slotRemaining(slot, '代驗', 'A公司', counts({ subs: { A公司: 2 } })), 1);
  assert.equal(slotRemaining(slot, '代驗', 'A公司', counts({ subs: { A公司: 5 } })), 0);
  assert.equal(slotRemaining(slot, '代驗', 'B公司', counts()), null);
});

test('方式名額：0 不列出，其餘扣掉已約', () => {
  const slot = { capacity: 6, methods: ['自驗', '代驗'], methodLimits: { 自驗: 2, 代驗: 0 } };
  assert.equal(slotRemaining(slot, '自驗', '', counts({ total: 3, methods: { 自驗: 1 } })), 1);
  assert.equal(slotRemaining(slot, '代驗', '', counts()), null);
});

test('方式名額合計超過時段總名額上限時，受上限限制', () => {
  const slot = { capacity: 4, maxCapacity: 4, methods: ['自驗', '代驗'], methodLimits: { 自驗: 3, 代驗: 3 } };
  assert.equal(slotRemaining(slot, '自驗', '', counts({ total: 3, methods: { 代驗: 3 } })), 1);
});

test('方式未設定名額（不限）：用時段名額', () => {
  assert.equal(slotRemaining({ capacity: 4, methods: ['自驗'] }, '自驗', '', counts({ total: 1 })), 3);
  assert.equal(slotRemaining({ capacity: 4, methods: ['自驗'], methodLimits: {} }, '自驗', '', counts({ total: 4 })), 0);
  assert.equal(slotRemaining({ capacity: 0, methods: ['自驗'] }, '自驗', '', counts()), null);
});

test('不限＋有時段總名額上限：照樣列出（以前會被跳過）', () => {
  const slot = { capacity: 4, maxCapacity: 6, methods: ['自驗', '代驗'], methodLimits: { 代驗: 2 } };
  assert.equal(slotRemaining(slot, '自驗', '', counts({ total: 1, methods: { 代驗: 1 } })), 3);
  // 上限比時段名額低時取上限
  assert.equal(slotRemaining({ capacity: 6, maxCapacity: 4, methods: ['自驗'] }, '自驗', '', counts({ total: 1 })), 3);
  assert.equal(slotRemaining({ capacity: 4, maxCapacity: 4, methods: ['自驗'] }, '自驗', '', counts({ total: 4 })), 0);
});

test('子選項未設定名額、有時段總名額上限：共用上限', () => {
  const slot = { capacity: 6, maxCapacity: 5, methods: ['代驗'], subOptionLimits: { A公司: 3 } };
  assert.equal(slotRemaining(slot, '代驗', 'B公司', counts({ subs: { A公司: 2 } })), 3);
});

test('內部代填：沒有名額也列出，剩餘為 0', () => {
  assert.equal(slotRemaining({ capacity: 0, methods: ['自驗'] }, '自驗', '', counts(), true), 0);
  assert.equal(slotRemaining({ capacity: 4, methods: ['自驗'], methodLimits: { 自驗: 0 } }, '自驗', '', counts(), true), 0);
  assert.equal(slotRemaining({ capacity: 4, methods: ['代驗'], subOptionLimits: { A公司: 0 } }, '代驗', 'A公司', counts(), true), 0);
});
