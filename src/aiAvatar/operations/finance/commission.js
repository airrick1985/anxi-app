// 請佣獎金：修改與作廢走 commissionClaims 的 Cloud Functions（後端重算、回溯比例、寫稽核）
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/firebase';
import {
  updateCommissionRecordFieldAPI, voidCommissionRecordAPI, voidCommissionPeriodAPI, purgeVoidedCommissionPeriodAPI, undoCommissionImportAPI,
  fetchCommissionPlans, createCommissionPlan, updateCommissionPlan, deleteCommissionPlan, fetchCommissionSettings, setCommissionSettings,
  fetchRetentionPayouts, addRetentionPayout, deleteRetentionPayout,
} from '@/api';
import { calcClaim, mergeSettings, toNum, formatDateTW } from '@/utils/commissionCalculation';
import { isBuiltInPlan, mergePlans, planIdOf } from '@/utils/commissionPlans';
import { sameValue } from '../../registry';
import { field, afterOf, conflict, execute, undoSteps, plain } from './common';

const operator = user => ({ operatorKey: user?.key || user?.phone || '', operatorName: user?.name || '' });
const read = async (collectionName, id) => {
  const snap = await getDoc(doc(db, collectionName, id));
  return snap.exists() ? { id, ...snap.data() } : null;
};
const where_ = async (collectionName, ...conditions) => (await getDocs(query(collection(db, collectionName), ...conditions.map(([k, v]) => where(k, '==', v))))).docs.map(d => ({ id: d.id, ...d.data() }));
const money = v => Number(v || 0).toLocaleString('zh-TW');
const word = type => (type === 'bonus' ? '獎金' : '請佣');
const recordCollection = type => (type === 'bonus' ? 'bonusEntries' : 'commissionRecords');

/** 獎金紀錄找不到獨立文件時，是舊版隨請佣附帶的獎金 */
async function loadRecord(projectId, id, type) {
  let record = await read(recordCollection(type), id);
  let legacy = false;
  if (!record && type === 'bonus') { record = await read('commissionRecords', id); legacy = !!record; }
  if (!record || record.projectId !== projectId) throw new Error('找不到這筆紀錄，請先查詢紀錄ID');
  return { record, legacy };
}
const titleOf = r => `${r.unitId} 第${toNum(r.period)}期`;

// ───────── 單欄修改（歷期總覽） ─────────

const FIELD = {
  requestDate: '日期', note: '備註', ratioPct: '比例%', commPct: '佣金比例%', transactionTotal: '成交總價(萬)', houseDeal: '房屋總價(萬)', houseFloor: '房屋底價(萬)',
  parkDeal: '車位總價(萬)', parkFloor: '車位底價(萬)', dealAfter: '折數後總價(萬)', realClaim: '實際請領(元)', claimKeep: '保留款(元)', thisClaim: '本次請佣(元)',
};
const TEXT_KEYS = ['requestDate', 'note'];
const PRICE_PARTS = ['houseDeal', 'houseFloor', 'parkDeal', 'parkFloor'];
const SNAPSHOT_KEYS = [...PRICE_PARTS, 'transactionTotal'];
const CALC_KEYS = ['dealAfter', 'realClaim', 'claimKeep', 'thisClaim'];
const RECALC_KEYS = ['commPct', ...PRICE_PARTS];

function valueOf(record, key) {
  if (TEXT_KEYS.includes(key)) return record[key] || '';
  if (SNAPSHOT_KEYS.includes(key)) return toNum(key === 'transactionTotal' ? (record.snapshot?.transactionTotal ?? record.snapshot?.dealTotal) : record.snapshot?.[key]);
  return toNum(CALC_KEYS.includes(key) ? record.calc?.[key] : record[key]);
}
/** 現存金額是否就是公式算出來的；不是的話（舊匯入資料、手動調整）重算後改回原值也救不回來 */
function followsFormula(record) {
  const s = record.snapshot || {};
  const claim = calcClaim({ dealTotal: toNum(s.dealTotal), totalFloor: toNum(s.totalFloor), spread: toNum(s.dealTotal) - toNum(s.totalFloor) }, record);
  return ['realClaim', 'claimKeep', 'thisClaim', 'dealAfter'].every(k => toNum(record.calc?.[k]) === toNum(claim[k]));
}
function cast(key, value) {
  if (key === 'note') return String(value ?? '').trim();
  if (key === 'requestDate') return String(value ?? '').trim().replace(/-/g, '/');
  const n = Number(String(value).replace(/[,%]/g, ''));
  if (String(value).trim() === '' || !Number.isFinite(n)) throw new Error(`${FIELD[key]}須為數字`);
  return n;
}
const send = (projectId, user, record, type, key, value, overrideManual) => updateCommissionRecordFieldAPI({
  projectId, planId: planIdOf(record), recordId: record.id, submissionType: type, field: key, value, overrideManual: !!overrideManual, ...operator(user),
});

const editRecord = {
  async prepare({ items, projectId }) {
    const warnings = new Set();
    let irreversible = false;
    let highRisk = false;
    const rows = await Promise.all(items.map(async (item) => {
      const { type, field: key } = item;
      const { record, legacy } = await loadRecord(projectId, item.recordId, type);
      const refund = record.type === 'refund';
      const after = cast(key, item.value);
      let blocked;
      if (record.status === 'voided') blocked = '已作廢的紀錄不可修改';
      else if (legacy) blocked = '舊版隨請佣附帶的獎金不能單欄修改';
      else if (type === 'bonus' && !['requestDate', 'note', 'ratioPct'].includes(key)) blocked = '獎金紀錄只能改日期、備註、比例';
      else if (type === 'bonus' && refund && key === 'ratioPct') blocked = '退獎金紀錄只能改日期與備註';
      const before = valueOf(record, key);
      if (!blocked && sameValue(before, after)) blocked = '內容沒有變動';
      const manual = record.manualFields || [];
      const override = type === 'claim' && !refund && RECALC_KEYS.includes(key) && manual.length > 0;
      if (!blocked) {
        if (type === 'bonus' && key === 'ratioPct') {
          irreversible = true; highRisk = true;
          warnings.add('改獎金比例會依現行規則重算每個人的獎金、扣款與交屋保留款');
        }
        if (type === 'claim' && !refund && RECALC_KEYS.includes(key)) {
          highRisk = true;
          warnings.add('請佣金額會依紀錄上的價格重新計算');
          if (override || !followsFormula(record)) {
            irreversible = true;
            warnings.add(`${titleOf(record)} 原金額${override ? `有手動調整（${manual.map(k => FIELD[k] || k).join('、')}），` : ''}與公式計算不同，重算後無法復原`);
          }
        }
        if (type === 'claim' && refund && (key === 'commPct' || PRICE_PARTS.includes(key))) warnings.add('退佣紀錄只改顯示值，退佣金額不重算');
      }
      return {
        key: `${record.id}:${key}`, title: titleOf(record), subtitle: record.snapshot?.buyerName || '',
        fields: [field(key, `${type === 'bonus' && key === 'ratioPct' ? '獎金' : ''}${FIELD[key]}`, before, after, TEXT_KEYS.includes(key) ? 'text' : 'number')],
        blocked, data: { recordId: record.id, type, override, calc: record.calc || {} },
      };
    }));
    return { rows, warnings: [...warnings], irreversible: irreversible || undefined, highRisk: highRisk || undefined };
  },
  async execute({ rows, projectId, user, onProgress }) {
    return execute(rows, async (row) => {
      const { recordId, type, override } = row.data;
      const [{ key, before, after }] = row.fields;
      const { record } = await loadRecord(projectId, recordId, type);
      if (!sameValue(valueOf(record, key), before)) throw conflict();
      const res = await send(projectId, user, record, type, key, after, override);
      if (!res.changes?.length) throw new Error('沒有任何變更');
      const current = (await loadRecord(projectId, recordId, type)).record;
      return { undo: { title: row.title, recordId, type, key, before, after: valueOf(current, key), calc: row.data.calc } };
    }, { onProgress });
  },
  async undo({ undo, projectId, user }) {
    return undoSteps(undo, async (s) => {
      const { record } = await loadRecord(projectId, s.recordId, s.type);
      if (!sameValue(valueOf(record, s.key), s.after)) throw conflict();
      await send(projectId, user, record, s.type, s.key, s.before, false);
      // 改實際請領／保留款會連動本次請佣；原本的本次請佣若另有調整要一併放回
      if (['realClaim', 'claimKeep'].includes(s.key)) {
        const current = (await loadRecord(projectId, s.recordId, s.type)).record;
        if (!sameValue(toNum(current.calc?.thisClaim), toNum(s.calc.thisClaim))) await send(projectId, user, current, s.type, 'thisClaim', toNum(s.calc.thisClaim), false);
      }
    });
  },
};

// ───────── 作廢／清除／撤銷匯入（皆不可復原） ─────────

const statusField = after => field('status', '狀態', '有效', after, 'text', { editable: false });

const voidRecord = {
  async prepare({ items, projectId }) {
    const warnings = ['作廢後不能復原，該戶已請（已送）比例會回溯'];
    const rows = await Promise.all(items.map(async (item) => {
      const { record, legacy } = await loadRecord(projectId, item.recordId, item.type);
      const refundedBy = item.type === 'bonus' ? record.bonusRefundedBy : record.refundedBy;
      let blocked;
      if (record.status === 'voided') blocked = '這筆已經作廢';
      else if (!legacy && refundedBy) blocked = `已${item.type === 'bonus' ? '退獎金' : '退佣'}，請先作廢對應的紀錄`;
      if (legacy) warnings.push(`${titleOf(record)} 是請佣附帶獎金，只作廢獎金明細`);
      const amount = item.type === 'bonus' ? '' : `｜本次請佣 ${money(record.calc?.thisClaim)} 元`;
      return {
        key: record.id, title: titleOf(record), subtitle: `${record.snapshot?.buyerName || ''}｜比例 ${record.ratioPct}%${amount}`,
        fields: [statusField('已作廢'), field('reason', '作廢原因', null, item.reason, 'text', { required: true })], blocked,
        data: { recordId: record.id, type: item.type, planId: planIdOf(record) },
      };
    }));
    return { rows, warnings, irreversible: true, highRisk: true };
  },
  async execute({ rows, projectId, user, onProgress }) {
    return execute(rows, async (row) => {
      const { recordId, type, planId } = row.data;
      const reason = String(afterOf(row).reason || '').trim();
      if (!reason) throw new Error('請填作廢原因');
      const res = await voidCommissionRecordAPI({ projectId, planId, submissionType: type, recordId, voidReason: reason, voidedBy: user?.name || '' });
      return { text: `${row.title} ${word(type)}紀錄已作廢${res.bonusVoided ? `（含 ${res.bonusVoided} 筆獎金明細）` : ''}` };
    }, { onProgress });
  },
};

const periodRecords = async (projectId, period, type, planId, status) => (await where_(recordCollection(type), ['projectId', projectId], ['period', period], ['status', status])).filter(r => planIdOf(r) === planId);
const periodRow = (item, records, after, blocked) => {
  const planId = item.planId || 'general';
  const type = item.type;
  return {
    key: `${planId}:${type}:${item.period}`, title: `第${item.period}期 ${word(type)}`, subtitle: `${records.length} 筆｜${records.map(r => r.unitId).join('、')}`,
    fields: [field('count', '筆數', records.length, after, 'text', { editable: false })], blocked,
    data: { period: item.period, type, planId, ids: records.map(r => r.id).sort() },
  };
};

const voidPeriod = {
  async prepare({ items, projectId }) {
    const payouts = await fetchRetentionPayouts(projectId);
    const rows = await Promise.all(items.map(async (item) => {
      const records = await periodRecords(projectId, item.period, item.type, item.planId || 'general', 'active');
      const registered = payouts.filter(p => planIdOf(p) === (item.planId || 'general') && (p.periods || []).map(Number).includes(item.period));
      const row = periodRow(item, records, '全部作廢', registered.length ? `此期有 ${registered.length} 筆保留款發還登記，請先刪除` : (!records.length && item.type !== 'bonus' ? '沒有有效紀錄' : undefined));
      row.fields.push(field('reason', '作廢原因', null, item.reason, 'text', { required: true }));
      return row;
    }));
    return { rows, warnings: ['整期作廢不能復原'], irreversible: true, highRisk: true };
  },
  async execute({ rows, projectId, user, onProgress }) {
    return execute(rows, async (row) => {
      const { period, type, planId, ids } = row.data;
      const current = await periodRecords(projectId, period, type, planId, 'active');
      if (!sameValue(current.map(r => r.id).sort(), ids)) throw conflict();
      const res = await voidCommissionPeriodAPI({ projectId, planId, submissionType: type, period, voidReason: String(afterOf(row).reason || ''), voidedBy: user?.name || '', ...operator(user) });
      return { text: `${row.title}：已作廢 ${res.records} 筆紀錄、${res.bonuses} 筆獎金明細` };
    }, { onProgress });
  },
};

const purgeVoided = {
  async prepare({ items, projectId }) {
    const rows = await Promise.all(items.map(async (item) => {
      const records = await periodRecords(projectId, item.period, item.type, item.planId || 'general', 'voided');
      return periodRow(item, records, '永久刪除', !records.length && item.type !== 'bonus' ? '沒有已作廢的紀錄' : undefined);
    }));
    return { rows, warnings: ['實體刪除，無法復原'], irreversible: true, highRisk: true };
  },
  async execute({ rows, projectId, user, onProgress }) {
    return execute(rows, async (row) => {
      const { period, type, planId } = row.data;
      const res = await purgeVoidedCommissionPeriodAPI({ projectId, planId, submissionType: type, period, purgedBy: user?.name || '', ...operator(user) });
      return { text: `${row.title}：已清除 ${res.records} 筆紀錄、${res.bonuses} 筆獎金明細` };
    }, { onProgress });
  },
};

const undoImport = {
  async prepare({ items, projectId }) {
    const item = items[0];
    const planId = item.planId || 'general';
    const records = (await where_('commissionRecords', ['projectId', projectId], ['importBatchId', item.importBatchId])).filter(r => planIdOf(r) === planId);
    if (!records.length) throw new Error('找不到這個匯入批次的紀錄');
    return {
      rows: [{
        key: item.importBatchId, title: `匯入批次 ${records[0].importFileName || item.importBatchId}`, subtitle: `${records.length} 筆｜${records.map(r => r.unitId).join('、')}`,
        fields: [field('count', '筆數', records.length, '全部刪除', 'text', { editable: false })], data: { importBatchId: item.importBatchId, planId },
      }],
      warnings: ['該批次的請佣與獎金紀錄會實體刪除並回溯比例'], irreversible: true, highRisk: true,
    };
  },
  async execute({ rows, projectId, user }) {
    return execute(rows, async (row) => {
      await undoCommissionImportAPI({ projectId, ...row.data, undoneBy: user?.name || '', ...operator(user) });
      return { text: `${row.title} 已撤銷` };
    });
  },
};

// ───────── 方案 ─────────

const BASIS = [{ title: '配套價格（不含車位）', value: 'package' }, { title: '房屋價格（含車位）', value: 'house' }];
const plansOf = async projectId => mergePlans(await fetchCommissionPlans(projectId));

const managePlan = {
  async prepare({ items, projectId }) {
    const item = items[0];
    const plans = await plansOf(projectId);
    const current = plans.find(p => p.id === item.planId);
    const name = String(item.name || '').trim();
    if (item.action !== 'create' && !current) throw new Error('找不到請佣方案，請先查詢方案ID');
    if (item.action !== 'delete' && (!name || name.length > 30)) throw new Error('請填寫 1～30 字的方案名稱');
    if (item.action !== 'delete' && plans.some(p => p.name === name && p.id !== item.planId)) throw new Error('請使用不同的方案名稱');
    if (item.action === 'delete') {
      return {
        rows: [{ key: current.id, title: current.name, fields: [field('name', '請佣方案', current.name, '刪除', 'text', { editable: false })], blocked: isBuiltInPlan(current.id) ? '內建方案不能刪除' : undefined, data: { action: 'delete', id: current.id } }],
        highRisk: true, irreversible: true,
      };
    }
    const create = item.action === 'create';
    const fields = [field('name', '方案名稱', create ? null : current.name, name)];
    if (create) fields.push(field('priceBasis', '採用價格', null, item.priceBasis || 'package', 'select', { options: BASIS }));
    return { rows: [{ key: create ? 'new' : current.id, title: create ? name : current.name, fields, data: { action: item.action, id: create ? `plan_${crypto.randomUUID()}` : current.id } }] };
  },
  async execute({ rows, projectId, user }) {
    return execute(rows, async (row) => {
      const { action, id } = row.data;
      const current = (await plansOf(projectId)).find(p => p.id === id);
      if (action === 'delete') {
        await deleteCommissionPlan(projectId, id, operator(user));
        return { text: `已刪除方案「${row.title}」` };
      }
      const a = afterOf(row);
      if (action === 'create') {
        await createCommissionPlan(projectId, { id, name: a.name, priceBasis: a.priceBasis }, operator(user));
        return { undo: { title: a.name, action, id, after: a.name }, text: `已新增方案「${a.name}」` };
      }
      if (!current || current.name !== row.fields[0].before) throw conflict();
      await updateCommissionPlan(projectId, { id, name: a.name, priceBasis: current.priceBasis }, operator(user));
      return { undo: { title: a.name, action, id, before: current.name, after: a.name }, text: `方案「${current.name}」改名為「${a.name}」` };
    });
  },
  async undo({ undo, projectId, user }) {
    return undoSteps(undo, async (s) => {
      const current = (await plansOf(projectId)).find(p => p.id === s.id);
      if (!current || current.name !== s.after) throw conflict();
      if (s.action === 'create') await deleteCommissionPlan(projectId, s.id, operator(user));
      else await updateCommissionPlan(projectId, { id: s.id, name: s.before, priceBasis: current.priceBasis }, operator(user));
    });
  },
};

// ───────── 請佣獎金設定 ─────────

const BASIS_METHODS = [{ title: '取低', value: 'lower' }, { title: '成交價', value: 'deal' }, { title: '底價', value: 'floor' }];
const TIMINGS = [{ title: '先扣再比', value: 'before' }, { title: '比完再扣', value: 'after' }];
const SETTING = {
  defaultCommissionPct: ['預設佣金比例%', 'number'], preferredPaymentFactor: ['優付折數', 'number'], defaultKeepPct: ['預設保留款%', 'number'], defaultCashPct: ['現金票比例%', 'number'],
  partyALabel: ['甲方標籤', 'text'], partyBLabel: ['乙方標籤', 'text'], projectShortName: ['建案簡稱', 'text'], note1: ['備註一', 'textarea'], note2: ['備註二', 'textarea'],
  claimBasisMethod: ['請佣基準', 'select', BASIS_METHODS], bonusBasisMethod: ['獎金基準', 'select', BASIS_METHODS], partyBFeeTiming: ['介紹費B扣除時機', 'select', TIMINGS],
};
const CATEGORY_KEY = /^cat:(.+):(ratePct|enabled)$/;
const settingsOf = async (projectId, planId) => mergeSettings(await fetchCommissionSettings(projectId, planId));
function settingValue(settings, key) {
  const m = key.match(CATEGORY_KEY);
  if (!m) return settings[key];
  const category = settings.bonusCategories.find(c => c.key === m[1]);
  return m[2] === 'enabled' ? category?.enabled !== false : category?.ratePct;
}
async function writeSettings(projectId, planId, values, settings, user) {
  const data = {};
  let categories = null;
  for (const [key, value] of Object.entries(values)) {
    const m = key.match(CATEGORY_KEY);
    if (!m) { data[key] = value; continue; }
    categories ||= JSON.parse(JSON.stringify(settings.bonusCategories));
    const category = categories.find(c => c.key === m[1]);
    if (!category) throw new Error('獎金類別已被移除');
    category[m[2]] = value;
  }
  if (categories) data.bonusCategories = categories;
  await setCommissionSettings(projectId, { ...data, updatedBy: user?.name || '' }, planId);
}

const updateSettings = {
  async prepare({ items, projectId }) {
    const byPlan = new Map();
    for (const item of items) {
      const planId = item.planId || 'general';
      const changes = byPlan.get(planId) || {};
      for (const key of Object.keys(SETTING)) if (item[key] !== undefined) changes[key] = item[key];
      if (item.categoryKey) {
        if (item.categoryRatePct !== undefined) changes[`cat:${item.categoryKey}:ratePct`] = item.categoryRatePct;
        if (item.categoryEnabled !== undefined) changes[`cat:${item.categoryKey}:enabled`] = item.categoryEnabled;
      }
      byPlan.set(planId, changes);
    }
    const plans = await plansOf(projectId);
    const rows = await Promise.all([...byPlan].map(async ([planId, changes]) => {
      const plan = plans.find(p => p.id === planId);
      if (!plan) throw new Error('找不到請佣方案');
      const settings = await settingsOf(projectId, planId);
      const fields = Object.entries(changes).map(([key, after]) => {
        const m = key.match(CATEGORY_KEY);
        if (m) {
          const category = settings.bonusCategories.find(c => c.key === m[1]);
          if (!category) throw new Error(`沒有獎金類別「${m[1]}」，請先查詢設定`);
          return field(key, `${category.label}${m[2] === 'enabled' ? '啟用' : '比例%'}`, settingValue(settings, key), after, m[2] === 'enabled' ? 'boolean' : 'number');
        }
        const [label, type, options] = SETTING[key];
        return field(key, label, settings[key], after, type, options ? { options } : {});
      }).filter(f => !sameValue(f.before, f.after));
      return { key: planId, title: `${plan.name} 設定`, fields, blocked: fields.length ? undefined : '設定沒有變動', data: { planId } };
    }));
    return { rows, warnings: ['影響之後的新紀錄與匯出，已送出的紀錄金額不變'] };
  },
  async execute({ rows, projectId, user, onProgress }) {
    return execute(rows, async (row) => {
      const { planId } = row.data;
      const settings = await settingsOf(projectId, planId);
      if (row.fields.some(f => !sameValue(settingValue(settings, f.key), f.before))) throw conflict();
      const after = afterOf(row);
      await writeSettings(projectId, planId, after, settings, user);
      return { undo: { title: row.title, planId, before: Object.fromEntries(row.fields.map(f => [f.key, f.before])), after } };
    }, { onProgress });
  },
  async undo({ undo, projectId, user }) {
    return undoSteps(undo, async (s) => {
      const settings = await settingsOf(projectId, s.planId);
      if (Object.entries(s.after).some(([k, v]) => !sameValue(settingValue(settings, k), v))) throw conflict();
      await writeSettings(projectId, s.planId, s.before, settings, user);
    });
  },
};

// ───────── 保留款發還 ─────────

const PAYOUT_TYPE = { owner: '業主請佣', person: '人員獎金' };
const payoutText = p => `${PAYOUT_TYPE[p.type]} ${p.type === 'person' ? p.name : ''} ${money(p.amount)} 元`.replace(/\s+/g, ' ');

const retentionPayout = {
  async prepare({ items, projectId }) {
    const [payouts, bonuses] = await Promise.all([fetchRetentionPayouts(projectId), where_('bonusRecords', ['projectId', projectId])]);
    const rows = items.map((item, i) => {
      if (item.action === 'delete') {
        const current = payouts.find(p => p.id === item.payoutId);
        if (!current) throw new Error('找不到發還紀錄');
        return { key: current.id, title: payoutText(current), fields: [field('record', '發還紀錄', `${current.payoutDate || ''} ${money(current.amount)}`, '刪除', 'text', { editable: false })], data: { action: 'delete', id: current.id } };
      }
      const planId = item.planId || 'general';
      if (!item.type || !(item.amount > 0)) throw new Error('請指定類型與發還金額');
      const person = item.type === 'person' ? bonuses.find(b => b.personKey === item.personKey && b.status !== 'voided' && planIdOf(b) === planId) : null;
      if (item.type === 'person' && !person) throw new Error('找不到這位人員的獎金紀錄，請先查詢人員識別');
      const periods = item.periods || [];
      return {
        key: `add${i}`, title: `${PAYOUT_TYPE[item.type]}${person ? ` ${person.name}` : ''}`, subtitle: periods.map(p => `第${p}期`).join('、'),
        fields: [
          field('amount', '發還金額(元)', null, item.amount, 'number', { required: true }),
          field('payoutDate', '發還日期', null, item.payoutDate || formatDateTW(new Date())),
          field('note', '備註', null, item.note || null),
        ],
        data: { action: 'add', record: { planId, type: item.type, personKey: person ? item.personKey : '', name: person?.name || '', periods } },
      };
    });
    return { rows, highRisk: items.some(i => i.action === 'delete') || undefined };
  },
  async execute({ rows, projectId, user, onProgress }) {
    return execute(rows, async (row) => {
      if (row.data.action === 'delete') {
        const current = await read('retentionPayouts', row.data.id);
        if (!current) throw conflict();
        await deleteRetentionPayout(current.id);
        return { undo: { title: row.title, action: 'delete', data: plain(current) }, text: `已刪除發還紀錄：${row.title}` };
      }
      const a = afterOf(row);
      const ref = await addRetentionPayout({ projectId, ...row.data.record, amount: toNum(a.amount), payoutDate: a.payoutDate || '', note: a.note || '', createdBy: user?.name || '' });
      return { undo: { title: row.title, action: 'add', id: ref.id, amount: toNum(a.amount) }, text: `已登記發還 ${row.title} ${money(a.amount)} 元` };
    }, { onProgress });
  },
  async undo({ undo }) {
    return undoSteps(undo, async (s) => {
      if (s.action === 'delete') return addRetentionPayout(s.data);
      const current = await read('retentionPayouts', s.id);
      if (!current || toNum(current.amount) !== s.amount) throw conflict();
      return deleteRetentionPayout(s.id);
    });
  },
};

export default {
  'finance.edit_commission_record': editRecord,
  'finance.void_commission_record': voidRecord,
  'finance.void_commission_period': voidPeriod,
  'finance.purge_voided_commission': purgeVoided,
  'finance.undo_commission_import': undoImport,
  'finance.manage_commission_plan': managePlan,
  'finance.update_commission_settings': updateSettings,
  'finance.manage_retention_payout': retentionPayout,
};
