// 送出請佣／獎金／退佣／退獎金與拉回修改。草稿與金額完全由工作台的同一套邏輯（commissionDraft）產生，再呼叫同一支後端
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/firebase';
import {
  fetchCommissionPlans, fetchCommissionSettings, fetchCommissionRecords, fetchBonusRecords, fetchBonusEntries,
  fetchCommissionLedgers, submitCommissionEntriesAPI,
} from '@/api';
import { mergePlans, planIdOf } from '@/utils/commissionPlans';
import { mergeSettings, toNum, formatDateTW, isHandoverCategory } from '@/utils/commissionCalculation';
import { bonusSourceRecords } from '@/utils/commissionPeriodBonus';
import { createCommissionDraft, isEligibleUnit } from '@/services/finance/commissionDraft';
import { field, conflict, execute } from './common';

const money = v => Math.round(Number(v) || 0).toLocaleString('zh-TW');
const listOf = async (name, projectId) => (await getDocs(query(collection(db, name), where('projectId', '==', projectId)))).docs.map(d => ({ id: d.id, ...d.data() }));

/** 與 CommissionBonus.vue 傳給工作台的資料相同 */
export async function loadWorkbench(projectId, planId, mode, projectName) {
  const [savedPlans, saved, records, bonusRows, bonusEntries, ledgers, households, parkings, personnel] = await Promise.all([
    fetchCommissionPlans(projectId), fetchCommissionSettings(projectId, planId), fetchCommissionRecords(projectId), fetchBonusRecords(projectId),
    fetchBonusEntries(projectId), fetchCommissionLedgers(projectId), listOf('salesHouseholds', projectId), listOf('salesParkings', projectId), listOf('salesPersonnel', projectId),
  ]);
  const plan = mergePlans(savedPlans).find(p => p.id === planId);
  if (!plan) throw new Error('找不到請佣方案');
  const settings = mergeSettings(saved);
  const inPlan = r => planIdOf(r) === planId;
  const claimRecords = records.filter(inPlan);
  const sources = bonusSourceRecords(records, bonusEntries, bonusRows);
  const planSources = sources.filter(inPlan);
  const bonus = mode === 'bonus';
  const ledgerMap = {};
  if (bonus) planSources.forEach(r => { ledgerMap[r.unitId] = (ledgerMap[r.unitId] || 0) + toNum(r.ratioPct); });
  else ledgers.filter(inPlan).forEach(l => { ledgerMap[l.unitId] = toNum(l.claimedRatioPct); });
  const nextPeriod = Math.max(0, ...(bonus ? sources : claimRecords).map(r => toNum(r.period))) + 1;
  const props = {
    mode, projectId, projectName, settings, households, parkings, personnel, ledgers: ledgerMap, nextPeriod,
    records: bonus ? planSources : claimRecords, claimRecords: bonus ? claimRecords : [], bonusRecords: bonusRows.filter(inPlan), allBonusRecords: bonusRows,
  };
  return { plan, props };
}

function createDraft({ plan, props }, messages = []) {
  const state = { entries: { value: [] }, refunds: { value: [] } };
  const isBonus = { value: props.mode === 'bonus' };
  const today = formatDateTW(new Date());
  const ref = value => ({ value });
  const api = createCommissionDraft({
    props, plan: ref(plan), ...state, personProfiles: {}, isBonus,
    enabledCategories: ref((isBonus.value ? (props.settings.bonusCategories || []) : []).filter(c => c.enabled !== false).slice().sort((a, b) => (a.order || 0) - (b.order || 0))),
    refundLabel: ref(isBonus.value ? '退獎金' : '退佣'),
    summaryPeriod: ref(props.nextPeriod), bonusDate: ref(today), claimPeriod: ref(props.nextPeriod), claimDate: ref(today),
    toast: { info: () => {}, warning: m => messages.push(m), success: () => {}, error: m => messages.push(m) },
  });
  return { ...api, ...state, isBonus: isBonus.value };
}

const NUMBERS = { ratioPct: '本次比例%', commPct: '佣金比例%', keepPct: '保留款%', partyAFee: '介紹費A(元)', partyBFee: '介紹費B(元)' };
const dateTW = v => String(v || '').trim().replace(/-/g, '/');

function setPeople(draft, entry, people, props) {
  const byCategory = new Map();
  for (const p of people) {
    const cat = Object.values(entry.categories).find(c => c.key === p.category || c.label === p.category);
    if (!cat || isHandoverCategory(cat)) throw new Error(`${entry.unitId}：沒有可指派人員的獎金類別「${p.category}」`);
    byCategory.set(cat.key, [...(byCategory.get(cat.key) || []), p]);
  }
  for (const [key, list] of byCategory) {
    const cat = entry.categories[key];
    const settingCat = props.settings.bonusCategories.find(c => c.key === key);
    const candidates = draft.categoryCandidates(entry, settingCat);
    cat.allocations = [];
    for (const p of list) {
      const candidate = candidates.find(c => c.name === p.name) || (props.personnel.find(x => x.name === p.name) && (() => { const x = props.personnel.find(y => y.name === p.name); return { personKey: x.phone || `ext:${x.name}`, name: x.name }; })());
      if (!candidate) throw new Error(`${entry.unitId}：「${p.name}」不在銷售人員名單，可選 ${candidates.map(c => c.name).join('、') || '無'}`);
      draft.togglePersonInCategory(entry, key, candidate);
    }
    for (const p of list) {
      const a = cat.allocations.find(x => x.name === p.name);
      if (p.amount !== undefined) Object.assign(a, { mode: 'locked', lockedAmount: Number(p.amount) });
      else if (p.sharePct !== undefined) a.sharePct = Number(p.sharePct);
    }
  }
}

/** 退佣卡片的逐人調整：與卡片相同，第一次修改時由原數具體化，金額只能在 0～原數之間 */
function adjustPeople(draft, card, adjustments, categories = []) {
  const labelOf = key => categories.find(c => c.key === key)?.label || key;
  card.people = null;
  const { originalPeople } = draft.refundPlan(card);
  let people = originalPeople.map(p => ({
    personKey: p.personKey, remark: p.remark || '',
    amounts: Object.fromEntries(Object.entries(p.amounts).map(([k, v]) => [k, Math.round(toNum(v))])),
  }));
  for (const a of adjustments) {
    const matched = originalPeople.filter(p => p.name === a.name);
    if (matched.length !== 1) throw new Error(`${card.unitId}：原紀錄裡${matched.length ? '有多位' : '沒有'}「${a.name}」，可調整 ${originalPeople.map(p => p.name).join('、') || '無'}`);
    const [origin] = matched;
    if (a.remove) { people = people.filter(p => p.personKey !== origin.personKey); continue; }
    const person = people.find(p => p.personKey === origin.personKey);
    if (!person) throw new Error(`${card.unitId}：「${a.name}」已移除，不能再改金額`);
    if (a.amount !== undefined) {
      const keys = Object.keys(person.amounts);
      const key = a.category
        ? keys.find(k => k === a.category || labelOf(k) === a.category)
        : keys.length === 1 && keys[0];
      if (!key) throw new Error(`${card.unitId}：請指定「${a.name}」要調整的獎金類別（${keys.map(k => labelOf(k)).join('、')}）`);
      const max = Math.round(toNum(origin.amounts[key]));
      const amount = Math.round(Number(a.amount));
      if (!(amount >= 0 && amount <= max)) throw new Error(`${card.unitId}：「${a.name}」的追回金額須在 0～${money(max)}`);
      person.amounts[key] = amount;
    }
    if (a.remark !== undefined) person.remark = String(a.remark);
  }
  card.people = people;
}

const shared = (items, key) => items.map(i => i[key]).find(v => v !== undefined && v !== '');

/** 依參數在工作台上放卡片；回傳與 items 同順序的卡片 */
function buildCards(kind, items, workbench) {
  const messages = [];
  const draft = createDraft(workbench, messages);
  const { props, plan } = workbench;
  const period = shared(items, 'period');
  const requestDate = shared(items, 'requestDate');
  const cards = items.map((item) => {
    let card;
    if (item.recordId && kind === 'entry') {
      const record = props.records.find(r => r.id === item.recordId);
      if (!record) throw new Error('找不到要拉回的紀錄，請先查詢紀錄ID');
      const before = draft.entries.value.length;
      draft.loadFromRecords([record], props.bonusRecords);
      if (draft.entries.value.length === before) throw new Error(messages.at(-1) || `${record.unitId} 這筆不可拉回`);
      card = draft.entries.value.at(-1);
    } else if (kind === 'entry') {
      const unit = props.households.find(u => u.unitId === item.unitId);
      if (!unit) throw new Error(`找不到戶別 ${item.unitId}`);
      if (unit.noCommission === true) throw new Error(`${item.unitId} 已標記不可請佣`);
      if (!isEligibleUnit(unit, plan, props.parkings)) throw new Error(`${item.unitId} 不在可${draft.isBonus ? '送獎金' : '請佣'}的戶別（需已成交、有簽約日${plan.priceBasis === 'package' ? '且有配套價' : ''}）`);
      if (draft.effectiveClaimedPct(item.unitId) >= 100) throw new Error(`${item.unitId} 已請畢`);
      draft.addUnit(item.unitId);
      card = draft.entries.value.at(-1);
    } else {
      const before = draft.refunds.value.length;
      if (item.recordId) {
        const record = props.records.find(r => r.id === item.recordId);
        if (!record || record.type !== 'refund') throw new Error('找不到要拉回的退佣紀錄');
        draft.loadFromRecords([record], props.bonusRecords);
      } else draft.addRefund(item.unitId);
      if (draft.refunds.value.length === before) throw new Error(messages.at(-1) || `${item.unitId} 沒有可退回的紀錄`);
      card = draft.refunds.value.at(-1);
      if (item.sourceRecordIds?.length) {
        const unknown = item.sourceRecordIds.filter(id => !card.candidates.some(c => c.id === id));
        if (unknown.length) throw new Error(`${card.unitId}：這些紀錄不可退回 ${unknown.join('、')}`);
        card.selectedIds = [...item.sourceRecordIds];
      }
      for (const k of ['reason', 'note', 'refundRatioPct', 'includeKeep']) if (item[k] !== undefined) card[k] = item[k];
      if (item.adjustments?.length) adjustPeople(draft, card, item.adjustments, props.settings.bonusCategories);
    }
    if (kind === 'entry') {
      for (const k of Object.keys(NUMBERS)) if (item[k] !== undefined) card[k] = Number(item[k]);
      for (const k of ['note', 'priceSource', 'manualFloor']) if (item[k] !== undefined) card[k] = item[k];
      if (item.people?.length) {
        if (!draft.isBonus) throw new Error('只有獎金需要指定人員');
        setPeople(draft, card, item.people, props);
      }
    }
    return card;
  });
  // 同一批共用期別與日期（工作台行為）
  for (const card of cards) {
    if (period !== undefined) card.period = Number(period);
    if (requestDate !== undefined) card.requestDate = dateTW(requestDate);
  }
  return { draft, cards, messages };
}

function amountsOf(kind, draft, card) {
  const isBonus = draft.isBonus;
  if (kind === 'refund') {
    const plan = draft.refundPlan(card);
    return {
      ...(isBonus ? {} : { '本次退佣(元)': money(plan.calc.thisClaim) }),
      追回獎金: card.refundBonus ? plan.people.map(p => `${p.name} ${money(p.net)}`).join('、') || '無' : '不追回',
    };
  }
  const result = draft.entryResult(card);
  if (isBonus) return { '每人實發(元)': result.people.map(p => `${p.name} ${money(p.net)}`).join('、') || '無人員' };
  return {
    '折數後總價(萬)': String(result.claim.dealAfter), '實際請領(元)': money(result.claim.realClaim),
    '保留款(元)': money(result.claim.claimKeep), '本次請佣(元)': money(result.claim.thisClaim),
  };
}

function describeCard(kind, draft, card, item) {
  const fields = [];
  const add = (key, label, value, type = 'text') => fields.push(field(key, label, null, value, type, { editable: false }));
  add('period', '期別', Number(card.period), 'number');
  add('requestDate', draft.isBonus ? '獎金日期' : '請佣日期', card.requestDate);
  if (kind === 'entry') {
    for (const [k, label] of Object.entries(NUMBERS)) if (!draft.isBonus || k === 'ratioPct') add(k, label, Number(card[k]) || 0, 'number');
    if (card.note) add('note', '備註', card.note);
    if (draft.isBonus) {
      for (const c of Object.values(card.categories)) if (c.allocations.length) add(`cat:${c.key}`, c.label, c.allocations.map(a => a.name).join('、'));
    }
  } else {
    add('sources', '退回的原紀錄', card.candidates.filter(c => card.selectedIds.includes(c.id)).map(c => `第${c.period}期 ${c.ratioPct}%`).join('、'));
    add('reason', '原因', card.reason);
    if (card.refundRatioPct !== null) add('refundRatioPct', '退回比例%', Number(card.refundRatioPct), 'number');
    if (item.adjustments?.length) {
      const { originalPeople, people } = draft.refundPlan(card);
      add('adjust', '逐人調整(實發)', originalPeople.map((o) => {
        const p = people.find(x => x.personKey === o.personKey);
        return `${o.name} ${p ? money(p.net) : '不追回'}`;
      }).join('、'));
    }
  }
  const amounts = amountsOf(kind, draft, card);
  for (const [label, value] of Object.entries(amounts)) add(label, label, value);
  return {
    key: item.recordId || card.unitId, title: card.unitId, subtitle: `${card.unit?.buyerName || ''}${item.recordId ? '｜拉回修改，取代原紀錄' : ''}`, fields,
    // 預覽看到什麼就送什麼：執行時重算結果不同就擋下
    data: { item, check: JSON.stringify([amounts, Number(card.period), card.requestDate]) },
  };
}

function operation(kind) {
  const build = async ({ items, projectId, projectName }) => {
    const mode = items[0].type;
    const planId = items[0].planId || 'general';
    if (items.some(i => i.type !== mode || (i.planId || 'general') !== planId)) throw new Error('同一次只能送同一方案、同一類型（請佣或獎金）');
    const workbench = await loadWorkbench(projectId, planId, mode, projectName);
    // 日期在預覽時定案，避免跨日
    return { workbench, mode, planId, ...buildCards(kind, items, workbench) };
  };
  return {
    async prepare(context) {
      const { draft, cards, mode, messages } = await build(context);
      const issues = draft.collectIssues();
      if (issues.blocking.length) throw new Error(issues.blocking.join('；'));
      const rows = cards.map((card, i) => describeCard(kind, draft, card, context.items[i]));
      const warnings = [...messages, ...issues.warnings.map(w => w.text || w), ...issues.feeMiss.map(w => `有介紹費／贈品但 A、B 皆為 0：${w.text}`), ...issues.ratioMismatch.map(w => w.text), ...issues.refundNotes];
      warnings.push(`送出後寫入${mode === 'bonus' ? '獎金' : '請佣'}紀錄，只能用作廢處理，無法復原`);
      return { rows, warnings, highRisk: true, irreversible: true };
    },
    async execute({ rows, projectId, projectName, user, onProgress }) {
      onProgress?.('重新計算中');
      let failure = null;
      let result = null;
      try {
        const items = rows.map(r => r.data.item);
        const { draft, cards, mode, planId } = await build({ items, projectId, projectName });
        const issues = draft.collectIssues();
        if (issues.blocking.length) throw new Error(issues.blocking.join('；'));
        rows.forEach((row, i) => { if (describeCard(kind, draft, cards[i], row.data.item).data.check !== row.data.check) throw conflict(); });
        const payload = draft.buildSubmitPayload();
        result = await submitCommissionEntriesAPI({
          projectId, planId, submissionType: mode, periodNotes: [], createdBy: user?.name || user?.phone || '',
          entries: payload.entries, refunds: payload.refunds,
        });
        if (!result?.ok) throw new Error('寫入失敗，請重試');
      } catch (e) { failure = e; }
      // 整批一起寫入（與工作台相同）：成功或失敗都是整批
      const word = kind === 'refund' ? '退回紀錄' : '紀錄';
      return execute(rows, async (row) => {
        if (failure) throw failure;
        return { text: `${row.title}：已送出${word}` };
      });
    },
  };
}

export default {
  'finance.submit_commission': operation('entry'),
  'finance.submit_commission_refund': operation('refund'),
};
