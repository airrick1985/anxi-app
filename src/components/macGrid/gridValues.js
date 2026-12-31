/** MacGrid 儲存格的值：讀取、顯示文字、解析輸入、寫入、比較 */
import { formatDateSlash } from '@/utils/dateInput';
import { parseBooleanInput } from '@/utils/customFields';

export const isBlank = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);

const readPath = (data, path) => {
  let cur = data;
  for (const key of path) {
    if (cur === null || cur === undefined) return undefined;
    cur = cur[key];
  }
  return cur;
};

const writePath = (data, path, value) => {
  let cur = data;
  for (const key of path.slice(0, -1)) {
    // 換新物件不就地改內層：內層可能和資料來源共用參照，取消修改時要靠來源還原
    cur[key] = { ...(cur[key] || {}) };
    cur = cur[key];
  }
  cur[path[path.length - 1]] = value;
};

export const cellParams = (col, node, env, extra) => ({
  data: node.data, node, colDef: col.def, column: col, api: env.api, context: env.context,
  getValue: (key) => env.getValue(key, node),
  ...extra,
});

export function readValue(col, node, env) {
  if (typeof col.def.valueGetter === 'function') return col.def.valueGetter(cellParams(col, node, env));
  return col.path ? readPath(node.data, col.path) : undefined;
}

/** 沒有 valueFormatter 時的顯示文字；檔案、訊息等物件顯示名稱，沒有名稱的不顯示 */
export function plainText(v) {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) return v.map(plainText).filter(Boolean).join('、');
  if (v instanceof Date) return formatDateSlash(v);
  if (typeof v === 'object') return typeof v.toDate === 'function' ? formatDateSlash(v) : String(v.name ?? '');
  return String(v);
}

export function displayText(col, node, env, value = readValue(col, node, env)) {
  if (typeof col.def.valueFormatter === 'function') return plainText(col.def.valueFormatter(cellParams(col, node, env, { value })));
  return plainText(value);
}

/** 複製／匯出的文字：開關用 TRUE／FALSE（Excel 看得懂，也能貼回來） */
export const copyText = (col, node, env) => (col.kind === 'switch'
  ? (readValue(col, node, env) === true ? 'TRUE' : 'FALSE')
  : displayText(col, node, env));

/** 開始編輯時的文字：用原始值，不帶千分位與單位；多人、日期等用顯示文字 */
export function editText(col, node, env) {
  const v = readValue(col, node, env);
  if (isBlank(v)) return '';
  return typeof v === 'object' ? displayText(col, node, env, v) : String(v);
}

export const selectValues = (col, node, env) => {
  const p = col.def.cellEditorParams;
  const resolved = typeof p === 'function' ? p(cellParams(col, node, env)) : p;
  return Array.isArray(resolved?.values) ? resolved.values : [];
};

/**
 * 輸入文字 → 要寫入的值；開關與下拉選單認不得的內容不寫入
 * @param {boolean} numeric 這一欄現有資料全部是數字（沒有自訂 parser 時，數字文字存成數字）
 * @returns {{ ok: true, value: any, unsure?: boolean } | { ok: false }} unsure：不在選項內，交給欄位的 valueSetter 決定收不收
 */
export function parseInput(col, node, env, text, numeric = false) {
  if (col.kind === 'switch') {
    const r = parseBooleanInput(text);
    if (r.empty) return { ok: true, value: false };
    return r.ok ? { ok: true, value: r.value } : { ok: false };
  }
  if (col.kind === 'select') {
    const s = String(text ?? '').trim();
    if (s === '') return { ok: true, value: typeof col.def.valueParser === 'function' ? callParser(col, node, env, '') : null };
    const hit = selectValues(col, node, env).find(v => String(v) === s);
    if (hit !== undefined) return { ok: true, value: hit };
    return typeof col.def.valueSetter === 'function' ? { ok: true, value: s, unsure: true } : { ok: false };
  }
  if (typeof col.def.valueParser === 'function') return { ok: true, value: callParser(col, node, env, text) };
  // 有自訂 setter 的欄位自己決定空白怎麼存
  if (text === '') return { ok: true, value: typeof col.def.valueSetter === 'function' ? '' : null };
  if (numeric && String(text).trim() !== '' && Number.isFinite(Number(text))) return { ok: true, value: Number(text) };
  return { ok: true, value: text };
}

const callParser = (col, node, env, newValue) => col.def.valueParser(cellParams(col, node, env, { newValue, oldValue: readValue(col, node, env) }));

const sameValue = (a, b) => {
  if (isBlank(a) && isBlank(b)) return true;
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
  return Object.is(a, b);
};

/** 寫進列資料（就地改 node.data，和 AG Grid 相同，頁面靠它取寫入後的值）；回傳有沒有變 */
export function writeValue(col, node, env, newValue) {
  const oldValue = readValue(col, node, env);
  if (typeof col.def.valueSetter === 'function') {
    const changed = col.def.valueSetter(cellParams(col, node, env, { oldValue, newValue })) !== false;
    return { changed, oldValue };
  }
  if (!col.path || sameValue(oldValue, newValue)) return { changed: false, oldValue };
  writePath(node.data, col.path, newValue);
  return { changed: true, oldValue };
}

// 戶號 A1-2 排在 A1-10 前面；中文依筆畫
const collator = new Intl.Collator('zh-Hant-TW', { numeric: true, sensitivity: 'base' });

export function compareValues(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  if (typeof a === 'boolean' && typeof b === 'boolean') return Number(a) - Number(b);
  const ta = timeOf(a);
  const tb = timeOf(b);
  if (ta !== null && tb !== null) return ta - tb;
  return collator.compare(plainText(a), plainText(b));
}

const timeOf = (v) => (v instanceof Date ? v.getTime() : typeof v?.toMillis === 'function' ? v.toMillis() : null);

/**
 * 排序：依序比較各欄；空白一律排最後
 * @param {object[]} nodes
 * @param {{ col: object, dir: 'asc'|'desc' }[]} sorts
 */
export function sortNodes(nodes, sorts, env) {
  if (sorts.length === 0) return nodes;
  const rows = nodes.map((node, i) => ({ node, i, keys: sorts.map(s => sortKey(s.col, node, env)) }));
  rows.sort((a, b) => {
    for (let k = 0; k < sorts.length; k += 1) {
      const { col, dir } = sorts[k];
      const va = a.keys[k];
      const vb = b.keys[k];
      const ea = isBlank(va);
      const eb = isBlank(vb);
      if (ea !== eb) return ea ? 1 : -1;
      if (ea) continue;
      const r = typeof col.def.comparator === 'function' ? col.def.comparator(va, vb, a.node, b.node, dir === 'desc') : compareValues(va, vb);
      if (r) return dir === 'desc' ? -r : r;
    }
    return a.i - b.i;
  });
  return rows.map(r => r.node);
}

const sortKey = (col, node, env) => {
  const v = readValue(col, node, env);
  if (col.kind === 'switch') return v === true;
  // 檔案、訊息清單：依數量排
  if (Array.isArray(v) && v.some(x => x && typeof x === 'object')) return v.length;
  return v;
};
