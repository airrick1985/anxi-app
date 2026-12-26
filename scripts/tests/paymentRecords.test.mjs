// 繳款紀錄前端：期款試算、Excel 讀寫、修改銷控的差異、公司借貸前後端試算一致
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks, createRequire } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@/api' || specifier === '@/utils/staffIdentity') return { url: 'data:text/javascript,export const paymentRecordsApi = async (p) => globalThis.__api(p); export const staffIdentity = async () => ({ userKey: "u1", sessionId: "s" });', shortCircuit: true };
    if (!specifier.startsWith('@/')) return nextResolve(specifier, context);
    return nextResolve(new URL(`../../src/${specifier.slice(2)}.js`, import.meta.url).href, context);
  },
});
const { planChoices, estimatePlan, PLAN_CONTRACT, PLAN_NONE } = await import('../../src/utils/paymentPlanEstimate.js');
const { buildPaymentWorkbook, excelRows, parsePaymentFile, EXCEL_COLUMNS } = await import('../../src/utils/paymentExcel.js');
const { callPayments, diffEditedRecords, markPaymentRecordPaid } = await import('../../src/utils/paymentRecordActions.js');
const { paymentRecordVersion } = await import('../../src/utils/paymentRecordStatus.js');
const { buildCompanyLoanSchedule } = await import('../../src/utils/companyLoanCalculation.js');
const { buildSchedule } = createRequire(import.meta.url)('../../functions/payments/loan.js');

const item = (name, pct, extra = {}) => ({ id: name, name, parentId: null, formula: `總價*${pct}/100`, roundingMethod: '四捨五入', roundingValue: 1, ...extra });
const template = (id, buyerType, items, extra = {}) => ({ id, templateName: id, paymentCategory: '一般期款', propertyType: '住家', buyerType: [buyerType], items, ...extra });
const first = template('first', '首購', [item('訂金', 5), item('簽約款', 10), item('貸款', 85)]);
const repeat = template('repeat', '非首購', [item('訂金', 5), item('自備款', 25), item('貸款', 70)]);
const unit = extra => ({ unitId: 'A1', buyerName: '王小明', dealYuan: 20000000, propertyType: '住家', isFirstTimeBuyer: true, contractType: '', packageHouseWan: 0, contractDocData: null, ...extra });

test('沒有合約期款時，依首購與否選範本並算出每期金額', () => {
  const { choice, options } = planChoices(unit(), [first, repeat], {});
  assert.equal(choice, 'first');
  assert.deepEqual(options.map(o => [o.value, o.matched]), [['first', true], ['repeat', false], [PLAN_NONE, true]]);
  assert.deepEqual(estimatePlan(unit(), 'first', [first, repeat], {}), [{ period: '訂金', amount: 1000000 }, { period: '簽約款', amount: 2000000 }, { period: '貸款', amount: 17000000 }]);
  assert.equal(planChoices(unit({ isFirstTimeBuyer: false }), [first, repeat], {}).choice, 'repeat');
  assert.deepEqual(estimatePlan(unit(), PLAN_NONE, [first], {}), []);
});

test('已存合約期款優先；沒有成交價只能不帶入；範本不完整不影響其他戶', () => {
  const signed = unit({ contractDocData: { manualRows: [{ key: 'a', name: '簽約金', amount: 300 }] } });
  assert.equal(planChoices(signed, [first], {}).choice, PLAN_CONTRACT);
  assert.equal(estimatePlan(signed, PLAN_CONTRACT, [first], {})[0].amount, 3000000);
  const noPrice = planChoices(unit({ dealYuan: 0 }), [first], {});
  assert.deepEqual([noPrice.choice, noPrice.options.length], [PLAN_NONE, 1]);
  const { warn } = console; console.warn = () => {};
  assert.deepEqual(estimatePlan(unit(), 'broken', [template('broken', '首購', [{ id: 'x', name: '訂金' }])], {}), []);
  console.warn = warn;
});

test('配套戶：本約以配套房屋總價計算，配套價格另用配套期款範本', () => {
  const decoration = template('deco', '首購', [item('裝修款', 100, { formula: '配套金額*100/100' })], { paymentCategory: '配套期款' });
  const rows = estimatePlan(unit({ contractType: '配套', packageHouseWan: 1500 }), 'first', [first, decoration], { packageContractTypes: ['配套'] });
  assert.equal(rows.reduce((n, r) => n + r.amount, 0), 20000000);
  assert.equal(rows[0].amount, 750000);
});

const record = extra => ({ id: 'r1', period: '訂金', note: '現金', expectedDate: '2027-01-31', expectedAmount: 100000, date: '', amount: null, planSource: 'manual', ...extra });
const paid = record({ id: 'r2', period: '公司借貸 第1期', date: '2026-12-01', amount: 5000, interest: 200 });
const asFile = async wb => ({ arrayBuffer: async () => wb.xlsx.writeBuffer() });

test('Excel：下載後原樣上傳，內容與系統編號都相同', async () => {
  const rows = excelRows([{ unitId: 'A1', buyerName: '王小明', records: [record(), paid] }, { unitId: 'A2', buyerName: '李大華', records: [], estimate: [{ period: '訂金', amount: 1000000 }] }]);
  const parsed = await parsePaymentFile(await asFile(await buildPaymentWorkbook(rows)));
  assert.deepEqual(parsed[0], { action: '', unitId: 'A1', period: '訂金', expectedDate: '2027-01-31', expectedAmount: '100000', date: '', amount: '', interest: '', note: '現金', key: `r1|${paymentRecordVersion(record())}`, row: 2 });
  assert.deepEqual([parsed[1].date, parsed[1].amount, parsed[1].interest], ['2026-12-01', '5000', '200']);
  assert.deepEqual([parsed[2].unitId, parsed[2].expectedAmount, parsed[2].key], ['A2', '1000000', '']);
});

test('Excel：接受民國年、日期序號、公式結果、欄位換順序；空白列略過', async () => {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('任何名稱');
  ws.addRow(['期別', '戶別', '預計日', '預計金額', '繳款日', '備註']);
  ws.addRow(['訂金', 'A1', '116/1/31', { formula: 'A9*2', result: 5000 }, 46418, { richText: [{ text: '清' }, { text: '空' }] }]);
  ws.addRow([]);
  ws.addRow(['簽約', 'A1', '下個月', 1, '', '']);
  assert.deepEqual(await parsePaymentFile(await asFile(wb)), [
    { unitId: 'A1', period: '訂金', expectedDate: '2027-01-31', expectedAmount: '5000', date: '2027-01-31', note: '清空', row: 2 },
    { unitId: 'A1', period: '簽約', expectedDate: '下個月', expectedAmount: '1', date: '', note: '', row: 4 },
  ]);
  const wrong = new ExcelJS.Workbook(); wrong.addWorksheet('x').addRow(['姓名']);
  await assert.rejects(parsePaymentFile(await asFile(wrong)), /找不到「戶別」和「期別」欄位/);
  await assert.rejects(parsePaymentFile({ arrayBuffer: async () => new ArrayBuffer(8) }), /請使用 .xlsx/);
  assert.equal(EXCEL_COLUMNS.length, 12);
});

test('修改銷控：只送出有變動的欄位，分辨新增、刪除與是否動到已繳', () => {
  const before = [record(), paid, record({ id: 'r3' })];
  assert.deepEqual(diffEditedRecords(before, structuredClone(before)), { items: [], remove: [], touchesPaid: false });
  const edited = [record({ expectedAmount: '100000', note: '' }), paid, { id: 'tmp', period: '追加', date: '', amount: null, expectedDate: '', expectedAmount: 5, planSource: 'manual' }];
  const diff = diffEditedRecords(before, edited);
  assert.deepEqual(diff.items.map(i => [i.id, i.fields, i.source]), [['r1', { note: null }, undefined], [undefined, { period: '追加', expectedAmount: 5 }, 'manual']]);
  assert.deepEqual([diff.remove.map(r => r.id), diff.touchesPaid], [['r3'], false]);
  assert.equal(diffEditedRecords(before, [record(), { ...paid, amount: 6000 }, record({ id: 'r3' })]).touchesPaid, true);
  assert.equal(diffEditedRecords(before, [record(), record({ id: 'r3' })]).touchesPaid, true, '刪除已繳');
  assert.equal(diffEditedRecords(before, [record(), { ...paid, _pendingFile: {} }, record({ id: 'r3' })]).touchesPaid, false, '補上憑證不用原因');
  assert.equal(diffEditedRecords([{ period: '沒有編號' }], [{ period: '沒有編號' }]).items.length, 0);
});

test('呼叫 API：帶身分與範圍、去掉沒填的欄位、錯誤轉成中文', async () => {
  let sent = null;
  globalThis.__api = async (p) => { sent = p; return { records: [] }; };
  await markPaymentRecordPaid({ scope: 'care', projectId: 'p1' }, 'A1', { record: record(), date: '2026-12-24', amount: 50000, interest: undefined, note: '', file: null, balancePlan: { expectedDate: '' }, notify: true });
  assert.deepEqual(sent, { unitId: 'A1', recordId: 'r1', ver: paymentRecordVersion(record()), date: '2026-12-24', amount: 50000, note: '', notify: true, balance: { expectedDate: null }, userKey: 'u1', sessionId: 's', action: 'pay', scope: 'care', projectId: 'p1' });
  globalThis.__api = async () => { throw Object.assign(new Error('internal'), { details: { reason: 'conflict' } }); };
  await assert.rejects(callPayments({ projectId: 'p1' }, 'table'), e => e.message === '連線失敗，請再試一次' && e.reason === 'conflict');
});

test('公司借貸：畫面試算與後端建立的分期完全相同', () => {
  for (const principal of [1200000, 999999, 100001]) {
    for (const [years, periods] of [[1, 12], [2, 24], [3, 6], [5, 60]]) {
      for (const annualRate of [0, 2.5, 3]) {
        for (const amortizationType of ['本息平均攤還', '本金平均攤還']) {
          const config = { years, periods, annualRate, amortizationType };
          const front = buildCompanyLoanSchedule(principal, { ...config, ratioPercent: 100, roundingMethod: '四捨五入', roundingValue: 1 });
          const back = buildSchedule(principal, config);
          assert.deepEqual(front.rows.map(r => [r.principal, r.interest]), back.rows.map(r => [r.principal, r.interest]), JSON.stringify({ principal, ...config }));
        }
      }
    }
  }
});
