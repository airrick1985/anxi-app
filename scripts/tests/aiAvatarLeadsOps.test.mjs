// AI 助理：客資與賞屋操作的 prepare → execute → undo（假 Firestore＋假 Cloud Functions）
import test from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from './helpers/loadClientModule.mjs';

const P = 'p1';
const counter = { key: 'c1', name: '櫃台', roles: [] };
const sales = { key: 's1', name: '阿一', roles: [] };
const admin = { key: 'a1', name: '系管', roles: ['系統管理員'] };
const ctx = (items, user = counter) => ({ items, projectId: P, projectName: '測試一', user });

async function setup() {
  let client;
  const get = path => client.store.get(path);
  const patch = (path, data) => client.store.set(path, { ...get(path), ...data });
  let seq = 0;
  const customerApi = ({ action, data }) => {
    if (action === 'fetchCustomerSettings') return get('customerFieldSettings/p1') || {};
    if (action === 'saveCustomerSettings') {
      // 後端 set(merge: true)
      const deep = (a, b) => Object.fromEntries([...new Set([...Object.keys(a || {}), ...Object.keys(b)])].map(k => [k, !(k in b) ? a[k] : b[k] && b[k].constructor === Object ? deep(a?.[k], b[k]) : b[k]]));
      client.store.set('customerFieldSettings/p1', deep(get('customerFieldSettings/p1'), data.settingsData));
      return { status: 'success' };
    }
    if (action === 'batchImportCustomers') {
      for (const { docId, ...doc } of data.customers) client.store.set(`vipGuests/${docId}`, { ...get(`vipGuests/${docId}`), ...doc, updatedAt: client.db.now() });
      return { success: true, count: data.customers.length };
    }
    if (action === 'updateLinkedProjects') {
      patch(`vipGuests/${data.docId}`, { projectId: data.newMainProjectId || data.projectId, linkedProjectIds: data.linkedProjectIds.filter(x => x !== data.newMainProjectId) });
      return { status: 'success', mergedDocs: [] };
    }
    const path = `vipGuests/${data.docId}`;
    const g = get(path);
    if (action === 'addInteractionLog') patch(path, { interactionLogs: [...(g.interactionLogs || []), { logId: `n${++seq}`, ...data.logData, recorderName: data.operatorName }] });
    if (action === 'updateInteractionLog') patch(path, { interactionLogs: g.interactionLogs.map(l => (l.logId === data.logId ? { ...l, ...data.logPayload, recorderName: data.operatorName } : l)) });
    if (action === 'deleteInteractionLog') patch(path, { interactionLogs: g.interactionLogs.filter(l => l.logId !== data.logId) });
    if (action === 'softDeleteCustomer') patch(path, { deletedSales: [...(g.deletedSales || []), data.salesName] });
    if (action === 'restoreCustomer') patch(path, { deletedSales: (g.deletedSales || []).filter(n => n !== data.salesName) });
    if (action === 'hardDeleteCustomer') client.store.delete(path);
    if (action === 'arbitrateVipGuestSales') {
      const name = get(`users/${data.targetSalesPhone}`).name;
      const all = [...new Set([...g.submissions.map(s => s['銷售人員']), g.latestSalesName])];
      patch(path, { latestSalesName: name, latestSalesPhone: data.targetSalesPhone, deletedSales: all.filter(n => n !== name) });
    }
    return { status: 'success' };
  };
  client = createClient({
    'users/c1': { name: '櫃台' }, 'users/s1': { name: '阿一' }, 'users/s2': { name: '阿二' },
    'userPermissions/c1': { permissions: { p1: { systems: ['客資系統-櫃台', '銷控系統'] }, p2: { projectName: '二案', systems: ['客資系統-櫃台'] } } },
    'userPermissions/a1': { permissions: {} },
    'projects/p1': { name: '測試一' },
    'userPermissions/s1': { permissions: { p1: { systems: ['客資系統-銷售'] } } },
    'userPermissions/s2': { permissions: { p1: { systems: ['客資系統-銷售'] } } },
    'leads/l1': { projectId: P, name: '甲', phone: '0922000001', assignedTo: 's1', assignedName: '阿一', isDeleted: false, status: '' },
    'leads/l2': { projectId: P, name: '乙', phone: '0922000002', assignedTo: 's2', assignedName: '阿二', isDeleted: false, status: '' },
    'vipGuests/g1': {
      projectId: P, allProjectIds: [P], phone: '0911000001', latestName: '王一', latestSalesName: '阿一', latestSalesPhone: 's1', profile: { 性別: '男' },
      submissions: [{ 銷售人員: '阿一', 銷售人員電話: 's1' }],
      interactionLogs: [{ logId: 'L1', date: '2026-12-10', content: '看屋', recorderName: '阿二', tags: {} }],
    },
    'customFormTemplates/f1': { projectId: P, formName: '客變調查', isActive: true, fields: [{ id: 'q1', label: '是否客變', type: 'text' }] },
    'customFormSubmissions/x1': { projectId: P, formId: 'f1', unitId: 'A-1', data: { q1: '是' }, readableSnapshot: { 是否客變: '是' }, snapshotAvailable: true },
    'projectSettings/p1': { statusOptions: ['不考慮', '未接'] },
  }, {
    customerApi,
    listGoogleSheets: () => ({ spreadsheetId: 'sheet1', title: '表', sheetNames: ['名單'] }),
    syncBoundSheetNow: () => ({ count: 2 }),
    syncCustomFormSubmissionsToSheet: () => ({ status: 'success' }),
    handleAttachmentUpload: () => ({ status: 'success', url: 'https://x/new.png', path: 'new.png' }),
    handleAttachmentDelete: () => ({ status: 'success' }),
    updateCustomerProfile: ({ docId, profileData }) => {
      const g = get(`vipGuests/${docId}`);
      const profile = { ...g.profile };
      for (const [k, v] of Object.entries(profileData)) if (k.startsWith('profile.')) profile[k.slice(8)] = v;
      patch(`vipGuests/${docId}`, { profile, latestName: profileData.latestName });
      return { status: 'success' };
    },
    customerSheetApi: ({ data }) => {
      const docId = `${data.projectId}_${data.formData['電話']}`;
      client.store.set(`vipGuests/${docId}`, { projectId: P, allProjectIds: [P], latestName: data.formData['姓名'], submissions: [data.formData] });
      return { status: 'success', docId };
    },
    checkLeadDuplicates: ({ phones }) => ({ results: Object.fromEntries(phones.map(p => [p, { type: 'none', data: null }])) }),
    batchImportLeadsV2: ({ leads }) => ({
      results: leads.map((l, index) => {
        const id = l.duplicateAction === 'overwrite' ? l.overwriteLeadId : `new${++seq}`;
        if (l.duplicateAction === 'overwrite') patch(`leads/${id}`, Object.fromEntries(['name', 'source'].filter(k => l[k]).map(k => [k, l[k]])));
        else client.store.set(`leads/${id}`, { projectId: P, name: l.name, phone: l.phone, assignedTo: l.assignedTo, isDeleted: false, status: '' });
        return { index, action: l.duplicateAction === 'overwrite' ? 'overwritten' : 'created', leadId: id };
      }),
    }),
    reassignLeads: ({ leadIds, salesId }) => {
      leadIds.forEach(id => patch(`leads/${id}`, { assignedTo: salesId, assignedName: get(`users/${salesId}`).name }));
      return { updated: leadIds.length, failed: [] };
    },
  });
  const ops = (await client.load('src/aiAvatar/operations/leads.js')).default;
  client.activate();
  /** prepare → execute，回傳 { card, result, undo() } */
  const loadFile = async () => ({ type: 'image/png', name: 'cover.png' });
  const run = async (id, items, user = counter) => {
    const context = { ...ctx(items, user), loadFile };
    const card = await ops[id].prepare(context);
    const rows = card.rows.filter(r => !r.blocked);
    const result = await ops[id].execute({ ...context, rows });
    return { card, rows, result, undo: () => ops[id].undo({ ...context, undo: result.undo }) };
  };
  return { client, ops, run, get, patch };
}

test('新增名單：匯入、覆蓋、缺銷售擋下、復原', { timeout: 60000 }, async () => {
  const { run, get } = await setup();
  const r = await run('leads.add_leads', [
    { phone: '933-000-003', name: '丙', salesName: '阿二' },
    { phone: '0922000001', name: '甲改', duplicateAction: '覆蓋原名單' },
    { phone: '0944000004', name: '丁' },
    { phone: '0922000002', name: '乙' },
  ]);
  assert.deepEqual(r.card.rows.map(x => !!x.blocked), [false, false, true, true]);
  assert.equal(r.card.highRisk, false);
  assert.deepEqual(r.result.failed, []);
  assert.equal(get('leads/l1').name, '甲改');
  const created = r.result.undo.created[0].id;
  assert.equal(get(`leads/${created}`).phone, '0933000003');
  assert.equal((await r.undo()).ok, true);
  assert.equal(get(`leads/${created}`).isDeleted, true);
  assert.equal(get('leads/l1').name, '甲');
});

test('改派：呼叫 reassignLeads、資料已變動不覆蓋、復原', { timeout: 60000 }, async () => {
  const { run, ops, get, patch, client } = await setup();
  const r = await run('leads.reassign', [{ lead: 'l1', salesName: '阿二' }]);
  assert.equal(get('leads/l1').assignedTo, 's2');
  assert.equal((await r.undo()).ok, true);
  assert.equal(get('leads/l1').assignedTo, 's1');
  const card = await ops['leads.reassign'].prepare(ctx([{ lead: 'l1', salesName: '阿二' }]));
  patch('leads/l1', { assignedTo: 'c1' });
  const calls = client.calls.length;
  const stale = await ops['leads.reassign'].execute({ ...ctx([]), rows: card.rows });
  assert.equal(stale.failed.length, 1);
  assert.equal(client.calls.length, calls);
  await assert.rejects(ops['leads.reassign'].prepare(ctx([{ lead: 'l1', salesName: '阿二' }], sales)), /櫃台/);
});

test('回報：寫名單與紀錄、復原；銷售不能回報別人的', { timeout: 60000 }, async () => {
  const { run, ops, get, client } = await setup();
  const r = await run('leads.report', [{ lead: 'l1', status: '未接', note: '晚點再打' }], sales);
  assert.equal(get('leads/l1').status, '未接');
  assert.equal(get('leads/l1').reason, '未接電話');
  const logs = () => [...client.store.keys()].filter(k => k.startsWith('leads/l1/contactLogs/'));
  assert.equal(logs().length, 1);
  assert.equal((await r.undo()).ok, true);
  assert.equal(get('leads/l1').status, '');
  assert.ok(!('lastReport' in get('leads/l1')));
  assert.equal(logs().length, 0);
  await assert.rejects(ops['leads.report'].prepare(ctx([{ lead: 'l2', status: '未接' }], sales)), /找不到/);
  await assert.rejects(ops['leads.report'].prepare(ctx([{ lead: 'l1', status: '不考慮' }], sales)), /原因/);
});

test('修改名單姓名：銷售改自己的、櫃台改全案、別人的擋下、復原', { timeout: 60000 }, async () => {
  const { run, ops, get, patch } = await setup();
  const r = await run('leads.rename_lead', [{ lead: 'l1', name: ' 甲先生 ' }], sales);
  assert.deepEqual(r.result.failed, []);
  assert.equal(get('leads/l1').name, '甲先生');
  assert.equal(get('leads/l1').nameLog[0].from, '甲');
  assert.equal((await r.undo()).ok, true);
  assert.equal(get('leads/l1').name, '甲');
  await assert.rejects(ops['leads.rename_lead'].prepare(ctx([{ lead: 'l2', name: '乙先生' }], sales)), /找不到/);
  await run('leads.rename_lead', [{ lead: 'l2', name: '乙先生' }]);
  assert.equal(get('leads/l2').name, '乙先生');
  // 預覽後被改派：不寫入
  const card = await ops['leads.rename_lead'].prepare(ctx([{ lead: 'l1', name: '丙' }], sales));
  patch('leads/l1', { assignedTo: 's2' });
  const late = await ops['leads.rename_lead'].execute({ ...ctx([], sales), rows: card.rows });
  assert.match(late.failed[0], /權限/);
  assert.equal(get('leads/l1').name, '甲');
});

test('回收站與名單設定', { timeout: 60000 }, async () => {
  const { run, get } = await setup();
  const del = await run('leads.trash_lead', [{ lead: 'l1' }]);
  assert.equal(get('leads/l1').isDeleted, true);
  assert.equal((await del.undo()).ok, true);
  assert.equal(get('leads/l1').isDeleted, false);
  await run('leads.trash_lead', [{ lead: 'l1' }]);
  const back = await run('leads.restore_lead', [{ lead: 'l1' }]);
  assert.equal(get('leads/l1').isDeleted, false);
  assert.equal((await back.undo()).ok, true);
  const s = await run('leads.update_lead_settings', [{ isRemindEnabled: true, notifyRecipients: '阿一、阿二' }]);
  assert.deepEqual(get('projectSettings/p1').notifyRecipients, ['s1', 's2']);
  assert.equal((await s.undo()).ok, true);
  assert.deepEqual(get('projectSettings/p1').notifyRecipients, []);
  assert.equal(get('projectSettings/p1').isRemindEnabled, false);
});

test('客戶：新增、基本資料、刪除復原、歸屬', { timeout: 60000 }, async () => {
  const { run, ops, get, patch } = await setup();
  const add = await run('leads.add_customer', [{ name: '新客', phone: '0955000005', salesName: '阿一' }]);
  assert.ok(get('vipGuests/p1_0955000005'));
  assert.equal((await add.undo()).ok, true);
  assert.equal(get('vipGuests/p1_0955000005'), undefined);
  await assert.rejects(ops['leads.add_customer'].prepare(ctx([{ name: 'x', phone: '09', salesName: '阿二' }], sales)), /自己/);

  const up = await run('leads.update_customer', [{ customer: '王一', gender: '女', city: '台中市' }], sales);
  assert.equal(get('vipGuests/g1').profile['性別'], '女');
  assert.equal((await up.undo()).ok, true);
  assert.equal(get('vipGuests/g1').profile['性別'], '男');
  const card = await ops['leads.update_customer'].prepare(ctx([{ customer: 'g1', gender: '女' }]));
  patch('vipGuests/g1', { profile: { 性別: '其他' } });
  assert.equal((await ops['leads.update_customer'].execute({ ...ctx([]), rows: card.rows })).failed.length, 1);
  assert.equal(get('vipGuests/g1').profile['性別'], '其他');

  const hide = await run('leads.hide_customer', [{ customer: 'g1' }]);
  assert.deepEqual(get('vipGuests/g1').deletedSales, ['阿一']);
  assert.equal((await hide.undo()).ok, true);
  assert.deepEqual(get('vipGuests/g1').deletedSales, []);
  await run('leads.hide_customer', [{ customer: 'g1' }]);
  const show = await run('leads.restore_customer', [{ customer: 'g1' }]);
  assert.deepEqual(get('vipGuests/g1').deletedSales, []);
  assert.equal((await show.undo()).ok, true);
  patch('vipGuests/g1', { deletedSales: [] });

  const arb = await run('leads.arbitrate_customer', [{ customer: 'g1', salesName: '阿二' }]);
  assert.equal(get('vipGuests/g1').latestSalesPhone, 's2');
  assert.equal((await arb.undo()).ok, true);
  assert.equal(get('vipGuests/g1').latestSalesName, '阿一');
  assert.deepEqual(get('vipGuests/g1').deletedSales, []);
});

test('洽談紀錄：新增、修改、刪除；非本人不可改', { timeout: 60000 }, async () => {
  const { run, ops, get } = await setup();
  const add = await run('leads.add_log', [{ customer: 'g1', content: '電話追蹤' }], sales);
  assert.equal(get('vipGuests/g1').interactionLogs.length, 2);
  assert.equal((await add.undo()).ok, true);
  assert.equal(get('vipGuests/g1').interactionLogs.length, 1);
  await assert.rejects(ops['leads.update_log'].prepare(ctx([{ customer: 'g1', logId: 'L1', content: 'x' }], sales)), /自己/);
  const up = await run('leads.update_log', [{ customer: 'g1', logId: 'L1', content: '改過' }]);
  assert.equal(get('vipGuests/g1').interactionLogs[0].content, '改過');
  assert.equal((await up.undo()).ok, true);
  assert.equal(get('vipGuests/g1').interactionLogs[0].content, '看屋');
  assert.equal(get('vipGuests/g1').interactionLogs[0].recorderName, '阿二');
  const del = await run('leads.delete_log', [{ customer: 'g1', logId: 'L1' }]);
  assert.equal(del.card.irreversible, true);
  assert.equal(get('vipGuests/g1').interactionLogs.length, 0);
});

test('賞屋預約：新增同步名單、改期、取消、復原', { timeout: 60000 }, async () => {
  const { run, ops, get, client } = await setup();
  const add = await run('leads.add_reservation', [{ customerName: '甲', customerPhone: '0922000001', time: '2027-01-05 14:00' }], sales);
  assert.deepEqual(add.result.failed, []);
  const id = add.result.undo.ids[0].id;
  assert.equal(get(`viewing_reservations/${id}`).salesId, 's1');
  assert.equal(get('leads/l1').status, '已約賞屋');
  await assert.rejects(ops['leads.add_reservation'].prepare(ctx([{ customerName: '甲', customerPhone: '0922000001', time: '2027-01-06 10:00' }])), /已有預約/);
  await assert.rejects(ops['leads.add_reservation'].prepare(ctx([{ customerName: '乙', customerPhone: '0922000002', time: '2027-01-06 10:00' }], sales)), /客戶/);

  const up = await run('leads.update_reservation', [{ reservationId: id, time: '2027-01-07 10:00', salesName: '阿二' }]);
  assert.equal(up.card.highRisk, true);
  assert.equal(get(`viewing_reservations/${id}`).salesName, '阿二');
  assert.equal((await up.undo()).ok, true);
  assert.equal(get(`viewing_reservations/${id}`).salesName, '阿一');

  assert.equal((await add.undo()).ok, true);
  assert.equal(get(`viewing_reservations/${id}`).status, 'deleted');

  const second = await run('leads.add_reservation', [{ customerName: '丙', customerPhone: '0966000006', time: '2027-01-08 10:00', salesName: '阿二' }]);
  assert.ok([...client.store.values()].some(v => v.phone === '0966000006' && v.source === '賞屋預約'), '全新客戶自動建名單');
  const cancel = await run('leads.cancel_reservation', [{ reservationId: second.result.undo.ids[0].id }]);
  assert.equal(cancel.card.irreversible, true);
  assert.equal(get(`viewing_reservations/${second.result.undo.ids[0].id}`).status, 'deleted');
});

test('表單回覆刪除／還原與填寫連結', { timeout: 60000 }, async () => {
  const { run, get, client } = await setup();
  const del = await run('leads.delete_form_response', [{ responseId: 'x1' }]);
  assert.equal(get('customFormSubmissions/x1').isDeleted, true);
  assert.equal((await del.undo()).ok, true);
  assert.equal(get('customFormSubmissions/x1').isDeleted, false);
  await run('leads.delete_form_response', [{ responseId: 'x1' }]);
  const back = await run('leads.restore_form_response', [{ responseId: 'x1' }]);
  assert.equal(get('customFormSubmissions/x1').isDeleted, false);
  assert.equal((await back.undo()).ok, true);
  const link = await run('leads.create_form_link', [{ formName: '客變調查', unitId: 'A-1', expireDays: 3 }]);
  assert.match(link.result.applied[0], /#\/s\//);
  assert.ok([...client.store.keys()].some(k => k.startsWith('formShareLinks/')));
});

test('永久刪除：名單、客戶、表單回覆', { timeout: 60000 }, async () => {
  const { run, ops, get, patch } = await setup();
  await assert.rejects(ops['leads.purge_lead'].prepare(ctx([{ lead: 'l1' }])), /找不到/);
  patch('leads/l1', { isDeleted: true });
  await assert.rejects(ops['leads.purge_lead'].prepare(ctx([{ lead: 'l1' }], sales)), /櫃台/);
  assert.equal((await run('leads.purge_lead', [{ lead: 'l1' }])).card.irreversible, true);
  assert.equal(get('leads/l1'), undefined);
  assert.ok((await ops['leads.purge_customer'].prepare(ctx([{ customer: 'g1' }]))).rows[0].blocked);
  patch('vipGuests/g1', { deletedSales: ['阿一'] });
  await run('leads.purge_customer', [{ customer: 'g1' }]);
  assert.equal(get('vipGuests/g1'), undefined);
  await assert.rejects(ops['leads.purge_form_response'].prepare(ctx([{ responseId: 'x1' }])), /刪除紀錄/);
  patch('customFormSubmissions/x1', { isDeleted: true });
  await run('leads.purge_form_response', [{ responseId: 'x1' }]);
  assert.equal(get('customFormSubmissions/x1'), undefined);
});

test('客戶批次匯入：重複預設保留、覆蓋、復原新增', { timeout: 60000 }, async () => {
  const { run, ops, get } = await setup();
  await assert.rejects(ops['leads.import_customers'].prepare(ctx([{ phone: '1' }])), /系統管理員/);
  const r = await run('leads.import_customers', [
    { phone: '0977000007', name: '匯入一', salesName: '阿一', rating: 'A意願高', rooms: '3房,4房', linkedProjects: 'p2' },
    { phone: '0911000001', name: '舊客' },
  ], admin);
  assert.deepEqual(r.card.rows.map(x => !!x.blocked), [false, true]);
  const doc = get('vipGuests/p1_0977000007');
  assert.equal(doc.latestSalesPhone, 's1');
  assert.deepEqual(doc.profile['房型需求'], ['3房', '4房']);
  assert.deepEqual(doc.allProjectIds, ['p1', 'p2']);
  assert.equal(doc.interactionLogs[0].tags.rating, 'A意願高');
  assert.equal((await r.undo()).ok, true);
  assert.equal(get('vipGuests/p1_0977000007'), undefined);
  const over = await ops['leads.import_customers'].prepare(ctx([{ phone: '0911000001', name: '舊客', duplicateAction: '覆蓋' }], admin));
  assert.equal(over.irreversible, true);
});

test('歷史名單欄位與他案查重', { timeout: 60000 }, async () => {
  const { run, ops, get, client } = await setup();
  const r = await run('leads.add_leads', [{ phone: '0988000008', name: '歷史', salesName: '阿一', historyStatus: '不考慮', reason: '總價', lastReportedAt: '2026-1-5' }]);
  const call = client.calls.find(c => c.name === 'batchImportLeadsV2').data.leads[0];
  assert.deepEqual([call.status, call.reason, call.lastReportedAt], ['不考慮', '總價', '2026/01/05']);
  assert.deepEqual(client.calls.find(c => c.name === 'checkLeadDuplicates').data.crossProjectIds, ['p2']);
  assert.equal((await r.undo()).ok, true);
  assert.ok(get(`leads/${r.result.undo.created[0].id}`).isDeleted);
  await assert.rejects(ops['leads.add_leads'].prepare(ctx([{ phone: '0988000009', salesName: '阿一', historyStatus: '亂寫' }])), /合法選項/);
});

test('建案歸屬、隱藏銷售、預約提醒', { timeout: 60000 }, async () => {
  const { run, ops, get, patch } = await setup();
  const up = await run('leads.update_projects', [{ customer: 'g1', linkedProjects: '二案' }]);
  assert.deepEqual(get('vipGuests/g1').linkedProjectIds, ['p2']);
  assert.equal((await up.undo()).ok, true);
  assert.deepEqual(get('vipGuests/g1').linkedProjectIds, []);
  await assert.rejects(ops['leads.update_projects'].prepare(ctx([{ customer: 'g1', linkedProjects: '二案' }], sales)), /權限/);

  const hide = await run('leads.viewing_hidden_sales', [{ hidden: '阿二' }]);
  assert.deepEqual(get('projects/p1').viewingSettings.hiddenSalesIds, ['s2']);
  assert.equal((await hide.undo()).ok, true);
  assert.deepEqual(get('projects/p1').viewingSettings.hiddenSalesIds, []);

  patch('viewing_reservations/r9', {});
  patch('viewing_reservations/r9', { projectId: P, status: 'active', customerName: '甲', customerPhone: '0922000001', lineReminder: { enabled: false, offsets: [30] } });
  const rem = await run('leads.set_reminder', [{ reservationId: 'r9', offsets: '60、1440' }]);
  assert.deepEqual(get('viewing_reservations/r9').lineReminder, { enabled: true, offsets: [1440, 60] });
  assert.equal((await rem.undo()).ok, true);
  assert.deepEqual(get('viewing_reservations/r9').lineReminder, { enabled: false, offsets: [30] });
});

test('表單設定、回覆內容、名單狀態顏色', { timeout: 60000 }, async () => {
  const { run, get } = await setup();
  const form = await run('leads.update_form', [{ formName: '客變調查', newTitle: '客變', isActive: false }]);
  assert.equal(get('customFormTemplates/f1').isActive, false);
  assert.equal((await form.undo()).ok, true);
  assert.equal(get('customFormTemplates/f1').isActive, true);

  const res = await run('leads.update_form_response', [{ responseId: 'x1', values: [{ field: '是否客變', value: '否' }] }]);
  assert.equal(get('customFormSubmissions/x1').data.q1, '否');
  assert.equal(get('customFormSubmissions/x1').readableSnapshot['是否客變'], '否');
  assert.equal((await res.undo()).ok, true);
  assert.equal(get('customFormSubmissions/x1').data.q1, '是');

  const color = await run('leads.update_lead_settings', [{ statusColors: '未接=#123456' }]);
  assert.deepEqual(get('projectSettings/p1').statusColors, { 未接: '#123456' });
  assert.equal((await color.undo()).ok, true);
  assert.deepEqual(get('projectSettings/p1').statusColors, {});
});

test('客資系統設定與 Google Sheet 同步', { timeout: 60000 }, async () => {
  const { run, ops, get, client } = await setup();
  globalThis.FileReader = class { readAsDataURL() { this.result = 'data:,eA=='; queueMicrotask(() => this.onload()); } };
  const crm = await run('leads.update_crm_settings', [
    { section: '洽談紀錄欄位', fieldName: '等級研判', options: 'A、B' },
    { section: '重複提醒', counterLine: true },
  ], admin);
  assert.deepEqual(crm.result.failed, []);
  assert.deepEqual(get('customerFieldSettings/p1').fields.rating.options, ['A', 'B']);
  assert.equal(get('customerFieldSettings/p1').reminderSettings.counterDuplicate.lineNotify, true);
  assert.equal((await crm.undo()).ok, true);
  assert.equal(get('customerFieldSettings/p1').fields.rating.options.length, 4);
  const cover = await run('leads.update_crm_settings', [{ section: '貴賓表單', coverImage: 'att1' }], admin);
  assert.equal(cover.card.irreversible, true);
  assert.equal(get('customerFieldSettings/p1').vipFormConfig.coverImage.url, 'https://x/new.png');

  const sync = await run('leads.sheet_sync', [{ target: '聯絡名單', url: 'https://docs.google.com/spreadsheets/d/sheet1/edit', syncNow: false }]);
  assert.equal(get('projects/p1').leadsSheetId, 'sheet1');
  assert.equal((await sync.undo()).ok, true);
  assert.equal(get('projects/p1').leadsSheetId, '');
  const now = await run('leads.sheet_sync', [{ target: '客戶資料', url: 'sheet1' }]);
  assert.equal(now.card.irreversible, true);
  assert.ok(client.calls.some(c => c.name === 'syncBoundSheetNow'));
  await run('leads.sheet_sync', [{ target: '表單回覆', formName: '客變調查', url: 'sheet1' }]);
  assert.ok(client.calls.some(c => c.name === 'syncCustomFormSubmissionsToSheet'));
  await assert.rejects(ops['leads.sheet_sync'].prepare(ctx([{ target: '客戶資料', url: 'x' }], sales)), /櫃台/);
});
