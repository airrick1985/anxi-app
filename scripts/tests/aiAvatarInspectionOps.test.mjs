// AI 分身：驗屋與交屋的前端操作（預覽 → 寫入 → 復原），Firebase 為假資料
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from './helpers/loadClientModule.mjs';

const projectId = 'p1';
const base = { projectId, projectName: '測試一', loadFile: id => loadFile(id), user: { key: 'u1', name: '小明', roles: [] } };
const limited = { ...base, user: { key: 'u2', name: '限制者', roles: [] } };
const systems = ['AI 分身', '驗屋預約管理-修改', '驗屋系統', '交屋結算', '驗屋報告管理'];
let store;
let columnAccessStore = {};
let seq = 0;
const ok = { status: 'success' };
const put = (path, patch) => store.set(path, { ...store.get(path), ...patch });

const sent = [];
const record = (name, result = ok) => data => { sent.push({ name, data }); return result; };
globalThis.FileReader ??= class {
  readAsDataURL(blob) { blob.arrayBuffer().then(b => { this.result = `data:${blob.type};base64,${Buffer.from(b).toString('base64')}`; this.onload(); }); }
};
const attachments = {
  img1: new File(['a'], '牆面.jpg', { type: 'image/jpeg' }),
  pdf1: new File(['b'], 'A3-03.pdf', { type: 'application/pdf' }),
};
const loadFile = async id => { if (!attachments[id]) throw new Error('找不到這個附件'); return attachments[id]; };

const callables = {
  uploadInspectionPhoto: d => ({ status: 'success', name: d.fileName, url: `https://photo/${seq += 1}`, path: 'p' }),
  sendUploadReminderForUnit: record('reminder'),
  handleAttachmentUpload: d => ({ status: 'success', name: d.fileName, url: 'https://file/1', path: 'files/1' }),
  handleAttachmentDelete: record('attachmentDelete'),
  getReportFolderStructure: () => ({ status: 'success', files: [{ reportFolder: { id: 'folder1', name: 'A-1 王一' } }] }),
  driveProxyTask: record('driveTask', { status: 'pending', taskId: 't1' }),
  handleSpecialReportUpload: record('special'),
  generateShareableUrl: () => ({ status: 'success', shareUrl: 'https://share/x' }),
  updateUserPreferences: ({ userKey, preferences }) => { put(`users/${userKey}`, { preferences }); return ok; },
  uploadInspectionHouseholds: ({ householdsData }) => { for (const r of householdsData) store.set(`households/p1_${r.unitId}`, { ...r, projectId }); return ok; },
  syncInspectionFromSales: ({ action, changes }) => {
    if (action === 'preview') {
      return { fields: [{ key: 'buyerName', label: '買方姓名' }], units: [{ key: 'p1_B-1', unitId: 'B-1', diffs: [{ field: 'buyerName', before: '李四', after: '李五', rev: 'r1' }] }], additions: [] };
    }
    for (const c of changes) put(`households/${c.key}`, { buyerName: '李五' });
    return { updatedUnits: changes.length, staleCount: 0 };
  },
  manageFieldDefinition: d => {
    if (d.action === 'reorder') { d.ids.forEach((id, i) => put(`projectFieldDefinitions/${id}`, { order: i })); return ok; }
    if (d.action === 'create') {
      return { created: d.fields.map(f => { const id = `f${seq += 1}x`; store.set(`projectFieldDefinitions/${id}`, { ...f, projectId, collectionName: 'households', fieldKey: f.fieldKey || f.fieldName }); return { id }; }) };
    }
    if (d.action === 'update') put(`projectFieldDefinitions/${d.id}`, d.field); else store.delete(`projectFieldDefinitions/${d.id}`);
    return ok;
  },
  getHouseholdColumnAccess: () => ({ members: [{ userKey: 'u2', name: '限制者' }], access: columnAccessStore }),
  saveHouseholdColumnAccess: ({ entries }) => {
    for (const e of entries) { if (e.access) columnAccessStore = { ...columnAccessStore, [e.targetUserKey]: e.access }; else delete columnAccessStore[e.targetUserKey]; }
    return ok;
  },
  markInspectionReportDownloaded: () => ok,
  deprecateInspectionReport: () => ok,
  addInspectionRecord: d => { const id = `new${seq += 1}`; store.set(`inspectionRecords/${id}`, { ...d, isDeleted: false }); return { status: 'success', id }; },
  updateInspectionRecord: ({ recordId, payload }) => { put(`inspectionRecords/${recordId}`, payload); return ok; },
  deleteInspectionRecord: ({ recordId }) => { put(`inspectionRecords/${recordId}`, { isDeleted: true }); return ok; },
  restoreInspectionRecord: ({ recordId }) => { put(`inspectionRecords/${recordId}`, { isDeleted: false }); return ok; },
  restoreInspectionRecordFB: ({ recordId }) => { put(`inspectionRecords/${recordId}`, { isDeleted: false }); return ok; },
  saveInspectionOption: ({ optionData, optionId }) => { const id = optionId || `opt${seq += 1}`; store.set(`inspectionOptions/${id}`, { ...optionData, projectId }); return { status: 'success', id }; },
  deleteInspectionOption: ({ optionId }) => { store.delete(`inspectionOptions/${optionId}`); return ok; },
};

const opt = (type, value, parentValue = null) => ({ projectId, type, value, parentValue, order: 1 });
const client = createClient({
  'projects/p1': { name: '測試一', householdColumnAccess: { u2: { hidden: ['buyerPhone'], readonly: ['remarks'] } }, handoverSettlement: { tax: { periods: [] } } },
  'userPermissions/u1': { permissions: { p1: { projectName: '測試一', systems } } },
  'userPermissions/u2': { permissions: { p1: { projectName: '測試一', systems: ['驗屋預約管理-修改'] } } },
  'projectFieldDefinitions/f1': { projectId, collectionName: 'households', fieldName: '磁扣數', fieldKey: 'fobs', fieldType: 'number', order: 1 },
  'households/p1_A-1': {
    projectId, unitId: 'A-1', building: 'A', buyerName: '王一', buyerPhone: '0911000111',
    inspectionReportUrl: [{ name: '初驗.pdf', url: 'x.test/1' }], customerMessages: [{ id: 'm1', data: {} }],
  },
  'households/p1_B-1': { projectId, unitId: 'B-1', building: 'B', buyerName: '李四' },
  'inspectionRecords/r1': { projectId, unitId: 'A-1', isDeleted: false, category: '泥作', subCategory: '空心', phase: '初驗', area: '客廳', status: '待改善', level: '輕', progress: '未處理', description: '舊' },
  'inspectionOptions/a': opt('phase', '初驗'), 'inspectionOptions/b': opt('area', '客廳'), 'inspectionOptions/c': opt('category', '泥作'),
  'inspectionOptions/d': opt('category', '空心', '泥作'), 'inspectionOptions/e': opt('status', '待改善'), 'inspectionOptions/f': opt('status', '完成'),
  'inspectionOptions/g': opt('level', '輕'), 'inspectionOptions/h': opt('progress', '未處理'),
  'projects/p1/buildings/A': { buildingName: 'A' },
  'projects/p1/buildings/A/unitId/A-1': { unitId: 'A-1' },
}, callables);
store = client.store;
const ops = (await client.load('src/aiAvatar/operations/inspection.js')).default;
const get = p => store.get(p);
const unit = id => get(`households/p1_${id}`);

async function flow(id, items, who = base) {
  client.activate();
  const preview = await ops[`inspection.${id}`].prepare({ ...who, items });
  const result = await ops[`inspection.${id}`].execute({ ...who, items, rows: JSON.parse(JSON.stringify(preview.rows)) });
  assert.deepEqual(result.failed, [], result.failed.join());
  assert.ok(result.applied.length);
  return { preview, result };
}
const undo = async (id, result, who = base) => {
  const r = await ops[`inspection.${id}`].undo({ ...who, undo: JSON.parse(JSON.stringify(result.undo)) });
  assert.ok(r.ok, r.message);
};
const prepare = (id, items, who = base) => ops[`inspection.${id}`].prepare({ ...who, items });

test('修改戶別：自訂與固定欄位、中文欄名、復原、被改過不覆蓋', async () => {
  const { result } = await flow('update_household', [{ unitId: 'a-01', buyerPhone: 922000222, 撥款日: '2026/5/1', fields: [{ name: '磁扣數', value: '3' }], handedOver: true }]);
  assert.equal(unit('A-1').buyerPhone, '0922000222');
  assert.equal(unit('A-1').fobs, 3);
  assert.equal(unit('A-1').交屋, true);
  assert.ok(unit('A-1').appropriationDate.toDate);
  await undo('update_household', result);
  assert.equal(unit('A-1').buyerPhone, '0911000111');
  assert.ok(!('fobs' in unit('A-1')) && !('appropriationDate' in unit('A-1')) && !('交屋' in unit('A-1')));

  const preview = await prepare('update_household', [{ unitId: 'A-1', buyerName: '新名' }]);
  put('households/p1_A-1', { buyerName: '別人改的' });
  const stale = await ops['inspection.update_household'].execute({ ...base, rows: preview.rows });
  assert.equal(stale.failed.length, 1);
  assert.equal(unit('A-1').buyerName, '別人改的');
});

test('欄位權限：隱藏與僅檢視欄位不能改', async () => {
  await assert.rejects(prepare('update_household', [{ unitId: 'A-1', buyerPhone: '0900' }], limited), /權限/);
  await assert.rejects(prepare('update_household', [{ unitId: 'A-1', 備註: 'x' }], limited), /權限/);
  await assert.rejects(prepare('update_household', [{ unitId: 'A-1', 驗屋報告: 'x' }]), /不能修改/);
});

test('新增戶別：不覆蓋既有戶', async () => {
  await assert.rejects(prepare('add_household', [{ unitId: 'a-01' }]), /已經存在/);
  await flow('add_household', [{ unitId: 'C-1', building: 'C', buyerName: '趙六', fields: [{ name: '磁扣數', value: 2 }] }]);
  assert.equal(unit('C-1').fobs, 2);
});

test('同步銷控與復原', async () => {
  const { result } = await flow('sync_from_sales', [{}]);
  assert.equal(unit('B-1').buyerName, '李五');
  await undo('sync_from_sales', result);
  assert.equal(unit('B-1').buyerName, '李四');
});

test('自訂欄位新增、修改、刪除與欄位權限', async () => {
  const added = await flow('custom_field', [{ action: '新增', fieldName: '鑰匙', fieldType: '下拉', options: ['有', '無'] }]);
  await undo('custom_field', added.result);
  const changed = await flow('custom_field', [{ action: '修改', fieldName: '磁扣數', unit: '個' }]);
  assert.equal(get('projectFieldDefinitions/f1').unit, '個');
  await undo('custom_field', changed.result);
  assert.equal(get('projectFieldDefinitions/f1').unit, '');
  const removed = await flow('delete_custom_field', [{ fieldName: '磁扣數' }]);
  assert.equal(get('projectFieldDefinitions/f1'), undefined);
  await undo('delete_custom_field', removed.result);
  assert.ok([...store.values()].some(v => v.fieldName === '磁扣數' && v.fieldKey === 'fobs'));

  const access = await flow('column_access', [{ userName: '限制者', hidden: ['買方姓名'] }]);
  assert.deepEqual(columnAccessStore.u2.hidden, ['buyerName']);
  await undo('column_access', access.result);
  assert.deepEqual(columnAccessStore, {});
});

test('客戶回傳訊息與報告', async () => {
  const removed = await flow('customer_message', [{ unitId: 'A-1', messageId: 'm1', action: '刪除' }]);
  assert.equal(unit('A-1').customerMessages[0].isDeleted, true);
  await undo('customer_message', removed.result);
  assert.ok(!unit('A-1').customerMessages[0].isDeleted);
  for (const id of ['mark_report_downloaded', 'deprecate_report']) await flow(id, [{ unitId: 'A-1' }]);
  assert.equal(client.calls.find(c => c.name === 'deprecateInspectionReport').data.fileUrl, 'https://x.test/1');
});

test('驗屋紀錄：新增、修改、刪除、還原', async () => {
  const added = await flow('add_record', [{ unitId: 'A-1', area: '客廳', category: '泥作', subCategory: '空心' }]);
  const id = added.result.undo.ids[0];
  assert.equal(get(`inspectionRecords/${id}`).status, '待改善');
  assert.equal(get(`inspectionRecords/${id}`).inspectorPhone, 'u1');
  await undo('add_record', added.result);
  assert.equal(get(`inspectionRecords/${id}`).isDeleted, true);

  const changed = await flow('update_record', [{ unitId: 'A-1', recordId: 'r1', status: '完成' }]);
  assert.equal(get('inspectionRecords/r1').status, '完成');
  await undo('update_record', changed.result);
  assert.equal(get('inspectionRecords/r1').status, '待改善');
  await assert.rejects(prepare('update_record', [{ unitId: 'A-1', recordId: 'r1', status: '亂填' }]), /不在設定中/);
  await assert.rejects(prepare('update_record', [{ unitId: 'B-1', recordId: 'r1', status: '完成' }]), /沒有紀錄/);

  const deleted = await flow('delete_record', [{ unitId: 'A-1', recordId: 'r1' }]);
  assert.equal(get('inspectionRecords/r1').isDeleted, true);
  await undo('delete_record', deleted.result);
  assert.equal(get('inspectionRecords/r1').isDeleted, false);
  put('inspectionRecords/r1', { isDeleted: true });
  const restored = await flow('restore_record', [{ unitId: 'A-1', recordId: 'r1' }]);
  await undo('restore_record', restored.result);
  assert.equal(get('inspectionRecords/r1').isDeleted, true);
});

test('分類項目', async () => {
  const added = await flow('save_option', [{ type: '區域', name: '陽台' }]);
  await undo('save_option', added.result);
  assert.ok(![...store.values()].some(v => v.value === '陽台'));
  const renamed = await flow('save_option', [{ type: '狀態', name: '完成', newName: '已完成' }]);
  assert.equal(get('inspectionOptions/f').value, '已完成');
  await undo('save_option', renamed.result);
  assert.equal(get('inspectionOptions/f').value, '完成');
  const { preview } = await flow('delete_option', [{ type: '工程種類', name: '泥作' }]);
  assert.ok(preview.warnings.some(w => w.includes('細項')));
});

test('棟戶別新增、改名、刪除', async () => {
  const added = await flow('save_building', [{ action: '新增戶別', building: 'D', unitId: 'D-1' }, { action: '新增棟別', building: 'D' }]);
  assert.ok(get('projects/p1/buildings/D/unitId/D-1'));
  await undo('save_building', added.result);
  assert.equal(get('projects/p1/buildings/D'), undefined);
  const renamed = await flow('save_building', [{ action: '修改戶號', building: 'A', unitId: 'A-1', newName: 'A-01' }]);
  await undo('save_building', renamed.result);
  assert.equal(get('projects/p1/buildings/A/unitId/A-1').unitId, 'A-1');
  const removed = await flow('delete_building', [{ building: 'A', unitId: 'A-1' }]);
  assert.equal(get('projects/p1/buildings/A/unitId/A-1'), undefined);
  await undo('delete_building', removed.result);
  assert.ok(get('projects/p1/buildings/A/unitId/A-1'));
});

test('交屋結算設定', async () => {
  const { result } = await flow('settlement_settings', [{ payPct: 80, loanBasis: '合約銀貸' }, { periodAction: '新增', taxType: '地價稅', periodStart: '2026-01-01', periodEnd: '2026-12-31' }]);
  assert.equal(get('projects/p1').areaSettlement.payPct, 80);
  assert.equal(get('projects/p1').handoverSettlement.loan.basis, 'contract');
  assert.equal(get('projects/p1').handoverSettlement.tax.periods.length, 1);
  await undo('settlement_settings', result);
  assert.equal(get('projects/p1').handoverSettlement.tax.periods.length, 0);
  assert.equal(get('projects/p1').handoverSettlement.loan.basis, 'minApproved');
  await assert.rejects(prepare('settlement_settings', [{ payPct: 1 }], limited), /交屋結算/);
});

test('驗屋照片：新增時附照片、修改時增刪並可復原', async () => {
  const added = await flow('add_record', [{ unitId: 'A-1', area: '客廳', category: '泥作', subCategory: '空心', photos: ['img1'] }]);
  const id = added.result.undo.ids[0];
  assert.equal(get(`inspectionRecords/${id}`).photos.length, 1);
  const changed = await flow('update_record', [{ unitId: 'A-1', recordId: id, addPhotos: ['img1'], removePhotos: [1] }]);
  assert.equal(get(`inspectionRecords/${id}`).photos.length, 1);
  await undo('update_record', changed.result);
  assert.equal(get(`inspectionRecords/${id}`).photos.length, 1);
  await assert.rejects(prepare('add_record', [{ unitId: 'A-1', area: '客廳', category: '泥作', subCategory: '空心', photos: ['pdf1'] }]), /不是圖片/);
  await assert.rejects(prepare('update_record', [{ unitId: 'A-1', recordId: id, removePhotos: [3] }]), /沒有第 3 張/);
});

test('客戶回傳新增與寄送提醒', async () => {
  put('projects/p1', {
    customerMessageConfigs: [{ id: 'c1', functionName: '詢問', customFields: [{ id: 'q', label: '內容', type: 'text', required: true }] }],
    reportSettings: { uploadReminderConditions: [{ bookingType: '初驗', methods: ['自驗'] }] },
  });
  await assert.rejects(prepare('add_customer_message', [{ unitId: 'A-1' }]), /必填/);
  const before = unit('A-1').customerMessages.length;
  const added = await flow('add_customer_message', [{ unitId: 'A-1', fields: [{ name: '內容', value: '漏水' }] }]);
  assert.equal(unit('A-1').customerMessages.length, before + 1);
  await undo('add_customer_message', added.result);
  assert.equal(unit('A-1').customerMessages.length, before);
  await assert.rejects(prepare('send_upload_reminder', [{ unitId: 'A-1' }]), /沒有需要提醒/);
  store.set('appointments/ap1', { projectId, unitId: 'A-1', bookingType: '初驗', status: '已完成', inspectionMethod: '自驗', bookerEmail: 'a@b.tw', appointmentDate: '2026-05-01' });
  const { preview } = await flow('send_upload_reminder', [{ unitId: 'A-1' }]);
  assert.ok(preview.highRisk && preview.irreversible);
  assert.equal(sent.find(c => c.name === 'reminder').data.appointmentId, 'ap1');
});

test('個人欄位、欄位排序、控管表設定', async () => {
  store.set('users/u1', { name: '小明' });
  const prefs = await flow('column_prefs', [{ hide: ['備註'], pinLeft: ['買方姓名'] }]);
  assert.deepEqual(get('users/u1').preferences.householdGridColumns_p1.hidden, ['remarks']);
  await undo('column_prefs', prefs.result);
  store.set('projectFieldDefinitions/z1', { projectId, collectionName: 'households', fieldName: '甲', fieldKey: 'a', order: 8 });
  store.set('projectFieldDefinitions/z2', { projectId, collectionName: 'households', fieldName: '乙', fieldKey: 'b', order: 9 });
  const order = await flow('custom_field_order', [{ names: ['乙'] }]);
  assert.equal(get('projectFieldDefinitions/z2').order, 0);
  await undo('custom_field_order', order.result);
  put('projects/p1', { bookingMenu: [{ title: '初驗' }, { title: '交屋' }] });
  const board = await flow('handover_board', [{ colors: [{ status: '已約初驗', color: '#ff0000' }] }]);
  assert.equal(Object.keys(get('projects/p1').handoverBoard.colors).length, 1);
  await undo('handover_board', board.result);
  assert.deepEqual(get('projects/p1').handoverBoard.colors ?? {}, {});
});

test('報告模板、資料夾加註、分享連結、特殊報告', async () => {
  const changed = await flow('report_template', [{ disclaimer: '新聲明', infoFields: [{ label: '電話', enabled: false }] }]);
  assert.equal(get('projects/p1').inspectionPdfTemplate.cover.disclaimer, '新聲明');
  await undo('report_template', changed.result);
  assert.notEqual(get('projects/p1').inspectionPdfTemplate.cover.disclaimer, '新聲明');
  await flow('report_template', [{ addAttachments: ['pdf1'], attachmentsEnabled: true }]);
  await flow('report_template', [{ removeAttachments: ['A3-03.pdf'] }]);
  assert.equal(get('projects/p1').inspectionPdfTemplate.emailAttachments.files.length, 0);

  put('projects/p1', { reportSettings: { reportDataFolderUrl: 'https://drive.google.com/drive/folders/abcdefghijklmnopqrstuvwxyz123' } });
  await flow('annotate_report_folder', [{ folderName: 'A-1', mark: '已下載' }]);
  assert.equal(sent.find(c => c.name === 'driveTask').data.items[0].id, 'folder1');
  const link = await flow('share_link', [{ unitId: 'A-1' }]);
  assert.match(link.result.applied[0], /https:\/\/share\/x/);
  await assert.rejects(prepare('upload_special_report', [{ file: 'pdf1', email: 'a@b.tw' }]), /沒有設定/);
  await flow('upload_special_report', [{ file: 'pdf1', email: 'a@b.tw' }], { ...base, projectId: 'fuyu61' });
  assert.equal(sent.find(c => c.name === 'special').data.files[0].name, 'A3-03.pdf');
});
