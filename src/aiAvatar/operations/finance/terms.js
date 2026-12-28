// 期款範本與公司借貸方案：儲存方式與付款條件設定頁（PaymentTermsSettings.vue）相同
import { doc, getDoc } from 'firebase/firestore';
import { db } from '@/firebase';
import {
  fetchCompanyLoanTemplates, fetchPaymentTermTemplates, setPaymentTermTemplate, updatePaymentTermTemplate, deletePaymentTermTemplate,
  setCompanyLoanTemplate, updateCompanyLoanTemplate, deleteCompanyLoanTemplate,
} from '@/api';
import { BUYER_TYPES, isPaymentTemplateEnabled, paymentTemplatesOverlap, templateBuyerTypes } from '@/utils/paymentTemplateMatch';
import { validatePaymentFormula } from '@/utils/paymentCalculation';
import { sameValue } from '../../registry';
import { field, afterOf, conflict, execute, undoSteps, plain } from './common';

const stamp = () => {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
const read = async (collectionName, id) => {
  const snap = await getDoc(doc(db, collectionName, id));
  return snap.exists() ? { id, ...snap.data() } : null;
};
async function loans(projectId) {
  const res = await fetchCompanyLoanTemplates(projectId);
  if (res.status !== 'success') throw new Error(res.message);
  return res.data;
}
async function templateOf(projectId, id) {
  const t = id ? await read('paymentTermTemplates', id) : null;
  if (!t || t.projectId !== projectId) throw new Error('找不到期款範本，請先查詢範本ID');
  return t;
}
/** 停用中的範本不在 fetch 結果裡；重疊提醒只需看啟用中的 */
const enabledTemplates = async projectId => (await fetchPaymentTermTemplates(projectId)).data || [];

// ───────── 期款範本 ─────────

const TEMPLATE_FIELDS = [
  ['templateName', '範本名稱', 'text'], ['enabled', '啟用', 'boolean'], ['paymentCategory', '期款類別', 'text'], ['propertyType', '物件類型', 'text'],
  ['buyerTypes', '買家類型', 'multiselect'], ['minPrice', '最低價(萬)', 'number'], ['maxPrice', '最高價(萬)', 'number'], ['applyNote', '套用說明', 'textarea'], ['loanName', '公司借貸方案', 'text'],
];
const flatTemplate = (t, loanList) => ({
  templateName: t.templateName, enabled: isPaymentTemplateEnabled(t), paymentCategory: t.paymentCategory || '一般期款', propertyType: t.propertyType || '住家',
  buyerTypes: templateBuyerTypes(t), minPrice: t.minPrice ?? null, maxPrice: t.maxPrice ?? null, applyNote: t.applyNote || '',
  loanName: loanList.find(l => l.id === t.companyLoanTemplateId)?.loanName || '',
});
function templateData(flat, loanList) {
  const types = BUYER_TYPES.filter(type => (flat.buyerTypes || []).includes(type));
  if (!String(flat.templateName || '').trim()) throw new Error('範本名稱不可為空');
  if (!types.length) throw new Error('請至少選擇一種買家類型（首購、非首購）');
  const price = v => (v === null || v === undefined || v === '' || !Number(v) ? null : Number(v));
  const [minPrice, maxPrice] = [price(flat.minPrice), price(flat.maxPrice)];
  if (minPrice !== null && maxPrice !== null && minPrice > maxPrice) throw new Error('最低價不能大於最高價');
  const loan = flat.loanName ? loanList.find(l => l.loanName === flat.loanName) : null;
  if (flat.loanName && !loan) throw new Error(`沒有公司借貸方案「${flat.loanName}」`);
  return {
    templateName: String(flat.templateName).trim(), enabled: flat.enabled !== false, minPrice, maxPrice, buyerType: types.length === 1 ? types[0] : types,
    paymentCategory: flat.paymentCategory || '一般期款', propertyType: String(flat.propertyType || '住家').trim(), applyNote: String(flat.applyNote || '').trim(), companyLoanTemplateId: loan?.id || null,
  };
}

const manageTemplate = {
  async prepare({ items, projectId }) {
    const [loanList, enabled] = await Promise.all([loans(projectId), enabledTemplates(projectId)]);
    const warnings = [];
    const rows = await Promise.all(items.map(async (item, i) => {
      const { action } = item;
      const source = action === 'create' ? null : await templateOf(projectId, item.templateId);
      const current = source ? flatTemplate(source, loanList) : null;
      if (action === 'delete') {
        return { key: source.id, title: source.templateName, fields: [field('templateName', '期款範本', source.templateName, '刪除', 'text', { editable: false })], data: { action, id: source.id, before: current } };
      }
      const changes = Object.fromEntries(TEMPLATE_FIELDS.filter(([k]) => item[k] !== undefined).map(([k]) => [k, item[k]]));
      const next = action === 'update' ? { ...current, ...changes }
        : action === 'copy' ? { ...current, templateName: `${source.templateName} - 複製`, ...changes }
          : { enabled: true, paymentCategory: '一般期款', propertyType: '住家', buyerTypes: ['非首購'], applyNote: '', loanName: '', minPrice: null, maxPrice: null, ...changes };
      const data = templateData(next, loanList);
      const overlaps = enabled.filter(t => (action === 'update' ? t.id !== source.id : true) && paymentTemplatesOverlap(t, data));
      if (data.enabled && overlaps.length) warnings.push(`「${data.templateName}」的適用條件與 ${overlaps.map(t => t.templateName).join('、')} 重疊`);
      const fields = TEMPLATE_FIELDS.filter(([k]) => (action === 'update' ? !sameValue(current[k], next[k]) : true))
        .map(([k, label, type]) => field(k, label, action === 'update' ? current[k] : null, next[k], type, k === 'buyerTypes' ? { options: [...BUYER_TYPES] } : {}));
      return {
        key: `${action}:${source?.id || i}`, title: action === 'update' ? source.templateName : data.templateName,
        subtitle: { create: '新增範本', copy: `複製自 ${source?.templateName}`, update: '' }[action], fields,
        blocked: fields.length ? undefined : '內容沒有變動', data: { action, id: source?.id || null, current },
      };
    }));
    return { rows, warnings, highRisk: items.some(i => i.action === 'delete') || undefined };
  },
  async execute({ rows, projectId, onProgress }) {
    const loanList = await loans(projectId);
    return execute(rows, async (row) => {
      const { action, id } = row.data;
      if (action === 'delete') {
        const source = await templateOf(projectId, id);
        if (!sameValue(flatTemplate(source, loanList), row.data.before)) throw conflict();
        await deletePaymentTermTemplate(id);
        return { undo: { title: row.title, action, id, data: plain(source) }, text: `已刪除期款範本「${row.title}」` };
      }
      if (action === 'update') {
        const source = await templateOf(projectId, id);
        const current = flatTemplate(source, loanList);
        if (row.fields.some(f => !sameValue(current[f.key], f.before))) throw conflict();
        const data = templateData({ ...current, ...afterOf(row) }, loanList);
        const before = templateData(current, loanList);
        await updatePaymentTermTemplate(id, data);
        return { undo: { title: row.title, action, id, before, after: data }, text: `已修改期款範本「${row.title}」` };
      }
      const data = templateData(afterOf(row), loanList);
      const items = action === 'copy' ? JSON.parse(JSON.stringify((await templateOf(projectId, id)).items || [])) : [];
      const newId = `${projectId}_${data.templateName}_${stamp()}`;
      if (await read('paymentTermTemplates', newId)) throw new Error('同名範本剛建立過，請稍後再試');
      await setPaymentTermTemplate(newId, { projectId, ...data, items });
      return { undo: { title: row.title, action: 'create', id: newId, after: data, items }, text: `已新增期款範本「${data.templateName}」` };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    return undoSteps(undo, async (s) => {
      if (s.action === 'delete') {
        if (await read('paymentTermTemplates', s.id)) throw conflict();
        return setPaymentTermTemplate(s.id, s.data);
      }
      const current = await templateOf(projectId, s.id);
      if (Object.entries(s.after).some(([k, v]) => !sameValue(current[k], v))) throw conflict();
      if (s.action === 'create') {
        // 建立後又改過項目的範本不刪
        if (!sameValue(current.items || [], s.items)) throw conflict();
        return deletePaymentTermTemplate(s.id);
      }
      return updatePaymentTermTemplate(s.id, s.before);
    });
  },
};

// ───────── 期款項目 ─────────

const ITEM_FIELDS = [['name', '項目名稱', 'text'], ['conditionalValue', '比例%', 'number'], ['formula', '公式', 'text'], ['roundingMethod', '進位方式', 'select'], ['roundingValue', '進位單位', 'number']];
const ROUNDING = ['四捨五入', '無條件進位', '無條件捨去'];
const extra = key => (key === 'roundingMethod' ? { options: ROUNDING } : {});
const without = (items, ids) => items.filter(i => !ids.includes(i.id));

function checkItem(item, items) {
  if (!item.name) throw new Error('項目名稱為必填');
  const formula = String(item.formula || '').replace(/\s+/g, '');
  const result = validatePaymentFormula(formula, without(items, [item.id]));
  if (result !== true) throw new Error(`「${item.name}」${result}`);
  return { ...item, formula };
}

const editItem = {
  async prepare({ items, projectId }) {
    const templates = new Map();
    const warnings = new Set();
    const rows = [];
    for (const [i, input] of items.entries()) {
      if (!templates.has(input.templateId)) templates.set(input.templateId, await templateOf(projectId, input.templateId));
      const t = templates.get(input.templateId);
      const list = t.items || [];
      const { action } = input;
      if (action === 'add') {
        if (input.parentId && !list.some(x => x.id === input.parentId)) throw new Error('找不到上層項目');
        const draft = { id: `${Date.now()}${i}`, name: input.name || '', parentId: input.parentId || null, formula: input.formula || '', conditionalValue: Number(input.conditionalValue) || 0, roundingMethod: input.roundingMethod || '四捨五入', roundingValue: input.roundingValue ?? 0 };
        if (!draft.formula) warnings.add(`「${draft.name}」沒有公式，試算金額會是 0`);
        rows.push({
          key: draft.id, title: `${t.templateName}：新增 ${draft.name}`, fields: ITEM_FIELDS.map(([k, label, type]) => field(k, label, null, draft[k], type, extra(k))),
          data: { action, templateId: t.id, itemId: draft.id, parentId: draft.parentId },
        });
        t.items = [...list, draft];
        continue;
      }
      const current = list.find(x => x.id === input.itemId);
      if (!current) throw new Error('找不到期款項目，請先用 finance_payment_terms 查項目ID');
      if (action === 'delete') {
        const ids = [current.id, ...list.filter(x => x.parentId === current.id).map(x => x.id)];
        rows.push({
          key: current.id, title: `${t.templateName}：${current.name}`,
          fields: [field('name', '項目', current.name, ids.length > 1 ? `刪除（含 ${ids.length - 1} 個子項目）` : '刪除', 'text', { editable: false })],
          data: { action, templateId: t.id, itemId: current.id, before: current },
        });
        t.items = without(list, ids);
        continue;
      }
      const fields = ITEM_FIELDS.filter(([k]) => input[k] !== undefined && !sameValue(current[k], input[k]))
        .map(([k, label, type]) => field(k, label, current[k] ?? null, input[k], type, extra(k)));
      if (input.name && input.name !== current.name && list.some(x => x.id !== current.id && String(x.formula || '').includes(current.name))) {
        warnings.add(`有其他項目的公式引用「${current.name}」，改名後要一併修改公式`);
      }
      rows.push({ key: current.id, title: `${t.templateName}：${current.name}`, fields, blocked: fields.length ? undefined : '內容沒有變動', data: { action, templateId: t.id, itemId: current.id, before: current } });
      t.items = list.map(x => (x.id === current.id ? { ...current, ...input, id: current.id, parentId: current.parentId } : x));
    }
    for (const t of templates.values()) {
      const total = (t.items || []).filter(x => !x.parentId).reduce((s, x) => s + (Number(x.conditionalValue) || 0), 0);
      if (Math.abs(total - 100) >= 0.01) warnings.add(`「${t.templateName}」修改後比例合計 ${Math.round(total * 100) / 100}%，不是 100%`);
    }
    return { rows, warnings: [...warnings], highRisk: items.some(i => i.action === 'delete') || undefined };
  },
  async execute({ rows, projectId, onProgress }) {
    return execute(rows, async (row) => {
      const { action, templateId, itemId, parentId, before } = row.data;
      const list = (await templateOf(projectId, templateId)).items || [];
      const current = list.find(x => x.id === itemId);
      let next;
      let undo = { title: row.title, action, templateId, itemId };
      if (action === 'add') {
        if (current) throw conflict();
        if (parentId && !list.some(x => x.id === parentId)) throw new Error('上層項目不存在');
        const item = checkItem({ id: itemId, parentId: parentId || null, ...afterOf(row) }, list);
        next = [...list, item];
        undo.after = item;
      } else {
        if (!current || !sameValue(current, before)) throw conflict();
        if (action === 'delete') {
          const removed = list.map((x, index) => ({ x, index })).filter(({ x }) => x.id === itemId || x.parentId === itemId);
          next = without(list, removed.map(r => r.x.id));
          undo.removed = removed;
        } else {
          const item = checkItem({ ...current, ...afterOf(row) }, list);
          next = list.map(x => (x.id === itemId ? item : x));
          undo = { ...undo, before: current, after: item };
        }
      }
      await updatePaymentTermTemplate(templateId, { items: next });
      return { undo, text: `${row.title}：已${{ add: '新增', update: '修改', delete: '刪除' }[action]}` };
    }, { onProgress });
  },
  async undo({ undo, projectId }) {
    return undoSteps(undo, async (s) => {
      let list = (await templateOf(projectId, s.templateId)).items || [];
      const current = list.find(x => x.id === s.itemId);
      if (s.action === 'delete') {
        if (current) throw conflict();
        list = [...list];
        for (const r of s.removed) list.splice(r.index, 0, r.x);
      } else {
        if (!current || !sameValue(current, s.after)) throw conflict();
        list = s.action === 'add' ? without(list, [s.itemId]) : list.map(x => (x.id === s.itemId ? s.before : x));
      }
      await updatePaymentTermTemplate(s.templateId, { items: list });
    });
  },
};

// ───────── 公司借貸方案 ─────────

const LOAN_FIELDS = [
  ['loanName', '方案名稱', 'text'], ['ratioPercent', '成數%', 'number'], ['years', '年限', 'number'], ['periods', '期數', 'number'], ['annualRate', '年利率%', 'number'],
  ['amortizationType', '攤還方式', 'select'], ['roundingMethod', '進位方式', 'select'], ['roundingValue', '進位單位', 'number'], ['note', '備註', 'text'],
];
const loanOptions = k => (k === 'amortizationType' ? { options: ['本金平均攤還', '本息平均攤還'] } : extra(k));
const flatLoan = l => Object.fromEntries(LOAN_FIELDS.map(([k]) => [k, l[k] ?? null]));
// 檢查規則同 CompanyLoanEditor
function checkLoan(l) {
  const data = { ...l, loanName: String(l.loanName || '').trim(), note: String(l.note || '').trim() };
  if (!data.loanName) throw new Error('範本名稱為必填');
  if (!(Number(data.ratioPercent) > 0)) throw new Error('借貸成數須大於 0');
  if (!(Number(data.years) > 0)) throw new Error('年數須大於 0');
  if (!(Number.isInteger(Number(data.periods)) && Number(data.periods) > 0)) throw new Error('期數須為正整數');
  if (Number(data.annualRate) < 0) throw new Error('年利率不可為負數');
  return data;
}

const manageLoan = {
  async prepare({ items, projectId }) {
    const [list, templates] = await Promise.all([loans(projectId), enabledTemplates(projectId)]);
    const warnings = [];
    const rows = items.map((item) => {
      const { action } = item;
      const source = list.find(l => l.loanName === item.loanName);
      if (action !== 'create' && !source) throw new Error(`沒有借貸方案「${item.loanName}」`);
      if (action === 'create' && source) throw new Error(`借貸方案「${item.loanName}」已存在`);
      if (action === 'delete') {
        const using = templates.filter(t => t.companyLoanTemplateId === source.id);
        if (using.length) warnings.push(`${using.map(t => t.templateName).join('、')} 會解除附掛「${source.loanName}」`);
        return { key: source.id, title: source.loanName, fields: [field('loanName', '借貸方案', source.loanName, '刪除', 'text', { editable: false })], data: { action, id: source.id, before: flatLoan(source) } };
      }
      const changes = Object.fromEntries(LOAN_FIELDS.filter(([k]) => k !== 'loanName' && item[k] !== undefined).map(([k]) => [k, item[k]]));
      if (action === 'update' && item.newName) changes.loanName = item.newName;
      const base = source ? flatLoan(source) : { loanName: item.loanName, ratioPercent: 15, years: 3, periods: 12, annualRate: 0, amortizationType: '本金平均攤還', roundingMethod: '四捨五入', roundingValue: 1, note: '' };
      const next = checkLoan({ ...base, ...changes });
      const fields = LOAN_FIELDS.filter(([k]) => action === 'create' || !sameValue(base[k], next[k]))
        .map(([k, label, type]) => field(k, label, action === 'create' ? null : base[k], next[k], type, loanOptions(k)));
      return { key: source?.id || item.loanName, title: item.loanName, fields, blocked: fields.length ? undefined : '內容沒有變動', data: { action, id: source?.id || null, before: source ? base : null } };
    });
    return { rows, warnings, highRisk: items.some(i => i.action === 'delete') || undefined };
  },
  async execute({ rows, projectId, onProgress }) {
    return execute(rows, async (row) => {
      const { action, id, before } = row.data;
      if (action === 'create') {
        const data = checkLoan(afterOf(row));
        const newId = `${projectId}_${data.loanName}_${stamp()}`;
        await setCompanyLoanTemplate(newId, { projectId, ...data });
        return { undo: { title: row.title, action, id: newId, after: data }, text: `已新增借貸方案「${data.loanName}」` };
      }
      const current = await read('companyLoanTemplates', id);
      if (!current || !sameValue(flatLoan(current), before)) throw conflict();
      if (action === 'delete') {
        const using = (await enabledTemplates(projectId)).filter(t => t.companyLoanTemplateId === id).map(t => t.id);
        for (const templateId of using) await updatePaymentTermTemplate(templateId, { companyLoanTemplateId: null });
        await deleteCompanyLoanTemplate(id);
        return { undo: { title: row.title, action, id, data: plain(current), using }, text: `已刪除借貸方案「${row.title}」` };
      }
      const data = checkLoan({ ...before, ...afterOf(row) });
      await updateCompanyLoanTemplate(id, data);
      return { undo: { title: row.title, action, id, before, after: data }, text: `已修改借貸方案「${row.title}」` };
    }, { onProgress });
  },
  async undo({ undo }) {
    return undoSteps(undo, async (s) => {
      const current = await read('companyLoanTemplates', s.id);
      if (s.action === 'delete') {
        if (current) throw conflict();
        await setCompanyLoanTemplate(s.id, s.data);
        for (const templateId of s.using) await updatePaymentTermTemplate(templateId, { companyLoanTemplateId: s.id });
        return;
      }
      if (!current || !sameValue(flatLoan(current), flatLoan(s.after))) throw conflict();
      if (s.action === 'create') await deleteCompanyLoanTemplate(s.id);
      else await updateCompanyLoanTemplate(s.id, s.before);
    });
  },
};

export default {
  'finance.manage_payment_template': manageTemplate,
  'finance.edit_payment_item': editItem,
  'finance.manage_loan_template': manageLoan,
};
