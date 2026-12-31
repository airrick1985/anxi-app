const test = require('node:test');
const assert = require('node:assert/strict');
const { canReportLead, createLeadReportHandler } = require('../leadReportAccess.cjs');
class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
const lead = { projectId: 'p', assignedTo: 'staff-doc', name: '測試客戶', phone: '0911111111' };
const perms = { p: { systems: ['客資系統-銷售'] } };
test('名單權限：銷售限本人、櫃台限建案、管理員可用、已刪除與停用拒絕', () => {
  assert.equal(canReportLead('staff-doc', {}, perms, lead), true);
  assert.equal(canReportLead('other', {}, perms, lead), false);
  assert.equal(canReportLead('staff-doc', {}, {}, lead), false);
  assert.equal(canReportLead('other', {}, { p: { systems: ['客資系統-櫃台'] } }, lead), true);
  assert.equal(canReportLead('other', {}, { q: { systems: ['客資系統-櫃台'] } }, lead), false);
  assert.equal(canReportLead('admin', { roles: ['系統管理員'] }, {}, lead), true);
  assert.equal(canReportLead('staff-doc', {}, perms, { ...lead, isDeleted: true }), false);
  assert.equal(canReportLead('staff-doc', { disabled: true }, perms, lead), false);
});
function setup({ channel = '2008257338', bound = true, reassigned = false, failLogs = false, extra = [], permissions = perms } = {}) {
  const records = new Map([
    ['leads/lead', { ...lead }],
    ['users/staff-doc', { name: '測試員工', phone: 'different-phone', lineId: 'Uverified' }],
    ['userPermissions/staff-doc', { permissions }],
    ...extra,
  ]);
  const ref = path => ({ path, get: async () => snap(path), collection: name => collection(`${path}/${name}`) });
  const snap = path => ({ id: path.split('/').at(-1), ref: ref(path), exists: records.has(path), data: () => records.get(path) });
  const collection = path => ({
    doc: id => ref(`${path}/${id}`), where() { return this; }, orderBy() { return this; }, limit() { return this; },
    get: async () => {
      if (path === 'users') return { size: bound ? 1 : 0, docs: bound ? [snap('users/staff-doc')] : [] };
      if (failLogs && path.endsWith('contactLogs')) throw new Error('offline');
      if (path === 'leads') return { docs: [...records.keys()].filter(key => /^leads\/[^/]+$/.test(key)).map(snap) };
      return { docs: [] };
    },
  });
  const calls = [];
  const handler = createLeadReportHandler({
    HttpsError, FieldValue: { serverTimestamp: () => 'server-time', arrayUnion: (...items) => items },
    axios: { get: async (url, options) => {
      calls.push({ url, options });
      return { data: url.includes('verify') ? { client_id: channel, expires_in: 3600 } : { userId: 'Uverified' } };
    } },
    db: { collection, runTransaction: async callback => {
      if (reassigned) records.set('leads/lead', { ...lead, assignedTo: 'other' });
      await callback({ get: async ref => snap(ref.path),
        update: (ref, data) => records.set(ref.path, { ...records.get(ref.path), ...data }),
        set: (ref, data) => records.set(ref.path, data) });
    } },
  });
  return { handler, records, calls };
}
const request = { leadId: 'lead', accessToken: 'test-token', lineId: 'Uspoofed' };
test('驗證 channel 後才取得真實 LINE 身分；以 user document ID 查權限', async () => {
  const { handler, calls } = setup();
  const result = await handler({ data: request });
  assert.equal(result.user.key, 'staff-doc');
  assert.equal(result.lead.name, '測試客戶');
  assert.equal(calls[1].options.headers.Authorization, 'Bearer test-token');
});
test('錯誤 channel 與未綁定帳號不得讀名單', async () => {
  const wrong = setup({ channel: 'other' });
  await assert.rejects(wrong.handler({ data: request }), { code: 'unauthenticated' });
  assert.equal(wrong.calls.length, 1);
  await assert.rejects(setup({ bound: false }).handler({ data: request }), { code: 'permission-denied' });
});
test('次要資訊失敗不會讓已通過驗證的回報表單卡住', async () => {
  const result = await setup({ failLogs: true }).handler({ data: request });
  assert.equal(result.detailsIncomplete, true);
  assert.equal(result.lead.id, 'lead');
});
const submit = { ...request, action: 'submit', requestId: 'test-request-id-1234', report: { status: '未接', reason: '未接電話', note: '稍後再聯繫' } };
test('回報與名單狀態一起寫入，重送相同 requestId 不重複建日誌', async () => {
  const { handler, records } = setup();
  await handler({ data: submit });
  await handler({ data: submit });
  assert.equal([...records.keys()].filter(key => key.includes('contactLogs')).length, 1);
  assert.equal(records.get('leads/lead').status, '未接');
  assert.equal(records.get('leads/lead/contactLogs/test-request-id-1234').createdByKey, 'staff-doc');
});
test('開頁後名單被轉交，送出時必須拒絕且不能寫入', async () => {
  const { handler, records } = setup({ reassigned: true });
  await assert.rejects(handler({ data: submit }), { code: 'permission-denied' });
  assert.equal(records.has('leads/lead/contactLogs/test-request-id-1234'), false);
});

const rename = { ...request, action: 'rename', name: '  王小明 ' };
test('修改姓名：去除前後空白、留修改紀錄，不動回報狀態與日誌', async () => {
  const { handler, records } = setup();
  assert.deepEqual(await handler({ data: rename }), { status: 'renamed', name: '王小明' });
  const saved = records.get('leads/lead');
  assert.equal(saved.name, '王小明');
  assert.equal(saved.lastModifiedBy, '測試員工');
  assert.equal(saved.status, undefined);
  assert.deepEqual({ ...saved.nameLog[0], at: null }, { from: '測試客戶', to: '王小明', byKey: 'staff-doc', byName: '測試員工', at: null });
  assert.equal([...records.keys()].some(key => key.includes('contactLogs')), false);
});
test('修改姓名：空白、過長、非文字拒絕；已改派或無權限不能寫入', async () => {
  for (const name of ['  ', 'x'.repeat(51), undefined, { a: 1 }]) {
    const { handler, records } = setup();
    await assert.rejects(handler({ data: { ...rename, name } }), { code: 'invalid-argument' });
    assert.equal(records.get('leads/lead').name, '測試客戶');
  }
  const moved = setup({ reassigned: true });
  await assert.rejects(moved.handler({ data: rename }), { code: 'permission-denied' });
  assert.equal(moved.records.get('leads/lead').name, '測試客戶');
  await assert.rejects(setup({ permissions: {} }).handler({ data: rename }), { code: 'permission-denied' });
});

const linkedPerms = { p: { systems: ['客資系統-銷售'], projectName: 'A建案' }, q: { systems: ['客資系統-銷售'], projectName: 'B建案' } };
const linkedSetup = (overrides = {}) => setup({
  permissions: linkedPerms,
  extra: [
    ['leads/b', { ...lead, projectId: 'q', source: 'FB' }],
    ['leads/other-sales', { ...lead, projectId: 'q', assignedTo: 'other' }],
    ['leads/deleted', { ...lead, projectId: 'q', isDeleted: true }],
    ['leads/other-phone', { ...lead, projectId: 'q', phone: '0922222222' }],
    ['projectSettings/q', { statusOptions: ['未接', '已約賞屋'] }],
  ],
  ...overrides,
});
test('同客戶名單：只列同電話、同銷售、未刪除且有權限的名單，附該建案狀態選項', async () => {
  const result = await linkedSetup().handler({ data: request });
  assert.deepEqual(result.linked.map(item => item.id), ['b']);
  assert.equal(result.linked[0].projectName, 'B建案');
  assert.deepEqual(result.linked[0].statusOptions, ['未接', '已約賞屋']);
  const noPerm = await linkedSetup({ permissions: { p: linkedPerms.p } }).handler({ data: request });
  assert.deepEqual(noPerm.linked, []);
});
test('同步回報：勾選的同客戶名單寫入相同結果與同一組 syncGroupId，非同客戶的拒絕寫入', async () => {
  const { handler, records } = linkedSetup();
  const result = await handler({ data: { ...submit, syncLeadIds: ['b', 'other-sales'] } });
  assert.deepEqual(result.synced, ['b']);
  assert.deepEqual(result.skipped, ['other-sales']);
  assert.equal(records.get('leads/b').status, '未接');
  assert.equal(records.get('leads/b').lastReport.note, '稍後再聯繫');
  assert.equal(records.get('leads/other-sales').status, undefined);
  const mainLog = records.get('leads/lead/contactLogs/test-request-id-1234');
  const syncedLog = records.get('leads/b/contactLogs/test-request-id-1234');
  assert.equal(mainLog.syncGroupId, 'test-request-id-1234');
  assert.equal(mainLog.projectId, 'p');
  assert.equal(syncedLog.syncGroupId, 'test-request-id-1234');
  assert.equal(syncedLog.syncedFromProjectName, 'A建案');
  assert.equal(syncedLog.projectId, 'q');
});
test('同步回報：他案沒有此狀態選項時不寫入', async () => {
  const { handler, records } = linkedSetup();
  const result = await handler({ data: { ...submit, report: { ...submit.report, status: '不考慮', reason: '總價太高' }, syncLeadIds: ['b'] } });
  assert.deepEqual(result.skipped, ['b']);
  assert.equal(records.get('leads/b').status, undefined);
  assert.equal(records.get('leads/lead/contactLogs/test-request-id-1234').syncGroupId, undefined);
});
test('修改姓名只改這一筆，同客戶名單不變', async () => {
  const { handler, records } = linkedSetup();
  await handler({ data: rename });
  assert.equal(records.get('leads/lead').name, '王小明');
  assert.equal(records.get('leads/b').name, '測試客戶');
});
test('同步名單參數格式錯誤時拒絕', async () => {
  await assert.rejects(linkedSetup().handler({ data: { ...submit, syncLeadIds: 'b' } }), { code: 'invalid-argument' });
  await assert.rejects(linkedSetup().handler({ data: { ...submit, syncLeadIds: ['a/b'] } }), { code: 'invalid-argument' });
});
