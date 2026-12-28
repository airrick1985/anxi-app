// 請佣獎金查詢：金額一律取紀錄上已存的計算結果，不重新計算
const { COMMISSION, text, num, natural, docsOf, unitFilter, contains } = require('./common');
const calc = require('../../../utils/commissionCalculation');
const { DEFAULT_PLANS, planIdOf } = require('../../../utils/commissionPlans');

const PLAN = { type: 'string', description: '請佣方案 ID（general 一般、package 配套，其他用 finance_commission_config 查）；不填為全部方案' };

async function planNames(ctx) {
  const saved = await docsOf(ctx, 'commissionPlans');
  const names = new Map(DEFAULT_PLANS.map(p => [p.id, { id: p.id, name: p.name, priceBasis: p.priceBasis }]));
  for (const p of saved) {
    if (p.deletedAt) continue;
    names.set(p.planId, { ...names.get(p.planId), id: p.planId, name: p.name, priceBasis: p.priceBasis, used: p.used });
  }
  return names;
}

// 與歷期總覽的狀態標籤相同
function statusOf(r, bonus) {
  const word = bonus ? '退獎金' : '退佣';
  if (r.status === 'voided') return '已作廢';
  if (r.type === 'refund') return word;
  if (bonus ? r.bonusRefundedBy : r.refundedBy) return `已${word}`;
  return !bonus && r.source === 'import' ? '匯入' : '有效';
}

const select = (list, a) => {
  const match = unitFilter(a.unitIds);
  return list
    .filter(r => match(r.unitId) && (!a.planId || planIdOf(r) === a.planId) && (!a.period || num(r.period) === a.period) && (a.includeVoided || r.status !== 'voided'))
    .sort((x, y) => num(x.period) - num(y.period) || natural(x.unitId, y.unitId));
};
const COMMON = { unitIds: { type: 'array', items: { type: 'string' } }, period: { type: 'integer', description: '期別' }, planId: PLAN, includeVoided: { type: 'boolean', description: '含已作廢，預設不含' } };

const tools = [
  {
    name: 'finance_commission_records', label: '查詢請佣紀錄',
    description: '歷期請佣單：kind=claim 請佣、bonus 獎金紀錄（每戶每期一列，含紀錄ID供修改／作廢）。金額欄「(元)」，價格欄「(萬)」。加總用 analyze_data。',
    requires: COMMISSION,
    parameters: { type: 'object', properties: { kind: { type: 'string', enum: ['claim', 'bonus'] }, ...COMMON, buyer: { type: 'string' }, salesperson: { type: 'string' } }, required: ['kind'] },
    handler: async (ctx, a) => {
      const bonus = a.kind === 'bonus';
      const [list, people, plans] = await Promise.all([docsOf(ctx, bonus ? 'bonusEntries' : 'commissionRecords'), bonus ? docsOf(ctx, 'bonusRecords') : [], planNames(ctx)]);
      const rows = select(list, a)
        .filter(r => contains(r.snapshot?.buyerName, a.buyer) && contains(r.snapshot?.salesperson, a.salesperson))
        .map(r => {
          const s = r.snapshot || {};
          const c = r.calc || {};
          const base = {
            紀錄ID: r.id, 期別: num(r.period), 戶別: r.unitId, 方案: plans.get(planIdOf(r))?.name || planIdOf(r), 狀態: statusOf(r, bonus),
            買方: s.buyerName || '', 銷售人員: [].concat(s.salesperson || []).join('、'), [bonus ? '獎金日期' : '請佣日期']: r.requestDate || '', [bonus ? '獎金比例%' : '請佣比例%']: num(r.ratioPct),
            '佣金比例%': num(r.commPct), '成交總價(萬)': s.transactionTotal ?? s.dealTotal ?? null, '請佣總價(萬)': s.dealTotal ?? null, '總底價(萬)': s.totalFloor ?? null, '溢差價(萬)': s.spread ?? null, '折數後總價(萬)': c.dealAfter ?? null,
            備註: r.note || '', 作廢原因: r.voidReason || '',
          };
          if (!bonus) return { ...base, '實際請領(元)': num(c.realClaim), '保留款(元)': num(c.claimKeep), '本次請佣(元)': num(c.thisClaim), 手動調整: (r.manualFields || []).join('、'), 匯入批次: r.importBatchId || '' };
          const own = people.filter(p => p.commissionRecordId === r.id && (r.status === 'voided' || p.status !== 'voided'));
          return { ...base, 人數: own.length, '獎金實發(元)': own.reduce((sum, p) => sum + num(p.net), 0), '交屋保留款(元)': num(r.handover?.total) };
        });
      return { rows };
    },
  },
  {
    name: 'finance_commission_bonus', label: '查詢人員獎金',
    description: '每人每戶的獎金明細（元）：小計、保留款、稅金、二代健保、實發。人員獎金統計＝用 analyze_data 依「人員」加總。跨建案在 projects 指定多個建案。',
    requires: COMMISSION,
    parameters: { type: 'object', properties: { ...COMMON, person: { type: 'string', description: '姓名或電話' } } },
    handler: async (ctx, a) => {
      const [list, plans] = await Promise.all([docsOf(ctx, 'bonusRecords'), planNames(ctx)]);
      const rows = select(list, a)
        .filter(r => contains([r.name, r.personKey], a.person))
        .map(r => ({
          人員: r.name, 人員識別: r.personKey, 職務: r.role || '', 期別: num(r.period), 戶別: r.unitId, 方案: plans.get(planIdOf(r))?.name || planIdOf(r), 狀態: r.status === 'voided' ? '已作廢' : (r.type === 'refund' ? '追回' : '有效'),
          '小計(元)': num(r.subtotal), '保留款(元)': num(r.keep), '稅金(元)': num(r.tax), '二代健保(元)': num(r.nhi), '實發(元)': num(r.net), 備註: r.remark || '',
        }));
      return { rows };
    },
  },
  {
    name: 'finance_commission_config', label: '查詢請佣設定與保留款',
    description: 'what：plans 請佣方案、settings 某方案的請佣獎金設定、retention 保留款累計與發還紀錄、unit_ratio 各戶已請佣／已送獎金比例、audit 修改稽核紀錄。',
    requires: COMMISSION,
    parameters: { type: 'object', properties: { what: { type: 'string', enum: ['plans', 'settings', 'retention', 'unit_ratio', 'audit'] }, planId: PLAN }, required: ['what'] },
    handler: async (ctx, a) => {
      const planId = a.planId || 'general';
      const inPlan = r => planIdOf(r) === planId;
      if (a.what === 'plans') return { rows: [...(await planNames(ctx)).values()].map(p => ({ 方案ID: p.id, 方案名稱: p.name, 價格來源: p.priceBasis === 'package' ? '配套價格' : '房屋價格', 已使用: p.used ? '是' : '' })) };
      if (a.what === 'settings') {
        const { planDocumentId } = require('../../../utils/commissionPlans');
        const snap = await ctx.db.collection('commissionSettings').doc(planDocumentId(ctx.projectId, planId)).get();
        const s = calc.mergeSettings(snap.exists ? snap.data() : null);
        const show = {
          '預設佣金比例%': s.defaultCommissionPct, 優付折數: s.preferredPaymentFactor, '預設保留款%': s.defaultKeepPct, '現金票比例%': s.defaultCashPct, 甲方標籤: s.partyALabel, 乙方標籤: s.partyBLabel,
          建案簡稱: s.projectShortName, 備註一: s.note1, 備註二: s.note2, 請佣基準: s.claimBasisMethod, 獎金基準: s.bonusBasisMethod, 介紹費B扣除時機: s.partyBFeeTiming,
        };
        return {
          rows: [
            ...Object.entries(show).map(([k, v]) => ({ 項目: k, 內容: v ?? '', 類別代號: '' })),
            ...(s.bonusCategories || []).map(c => ({ 項目: c.label, 內容: `${c.ratePct}%｜${c.enabled === false ? '停用' : '啟用'}｜${(c.defaultPersonNames || []).join('、')}`, 類別代號: c.key })),
          ],
        };
      }
      if (a.what === 'retention') {
        const [records, bonuses, payouts] = await Promise.all(['commissionRecords', 'bonusRecords', 'retentionPayouts'].map(n => docsOf(ctx, n)));
        const active = list => list.filter(r => inPlan(r) && r.status !== 'voided');
        const paid = payouts.filter(inPlan);
        const sum = (list, fn) => list.reduce((s, x) => s + num(fn(x)), 0);
        const people = new Map();
        for (const b of active(bonuses)) {
          const p = people.get(b.personKey) || { name: b.name, keep: 0 };
          p.keep += num(b.keep);
          people.set(b.personKey, p);
        }
        const summary = (type, key, name, keep, given) => ({ 類型: type, 對象: name, 人員識別: key, '累計保留款(元)': keep, '已發還(元)': given, '未發還(元)': keep - given, 發還紀錄ID: '', 期別: '', '發還金額(元)': null, 發還日期: '', 備註: '' });
        return {
          rows: [
            summary('業主請佣累計', '', '業主', sum(active(records), r => r.calc?.claimKeep), sum(paid.filter(p => p.type === 'owner'), p => p.amount)),
            ...[...people].map(([key, p]) => summary('人員獎金累計', key, p.name, p.keep, sum(paid.filter(x => x.type === 'person' && x.personKey === key), x => x.amount))),
            ...paid.map(p => ({ 類型: p.type === 'owner' ? '發還紀錄(業主)' : '發還紀錄(人員)', 對象: p.type === 'owner' ? '業主' : p.name, 人員識別: p.personKey || '', '累計保留款(元)': null, '已發還(元)': null, '未發還(元)': null, 發還紀錄ID: p.id, 期別: (p.periods || []).join('、'), '發還金額(元)': num(p.amount), 發還日期: p.payoutDate || '', 備註: p.note || '' })),
          ],
        };
      }
      if (a.what === 'unit_ratio') {
        const [claim, bonus] = await Promise.all([docsOf(ctx, 'commissionUnitLedgers'), docsOf(ctx, 'bonusUnitLedgers')]);
        const units = new Map();
        const put = (list, key) => list.filter(inPlan).forEach(l => units.set(l.unitId, { ...units.get(l.unitId), [key]: num(l.claimedRatioPct) }));
        put(claim, 'claim'); put(bonus, 'bonus');
        return { rows: [...units].sort((x, y) => natural(x[0], y[0])).map(([unitId, v]) => ({ 戶別: unitId, '已請佣比例%': v.claim || 0, '獨立獎金比例%': v.bonus || 0 })), note: '獎金比例不含舊版隨請佣附帶的獎金' };
      }
      const logs = (await docsOf(ctx, 'commissionAuditLogs')).filter(l => !a.planId || inPlan(l));
      const at = l => l.createdAt?.toDate?.().toISOString() || '';
      return { rows: logs.sort((x, y) => at(y).localeCompare(at(x))).map(l => ({ 時間: at(l), 操作者: text(l.operator), 動作: l.action, 期別: l.period ?? '', 戶別: l.unitId || '', 欄位: l.field || '', 原因: l.reason || '', 變更: (l.changes || []).map(c => `${c.field}: ${c.before} → ${c.after}`).join('；') })) };
    },
  },
];

module.exports = { tools };
