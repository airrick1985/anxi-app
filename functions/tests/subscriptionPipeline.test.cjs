// 訂閱管理跟進流程：專案服務（交付驗收）、未成交、報價單編號，以及每日提醒涵蓋專案服務。
const test = require('node:test');
const assert = require('node:assert/strict');
const { db, loadIndex } = require('./helpers/loadIndexOffline.cjs');
const p = require('../utils/subscriptionPipeline');

const saved = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {}; console.warn = () => {}; console.error = () => {};
const index = loadIndex();
test.after(() => Object.assign(console, saved));

const TODAY = '2026-12-21';
const done = (key, date, extra = {}) => ({ ...p.newStep(key), status: 'done', date, ...extra });

// 訂金（回簽後）＋尾款（交付後 30 天）
function serviceCycle() {
  const cycle = p.createCycle(1, 'service');
  cycle.installments = p.buildInstallments([
    { label: '訂金', mode: 'percent', value: 50, base: 'signed', offset: 0, offsetUnit: 'day' },
    { label: '尾款', mode: 'percent', value: 50, base: 'delivered', offset: 30, offsetUnit: 'day' },
  ], 105001);
  return cycle;
}

function closeInstallment(inst, date) {
  inst.steps = { invoice: done('invoice', date), submitted: done('submitted', date), cashed: done('cashed', date) };
}

test('專案服務的輪次用交付驗收取代系統啟用', () => {
  const cycle = serviceCycle();
  assert.deepEqual(Object.keys(cycle.steps), ['quote', 'signed', 'delivered']);
  assert.deepEqual(p.cycleStepKeys(cycle), ['quote', 'signed', 'delivered']);
  assert.deepEqual(Object.keys(p.normalizeCycle(JSON.parse(JSON.stringify(cycle))).steps), ['quote', 'signed', 'delivered']);
  assert.deepEqual(cycle.installments.map(i => i.amount), [52501, 52500]);
});

test('訂閱輪次維持報價／回簽／啟用', () => {
  const cycle = p.createCycle(1);
  assert.equal(cycle.kind, undefined);
  assert.deepEqual(Object.keys(cycle.steps), ['quote', 'signed', 'activated']);
  assert.deepEqual(Object.keys(p.normalizeCycle({ id: 'x', no: 1 }).steps), ['quote', 'signed', 'activated']);
  cycle.steps.quote = done('quote', '2026-12-01');
  cycle.steps.signed = done('signed', '2026-12-05');
  assert.equal(p.cycleSummary(cycle, {}, TODAY).stage, 'activated');
  assert.equal(p.canOperate(cycle, 'activated'), true);
});

test('專案服務：回簽後的訂金不必等交付，交付後的尾款要等交付', () => {
  const cycle = serviceCycle();
  const [deposit, final] = cycle.installments;
  assert.equal(p.cycleSummary(cycle, {}, TODAY).stage, 'quote');
  cycle.steps.quote = done('quote', '2026-12-01');
  assert.equal(p.cycleSummary(cycle, {}, TODAY).stage, 'signed');
  assert.equal(p.canOperate(cycle, 'delivered'), false);
  assert.equal(p.canOperate(cycle, 'invoice', deposit), false);

  cycle.steps.signed = done('signed', '2026-12-10');
  const resolved = p.resolveDueDates(cycle).cycle;
  assert.equal(resolved.installments[0].dueDate, '2026-12-10');
  assert.equal(resolved.installments[1].dueDate, '');
  assert.equal(p.canOperate(cycle, 'delivered'), true);
  assert.equal(p.canOperate(cycle, 'invoice', deposit), true);
  assert.equal(p.canOperate(cycle, 'invoice', final), false);
  // 訂金到請款日 → 待開票
  assert.equal(p.cycleSummary(resolved, {}, TODAY).stage, 'invoice');

  // 訂金收完、尚未交付 → 待交付
  closeInstallment(deposit, '2026-12-12');
  let summary = p.cycleSummary(cycle, {}, TODAY);
  assert.equal(summary.stage, 'delivered');
  assert.equal(summary.action, '交付驗收');
  assert.equal(p.quoteStatusOf(cycle, {}, TODAY), 'won');

  cycle.steps.delivered = done('delivered', '2026-12-15');
  assert.equal(p.canOperate(cycle, 'invoice', final), true);
  assert.equal(p.computeDueDate(final, cycle), '2027-01-14');
  summary = p.cycleSummary(p.resolveDueDates(cycle).cycle, {}, TODAY);
  assert.equal(summary.stage, 'request');
  assert.equal(summary.installmentNo, 2);

  closeInstallment(final, '2027-01-20');
  assert.equal(p.cycleSummary(cycle, {}, TODAY).stage, 'done');
  assert.equal(p.quoteStatusOf(cycle, {}, TODAY), 'done');
});

test('專案服務的撤銷規則', () => {
  const cycle = serviceCycle();
  const [deposit, final] = cycle.installments;
  cycle.steps.quote = done('quote', '2026-12-01');
  cycle.steps.signed = done('signed', '2026-12-10');
  assert.equal(p.canUndo(cycle, 'quote'), false);
  assert.equal(p.canUndo(cycle, 'signed'), true);
  deposit.steps.invoice = done('invoice', '2026-12-11');
  assert.equal(p.canUndo(cycle, 'signed'), false);
  cycle.steps.delivered = done('delivered', '2026-12-15');
  // 訂金已有進度不影響撤銷交付；尾款有進度才擋
  assert.equal(p.canUndo(cycle, 'delivered'), true);
  final.steps.invoice = done('invoice', '2026-12-16');
  assert.equal(p.canUndo(cycle, 'delivered'), false);
});

test('未成交：只有已報價未回簽可標記，標記後所有步驟停用', () => {
  const cycle = serviceCycle();
  assert.equal(p.canMarkLost(cycle), false);
  cycle.steps.quote = done('quote', '2026-12-01');
  assert.equal(p.canMarkLost(cycle), true);
  assert.equal(p.quoteStatusOf(cycle, {}, TODAY), 'pending');

  cycle.lost = { date: '2026-12-20', reason: '預算不足' };
  const summary = p.cycleSummary(cycle, {}, TODAY);
  assert.equal(summary.stage, 'lost');
  assert.equal(summary.overdue, false);
  assert.equal(summary.hint, '2026-12-20 · 預算不足');
  assert.equal(p.quoteStatusOf(cycle, {}, TODAY), 'lost');
  assert.equal(p.canMarkLost(cycle), false);
  assert.equal(p.canOperate(cycle, 'signed'), false);
  assert.equal(p.canUndo(cycle, 'quote'), false);

  const signed = serviceCycle();
  signed.steps.quote = done('quote', '2026-12-01');
  signed.steps.signed = done('signed', '2026-12-02');
  assert.equal(p.canMarkLost(signed), false);
});

test('報價單編號：Q-年月-三碼流水號', () => {
  assert.equal(p.quoteNoMonth('2026-12-21'), '202612');
  assert.equal(p.quoteNoMonth(''), '');
  assert.equal(p.formatQuoteNo('202612', 7), 'Q-202612-007');
  assert.equal(p.formatQuoteNo('202612', 1234), 'Q-202612-1234');
});

test('每日提醒涵蓋專案服務，未成交的不再提醒', async () => {
  const nodemailer = require('nodemailer');
  const mails = [];
  const originalCreate = nodemailer.createTransport;
  nodemailer.createTransport = () => ({ sendMail: async (m) => { mails.push(m); } });
  test.after(() => { nodemailer.createTransport = originalCreate; });

  const today = p.taiwanToday();
  const longAgo = p.addDays(today, -10);
  const quoted = (lost) => {
    const cycle = p.createCycle(1, 'service');
    cycle.steps.quote = done('quote', longAgo);
    cycle.lost = lost;
    return cycle;
  };
  // 訂金已過請款日未送件
  const late = serviceCycle();
  late.steps.quote = done('quote', longAgo);
  late.steps.signed = done('signed', longAgo);

  db.store.clear();
  db.store.set('users/admin', { roles: ['超級管理員'], email: 'admin@example.com' });
  db.store.set('subscriptions/s1', { projectName: '訂閱建案', systemFunction: '銷控系統', contactName: '甲', cycles: [(() => {
    const c = p.createCycle(1);
    c.steps.quote = done('quote', longAgo);
    return c;
  })()] });
  db.store.set('serviceProjects/v1', { serviceName: '客製報表', billTo: { name: '乙公司' }, contactName: '乙', cycles: [quoted(null)] });
  db.store.set('serviceProjects/v2', {
    serviceName: '不做了', billTo: { name: '丙公司' }, contactName: '丙', nextFollowUpDate: longAgo,
    cycles: [quoted({ date: today, reason: '預算不足' })],
  });
  db.store.set('serviceProjects/v3', { serviceName: '網站製作', billTo: { name: '丁公司' }, contactName: '丁', cycles: [late] });

  const result = await index.manualTriggerSubscriptionPaymentReminder.run({ data: { adminKey: 'admin' } });
  assert.equal(result.sent, 3);
  assert.equal(mails.length, 1);
  const html = mails[0].html;
  assert.match(html, /報價未回簽（2）/);
  assert.match(html, /乙公司/);
  assert.match(html, /客製報表/);
  assert.match(html, /訂閱建案/);
  assert.match(html, /已過請款日未送件（1）/);
  assert.match(html, /丁公司/);
  assert.doesNotMatch(html, /丙公司/);
  assert.doesNotMatch(html, /今日待跟進/);

  // 去重紀錄回寫到各自的集合
  assert.equal(db.store.get('serviceProjects/v1').cycles[0].reminders.unsigned, today);
  assert.equal(db.store.get('subscriptions/s1').cycles[0].reminders.unsigned, today);
  assert.equal(db.store.get('serviceProjects/v2').cycles[0].reminders.unsigned, '');
  const sent = db.store.get('serviceProjects/v3').cycles[0].installments[0];
  assert.equal(sent.remindersSent.late, today);
  assert.equal(sent.dueDate, longAgo);

  // 同一天再跑一次不重複寄
  const again = await index.manualTriggerSubscriptionPaymentReminder.run({ data: { adminKey: 'admin' } });
  assert.equal(again.sent, 0);
  assert.equal(mails.length, 1);
});
