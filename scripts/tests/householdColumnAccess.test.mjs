import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MANAGE_SYSTEM, ACCESS_EDIT, ACCESS_READ, ACCESS_HIDDEN,
  isAccessExempt, parseAccessEntry, accessLevel, describeColumns, buildAccessEntry, levelsFromEntry, sameAccessEntry,
  applyColumnAccess, prefsKey, parseColumnPrefs, mergeColumnOrder, buildColumnState, extractColumnPrefs, sameColumnPrefs, sortByPinned,
} from '../../src/utils/householdColumnAccess.js';

const defs = [
  { headerName: '預約系統開關', field: 'showInMenu', pinned: 'left', editable: true },
  { headerName: '戶號', field: 'unitId', pinned: 'left' },
  { headerName: '買方姓名', field: 'buyerName', editable: true },
  { headerName: '買方電話', field: 'buyerPhone', editable: true },
  { headerName: '驗屋授權書', field: 'authorizationLetterUrl', editable: false },
  { headerName: '授權狀態', field: 'authorizationLetterUrl', colId: 'authStatus', editable: false },
  { headerName: '看屋批次', field: 'customBatches.看屋', editable: true },
];
const columns = describeColumns(defs);
const keysOf = list => list.map(d => d.colId || d.field);

test('不受限制：系統管理員或具「戶別資料總表管理」', () => {
  assert.equal(isAccessExempt({ roles: ['系統管理員'], systems: [] }), true);
  assert.equal(isAccessExempt({ roles: [], systems: ['驗屋預約管理-修改', MANAGE_SYSTEM] }), true);
  assert.equal(isAccessExempt({ roles: ['銷售'], systems: ['驗屋預約管理-修改'] }), false);
  assert.equal(isAccessExempt(), false);
});

test('欄位清單：key 以 colId 優先，標出可否編輯與固定顯示', () => {
  assert.deepEqual(columns.map(c => c.key), ['showInMenu', 'unitId', 'buyerName', 'buyerPhone', 'authorizationLetterUrl', 'authStatus', 'customBatches.看屋']);
  assert.deepEqual(columns.find(c => c.key === 'unitId'), { key: 'unitId', label: '戶號', canEdit: false, locked: true });
  assert.equal(columns.find(c => c.key === 'authStatus').canEdit, false);
  assert.equal(columns.find(c => c.key === 'buyerName').canEdit, true);
});

test('沒有設定＝全部可編輯；戶號不可隱藏；同時列在兩邊以隱藏為準', () => {
  assert.equal(accessLevel(null, 'buyerName'), ACCESS_EDIT);
  assert.equal(accessLevel('亂寫', 'buyerName'), ACCESS_EDIT);
  const entry = { readonly: ['buyerName', 'buyerPhone'], hidden: ['buyerPhone', 'unitId'] };
  assert.equal(accessLevel(entry, 'buyerName'), ACCESS_READ);
  assert.equal(accessLevel(entry, 'buyerPhone'), ACCESS_HIDDEN);
  assert.equal(accessLevel(entry, 'unitId'), ACCESS_EDIT);
  assert.deepEqual([...parseAccessEntry(entry).readonly], ['buyerName']);
});

test('視窗設定 ↔ 儲存格式', () => {
  const levels = levelsFromEntry({ readonly: ['buyerName'], hidden: ['authStatus'] }, columns);
  assert.equal(levels.buyerName, ACCESS_READ);
  assert.equal(levels.authStatus, ACCESS_HIDDEN);
  assert.equal(levels.buyerPhone, ACCESS_EDIT);
  // 本來就不能編輯的欄位顯示為僅檢視，存檔時不記
  assert.equal(levels.authorizationLetterUrl, ACCESS_READ);
  assert.equal(levels.unitId, ACCESS_READ);
  assert.deepEqual(buildAccessEntry(levels, columns), { readonly: ['buyerName'], hidden: ['authStatus'] });
  // 全部可編輯＝不留設定
  assert.equal(buildAccessEntry(levelsFromEntry(null, columns), columns), null);
  // 戶號設成隱藏無效
  assert.equal(buildAccessEntry({ unitId: ACCESS_HIDDEN }, columns), null);
});

test('設定比對不看順序', () => {
  assert.equal(sameAccessEntry({ readonly: ['a', 'b'], hidden: [] }, { readonly: ['b', 'a'] }), true);
  assert.equal(sameAccessEntry(null, { readonly: [], hidden: [] }), true);
  assert.equal(sameAccessEntry({ readonly: ['a'] }, { hidden: ['a'] }), false);
});

test('套用到表格：隱藏的欄位拿掉、僅檢視改不可編輯、pinned 改 initialPinned', () => {
  const result = applyColumnAccess(defs, { readonly: ['showInMenu', 'customBatches.看屋'], hidden: ['buyerPhone', 'authStatus'] });
  assert.deepEqual(keysOf(result), ['showInMenu', 'unitId', 'buyerName', 'authorizationLetterUrl', 'customBatches.看屋']);
  assert.equal(result[0].editable, false);
  assert.equal(result[0].initialPinned, 'left');
  assert.equal('pinned' in result[0], false);
  assert.equal(result[2].editable, true);
  assert.equal(result[4].editable, false);
  // 原本的定義不被改動
  assert.equal(defs[0].editable, true);
  assert.equal(defs[0].pinned, 'left');
});

test('不受限制的人：欄位都在、可編輯不變', () => {
  const result = applyColumnAccess(defs, null);
  assert.deepEqual(keysOf(result), keysOf(defs));
  assert.deepEqual(result.map(d => d.editable), defs.map(d => d.editable));
  assert.equal(result[1].initialPinned, 'left');
});

const prefCols = [
  { key: 'showInMenu', defaultPinned: 'left' },
  { key: 'unitId', defaultPinned: 'left' },
  { key: 'buyerName' },
  { key: 'buyerPhone' },
  { key: 'remarks' },
];

test('個人偏好 key 每個建案各一份', () => {
  assert.equal(prefsKey('fuyu110'), 'householdGridColumns_fuyu110');
});

test('偏好整理：格式不對或空的視為預設', () => {
  assert.equal(parseColumnPrefs(null), null);
  assert.equal(parseColumnPrefs({ order: [], hidden: [] }), null);
  assert.deepEqual(parseColumnPrefs({ order: ['a', 'a', 1, 'b'], hidden: ['unitId', 'b'], pinned: { a: 'left', b: 'top', c: null } }),
    { order: ['a', 'b'], hidden: ['b'], pinned: { a: 'left', c: null } });
});

test('順序合併：新欄位插在預設順序的前一欄後面，已不存在的欄位略過', () => {
  const defaults = ['a', 'b', 'c', 'd', 'e'];
  assert.deepEqual(mergeColumnOrder(defaults, []), defaults);
  assert.deepEqual(mergeColumnOrder(defaults, ['e', 'a', 'x', 'c']), ['e', 'a', 'b', 'c', 'd']);
  // 最前面的新欄位：前面沒有已排好的欄位，放最前面
  assert.deepEqual(mergeColumnOrder(defaults, ['c', 'b']), ['a', 'c', 'd', 'e', 'b']);
});

test('偏好 → 表格狀態：預設、隱藏、凍結', () => {
  assert.deepEqual(buildColumnState(prefCols, null), [
    { colId: 'showInMenu', hide: false, pinned: 'left' },
    { colId: 'unitId', hide: false, pinned: 'left' },
    { colId: 'buyerName', hide: false, pinned: null },
    { colId: 'buyerPhone', hide: false, pinned: null },
    { colId: 'remarks', hide: false, pinned: null },
  ]);
  const state = buildColumnState(prefCols, parseColumnPrefs({
    order: ['unitId', 'remarks', 'buyerName', 'showInMenu', 'buyerPhone'],
    hidden: ['buyerPhone', 'unitId'],
    pinned: { showInMenu: null, remarks: 'left' },
  }));
  assert.deepEqual(state, [
    { colId: 'unitId', hide: false, pinned: 'left' },
    { colId: 'remarks', hide: false, pinned: 'left' },
    { colId: 'buyerName', hide: false, pinned: null },
    { colId: 'showInMenu', hide: false, pinned: null },
    { colId: 'buyerPhone', hide: true, pinned: null },
  ]);
});

test('表格狀態 → 偏好：與預設相同不存，只記有變的凍結', () => {
  assert.equal(extractColumnPrefs(buildColumnState(prefCols, null), prefCols), null);
  const state = [
    { colId: 'ag-Grid-AutoColumn', hide: false, pinned: null },
    { colId: 'unitId', hide: false, pinned: 'left' },
    { colId: 'showInMenu', hide: false, pinned: null },
    { colId: 'remarks', hide: false, pinned: true },
    { colId: 'buyerName', hide: true, pinned: null },
    { colId: 'buyerPhone', hide: false, pinned: null },
  ];
  const prefs = extractColumnPrefs(state, prefCols);
  assert.deepEqual(prefs, {
    order: ['unitId', 'showInMenu', 'remarks', 'buyerName', 'buyerPhone'],
    hidden: ['buyerName'],
    pinned: { showInMenu: null, remarks: 'left' },
  });
  // 存回再套用，結果一致
  assert.equal(sameColumnPrefs(extractColumnPrefs(buildColumnState(prefCols, prefs), prefCols), prefs), true);
  // 順序沒動只隱藏：不記順序，之後預設順序變動仍會跟著變
  const hiddenOnly = extractColumnPrefs(buildColumnState(prefCols, null).map(s => (s.colId === 'remarks' ? { ...s, hide: true } : s)), prefCols);
  assert.deepEqual(hiddenOnly, { order: [], hidden: ['remarks'], pinned: {} });
  const reordered = [prefCols[0], prefCols[1], prefCols[3], prefCols[2], prefCols[4]];
  assert.deepEqual(buildColumnState(reordered, hiddenOnly).map(s => s.colId), ['showInMenu', 'unitId', 'buyerPhone', 'buyerName', 'remarks']);
});

test('清單順序：左凍結在前、右凍結在後', () => {
  const sorted = sortByPinned([
    { colId: 'a', pinned: null }, { colId: 'b', pinned: 'right' }, { colId: 'c', pinned: 'left' }, { colId: 'd', pinned: true }, { colId: 'e' },
  ]);
  assert.deepEqual(sorted.map(s => s.colId), ['c', 'd', 'a', 'e', 'b']);
});
