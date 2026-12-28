// AI 助理：請佣與繳款的查詢工具（假 Firestore）
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHarness } = require('./helpers/avatarHarness.cjs');
const finance = require('../aiAvatar/domains/finance');

const paid = { id: 'r1', period: '訂金', date: '2026-01-05', amount: 100000, expectedDate: '', expectedAmount: null, note: '', createdAt: 'c', updatedAt: 'u' };
const due = { id: 'r2', period: '簽約金', date: '', amount: null, expectedDate: '2026-01-10', expectedAmount: 900000, note: '', createdAt: 'c', updatedAt: 'u' };

function setup() {
  const h = createHarness({
    domains: [finance],
    seed: {
      'salesHouseholds/p1_A1': { projectId: 'p1', unitId: 'A1', building: 'A', floor: '1', buyerName: '王小明', salesperson: ['阿一'], salesStatus_backend: '已簽約', paymentRecords: [paid, due] },
      'paymentTermTemplates/t1': { projectId: 'p1', templateName: '一般', enabled: true, buyerType: '非首購', items: [] },
      'contractPrintTemplates/c1': { projectId: 'p1', name: '合約' },
      'salesParameters/s1': { projectId: 'p1', statusName: '可售', colorCode: '#FFFFFF', order: 10 },
      'salesPersonnel/x': { projectId: 'p1', name: '阿一', phone: '0900', order: 10 },
      'commissionRecords/k1': { projectId: 'p1', unitId: 'A1', period: 1, status: 'active', type: 'claim', ratioPct: 50, calc: { thisClaim: 100 }, snapshot: { buyerName: '王小明' } },
      'bonusRecords/b1': { projectId: 'p1', unitId: 'A1', period: 1, status: 'active', name: '阿一', personKey: '0900', actual: 10 },
      'projects/p1': { name: '測試一' },
    },
  });
  h.user('admin', { roles: ['系統管理員'], permissions: { p1: ['AI 助理', '銷控系統', '請佣獎金', '報價系統'] } });
  h.user('quote', { permissions: { p1: ['AI 助理', '報價系統'] } });
  return h;
}

const CASES = [
  ['finance_payment_status', {}],
  ['finance_payment_records', {}],
  ['finance_payment_due', {}],
  ['finance_payment_logs', { unitId: 'A1' }],
  ['finance_sales_settings', { section: 'status' }],
  ['finance_personnel', {}],
  ['finance_payment_terms', { kind: 'templates' }],
  ['finance_contract_templates', { kind: 'contract_print' }],
  ['finance_commission_records', { kind: 'claim' }],
  ['finance_commission_bonus', {}],
  ['finance_commission_config', { what: 'plans' }],
];

test('每個查詢工具都有測試', () => {
  assert.deepEqual(CASES.map(c => c[0]).sort(), finance.tools.map(t => t.name).sort());
});

for (const [name, args] of CASES) {
  test(`${name}：有權限可查、沒有權限被擋`, async () => {
    const h = setup();
    const result = await h.tool('admin', name, args, { projectId: 'p1' });
    assert.equal(result.error, undefined);
    if (!['finance_payment_logs'].includes(name)) assert.ok(result.all?.length, `${name} 應有資料`);
    // 只有報價權限（非管理員）：銷控、請佣都看不到；到期清單本來就開放給報價權限（只看自己的戶別）
    h.user('none', { permissions: { p1: ['AI 助理'] } });
    const denied = await h.tool(name === 'finance_payment_due' ? 'none' : 'quote', name, args, { projectId: 'p1' });
    assert.ok(denied.error, `${name} 不應可查`);
  });
}

test('請佣權限與銷控權限分開', async () => {
  const h = setup();
  h.user('commission', { permissions: { p1: ['AI 助理', '請佣獎金'] } });
  assert.equal((await h.tool('commission', 'finance_commission_records', { kind: 'claim' }, { projectId: 'p1' })).error, undefined);
  assert.ok((await h.tool('commission', 'finance_payment_status', {}, { projectId: 'p1' })).error);
});

test('歷史匯入：第二個資料集依期別與戶別掛成獎金明細，對不到的列擋下', () => {
  const { attachRows } = require('../aiAvatar/core/datasets');
  const ds = { columns: ['期別', '戶別', '人員姓名', '銷售個獎'], rows: [{ 期別: '1', 戶別: 'A1', 人員姓名: '甲', 銷售個獎: '100' }] };
  const spec = { param: 'bonuses', join: [{ param: 'period', column: '期別' }, { param: 'unitId', column: '戶別' }], map: { name: '人員姓名' }, collect: { param: 'amounts', nameKey: 'category', valueKey: 'amount', columns: ['銷售個獎'] } };
  const items = attachRows([{ period: 1, unitId: 'A1' }, { period: 1, unitId: 'A2' }], ds, spec);
  assert.deepEqual(items[0].bonuses, [{ name: '甲', amounts: [{ category: '銷售個獎', amount: 100 }] }]);
  assert.equal(items[1].bonuses, undefined);
  assert.throws(() => attachRows([{ period: 2, unitId: 'A1' }], ds, spec), /對不到/);
});
