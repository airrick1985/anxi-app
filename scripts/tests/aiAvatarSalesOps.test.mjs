// AI 分身：銷控與報價的前端操作（預覽 → 寫入 → 復原），Firebase 為假資料
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from './helpers/loadClientModule.mjs';

const projectId = 'p1';
const base = { projectId, projectName: '測試一', user: { key: 'u1', name: '小明', roles: [] } };
const calls = [];
let store;
const call = (name, handler) => data => { calls.push({ name, data }); return handler(data) || { status: 'success' }; };
const jobs = [{ id: 'j1', status: 'pending', summary: '每坪加 1 萬' }, { id: 'j2', status: 'done', summary: '加 3%' }];

const callables = {
  cancelPurchase: call('cancelPurchase', d => {
    Object.assign(store.get(`salesHouseholds/p1_${d.unitId}`), { salesStatus_backend: '', buyerName: null });
    return { status: 'success', cancellationId: 'c9', notification: { statusChanged: true, oldStatus: '簽約', newStatus: '退戶', eligibleRecipients: [{ userKey: 'u2' }] } };
  }),
  restoreCancelledPurchase: call('restoreCancelledPurchase', () => null),
  updateCancelReason: call('updateCancelReason', d => { store.get(`cancelledPurchases/${d.cancelledDocId}`).cancelReasons = d.cancelReasons; }),
  updateCancellationDate: call('updateCancellationDate', d => { store.get(`cancelledPurchases/${d.cancelledDocId}`).cancellationDate = d.cancellationDate; }),
  softDeleteCancelledPurchase: call('softDelete', d => { store.get(`cancelledPurchases/${d.cancelledDocId}`)._isDeleted = true; }),
  undoSoftDeleteCancelledPurchase: call('undoSoftDelete', d => { store.get(`cancelledPurchases/${d.cancelledDocId}`)._isDeleted = false; }),
  quoteApprovalApi: call('quoteApprovalApi', () => ({ status: 'success', candidates: [{ userKey: 'm1', name: '主管甲', hasLine: true }, { userKey: 'm2', name: '主管乙', hasLine: false, hasEmail: false }] })),
  scheduledUpdateApi: call('scheduledUpdateApi', d => {
    if (d.action === 'recipients') return { status: 'success', selfKey: 'u1', recipients: [{ userKey: 'u1', name: '小明', hasLine: true }] };
    if (d.action === 'list') return { status: 'success', jobs };
    if (d.action === 'savePrice') { jobs.push({ id: 'j3', status: 'pending' }); return { status: 'success', jobId: 'j3' }; }
    if (d.action === 'catchUpPreview') return {
      status: 'success', unitId: 'A-1', unit: { unitId: 'A-1', price_list_house_only: 1000, price_list_house_total: 1000, area_house_ping: 30 }, spots: [],
      steps: [{ jobId: 'j2', summary: '加 3%', config: { statuses: [''], house: { mode: 'percent', list: 3 } } }],
    };
    return { status: 'success', ran: 'done' };
  }),
};

// 瀏覽器才有的圖片 API
globalThis.createImageBitmap = async () => ({ width: 100, height: 80 });
globalThis.FileReader = class { readAsDataURL(file) { file.arrayBuffer().then(b => { this.result = `data:x;base64,${Buffer.from(b).toString('base64')}`; this.onload(); }); } };
const files = { f1: new File(['png'], '客廳.png', { type: 'image/png' }), f2: new File(['pdf'], 'a.pdf', { type: 'application/pdf' }) };
base.loadFile = async id => files[id];

Object.assign(callables, {
  saveSalesImage: call('saveSalesImage', d => {
    const docId = d.docId || `p1_${d.imageName}`;
    const old = store.get(`salesImages/${docId}`);
    store.set(`salesImages/${docId}`, { ...old, projectId, imageName: d.imageName || old.imageName, fileName: d.fileName });
    return { docId, imageName: d.imageName };
  }),
  updateSalesImageUnits: call('updateSalesImageUnits', d => {
    for (const c of d.changes) {
      const unit = store.get(`salesHouseholds/${c.docId}`);
      const now = unit.salesImages || [];
      unit.salesImages = c.add ? [...now, ...c.add.filter(n => !now.includes(n))] : now.filter(n => !c.remove.includes(n));
    }
  }),
  deleteSalesImages: call('deleteSalesImages', d => { d.docIds.forEach(id => store.delete(`salesImages/${id}`)); }),
  hardDeleteCancelledPurchase: call('hardDelete', d => { store.delete(`cancelledPurchases/${d.cancelledDocId}`); }),
  updateRemarks: call('updateRemarks', d => { store.get(`cancelledPurchases/${d.cancelledDocId}`).remarkNotes = d.remarkNotes; }),
});
callables.quoteApprovalApi = call('quoteApprovalApi', d => {
  if (d.action === 'check') return { results: d.items.map(i => ({ internalId: i.internalId, needsApproval: i.quoteTotal < 1000 })) };
  if (d.action === 'listSupervisors') return { supervisors: [{ userKey: 'm1', name: '主管甲', hasLine: true }] };
  if (d.action === 'notify') return { status: 'success', supervisors: [{ userKey: 'm1', name: '主管甲', status: 'sent' }] };
  return { status: 'success', candidates: [{ userKey: 'm1', name: '主管甲', hasLine: true }, { userKey: 'm2', name: '主管乙', hasLine: false, hasEmail: false }] };
});

const client = createClient({
  'users/u1': { roles: ['超級管理員'] },
  'salesImages/p1_舊圖': { projectId, imageName: '舊圖', fileName: 'old.png' },
  'salesHouseholds/p1_A-2': { projectId, unitId: 'A-2', salesImages: ['舊圖'], price_list_house_total: 1200 },
  'paymentTermTemplates/t1': { projectId, templateName: '一般', paymentCategory: '一般期款' },
  'subscriptions/SUB-1': { projectName: '測試一', projectId, systemFunction: '銷控系統', billTo: { name: '甲公司' }, cycles: [{ id: 'CYC-1', no: 1, steps: { quote: { status: 'pending' }, signed: { status: 'pending' }, activated: { status: 'pending' } }, installments: [], quote: null }] },
  'salesHouseholds/p1_A-1': { projectId, unitId: 'A-1', salesStatus_backend: '簽約', buyerName: '王一', price_list_house_only: 1000, price_list_house_total: 1000, area_house_ping: 30, unitTags: [], unitAnnotation: null },
  'salesParkings/x1': { projectId, spotId: 'B1-1', price_list: 150, status_backend: '' },
  'cancelledPurchases/c1': { projectId, unitId: 'A-9', buyerName: '李二', cancelReasons: ['個人因素'], cancellationDate: '2026-12-01' },
  'projects/p1': { name: '測試一', quoteFloorTolerance: 10, quoteApprovers: [] },
  'quoteRemarks/p1': { content: '<div>舊備註</div>' },
  'salesDrawings/d1': { projectId, name: '一樓' },
}, callables);
store = client.store;
const ops = (await client.load('src/aiAvatar/operations/sales.js')).default;
const get = path => store.get(path);

async function flow(id, items, edit) {
  client.activate();
  const preview = await ops[id].prepare({ ...base, items });
  assert.ok(!preview.rows.some(r => r.blocked), JSON.stringify(preview.rows));
  edit?.(preview.rows);
  const result = await ops[id].execute({ ...base, rows: preview.rows });
  assert.deepEqual(result.failed, [], result.failed.join());
  return { preview, result };
}
const undo = async (id, result) => { const r = await ops[id].undo({ ...base, undo: result.undo }); assert.ok(r.ok, r.message); };
const called = name => calls.filter(c => c.name === name);

test('車位：寫入、復原、被改過不覆蓋', async () => {
  const { result } = await flow('sales.update_parking', [{ spotId: 'B1-1', price_list: 180 }]);
  assert.equal(get('salesParkings/x1').price_list, 180);
  await undo('sales.update_parking', result);
  assert.equal(get('salesParkings/x1').price_list, 150);
  const preview = await ops['sales.update_parking'].prepare({ ...base, items: [{ spotId: 'B1-1', price_list: 200 }] });
  get('salesParkings/x1').price_list = 160;
  const r = await ops['sales.update_parking'].execute({ ...base, rows: preview.rows });
  assert.match(r.failed[0], /已被其他人修改/);
  assert.equal(get('salesParkings/x1').price_list, 160);
});

test('戶別標籤與加註', async () => {
  const { result } = await flow('sales.update_unit_marks', [{ unitId: 'A-1', tags: ['VIP'], annotation: '<b>注意</b>' }]);
  assert.equal(get('salesHouseholds/p1_A-1').unitTags[0].text, 'VIP');
  assert.equal(get('salesHouseholds/p1_A-1').unitAnnotation.html, '<p>&lt;b&gt;注意&lt;/b&gt;</p>');
  await undo('sales.update_unit_marks', result);
  assert.deepEqual(get('salesHouseholds/p1_A-1').unitTags, []);
  assert.equal(get('salesHouseholds/p1_A-1').unitAnnotation, null);
});

test('報價核准設定、報價備註、圖面改名', async () => {
  const approval = await flow('sales.update_quote_approval', [{ tolerance: 20, approverKeys: ['m1', 'm2'] }]);
  assert.deepEqual([get('projects/p1').quoteFloorTolerance, get('projects/p1').quoteApprovers], [20, ['m1']]);
  await undo('sales.update_quote_approval', approval.result);
  assert.equal(get('projects/p1').quoteFloorTolerance, 10);

  const remark = await flow('sales.update_quote_remark', [{ content: '新備註' }]);
  assert.equal(get('quoteRemarks/p1').content, '<div>新備註</div>');
  await undo('sales.update_quote_remark', remark.result);
  assert.equal(get('quoteRemarks/p1').content, '<div>舊備註</div>');

  const drawing = await flow('sales.rename_drawing', [{ drawingId: 'd1', name: '二樓' }]);
  assert.equal(get('salesDrawings/d1').name, '二樓');
  await undo('sales.rename_drawing', drawing.result);
  assert.equal(get('salesDrawings/d1').name, '一樓');
});

test('退戶：呼叫頁面用的函式、回傳通知、復原', async () => {
  const { preview, result } = await flow('sales.cancel_purchase', [{ unitId: 'A-1', reasons: ['個人因素'] }]);
  assert.equal(preview.highRisk, true);
  assert.equal(result.followUp[0].triggerType, 'cancel');
  await undo('sales.cancel_purchase', result);
  assert.equal(called('restoreCancelledPurchase').at(-1).data.cancelledDocId, 'c9');
});

test('退戶紀錄：修改與復原、復原退戶', async () => {
  const { result } = await flow('sales.update_cancel_record', [{ cancelledDocId: 'c1', reasons: ['貸款問題'], deleted: true }]);
  assert.deepEqual(get('cancelledPurchases/c1').cancelReasons, ['貸款問題']);
  assert.equal(get('cancelledPurchases/c1')._isDeleted, true);
  await undo('sales.update_cancel_record', result);
  assert.deepEqual(get('cancelledPurchases/c1').cancelReasons, ['個人因素']);
  assert.equal(get('cancelledPurchases/c1')._isDeleted, false);

  const restored = await flow('sales.restore_cancelled', [{ cancelledDocId: 'c1' }]);
  assert.equal(restored.preview.irreversible, true);
  assert.equal(called('restoreCancelledPurchase').at(-1).data.cancelledDocId, 'c1');
});

test('排程調價：建立、復原（取消）、處理排程', async () => {
  const { result } = await flow('sales.schedule_price', [{ statuses: ['可售'], listAmount: 1, runAt: '2027-01-05T09:00' }]);
  const saved = called('scheduledUpdateApi').find(c => c.data.action === 'savePrice').data;
  assert.deepEqual([saved.config.statuses, saved.config.house.mode, saved.config.house.list], [[''], 'perPing', 1]);
  assert.equal(saved.runAt, Date.parse('2027-01-05T09:00:00+08:00'));
  await undo('sales.schedule_price', result);
  assert.equal(called('scheduledUpdateApi').at(-1).data.action, 'cancel');

  await flow('sales.manage_schedule', [{ jobId: 'j2', action: '還原' }]);
  assert.equal(called('scheduledUpdateApi').at(-1).data.action, 'revert');
});

test('退戶補調價：送出預覽上的最終價', async () => {
  const { preview } = await flow('sales.price_catch_up', [{ cancelledDocId: 'c1' }]);
  const sent = called('scheduledUpdateApi').at(-1).data;
  assert.equal(sent.action, 'catchUpApply');
  assert.deepEqual(sent.expect, Object.fromEntries(preview.rows[0].fields.map(f => [f.key, f.after])));
});

test('戶別圖片：上傳套用、移出、復原', async () => {
  const { result } = await flow('sales.update_unit_images', [{ unitId: 'A-2', images: ['f1'], removeNames: ['舊圖'] }]);
  assert.deepEqual(get('salesHouseholds/p1_A-2').salesImages, ['客廳']);
  assert.ok(get('salesImages/p1_客廳'));
  await undo('sales.update_unit_images', result);
  assert.deepEqual(get('salesHouseholds/p1_A-2').salesImages, ['舊圖']);
  assert.ok(!get('salesImages/p1_客廳'), '沒人使用的新上傳圖片要刪除');
  await assert.rejects(ops['sales.update_unit_images'].prepare({ ...base, items: [{ unitId: 'A-2', images: ['f2'] }] }), /僅支援/);
});

test('更換圖片：共用範圍', async () => {
  client.activate();
  get('salesHouseholds/p1_A-1').salesImages = ['舊圖'];
  const { preview, result } = await flow('sales.replace_unit_image', [{ imageName: '舊圖', file: 'f1', unitId: 'A-2' }]);
  assert.equal(preview.irreversible, false);
  assert.deepEqual(get('salesHouseholds/p1_A-2').salesImages, ['舊圖 (A-2)']);
  assert.deepEqual(get('salesHouseholds/p1_A-1').salesImages, ['舊圖']);
  await undo('sales.replace_unit_image', result);
  assert.deepEqual(get('salesHouseholds/p1_A-2').salesImages, ['舊圖']);
  const all = await ops['sales.replace_unit_image'].prepare({ ...base, items: [{ imageName: '舊圖', file: 'f1' }] });
  assert.equal(all.irreversible, true);
});

test('逐戶填價排程與手動補調價', async () => {
  const { result } = await flow('sales.schedule_manual_price', [{ unitId: 'A-2', list: 1300, runAt: '2027-02-01T09:00' }, { spotId: 'B1-1', list: 170 }]);
  const saved = called('scheduledUpdateApi').filter(c => c.data.action === 'savePrice').at(-1).data.config;
  assert.deepEqual([saved.house.mode, saved.house.manual['A-2'].list, saved.parking.manual['B1-1'].list], ['manual', 1300, 170]);
  await undo('sales.schedule_manual_price', result);

  await flow('sales.price_catch_up', [{ cancelledDocId: 'c1', skipScheduled: true, manualList: 1 }]);
  const sent = called('scheduledUpdateApi').at(-1).data;
  assert.equal(sent.steps.length, 1);
  assert.equal(sent.steps[0].manual.house.list, 1);
});

test('退戶紀錄備註：新增、復原；永久刪除', async () => {
  const { result } = await flow('sales.update_cancel_record', [{ cancelledDocId: 'c1', addRemark: '已退訂金' }]);
  assert.equal(get('cancelledPurchases/c1').remarkNotes[0].content, '已退訂金');
  await undo('sales.update_cancel_record', result);
  assert.deepEqual(get('cancelledPurchases/c1').remarkNotes, []);
  const { preview } = await flow('sales.delete_cancel_record', [{ cancelledDocId: 'c1' }]);
  assert.equal(preview.irreversible, true);
  assert.ok(!get('cancelledPurchases/c1'));
});

test('車位：Excel 欄位', async () => {
  const { result } = await flow('sales.update_parking', [{ spotId: 'B1-1', area_ping: 8, deed_type: '獨立權狀' }]);
  assert.equal(get('salesParkings/x1').area_ping, 8);
  await undo('sales.update_parking', result);
  assert.equal(get('salesParkings/x1').area_ping ?? null, null);
});

test('報價方案：新增、停用、復原', async () => {
  const added = await flow('sales.save_quote_plan', [{ name: '早鳥', templates: ['一般'], perTsubo: -1 }]);
  assert.deepEqual(get('quotePlans/p1').plans[0].paymentTemplateIds, ['t1']);
  const off = await flow('sales.save_quote_plan', [{ planName: '早鳥', disable: true }]);
  assert.ok(get('quotePlans/p1').plans[0].activeUntil);
  await undo('sales.save_quote_plan', off.result);
  assert.equal(get('quotePlans/p1').plans[0].activeUntil, '');
  await undo('sales.save_quote_plan', added.result);
  assert.deepEqual(get('quotePlans/p1').plans, []);
});

test('送主管確認：低於底價才發送', async () => {
  const blocked = await ops['sales.notify_quote_approval'].prepare({ ...base, items: [{ unitId: 'A-2' }] });
  assert.ok(blocked.rows[0].blocked);
  const { result } = await flow('sales.notify_quote_approval', [{ unitId: 'A-2', quoteTotal: 900 }]);
  assert.match(result.applied[0], /主管甲/);
  assert.equal(called('quoteApprovalApi').at(-1).data.units[0].quoteTotal, 900);
});

test('專案服務與報價單：新增、復原', async () => {
  const svc = await flow('sales.save_service_project', [{ serviceName: '客製報表', billToName: '乙公司' }]);
  const id = svc.result.undo[0].id;
  assert.equal(get(`serviceProjects/${id}`).billTo.name, '乙公司');

  const quote = await flow('sales.save_case_quote', [{ caseId: id, items: [{ name: '客製報表', amount: 10000 }], date: '2027-01-10' }]);
  const saved = get(`serviceProjects/${id}`).cycles[0].quote;
  assert.match(saved.no, /^Q-202701-\d{3}$/);
  assert.equal(get(`serviceProjects/${id}`).cycles[0].installments[0].amount, 10500);
  await assert.rejects(ops['sales.save_case_quote'].prepare({ ...base, items: [{ caseId: 'SUB-1' }] }), /查無這個專案服務/);
  await undo('sales.save_case_quote', quote.result);
  assert.equal(get(`serviceProjects/${id}`).cycles[0].quote, null);

  await undo('sales.save_service_project', svc.result);
  assert.ok(!get(`serviceProjects/${id}`));
});

test('銷售圖面：複製、復原、刪除', async () => {
  const copy = await flow('sales.duplicate_drawing', [{ drawingId: 'd1' }]);
  const id = copy.result.undo[0].id;
  assert.equal(get(`salesDrawings/${id}`).name, '一樓 (複製)');
  await undo('sales.duplicate_drawing', copy.result);
  assert.ok(!get(`salesDrawings/${id}`));
  const { preview } = await flow('sales.delete_drawing', [{ drawingId: 'd1' }]);
  assert.equal(preview.highRisk, true);
  assert.ok(!get('salesDrawings/d1'));
});
