// 請佣歷史匯入：列檢查與送出內容沿用匯入畫面（commissionHistory），再呼叫同一支後端
import { importCommissionHistoryAPI } from '@/api';
import { toNum, mergeSettings } from '@/utils/commissionCalculation';
import { createHistoryParser, groupActiveByPeriod } from '@/services/finance/commissionHistory';
import { loadWorkbench } from './submit';
import { field, conflict, execute } from './common';

// 參數名 → 範本欄名
const COLUMNS = {
  period: '期別', unitId: '戶別', requestDate: '請佣日期', ratioPct: '請佣比例', commPct: '佣金比例', keepPct: '保留款(%)', contractType: '合約方式',
  packagePrice: '配套價格', packageFloor: '配套底價', priceSource: '價格來源', transactionTotal: '成交總價', dealTotal: '請佣總價(含車)', houseDeal: '房屋成交價',
  parkDeal: '車位成交總價', houseFloor: '房屋底價', parkFloor: '車位底價', totalFloor: '總底價', spread: '溢差價',
  buyerName: '買方姓名', contractDate: '簽約日期', depositDate: '小訂日期', parkingSpots: '持有車位', salesperson: '銷售人員', note: '備註',
};
const BONUS_COLUMNS = { name: '人員姓名', phone: '人員電話', role: '職務', subtotal: '獎金小計', keep: '保留款', tax: '稅金', nhi: '二代健保', net: '實發金額', note: '備註', sourceProjectName: '來源建案' };
const money = v => Math.round(Number(v) || 0).toLocaleString('zh-TW');
const ref = value => ({ value });

async function parse(items, projectId, projectName) {
  const planId = items[0].planId || 'general';
  const workbench = await loadWorkbench(projectId, planId, 'claim', projectName);
  const { props, plan } = workbench;
  const settings = mergeSettings(props.settings);
  const enabledCats = (settings.bonusCategories || []).filter(c => c.enabled !== false && c.mode !== 'handover');
  const raw = items.map((item) => {
    const row = {};
    for (const [param, column] of Object.entries(COLUMNS)) if (item[param] !== undefined) row[column] = item[param];
    if (item.partyAFee !== undefined) row[settings.partyALabel] = item.partyAFee;
    if (item.partyBFee !== undefined) row[settings.partyBLabel] = item.partyBFee;
    return row;
  });
  const rawBonuses = items.flatMap(item => (item.bonuses || []).map((b) => {
    const row = { 期別: item.period, 戶別: item.unitId, 請佣日期: item.requestDate || '' };
    for (const [param, column] of Object.entries(BONUS_COLUMNS)) if (b[param] !== undefined) row[column] = b[param];
    for (const a of b.amounts || []) {
      const cat = enabledCats.find(c => c.key === a.category || c.label === a.category);
      if (!cat) throw new Error(`沒有獎金類別「${a.category}」`);
      row[cat.label] = a.amount;
    }
    return row;
  }));
  const active = props.records.filter(r => r.status !== 'voided');
  const periods = [...new Set(raw.map(r => toNum(r['期別'])).filter(p => p > 0))];
  const taken = periods.filter(p => active.some(r => toNum(r.period) === p));
  const replaceExisting = items[0].replaceExisting === true && taken.length > 0;
  const claimRows = ref([]);
  const bonusRows = ref([]);
  const parser = createHistoryParser({
    props, plan: ref(plan), mergedSettings: ref(settings), enabledCats: ref(enabledCats), claimRows, bonusRows,
    replaceExisting: ref(replaceExisting), activeByPeriod: ref(groupActiveByPeriod(props.records)), conflictPeriods: ref(replaceExisting ? taken : []),
  });
  parser.parseClaims(raw);
  parser.parseBonuses(rawBonuses);
  return { planId, claimRows: claimRows.value, bonusRows: bonusRows.value, payload: parser.importPayload(), taken, replaceExisting };
}

const check = claim => JSON.stringify([claim.ratioPct, claim.period, claim.calc?.thisClaim, claim.snapshot?.dealTotal]);

export default {
  'finance.import_commission_history': {
    async prepare({ items, projectId, projectName }) {
      const { claimRows, bonusRows, taken, replaceExisting } = await parse(items, projectId, projectName);
      const rows = claimRows.map((claim, i) => {
        const bonuses = bonusRows.filter(b => b.claimIndex === i && b.status !== 'error');
        const messages = [...claim.messages, ...bonusRows.filter(b => b.unitId === claim.unitId && b.period === claim.period).flatMap(b => b.messages)];
        const show = (key, label, value) => field(key, label, null, value, typeof value === 'number' ? 'number' : 'text', { editable: false });
        return {
          key: `${claim.period}:${claim.unitId}:${i}`, title: `${claim.unitId || '?'} 第${claim.period}期`, subtitle: messages.join('；'),
          fields: [
            show('ratio', '比例%', claim.ratioPct), show('date', '請佣日期', claim.requestDate),
            show('total', '請佣總價(萬)', claim.snapshot?.dealTotal ?? 0), show('claim', '本次請佣(元)', money(claim.calc?.thisClaim)),
            ...(bonuses.length ? [show('bonus', '獎金實發(元)', bonuses.map(b => `${b.name} ${money(b.net)}`).join('、'))] : []),
          ],
          blocked: claim.status === 'error' ? claim.messages.join('；') : undefined,
          data: { item: items[i], check: check(claim) },
        };
      });
      const warnings = bonusRows.filter(b => b.status === 'error').map(b => `獎金列 ${b.unitId} ${b.name}：${b.messages.join('；')}（不匯入）`);
      if (taken.length) warnings.push(replaceExisting ? `第 ${taken.join('、')} 期既有紀錄會先整期作廢（無法復原）` : `第 ${taken.join('、')} 期已有紀錄`);
      return { rows, warnings, highRisk: true, irreversible: replaceExisting || undefined };
    },
    async execute({ rows, projectId, projectName, user }) {
      let failure = null;
      let result = null;
      try {
        const items = rows.map(r => r.data.item);
        const { planId, claimRows, payload, replaceExisting } = await parse(items, projectId, projectName);
        rows.forEach((row, i) => { if (claimRows[i].status === 'error' || check(claimRows[i]) !== row.data.check) throw conflict(); });
        result = await importCommissionHistoryAPI({
          projectId, planId, createdBy: user?.name || '', operatorKey: user?.key || user?.phone || '',
          replaceExisting, importFileName: 'AI 分身匯入', ...payload,
        });
        if (!result?.ok) throw new Error('匯入失敗，請重試');
      } catch (e) { failure = e; }
      const out = await execute(rows, async (row) => {
        if (failure) throw failure;
        return { text: `${row.title}：已匯入` };
      });
      return out;
    },
  },
};
