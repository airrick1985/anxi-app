const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Timestamp } = require('@google-cloud/firestore');
const { createHarness } = require('./helpers/avatarHarness.cjs');

const root = path.join(__dirname, '../..');
const day = s => Timestamp.fromDate(new Date(`${s}T00:00:00+08:00`));

function setup() {
  const h = createHarness({
    domains: [require('../aiAvatar/domains/inspection')],
    seed: {
      'projects/p1': {
        name: '測試一',
        bookingMenu: [{ title: '初驗', methods: [] }, { title: '交屋', methods: [] }],
        handoverSettlement: { tax: { periods: [{ id: 'pA', type: 'land', label: '', start: '2026-01-01', end: '2026-12-31' }] } },
        householdColumnAccess: { limited: { hidden: ['buyerPhone'], readonly: ['remarks'] } },
      },
      'projectFieldDefinitions/f1': { projectId: 'p1', collectionName: 'households', fieldName: '磁扣數', fieldKey: 'fobs', fieldType: 'number', order: 1 },
      'households/p1_A-1': {
        projectId: 'p1', unitId: 'A-1', building: 'A', buyerName: '王小明', buyerPhone: '0911000111', fobs: 2, appropriationDate: day('2026-03-01'),
        inspectionReportUrl: [{ name: '(已下載)初驗.pdf', url: 'https://x/1' }],
        customerMessages: [{ id: 'm1', functionName: '詢問', data: { 內容: '漏水' }, createdAt: { seconds: 1767225600 } }],
      },
      'households/p1_B-1': { projectId: 'p1', unitId: 'B-1', building: 'B', buyerName: '李四' },
      'households/p2_C-1': { projectId: 'p2', unitId: 'C-1', building: 'C' },
      'appointments/a1': { projectId: 'p1', unitId: 'A-1', bookingType: '初驗', status: '已完成', appointmentDate: day('2026-05-02'), appointmentTimeSlot: '10:00' },
      'inspectionRecords/r1': { projectId: 'p1', unitId: 'A-1', isDeleted: false, inspectionDate: day('2026-05-02'), category: '泥作', subCategory: '空心', status: '待改善', photos: ['x'] },
      'inspectionRecords/r2': { projectId: 'p1', unitId: 'B-1', isDeleted: false, inspectionDate: day('2026-05-03'), category: '油漆', status: '完成' },
      'inspectionRecords/r3': { projectId: 'p1', unitId: 'A-1', isDeleted: true, category: '泥作' },
      'inspectionOptions/o1': { projectId: 'p1', type: 'category', value: '泥作', order: 1 },
      'projects/p1/buildings/A': { buildingName: 'A' },
      'projects/p1/buildings/A/unitId/A-1': { unitId: 'A-1' },
      'users/limited2': { name: '限制者' },
    },
  });
  const all = ['AI 助理', '驗屋預約管理-修改', '驗屋系統', '驗屋報告管理', '交屋結算', '戶別資料總表管理'];
  h.user('boss', { permissions: { p1: all } });
  h.user('limited', { permissions: { p1: ['AI 助理', '驗屋預約管理-修改'] } });
  h.user('none', { permissions: { p1: ['AI 助理'] } });
  return h;
}
const run = (h, name, args, user = 'boss') => h.tool(user, name, args, { projectId: 'p1' });

const TOOLS = [
  'inspection_household_fields', 'inspection_households', 'inspection_handover_progress', 'inspection_area_settlement', 'inspection_settlement',
  'inspection_records', 'inspection_options', 'inspection_buildings', 'inspection_report_status', 'inspection_customer_messages', 'inspection_column_access',
];

test('每個工具：有權限可查到資料、沒有權限查不到', async () => {
  const h = setup();
  assert.deepEqual([...h.registry.tools.values()].filter(t => t.domain === 'inspection').map(t => t.name).sort(), [...TOOLS].sort());
  for (const name of TOOLS) {
    const ok = await run(h, name, {});
    assert.ok(!ok.error, `${name}: ${ok.error}`);
    assert.ok(ok.all.length, `${name} 沒有資料`);
    assert.ok((await run(h, name, {}, 'none')).error, `${name} 應拒絕`);
  }
});

test('結算類與欄位權限工具需要各自的權限', async () => {
  const h = setup();
  for (const name of ['inspection_area_settlement', 'inspection_settlement', 'inspection_column_access', 'inspection_records']) {
    assert.ok((await run(h, name, {}, 'limited')).error, name);
  }
});

test('戶別查詢套用欄位權限、台灣日期、自訂欄位與本案範圍', async () => {
  const h = setup();
  const mine = await run(h, 'inspection_households', { unitIds: ['a-01'] });
  assert.equal(mine.all.length, 1);
  assert.equal(mine.all[0].磁扣數, 2);
  assert.equal(mine.all[0].撥款日, '2026/03/01');
  assert.equal(mine.all[0].買方電話, '0911000111');
  const limited = await run(h, 'inspection_households', { columns: ['買方電話', '買方姓名'] }, 'limited');
  assert.deepEqual(limited.all.map(r => r.戶號), ['A-1', 'B-1']);
  assert.ok(limited.all.every(r => !('買方電話' in r)));
  assert.equal((await run(h, 'inspection_households', { keyword: '0911000111' }, 'limited')).all?.length || 0, 0);
  const fields = await run(h, 'inspection_household_fields', {}, 'limited');
  assert.ok(!fields.all.some(f => f.欄位 === '買方電話'));
  assert.equal(fields.all.find(f => f.欄位 === '備註').可修改, '否');
});

test('交屋進度、驗屋紀錄篩選、結算', async () => {
  const h = setup();
  const progress = await run(h, 'inspection_handover_progress', { unitIds: ['A-1'] });
  assert.match(progress.all[0].初驗, /已完成 2026\/05\/02/);
  const records = await run(h, 'inspection_records', { building: 'A棟' });
  assert.deepEqual(records.all.map(r => [r.紀錄編號, r.驗屋日期, r.照片數]), [['r1', '2026/05/02', 1]]);
  assert.deepEqual((await run(h, 'inspection_records', { deleted: true })).all.map(r => r.紀錄編號), ['r3']);
  const settle = await run(h, 'inspection_settlement', { unitIds: ['A-1'] });
  assert.equal(settle.all[0].戶號, 'A-1');
  assert.equal((await run(h, 'inspection_report_status', { unitIds: ['A-1'] })).all[0].已下載數, 1);
});

test('後端計算模組與 src/utils 一致', () => {
  const dir = path.join(root, 'functions/aiAvatar/domains/inspection/calc');
  for (const file of fs.readdirSync(dir)) {
    const source = fs.readFileSync(path.join(root, 'src/utils', file.replace(/\.mjs$/, '.js')), 'utf8').replace(/from '\.\/([A-Za-z]+)\.js'/g, "from './$1.mjs'");
    assert.equal(fs.readFileSync(path.join(dir, file), 'utf8'), source, `${file} 需要重新複製`);
  }
});

test('提案：Excel 欄名可直接當參數、無權限者不能提案', async () => {
  const h = setup();
  const items = [{ unitId: 'A-1', 磁扣數: 3, buyerPhone: 922000222, fields: [{ name: '備註', value: null }] }];
  const ok = await h.propose('boss', 'inspection.update_household', items, { projectId: 'p1' });
  assert.ok(ok.proposal, ok.error);
  assert.equal(ok.proposal.items[0].磁扣數, 3);
  const denied = await h.propose('none', 'inspection.update_household', items, { projectId: 'p1' });
  assert.ok(denied.error && !denied.proposal);
});
