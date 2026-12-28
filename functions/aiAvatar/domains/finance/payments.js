// 繳款紀錄與到期清單
const { SALES, DUE, text, num, unitFilter, contains } = require('./common');
const status = require('../../../utils/paymentRecordStatus');

const YMD = { type: 'string', description: 'YYYY-MM-DD' };
const UNITS = { type: 'array', items: { type: 'string' }, description: '戶別；不填為全部' };
const STATE_LABEL = { paid: '已繳', overdue: '逾期', today: '今天到期', soon: '7 天內到期', upcoming: '未到期', undated: '未定日期', bank: '銀行貸款', none: '' };

// 與繳款紀錄畫面同一個戶別範圍（已簽約，或已有繳款紀錄）
const listUnits = ctx => require('../../../payments/table').listUnits(ctx.db, { projectId: ctx.projectId, via: 'sales' });
const pick = (units, a) => {
  const match = unitFilter(a.unitIds);
  return units.filter(u => match(u.unitId) && contains(u.salesperson, a.salesperson) && contains(u.buyerName, a.buyer) && (!a.building || u.building === a.building));
};

const tools = [
  {
    name: 'finance_payment_status', label: '查詢各戶繳款狀況',
    description: '每戶一列的繳款彙總：成交總價(萬)、已繳(元)、繳款比例%(只算本金)、待繳(元)、逾期期數與金額、下次到期。只列已簽約或已有繳款紀錄的戶。問「哪些戶逾期／各戶繳到哪」時用。',
    requires: SALES,
    parameters: {
      type: 'object',
      properties: {
        unitIds: UNITS, building: { type: 'string', description: '棟別' }, salesperson: { type: 'string' }, buyer: { type: 'string', description: '買方姓名' },
        state: { type: 'string', enum: ['all', 'overdue', 'unpaid', 'no_record'], description: 'overdue 有逾期、unpaid 還有待繳、no_record 沒有任何繳款紀錄' },
      },
    },
    handler: async (ctx, a) => {
      const today = status.taipeiToday();
      let rows = pick(await listUnits(ctx), a).map(u => {
        const s = status.summarizePaymentRecords(u.records, today);
        const overdue = u.records.filter(r => status.recordDueState(r, today).state === 'overdue');
        return {
          戶別: u.unitId, 買方: u.buyerName, 銷售人員: u.salesperson.join('、'), '成交總價(萬)': u.dealYuan / 10000,
          '已繳(元)': s.paidYuan, '已繳本金(元)': s.paidPrincipalYuan, '繳款比例%': u.dealYuan ? Math.round((s.paidPrincipalYuan / u.dealYuan) * 1000) / 10 : null,
          '待繳(元)': s.pendingYuan, 逾期期數: overdue.length, '逾期金額(元)': overdue.reduce((sum, r) => sum + num(r.expectedAmount), 0),
          下次期別: s.next ? status.paymentPeriodLabel(s.next.record) : '', 下次到期日: s.next?.record.expectedDate || '', '下次金額(元)': s.next?.record.expectedAmount ?? null,
          紀錄筆數: u.records.length,
        };
      });
      if (a.state === 'overdue') rows = rows.filter(r => r['逾期期數']);
      if (a.state === 'unpaid') rows = rows.filter(r => r['待繳(元)']);
      if (a.state === 'no_record') rows = rows.filter(r => !r['紀錄筆數']);
      return { rows };
    },
  },
  {
    name: 'finance_payment_records', label: '查詢繳款紀錄',
    description: '一筆繳款紀錄一列（預計與已繳），含紀錄編號(修改時要用)。本月應收＝kind=planned 加日期區間(依預計日)；本月已收＝kind=paid 加日期區間(依繳款日)；加總用 analyze_data。銀行貸款由銀行撥款，不算逾期。',
    requires: SALES,
    parameters: {
      type: 'object',
      properties: {
        unitIds: UNITS, building: { type: 'string' }, salesperson: { type: 'string' }, buyer: { type: 'string' }, period: { type: 'string', description: '期別關鍵字，例如 簽約' },
        kind: { type: 'string', enum: ['all', 'planned', 'paid', 'overdue'] },
        dateFrom: YMD, dateTo: YMD,
      },
    },
    handler: async (ctx, a) => {
      const today = status.taipeiToday();
      const rows = [];
      for (const u of pick(await listUnits(ctx), a)) {
        for (const r of u.records) {
          const paid = status.isPaidRecord(r);
          const due = status.recordDueState(r, today);
          if (a.kind === 'planned' && !status.isPlannedRecord(r)) continue;
          if (a.kind === 'paid' && !paid) continue;
          if (a.kind === 'overdue' && due.state !== 'overdue') continue;
          const date = paid ? r.date : r.expectedDate;
          if ((a.dateFrom && !(date >= a.dateFrom)) || (a.dateTo && !(date && date <= a.dateTo))) continue;
          if (a.period && !contains(status.paymentPeriodLabel(r), a.period)) continue;
          rows.push({
            戶別: u.unitId, 買方: u.buyerName, 銷售人員: u.salesperson.join('、'), 紀錄編號: r.id || '', 期別: text(r.period), 備註: text(r.note),
            預計日: r.expectedDate || '', '預計金額(元)': r.expectedAmount ?? null, 繳款日: r.date || '', '實繳金額(元)': r.amount ?? null, '其中利息(元)': status.interestOf(r),
            狀態: paid ? '已繳' : (STATE_LABEL[due.state] || ''), 天數: due.daysLeft, 憑證: r.file ? '有' : '', 公司借貸: r.loan ? (r.loan.payoff ? '提前還清' : `第${r.loan.no}/${r.loan.count}期`) : '',
          });
        }
      }
      return { rows };
    },
  },
  {
    name: 'finance_payment_due', label: '查詢繳款到期清單',
    description: '「繳款到期」清單：尚未繳的預計款項，含狀態與剩餘天數。有銷控權限看全案；只有報價權限時只看得到自己的戶。',
    requires: DUE,
    parameters: { type: 'object', properties: { state: { type: 'string', enum: ['all', 'overdue', 'within7', 'within30'] } } },
    handler: async (ctx, a) => {
      const canManage = ctx.access.isAdmin || ctx.access.hasSystem(ctx.projectId, '銷控系統');
      const res = await require('../../../paymentDueReminder').handleListDue({ db: ctx.db, projectId: ctx.projectId, access: { userKey: ctx.access.userKey, canView: true, canManage } });
      const days = { within7: 7, within30: 30 }[a.state];
      const rows = res.items
        .filter(i => (a.state === 'overdue' ? i.state === 'overdue' : !days || (Number.isInteger(i.daysLeft) && i.daysLeft >= 0 && i.daysLeft <= days)))
        .map(i => ({
          戶別: i.unitId, 買方: i.buyerName, 電話: i.buyerPhone, 銷售人員: i.salesperson.join('、'), 期別: status.paymentPeriodLabel(i), 預計日: i.expectedDate, '預計金額(元)': i.expectedAmount,
          狀態: i.label, 紀錄編號: i.recordId,
        }));
      return { rows, note: res.canManage ? undefined : '只含您自己的戶' };
    },
  },
  {
    name: 'finance_payment_logs', label: '查詢繳款修改紀錄',
    description: '某一戶繳款紀錄的修改歷程：誰在何時改了什麼、原因、能否復原。',
    requires: SALES,
    parameters: { type: 'object', properties: { unitId: { type: 'string', description: '戶別' } }, required: ['unitId'] },
    handler: async (ctx, a) => {
      const logs = await require('../../../payments/store').listUnitLogs(ctx.db, { projectId: ctx.projectId }, a.unitId);
      return { rows: logs.map(l => ({ 時間: l.at, 操作者: l.operatorName, 內容: l.summary, 原因: l.reason, 已復原: l.undone ? '是' : '', 可復原: l.undoable ? '是' : '否' })) };
    },
  },
];

module.exports = { tools };
