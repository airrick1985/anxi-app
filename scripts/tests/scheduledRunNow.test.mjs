// 排程更新「立即執行」：建立時立即執行、待執行排程提前執行（假 Firestore 與 scheduledUpdates.test.mjs 相同）
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { FieldPath, FieldValue, Timestamp } = require('../../functions/node_modules/@google-cloud/firestore');
const { _test: api } = require('../../functions/scheduledUpdates.js');

// ───── 假 Firestore（只實作本模組用到的介面） ─────
function resolve(v) {
  if (v instanceof FieldValue) return Timestamp.now();
  if (v === undefined) return undefined;
  if (v === null || v instanceof Timestamp || typeof v !== 'object') return v;
  if (Array.isArray(v)) return v.map(resolve);
  const out = {};
  for (const [k, val] of Object.entries(v)) {
    const r = resolve(val);
    if (r !== undefined) out[k] = r;
  }
  return out;
}

class Snap {
  constructor(ref, data) { this.ref = ref; this.id = ref.id; this._data = data; this.exists = data !== undefined; }
  data() { return this._data === undefined ? undefined : resolve(this._data); }
}

class Ref {
  constructor(db, path) { this.db = db; this.path = path; this.id = path.split('/').pop(); }
  collection(name) { return new Col(this.db, `${this.path}/${name}`); }
  async get() { return new Snap(this, this.db.store.get(this.path)); }
  async set(data, opts) { this.db.write(this.path, data, opts); }
  async update(...args) { this.db.patch(this.path, args); }
  async delete() { this.db.store.delete(this.path); }
}

class Query {
  constructor(db, path, filters = [], max = null) { this.db = db; this.path = path; this.filters = filters; this.max = max; }
  where(field, op, value) { return new Query(this.db, this.path, [...this.filters, { field, op, value }], this.max); }
  limit(n) { return new Query(this.db, this.path, this.filters, n); }
  async get() {
    const prefix = `${this.path}/`;
    const docs = [...this.db.store.entries()]
      .filter(([p]) => p.startsWith(prefix) && !p.slice(prefix.length).includes('/'))
      .filter(([, d]) => this.filters.every(f => (f.op === '==' ? d[f.field] === f.value : f.value.includes(d[f.field]))))
      .slice(0, this.max ?? undefined)
      .map(([p, d]) => new Snap(new Ref(this.db, p), d));
    return { docs, empty: docs.length === 0, size: docs.length, forEach: fn => docs.forEach(fn) };
  }
}

class Col extends Query {
  doc(id) { return new Ref(this.db, `${this.path}/${id || `auto${++this.db.seq}`}`); }
}

class Batch {
  constructor(db) { this.db = db; this.ops = []; this.paths = []; }
  set(ref, data, opts) { this.paths.push(ref.path); this.ops.push(() => this.db.write(ref.path, data, opts)); }
  update(ref, ...args) { this.paths.push(ref.path); this.ops.push(() => this.db.patch(ref.path, args)); }
  delete(ref) { this.paths.push(ref.path); this.ops.push(() => this.db.store.delete(ref.path)); }
  async commit() {
    // failOnly：只讓寫到該路徑開頭的批次失敗（例如只模擬資料寫入失敗、不影響快照）
    const target = !this.db.failOnly || this.paths.some(p => p.startsWith(this.db.failOnly));
    if (this.db.failCommits > 0 && target) { this.db.failCommits -= 1; throw new Error('模擬寫入失敗'); }
    this.ops.forEach(op => op());
  }
}

class FakeDb {
  constructor() { this.store = new Map(); this.seq = 0; this.failCommits = 0; this.failOnly = null; }
  collection(name) { return new Col(this, name); }
  batch() { return new Batch(this); }
  async getAll(...refs) { return Promise.all(refs.map(r => r.get())); }
  async runTransaction(fn) {
    const ops = [];
    const tx = {
      get: ref => ref.get(),
      update: (ref, data) => ops.push(() => this.patch(ref.path, [data])),
      set: (ref, data, opts) => ops.push(() => this.write(ref.path, data, opts)),
    };
    const result = await fn(tx);
    ops.forEach(op => op());
    return result;
  }
  write(path, data, opts) {
    const base = opts && opts.merge ? (this.store.get(path) || {}) : {};
    this.store.set(path, { ...base, ...resolve(data) });
  }
  patch(path, args) {
    const current = this.store.get(path);
    if (!current) throw new Error(`NOT_FOUND ${path}`);
    const next = { ...current };
    if (args[0] instanceof FieldPath) {
      for (let i = 0; i < args.length; i += 2) next[args[i].segments.join('.')] = resolve(args[i + 1]);
    } else {
      Object.assign(next, resolve(args[0]));
    }
    this.store.set(path, next);
  }
  doc(path) { return this.store.get(path); }
}

// ───── 測試資料 ─────
const PROJECT = 'p1';
const access = { userKey: 'u1', name: '王小明' };

function seed() {
  const db = new FakeDb();
  const hh = (unitId, extra) => db.store.set(`salesHouseholds/${PROJECT}_${unitId}`, {
    projectId: PROJECT, unitId, building: 'A', salesStatus_backend: '', status: '', area_house_ping: 30,
    price_list_house_only: 1000, price_list_terrace: 10, price_list_house_total: 1010,
    price_floor_house_only: 900, price_floor_terrace: 8, price_floor_house_total: 908,
    buyerName: null, ...extra,
  });
  hh('A1');
  hh('A2', { salesStatus_backend: '簽約', status: '簽約', buyerName: '陳先生' });
  hh('A3');
  db.store.set(`salesParkings/${PROJECT}_B1`, { projectId: PROJECT, spotId: 'B1', type2: '坡道平面', status_backend: '', price_list: 250, price_floor: 230 });
  return db;
}
const unitDoc = (db, unitId) => db.doc(`salesHouseholds/${PROJECT}_${unitId}`);
const jobDoc = (db, id) => db.doc(`scheduledUpdates/${id}`);
const ctx = (db, data) => ({ db, projectId: PROJECT, access, data });
const CONFIG = { statuses: [''], house: { mode: 'perPing', list: 1, floor: 0.5, extra: { A3: { list: 20, floor: -8 } } } };

test('建立時立即執行：不必填時間，當下完成並回傳結果；逐戶加減一併套用', async () => {
  const db = seed();
  const before = Date.now();
  const res = await api.handleSavePrice(ctx(db, { runNow: true, config: CONFIG, recipients: [] }));
  assert.equal(res.status, 'success');
  assert.equal(res.ran, 'done');
  assert.equal(res.job.status, 'done');
  assert.deepEqual([res.job.result.unitsUpdated, res.job.result.parkingsUpdated], [2, 0]);
  assert.ok(res.job.runAt <= before && res.job.runAt > before - 60000);
  // A1：1010 + 30 = 1040；A3 再 +20 = 1060、底價 908 + 15 = 923 再 −8 = 915；已售 A2 不動
  assert.deepEqual([unitDoc(db, 'A1').price_list_house_total, unitDoc(db, 'A1').price_floor_house_total], [1040, 923]);
  assert.deepEqual([unitDoc(db, 'A3').price_list_house_total, unitDoc(db, 'A3').price_floor_house_total], [1060, 915]);
  assert.deepEqual([unitDoc(db, 'A3').price_list_house_only, unitDoc(db, 'A3').price_floor_house_only], [1050, 907]);
  assert.equal(unitDoc(db, 'A2').price_list_house_total, 1010);
  // 與一般排程相同：有執行前／後快照，可還原
  const job = jobDoc(db, res.jobId);
  assert.ok(job.snapshotBeforeId && job.snapshotAfterId);
  assert.equal(job.summary, '房屋 表價 +1萬/坪、底價 +0.5萬/坪；逐戶加減 1 戶');
  const reverted = await api.handleRevert(ctx(db, { jobId: res.jobId }));
  assert.equal(reverted.unitsRestored, 2);
  assert.deepEqual([unitDoc(db, 'A3').price_list_house_total, unitDoc(db, 'A3').price_floor_house_total], [1010, 908]);
});

test('沒有 runNow 仍須填未來時間', async () => {
  const db = seed();
  await assert.rejects(api.handleSavePrice(ctx(db, { config: CONFIG })), /請設定執行時間/);
  await assert.rejects(api.handleSavePrice(ctx(db, { runAt: Date.now() - 60000, config: CONFIG })), /必須晚於現在/);
});

test('待執行的排程立即執行：提前到現在並完成；已結束的不可再執行', async () => {
  const db = seed();
  const created = await api.handleSavePrice(ctx(db, { runAt: Date.now() + 86400000, config: CONFIG, recipients: [] }));
  assert.equal(created.ran, undefined);
  assert.equal(jobDoc(db, created.jobId).status, 'pending');
  assert.equal(unitDoc(db, 'A1').price_list_house_total, 1010);

  const res = await api.handleRunNow(ctx(db, { jobId: created.jobId }));
  assert.equal(res.ran, 'done');
  assert.ok(res.job.runAt <= Date.now());
  assert.equal(unitDoc(db, 'A1').price_list_house_total, 1040);
  assert.deepEqual(jobDoc(db, created.jobId).updatedBy, access);

  await assert.rejects(api.handleRunNow(ctx(db, { jobId: created.jobId })), /只有待執行的排程可以立即執行/);
  await assert.rejects(api.handleRunNow({ db, projectId: 'other', access, data: { jobId: created.jobId } }), /找不到排程/);
  assert.equal(unitDoc(db, 'A1').price_list_house_total, 1040); // 沒有重複加價
});

test('修改待執行排程時改成立即執行：套用修改後的內容', async () => {
  const db = seed();
  const created = await api.handleSavePrice(ctx(db, { runAt: Date.now() + 86400000, config: CONFIG, recipients: [] }));
  const res = await api.handleSavePrice(ctx(db, {
    jobId: created.jobId, runNow: true, config: { statuses: [''], house: { mode: 'perUnit', list: 50 } }, recipients: [],
  }));
  assert.equal(res.ran, 'done');
  assert.equal(unitDoc(db, 'A1').price_list_house_total, 1060);
  assert.equal(unitDoc(db, 'A1').price_floor_house_total, 908);
});

test('立即執行寫入失敗：回報 retry，排程留在待執行由每分鐘排程重試，不重複加價', async () => {
  const db = seed();
  db.failCommits = 1;
  db.failOnly = 'salesHouseholds';
  const res = await api.handleSavePrice(ctx(db, { runNow: true, config: CONFIG, recipients: [] }));
  assert.equal(res.status, 'success');
  assert.equal(res.ran, 'retry');
  assert.equal(res.job.status, 'pending');
  assert.ok(res.job.lastError);
  assert.equal(unitDoc(db, 'A1').price_list_house_total, 1010);
  assert.equal(await api.processJob(db, db.collection('scheduledUpdates').doc(res.jobId)), 'done');
  assert.equal(unitDoc(db, 'A1').price_list_house_total, 1040);
});
