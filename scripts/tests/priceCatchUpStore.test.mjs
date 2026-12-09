// 退戶補調價：以記憶體假 Firestore 跑「列出錯過的調價 → 套用 → 不重複列出」
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { FieldPath, FieldValue, Timestamp } = require('../../functions/node_modules/@google-cloud/firestore');
const store = require('../../functions/utils/priceCatchUpStore.js');

// ───── 假 Firestore（只實作本模組用到的介面） ─────
class Snap {
  constructor(ref, data) { this.ref = ref; this.id = ref.id; this._data = data; this.exists = data !== undefined; }
  data() { return this._data === undefined ? undefined : { ...this._data }; }
}
class Ref {
  constructor(db, path) { this.db = db; this.path = path; this.id = path.split('/').pop(); }
  collection(name) { return new Col(this.db, `${this.path}/${name}`); }
  async get() { return new Snap(this, this.db.store.get(this.path)); }
}
class Query {
  constructor(db, path, filters = [], max = null) { this.db = db; this.path = path; this.filters = filters; this.max = max; }
  where(field, op, value) { return new Query(this.db, this.path, [...this.filters, { field, value }], this.max); }
  limit(n) { return new Query(this.db, this.path, this.filters, n); }
  async get() {
    const prefix = `${this.path}/`;
    const docs = [...this.db.store.entries()]
      .filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
      .filter(([, d]) => this.filters.every(f => d[f.field] === f.value))
      .slice(0, this.max ?? undefined)
      .map(([p, d]) => new Snap(new Ref(this.db, p), d));
    return { docs, empty: docs.length === 0 };
  }
}
class Col extends Query {
  doc(id) { return new Ref(this.db, `${this.path}/${id || `auto${++this.db.seq}`}`); }
}
const resolve = (v) => (v instanceof FieldValue ? Timestamp.now() : v);
class FakeDb {
  constructor() { this.store = new Map(); this.seq = 0; }
  collection(name) { return new Col(this, name); }
  async getAll(...refs) { return Promise.all(refs.map(r => r.get())); }
  batch() {
    const ops = [];
    return {
      update: (ref, ...args) => ops.push(() => {
        const doc = { ...this.store.get(ref.path) };
        for (let i = 0; i < args.length; i += 2) {
          assert.ok(args[i] instanceof FieldPath);
          doc[args[i].toString()] = resolve(args[i + 1]);
        }
        this.store.set(ref.path, doc);
      }),
      set: (ref, data) => ops.push(() => this.store.set(ref.path, Object.fromEntries(Object.entries(data).map(([k, v]) => [k, resolve(v)])))),
      commit: async () => ops.forEach(op => op()),
    };
  }
  put(path, data) { this.store.set(path, data); }
  get(path) { return this.store.get(path); }
}

// ───── 測試資料：A1-10 於 11/1 小訂、11/8 簽約，11/9、11/16 兩次調價都沒調到，12/15 退戶 ─────
const PROJECT = 'demo';
const taipei = (s) => Timestamp.fromMillis(Date.parse(`${s}+08:00`));
const CANCELLED_ID = `${PROJECT}_A1-10_20261215063000`; // UTC 06:30 = 台灣 14:30
const access = { userKey: 'u1', name: '測試員' };

function seed({ cancelled = true } = {}) {
  const db = new FakeDb();
  const sold = {
    projectId: PROJECT, unitId: 'A1-10', building: 'A', floor: '10F', area_house_ping: 35.67,
    price_list_house_only: 1288, price_list_terrace: 12, price_list_house_total: 1300,
    price_floor_house_only: 1188, price_floor_terrace: 12, price_floor_house_total: 1200,
    salesStatus_backend: '簽約', buyerName: '王小明',
    payment_deposit_date: '2026-11-01', payment_contract_date: '2026-11-08',
  };
  const spotSold = { projectId: PROJECT, spotId: 'B2-01', type2: '坡道平面', floor: 'B2', price_list: 250, price_floor: 230, status_backend: '簽約', buyerUnitId: 'A1-10' };
  const cleared = { salesStatus_backend: null, status: null, buyerName: null, payment_deposit_date: null, payment_contract_date: null };
  db.put(`salesHouseholds/${PROJECT}_A1-10`, cancelled ? { ...sold, ...cleared } : sold);
  db.put(`salesParkings/${PROJECT}_B2-01`, cancelled ? { ...spotSold, status_backend: null, buyerUnitId: null } : spotSold);
  // 別建案同戶號，不可被動到
  db.put('salesHouseholds/other_A1-10', { ...sold, projectId: 'other' });
  if (cancelled) db.put(`cancelledPurchases/${CANCELLED_ID}`, { ...sold, parkingData: [spotSold], _cancellationMeta: { originalDocId: `${PROJECT}_A1-10` } });

  const job = (id, at, config, extra = {}) => db.put(`scheduledUpdates/${id}`, {
    projectId: PROJECT, type: 'price', status: 'done', runAt: taipei(at), finishedAt: taipei(at), config, summary: `摘要 ${id}`, ...extra,
  });
  // 成交前的調價：當時未售已調到（有異動紀錄）
  job('j0', '2026-10-20T10:00:10', { statuses: [''], house: { mode: 'perPing', list: 1, floor: 1 } });
  db.put(`scheduledUpdates/j0/changes/h_${PROJECT}_A1-10`, { kind: 'household', id: 'A1-10' });
  // 成交期間錯過的兩次
  job('j1', '2026-11-09T10:00:10', { statuses: [''], house: { mode: 'perPing', floor: 0.8 } });
  job('j2', '2026-11-16T10:00:10', { statuses: [''], house: { mode: 'perPing', list: 1, floor: 1 }, parking: { enabled: true, mode: 'fixed', amounts: { 坡道平面: { list: 10, floor: 10 } } } });
  // 不算錯過：只調已售狀態、已還原、限定別棟、Excel、退戶之後才執行、別建案
  job('j3', '2026-11-18T10:00:10', { statuses: ['簽約'], house: { mode: 'perPing', list: 5 } });
  job('j4', '2026-11-19T10:00:10', { statuses: [''], house: { mode: 'perPing', list: 5 } }, { status: 'reverted' });
  job('j5', '2026-11-20T10:00:10', { statuses: [''], buildings: ['B'], house: { mode: 'perPing', list: 5 } });
  job('j6', '2026-11-21T10:00:10', { statuses: [''] }, { type: 'excel' });
  job('j7', '2026-12-20T10:00:10', { statuses: [''], house: { mode: 'perPing', list: 5 } });
  job('j8', '2026-11-22T10:00:10', { statuses: [''], house: { mode: 'perPing', list: 5 } }, { projectId: 'other' });
  return db;
}

const preview = (db, data) => store.handleCatchUpPreview({ db, projectId: PROJECT, data });
const apply = (db, data) => store.handleCatchUpApply({ db, projectId: PROJECT, access, data });

test('辦理退戶前：依目前成交資料列出成交期間錯過的調價', async () => {
  const db = seed({ cancelled: false });
  const r = await preview(db, { unitId: 'A1-10' });
  // 尚未退戶，期間到現在為止（j7 的時間是否已過視執行測試的日期而定，不比對）
  assert.deepEqual(r.steps.map(s => s.jobId).filter(id => id !== 'j7'), ['j1', 'j2']);
  assert.equal(r.saleStart, '2026-11-01');
  assert.equal(r.blocked, null);
  assert.deepEqual(r.spots.map(s => s.spotId), ['B2-01']);
  assert.equal(r.unit.price_floor_house_total, 1200);
  assert.equal(r.unit.buyerName, undefined); // 只回計算需要的欄位
  assert.equal(r.steps[0].summary, '摘要 j1');
});

test('退戶後：列出小訂日～退戶當下的錯過調價，套用後寫入價格與紀錄', async () => {
  const db = seed();
  const before = await preview(db, { cancelledDocId: CANCELLED_ID });
  assert.deepEqual(before.steps.map(s => s.jobId), ['j1', 'j2']);
  assert.deepEqual(before.history, []);

  const res = await apply(db, {
    cancelledDocId: CANCELLED_ID,
    steps: [{ jobId: 'j1', off: [] }, { jobId: 'j2', off: ['p:B2-01:floor'] }],
    expect: { 'h:floor': 1265, 'h:list': 1336, 'p:B2-01:list': 260 },
  });
  assert.equal(res.status, 'success');

  const unit = db.get(`salesHouseholds/${PROJECT}_A1-10`);
  assert.deepEqual(
    [unit.price_floor_house_only, unit.price_floor_house_total, unit.price_list_house_only, unit.price_list_house_total],
    [1253, 1265, 1324, 1336],
  );
  assert.equal(unit.price_list_terrace, 12);
  const spot = db.get(`salesParkings/${PROJECT}_B2-01`);
  assert.deepEqual([spot.price_list, spot.price_floor], [260, 230]);
  assert.equal(db.get('salesHouseholds/other_A1-10').price_floor_house_total, 1200);

  // 紀錄：每次調整的前後價與合計
  const record = res.record;
  assert.deepEqual(record.by, access);
  assert.deepEqual(record.steps.map(s => [s.jobId, s.items.map(i => [i.key, i.from, i.to])]), [
    ['j1', [['h:floor', 1200, 1229]]],
    ['j2', [['h:list', 1300, 1336], ['h:floor', 1229, 1265], ['p:B2-01:list', 250, 260]]],
  ]);
  assert.deepEqual(record.totals.map(t => [t.key, t.from, t.to, t.delta]), [
    ['h:list', 1300, 1336, 36], ['h:floor', 1200, 1265, 65], ['p:B2-01:list', 250, 260, 10],
  ]);

  // 補過的不再列出；當時沒勾的車位底價還能再補
  const after = await preview(db, { cancelledDocId: CANCELLED_ID });
  assert.deepEqual(after.steps.map(s => [s.jobId, s.done.sort()]), [['j2', ['h:floor', 'h:list', 'p:B2-01:list']]]);
  assert.equal(after.history.length, 1);
  assert.deepEqual(after.history[0].totals, record.totals);
});

test('手動新增的調整可與排程調價一起套用', async () => {
  const db = seed();
  const res = await apply(db, {
    cancelledDocId: CANCELLED_ID,
    steps: [{ jobId: 'j1' }, { manual: { house: { mode: 'perUnit', list: '20', floor: '' }, parking: { list: '', floor: '5' } } }],
  });
  assert.deepEqual(res.record.steps.map(s => [s.jobId, s.summary]), [['j1', '摘要 j1'], [null, '房屋 表價 +20萬/戶；車位 底價 +5萬']]);
  assert.equal(db.get(`salesHouseholds/${PROJECT}_A1-10`).price_list_house_total, 1320);
  assert.equal(db.get(`salesParkings/${PROJECT}_B2-01`).price_floor, 235);
});

test('畫面價格與重算結果不同、調價不在清單內、沒有勾選：都不寫入', async () => {
  const db = seed();
  const snapshot = () => JSON.stringify(db.get(`salesHouseholds/${PROJECT}_A1-10`));
  const original = snapshot();
  await assert.rejects(apply(db, { cancelledDocId: CANCELLED_ID, steps: [{ jobId: 'j1' }], expect: { 'h:floor': 1230 } }), /價格已變動/);
  await assert.rejects(apply(db, { cancelledDocId: CANCELLED_ID, steps: [{ jobId: 'j5' }] }), /調價內容已變動/);
  await assert.rejects(apply(db, { cancelledDocId: CANCELLED_ID, steps: [{ jobId: 'j1', off: ['h:floor'] }] }), /沒有可補上的調整/);
  await assert.rejects(apply(db, { unitId: 'A1-10', steps: [{ jobId: 'j1' }] }), /缺少退戶紀錄/);
  assert.equal(snapshot(), original);
});

test('已復原、戶別已再售出：不可補調價；被別戶買走的車位不處理', async () => {
  const restored = seed();
  restored.put(`cancelledPurchases/${CANCELLED_ID}`, { ...restored.get(`cancelledPurchases/${CANCELLED_ID}`), _isRestored: true });
  assert.equal((await preview(restored, { cancelledDocId: CANCELLED_ID })).blocked, '此筆退戶已復原');
  await assert.rejects(apply(restored, { cancelledDocId: CANCELLED_ID, steps: [{ jobId: 'j1' }] }), /無法補調價/);

  const resold = seed();
  resold.put(`salesHouseholds/${PROJECT}_A1-10`, { ...resold.get(`salesHouseholds/${PROJECT}_A1-10`), buyerName: '李大華' });
  const r = await preview(resold, { cancelledDocId: CANCELLED_ID });
  assert.equal(r.blocked, '戶別已有新的買方資料');
  assert.deepEqual(r.steps, []);

  const spotTaken = seed();
  spotTaken.put(`salesParkings/${PROJECT}_B2-01`, { ...spotTaken.get(`salesParkings/${PROJECT}_B2-01`), buyerUnitId: 'A2-3' });
  const t = await preview(spotTaken, { cancelledDocId: CANCELLED_ID });
  assert.deepEqual(t.spots, []);
  assert.deepEqual(t.steps.map(s => s.jobId), ['j1', 'j2']);

  await assert.rejects(preview(seed(), { cancelledDocId: 'other_A1-10_20261215063000' }), /找不到退戶紀錄/);
});

test('沒有成交日期：不設期間下限，由畫面預設不勾', async () => {
  const db = seed();
  const rec = db.get(`cancelledPurchases/${CANCELLED_ID}`);
  db.put(`cancelledPurchases/${CANCELLED_ID}`, { ...rec, payment_deposit_date: null, payment_contract_date: null });
  const r = await preview(db, { cancelledDocId: CANCELLED_ID });
  assert.equal(r.saleStart, '');
  assert.deepEqual(r.steps.map(s => s.jobId), ['j1', 'j2']); // j0 當時已調到，仍不列
});

test('輔助函式', () => {
  assert.equal(store.cancelledAtMs(CANCELLED_ID, {}), Date.UTC(2026, 11, 15, 6, 30, 0));
  assert.equal(store.saleStartOf({ payment_contract_date: '2026-11-08', payment_deposit_date: taipei('2026-11-01T09:00:00') }), '2026-11-01');
  assert.equal(store.saleStartOf({}), '');
  assert.deepEqual(store.slimConfig({
    statuses: [''], excludedUnitIds: ['A1-10', 'A1-11'],
    house: { mode: 'manual', manual: { 'A1-10': { list: 1500 }, 'A1-11': { list: 1600 } } },
    parking: { enabled: true, mode: 'manual', manual: { 'B2-01': { list: 300 }, 'B2-09': { list: 1 } }, excludedSpotIds: ['B2-09'] },
  }, 'A1-10', ['B2-01']), {
    buildings: [],
    excludedUnitIds: ['A1-10'],
    house: { mode: 'manual', list: null, floor: null, manual: { 'A1-10': { list: 1500 } }, extra: {} },
    parking: { enabled: true, mode: 'manual', amounts: {}, manual: { 'B2-01': { list: 300 } }, excludedSpotIds: [] },
  });
});
