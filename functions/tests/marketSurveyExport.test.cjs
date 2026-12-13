const test = require('node:test');
const assert = require('node:assert/strict');
const { buildMarketSurveyExport, ymd, keyMatches } = require('../marketSurveyExport');

const project = { projectId: 'p1', projectName: '測試建案' };

test('ymd：Timestamp、字串、Date 都轉成台北日期', () => {
  assert.equal(ymd({ toDate: () => new Date('2026-10-24T17:30:00Z') }), '2026-10-25');
  assert.equal(ymd({ seconds: Date.parse('2026-11-01T00:00:00+08:00') / 1000 }), '2026-11-01');
  assert.equal(ymd('2026/8/3'), '2026-08-03');
  assert.equal(ymd(''), null);
  assert.equal(ymd('不是日期'), null);
});

test('只輸出白名單欄位，買方個資不會出現', () => {
  const out = buildMarketSurveyExport({
    project,
    households: [{
      unitId: 'A5-8F', building: 'A5', floor: 8, salesStatus_backend: '簽約', area_house_ping: '37.51',
      price_transaction_house: 2910, price_floor_house_only: 3129, payment_deposit_date: '2026-10-25',
      payment_contract_date: { toDate: () => new Date('2026-11-21T00:00:00+08:00') },
      buyerName: '王小明', buyerPhone: '0911000000', buyerIdNumber: 'A123456789', houseBankAccount: '123',
      '持有車位': [{ '車位編號': 'B3-76', '車位成交價': 275, '車位底價': 265, buyerName: '王小明' }],
    }],
    parkings: [{ spotId: 'B3-76', price_transaction: 275, status_backend: '簽約', buyerUnitId: 'A5-8F', buyerName: '王小明' }],
  });
  const json = JSON.stringify(out);
  for (const secret of ['王小明', '0911000000', 'A123456789', 'houseBank']) assert.ok(!json.includes(secret), secret);
  const h = out.households[0];
  assert.equal(h.status, '簽約');
  assert.equal(h.area_house_ping, 37.51);
  assert.equal(h.deposit_date, '2026-10-25');
  assert.equal(h.contract_date, '2026-11-21');
  assert.deepEqual(h.parkings, [{ spotId: 'B3-76', price_transaction: 275, price_floor: 265 }]);
  assert.deepEqual(out.parkings[0].unitId, 'A5-8F');
});

test('退戶：刪除與已復原的不算，車位從 parkingData 取並去掉個資', () => {
  const out = buildMarketSurveyExport({
    project,
    cancelled: [
      { unitId: 'A1-9F', payment_deposit_date: '2026-07-27', cancellationDate: '2026-09-10', price_transaction_house: 3171,
        parkingData: [{ spotId: 'B2-207', price_transaction: 290, buyerName: '某人' }], buyerName: '某人' },
      { unitId: 'B7-19F', isDeleted: true },
      { unitId: 'A2-3F', isRestored: true },
    ],
  });
  assert.equal(out.cancelled.length, 1);
  assert.equal(out.cancelled[0].cancellation_date, '2026-09-10');
  assert.deepEqual(out.cancelled[0].parkings, [{ spotId: 'B2-207', price_transaction: 290, price_floor: null }]);
  assert.ok(!JSON.stringify(out).includes('某人'));
});

test('金鑰：相同才通過，空的或不是字串都不通過', () => {
  assert.equal(keyMatches('abc123', 'abc123'), true);
  assert.equal(keyMatches('abc124', 'abc123'), false);
  assert.equal(keyMatches('', 'abc123'), false);
  assert.equal(keyMatches(undefined, 'abc123'), false);
  assert.equal(keyMatches(['abc123'], 'abc123'), false);
  assert.equal(keyMatches('abc123', undefined), false);
});

test('贈品只輸出合計（萬），品項與備註不輸出；退戶原因只留預設選項', () => {
  const out = buildMarketSurveyExport({
    project,
    households: [{ unitId: 'A1-10F', salesStatus_backend: '簽約', price_transaction_house: 3237,
      gifts: [{ item: '家電組', amount: 1200000, remark: '王先生指定' }, { item: '裝潢', amount: '600000' }] }],
    cancelled: [{ unitId: 'B3-22F', cancelReasons: ['換戶', '王小明說要再想想'], gifts: [] }],
  });
  const h = out.households[0];
  assert.equal(h.gift_total, 180);
  const text = JSON.stringify(out);
  for (const bad of ['家電組', '裝潢', '王先生', '王小明']) assert.equal(text.includes(bad), false, bad);
  assert.deepEqual(out.cancelled[0].cancel_reasons, ['換戶']);
  assert.equal(out.cancelled[0].gift_total, 0);
});
