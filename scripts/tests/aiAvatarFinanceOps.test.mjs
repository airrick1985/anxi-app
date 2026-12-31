// AI 助理：請佣與繳款操作的 prepare → execute → undo。
// 繳款走真正的 paymentRecordsApi（離線 functions），其餘用假 Firestore。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createClient } from './helpers/loadClientModule.mjs';

const requireFn = createRequire(new URL('../../functions/package.json', import.meta.url));
const drivePath = requireFn.resolve('googleapis/build/src/apis/drive');
requireFn(drivePath);
requireFn.cache[drivePath].exports = { ...requireFn(drivePath), drive: () => ({ files: {
  create: async ({ requestBody }) => ({ data: { id: 'file1', name: requestBody.name, webViewLink: 'https://drive/file1' } }),
  update: async () => ({ data: {} }),
} }) };
// Node 沒有 FileReader
globalThis.FileReader = class { readAsDataURL(file) { file.arrayBuffer().then((b) => { this.result = `data:;base64,${Buffer.from(b).toString('base64')}`; this.onload(); }, this.onerror); } };
globalThis.Image = class { set src(v) { this.width = 10; this.height = 10; queueMicrotask(() => this.onload()); } };
globalThis.document ??= { createElement: () => ({ getContext: () => ({ drawImage() {} }), toBlob: cb => cb(new Blob(['x'], { type: 'image/png' })) }) };
const loadFile = async id => new File([new Uint8Array([0xFF, 0xD8, 0xFF, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])], `${id}.jpg`, { type: 'image/jpeg' });
const { db, loadIndex } = requireFn('./tests/helpers/loadIndexOffline.cjs');
const secrets = requireFn('./salesAi/secrets');
secrets.getSecret = async () => '';
const quiet = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {}; console.warn = () => {}; console.error = () => {};
const index = loadIndex();
Object.assign(console, quiet);
console.warn = () => {};
const { Timestamp } = requireFn('@google-cloud/firestore');
let clock = Date.now();
db.now = () => Timestamp.fromMillis(clock += 1000);
const { store } = db;

const P = 'p1';
const user = { key: 'u1', name: '管理員', roles: ['系統管理員'] };
const ctx = items => ({ items, projectId: P, projectName: '測試一', user, loadFile });
const get = p => store.get(p);
const house = id => get(`salesHouseholds/p1_${id}`);
const records = id => house(id).paymentRecords || [];
const day = n => new Date(Date.now() + n * 86400000 + 8 * 3600000).toISOString().slice(0, 10);
const plan = (id, period, expectedDate, expectedAmount) => ({ id, period, note: '', expectedDate, expectedAmount, date: '', amount: null, file: null, planSource: 'manual', createdAt: 'c', updatedAt: 'u', paidAt: null, paidBy: null });
const unit = (unitId, rows = []) => ({ projectId: P, unitId, building: 'A', floor: '1', buyerName: '王', salesperson: [], salesStatus_backend: '已簽約', price_transaction_house: 1000, paymentRecords: rows });

const calls = [];
const collect = (c, p) => [...store.entries()].filter(([k]) => k.startsWith(`${c}/`)).map(([k, v]) => ({ id: k.split('/')[1], ...v })).filter(p || (() => true));
const callables = {
  paymentRecordsApi: data => index.paymentRecordsApi.run({ data }),
  updateCommissionRecordField: (d) => {
    calls.push(['field', d]);
    const k = `${d.submissionType === 'bonus' ? 'bonusEntries' : 'commissionRecords'}/${d.recordId}`;
    const r = get(k);
    store.set(k, { ...r, [d.field]: d.value });
    return { status: 'success', ok: true, changes: [d.field] };
  },
  voidCommissionRecord: d => { calls.push(['void', d]); return { status: 'success' }; },
  voidCommissionPeriod: d => { calls.push(['voidPeriod', d]); return { status: 'success', records: 1, bonuses: 0 }; },
  purgeVoidedCommissionPeriod: d => { calls.push(['purge', d]); return { status: 'success', records: 1, bonuses: 0 }; },
  undoCommissionImport: d => { calls.push(['undoImport', d]); return { status: 'success' }; },
  submitCommissionEntries: d => { calls.push(['submit', d]); return { ok: true, results: d.entries.map(e => ({ unitId: e.unitId, period: e.period, refund: false })) }; },
  paymentReminderApi: d => { calls.push(['reminder', d]); return d.action === 'previewRecipients' ? { status: 'success', managers: [{ userKey: 'm1', name: '主管甲' }] } : { status: 'success', attempts: [{ channel: 'email', status: 'sent' }] }; },
  updateSalesPersonnelOrders: ({ updates }) => { for (const u of updates) store.set(`salesPersonnel/${u.id}`, { ...get(`salesPersonnel/${u.id}`), order: u.order }); return { status: 'success' }; },
  importCommissionHistory: d => { calls.push(['history', d]); return { ok: true, claims: d.claims.length, bonuses: d.bonuses.length }; },
  syncSalesHouseholdsToSheet: d => { calls.push(['sheet', d]); return { status: 'success', count: 2 }; },
  manageCommissionPlan: d => { calls.push(['plan', d]); return { status: 'success' }; },
  uploadBytes: d => { calls.push(['upload', d.path]); },
  deleteObject: d => { calls.push(['delFile', d.path]); },
  customerLineBinding: (d) => {
    calls.push(['line', d.action]);
    if (d.action === 'accountRemove') { store.delete('projects/p1/line'); store.set('lineAccount/p1', { removed: true }); return { account: null }; }
    return { account: get('lineAccount/p1') ? null : { displayName: '測試官方', boundCount: 2 } };
  },
};

let ops;
test.before(async () => {
  ops = (await createClient({}, callables).load('scripts/tests/helpers/financeOpsEntry.mjs')).default;
  globalThis.__fakeFirebase.db = db;
});

function seed(extra = {}) {
  store.clear(); calls.length = 0;
  Object.entries({
    'projects/p1': { name: '測試一', contractTypes: ['一般合約'], paymentDocSettings: { remitNoteText: '舊' } },
    'users/u1': { name: '管理員', roles: ['系統管理員'], activeSessionId: 's' },
    'salesHouseholds/p1_A1': unit('A1', [plan('r1', '簽約金', day(3), 900000), plan('r2', '公司借貸', day(30), 1200000)]),
    'salesHouseholds/p1_A2': unit('A2'),
    'paymentTermTemplates/t1': { projectId: P, templateName: '一般', enabled: true, buyerType: '非首購', paymentCategory: '一般期款', propertyType: '住家', items: [{ id: 'i1', name: '訂金', parentId: null, formula: '總價*10%', conditionalValue: 100, roundingMethod: '四捨五入', roundingValue: 0 }] },
    'companyLoanTemplates/l1': { projectId: P, loanName: '15%三年', ratioPercent: 15, years: 3, periods: 12, annualRate: 2, amortizationType: '本金平均攤還', roundingMethod: '四捨五入', roundingValue: 1, note: '' },
    'salesParameters/s1': { projectId: P, statusName: '可售', colorCode: '#FFFFFF', order: 10 },
    'salesPersonnel/p1_甲_0900': { projectId: P, name: '甲', phone: '0900', email: '', positions: ['銷售'], order: 10 },
    'commissionRecords/c1': { projectId: P, unitId: 'A1', period: 1, status: 'active', type: 'claim', ratioPct: 50, commPct: 3, note: '舊', requestDate: '2026/01/01', calc: { thisClaim: 100 }, snapshot: {}, importBatchId: 'b1' },
    'commissionRecords/c2': { projectId: P, unitId: 'A2', period: 2, status: 'voided', type: 'claim', calc: {}, snapshot: {} },
    ...extra,
  }).forEach(([k, v]) => store.set(k, v));
}

async function run(id, items, { keep, edit } = {}) {
  if (!keep) seed();
  const prepared = await ops[id].prepare(ctx(items));
  const rows = prepared.rows.filter(r => !r.blocked);
  assert.ok(rows.length, `${id} 被擋下：${prepared.rows.map(r => r.blocked).join()}`);
  edit?.(rows);
  const result = await ops[id].execute({ ...ctx(items), rows: JSON.parse(JSON.stringify(rows)) });
  assert.deepEqual(result.failed, [], id);
  return { prepared, result, rows, undo: () => ops[id].undo({ undo: JSON.parse(JSON.stringify(result.undo)), projectId: P, user }) };
}
const ok = async r => assert.deepEqual(await r.undo(), { ok: true });
/** 資料在 prepare 之後被改過：不可覆蓋 */
async function stale(id, items, mutate) {
  seed();
  const { rows } = await ops[id].prepare(ctx(items));
  mutate();
  const result = await ops[id].execute({ ...ctx(items), rows });
  assert.equal(result.applied.length, 0, id);
  assert.equal(result.failed.length, 1, id);
}

test('新增繳款紀錄', async () => {
  const r = await run('finance.add_payment', [{ unitId: 'A2', period: '訂金', expectedDate: day(1), expectedAmount: 1000 }]);
  assert.equal(records('A2')[0].expectedAmount, 1000);
  await ok(r);
  assert.equal(records('A2').length, 0);
});

test('修改與刪除繳款紀錄', async () => {
  const items = [{ unitId: 'A1', recordId: 'r1', expectedAmount: 800000 }];
  const r = await run('finance.update_payment', items);
  assert.equal(records('A1')[0].expectedAmount, 800000);
  await ok(r);
  assert.equal(records('A1')[0].expectedAmount, 900000);
  await stale('finance.update_payment', items, () => { records('A1')[0].note = '別人改'; });
  const d = await run('finance.delete_payment', [{ unitId: 'A1', recordId: 'r1' }]);
  assert.equal(records('A1').length, 1);
  await ok(d);
  assert.equal(records('A1').length, 2);
});

test('標記已繳：差額另成一筆、可復原；之後被改過就不能復原', async () => {
  const items = [{ unitId: 'A1', recordId: 'r1', amount: 500000, date: day(0), splitBalance: true }];
  const r = await run('finance.mark_payment_paid', items);
  assert.equal(records('A1').find(x => x.id === 'r1').amount, 500000);
  assert.equal(records('A1').length, 3);
  await ok(r);
  assert.equal(records('A1').length, 2);
  const again = await run('finance.mark_payment_paid', items);
  house('A1').paymentRecords = records('A1').map(x => (x.id === 'r1' ? { ...x, note: '後來改的', updatedAt: 'z' } : x));
  assert.equal((await again.undo()).ok, false);
});

test('依期款範本帶入各期', async () => {
  const r = await run('finance.generate_payment_plan', [{ unitId: 'A2', templateName: '一般' }]);
  assert.equal(records('A2')[0].expectedAmount, 1000000);
  await ok(r);
  assert.equal(records('A2').length, 0);
});

test('公司借貸展開與提前還清', async () => {
  const expand = await run('finance.expand_company_loan', [{ unitId: 'A1', loanName: '15%三年', firstDate: day(30) }]);
  assert.equal(records('A1').length, 13);
  await ok(expand);
  assert.equal(records('A1').length, 2);
  await run('finance.expand_company_loan', [{ unitId: 'A1', loanName: '15%三年', firstDate: day(30) }]);
  const payoff = await run('finance.payoff_company_loan', [{ unitId: 'A1', date: day(0) }], { keep: true });
  assert.equal(records('A1').length, 2);
  await ok(payoff);
  assert.equal(records('A1').length, 13);
});

test('繳款提醒設定', async () => {
  const items = [{ enabled: true, offsetDays: [3, 1] }];
  const r = await run('finance.update_payment_reminder', items);
  assert.equal(r.prepared.highRisk, true);
  assert.equal(get('projects/p1').paymentReminderSettings.enabled, true);
  await ok(r);
  assert.equal(get('projects/p1').paymentReminderSettings.enabled, false);
  await stale('finance.update_payment_reminder', items, () => { get('projects/p1').paymentReminderSettings = { enabled: true, offsetDays: [9] }; });
});

test('期款範本：新增、修改、刪除', async () => {
  const c = await run('finance.manage_payment_template', [{ action: 'create', templateName: '新範本', buyerTypes: ['首購'] }]);
  assert.equal(collect('paymentTermTemplates').length, 2);
  await ok(c);
  assert.equal(collect('paymentTermTemplates').length, 1);
  const u = await run('finance.manage_payment_template', [{ action: 'update', templateId: 't1', enabled: false }]);
  assert.equal(get('paymentTermTemplates/t1').enabled, false);
  assert.equal(get('paymentTermTemplates/t1').items.length, 1);
  await ok(u);
  assert.equal(get('paymentTermTemplates/t1').enabled, true);
  const d = await run('finance.manage_payment_template', [{ action: 'delete', templateId: 't1' }]);
  assert.equal(get('paymentTermTemplates/t1'), undefined);
  await ok(d);
  assert.equal(get('paymentTermTemplates/t1').items.length, 1);
});

test('期款項目：新增、修改、刪除、公式錯誤', async () => {
  const items = () => get('paymentTermTemplates/t1').items;
  const a = await run('finance.edit_payment_item', [{ templateId: 't1', action: 'add', name: '開工款', formula: '總價 * 5%' }]);
  assert.equal(items()[1].formula, '總價*5%');
  await ok(a);
  assert.equal(items().length, 1);
  const u = await run('finance.edit_payment_item', [{ templateId: 't1', action: 'update', itemId: 'i1', conditionalValue: 90 }]);
  assert.equal(items()[0].conditionalValue, 90);
  await ok(u);
  assert.equal(items()[0].conditionalValue, 100);
  const d = await run('finance.edit_payment_item', [{ templateId: 't1', action: 'delete', itemId: 'i1' }]);
  assert.equal(items().length, 0);
  await ok(d);
  assert.equal(items().length, 1);
  seed();
  const bad = await ops['finance.edit_payment_item'].prepare(ctx([{ templateId: 't1', action: 'update', itemId: 'i1', formula: '亂打' }]));
  const result = await ops['finance.edit_payment_item'].execute({ ...ctx([]), rows: bad.rows });
  assert.equal(result.failed.length, 1);
});

test('公司借貸方案：新增、修改、刪除會解除附掛', async () => {
  const c = await run('finance.manage_loan_template', [{ action: 'create', loanName: '十年', years: 10, periods: 120 }]);
  assert.equal(collect('companyLoanTemplates').length, 2);
  await ok(c);
  const u = await run('finance.manage_loan_template', [{ action: 'update', loanName: '15%三年', annualRate: 3 }]);
  assert.equal(get('companyLoanTemplates/l1').annualRate, 3);
  await ok(u);
  assert.equal(get('companyLoanTemplates/l1').annualRate, 2);
  seed();
  get('paymentTermTemplates/t1').companyLoanTemplateId = 'l1';
  const d = await run('finance.manage_loan_template', [{ action: 'delete', loanName: '15%三年' }], { keep: true });
  assert.equal(get('paymentTermTemplates/t1').companyLoanTemplateId, null);
  await ok(d);
  assert.equal(get('paymentTermTemplates/t1').companyLoanTemplateId, 'l1');
});

test('建案設定：只改指定欄位', async () => {
  const items = [{ remitNoteText: '新', addContractType: '配套', aiAllowWrite: true }];
  const r = await run('finance.update_project_settings', items);
  assert.equal(r.prepared.highRisk, true);
  assert.equal(get('projects/p1').paymentDocSettings.remitNoteText, '新');
  assert.deepEqual(get('projects/p1').contractTypes, ['一般合約', '配套']);
  await ok(r);
  assert.equal(get('projects/p1').paymentDocSettings.remitNoteText, '舊');
  assert.equal(get('projects/p1').name, '測試一');
  await stale('finance.update_project_settings', items, () => { get('projects/p1').paymentDocSettings.remitNoteText = '別人'; });
});

test('銷控狀態與銷售人員', async () => {
  const s = await run('finance.manage_sales_status', [{ action: 'update', statusName: '可售', colorCode: '#000000' }]);
  assert.equal(get('salesParameters/s1').colorCode, '#000000');
  await ok(s);
  assert.equal(get('salesParameters/s1').colorCode, '#FFFFFF');
  const c = await run('finance.manage_sales_status', [{ action: 'create', statusName: '保留', colorCode: '#111111' }]);
  assert.equal(collect('salesParameters').length, 2);
  await ok(c);
  assert.equal(collect('salesParameters').length, 1);
  const d = await run('finance.manage_sales_status', [{ action: 'delete', statusName: '可售' }]);
  await ok(d);
  assert.equal(collect('salesParameters')[0].statusName, '可售');
  const p = await run('finance.manage_personnel', [{ action: 'create', name: '乙', phone: '0911' }]);
  assert.equal(get('salesPersonnel/p1_乙_0911').order, 20);
  await ok(p);
  assert.equal(get('salesPersonnel/p1_乙_0911'), undefined);
  const u = await run('finance.manage_personnel', [{ action: 'update', personId: 'p1_甲_0900', email: 'a@b.c' }]);
  await ok(u);
  assert.equal(get('salesPersonnel/p1_甲_0900').email, '');
  const x = await run('finance.manage_personnel', [{ action: 'delete', personId: 'p1_甲_0900' }]);
  await ok(x);
  assert.equal(get('salesPersonnel/p1_甲_0900').name, '甲');
});

test('請佣單：單欄修改與復原', async () => {
  const items = [{ recordId: 'c1', type: 'claim', field: 'note', value: '新' }];
  const r = await run('finance.edit_commission_record', items);
  assert.equal(get('commissionRecords/c1').note, '新');
  await ok(r);
  assert.equal(get('commissionRecords/c1').note, '舊');
  await stale('finance.edit_commission_record', items, () => { get('commissionRecords/c1').note = '別人'; });
});

test('請佣作廢、整期作廢、清除、撤銷匯入皆不可復原', async () => {
  for (const [id, items, name] of [
    ['finance.void_commission_record', [{ recordId: 'c1', type: 'claim', reason: '錯' }], 'void'],
    ['finance.void_commission_period', [{ period: 1, type: 'claim', reason: '錯' }], 'voidPeriod'],
    ['finance.purge_voided_commission', [{ period: 2, type: 'claim' }], 'purge'],
    ['finance.undo_commission_import', [{ importBatchId: 'b1' }], 'undoImport'],
  ]) {
    const r = await run(id, items);
    assert.equal(r.prepared.irreversible, true, id);
    assert.equal(r.result.undo, undefined, id);
    assert.equal(calls.at(-1)[0], name, id);
  }
});

test('請佣方案、設定、保留款發還', async () => {
  seed();
  const settings = await run('finance.update_commission_settings', [{ planId: 'general', defaultKeepPct: 7 }]);
  assert.equal(collect('commissionSettings')[0].defaultKeepPct, 7);
  await ok(settings);
  const add = await run('finance.manage_retention_payout', [{ action: 'add', type: 'owner', amount: 500 }]);
  assert.equal(collect('retentionPayouts').length, 1);
  await ok(add);
  assert.equal(collect('retentionPayouts').length, 0);
  store.set('retentionPayouts/x', { projectId: P, type: 'owner', amount: 5, planId: 'general' });
  const del = await run('finance.manage_retention_payout', [{ action: 'delete', payoutId: 'x' }], { keep: true });
  assert.equal(collect('retentionPayouts').length, 0);
  await ok(del);
  assert.equal(collect('retentionPayouts').length, 1);
  seed();
  const prepared = await ops['finance.manage_commission_plan'].prepare(ctx([{ action: 'create', name: '新方案' }]));
  const result = await ops['finance.manage_commission_plan'].execute({ ...ctx([]), rows: prepared.rows });
  assert.deepEqual(result.failed, []);
  assert.ok(result.undo);
});

const sellable = id => ({ ...unit(id), salesStatus_backend: '簽約', payment_contract_date: '2026-01-10', salesperson: ['甲'], price_transaction_house: 1500, price_floor_house_total: 1400, price_list_house: 1600, contractType: '一般合約' });

test('送出請佣：金額由工作台邏輯產生；資料變動就不送', async () => {
  seed({ 'salesHouseholds/p1_B1': sellable('B1') });
  const items = [{ type: 'claim', unitId: 'B1', ratioPct: 50, commPct: 3 }];
  const r = await run('finance.submit_commission', items, { keep: true });
  assert.equal(r.prepared.irreversible, true);
  const [name, payload] = calls.at(-1);
  assert.equal(name, 'submit');
  assert.equal(payload.entries[0].ratioPct, 50);
  assert.equal(payload.entries[0].period, 3); // 下一期別含作廢的第 2 期
  assert.equal(r.rows[0].fields.find(f => f.label === '本次請佣(元)').after !== '0', true);
  seed({ 'salesHouseholds/p1_B1': sellable('B1') });
  const prepared = await ops['finance.submit_commission'].prepare(ctx(items));
  house('B1').price_transaction_house = 1600;
  calls.length = 0;
  const result = await ops['finance.submit_commission'].execute({ ...ctx(items), rows: prepared.rows });
  assert.equal(result.failed.length, 1);
  assert.equal(calls.length, 0);
});

test('送出獎金與退佣', async () => {
  seed({ 'salesHouseholds/p1_B1': sellable('B1') });
  await run('finance.submit_commission', [{ type: 'bonus', unitId: 'B1', ratioPct: 100 }], { keep: true });
  assert.equal(calls.at(-1)[1].submissionType, 'bonus');
  seed({ 'commissionRecords/c1': { projectId: P, unitId: 'A1', period: 1, status: 'active', type: 'claim', ratioPct: 50, commPct: 3, calc: { thisClaim: 1000, realClaim: 1100, claimKeep: 100, dealAfter: 10 }, snapshot: {} } });
  const r = await run('finance.submit_commission_refund', [{ type: 'claim', unitId: 'A1', reason: '解約' }], { keep: true });
  assert.deepEqual(calls.at(-1)[1].refunds[0].sourceRecordIds, ['c1']);
  assert.equal(r.result.applied.length, 1);
});

test('退佣逐人調整：指定金額、不追回；超過原數或查無此人擋下', async () => {
  const bonus = (name, amount) => ({ projectId: P, unitId: 'A1', period: 1, status: 'active', commissionRecordId: 'c1', personKey: name, name, amounts: { indiv: amount }, subtotal: amount, keep: 0, tax: 0, nhi: 0, net: amount });
  const extra = {
    'commissionRecords/c1': { projectId: P, unitId: 'A1', period: 1, status: 'active', type: 'claim', ratioPct: 50, commPct: 3, calc: { thisClaim: 1000, realClaim: 1100, claimKeep: 100, dealAfter: 10 }, snapshot: {} },
    'bonusRecords/b1': bonus('甲', 1000), 'bonusRecords/b2': bonus('乙', 500),
  };
  seed(extra);
  const items = [{ type: 'claim', unitId: 'A1', adjustments: [{ name: '甲', amount: 300 }, { name: '乙', remove: true }] }];
  const r = await run('finance.submit_commission_refund', items, { keep: true });
  const sent = calls.at(-1)[1].refunds[0];
  assert.deepEqual(sent.people.map(p => [p.personKey, p.amounts.indiv]), [['甲', 300]]);
  assert.match(r.rows[0].fields.find(f => f.key === 'adjust').after, /乙 不追回/);
  for (const bad of [{ name: '丙', amount: 1 }, { name: '甲', amount: 2000 }]) {
    await assert.rejects(ops['finance.submit_commission_refund'].prepare(ctx([{ type: 'claim', unitId: 'A1', adjustments: [bad] }])));
  }
});

test('繳款憑證上傳：新增與標記已繳', async () => {
  const folder = 'https://drive.google.com/drive/folders/abcdefghijklmnopqrstuvwxyz0123';
  seed({ 'salesHouseholds/p1_A1': { ...unit('A1', [plan('r1', '簽約金', day(3), 900000)]), driveFolderUrl: folder } });
  await run('finance.mark_payment_paid', [{ unitId: 'A1', recordId: 'r1', file: 'att1' }], { keep: true });
  assert.ok(records('A1')[0].file, '標記已繳附上憑證');
  await run('finance.add_payment', [{ unitId: 'A1', period: '開工款', date: day(0), amount: 100, file: 'att2' }], { keep: true });
  assert.ok(records('A1')[1].file, '新增紀錄附上憑證');
});

test('繳款批次匯入與整批復原', async () => {
  const items = [{ unitId: 'A2', period: '訂金', expectedDate: day(1), expectedAmount: 1000 }, { unitId: 'ZZ', period: '訂金' }];
  const r = await run('finance.import_payments', items);
  assert.equal(r.prepared.rows.filter(x => x.blocked).length, 1);
  assert.equal(records('A2').length, 1);
  await ok(r);
  assert.equal(records('A2').length, 0);
  await run('finance.import_payments', items);
  await run('finance.undo_payment_import', [{}], { keep: true });
  assert.equal(records('A2').length, 0);
});

test('提醒排除人員與測試發送', async () => {
  const r = await run('finance.update_payment_reminder', [{ excludeManagers: ['主管甲'] }]);
  assert.deepEqual(get('projects/p1').paymentReminderSettings.managers.excludedUserKeys, ['m1']);
  await ok(r);
  assert.deepEqual(get('projects/p1').paymentReminderSettings.managers.excludedUserKeys, []);
  const t = await run('finance.send_reminder_test', [{}]);
  assert.equal(t.prepared.irreversible, true);
  assert.equal(calls.at(-1)[1].action, 'sendTest');
});

test('請佣歷史匯入', async () => {
  seed({ 'salesHouseholds/p1_B1': sellable('B1') });
  const items = [{ period: 9, unitId: 'B1', ratioPct: 0.5, bonuses: [{ name: '甲', phone: '0900', net: 100 }] }, { period: 9, unitId: '無此戶', ratioPct: 50 }];
  const r = await run('finance.import_commission_history', items, { keep: true });
  assert.equal(r.prepared.rows.filter(x => x.blocked).length, 1);
  const [name, payload] = calls.at(-1);
  assert.equal(name, 'history');
  assert.equal(payload.claims.length, 1);
  assert.equal(payload.claims[0].ratioPct, 50);
  assert.equal(payload.bonuses[0].net, 100);
});

test('獎金類別、備註、排序、人員扣款設定', async () => {
  const c = await run('finance.manage_bonus_category', [{ action: 'create', label: '新獎金', ratePct: 0.1 }]);
  const saved = () => get('commissionSettings/p1')?.bonusCategories || collect('commissionSettings').find(x => x.bonusCategories).bonusCategories;
  assert.ok(saved().some(x => x.label === '新獎金'));
  await ok(c);
  assert.ok(!saved().some(x => x.label === '新獎金'));
  const n = await run('finance.set_bonus_period_notes', [{ period: 1, person: '甲', notes: ['備註'] }]);
  await ok(n);
  const o = await run('finance.set_commission_sort', [{ personNames: ['甲'], unitSort: 'contractDate' }]);
  assert.equal(get('commissionSettings/p1__unitOrder').unitSort, 'contractDate');
  await ok(o);
  assert.equal(get('commissionSettings/p1__unitOrder').unitSort, 'unit');
  seed({ 'salesPersonnel/p1_乙_0911': { projectId: P, name: '乙', phone: '0911', order: 20 } });
  const p = await run('finance.reorder_personnel', [{ names: ['乙'] }], { keep: true });
  assert.equal(get('salesPersonnel/p1_乙_0911').order, 10);
  await ok(p);
  assert.equal(get('salesPersonnel/p1_乙_0911').order, 20);
  await run('finance.manage_personnel', [{ action: 'update', personId: 'p1_甲_0900', bonusSegments: [{ keepPct: 10, inDate: '2026/01/01' }] }]);
  assert.equal(get('salesPersonnel/p1_甲_0900').bonusConfig.keepPct, 10);
});

test('實價登錄、試算表同步、合約製作範本', async () => {
  const r = await run('finance.update_real_price_settings', [{ section: 'signDefaults', key: 'defaultContractType', value: '配套' }]);
  assert.equal(get('projects/p1').realPriceReport.signDefaults.defaultContractType, '配套');
  await ok(r);
  assert.equal(get('projects/p1').realPriceReport.signDefaults.defaultContractType, '一般合約');
  const s = await run('finance.sync_sheet', [{ kind: 'sales', url: 'https://docs.google.com/spreadsheets/d/abc123/edit', sheetName: '銷控' }]);
  assert.equal(s.prepared.irreversible, true);
  assert.equal(calls.at(-1)[1].spreadsheetId, 'abc123');
  const c = await run('finance.manage_contract_doc_template', [{ action: 'create', name: '範本甲' }]);
  assert.equal(collect('contractDocTemplates').length, 1);
  await ok(c);
  assert.equal(collect('contractDocTemplates').length, 0);
  store.set('contractDocTemplates/a', { name: '甲', description: '', config: {} });
  const d = await run('finance.manage_contract_doc_template', [{ action: 'delete', templateId: 'a' }], { keep: true });
  await ok(d);
  assert.equal(get('contractDocTemplates/a').name, '甲');
});

// ───────── 資料在預覽後被他人改過：一律不可覆蓋 ─────────

const set = (p, data) => store.set(p, { ...get(p), ...data });
const rec = (id, data) => { house('A1').paymentRecords = records('A1').map(x => (x.id === id ? { ...x, ...data, updatedAt: 'z' } : x)); };
const settingsDoc = data => store.set('commissionSettings/p1', data);
const STALE = [
  ['finance.update_payment', [{ unitId: 'A1', recordId: 'r1', expectedAmount: 1 }], () => rec('r1', { note: 'x' })],
  ['finance.delete_payment', [{ unitId: 'A1', recordId: 'r1' }], () => rec('r1', { note: 'x' })],
  ['finance.mark_payment_paid', [{ unitId: 'A1', recordId: 'r1' }], () => rec('r1', { note: 'x' })],
  ['finance.generate_payment_plan', [{ unitId: 'A2', templateName: '一般' }], () => { house('A2').paymentRecords = [plan('z', '訂金', day(1), 1)]; }],
  ['finance.expand_company_loan', [{ unitId: 'A1', loanName: '15%三年', firstDate: day(30) }], () => rec('r2', { note: 'x', expectedAmount: 1300000 })],
  ['finance.update_payment_reminder', [{ sendHour: 10 }], () => set('projects/p1', { paymentReminderSettings: { sendHour: 12 } })],
  ['finance.manage_payment_template', [{ action: 'update', templateId: 't1', templateName: '改' }], () => set('paymentTermTemplates/t1', { templateName: '別人' })],
  ['finance.edit_payment_item', [{ templateId: 't1', action: 'update', itemId: 'i1', conditionalValue: 90 }], () => set('paymentTermTemplates/t1', { items: [{ ...get('paymentTermTemplates/t1').items[0], conditionalValue: 80 }] })],
  ['finance.manage_loan_template', [{ action: 'update', loanName: '15%三年', annualRate: 3 }], () => set('companyLoanTemplates/l1', { annualRate: 5 })],
  ['finance.update_project_settings', [{ remitNoteText: '新' }], () => set('projects/p1', { paymentDocSettings: { remitNoteText: '別人' } })],
  ['finance.manage_sales_status', [{ action: 'update', statusName: '可售', order: 99 }], () => set('salesParameters/s1', { order: 50 })],
  ['finance.manage_personnel', [{ action: 'update', personId: 'p1_甲_0900', email: 'a@b.c' }], () => set('salesPersonnel/p1_甲_0900', { email: 'other@b.c' })],
  ['finance.submit_commission', [{ type: 'claim', unitId: 'B1' }], () => set('salesHouseholds/p1_B1', { price_transaction_house: 1700 })],
  ['finance.submit_commission_refund', [{ type: 'claim', unitId: 'A1' }], () => set('commissionRecords/c1', { calc: { thisClaim: 999, realClaim: 999 } })],
  ['finance.import_commission_history', [{ period: 9, unitId: 'B1', ratioPct: 50 }], () => set('salesHouseholds/p1_B1', { price_transaction_house: 1700 })],
  ['finance.edit_commission_record', [{ recordId: 'c1', type: 'claim', field: 'note', value: '新' }], () => set('commissionRecords/c1', { note: '別人' })],
  ['finance.void_commission_record', [{ recordId: 'c1', type: 'claim', reason: '錯' }], null],
  ['finance.void_commission_period', [{ period: 1, type: 'claim', reason: '錯' }], () => store.set('commissionRecords/c9', { projectId: P, unitId: 'A2', period: 1, status: 'active' })],
  ['finance.manage_commission_plan', [{ action: 'rename', planId: 'general', name: '改名' }], () => store.set('commissionPlans/p1__general', { projectId: P, id: 'general', planId: 'general', name: '別人改的' })],
  ['finance.update_commission_settings', [{ defaultKeepPct: 7 }], () => settingsDoc({ projectId: P, defaultKeepPct: 8 })],
  ['finance.manage_retention_payout', [{ action: 'delete', payoutId: 'x' }], () => store.delete('retentionPayouts/x')],
  ['finance.manage_bonus_category', [{ action: 'create', label: '新' }], () => settingsDoc({ projectId: P, bonusCategories: [{ key: 'other', label: '別人加的', ratePct: 1, mode: 'role', enabled: true }] })],
  ['finance.set_bonus_period_notes', [{ period: 1, person: '甲', notes: ['a'] }], () => store.set('commissionSettings/p1__bonusNotes_1_0900', { projectId: P, kind: 'periodPersonNotes', period: 1, personKey: '0900', notes: ['別人'] })],
  ['finance.set_commission_sort', [{ unitSort: 'contractDate' }], () => store.set('commissionSettings/p1__personOrder', { personOrder: ['z'] })],
  ['finance.reorder_personnel', [{ names: ['乙'] }], () => set('salesPersonnel/p1_乙_0911', { order: 1 })],
  ['finance.update_real_price_settings', [{ section: 'signDefaults', key: 'defaultContractType', value: '配套' }], () => set('projects/p1', { realPriceReport: { signDefaults: { defaultContractType: '別的' } } })],
  ['finance.manage_contract_doc_template', [{ action: 'rename', templateId: 'a', name: '改' }], () => set('contractDocTemplates/a', { name: '別人' })],
  ['finance.update_price_formula', [{ reset: false, landDecimals: 2 }], () => set('projects/p1', { priceFormulaSettings: { landPriceFormula: { tokens: [{ type: 'number', value: 1 }], rounding: { mode: 'round', decimals: 0 } } } })],
  ['finance.update_payment_logo', [{ file: 'att1' }], () => set('projects/p1', { paymentDocSettings: { logoUrl: 'u', logoPath: 'p' } })],
  ['finance.manage_contract_print_template', [{ action: 'rename', templateId: '套印', name: '新名' }], () => set('contractPrintTemplates/z', { name: '別人改' })],
  ['finance.update_real_price_list', [{ list: 'car', action: 'add' }], () => set('projects/p1', { realPriceReport: { carDefaults: [{ car_price: '1' }] } })],
  ['finance.remove_official_line', [{}], () => store.set('lineAccount/p1', {})],
];
// 沒有「改前值」可比對的操作：純新增、對外發送、整批覆寫，或由後端自行檢查
const NO_STALE = {
  'finance.add_payment': '新增', 'finance.send_reminder_test': '只發給本人', 'finance.sync_sheet': '以目前資料覆寫', 'finance.void_commission_record': '後端檢查是否已作廢',
  'finance.purge_voided_commission': '後端只刪已作廢', 'finance.undo_commission_import': '後端依批次判斷',
  'finance.payoff_company_loan': '下方另測', 'finance.import_payments': '下方另測', 'finance.undo_payment_import': '後端檢查',
};
const staleSeed = () => seed({
  'salesHouseholds/p1_B1': sellable('B1'), 'salesPersonnel/p1_乙_0911': { projectId: P, name: '乙', phone: '0911', order: 20 },
  'retentionPayouts/x': { projectId: P, type: 'owner', amount: 5, planId: 'general' }, 'contractDocTemplates/a': { name: '甲', description: '', config: {} },
  'contractPrintTemplates/z': { projectId: P, name: '套印', pdfPath: 'x.pdf', pages: 1, objects: [] },
});

test('資料被他人改過就不覆蓋', async () => {
  const covered = new Set([...STALE.filter(x => x[2]).map(x => x[0]), ...Object.keys(NO_STALE)]);
  assert.deepEqual(Object.keys(ops).filter(id => !covered.has(id)), []);
  for (const [id, items, mutate] of STALE) {
    if (!mutate) continue;
    staleSeed();
    const prepared = await ops[id].prepare(ctx(items));
    const rows = JSON.parse(JSON.stringify(prepared.rows.filter(r => !r.blocked)));
    assert.ok(rows.length, `${id} 預覽沒有可執行的列：${prepared.rows.map(r => r.blocked)}`);
    mutate();
    const result = await ops[id].execute({ ...ctx(items), rows });
    assert.equal(result.applied.length, 0, `${id} 不應寫入`);
    assert.ok(result.failed.length, id);
  }
});

test('提前還清與批次匯入：預覽後資料變動不寫入', async () => {
  await run('finance.expand_company_loan', [{ unitId: 'A1', loanName: '15%三年', firstDate: day(30) }]);
  const items = [{ unitId: 'A1' }];
  const payoff = await ops['finance.payoff_company_loan'].prepare(ctx(items));
  house('A1').paymentRecords = records('A1').filter((r, i) => i !== records('A1').length - 1);
  assert.equal((await ops['finance.payoff_company_loan'].execute({ ...ctx(items), rows: payoff.rows })).applied.length, 0);
  seed();
  const input = [{ unitId: 'A1', action: '修改', period: '簽約金', expectedAmount: 5 }];
  const preview = await ops['finance.import_payments'].prepare(ctx(input));
  rec('r1', { note: '別人改' });
  assert.equal((await ops['finance.import_payments'].execute({ ...ctx(input), rows: preview.rows })).applied.length, 0);
});

const pdfOf = async (pages) => {
  const { PDFDocument } = createRequire(import.meta.url)('pdf-lib');
  const d = await PDFDocument.create();
  for (let i = 0; i < pages; i++) d.addPage();
  return new File([await d.save()], 'new.pdf', { type: 'application/pdf' });
};

test('房土比公式：文字解析、試算範例、復原', async () => {
  const items = [{ landFormula: '(成交總價 - 車位總價) × 土地價款比例 ÷ 100', landRounding: 'floor', landDecimals: 0, unitId: 'A1' }];
  const r = await run('finance.update_price_formula', [{ ...items[0], landDecimals: 2 }]);
  assert.equal(get('projects/p1').priceFormulaSettings.landPriceFormula.rounding.mode, 'floor');
  assert.match(r.rows[0].fields.find(f => f.key === 'sample').after, /房屋 \d+/);
  await ok(r);
  assert.equal(get('projects/p1').priceFormulaSettings, null);
  await stale('finance.update_price_formula', items, () => { store.set('projects/p1', { ...get('projects/p1'), priceFormulaSettings: { x: 1 } }); });
  seed();
  for (const bad of [{ landFormula: '亂寫' }, { landFormula: '房屋價款', houseFormula: '土地價款' }, { landFormula: '土地價款 + 1' }, { landFormula: '1 2' }]) {
    await assert.rejects(ops['finance.update_price_formula'].prepare(ctx([bad])));
  }
});

test('付款表 logo：上傳、移除、復原', async () => {
  const items = [{ file: 'att1' }];
  const r = await run('finance.update_payment_logo', items);
  assert.match(get('projects/p1').paymentDocSettings.logoUrl, /logo_/);
  assert.equal(get('projects/p1').paymentDocSettings.remitNoteText, '舊');
  await ok(r);
  assert.equal(get('projects/p1').paymentDocSettings.logoUrl, '');
  await stale('finance.update_payment_logo', items, () => { store.set('projects/p1', { ...get('projects/p1'), paymentDocSettings: { logoUrl: 'u', logoPath: 'p' } }); });
});

test('合約套印範本：改名、換 PDF、刪除', async () => {
  const tpl = { projectId: P, name: '住家', pdfName: 'a.pdf', pdfPath: 'contractPrint/p1/x.pdf', pages: 3, objects: [{ id: 'o1', page: 1 }, { id: 'o2', page: 3 }], removedPages: [] };
  const extra = { 'contractPrintTemplates/x': tpl };
  const two = await pdfOf(2);
  const go = async (items) => {
    const c = { ...ctx(items), loadFile: async () => two };
    const prepared = await ops['finance.manage_contract_print_template'].prepare(c);
    const result = await ops['finance.manage_contract_print_template'].execute({ ...c, rows: prepared.rows });
    return { prepared, result };
  };
  seed(extra);
  const renamed = await go([{ action: 'rename', templateId: '住家', name: '住家B' }]);
  assert.equal(get('contractPrintTemplates/x').name, '住家B');
  assert.deepEqual(await ops['finance.manage_contract_print_template'].undo({ undo: renamed.result.undo, projectId: P, user }), { ok: true });
  assert.equal(get('contractPrintTemplates/x').name, '住家');
  const swapped = await go([{ action: 'replace_pdf', templateId: 'x', file: 'att' }]);
  assert.equal(swapped.prepared.irreversible, true);
  assert.deepEqual(swapped.result.failed, []);
  assert.equal(get('contractPrintTemplates/x').pages, 2);
  assert.equal(get('contractPrintTemplates/x').objects.length, 1);
  seed(extra);
  const removed = await go([{ action: 'delete', templateId: 'x' }]);
  assert.deepEqual(removed.result.failed, []);
  assert.equal(get('contractPrintTemplates/x'), undefined);
  seed(extra);
  const { rows } = await ops['finance.manage_contract_print_template'].prepare(ctx([{ action: 'delete', templateId: 'x' }]));
  store.set('contractPrintTemplates/x', { ...tpl, objects: [] });
  assert.equal((await ops['finance.manage_contract_print_template'].execute({ ...ctx([]), rows })).applied.length, 0);
});

test('實價登錄土地／車位清單', async () => {
  const items = [{ list: 'car', action: 'add', values: [{ key: 'car_floorc', value: '地下二樓' }, { key: 'car_price', value: '1500000' }] },
    { list: 'land', action: 'add', values: [{ key: 'land_x45c', value: '台北市' }, { key: 'land_rightc', value: '全部' }, { key: 'land_no', value: '1' }] }];
  const r = await run('finance.update_real_price_list', items);
  const saved = () => get('projects/p1').realPriceReport;
  assert.equal(saved().carDefaults[0].car_floor, 'B2');
  assert.equal(saved().carDefaults[0].car_type, '1');
  assert.equal(saved().landDefaults[0].land_x45, 'A');
  assert.equal(saved().landDefaults[0].land_right, 'A');
  const u = await run('finance.update_real_price_list', [{ list: 'car', action: 'delete', index: 1 }], { keep: true });
  assert.equal(saved().carDefaults.length, 0);
  await ok(u);
  assert.equal(saved().carDefaults.length, 1);
  await ok(r);
  assert.equal(saved().carDefaults.length, 0);
  await stale('finance.update_real_price_list', [items[0]], () => { store.set('projects/p1', { ...get('projects/p1'), realPriceReport: { carDefaults: [{ car_price: '1' }] } }); });
});

test('移除官方 LINE：綁定數變動就不移除', async () => {
  const r = await ops['finance.remove_official_line'].prepare((seed(), ctx([{}])));
  assert.equal(r.irreversible, true);
  const done = await ops['finance.remove_official_line'].execute({ ...ctx([{}]), rows: r.rows });
  assert.deepEqual(done.failed, []);
  assert.ok(calls.some(c => c[1] === 'accountRemove'));
  await stale('finance.remove_official_line', [{}], () => { store.set('lineAccount/p1', {}); });
});
