import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as front from '../../src/utils/priceCatchUp.js';

const back = createRequire(import.meta.url)('../../functions/utils/priceCatchUp.js');

// A1-10：35.67 坪，成交期間狀態為簽約
const unit = (extra = {}) => ({
  unitId: 'A1-10', building: 'A', floor: '10F', salesStatus_backend: '簽約', area_house_ping: 35.67,
  price_list_house_only: 1288, price_list_terrace: 12, price_list_house_total: 1300,
  price_floor_house_only: 1188, price_floor_terrace: 12, price_floor_house_total: 1200,
  payment_deposit_date: '2026-11-01',
  ...extra,
});
const spot = (spotId, extra = {}) => ({
  spotId, type2: '坡道平面', floor: 'B2', status_backend: '簽約', buyerUnitId: 'A1-10', price_list: 250, price_floor: 230, ...extra,
});
const spots = [spot('B2-01'), spot('B2-02', { type2: '坡道機械', price_list: 180, price_floor: 170 })];

const job = (id, config, extra = {}) => ({ id, config: { statuses: [''], ...config }, ...extra });
const stepsCase = {
  兩次每坪加價: [
    job('j1', { house: { mode: 'perPing', floor: 0.8 } }),
    job('j2', { house: { mode: 'perPing', list: 1, floor: 1 } }),
  ],
  含車位依形式: [
    job('j1', { house: { mode: 'perUnit', list: 30, floor: 20 }, parking: { enabled: true, mode: 'fixed', amounts: { 坡道平面: { list: 10, floor: 8 }, 坡道機械: { list: 5 } } } }),
    job('j2', { house: { mode: 'percent', list: 2 }, parking: { enabled: true, mode: 'fixed', amounts: { 坡道平面: { floor: 5 } } } }),
  ],
  取消部分項目: [
    job('j1', { house: { mode: 'perPing', list: 1, floor: 0.8 } }, { off: ['h:list'] }),
    job('j2', { house: { mode: 'perPing', list: 1, floor: 1 }, parking: { enabled: true, mode: 'fixed', amounts: { 坡道平面: { list: 10, floor: 10 } } } }, { off: ['p:B2-01:floor'] }),
  ],
  已處理過的項目: [
    job('j1', { house: { mode: 'perPing', list: 1, floor: 0.8 }, parking: { enabled: true, mode: 'fixed', amounts: { 坡道平面: { list: 10 } } } }, { done: ['h:floor', 'p:B2-01:list'] }),
  ],
  手動步驟: [
    { id: 'm1', config: front.normalizeManualStep({ house: { mode: 'perPing', floor: '0.8' }, parking: { list: '10', floor: '' } }) },
  ],
  限定棟別與排除: [
    job('j1', { buildings: ['B'], house: { mode: 'perPing', list: 1 } }),
    job('j2', { excludedUnitIds: ['A1-10'], house: { mode: 'perPing', list: 1 } }),
    job('j3', { house: { mode: 'manual', manual: { 'A5-1': { list: 1500 } } } }),
  ],
};

test('前後端計算結果一致', () => {
  for (const [name, steps] of Object.entries(stepsCase)) {
    assert.deepEqual(front.applyCatchUpSteps(unit(), spots, steps), back.applyCatchUpSteps(unit(), spots, steps), name);
  }
  for (const raw of [null, {}, { house: { mode: 'percent', list: '3' } }, { house: { mode: 'x', floor: 0 }, parking: { floor: '5' } }]) {
    assert.deepEqual(front.normalizeManualStep(raw), back.normalizeManualStep(raw));
    assert.equal(front.describeManualStep(raw), back.describeManualStep(raw));
  }
});

test('兩次每坪加價依序套用，尾數規則與排程調價相同', () => {
  const r = back.applyCatchUpSteps(unit(), spots, stepsCase.兩次每坪加價);
  // 第一次：底價總額 1200 + 0.8 × 35.67 = 1228.536 → 整萬 1229
  const [first, second] = r.steps;
  assert.deepEqual(first.items.map(i => [i.key, i.from, i.to, i.picked]), [['h:floor', 1200, 1229, true]]);
  // 第二次接著第一次的結果算：1229 + 35.67 = 1264.67 → 1265；表價 1300 + 35.67 = 1335.67 → 1336
  assert.deepEqual(second.items.map(i => [i.key, i.from, i.to]), [['h:list', 1300, 1336], ['h:floor', 1229, 1265]]);
  assert.deepEqual(r.totals, [
    { key: 'h:list', kind: 'household', id: 'A1-10', priceKind: 'list', from: 1300, to: 1336, delta: 36 },
    { key: 'h:floor', kind: 'household', id: 'A1-10', priceKind: 'floor', from: 1200, to: 1265, delta: 65 },
  ]);
  // 露臺價不動，差額由房屋價吸收
  assert.deepEqual(r.unitUpdate, {
    price_floor_house_only: 1253, price_floor_house_total: 1265,
    price_list_house_only: 1324, price_list_house_total: 1336,
  });
  assert.deepEqual(r.spotUpdates, {});
  assert.equal(r.changed, true);
});

test('成交中的戶別與已綁定的車位都視為未售來計算', () => {
  const r = back.applyCatchUpSteps(unit(), spots, stepsCase.含車位依形式);
  assert.deepEqual(r.steps[0].items.map(i => [i.key, i.from, i.to]), [
    ['h:list', 1300, 1330], ['h:floor', 1200, 1220],
    ['p:B2-01:list', 250, 260], ['p:B2-01:floor', 230, 238], ['p:B2-02:list', 180, 185],
  ]);
  // 第二次：表價 (1318 × 1.02) + 12 = 1356.36 → 1356
  assert.deepEqual(r.steps[1].items.map(i => [i.key, i.from, i.to]), [['h:list', 1330, 1356], ['p:B2-01:floor', 238, 243]]);
  assert.deepEqual(r.spotUpdates, { 'B2-01': { price_list: 260, price_floor: 243 }, 'B2-02': { price_list: 185 } });
});

test('取消的項目不套用，後面的步驟從沒套用的價格接著算', () => {
  const r = back.applyCatchUpSteps(unit(), spots, stepsCase.取消部分項目);
  const [first, second] = r.steps;
  assert.deepEqual(first.items.map(i => [i.key, i.picked]), [['h:list', false], ['h:floor', true]]);
  // 第一次的表價沒套用，第二次表價仍從 1300 起算
  assert.deepEqual(second.items.filter(i => i.kind === 'household').map(i => [i.key, i.from, i.to]), [['h:list', 1300, 1336], ['h:floor', 1229, 1265]]);
  assert.deepEqual(second.items.filter(i => i.kind === 'parking').map(i => [i.key, i.picked]), [['p:B2-01:list', true], ['p:B2-01:floor', false]]);
  assert.deepEqual(r.spotUpdates, { 'B2-01': { price_list: 260 } });
  assert.deepEqual(r.totals.map(t => [t.key, t.delta]), [['h:list', 36], ['h:floor', 65], ['p:B2-01:list', 10]]);
});

test('已處理過的項目不再列出', () => {
  const r = back.applyCatchUpSteps(unit(), spots, stepsCase.已處理過的項目);
  assert.deepEqual(r.steps[0].items.map(i => i.key), ['h:list']);
});

test('手動步驟：車位每個加固定金額，不分形式', () => {
  const steps = stepsCase.手動步驟;
  assert.deepEqual(steps[0].config, {
    house: { mode: 'perPing', list: null, floor: 0.8 },
    parking: { flat: { list: 10, floor: null } },
  });
  const r = back.applyCatchUpSteps(unit(), spots, steps);
  assert.deepEqual(r.steps[0].items.map(i => [i.key, i.from, i.to]), [
    ['h:floor', 1200, 1229], ['p:B2-01:list', 250, 260], ['p:B2-02:list', 180, 190],
  ]);
  assert.equal(back.describeManualStep(steps[0].config), '房屋 底價 +0.8萬/坪；車位 表價 +10萬');
  assert.equal(back.normalizeManualStep({ house: { mode: 'perPing', list: '', floor: 0 } }), null);
});

test('排程限定其他棟、手動排除或逐戶填價沒填到的，不算錯過', () => {
  const r = back.applyCatchUpSteps(unit(), spots, stepsCase.限定棟別與排除);
  assert.deepEqual(r.steps.map(s => s.items.length), [0, 0, 0]);
  assert.equal(r.changed, false);
  assert.deepEqual(r.unitUpdate, {});
});

test('沒有原價或坪數時列出原因，不套用', () => {
  const r = back.applyCatchUpSteps(unit({ price_floor_house_only: null, price_floor_house_total: null }), [], [
    job('j1', { house: { mode: 'perPing', list: 1, floor: 1 } }),
  ]);
  assert.deepEqual(r.steps[0].items.map(i => [i.key, i.skip || '', i.picked]), [['h:list', '', true], ['h:floor', '底價無原價', false]]);
  const noArea = back.applyCatchUpSteps(unit({ area_house_ping: null }), [], [job('j1', { house: { mode: 'perPing', floor: 1 } })]);
  assert.deepEqual(noArea.steps[0].items.map(i => [i.key, i.skip]), [['h:floor', '無房屋坪數']]);
  assert.equal(noArea.changed, false);
});

test('項目名稱', () => {
  assert.equal(back.itemLabel({ kind: 'household', priceKind: 'floor' }), '房屋底價');
  assert.equal(back.itemLabel({ kind: 'parking', id: 'B2-01', priceKind: 'list' }), '車位 B2-01 表價');
});
