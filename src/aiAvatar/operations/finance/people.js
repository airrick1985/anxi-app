// 獎金類別、當期人員備註、人員欄排序、銷售人員排序與請佣扣款設定
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from '@/firebase';
import {
  fetchCommissionSettings, setCommissionSettings, fetchCommissionPersonOrder, setCommissionPersonOrder, fetchCommissionUnitOrders, setCommissionUnitSort,
  fetchBonusPeriodNotes, setBonusPeriodNotes, updateSalesPersonnelOrders,
} from '@/api';
import { mergeSettings } from '@/utils/commissionCalculation';
import { sameValue } from '../../registry';
import { field, conflict, execute, undoSteps } from './common';

const personnelOf = async projectId => (await getDocs(query(collection(db, 'salesPersonnel'), where('projectId', '==', projectId)))).docs
  .map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order || 0) - (b.order || 0));
const personKeyOf = p => p.phone || `ext:${p.name}`;
function byName(people, name) {
  const hit = people.find(p => p.name === name || p.phone === name);
  if (!hit) throw new Error(`銷售人員名單沒有「${name}」`);
  return hit;
}
/** 指定的排前面，其餘維持原順序 */
const reorder = (list, first) => [...first, ...list.filter(x => !first.includes(x))];

// ───────── 獎金類別（含預設人員） ─────────

const CATEGORY = [
  ['label', '名稱', 'text'], ['mode', '分配對象', 'select'], ['ratePct', '比例%', 'number'], ['enabled', '啟用', 'boolean'], ['rolePositions', '職務', 'multiselect'],
  ['defaultPersonNames', '預設人員', 'multiselect'], ['allocMode', '分配方式', 'select'], ['sourceCatKey', '提撥來源類別', 'text'], ['order', '排序', 'number'],
];
const OPTIONS = {
  mode: [{ title: '銷售（戶別銷售人員）', value: 'individual' }, { title: '依職務', value: 'role' }, { title: '團隊', value: 'team' }, { title: '提撥（交屋團獎）', value: 'handover' }],
  allocMode: [{ title: '均分', value: 'even' }, { title: '單獨', value: 'each' }],
};
const categoriesOf = async (projectId, planId) => mergeSettings(await fetchCommissionSettings(projectId, planId)).bonusCategories;
const writeCategories = (projectId, planId, bonusCategories, user) => setCommissionSettings(projectId, { bonusCategories: JSON.parse(JSON.stringify(bonusCategories)), updatedBy: user?.name || '' }, planId);

const manageCategory = {
  async prepare({ items, projectId }) {
    const item = items[0];
    const planId = item.planId || 'general';
    const list = await categoriesOf(projectId, planId);
    const current = list.find(c => c.key === item.categoryKey || c.label === item.categoryKey);
    if (item.action !== 'create' && !current) throw new Error('沒有這個獎金類別，請先查詢設定');
    if (item.action === 'delete') {
      if (list.some(c => c !== current && c.sourceCatKey === current.key)) throw new Error('有提撥類別以它為來源，請先調整');
      return {
        rows: [{ key: current.key, title: current.label, fields: [field('label', '獎金類別', current.label, '刪除', 'text', { editable: false })], data: { planId, action: 'delete', before: list } }],
        highRisk: true,
      };
    }
    const next = current ? { ...current } : { key: `cat${Date.now().toString(36)}`, label: '新類別', ratePct: 0, mode: 'role', allocMode: 'even', rolePositions: [], enabled: true, order: list.length + 1 };
    for (const [k] of CATEGORY) if (item[k] !== undefined) next[k] = item[k];
    if (next.defaultPersonNames?.length) {
      const people = await personnelOf(projectId);
      next.defaultPersonNames.forEach(n => byName(people, n));
    }
    if (next.mode === 'handover') {
      next.rolePositions = [];
      if (!list.some(c => c.key === next.sourceCatKey && c.mode !== 'handover')) next.sourceCatKey = list.find(c => c.mode === 'individual')?.key || '';
    } else delete next.sourceCatKey;
    const fields = CATEGORY.filter(([k]) => next[k] !== undefined && (!current || !sameValue(current[k], next[k])))
      .map(([k, label, type]) => field(k, label, current ? current[k] ?? null : null, next[k], type, { editable: false, ...(OPTIONS[k] ? { options: OPTIONS[k] } : {}) }));
    return {
      rows: [{ key: next.key, title: next.label, fields, blocked: fields.length ? undefined : '內容沒有變動', data: { planId, action: item.action, before: list, next } }],
      warnings: ['只影響之後送出的獎金'],
    };
  },
  async execute({ rows, projectId, user }) {
    return execute(rows, async (row) => {
      const { planId, action, before, next } = row.data;
      const list = await categoriesOf(projectId, planId);
      if (!sameValue(list, before)) throw conflict();
      const after = action === 'delete' ? list.filter(c => c.key !== row.key) : action === 'create' ? [...list, next] : list.map(c => (c.key === row.key ? next : c));
      await writeCategories(projectId, planId, after, user);
      return { undo: { title: row.title, planId, before: list, after: await categoriesOf(projectId, planId) }, text: `${row.title}：已${{ create: '新增', update: '修改', delete: '刪除' }[action]}` };
    });
  },
  async undo({ undo, projectId, user }) {
    return undoSteps(undo, async (s) => {
      if (!sameValue(await categoriesOf(projectId, s.planId), s.after)) throw conflict();
      await writeCategories(projectId, s.planId, s.before, user);
    });
  },
};

// ───────── 當期人員備註 ─────────

const notesOf = async (projectId, period, personKey) => (await fetchBonusPeriodNotes(projectId)).find(n => Number(n.period) === period && n.personKey === personKey)?.notes || [];

const periodNote = {
  async prepare({ items, projectId }) {
    const people = await personnelOf(projectId);
    const rows = await Promise.all(items.map(async (item) => {
      const person = people.find(p => p.name === item.person || p.phone === item.person);
      const personKey = person ? personKeyOf(person) : `ext:${item.person}`;
      const before = await notesOf(projectId, item.period, personKey);
      const after = item.append ? [...before, ...item.notes] : item.notes;
      return {
        key: `${item.period}:${personKey}`, title: `第${item.period}期 ${person?.name || item.person}`,
        fields: [field('notes', '備註', before.join('\n'), after.join('\n'), 'textarea')],
        data: { period: item.period, personKey },
      };
    }));
    return { rows };
  },
  async execute({ rows, projectId, user, onProgress }) {
    return execute(rows, async (row) => {
      const { period, personKey } = row.data;
      const before = await notesOf(projectId, period, personKey);
      if (!sameValue(before.join('\n'), row.fields[0].before)) throw conflict();
      const notes = String(row.fields[0].after || '').split('\n').filter(Boolean);
      await setBonusPeriodNotes(projectId, [{ period, personKey, notes }], user?.name || '');
      return { undo: { title: row.title, period, personKey, before, after: notes } };
    }, { onProgress });
  },
  async undo({ undo, projectId, user }) {
    return undoSteps(undo, async (s) => {
      if (!sameValue(await notesOf(projectId, s.period, s.personKey), s.after)) throw conflict();
      await setBonusPeriodNotes(projectId, [{ period: s.period, personKey: s.personKey, notes: s.before }], user?.name || '');
    });
  },
};

// ───────── 獎金表人員欄與戶別排序 ─────────

const readSort = async projectId => ({ personOrder: await fetchCommissionPersonOrder(projectId), unitSort: (await fetchCommissionUnitOrders(projectId)).unitSort });
async function writeSort(projectId, values, user) {
  if (values.personOrder) await setCommissionPersonOrder(projectId, values.personOrder, user?.name || '');
  if (values.unitSort) await setCommissionUnitSort(projectId, values.unitSort, user?.name || '');
}
const SORT_OPTIONS = [{ title: '依戶別', value: 'unit' }, { title: '依簽約日期', value: 'contractDate' }];

const sortOrder = {
  async prepare({ items, projectId }) {
    const item = items[0];
    const current = await readSort(projectId);
    const people = await personnelOf(projectId);
    const nameOf = key => people.find(p => personKeyOf(p) === key)?.name || key.replace(/^ext:/, '');
    const fields = [];
    const next = {};
    if (item.personNames?.length) {
      next.personOrder = reorder(current.personOrder, item.personNames.map(n => personKeyOf(byName(people, n))));
      fields.push(field('personOrder', '人員欄順序', current.personOrder.map(nameOf).join('、'), next.personOrder.map(nameOf).join('、'), 'text', { editable: false }));
    }
    if (item.unitSort && item.unitSort !== current.unitSort) {
      next.unitSort = item.unitSort;
      fields.push(field('unitSort', '戶別排序', current.unitSort, item.unitSort, 'select', { options: SORT_OPTIONS, editable: false }));
    }
    return { rows: [{ key: 'sort', title: '獎金表排序', fields, blocked: fields.length ? undefined : '順序沒有變動', data: { next, current } }] };
  },
  async execute({ rows, projectId, user }) {
    return execute(rows, async (row) => {
      const { next, current } = row.data;
      if (!sameValue(await readSort(projectId), current)) throw conflict();
      await writeSort(projectId, next, user);
      const before = Object.fromEntries(Object.keys(next).map(k => [k, current[k]]));
      return { undo: { title: row.title, before, after: next }, text: '獎金表排序已儲存' };
    });
  },
  async undo({ undo, projectId, user }) {
    return undoSteps(undo, async (s) => {
      const current = await readSort(projectId);
      if (Object.entries(s.after).some(([k, v]) => !sameValue(current[k], v))) throw conflict();
      // 原本沒有自訂順序時要寫回空陣列
      if (s.before.personOrder) await setCommissionPersonOrder(projectId, s.before.personOrder, user?.name || '');
      if (s.before.unitSort) await setCommissionUnitSort(projectId, s.before.unitSort, user?.name || '');
    });
  },
};

const reorderPersonnel = {
  async prepare({ items, projectId }) {
    const people = await personnelOf(projectId);
    const ids = reorder(people.map(p => p.id), items[0].names.map(n => byName(people, n).id));
    const names = list => list.map(id => people.find(p => p.id === id).name).join('、');
    const before = people.map(p => p.id);
    return {
      rows: [{ key: 'personnel', title: '銷售人員排序', fields: [field('order', '順序', names(before), names(ids), 'text', { editable: false })], blocked: sameValue(before, ids) ? '順序沒有變動' : undefined, data: { before, ids, orders: people.map(p => p.order ?? 0) } }],
    };
  },
  async execute({ rows, projectId }) {
    return execute(rows, async (row) => {
      const { before, ids, orders } = row.data;
      if (!sameValue((await personnelOf(projectId)).map(p => p.id), before)) throw conflict();
      await updateSalesPersonnelOrders(projectId, ids.map((id, i) => ({ id, order: (i + 1) * 10 })));
      return { undo: { title: row.title, after: ids, restore: before.map((id, i) => ({ id, order: orders[i] })) }, text: '銷售人員順序已更新' };
    });
  },
  async undo({ undo, projectId }) {
    return undoSteps(undo, async (s) => {
      for (const [i, id] of s.after.entries()) {
        const snap = await getDoc(doc(db, 'salesPersonnel', id));
        if (!snap.exists() || snap.data().order !== (i + 1) * 10) throw conflict();
      }
      await updateSalesPersonnelOrders(projectId, s.restore);
    });
  },
};

export default {
  'finance.manage_bonus_category': manageCategory,
  'finance.set_bonus_period_notes': periodNote,
  'finance.set_commission_sort': sortOrder,
  'finance.reorder_personnel': reorderPersonnel,
};
