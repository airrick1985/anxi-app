// 全案價格快照：純函式（列組裝、差異比對、還原計畫、分塊）與前端畫面輔助
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as view from '../../src/utils/priceSnapshotView.js';

const require = createRequire(import.meta.url);
const snap = require('../../functions/utils/priceSnapshot.js');
const { Timestamp } = require('../../functions/node_modules/@google-cloud/firestore');

const unit = (unitId, extra = {}) => ({
  docId: `p1_${unitId}`,
  data: {
    projectId: 'p1', unitId, building: 'A', floor: '5F', layout: '3房', area_house_ping: 30, area_terrace_ping: 2,
    salesStatus_backend: '', status: '',
    price_list_house_only: 1000, price_list_terrace: 10, price_list_house_total: 1010, price_list_terrace_unit: 5,
    price_floor_house_only: 900, price_floor_terrace: 8, price_floor_house_total: 908,
    price_transaction_house: null,
    buyerName: '陳先生', buyerPhone: '0912345678', remarks: '備註', updatedAt: Timestamp.now(),
    ...extra,
  },
});
const spot = (spotId, extra = {}) => ({
  docId: `p1_${spotId}`,
  data: {
    projectId: 'p1', spotId, type: '平面', type2: '坡道平面', status_backend: '', buyerUnitId: null,
    price_list: 250, price_floor: 230, price_transaction: null, buyerName: '林小姐', ...extra,
  },
});

const rowsOf = (households, parkings) => snap.buildSnapshotRows(households, parkings);

test('快照列：只存價格相關欄位，狀態沿用排程規則、同 id 取第一筆、依棟別戶別排序', () => {
  const rows = rowsOf([
    unit('A10'),
    unit('A2', { salesStatus_backend: undefined, status: '簽約' }),
    unit('A2', { price_list_house_only: 1 }),
    unit('B1', { building: 'B', layout: { bad: true } }),
    { docId: 'x', data: { building: 'C' } },
  ], [spot('P2'), spot('P10', { status_backend: '小訂', buyerUnitId: 'A2' })]);

  assert.deepEqual(rows.households.map(r => r.unitId), ['A2', 'A10', 'B1']);
  assert.deepEqual(rows.parkings.map(r => r.spotId), ['P2', 'P10']);
  const a2 = rows.households[0];
  assert.deepEqual(Object.keys(a2).sort(), ['docId', ...snap.SNAPSHOT_FIELDS.household].sort());
  assert.equal(a2.salesStatus_backend, '簽約');
  assert.equal(a2.price_list_house_only, 1000);
  assert.equal(a2.docId, 'p1_A2');
  assert.equal(rows.households[2].layout, null); // 物件值不存
  const json = JSON.stringify(rows);
  for (const secret of ['陳先生', '0912345678', '林小姐', '備註']) assert.ok(!json.includes(secret), `不可含個資：${secret}`);
  assert.deepEqual(Object.keys(rows.parkings[1]).sort(), ['docId', ...snap.SNAPSHOT_FIELDS.parking].sort());
  assert.equal(rows.parkings[1].buyerUnitId, 'A2');
  assert.equal(rows.parkings[0].status_backend, null);
});

test('差異比對：不同欄位附價差；已不存在、快照後新增；快照後成交標示', () => {
  const then = rowsOf(
    [unit('A1'), unit('A2'), unit('A3', { salesStatus_backend: '簽約' }), unit('A4')],
    [spot('P1'), spot('P2'), spot('P3', { status_backend: '保留' })],
  );
  const now = rowsOf(
    [
      unit('A1', { price_list_house_only: 1050, price_list_house_total: 1060, price_transaction_house: 980 }),
      unit('A2', { salesStatus_backend: '小訂', price_floor_house_only: '900' }),
      unit('A3', { salesStatus_backend: '簽約', price_list_house_only: 1100, price_list_house_total: 1110 }),
      unit('A9'),
    ],
    [spot('P1', { price_list: 260 }), spot('P2'), spot('P3', { status_backend: '補足', buyerUnitId: 'A3', price_floor: 240 })],
  );
  const diff = snap.diffSnapshot(then, now);

  assert.deepEqual(diff.households.map(r => [r.id, r.change]), [['A1', 'changed'], ['A2', 'changed'], ['A3', 'changed'], ['A4', 'removed'], ['A9', 'added']]);
  const a1 = diff.households[0];
  assert.deepEqual(a1.fields.map(f => f.key), ['price_list_house_only', 'price_list_house_total', 'price_transaction_house']);
  assert.deepEqual(a1.fields[0], { key: 'price_list_house_only', then: 1000, now: 1050, delta: 50, restore: true });
  assert.equal(a1.fields[2].delta, null); // 當時沒有成交價：不算價差
  assert.equal(a1.fields[2].restore, false);
  assert.equal(a1.restorable, true);
  assert.equal(a1.newlyDealt, false);

  const a2 = diff.households[1];
  assert.deepEqual(a2.fields.map(f => f.key), ['salesStatus_backend']); // '900' 與 900 視為相同
  assert.equal(a2.restorable, false);
  assert.equal(a2.newlyDealt, true);

  assert.equal(diff.households[2].newlyDealt, false); // 快照時已簽約
  assert.equal(diff.households[3].restorable, false);
  assert.equal(diff.households[3].now, null);
  assert.equal(diff.households[4].then, null);

  assert.deepEqual(diff.parkings.map(r => r.id), ['P1', 'P3']);
  assert.equal(diff.parkings[1].newlyDealt, true);
  assert.deepEqual(diff.parkings[1].fields.map(f => f.key), ['status_backend', 'buyerUnitId', 'price_floor']);
  assert.deepEqual(diff.summary, { unitChanged: 3, unitRemoved: 1, unitAdded: 1, parkingChanged: 2, parkingRemoved: 0, parkingAdded: 0 });

  // 預設勾選：可還原且不是快照後成交
  assert.deepEqual(snap.defaultRestoreIds(diff), { unitIds: ['A1', 'A3'], spotIds: ['P1'] });
  // 前端同一規則
  assert.deepEqual(view.defaultSelection(diff), { household: ['A1', 'A3'], parking: ['P1'] });
  assert.equal(view.isRestorable(diff.parkings[1]), true);
  assert.equal(view.isDefaultSelected(diff.parkings[1]), false);
});

test('單筆還原：只改回表價、底價，總價與露臺單價重算，成交價與狀態不動', () => {
  const [then] = rowsOf([unit('A1')], []).households;
  const current = unit('A1', {
    salesStatus_backend: '簽約', status: '簽約',
    price_list_house_only: 1050, price_list_house_total: 1060,
    price_floor_terrace: 12, price_floor_house_total: 912,
    price_list_terrace: 20, price_list_terrace_unit: 10,
    price_transaction_house: 980,
  }).data;
  const r = snap.planRowRestore('household', then, current);
  assert.deepEqual(r.update, {
    price_list_house_only: 1000,
    price_list_terrace: 10,
    price_floor_terrace: 8,
    price_list_house_total: 1010,
    price_floor_house_total: 908,
    price_list_terrace_unit: 5,
  });
  assert.deepEqual(r.changes.price_list_house_only, { from: 1050, to: 1000 });
  assert.ok(!('price_transaction_house' in r.update));
  assert.ok(!('salesStatus_backend' in r.update));

  const [p] = rowsOf([], [spot('P1')]).parkings;
  const pr = snap.planRowRestore('parking', p, spot('P1', { price_list: 300, price_transaction: 280, status_backend: '簽約' }).data);
  assert.deepEqual(pr.update, { price_list: 250 });
  assert.deepEqual(pr.changes, { price_list: { from: 300, to: 250 } });

  // 快照當時是空值 → 改回空值
  const [blank] = rowsOf([unit('A2', { price_floor_terrace: null })], []).households;
  const br = snap.planRowRestore('household', blank, unit('A2', { price_floor_terrace: 5, price_floor_house_total: 905 }).data);
  assert.deepEqual(br.update, { price_floor_terrace: null, price_floor_house_total: 900 });
});

test('還原計畫：只處理勾選項目，略過已不存在、快照中沒有、價格相同', () => {
  const then = rowsOf([unit('A1'), unit('A2'), unit('A3'), unit('A4')], [spot('P1'), spot('P2')]);
  const current = {
    households: [
      unit('A1', { price_list_house_only: 1050, price_list_house_total: 1060 }),
      unit('A2', { price_floor_house_only: 950, price_floor_house_total: 958 }),
      unit('A3', { salesStatus_backend: '簽約', price_list_house_only: 1200, price_list_house_total: 1210 }),
      unit('A5'),
    ],
    parkings: [spot('P1', { price_floor: 200 }), spot('P2')],
  };
  const plan = snap.planSnapshotRestore(then, current, {
    unitIds: ['A1', 'A3', 'A4', 'A5', 'A1', ''],
    spotIds: ['P1', 'P2'],
  });
  assert.deepEqual(plan.writes.map(w => [w.collection, w.docId, w.id]), [
    ['salesHouseholds', 'p1_A1', 'A1'],
    ['salesHouseholds', 'p1_A3', 'A3'],
    ['salesParkings', 'p1_P1', 'P1'],
  ]);
  assert.deepEqual(plan.writes[0].update, { price_list_house_only: 1000, price_list_house_total: 1010 });
  assert.deepEqual(plan.writes[2].update, { price_floor: 230 });
  assert.deepEqual({ u: plan.unitsRestored, p: plan.parkingsRestored }, { u: 2, p: 1 });
  assert.deepEqual(plan.skipped.map(s => `${s.id}:${s.reason}`), ['A4:目前已不存在', 'A5:快照中沒有', 'P2:表價底價與快照相同']);
  assert.deepEqual(plan.newlyDealt, [{ kind: 'household', id: 'A3' }]);
  // A2 沒勾選 → 不動
  assert.ok(!plan.writes.some(w => w.id === 'A2'));
});

test('分塊：每塊不超過上限，打亂順序讀回仍一致', () => {
  const rows = rowsOf(
    ['A1', 'A2', 'A3', 'A4', 'A5'].map(id => unit(id)),
    ['P1', 'P2', 'P3'].map(id => spot(id)),
  );
  const chunks = snap.chunkSnapshotRows(rows, 2);
  assert.deepEqual(chunks.map(c => `${c.id}:${c.rows.length}`), ['h0000:2', 'h0001:2', 'h0002:1', 'p0000:2', 'p0001:1']);
  const merged = snap.mergeSnapshotChunks([...chunks].reverse());
  assert.deepEqual(merged, rows);
  assert.deepEqual(snap.mergeSnapshotChunks([]), { households: [], parkings: [] });
  // 400 戶一塊估算大小，遠低於 1MB
  const big = rowsOf(Array.from({ length: 400 }, (_, i) => unit(`A${i}`, { layout: '三房兩廳兩衛' })), []);
  const size = Buffer.byteLength(JSON.stringify(snap.chunkSnapshotRows(big, 400)[0].rows));
  assert.ok(size < 400 * 1024, `chunk size ${size}`);
});

test('前端：欄位顯示、確認句、Excel 內容', () => {
  assert.equal(view.fmtField('household', 'salesStatus_backend', null), '空白');
  assert.equal(view.fmtField('household', 'layout', null), '—');
  assert.equal(view.fmtField('household', 'price_list_house_only', 1234.5), '1,234.5');
  assert.equal(view.fmtField('parking', 'type2', '坡道平面'), '坡道平面');
  assert.equal(view.fieldLabel('parking', 'price_list'), '表價');
  assert.equal(view.fmtSigned(-20), '-20');
  assert.equal(view.fmtSigned(null), '');
  assert.equal(view.sourceMeta('beforeJob').label, '排程執行前');
  assert.equal(view.restoreConfirmText(3, 0, 0), '把 3 戶的表價、底價改回快照當時？');
  assert.equal(view.restoreConfirmText(2, 1, 1), '把 2 戶、1 個車位的表價、底價改回快照當時？（含快照後成交 1 筆）');

  const then = rowsOf([unit('A1'), unit('A2')], [spot('P1')]);
  const now = rowsOf([unit('A1', { price_list_house_only: 1050, price_list_house_total: 1060 }), unit('A3')], [spot('P1')]);
  const diff = snap.diffSnapshot(then, now);
  const aoa = view.diffSheetRows('household', diff.households);
  assert.deepEqual(aoa[0], ['戶別', '異動', '快照後成交', '欄位', '當時', '現在', '價差']);
  assert.deepEqual(aoa[1], ['A1', '不同', '', '房屋表價', 1000, 1050, 50]);
  assert.deepEqual(aoa[3], ['A2', '目前已不存在', '', '', '', '', '']);
  assert.deepEqual(aoa[4], ['A3', '快照後新增', '', '', '', '', '']);

  const full = view.fullSheetRows('household', then.households);
  assert.equal(full[0].length, view.SNAPSHOT_COLUMNS.household.length);
  assert.deepEqual(full[1].slice(0, 7), ['A1', 'A', '5F', '3房', 30, 2, '空白']);
  const widths = view.sheetColumnWidths(full);
  assert.equal(widths.length, full[0].length);
  assert.ok(widths.every(w => w.wch >= 6));
  assert.deepEqual(view.diffLines({ change: 'removed' }), [{ note: '目前已不存在' }]);
});
