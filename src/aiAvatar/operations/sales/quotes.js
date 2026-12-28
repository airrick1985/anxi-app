// 報價方案與送主管確認
import {
  fetchQuotePlans, saveQuotePlans, fetchPaymentTermTemplates, checkQuoteFloor, listQuoteSupervisors, notifyQuoteApproval,
} from '@/api';
import { planError, taipeiNowString } from '@/utils/quotePlanUtils';
import { runRows, sameValue, describeRow } from '../../registry';
import { listByProject, findByProject, ok, values, undoEach } from './common';

// ---- 方案 ----
const ADJUST = { perTsubo: '每坪加減（萬）', directAmount: '直接加減（萬）', totalPrice: '輸入總價（萬）' };
const local = v => (v ? String(v).replace(' ', 'T').slice(0, 16) : '');
const shown = v => (v ? v.replace('T', ' ') : null);

const loadPlans = async projectId => ok(await fetchQuotePlans(projectId), '讀取方案失敗').data;
const templatesOf = async projectId => ok(await fetchPaymentTermTemplates(projectId), '讀取期款範本失敗').data.filter(t => t.paymentCategory !== '配套期款');
const savePlans = async (projectId, plans, userName) => ok(await saveQuotePlans(projectId, plans.map((p, i) => ({ ...p, order: i })), userName));

const planFields = (plan, templates) => {
  const amount = mode => (plan?.adjustments || []).find(a => a.mode === mode)?.value ?? null;
  return {
    name: plan?.name || null,
    templates: (plan?.paymentTemplateIds || []).map(id => templates.find(t => t.id === id)?.templateName).filter(Boolean),
    perTsubo: amount('perTsubo'), directAmount: amount('directAmount'), totalPrice: amount('totalPrice'),
    activeFrom: shown(plan?.activeFrom), activeUntil: shown(plan?.activeUntil), note: plan?.note || null,
  };
};

const savePlan = {
  async prepare({ items, projectId }) {
    const [plans, templates] = await Promise.all([loadPlans(projectId), templatesOf(projectId)]);
    const item = items[0];
    const plan = item.planName ? plans.find(p => p.name === item.planName) : null;
    if (item.planName && !plan) throw new Error(`查無方案「${item.planName}」`);
    if (!plan && !item.name) throw new Error('請填寫方案名稱');
    const unknown = (item.templates || []).filter(n => !templates.some(t => t.templateName === n));
    if (unknown.length) throw new Error(`查無期款範本：${unknown.join('、')}`);
    const before = planFields(plan, templates);
    if (item.remove) {
      if (!plan) throw new Error('請指定要刪除的方案');
      return { rows: [{ key: plan.id, title: plan.name, data: { remove: true, before: plan }, fields: [{ key: 'remove', label: '刪除方案', type: 'text', before: plan.name, after: null, editable: false }] }], highRisk: true, warnings: ['已設定此方案的戶別將自動忽略該方案'] };
    }
    const after = { ...before };
    for (const k of Object.keys(before)) if (item[k] !== undefined) after[k] = item[k];
    if (item.disable) after.activeUntil = shown(taipeiNowString());
    const meta = {
      name: ['名稱', 'text'], templates: ['付款方式', 'multiselect'], perTsubo: [ADJUST.perTsubo, 'number'], directAmount: [ADJUST.directAmount, 'number'],
      totalPrice: [ADJUST.totalPrice, 'number'], activeFrom: ['啟用時間', 'datetime'], activeUntil: ['結束時間', 'datetime'], note: ['文字內容', 'textarea'],
    };
    const fields = Object.entries(meta).map(([key, [label, type]]) => ({
      key, label, type, before: before[key], after: after[key], ...(key === 'templates' ? { options: templates.map(t => t.templateName) } : {}),
    }));
    return { rows: [{ key: plan?.id || 'new', title: plan?.name || item.name, data: { before: plan || null }, fields }] };
  },
  async execute({ rows, projectId, user }) {
    let undo;
    const { applied, failed } = await runRows(rows, async row => {
      const [plans, templates] = await Promise.all([loadPlans(projectId), templatesOf(projectId)]);
      const old = plans.find(p => p.id === row.key);
      if (row.data.before && !sameValue(old, row.data.before)) throw new Error('方案已被其他人修改');
      let next;
      if (row.data.remove) {
        next = plans.filter(p => p.id !== row.key);
      } else {
        const v = values(row);
        const num = x => (x === null || x === undefined || x === '' ? null : Number(x));
        const adjustments = (num(v.totalPrice) !== null ? ['totalPrice'] : ['perTsubo', 'directAmount'])
          .filter(mode => num(v[mode]) !== null).map(mode => ({ mode, value: num(v[mode]) }));
        const payload = {
          id: old?.id || crypto.randomUUID(), name: String(v.name || '').trim(),
          paymentTemplateIds: (v.templates || []).map(n => templates.find(t => t.templateName === n)?.id).filter(Boolean),
          activeFrom: local(v.activeFrom), activeUntil: local(v.activeUntil), adjustments, note: String(v.note || '').trim(),
        };
        const error = planError(payload, plans);
        if (error) throw new Error(error);
        next = old ? plans.map(p => (p.id === old.id ? { ...p, ...payload } : p)) : [...plans, { ...payload, order: plans.length }];
      }
      await savePlans(projectId, next, user.name);
      undo = [{ title: row.title, before: plans, after: await loadPlans(projectId) }];
      return row.data.remove ? `已刪除方案「${row.title}」` : describeRow(row);
    });
    return { applied, failed, ...(undo ? { undo } : {}) };
  },
  async undo({ undo, projectId, user }) {
    return undoEach(undo, async ({ before, after }) => {
      if (!sameValue(await loadPlans(projectId), after)) throw new Error('方案之後又被修改過');
      await savePlans(projectId, before, user.name);
    });
  },
};

// ---- 送主管確認 ----
const num = v => Number(v) || 0;

async function notifyUnits(projectId, items) {
  const parkings = await listByProject('salesParkings', projectId);
  const out = [];
  for (const item of items) {
    const unit = await findByProject('salesHouseholds', projectId, 'unitId', item.unitId);
    if (!unit) throw new Error(`查無戶別 ${item.unitId}`);
    const spots = (item.parkingSpotIds || []).map(id => {
      const p = parkings.find(x => x.spotId === id);
      if (!p) throw new Error(`查無車位 ${id}`);
      return { spotId: id, priceList: num(p.price_list) };
    });
    const parkingList = spots.reduce((s, p) => s + p.priceList, 0);
    const listPrice = num(unit.price_list_house_total);
    const quoteTotal = Math.round(item.quoteTotal ?? listPrice + parkingList);
    out.push({
      internalId: unit.unitId, unitId: unit.unitId, quoteTotal, areaHousePing: num(unit.area_house_ping), usePackageDeal: false, packageDeal: 0, packageAmount: 0,
      houseListPrice: listPrice, houseNegotiatedPrice: quoteTotal - parkingList, parking: spots, parkingSpotIds: spots.map(p => p.spotId),
    });
  }
  return out;
}

const notifyApproval = {
  async prepare({ items, projectId, user }) {
    const units = await notifyUnits(projectId, items);
    const [check, list] = await Promise.all([
      checkQuoteFloor({ projectId, operatorKey: user.key, items: units.map(u => ({ internalId: u.internalId, unitId: u.unitId, quoteTotal: u.quoteTotal, parkingSpotIds: u.parkingSpotIds })) }),
      listQuoteSupervisors({ projectId, operatorKey: user.key }),
    ]);
    ok(check, '核對失敗'); ok(list, '載入主管名單失敗');
    const supervisors = (list.supervisors || []).filter(s => s.hasLine || s.hasEmail);
    const rows = units.map((u, i) => {
      const wanted = items[i].supervisorNames;
      const need = check.results.find(r => r.internalId === u.internalId)?.needsApproval;
      return {
        key: u.unitId, title: u.unitId, data: { salesName: items[i].salesName || user.name },
        fields: [
          { key: 'quoteTotal', label: '報價總價（含車位）', type: 'number', unit: '萬', before: null, after: u.quoteTotal, required: true },
          { key: 'parking', label: '車位', type: 'text', before: null, after: u.parkingSpotIds.join('、') || null, editable: false },
          { key: 'supervisors', label: '通知主管', type: 'multiselect', options: supervisors.map(s => ({ title: s.name, value: s.userKey })), before: null, after: supervisors.filter(s => !wanted?.length || wanted.includes(s.name)).map(s => s.userKey), required: true },
        ],
        ...(need ? {} : { blocked: '未低於授權底價，不需主管確認' }),
      };
    });
    return { rows, highRisk: true, irreversible: true, warnings: ['會發 LINE／Email 給勾選的主管；不會解除你報價單上的列印限制'] };
  },
  async execute({ rows, projectId, projectName, user }) {
    const applied = []; const failed = [];
    const groups = new Map();
    for (const row of rows) {
      const keys = values(row).supervisors || [];
      if (!keys.length) { failed.push(`${row.title}：請選擇主管`); continue; }
      const id = `${[...keys].sort().join()}|${row.data.salesName}`;
      (groups.get(id) || groups.set(id, { keys, salesName: row.data.salesName, rows: [] }).get(id)).rows.push(row);
    }
    for (const g of groups.values()) {
      const titles = g.rows.map(r => r.title).join('、');
      try {
        const units = await notifyUnits(projectId, g.rows.map(r => ({
          unitId: r.key, quoteTotal: Number(values(r).quoteTotal), parkingSpotIds: String(values(r).parking || '').split('、').filter(Boolean),
        })));
        const res = ok(await notifyQuoteApproval({ projectId, projectName, operatorKey: user.key, operatorName: user.name, salesName: g.salesName, salesPhone: '', supervisorKeys: g.keys, units }), '通知失敗');
        if (res.skipped === 'no-breach') { failed.push(`${titles}：依最新底價已不需主管確認`); continue; }
        const sent = (res.supervisors || []).filter(s => s.status === 'sent' || s.status === 'simulated');
        if (!sent.length) failed.push(`${titles}：主管通知全部失敗`);
        else applied.push(`${titles}：已通知 ${sent.map(s => s.name).join('、')}${res.simulated ? '（試用建案，未實際發送）' : ''}`);
      } catch (e) {
        failed.push(`${titles}：${e.message}`);
      }
    }
    return { applied, failed };
  },
};

export default { 'sales.save_quote_plan': savePlan, 'sales.notify_quote_approval': notifyApproval };
