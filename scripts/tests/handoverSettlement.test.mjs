import test from 'node:test';
import assert from 'node:assert/strict';
import {
  autoPeriodLabel, bookedHandoverDate, buildSettleUnits, buildStatement, calcLoanSubsidy, calcTaxItem, calcTaxSubsidy,
  dayNumber, effectiveHandoverDate, handoverBookingType, normalizePeriods, resolveBasis, resolveDirection,
  resolveSettleSettings, roundBy, summarizeLoan, summarizeTax, taxColumnLabel,
} from '../../src/utils/handoverSettlement.js';

const d = (s) => new Date(`${s}T00:00:00`);
const loanSettings = (patch = {}) => resolveSettleSettings({ loan: { basis: 'minDisbursed', rounding: 'ceil', housePct: 57, ...patch } }).loan;
const handoverOf = (h) => effectiveHandoverDate(h, null);

// ───── 利息補貼：森之樹結算表「銀行利率」實際資料 ─────

test('利息補貼：撥款與合約孰低 × 利率 ÷ 365 × 天數，無條件進位（森之樹 A1-06、A1-07、A1-08）', () => {
  const rows = [
    // [合約, 撥款, 利率%, 撥款日, 交屋日, 結算表補貼]
    [28080000, 27450000, 2.38, '2026-07-08', '2026-07-18', 19689],
    [26920000, 25000000, 2.3, '2026-10-14', '2026-11-26', 69316],
    [28200000, 15000000, 2.3, '2026-06-05', '2026-06-22', 17014],
    [28400000, 28050000, 2.43, '2026-06-05', '2026-06-30', 48554], // 結算表手填 48553（捨去）
  ];
  for (const [contract, disbursed, rate, start, end, expected] of rows) {
    const h = { loanContractAmount: contract, loanDisbursedAmount: disbursed, loanRate: rate, appropriationDate: d(start), handoverDate: d(end) };
    const c = calcLoanSubsidy(h, loanSettings(), handoverOf(h));
    assert.equal(c.status, 'ok');
    assert.equal(c.amount, expected, `${start}–${end}`);
  }
});

test('利息補貼：天數含頭尾、房屋／土地拆分（土地＝總額－房屋）', () => {
  const h = { loanContractAmount: 28080000, loanDisbursedAmount: 27450000, loanRate: '2.38', appropriationDate: d('2026-07-08'), handoverDate: d('2026-07-18') };
  const c = calcLoanSubsidy(h, loanSettings(), handoverOf(h));
  assert.equal(c.days, 11);
  assert.equal(c.basisAmount, 27450000);
  assert.equal(c.house, Math.round(19689 * 0.57));
  assert.equal(c.house + c.land, 19689);
});

test('利息補貼：預設基準為核貸與合約孰低；個別戶可改基準', () => {
  const h = { loanContractAmount: 30000000, loanApprovedAmount: 28000000, loanDisbursedAmount: 31000000, loanRate: 2, appropriationDate: d('2026-01-01'), handoverDate: d('2026-01-10') };
  const def = calcLoanSubsidy(h, resolveSettleSettings({}).loan, handoverOf(h));
  assert.equal(def.basis.key, 'minApproved');
  assert.equal(def.basisAmount, 28000000);
  const unit = calcLoanSubsidy({ ...h, loanBasis: '合約銀貸' }, resolveSettleSettings({}).loan, handoverOf(h));
  assert.equal(unit.basis.key, 'contract');
  assert.equal(unit.basisFromUnit, true);
  assert.equal(unit.basisAmount, 30000000);
});

test('利息補貼：缺資料列出缺少項目；指定金額優先；不補貼為 0', () => {
  const h = { loanContractAmount: 30000000, loanRate: 2, appropriationDate: d('2026-01-01') };
  const miss = calcLoanSubsidy(h, loanSettings(), handoverOf(h));
  assert.equal(miss.status, 'missing');
  assert.deepEqual(miss.missing, ['撥款金額', '交屋日']);

  const fixed = calcLoanSubsidy({ ...h, loanInterestFixed: '18,154' }, loanSettings(), handoverOf(h));
  assert.equal(fixed.status, 'ok');
  assert.equal(fixed.fixed, true);
  assert.equal(fixed.amount, 18154);

  const none = calcLoanSubsidy({ ...h, loanNoSubsidy: true }, loanSettings(), handoverOf(h));
  assert.equal(none.status, 'none');
  assert.equal(none.amount, 0);
});

test('利息補貼：交屋日早於撥款日 → 0 元並提示', () => {
  const h = { loanContractAmount: 29540000, loanDisbursedAmount: 20000000, loanRate: 2.6, appropriationDate: d('2026-08-03'), handoverDate: d('2026-07-20') };
  const c = calcLoanSubsidy(h, loanSettings(), handoverOf(h));
  assert.equal(c.amount, 0);
  assert.deepEqual(c.warnings, ['交屋日早於撥款日']);
});

test('進位方式', () => {
  assert.equal(roundBy(100.0000000001, 'ceil'), 100);
  assert.equal(roundBy(100.2, 'ceil'), 101);
  assert.equal(roundBy(100.5, 'round'), 101);
  assert.equal(roundBy(100.9, 'floor'), 100);
});

// ───── 稅金補貼：森之樹結算表「地價稅」「房屋稅」 ─────

const PERIODS = normalizePeriods([
  { id: 'h115', type: 'house', start: '2026-04-01', end: '2027-06-30', paidDate: '' },
  { id: 'l115', type: 'land', start: '2026-01-01', end: '2026-12-31', paidDate: '' },
]);

test('課稅期間：天數、自動名稱、排序', () => {
  assert.equal(PERIODS[0].type, 'land');
  assert.equal(PERIODS[0].days, 365);
  assert.equal(PERIODS[0].displayLabel, '115年');
  assert.equal(PERIODS[1].days, 456);
  assert.equal(PERIODS[1].displayLabel, '115/04–116/06');
  assert.equal(taxColumnLabel(PERIODS[0]), '地價稅 115年(元)');
  assert.equal(autoPeriodLabel('2026-01-01', '2026-06-30'), '115/01–115/06');
  assert.equal(normalizePeriods([{ id: 'x', type: 'land', start: '2026-02-01', end: '2026-01-01' }]).length, 0);
});

test('稅金：未繳期 → 建商補貼交屋前天數（森之樹 A1-06）', () => {
  const h = { handoverDate: d('2026-07-18'), settleTaxAmounts: { l115: 2223, h115: 30940 } };
  const t = calcTaxSubsidy(h, PERIODS, handoverOf(h));
  assert.equal(t.byType.land.days, 199);
  assert.equal(t.byType.land.amount, 1212);
  assert.equal(t.byType.land.direction, 'seller');
  assert.equal(t.byType.house.days, 109);
  assert.equal(t.byType.house.amount, 7396); // 結算表 7395.7456（未取整）
  assert.equal(t.net, -(1212 + 7396));
  assert.equal(t.seller, 1212 + 7396);
  assert.equal(t.ready, true);
});

test('稅金：交屋日在建商繳納日（含）之後 → 買方補繳交屋後天數', () => {
  const periods = normalizePeriods([{ id: 'l115', type: 'land', start: '2026-01-01', end: '2026-12-31', paidDate: '2026-11-06' }]);
  const h = { handoverDate: d('2026-11-06'), settleTaxAmounts: { l115: 2184 } };
  const item = calcTaxItem('land', h, periods, handoverOf(h));
  assert.equal(item.direction, 'buyer');
  assert.equal(item.sellerDays, 310);
  assert.equal(item.days, 55);
  assert.equal(item.amount, 329); // 森之樹 B6-03
  assert.equal(item.signed, 329);
  const before = { ...h, handoverDate: d('2026-11-05') };
  assert.equal(calcTaxItem('land', before, periods, handoverOf(before)).direction, 'seller');
});

test('稅金：個別戶指定方向；缺稅額、無對應期間、未設定期間', () => {
  const h = { handoverDate: d('2026-11-06'), taxLandDirection: '買方補繳', settleTaxAmounts: { l115: 2184 } };
  const item = calcTaxItem('land', h, PERIODS, handoverOf(h));
  assert.equal(item.direction, 'buyer');
  assert.equal(item.directionFromUnit, true);
  assert.equal(item.amount, 329);

  const noAmount = { handoverDate: d('2026-07-18') };
  assert.deepEqual(calcTaxItem('land', noAmount, PERIODS, handoverOf(noAmount)).missing, ['地價稅稅額']);

  const out = { handoverDate: d('2027-01-05'), settleTaxAmounts: { l115: 100 } };
  assert.equal(calcTaxItem('land', out, PERIODS, handoverOf(out)).status, 'noPeriod');

  const onlyLand = PERIODS.filter(p => p.type === 'land');
  const t = calcTaxSubsidy({ handoverDate: d('2026-07-18'), settleTaxAmounts: { l115: 2223 } }, onlyLand, handoverOf({ handoverDate: d('2026-07-18') }));
  assert.equal(t.byType.house.status, 'unset');
  assert.equal(t.ready, true);
});

test('選項解析', () => {
  assert.equal(resolveBasis('撥款').key, 'disbursed');
  assert.equal(resolveBasis('minApproved').key, 'minApproved');
  assert.equal(resolveBasis(''), null);
  assert.equal(resolveDirection('建商補貼'), 'seller');
  assert.equal(resolveDirection('自動'), null);
});

// ───── 交屋日來源 ─────

test('交屋日：總表欄位優先，空白用交屋預約（有效預約中最晚的一筆）', () => {
  const config = { bookingMenu: [{ title: '初驗' }, { title: '交屋' }] };
  const type = handoverBookingType(config);
  assert.equal(type, '交屋');
  assert.equal(handoverBookingType({ bookingMenu: [{ title: '初驗' }, { title: '交屋點交' }] }), '交屋點交');
  assert.equal(handoverBookingType({ bookingMenu: [{ title: '初驗' }] }), null);

  const h = {
    _bookingInfo: {
      交屋: { all: [
        { date: d('2026-07-01'), status: '已完成' },
        { date: d('2026-07-20'), status: '已取消' },
        { date: d('2026-07-10'), status: '預約中' },
      ] },
    },
  };
  assert.equal(bookedHandoverDate(h, type).getDate(), 10);
  const viaBooking = effectiveHandoverDate(h, type);
  assert.equal(viaBooking.source, 'booking');
  const own = effectiveHandoverDate({ ...h, handoverDate: '2026-08-01' }, type);
  assert.equal(own.source, 'field');
  assert.equal(own.day, dayNumber('2026-08-01'));
});

test('日期以當地年月日計：Timestamp 物件、ISO 字串都可', () => {
  const ts = { toDate: () => d('2026-07-18') };
  assert.equal(dayNumber(ts), dayNumber('2026-07-18'));
  assert.equal(dayNumber(new Date(2026, 6, 18, 23, 59)), dayNumber('2026-07-18'));
});

// ───── 清單與結算單 ─────

test('戶別清單、合計與結算單淨額', () => {
  const settings = resolveSettleSettings({
    loan: { basis: 'minDisbursed' },
    tax: { periods: [
      { id: 'l115', type: 'land', start: '2026-01-01', end: '2026-12-31' },
      { id: 'h115', type: 'house', start: '2026-04-01', end: '2027-06-30' },
    ] },
  }, '森之樹');
  assert.equal(settings.statement.displayTitle, '森之樹交屋結算單');
  const households = [
    { _docId: 'b', unitId: 'A1-07', buyerName: '乙' },
    {
      _docId: 'a', unitId: 'A1-06', buyerName: '甲',
      loanContractAmount: 28080000, loanDisbursedAmount: 27450000, loanRate: 2.38,
      appropriationDate: d('2026-07-08'), handoverDate: d('2026-07-18'),
      settleTaxAmounts: { l115: 2223, h115: 30940 },
    },
  ];
  const units = buildSettleUnits(households, settings);
  assert.deepEqual(units.map(u => u.unitId), ['A1-06', 'A1-07']);
  const loanSum = summarizeLoan(units);
  assert.equal(loanSum.ready, 1);
  assert.equal(loanSum.missing, 1);
  assert.equal(loanSum.amount, 19689);
  const taxSum = summarizeTax(units);
  assert.equal(taxSum.ready, 1);
  assert.equal(taxSum.seller, 8608);

  const areaUnit = { calc: { sum: { amount: 50000 }, pay: 30000 }, missing: [] };
  const st = buildStatement(areaUnit, units[0], { payPct: 60 });
  assert.deepEqual(st.items.map(i => i.key), ['area', 'loan', 'tax-land', 'tax-house']);
  assert.equal(st.total, 30000 - 19689 - 1212 - 7396);
  assert.equal(st.items[1].period, '2026/07/08–2026/07/18');
  assert.equal(st.items[2].period, '2026/01/01–2026/07/18');

  const empty = buildStatement({ calc: null, missing: ['房地總價'] }, units[1], { payPct: 60 });
  assert.equal(empty.ready, false);
  assert.deepEqual(empty.missing.map(m => m.label), ['面積找補', '貸款利息補貼', '地價稅', '房屋稅']);
});
