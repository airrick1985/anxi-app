const test = require('node:test');
const assert = require('node:assert/strict');
const { createFakeDb } = require('./helpers/fakeFirestore.cjs');
const { sanitizeAccess, getHouseholdColumnAccessCore, saveHouseholdColumnAccessCore } = require('../householdColumnAccess');

const P = 'proj1';
const EDIT = '驗屋預約管理-修改';
const MANAGE = '戶別資料總表管理';
const perm = (...systems) => ({ permissions: { [P]: { projectName: '測試建案', systems } } });

const seed = (extra = {}) => createFakeDb({
  [`projects/${P}`]: { name: '測試建案', householdColumnAccess: { '0911000003': { readonly: ['buyerPhone'], hidden: ['buyerIdNumber'], updatedBy: 'x' } } },
  'users/0911000001': { name: '管理者', roles: [] },
  'userPermissions/0911000001': perm(EDIT, MANAGE),
  'users/0911000002': { name: '系統管理員', roles: ['系統管理員'] },
  'userPermissions/0911000002': perm(EDIT),
  'users/0911000003': { name: '王小明', roles: [] },
  'userPermissions/0911000003': perm(EDIT),
  'users/0911000004': { name: '李小華', roles: [] },
  'userPermissions/0911000004': perm(EDIT),
  'users/0911000005': { name: '已停用', roles: [], disabled: true },
  'userPermissions/0911000005': perm(EDIT),
  'users/0911000006': { name: '只能檢視', roles: [] },
  'userPermissions/0911000006': perm('驗屋預約管理-檢視'),
  ...extra,
});

const rejects = (promise, code) => assert.rejects(promise, error => error.code === code);

test('整理設定：去重、隱藏優先、全空回傳 null', () => {
  assert.equal(sanitizeAccess(null), null);
  assert.equal(sanitizeAccess({ readonly: [], hidden: [] }), null);
  assert.deepEqual(sanitizeAccess({ readonly: ['a', 'a', 'b', 1, ''], hidden: ['b'] }), { readonly: ['a'], hidden: ['b'] });
  assert.deepEqual(sanitizeAccess({ hidden: ['customBatches.看屋'] }), { readonly: [], hidden: ['customBatches.看屋'] });
});

test('名單只列受管控的人：排除管理者、系統管理員、停用帳號、沒有修改權限的人', async () => {
  const db = seed();
  const result = await getHouseholdColumnAccessCore(db, { userKey: '0911000001', projectId: P });
  assert.deepEqual(result.members, [
    { userKey: '0911000004', name: '李小華' },
    { userKey: '0911000003', name: '王小明' },
  ].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')));
  assert.deepEqual(result.access, { '0911000003': { readonly: ['buyerPhone'], hidden: ['buyerIdNumber'] } });
});

test('沒有「戶別資料總表管理」不能讀也不能存；系統管理員可以', async () => {
  const db = seed();
  await rejects(getHouseholdColumnAccessCore(db, { userKey: '0911000003', projectId: P }), 'permission-denied');
  await rejects(saveHouseholdColumnAccessCore(db, {
    userKey: '0911000003', projectId: P, entries: [{ targetUserKey: '0911000003', access: null }],
  }), 'permission-denied');
  await rejects(getHouseholdColumnAccessCore(db, { userKey: '', projectId: P }), 'unauthenticated');
  const result = await getHouseholdColumnAccessCore(db, { userKey: '0911000002', projectId: P });
  assert.equal(result.members.length, 2);
});

test('儲存：只動指定的人，全部可編輯＝刪除那筆，其他人不受影響', async () => {
  const db = seed();
  const result = await saveHouseholdColumnAccessCore(db, {
    userKey: '0911000001',
    projectId: P,
    entries: [
      { targetUserKey: '0911000004', access: { readonly: ['buyerName', 'customBatches.看屋'], hidden: ['buyerIdNumber', 'buyerName'] } },
    ],
  });
  assert.deepEqual(result.access, {
    '0911000003': { readonly: ['buyerPhone'], hidden: ['buyerIdNumber'] },
    '0911000004': { readonly: ['customBatches.看屋'], hidden: ['buyerIdNumber', 'buyerName'] },
  });
  const stored = db.store.get(`projects/${P}`);
  assert.equal(stored.name, '測試建案');
  assert.equal(stored.householdColumnAccess['0911000004'].updatedBy, '0911000001');
  assert.deepEqual(stored.householdColumnAccess['0911000003'].readonly, ['buyerPhone']);

  const cleared = await saveHouseholdColumnAccessCore(db, {
    userKey: '0911000001',
    projectId: P,
    entries: [{ targetUserKey: '0911000003', access: { readonly: [], hidden: [] } }, { targetUserKey: '0911000004', access: null }],
  });
  assert.deepEqual(cleared.access, {});
  assert.deepEqual(db.store.get(`projects/${P}`).householdColumnAccess, {});
});

test('建案原本沒有設定也能存', async () => {
  const db = seed({ [`projects/${P}`]: { name: '測試建案' } });
  const result = await saveHouseholdColumnAccessCore(db, {
    userKey: '0911000001', projectId: P, entries: [{ targetUserKey: '0911000003', access: { hidden: ['remarks'] } }],
  });
  assert.deepEqual(result.access, { '0911000003': { readonly: [], hidden: ['remarks'] } });
});

test('參數不正確', async () => {
  const db = seed();
  const base = { userKey: '0911000001', projectId: P };
  await rejects(saveHouseholdColumnAccessCore(db, { ...base, entries: [] }), 'invalid-argument');
  await rejects(saveHouseholdColumnAccessCore(db, { ...base, entries: [{ targetUserKey: 'a/b', access: null }] }), 'invalid-argument');
  await rejects(saveHouseholdColumnAccessCore(db, { ...base, projectId: 'a/b', entries: [{ targetUserKey: '0911000003', access: null }] }), 'invalid-argument');
  await rejects(saveHouseholdColumnAccessCore(db, { ...base, projectId: 'nope', entries: [{ targetUserKey: '0911000003', access: null }] }), 'permission-denied');
});
