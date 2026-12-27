// 離線跑真正的 functions/index.js（假 Firestore、封鎖對外連線）：車位圖存檔刪除方塊、Excel 上傳清空欄位
const test = require('node:test');
const assert = require('node:assert/strict');
const { db, loadIndex, blockedConnections } = require('./helpers/loadIndexOffline.cjs');

const saved = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {}; console.warn = () => {}; console.error = () => {};
const index = loadIndex();
test.after(() => Object.assign(console, saved));

const L = id => `parkingSpotLayouts/${id}`;
const P = id => `salesParkings/${id}`;
const layout = (id, x = 0) => ({ id, spotId: id, x, y: 0, width: 48, height: 105, rotation: 0, type: 'imported', salesParkingId: id, displayMode: 'backend' });
const get = path => db.store.get(path);

function resetLayouts() {
  db.store.clear();
  for (const id of ['a', 'b', 'c']) db.store.set(L(id), { ...layout(id), floorPlanId: 'f1', projectId: 'p1', createdAt: 'old' });
  db.store.set(L('other-plan'), { floorPlanId: 'f2', projectId: 'p1' });
  db.store.set(L('other-project'), { floorPlanId: 'f1', projectId: 'p2' });
}
const save = data => index.saveSpotLayouts.run({ data: { floorPlanId: 'f1', projectId: 'p1', ...data } });

test('刪除的方塊會從資料庫移除，其他照常更新', async () => {
  resetLayouts();
  await save({ layouts: [layout('a', 10), layout('c')], deletedIds: ['b'] });
  assert.equal(get(L('b')), undefined);
  assert.equal(get(L('a')).x, 10);
  assert.equal(get(L('a')).createdAt, 'old');
  assert.ok(get(L('c')));
});

test('不屬於這張圖或這個建案的方塊不刪', async () => {
  resetLayouts();
  await save({ layouts: [layout('a')], deletedIds: ['other-plan', 'other-project', '不存在'] });
  assert.ok(get(L('other-plan')));
  assert.ok(get(L('other-project')));
});

test('刪掉又重新匯入的車位要留著', async () => {
  resetLayouts();
  await save({ layouts: [layout('a'), { ...layout('b', 99), id: null }], deletedIds: ['b'] });
  assert.equal(get(L('b')).x, 99);
});

test('舊版前端沒有 deletedIds：行為不變', async () => {
  resetLayouts();
  await save({ layouts: [layout('a')] });
  assert.ok(get(L('b')) && get(L('c')));
});

test('方塊已被別人刪掉時仍可存檔', async () => {
  resetLayouts();
  db.store.delete(L('b'));
  await save({ layouts: [layout('a', 5), layout('b', 7)] });
  assert.equal(get(L('a')).x, 5);
  assert.equal(get(L('b')).floorPlanId, 'f1');
});

function resetParkings() {
  db.store.clear();
  db.store.set(P('p1_1'), {
    projectId: 'p1', spotId: 'B1-1', number: '1', floor: 'B1', price_list: 280, buyerName: '王小明', remarks: '備註',
    salesperson: ['陳業務'], salespersonUserKey: ['0900'], status_backend: '保留', status: '已售', reservedBy: '陳業務', reservedUntil: '2026-12-31', reservedNote: 'n', reservedAt: 't',
  });
}
const upload = (row, clearFields) => index.uploadParkingLots.run({ data: { projectId: 'p1', parkingData: [row], ...(clearFields ? { clearFields } : {}) } });

test('沒有勾選清空：空白格維持原資料', async () => {
  resetParkings();
  await upload({ spotId: 'B1-1', buyerName: null, remarks: null, price_list: 300 });
  const lot = get(P('p1_1'));
  assert.deepEqual([lot.buyerName, lot.remarks, lot.price_list], ['王小明', '備註', 300]);
});

test('勾選清空：只清指定欄位，銷售人員連同帳號一起清', async () => {
  resetParkings();
  const result = await upload({ spotId: 'B1-1', buyerName: null, salesperson: null, remarks: null }, { 'B1-1': ['buyerName', 'salesperson'] });
  const lot = get(P('p1_1'));
  assert.deepEqual([lot.buyerName, lot.salesperson, lot.salespersonUserKey, lot.remarks], [null, [], [], '備註']);
  assert.match(result.message, /清空 2 格/);
});

test('清空後台狀態：保留資訊與報價狀態一起清', async () => {
  resetParkings();
  await upload({ spotId: 'B1-1', status_backend: null, status: '已售' }, { 'B1-1': ['status_backend'] });
  const lot = get(P('p1_1'));
  for (const key of ['status_backend', 'status', 'reservedBy', 'reservedUntil', 'reservedNote', 'reservedAt']) assert.equal(lot[key], null, key);
});

test('識別欄位、不在白名單的欄位與有給值的欄位不會被清空；新車位不受影響', async () => {
  resetParkings();
  await upload({ spotId: 'B1-1', floor: null, buyerName: '新買方' }, { 'B1-1': ['floor', 'number', 'spotId', 'projectId', 'buyerName'] });
  const lot = get(P('p1_1'));
  assert.deepEqual([lot.floor, lot.number, lot.spotId, lot.projectId, lot.buyerName], ['B1', '1', 'B1-1', 'p1', '新買方']);
  await upload({ spotId: 'B1-9', number: 9, floor: 'B1' }, { 'B1-9': ['remarks'] });
  assert.equal('remarks' in get(P('p1_B1-9')), false);
});

test('測試期間沒有對外連線', () => assert.deepEqual(blockedConnections, []));
