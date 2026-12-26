// 公司借貸：攤還試算（與前端 src/utils/companyLoanCalculation.js 相同算法）、展開分期、提前還清
const { interestOf, isPlannedRecord, isValidYmd } = require('../utils/paymentRecordStatus');
const { RecordError, mergeRecord } = require('./record');

const MAX_PERIODS = 240;
const LOAN_NAME = '公司借貸';

const isLoanLump = record => !record?.loan && isPlannedRecord(record) && String(record.period || record.note || '').includes(LOAN_NAME);

/** 每期本金與利息；參數不足回傳 null */
function buildSchedule(principal, config) {
  const years = Number(config?.years) || 0;
  const periods = Math.floor(Number(config?.periods)) || 0;
  if (!(principal > 0) || years <= 0 || periods <= 0 || periods > MAX_PERIODS) return null;
  const rate = ((Number(config.annualRate) || 0) / 100) * years / periods;
  const level = config.amortizationType === '本息平均攤還';
  const payment = level && rate > 0 ? Math.round(principal * rate / (1 - (1 + rate) ** -periods)) : 0;
  const base = Math.round(principal / periods);
  const rows = [];
  let remaining = principal;
  for (let no = 1; no <= periods; no += 1) {
    const interest = Math.round(remaining * rate);
    // 末期本金吸收尾差，本金合計一定等於借貸金額
    const part = no === periods ? remaining : (payment ? payment - interest : base);
    remaining -= part;
    rows.push({ no, principal: part, interest, amount: part + interest, remaining });
  }
  return { intervalMonths: years * 12 / periods, rows, principal, interest: rows.reduce((sum, r) => sum + r.interest, 0) };
}

/** 往後推幾個月；該月沒有這一天時取月底 */
function addMonths(ymd, months) {
  const [y, m, d] = ymd.split('-').map(Number);
  const index = y * 12 + (m - 1) + Math.round(months);
  const [year, month] = [Math.floor(index / 12), index % 12];
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

function planInstallments({ principal, config, firstDate }) {
  if (!isValidYmd(firstDate)) throw new RecordError('請選擇第一期日期');
  const schedule = buildSchedule(Number(principal), config);
  if (!schedule) throw new RecordError('借貸方案的年數或期數不正確');
  return { ...schedule, rows: schedule.rows.map(r => ({ ...r, date: addMonths(firstDate, schedule.intervalMonths * (r.no - 1)) })) };
}

const unpaidInstallments = (records, loanId) => records.filter(r => r?.loan?.id && (!loanId || r.loan.id === loanId) && isPlannedRecord(r))
  .sort((a, b) => a.loan.no - b.loan.no);

/** 交屋前的一筆總額換成各期 */
function expand(records, { recordId, loanId, principal, config, firstDate, name }, options) {
  if (unpaidInstallments(records).length) throw new RecordError('這戶的公司借貸已經展開分期');
  const lump = recordId ? records.find(r => r?.id === recordId) : null;
  if (recordId && (!lump || !isPlannedRecord(lump))) throw new RecordError('這筆公司借貸已繳或已刪除，請重新整理');
  const plan = planInstallments({ principal, config, firstDate });
  const rows = plan.rows.map(r => mergeRecord(null, {
    period: `${LOAN_NAME} 第${r.no}期`, note: '', expectedDate: r.date, expectedAmount: r.amount, interest: r.interest,
  }, { ...options, source: 'loan', loan: { id: loanId, no: r.no, count: plan.rows.length, name } }));
  return [...records.filter(r => r !== lump), ...rows];
}

/** 提前還清的試算：剩餘本金，加上最近一期的利息 */
function payoffQuote(records, loanId) {
  const rows = unpaidInstallments(records, loanId);
  if (!rows.length) return null;
  return { count: rows.length, principal: rows.reduce((sum, r) => sum + (Number(r.expectedAmount) || 0) - interestOf(r), 0), interest: interestOf(rows[0]) };
}

function payoff(records, { loanId, date, principal, interest, note }, options) {
  const quote = payoffQuote(records, loanId);
  if (!quote) throw new RecordError('這筆公司借貸沒有未繳的期數');
  const [part, extra] = [Number(principal ?? quote.principal), Number(interest ?? quote.interest)];
  if (!Number.isInteger(part) || part <= 0) throw new RecordError('本金須為大於 0 的整數');
  if (!Number.isInteger(extra) || extra < 0) throw new RecordError('利息須為整數');
  const paid = mergeRecord(null, { period: `${LOAN_NAME} 提前還清`, note: note || '', date, amount: part + extra, interest: extra }, { ...options, source: 'payoff', loan: { id: loanId, payoff: true } });
  const cancelled = new Set(unpaidInstallments(records, loanId));
  return { records: [...records.filter(r => !cancelled.has(r)), paid], paid };
}

module.exports = { LOAN_NAME, isLoanLump, buildSchedule, addMonths, planInstallments, unpaidInstallments, expand, payoffQuote, payoff };
