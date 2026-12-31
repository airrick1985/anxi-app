// 繳款紀錄 API：載入真正的 functions/index.js（假 Firestore、假 Drive、LINE 換成記錄）
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const drive = { files: new Map(), next: 1, failCreate: null };
const drivePath = require.resolve('googleapis/build/src/apis/drive');
require(drivePath);
require.cache[drivePath].exports = { ...require(drivePath), drive: () => ({ files: {
  create: async ({ requestBody }) => { if (drive.failCreate) throw drive.failCreate; const id = `file${drive.next++}`; drive.files.set(id, { name: requestBody.name, trashed: false }); return { data: { id, name: requestBody.name, webViewLink: `https://drive/${id}` } }; },
  update: async ({ fileId, requestBody }) => { if (!drive.files.has(fileId)) throw new Error('missing'); Object.assign(drive.files.get(fileId), requestBody); return { data: {} }; },
} }) };

const { db, loadIndex, blockedConnections } = require('./helpers/loadIndexOffline.cjs');
const secrets = require('../salesAi/secrets');
const SECRETS = { LINEAI_ENC_KEY: crypto.randomBytes(32).toString('base64'), LINECUST_p1_TOKEN: 'tok', LINECUST_p1_SECRET: 'sec' };
secrets.getSecret = async name => SECRETS[name] || '';
const { LineClient } = require('../lineAi/line');
const pushes = [];
let pushError = null;
LineClient.prototype.send = async (method, path, body) => { if (path !== '/message/push') throw new Error(path); if (pushError) throw pushError; pushes.push(body); return {}; };

const quiet = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {}; console.warn = () => {}; console.error = () => {};
const index = loadIndex();
test.after(() => Object.assign(console, quiet));

const { Timestamp } = require('@google-cloud/firestore');
const channels = require('../customerLine/channels');
const bindings = require('../customerLine/store');
const { taipeiToday, paymentRecordVersion, isBankLoanRecord, recordDueState, summarizePaymentRecords } = require('../utils/paymentRecordStatus');
const { buildSchedule, addMonths } = require('../payments/loan');
const paymentStore = require('../payments/store');
const { store } = db;
let clock = Date.now();
db.now = () => Timestamp.fromMillis(clock += 1000);

const FOLDER = 'https://drive.google.com/drive/folders/abcdefghijklmnopqrstuvwxyz0123';
const JPG = Buffer.from([0xFF, 0xD8, 0xFF, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]).toString('base64');
const day = n => taipeiToday(new Date(Date.now() + n * 86400000));
const plan = (id, period, expectedDate, expectedAmount, extra = {}) => ({ id, period, note: '', expectedDate, expectedAmount, date: '', amount: null, file: null, planSource: 'manual', createdAt: 'c', updatedAt: 'u', paidAt: null, paidBy: null, ...extra });
const paidRow = (id, period, date, amount, extra = {}) => ({ id, period, note: '', date, amount, file: null, createdAt: 'c', updatedAt: 'u', ...extra });
const unit = (unitId, buyerName, paymentRecords = [], extra = {}) => ({ projectId: 'p1', unitId, building: unitId[0], floor: unitId.slice(-1), buyerName, buyerPhone: '0912345678', salesperson: ['業務甲'], salesStatus_backend: '已簽約', driveFolderUrl: FOLDER, price_transaction_house: 1000, paymentRecords, ...extra });
const person = (name, roles = [], extra = {}) => ({ name, roles, activeSessionId: 's', ...extra });

function seed(extra = {}) {
  store.clear(); drive.files.clear(); drive.next = 1; drive.failCreate = null; pushes.length = 0; pushError = null; channels.invalidate();
  Object.entries({
    'projects/p1': { name: '測試建案' }, 'careProjects/p1': { initializedAt: Timestamp.now() },
    'users/sales': person('業務甲'), 'users/care': person('客服甲'), 'users/none': person('路人'), 'users/admin': person('管理員', ['系統管理員']),
    'userPermissions/sales': { permissions: { p1: { systems: ['銷控系統'] } } }, 'userPermissions/care': { permissions: { p1: { systems: ['簽約客戶管理'] } } }, 'userPermissions/none': { permissions: { p1: { systems: ['報價系統'] } } },
    'salesHouseholds/p1_A1': unit('A1', '王小明', [paidRow('r1', '訂金', '2026-01-05', 100000), plan('r2', '簽約金', day(-3), 900000), plan('r3', '銀行貸款', day(-3), 8000000)]),
    'salesHouseholds/p1_A2': unit('A2', '李大華', []),
    'salesHouseholds/p1_B1': unit('B1', '', [], { salesStatus_backend: '' }),
    ...extra,
  }).forEach(([k, v]) => store.set(k, v));
}
const call = (action, data = {}, who = 'sales') => index.paymentRecordsApi.run({ data: { action, projectId: 'p1', scope: who === 'care' ? 'care' : 'sales', userKey: who, sessionId: 's', ...data } });
const records = (unitId = 'A1') => store.get(`salesHouseholds/p1_${unitId}`).paymentRecords;
const rec = (id, unitId) => records(unitId).find(r => r.id === id);
const logs = () => [...store.entries()].filter(([k]) => k.startsWith('projects/p1/paymentLogs/')).map(([k, v]) => ({ id: k.split('/').pop(), ...v }));
const rejects = (promise, pattern, reason) => assert.rejects(promise, (e) => { assert.match(e.message, pattern); if (reason) assert.equal(e.details?.reason, reason); return true; });

test('權限：銷控與客服各看自己的權限，客服只能動已簽約的戶別', async () => {
  seed();
  await rejects(call('table', {}, 'none'), /沒有此建案的「銷控系統」權限/);
  await rejects(call('table', { scope: 'care' }, 'sales'), /「簽約客戶管理」權限/);
  await rejects(call('table', { sessionId: 'x' }), /登入已過期/);
  assert.equal((await call('table', {}, 'admin')).units.length, 2);
  await rejects(call('save', { unitId: 'B1', items: [{ fields: { period: '訂金', expectedDate: day(1) } }] }, 'care'), /不是已簽約的客戶/);
  await rejects(call('nope'), /不支援/);
});

test('總表：銀行貸款不算逾期，客服看得到負責人', async () => {
  seed({ 'careProjects/p1/units/A1': { unitId: 'A1', state: 'active', assigneeKey: 'care', assigneeName: '客服甲' } });
  const { units } = await call('table', {}, 'care');
  const a1 = units.find(u => u.unitId === 'A1');
  assert.equal(a1.assigneeName, '客服甲');
  assert.equal(a1.dealYuan, 10000000);
  assert.equal(a1.records.length, 3);
  assert.equal(a1.records[0].ver, paymentRecordVersion(records()[0]));
  assert.ok(isBankLoanRecord(records()[2]) && !isBankLoanRecord({ period: '公司借貸' }));
  assert.equal(recordDueState(records()[2]).state, 'bank');
  assert.equal(summarizePaymentRecords(records()).overdueCount, 1);
});

test('新增、修改、刪除：留下修改紀錄，已繳要填原因', async () => {
  seed();
  const added = await call('save', { unitId: 'A2', items: [{ fields: { period: '開工款', expectedDate: day(5), expectedAmount: 500000 } }] });
  const id = added.records[0].id;
  assert.equal(records('A2')[0].planSource, 'manual');
  await call('save', { unitId: 'A2', items: [{ id, ver: paymentRecordVersion(records('A2')[0]), fields: { expectedAmount: 600000 } }] }, 'care');
  assert.equal(rec(id, 'A2').expectedAmount, 600000);
  assert.equal(rec(id, 'A2').period, '開工款', '沒帶的欄位不變');
  await rejects(call('save', { unitId: 'A2', items: [{ id, ver: 'old', fields: { note: 'x' } }] }), /被其他人修改過/, 'conflict');
  await rejects(call('save', { unitId: 'A1', items: [{ id: 'r1', fields: { amount: 120000 } }] }), /請填寫原因/, 'reason-required');
  await rejects(call('save', { unitId: 'A1', remove: [{ id: 'r1' }] }), /請填寫原因/, 'reason-required');
  assert.equal(rec('r1').amount, 100000);
  await call('save', { unitId: 'A1', items: [{ id: 'r1', fields: { amount: 120000 } }], reason: '金額打錯' });
  const log = logs().find(l => l.reason === '金額打錯');
  assert.equal(log.summary, '訂金：實繳金額 100,000 → 120,000');
  assert.equal(log.via, 'sales');
  const care = await index.customerCareApi.run({ data: { action: 'logs', projectId: 'p1', userKey: 'care', sessionId: 's' } });
  assert.match(care.logs[0].summary, /原因：金額打錯/);
  await rejects(call('save', { unitId: 'A2', items: [{ fields: { period: 'x' } }] }), /至少要填一個/);
  await rejects(call('save', { unitId: 'A2', items: [{ fields: { period: 'x', date: day(0) } }] }), /要一起填/);
  await rejects(call('save', { unitId: 'A2', items: [{ fields: { period: 'x', expectedAmount: 1.5 } }] }), /整數/);
  await rejects(call('save', { unitId: 'A2', items: [{ fields: { period: 'x', expectedAmount: 10, interest: 20 } }] }), /利息不可大於金額/);
});

test('復原：改回原樣；之後又改過就不能復原，復原本身不能再復原', async () => {
  seed();
  const { logId } = await call('save', { unitId: 'A1', items: [{ id: 'r2', fields: { expectedAmount: 800000 } }] });
  await call('undo', { logId });
  assert.equal(rec('r2').expectedAmount, 900000);
  assert.notEqual(rec('r2').updatedAt, 'u');
  await rejects(call('undo', { logId }), /已經復原過/);
  const { logs: list } = await call('logs', { unitId: 'A1' });
  assert.deepEqual(list.map(l => [l.action, l.undone, l.undoable]), [['payment-undo', false, false], ['payment-edit', true, false]]);
  const removed = await call('save', { unitId: 'A1', remove: [{ id: 'r2' }] });
  assert.equal(removed.records.length, 2);
  await call('undo', { logId: removed.logId });
  assert.equal(rec('r2').expectedAmount, 900000);
  const first = await call('save', { unitId: 'A1', items: [{ id: 'r2', fields: { expectedAmount: 700000 } }] });
  await call('save', { unitId: 'A1', items: [{ id: 'r2', fields: { expectedAmount: 710000 } }] });
  await rejects(call('undo', { logId: first.logId }), /之後又修改過/);
});

test('退戶是分界：新買方看不到也不能復原前一位的紀錄，復原退戶後恢復', async () => {
  seed();
  const { logId } = await call('save', { unitId: 'A1', items: [{ id: 'r2', fields: { note: 'x' } }] });
  const batch = db.batch();
  paymentStore.addCancelToBatch(db, batch, { projectId: 'p1', unitId: 'A1', cancelledDocId: 'c1' });
  await batch.commit();
  assert.deepEqual((await call('logs', { unitId: 'A1' })).logs, []);
  await rejects(call('undo', { logId }), /前一位買方/);
  await paymentStore.onRestored(db, { projectId: 'p1', cancelledDocId: 'c1' });
  assert.equal((await call('logs', { unitId: 'A1' })).logs.length, 1);
});

test('標記已繳：差額另成一筆、憑證上傳與改名、通知客戶', async () => {
  seed({ 'lineCustomerChannels/p1': { displayName: '官方', basicId: '@t', botUserId: 'Ubot' } });
  const profileEnc = await require('../lineAi/crypto').encrypt(JSON.stringify({ lineUserId: 'Uc', name: 'LINE', pictureUrl: null }));
  store.set('lineCustomerBindings/p1_A1', { projectId: 'p1', unitId: 'A1', status: 'bound', botUserId: 'Ubot', userHash: await bindings.userHash('Ubot', 'Uc'), profileEnc, boundAt: Timestamp.now(), blocked: false });
  assert.equal((await call('line', { unitId: 'A1' })).line, 'bound');
  const res = await call('pay', { unitId: 'A1', recordId: 'r2', date: day(0), amount: 600000, base64: JPG, balance: { expectedDate: day(10) }, notify: true });
  assert.equal(rec('r2').paidBy, '業務甲');
  assert.equal(rec('r2').file.fileName, `${day(0).replace(/-/g, '')}-A1-600000-簽約金.jpg`);
  const rest = records().at(-1);
  assert.deepEqual([rest.period, rest.note, rest.expectedAmount, rest.expectedDate, rest.planSource], ['簽約金', '尾款', 300000, day(10), 'balance']);
  assert.equal(res.notice.status, 'sent');
  assert.match(JSON.stringify(pushes[0]), /已收到款項.*NT\$ 600,000/);
  assert.ok([...store.keys()].some(k => /threads\/.*\/messages\/pd_/.test(k)), '通知寫進對話');
  await rejects(call('pay', { unitId: 'A1', recordId: 'r2', date: day(0), amount: 1 }), /已經標記已繳/);

  await call('save', { unitId: 'A1', items: [{ id: 'r2', fields: { amount: 610000 } }], reason: '更正' });
  assert.match(drive.files.get('file1').name, /-610000-/);
  await call('undo', { logId: res.logId }).then(() => assert.fail(), e => assert.match(e.message, /之後又修改過/));
  await call('save', { unitId: 'A1', items: [{ id: 'r2', removeFile: true, fields: { date: '', amount: null } }], reason: '退票' });
  assert.equal(drive.files.get('file1').trashed, true);
  assert.equal(rec('r2').paidBy, null);
  pushError = new Error('down');
  const failed = await call('pay', { unitId: 'A1', recordId: 'r2', date: day(0), amount: 900000, notify: true });
  assert.equal(failed.notice.status, 'failed');
  assert.equal(rec('r2').amount, 900000, '通知失敗不影響紀錄');
});

test('憑證：內容不對不上傳、寫入失敗時把新檔移到垃圾桶、刪除與復原', async () => {
  seed();
  await rejects(call('save', { unitId: 'A1', items: [{ base64: JPG, fields: { period: 'x', date: 'bad', amount: 5 } }] }), /繳款日不正確/);
  assert.equal(drive.files.size, 0);
  await rejects(call('save', { unitId: 'A1', items: [{ base64: Buffer.from('hello world!!').toString('base64'), fields: { period: 'x', date: day(0), amount: 5 } }] }), /只接受/);
  await rejects(call('save', { unitId: 'A1', items: [{ id: 'r1', base64: JPG, fields: { amount: 5 } }] }), /原因/);
  assert.equal(drive.files.get('file1').trashed, true);
  await call('save', { unitId: 'A1', items: [{ id: 'r1', base64: JPG, fields: {} }] });
  assert.equal(rec('r1').file.fileId, 'file2', '補上憑證不必填原因');
  const { logId } = await call('save', { unitId: 'A1', remove: [{ id: 'r1' }], reason: '重複' });
  assert.equal(drive.files.get('file2').trashed, true);
  await call('undo', { logId });
  assert.equal(drive.files.get('file2').trashed, false);
  assert.equal(rec('r1').amount, 100000);
  const { uploadId } = await call('upload', { unitId: 'A2', base64: JPG, fields: { period: '訂金', date: day(0), amount: 100 } });
  await rejects(call('save', { unitId: 'A1', items: [{ uploadId, fields: { period: '訂金', date: day(0), amount: 100 } }] }), /憑證已失效/);
  await call('save', { unitId: 'A2', items: [{ uploadId, fields: { period: '訂金', date: day(0), amount: 100 } }] });
  assert.equal(records('A2')[0].file.fileId, uploadId);
  assert.equal(drive.files.get(uploadId).trashed, false);
});

test('公司借貸：展開、提前還清、復原', async () => {
  for (const amortizationType of ['本息平均攤還', '本金平均攤還']) {
    for (const annualRate of [0, 2.5]) {
      const { rows } = buildSchedule(1234567, { years: 5, periods: 60, annualRate, amortizationType });
      assert.equal(rows.reduce((s, r) => s + r.principal, 0), 1234567);
    }
  }
  assert.equal(addMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addMonths('2027-01-31', 2), '2027-03-31');

  seed({
    'salesHouseholds/p1_A2': unit('A2', '李大華', [plan('c1', '公司借貸', '', 1200000)]),
    'companyLoanTemplates/t1': { projectId: 'p1', loanName: '5年12期', ratioPercent: 10, years: 1, periods: 12, annualRate: 2.4, amortizationType: '本金平均攤還', roundingMethod: '四捨五入', roundingValue: 1 },
  });
  const info = await call('loanInfo', { unitId: 'A2' });
  assert.equal(info.lump.amount, 1200000);
  assert.equal(info.templates[0].name, '5年12期');
  assert.equal(info.dealYuan, 10000000);
  const config = info.templates[0];
  const expanded = await call('loanExpand', { unitId: 'A2', recordId: 'c1', ver: info.lump.ver, principal: 1200000, config, firstDate: '2027-01-31', name: config.name });
  assert.equal(records('A2').length, 12);
  assert.deepEqual([records('A2')[0].period, records('A2')[0].expectedAmount, records('A2')[0].interest, records('A2')[1].expectedDate], ['公司借貸 第1期', 102400, 2400, '2027-02-28']);
  await rejects(call('loanExpand', { unitId: 'A2', principal: 1, config, firstDate: '2027-01-31' }), /已經展開/);

  const first = records('A2')[0];
  await call('pay', { unitId: 'A2', recordId: first.id, date: '2027-01-31', amount: 52400, balance: { expectedDate: '2027-02-10' } });
  assert.equal(rec(first.id, 'A2').interest, 2400, '利息先抵');
  assert.equal(records('A2').at(-1).interest, undefined);
  const summary = summarizePaymentRecords(records('A2'));
  assert.deepEqual([summary.paidYuan, summary.paidPrincipalYuan], [52400, 50000]);

  const { loans } = await call('loanInfo', { unitId: 'A2' });
  assert.deepEqual([loans[0].count, loans[0].principal, loans[0].interest], [12, 1150000, 0]);
  const off = await call('loanPayoff', { unitId: 'A2', loanId: loans[0].loanId, date: '2027-02-15', principal: 1150000, interest: 1000 });
  assert.equal(records('A2').length, 2);
  assert.deepEqual([records('A2')[1].amount, records('A2')[1].interest], [1151000, 1000]);
  await call('undo', { logId: off.logId });
  assert.equal(records('A2').length, 13);
  await rejects(call('undo', { logId: expanded.logId }), /之後又修改過/);
});

const row = (n, r) => ({ row: n, action: '', unitId: 'A1', period: '', expectedDate: '', expectedAmount: '', date: '', amount: '', interest: '', note: '', key: '', ...r });
const keyOf = r => `${r.id}|${paymentRecordVersion(r)}`;

test('Excel 預覽：空白不變、清空、刪除要選動作、衝突、問題列、合計不符只提醒', async () => {
  seed();
  const [r1, r2, r3] = records();
  const res = await call('importPreview', { rows: [
    row(2, { key: keyOf(r1) }), row(3, { key: `${r2.id}|舊`, expectedAmount: '950,000' }), row(4, { key: keyOf(r3), action: '刪除' }),
    row(5, { period: '使照款', expectedAmount: '300000' }), row(6, { period: '簽約金', expectedAmount: '1' }), row(7, { unitId: 'Z9', period: 'x', expectedAmount: '1' }),
    row(8, { period: '交屋款' }), row(9, { period: '訂金', action: '刪除' }), row(10, { unitId: 'a2', period: '訂金', date: day(0), amount: '100000' }), row(11, { action: '作廢', period: 'x' }),
  ] });
  const by = Object.fromEntries(res.items.map(i => [i.row, i]));
  assert.equal(res.same, 1);
  assert.deepEqual([by[3].kind, by[3].conflict, by[3].fields], ['edit', true, ['expectedAmount']]);
  assert.deepEqual([by[4].kind, by[5].kind, by[10].kind, by[10].unitId], ['delete', 'add', 'add', 'A2']);
  assert.match(by[6].error, /要再加一筆請在動作欄填「新增」/);
  assert.match(by[7].error, /找不到這一戶/);
  assert.match(by[8].error, /至少要填一個/);
  assert.match(by[9].error, /同一筆紀錄/);
  assert.match(by[11].error, /動作只能填/);
  assert.equal(res.totals.length, 2);
  assert.equal(records().length, 3, '預覽不寫入');
  const cleared = await call('importPreview', { rows: [row(2, { key: keyOf(r2), expectedDate: '清空' })] });
  assert.equal(cleared.items[0].after.expectedDate, null);
});

test('Excel 寫入：略過剛被改過的列、整批原因、重複送出、整批復原', async () => {
  seed({ 'projects/p1': { name: '測試建案', salesSheetId: 'sid', salesSheetTabName: 'tab' } });
  const rows = [
    row(2, { key: keyOf(records()[0]), amount: '110000' }), row(3, { key: keyOf(records()[1]), expectedAmount: '950000' }), row(4, { unitId: 'A2', period: '訂金', date: day(0), amount: '100000' }),
  ];
  const { items } = await call('importPreview', { rows });
  const accept = items.map(i => ({ row: i.row, ver: i.ver }));
  await rejects(call('importApply', { rows, accept, clientId: 'batch-0001' }), /原因/, 'reason-required');
  assert.ok(![...store.keys()].some(k => k.includes('paymentBatches')), '缺原因時一筆都不寫');
  await call('save', { unitId: 'A1', items: [{ id: 'r2', fields: { note: '先改' } }] });
  const res = await call('importApply', { rows, accept, clientId: 'batch-0001', reason: '對帳更正', fileName: 'a.xlsx' });
  assert.deepEqual(res.counts, { add: 1, edit: 1, delete: 0 });
  assert.deepEqual(res.skipped.map(s => s.row), [3]);
  assert.equal(rec('r1').amount, 110000);
  assert.equal(rec('r2').expectedAmount, 900000);
  assert.equal(records('A2')[0].planSource, 'import');
  assert.match(store.get('projects/p1/paymentBatches/batch-0001').sheetSync, /^batch_/);
  assert.equal(store.get('salesHouseholds/p1_A1')._sheetSyncSkipBatchId, store.get('projects/p1/paymentBatches/batch-0001').sheetSync);
  await rejects(call('importApply', { rows, accept, clientId: 'batch-0001', reason: 'x' }), /已經處理過/);

  const a2 = records('A2')[0].id;
  await call('save', { unitId: 'A2', items: [{ id: a2, fields: { note: '後來改' } }], reason: 'x' });
  const undone = await call('importUndo', { batchId: 'batch-0001' });
  assert.equal(undone.undone, 1);
  assert.deepEqual(undone.skipped.map(s => s.unitId), ['A2']);
  assert.equal(rec('r1').amount, 100000);
  assert.equal(records('A2').length, 1);
  await rejects(call('importUndo', { batchId: 'batch-0001' }), /復原過/);
  const { imports } = await call('imports');
  assert.equal(imports[0].undoable, false);
});

test('期款試算資料：只列沒有紀錄的戶別', async () => {
  seed({ 'paymentTermTemplates/t1': { projectId: 'p1', templateName: '一般', paymentCategory: '一般期款', items: [{ name: '訂金' }] }, 'paymentTermTemplates/t2': { projectId: 'p1', templateName: '停用', enabled: false } });
  const res = await call('planData');
  assert.deepEqual(res.units.map(u => u.unitId), ['A2']);
  assert.deepEqual(res.templates.map(t => t.id), ['t1']);
});

test('舊頁面：修改銷控不能再直接改繳款紀錄，舊 API 提示重新整理', async () => {
  seed();
  const base = { projectName: '測試建案', projectId: 'p1', unitId: 'A1' };
  await rejects(index.updateSalesData.run({ data: { ...base, data: { paymentRecords: [] } } }), /請重新整理/);
  assert.equal(records().length, 3);
  await rejects(index.paymentProofApi.run({ data: { projectId: 'p1', unitId: 'A1', action: 'addRecord' } }), /請重新整理/);
});

test('匯款證明：待核對清單、忽略後不再列出', async () => {
  seed({ 'careProjects/p1/units/A1': { unitId: 'A1', state: 'active', proofs: { r2: { at: Timestamp.now(), assetId: null, threadId: 'th' }, r1: { at: Timestamp.now(), assetId: null, threadId: 'th' } } } });
  const care = (action, data = {}) => index.customerCareApi.run({ data: { action, projectId: 'p1', userKey: 'care', sessionId: 's', ...data } });
  const { rows } = await care('proofs');
  assert.deepEqual(rows.map(r => r.recordId), ['r2'], '已繳的不列');
  await care('proofDismiss', { unitId: 'A1', recordId: 'r2' });
  assert.equal((await care('proofs')).rows.length, 0);
  assert.deepEqual((await care('unit', { unitId: 'A1' })).proofs.r2, undefined);
});

test('全程沒有對外連線', () => { assert.deepEqual(blockedConnections, []); });
