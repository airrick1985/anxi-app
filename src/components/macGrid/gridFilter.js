/**
 * MacGrid 篩選：條件格式沿用 AG Grid 的 filterModel
 *   勾選值 { filterType: 'set', values: ['A1', null] }（null＝空白）
 *   單一條件 { filterType: 'text'|'number'|'date', type, filter, filterTo, dateFrom, dateTo }
 *   兩個條件 { filterType, operator: 'AND'|'OR', conditions: [條件, 條件] }
 */
import { formatDateIso, formatDateSlash, toDateOrNull } from '@/utils/dateInput';
import { cellParams, compareValues, displayText, isBlank, plainText, readValue } from './gridValues';

export const BLANK_LABEL = '(空白)';
export const HAS_DATA = '有資料';

const BLANKS = [{ value: 'blank', title: '空白' }, { value: 'notBlank', title: '非空白' }];
export const CONDITION_TYPES = {
  text: [
    { value: 'contains', title: '包含' }, { value: 'notContains', title: '不包含' },
    { value: 'equals', title: '等於' }, { value: 'notEqual', title: '不等於' },
    { value: 'startsWith', title: '開頭為' }, { value: 'endsWith', title: '結尾為' }, ...BLANKS,
  ],
  number: [
    { value: 'equals', title: '等於' }, { value: 'notEqual', title: '不等於' },
    { value: 'greaterThan', title: '大於' }, { value: 'greaterThanOrEqual', title: '大於或等於' },
    { value: 'lessThan', title: '小於' }, { value: 'lessThanOrEqual', title: '小於或等於' },
    { value: 'inRange', title: '介於' }, ...BLANKS,
  ],
  date: [
    { value: 'equals', title: '等於' }, { value: 'notEqual', title: '不等於' },
    { value: 'lessThan', title: '早於' }, { value: 'greaterThan', title: '晚於' },
    { value: 'inRange', title: '介於' }, ...BLANKS,
  ],
};
export const defaultConditionType = (kind) => (kind === 'text' ? 'contains' : 'equals');
export const needsNoInput = (type) => type === 'blank' || type === 'notBlank';

const typeTitle = (kind, type) => CONDITION_TYPES[kind]?.find(t => t.value === type)?.title || type;

// ───────────── 取值 ─────────────

const filterValue = (col, node, env) => (typeof col.def.filterValueGetter === 'function'
  ? col.def.filterValueGetter(cellParams(col, node, env))
  : readValue(col, node, env));

const setKey = (v) => {
  if (isBlank(v)) return null;
  if (v instanceof Date || typeof v?.toDate === 'function') return formatDateIso(v);
  if (typeof v === 'object') return HAS_DATA; // 檔案、訊息等：只分有沒有
  return String(v);
};

// 開關欄；有自訂篩選值（是／否）的照自訂的
const isPlainSwitch = (col) => col.kind === 'switch' && typeof col.def.filterValueGetter !== 'function';

/** 一格對應到勾選清單的哪些值；多人（陣列）每個人各算一個 */
export function setKeysOf(col, node, env) {
  const v = filterValue(col, node, env);
  if (isPlainSwitch(col)) return [String(v === true)];
  if (Array.isArray(v)) return v.length ? [...new Set(v.map(setKey))] : [null];
  return [setKey(v)];
}

/** 勾選清單：[{ key, label }]，空白排最前面 */
export function setOptions(col, nodes, env) {
  const labels = new Map();
  for (const node of nodes) {
    const keys = setKeysOf(col, node, env);
    for (const key of keys) {
      if (labels.has(key)) continue;
      labels.set(key, key === null ? BLANK_LABEL : setLabel(col, node, env, key, keys.length));
    }
  }
  return [...labels]
    .map(([key, label]) => ({ key, label }))
    .sort((a, b) => (a.key === null ? -1 : b.key === null ? 1 : compareValues(a.label, b.label)));
}

function setLabel(col, node, env, key, count) {
  if (isPlainSwitch(col)) return key === 'true' ? '開啟' : '關閉';
  if (key === HAS_DATA || count > 1) return key;
  const v = readValue(col, node, env);
  if (Array.isArray(v) || typeof col.def.filterValueGetter === 'function') return key;
  return displayText(col, node, env, v) || key;
}

// ───────────── 判斷 ─────────────

const norm = (s) => String(s ?? '').trim().toLowerCase();

function testText(cond, value) {
  const text = norm(plainText(value));
  if (cond.type === 'blank') return text === '';
  if (cond.type === 'notBlank') return text !== '';
  const q = norm(cond.filter);
  if (cond.type === 'notContains') return !text.includes(q);
  if (cond.type === 'notEqual') return text !== q;
  if (cond.type === 'equals') return text === q;
  if (cond.type === 'startsWith') return text.startsWith(q);
  if (cond.type === 'endsWith') return text.endsWith(q);
  return text.includes(q);
}

// 數字與日期（換成整數日期）共用；介於含頭尾
function testOrder(cond, n, from, to) {
  if (cond.type === 'blank') return n === null;
  if (cond.type === 'notBlank') return n !== null;
  if (cond.type === 'notEqual') return n !== from;
  if (n === null) return false;
  if (cond.type === 'greaterThan') return n > from;
  if (cond.type === 'greaterThanOrEqual') return n >= from;
  if (cond.type === 'lessThan') return n < from;
  if (cond.type === 'lessThanOrEqual') return n <= from;
  if (cond.type === 'inRange') return n >= Math.min(from, to) && n <= Math.max(from, to);
  return n === from;
}

export const toFilterNumber = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const s = v.replace(/[,\s%]/g, '');
  return s !== '' && Number.isFinite(Number(s)) ? Number(s) : null;
};

// 只比日期：存檔時間可能是 08:00
const dayOf = (v) => {
  const iso = formatDateIso(typeof v === 'string' ? v.split(' ')[0] : v);
  return iso ? Number(iso.replace(/-/g, '')) : null;
};

function conditionTest(cond) {
  if (cond.filterType === 'number') return (v) => testOrder(cond, toFilterNumber(v), Number(cond.filter), Number(cond.filterTo));
  if (cond.filterType === 'date') {
    const from = dayOf(cond.dateFrom);
    const to = dayOf(cond.dateTo);
    return (v) => testOrder(cond, dayOf(v), from, to);
  }
  return (v) => testText(cond, v);
}

/** 一欄的條件 → 判斷函式 (node) => boolean */
export function buildTest(col, model, env) {
  if (model.filterType === 'set') {
    const values = new Set(model.values || []);
    return (node) => setKeysOf(col, node, env).some(k => values.has(k));
  }
  const tests = (model.conditions || [model]).map(c => conditionTest({ filterType: model.filterType, ...c }));
  const any = model.operator === 'OR';
  return (node) => {
    const v = filterValue(col, node, env);
    return any ? tests.some(t => t(v)) : tests.every(t => t(v));
  };
}

/** 通過全部篩選的列；except：不套用這一欄（算它自己的勾選清單時用） */
export function filterNodes(nodes, filterModel, colById, env, except = '') {
  const tests = Object.entries(filterModel)
    .filter(([id]) => id !== except && colById.has(id))
    .map(([id, model]) => buildTest(colById.get(id), model, env));
  return tests.length === 0 ? nodes : nodes.filter(n => tests.every(t => t(n)));
}

// ───────────── 建立條件 ─────────────

/** 條件填完整才成立，沒填完回傳 null */
export function makeCondition(kind, { type, from, to }) {
  const base = { filterType: kind, type };
  if (needsNoInput(type)) return base;
  if (kind === 'text') return norm(from) === '' ? null : { ...base, filter: String(from).trim() };
  if (kind === 'number') {
    const a = toFilterNumber(String(from ?? ''));
    if (a === null) return null;
    if (type !== 'inRange') return { ...base, filter: a };
    const b = toFilterNumber(String(to ?? ''));
    return b === null ? null : { ...base, filter: a, filterTo: b };
  }
  const a = formatDateIso(from);
  if (!a) return null;
  if (type !== 'inRange') return { ...base, dateFrom: `${a} 00:00:00`, dateTo: null };
  const b = formatDateIso(to);
  return b ? { ...base, dateFrom: `${a} 00:00:00`, dateTo: `${b} 00:00:00` } : null;
}

/** 條件 → 表單欄位 */
export function conditionForm(kind, cond) {
  if (!cond) return { type: defaultConditionType(kind), from: '', to: '' };
  if (kind === 'date') return { type: cond.type, from: (cond.dateFrom || '').split(' ')[0], to: (cond.dateTo || '').split(' ')[0] };
  return { type: cond.type, from: String(cond.filter ?? ''), to: String(cond.filterTo ?? '') };
}

export function joinConditions(kind, list, operator) {
  const conditions = list.filter(Boolean);
  if (conditions.length === 0) return null;
  return conditions.length === 1 ? conditions[0] : { filterType: kind, operator, conditions };
}

// ───────────── 說明文字 ─────────────

const condText = (kind, c) => {
  const title = typeTitle(kind, c.type);
  if (needsNoInput(c.type)) return title;
  const show = (raw) => (kind === 'date' ? formatDateSlash(toDateOrNull(String(raw || '').split(' ')[0])) : String(raw ?? ''));
  const from = show(kind === 'date' ? c.dateFrom : c.filter);
  if (c.type === 'inRange') return `${title} ${from} ~ ${show(kind === 'date' ? c.dateTo : c.filterTo)}`;
  return `${title}「${from}」`;
};

/** 篩選條件的文字；labelOf：勾選值 → 顯示文字 */
export function describeModel(col, model, labelOf = (k) => k) {
  if (model.filterType === 'set') {
    const values = model.values || [];
    if (values.length === 0) return '未勾選任何項目';
    const shown = values.slice(0, 3).map(k => (k === null ? BLANK_LABEL : labelOf(k))).join('、');
    return values.length > 3 ? `${shown} 等 ${values.length} 項` : shown;
  }
  const list = (model.conditions || [model]).map(c => condText(model.filterType, c));
  return list.join(model.operator === 'OR' ? ' 或 ' : ' 且 ');
}
