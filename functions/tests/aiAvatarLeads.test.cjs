// AI 分身：客資與賞屋的查詢工具與權限
const test = require('node:test');
const assert = require('node:assert/strict');
const { Timestamp } = require('@google-cloud/firestore');
const { createHarness } = require('./helpers/avatarHarness.cjs');
const leads = require('../aiAvatar/domains/leads');

const at = s => Timestamp.fromDate(new Date(`${s}+08:00`));
const AVATAR = 'AI 分身';
const sub = (name, phone, extra = {}) => ({ 銷售人員: name, 銷售人員電話: phone, submittedAt: at('2026-12-01T10:00:00'), ...extra });

const harness = () => createHarness({
  domains: [leads],
  seed: {
    'vipGuests/g1': {
      projectId: 'p1', allProjectIds: ['p1'], phone: '0911000001', latestName: '王一', latestSalesName: 's1', latestSalesPhone: 's1',
      profile: { 從何得知本建案: ['網路'], 居住城市: '台中市' }, submissions: [sub('s1', 's1')],
      interactionLogs: [{ logId: 'L1', date: '2026-12-10', content: '看屋', recorderName: 's1', tags: { interactionType: '現場介紹', rating: 'A' }, counterNotes: [{ content: '內部備註', visibleToSales: false }] }],
    },
    'vipGuests/g2': {
      projectId: 'p1', allProjectIds: ['p1'], phone: '0911000002', latestName: '李二', latestSalesName: 's2', latestSalesPhone: 's2',
      submissions: [sub('s2', 's2'), sub('s1x', 's9')],
    },
    'leads/l1': { projectId: 'p1', name: '甲', phone: '0922000001', assignedTo: 's1', assignedName: 's1', isDeleted: false, status: '', assignedAt: at('2026-12-02T10:00:00'), createdAt: at('2026-12-02T10:00:00') },
    'leads/l2': { projectId: 'p1', name: '乙', phone: '0922000002', assignedTo: 's2', assignedName: 's2', isDeleted: false, status: '未接', assignedAt: at('2026-12-03T10:00:00'), createdAt: at('2026-12-03T10:00:00') },
    'leads/l1/contactLogs/c1': { status: '未接', note: '沒接', createdBy: 's1', createdAt: at('2026-12-04T10:00:00') },
    'viewing_reservations/r1': { projectId: 'p1', status: 'active', customerName: '甲', customerPhone: '0922000001', salesId: 's1', salesName: 's1', type: '新客', reservationTime: at('2027-01-05T14:00:00') },
    'customFormTemplates/f1': { projectId: 'p1', formName: '客變調查' },
    'customFormSubmissions/x1': { projectId: 'p1', formId: 'f1', unitId: 'A-1', data: { q1: '是' }, submittedAt: at('2026-12-05T10:00:00') },
  },
})
  .user('counter', { permissions: { p1: [AVATAR, '客資系統-櫃台'] } })
  .user('s1', { permissions: { p1: [AVATAR, '客資系統-銷售'] } })
  .user('s2', { permissions: { p1: [AVATAR, '客資系統-銷售'] } })
  .user('sales', { permissions: { p1: [AVATAR, '銷控系統'] } });
const P = { projectId: 'p1' };

test('沒有客資權限的人看不到客資工具；銷控人員只有表單', async () => {
  const h = harness();
  const names = async k => { const c = await h.context(k, P); return c.registry.toolsFor(c.access).map(t => t.name); };
  assert.deepEqual(await names('sales'), ['leads_form_responses']);
  assert.ok(!(await names('s1')).includes('leads_vip_arbitration'));
  assert.ok((await names('counter')).includes('leads_vip_arbitration'));
  assert.match((await h.tool('sales', 'leads_find_leads', {}, P)).error, /沒有/);
  assert.match((await h.tool('s1', 'leads_form_responses', {}, P)).error, /沒有/);
});

test('客戶清單與完整資料：銷售只看自己的，櫃台備註不外流', async () => {
  const h = harness();
  assert.equal((await h.tool('counter', 'leads_find_customers', {}, P)).all.length, 3);
  assert.deepEqual((await h.tool('s1', 'leads_find_customers', {}, P)).all.map(r => r.姓名), ['王一']);
  const own = await h.tool('s1', 'leads_customer_detail', { customer: '王一' }, P);
  assert.equal(own.all[0].紀錄編號, 'L1');
  assert.equal(own.all[0].櫃台備註, '');
  assert.equal((await h.tool('counter', 'leads_customer_detail', { customer: 'g1' }, P)).all[0].櫃台備註, '內部備註');
  assert.match((await h.tool('s1', 'leads_customer_detail', { customer: '0911000002' }, P)).note, /查無/);
});

test('來客統計與歸屬待辦', async () => {
  const h = harness();
  const media = await h.tool('counter', 'leads_visit_stats', { dimension: '從何得知本建案' }, P);
  assert.equal(media.all.find(r => r.從何得知本建案 === '網路').客戶數, 1);
  const sum = await h.tool('s1', 'leads_visit_stats', { from: '2026-12-01', to: '2026-12-31' }, P);
  assert.deepEqual([sum.all[0].來訪組數, sum.all[0].新客], [1, 1]);
  assert.deepEqual((await h.tool('counter', 'leads_vip_arbitration', {}, P)).all.map(r => r.客戶編號), ['g2']);
});

test('名單、回報紀錄與回報率：銷售只看指派給自己的', async () => {
  const h = harness();
  assert.equal((await h.tool('counter', 'leads_find_leads', {}, P)).all.length, 2);
  assert.deepEqual((await h.tool('s1', 'leads_find_leads', {}, P)).all.map(r => r.姓名), ['甲']);
  assert.deepEqual((await h.tool('counter', 'leads_find_leads', { status: ['未處理'] }, P)).all.map(r => r.名單編號), ['l1']);
  assert.match((await h.tool('s1', 'leads_find_leads', { deleted: true }, P)).note, /僅櫃台/);
  const detail = await h.tool('s1', 'leads_lead_detail', { lead: '0922000001' }, P);
  assert.equal(detail.all[0].內容, '沒接');
  assert.equal(detail.賞屋預約.length, 1);
  assert.match((await h.tool('s2', 'leads_lead_detail', { lead: 'l1' }, P)).note, /查無/);
  const stats = await h.tool('counter', 'leads_sales_stats', {}, P);
  assert.equal(stats.all.find(r => r.銷售 === 's2')['回報率%'], 100);
  assert.equal((await h.tool('s1', 'leads_sales_stats', {}, P)).all.length, 1);
});

test('賞屋預約、選項與表單回覆', async () => {
  const h = harness();
  assert.equal((await h.tool('s2', 'leads_find_reservations', { from: '2027-01-01' }, P)).all[0].預約編號, 'r1');
  assert.equal((await h.tool('s2', 'leads_find_reservations', { from: '2027-01-01', mine: true }, P)).all.length, 0);
  const opt = await h.tool('counter', 'leads_options', {}, P);
  assert.equal(opt.all.find(r => r.姓名 === 's1').名單數, 1);
  assert.ok(opt.聯絡狀況選項.includes('未接'));
  assert.equal((await h.tool('sales', 'leads_form_responses', {}, P)).all[0].回覆數, 1);
  assert.equal((await h.tool('sales', 'leads_form_responses', { formName: '客變' }, P)).all[0].回覆編號, 'x1');
});

test('修改提案依權限擋下', async () => {
  const h = harness();
  assert.match((await h.propose('s1', 'leads.reassign', [{ lead: 'l1', salesName: 's2' }], P)).error, /沒有/);
  assert.match((await h.propose('s1', 'leads.trash_lead', [{ lead: 'l1' }], P)).error, /沒有/);
  assert.match((await h.propose('sales', 'leads.add_reservation', [{ customerName: 'x', customerPhone: '0900000000', time: '2027-01-01 10:00' }], P)).error, /沒有/);
  assert.equal((await h.propose('counter', 'leads.reassign', [{ lead: 'l1', salesName: 's2' }], P)).ok, true);
});

test('每個工具與操作：沒有對應權限一律拒絕', async () => {
  const h = harness().user('none', { permissions: { p1: [AVATAR] } });
  for (const t of leads.tools) {
    assert.match((await h.tool('none', t.name, { lead: 'l1', customer: 'g1' }, P)).error || '', /沒有/, t.name);
  }
  const c = await h.context('none', P);
  for (const o of leads.operations) {
    assert.equal(c.access.can(o.requires, 'p1'), false, o.id);
    const r = await h.propose('none', o.id, [{}], P);
    assert.ok(r.error && !r.proposal, o.id);
  }
});

test('客戶清單照頁面範圍，匯出只給櫃台', async () => {
  const h = harness().user('boss', { roles: ['超級管理員'], permissions: { p1: [AVATAR] } });
  const context = await h.context('boss', P);
  const domain = require('../aiAvatar/agent');
  for (const [key, expected] of [['counter', false], ['s1', true]]) {
    const ctx = await h.turn(key, P);
    const tool = ctx.registry.toolsFor(ctx.access).find(t => t.name === 'leads_find_customers');
    const result = await domain.runDomainTool(ctx, tool, {});
    assert.equal(ctx.datasets.get(result.datasetId).noExport, expected, key);
  }
  if (context.registry.toolsFor(context.access).some(t => t.name === 'leads_find_customers')) {
    assert.equal((await h.tool('boss', 'leads_find_customers', {}, P)).all.length, 0);
  }
});
