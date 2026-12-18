import test from 'node:test';
import assert from 'node:assert/strict';
import {
  activeSalesFilters, createSalesFilters, emptyFilter, filterRange, filterSelection, salesFilterFields,
} from '../../src/utils/salesFilters.js';

const sales = salesFilterFields('sales', '底價');
const quote = salesFilterFields('quote', '底價');

test('全選從空白或部分勾選補齊選項，再按一次取消', () => {
  const scope = ['(無)', '小訂', '簽約'];
  assert.deepEqual(filterSelection([], scope).next, scope);
  const partial = filterSelection(['小訂'], scope);
  assert.equal(partial.count, 1);
  assert.equal(partial.all, false);
  assert.deepEqual(partial.next, ['小訂', '(無)', '簽約']);
  assert.deepEqual(filterSelection(partial.next, scope), { count: 3, all: true, next: [] });
});

test('全選或取消搜尋結果保留搜尋範圍以外的項目', () => {
  const scope = ['林一', '林二'];
  const selected = ['王三', '林一'];
  const result = filterSelection(selected, scope);
  assert.deepEqual(result.next, ['王三', '林一', '林二']);
  assert.deepEqual(filterSelection(result.next, scope).next, ['王三']);
  assert.deepEqual(filterSelection(selected, []), { count: 0, all: false, next: selected });
});

test('多選與區間各計為一項，清除區間不會影響其他條件', () => {
  const values = { ...createSalesFilters(), keyword: '  ', floors: ['1', '3', '5'], areaMin: 0, areaMax: '31.5' };
  const active = activeSalesFilters(sales, values);
  assert.deepEqual(active.map(f => f.key), ['floors', 'area']);
  assert.equal(active[0].summary, '樓層 3 項');
  assert.equal(active[1].text, '房屋面積 0 ～ 31.5 坪');
  Object.assign(values, emptyFilter(active[1]));
  assert.deepEqual(activeSalesFilters(sales, values).map(f => f.key), ['floors']);
  assert.deepEqual(activeSalesFilters(sales, createSalesFilters()), []);
});

test('報價模式使用表價，略過銷控專用條件，單側上限為零仍有效', () => {
  const values = { ...createSalesFilters(), statuses: ['小訂'], totalPriceMax: 0, terraceMin: 1, quoteCustomized: true };
  assert.equal(activeSalesFilters(sales, values).length, 4);
  assert.deepEqual(activeSalesFilters(quote, values).map(f => f.text), ['房屋總價（表價） ≤ 0 萬']);
});

test('數值按大小比較，日期按日曆日比較，允許上下限相等', () => {
  const area = sales.find(f => f.key === 'area');
  const date = sales.find(f => f.key === 'contractDate');
  assert.equal(filterRange(area, { areaMin: '9', areaMax: '10' }).reversed, false);
  assert.equal(filterRange(area, { areaMin: '10', areaMax: '9' }).reversed, true);
  assert.equal(filterRange(date, { contractDateStart: '2026-01-02', contractDateEnd: '2026-01-01' }).reversed, true);
  assert.equal(filterRange(date, { contractDateStart: '2026-01-02', contractDateEnd: '2026-01-02' }).reversed, false);
});
