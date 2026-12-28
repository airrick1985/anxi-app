// 資料集：查詢結果整份留在後端，模型只看到前幾列與總數。
// 統計、排序、匯出、批次修改都引用資料集編號，數字由程式計算，不經過模型抄寫。

const PREVIEW_ROWS = 30;
const PREVIEW_CHARS = 9000;
const MAX_ROWS = 20000;

const isEmpty = v => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);
const toNumber = v => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v !== 'string') return null;
  const n = Number(v.replace(/[,，\s]/g, ''));
  return v.trim() !== '' && Number.isFinite(n) ? n : null;
};
const asText = v => (Array.isArray(v) ? v.join('、') : isEmpty(v) ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v));

function columnsOf(rows) {
  const seen = new Set();
  for (const r of rows.slice(0, 500)) for (const k of Object.keys(r)) seen.add(k);
  return [...seen];
}

function createStore() {
  const map = new Map();
  let seq = 0;
  return {
    add({ rows, columns, title, noExport }, id = null) {
      const key = id || `ds${++seq}`;
      const list = rows.slice(0, MAX_ROWS);
      map.set(key, { id: key, title: title || '', rows: list, columns: columns && columns.length ? columns : columnsOf(list), truncated: rows.length > MAX_ROWS, noExport: noExport === true });
      return map.get(key);
    },
    get(id) {
      const ds = map.get(String(id || ''));
      if (!ds) throw new Error(`找不到資料集 ${id}；可用的有：${[...map.keys()].join('、') || '（尚無）'}。資料集只在同一次回覆內有效：請重新查詢，先前上傳的試算表用 view_attachment 開啟`);
      return ds;
    },
    ids: () => [...map.keys()],
  };
}

/** 給模型看的摘要 */
function preview(ds) {
  const rows = [];
  let chars = 0;
  for (const r of ds.rows.slice(0, PREVIEW_ROWS)) {
    const compact = Object.fromEntries(Object.entries(r).filter(([, v]) => !isEmpty(v)));
    chars += JSON.stringify(compact).length;
    if (chars > PREVIEW_CHARS && rows.length) break;
    rows.push(compact);
  }
  const out = { datasetId: ds.id, total: ds.rows.length, columns: ds.columns, rows };
  if (rows.length < ds.rows.length) out.note = `只列出前 ${rows.length} 筆；統計請用 analyze_data，完整清單請用 show_table，不可自行推估其餘資料。`;
  if (ds.truncated) out.warning = `資料超過 ${MAX_ROWS} 筆，已截斷`;
  return out;
}

function compare(a, b) {
  const na = toNumber(a); const nb = toNumber(b);
  if (na !== null && nb !== null) return na - nb;
  return asText(a).localeCompare(asText(b), 'zh-Hant', { numeric: true });
}

const OPS = {
  eq: (v, x) => compare(v, x) === 0,
  ne: (v, x) => compare(v, x) !== 0,
  contains: (v, x) => asText(v).toLowerCase().includes(asText(x).toLowerCase()),
  not_contains: (v, x) => !asText(v).toLowerCase().includes(asText(x).toLowerCase()),
  in: (v, x) => (Array.isArray(x) ? x : [x]).some(y => (Array.isArray(v) ? v.some(z => compare(z, y) === 0) : compare(v, y) === 0)),
  gt: (v, x) => !isEmpty(v) && compare(v, x) > 0,
  gte: (v, x) => !isEmpty(v) && compare(v, x) >= 0,
  lt: (v, x) => !isEmpty(v) && compare(v, x) < 0,
  lte: (v, x) => !isEmpty(v) && compare(v, x) <= 0,
  empty: v => isEmpty(v),
  not_empty: v => !isEmpty(v),
};

function requireColumn(ds, name) {
  if (!ds.columns.includes(name)) throw new Error(`資料集 ${ds.id} 沒有欄位「${name}」；可用欄位：${ds.columns.join('、')}`);
  return name;
}

const round = n => Math.round(n * 1e6) / 1e6;

const METRICS = {
  count: rows => rows.length,
  sum: (rows, c) => round(rows.reduce((s, r) => s + (toNumber(r[c]) || 0), 0)),
  avg: (rows, c) => { const n = rows.map(r => toNumber(r[c])).filter(v => v !== null); return n.length ? round(n.reduce((a, b) => a + b, 0) / n.length) : null; },
  min: (rows, c) => rows.map(r => r[c]).filter(v => !isEmpty(v)).sort(compare)[0] ?? null,
  max: (rows, c) => rows.map(r => r[c]).filter(v => !isEmpty(v)).sort(compare).pop() ?? null,
  count_distinct: (rows, c) => new Set(rows.map(r => asText(r[c])).filter(Boolean)).size,
};
const METRIC_LABEL = { count: '筆數', sum: '合計', avg: '平均', min: '最小', max: '最大', count_distinct: '不重複數' };

function analyze(ds, { filters = [], groupBy = [], metrics = [], sort = [], columns = [], limit } = {}) {
  let rows = ds.rows;
  for (const f of filters) {
    requireColumn(ds, f.column);
    const op = OPS[f.op];
    if (!op) throw new Error(`不支援的條件：${f.op}`);
    rows = rows.filter(r => op(r[f.column], f.value));
  }
  let outColumns = ds.columns;
  if (groupBy.length || metrics.length) {
    groupBy.forEach(c => requireColumn(ds, c));
    const list = metrics.length ? metrics : [{ op: 'count' }];
    const defs = list.map(m => {
      if (!METRICS[m.op]) throw new Error(`不支援的統計：${m.op}`);
      if (m.op !== 'count') requireColumn(ds, m.column);
      return { ...m, as: m.as || (m.op === 'count' ? '筆數' : `${m.column}${METRIC_LABEL[m.op]}`) };
    });
    const groups = new Map();
    if (!groupBy.length) groups.set('', { key: {}, rows });
    else {
      for (const r of rows) {
        const id = JSON.stringify(groupBy.map(c => asText(r[c])));
        if (!groups.has(id)) groups.set(id, { key: Object.fromEntries(groupBy.map(c => [c, isEmpty(r[c]) ? '（空白）' : asText(r[c])])), rows: [] });
        groups.get(id).rows.push(r);
      }
    }
    rows = [...groups.values()].map(g => ({ ...g.key, ...Object.fromEntries(defs.map(m => [m.as, METRICS[m.op](g.rows, m.column)])) }));
    outColumns = [...groupBy, ...defs.map(d => d.as)];
  } else if (columns.length) {
    columns.forEach(c => requireColumn(ds, c));
    outColumns = columns;
  }
  if (sort.length) {
    sort.forEach(s => { if (!outColumns.includes(s.column) && !ds.columns.includes(s.column)) throw new Error(`沒有欄位「${s.column}」可排序`); });
    rows = [...rows].sort((a, b) => {
      for (const s of sort) { const c = compare(a[s.column], b[s.column]); if (c) return s.desc ? -c : c; }
      return 0;
    });
  }
  if (limit > 0) rows = rows.slice(0, limit);
  if (columns.length && !groupBy.length && !metrics.length) rows = rows.map(r => Object.fromEntries(columns.map(c => [c, r[c] ?? null])));
  return { rows, columns: outColumns };
}

/** 由資料集的每一列組出操作參數（批次修改用），計算由程式執行 */
function rowsToItems(ds, { map = {}, constants = {}, computed = {}, filters = [] } = {}) {
  const { rows } = analyze(ds, { filters });
  Object.values(map).forEach(c => requireColumn(ds, c));
  Object.values(computed).forEach(c => requireColumn(ds, c.column));
  return rows.map(r => {
    const item = { ...constants };
    for (const [param, col] of Object.entries(map)) if (!isEmpty(r[col])) item[param] = r[col];
    for (const [param, c] of Object.entries(computed)) {
      const base = toNumber(r[c.column]);
      if (base === null) continue;
      const x = Number(c.value) || 0;
      const v = c.op === 'add' ? base + x : c.op === 'multiply' ? base * x : c.op === 'percent' ? base * (1 + x / 100) : base;
      const p = 10 ** (Number.isInteger(c.decimals) ? c.decimals : 0);
      item[param] = Math.round((v + Number.EPSILON) * p) / p;
    }
    return item;
  });
}

/** 把第二個資料集的列依比對欄掛到主資料的每一筆（例如請佣列底下的獎金明細） */
function attachRows(items, ds, { param, join = [], map = {}, collect, filters = [] }) {
  if (!join.length) throw new Error('請指定兩個資料集的比對欄');
  const { rows } = analyze(ds, { filters });
  [...join.map(j => j.column), ...Object.values(map), ...(collect?.columns || [])].forEach(c => requireColumn(ds, c));
  const norm = v => String(toNumber(v) ?? asText(v).trim());
  const left = new Set(rows);
  for (const item of items) {
    const hits = [...left].filter(r => join.every(j => !isEmpty(item[j.param]) && norm(item[j.param]) === norm(r[j.column])));
    if (!hits.length) continue;
    item[param] = hits.map((r) => {
      left.delete(r);
      const sub = Object.fromEntries(Object.entries(map).filter(([, c]) => !isEmpty(r[c])).map(([p, c]) => [p, r[c]]));
      if (collect) {
        sub[collect.param] = collect.columns.filter(c => toNumber(r[c])).map(c => ({ [collect.nameKey]: c, [collect.valueKey]: toNumber(r[c]) }));
      }
      return sub;
    });
  }
  if (left.size) {
    const sample = [...left].slice(0, 3).map(r => join.map(j => asText(r[j.column])).join('／')).join('、');
    throw new Error(`第二個資料集有 ${left.size} 列對不到主資料（例如 ${sample}），請確認比對欄或先篩掉`);
  }
  return items;
}

module.exports = { createStore, preview, analyze, attachRows, rowsToItems, columnsOf, toNumber, isEmpty, asText, OPS, METRICS };
