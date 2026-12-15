import test from 'node:test';
import assert from 'node:assert/strict';
import { SETTLE_CALC_FIELDS, SETTLE_CALC_MAP, areaDiff, buildSettleCalcMap, isSettleCalcKey } from '../../src/utils/settleCalcColumns.js';
import { editHandoverDate } from '../../src/utils/handoverSettlement.js';

const d = (s) => new Date(`${s}T00:00:00`);
const config = {
  bookingMenu: [{ title: '交屋' }],
  areaSettlement: {},
  handoverSettlement: {
    loan: { basis: 'minDisbursed', housePct: 57, rounding: 'ceil' },
    tax: { periods: [
      { id: 'l115', type: 'land', start: '2026-01-01', end: '2026-12-31' },
      { id: 'h115', type: 'house', start: '2026-04-01', end: '2027-06-30' },
    ] },
  },
};
const full = {
  _docId: 'a', unitId: 'A1-06', buyerName: '甲',
  loanContractAmount: 28080000, loanDisbursedAmount: 27450000, loanRate: 2.38,
  appropriationDate: d('2026-07-08'), handoverDate: d('2026-07-18'),
  settleTaxAmounts: { l115: 2223, h115: 30940 },
  areaSettleContractMain: 70, areaSettleContractBalcony: 8, areaSettleContractCommon: 40,
  areaSettleDeedMain: 69.5, areaSettleDeedBalcony: 8.1, areaSettleDeedCommon: 40.2,
  areaSettleTotalPrice: 30000000, areaSettleParkingPrice: 2500000,
};
const value = (map, id, name) => SETTLE_CALC_MAP[`_settleCalc_${name}`].get(map.get(id));
const tip = (map, id, name) => SETTLE_CALC_MAP[`_settleCalc_${name}`].tip(map.get(id));

test('總表計算欄：和結算單同一組數字，淨額＝面積實收＋稅金淨額－利息補貼', () => {
  const map = buildSettleCalcMap([full], config, '森之樹');
  assert.equal(value(map, 'a', 'loanDays'), 11);
  assert.equal(value(map, 'a', 'loanAmount'), 19689);
  assert.equal(value(map, 'a', 'loanHouse') + value(map, 'a', 'loanLand'), 19689);
  assert.equal(value(map, 'a', 'taxLand'), -1212);
  assert.equal(value(map, 'a', 'taxHouse'), -7396);
  assert.equal(value(map, 'a', 'taxNet'), -8608);
  const { area, statement } = map.get('a');
  assert.equal(value(map, 'a', 'areaAmount'), area.calc.sum.amount);
  assert.equal(value(map, 'a', 'areaPay'), area.calc.pay);
  assert.equal(value(map, 'a', 'net'), statement.total);
  assert.equal(value(map, 'a', 'net'), area.calc.pay - 8608 - 19689);
});

test('資料不足：計算欄空白並說明缺什麼', () => {
  const map = buildSettleCalcMap([{ _docId: 'b', unitId: 'A1-07' }], config, '');
  for (const f of SETTLE_CALC_FIELDS) assert.equal(f.get(map.get('b')), null, f.label);
  assert.match(tip(map, 'b', 'areaPay'), /^缺：.*房地總價/);
  assert.match(tip(map, 'b', 'loanAmount'), /^缺：/);
  assert.match(tip(map, 'b', 'net'), /^未列入：/);
  // 找不到這一戶（無權限時是空的 Map）也不可丟錯
  for (const f of SETTLE_CALC_FIELDS) {
    assert.equal(f.get(undefined), null);
    assert.equal(f.tip(undefined), '');
  }
});

test('計算欄 key 與名稱不重複，且能和戶別欄位區分', () => {
  assert.equal(new Set(SETTLE_CALC_FIELDS.map(f => f.key)).size, SETTLE_CALC_FIELDS.length);
  assert.equal(new Set(SETTLE_CALC_FIELDS.map(f => f.label)).size, SETTLE_CALC_FIELDS.length);
  assert.ok(SETTLE_CALC_FIELDS.every(f => isSettleCalcKey(f.key)));
  assert.equal(isSettleCalcKey('areaSettleNote'), false);
  assert.equal(isSettleCalcKey(undefined), false);
});

test('面積差異：兩邊都有值才算，去掉浮點誤差', () => {
  const unit = { contract: { main: 70.1, balcony: 8, common: null }, deed: { main: 70.3, balcony: null, common: 3 } };
  assert.equal(areaDiff(unit, 'main'), 0.2);
  assert.equal(areaDiff(unit, 'balcony'), null);
  assert.equal(areaDiff(unit, 'common'), null);
  assert.equal(areaDiff(undefined, 'main'), null);
});

test('交屋日修改：畫面帶預約日期時，沒改就不寫入；清空、改日期才寫入', () => {
  const booked = d('2026-12-20');
  const row = {};
  assert.equal(editHandoverDate(row, d('2026-12-20'), booked), false); // 點進去又按 Enter
  assert.deepEqual(row, {});
  assert.equal(editHandoverDate(row, null, booked), false); // 本來就空白
  assert.equal(editHandoverDate(row, d('2026-12-25'), booked), true);
  assert.deepEqual(row.handoverDate, d('2026-12-25'));
  assert.equal(editHandoverDate(row, '', d('2026-12-25')), true);
  assert.equal(row.handoverDate, null);
  // 讀不出的文字仍寫進列資料，由寫入前的檢查略過並提示
  assert.equal(editHandoverDate(row, '下週', booked), true);
  assert.equal(row.handoverDate, '下週');
});
