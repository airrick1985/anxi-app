// 預約批次「時段表」：把每天的時段設定（dateRules.slots）整理成「一組日期＋一張時段表」，
// 以及儲存時每個日期要怎麼寫入。純函式，畫面在 components/booking/BatchQuotaTable.vue。
//
// 時段設定的形狀（後端 functions/utils/slotRemaining.js 依此計算）：
//   { capacity, methods: [有開放的方式], methodLimits: { 方式: 上限 }, subOptionLimits: { 子選項: 上限 } }
//   方式沒有上限＝不限（共用時段名額）；子選項上限 0＝不開放。

export const MODE = { unlimited: 'unlimited', limit: 'limit', closed: 'closed' };

// 預約方式清單 [{ method, subOptions }] → 表格欄位（方式一欄，子選項各一欄）
export function tableColumns(menuMethods = []) {
  const columns = [];
  for (const { method, subOptions } of menuMethods || []) {
    if (!method) continue;
    const subs = Array.isArray(subOptions) ? subOptions : [];
    columns.push({ key: `m:${method}`, kind: 'method', method, label: method, hasSubs: subs.length > 0 });
    for (const sub of subs) columns.push({ key: `s:${method}:${sub}`, kind: 'sub', method, sub, label: sub });
  }
  return columns;
}

const clone = value => JSON.parse(JSON.stringify(value));
const positive = value => Number.isFinite(Number(value)) && Number(value) > 0;

// 一個時段 → 表格的一列。base 保留原始設定：沒改過的列原樣寫回，不會讓日期被判定為「有修改」
export function slotToRow(time, slot, columns) {
  const source = typeof slot === 'number' ? { capacity: slot, methods: [] } : (slot || {});
  const methods = Array.isArray(source.methods) ? source.methods : [];
  const cells = {};
  for (const col of columns) {
    if (col.kind === 'method') {
      const limit = source.methodLimits?.[col.method];
      if (!methods.includes(col.method)) cells[col.key] = { mode: MODE.closed, limit: null };
      else if (limit === undefined) cells[col.key] = { mode: MODE.unlimited, limit: null };
      // 有勾但名額 0：客戶實際約不到，照實顯示為不開放
      else cells[col.key] = positive(limit) ? { mode: MODE.limit, limit: Number(limit) } : { mode: MODE.closed, limit: null };
    } else {
      const limit = source.subOptionLimits?.[col.sub];
      if (limit === undefined) cells[col.key] = { mode: MODE.unlimited, limit: null };
      else cells[col.key] = positive(limit) ? { mode: MODE.limit, limit: Number(limit) } : { mode: MODE.closed, limit: null };
    }
  }
  return { time, capacity: Number(source.capacity) || 0, cells, base: clone(source), dirty: false };
}

export function newRow(time, capacity, columns) {
  const cells = {};
  for (const col of columns) cells[col.key] = { mode: MODE.unlimited, limit: null };
  return { time, capacity: Number(capacity) || 1, cells, base: {}, dirty: true };
}

// 所有開放的方式都有上限時，時段名額＝各上限合計；有任何「不限」就由使用者自己填（回傳 null）
export function autoCapacity(row, columns) {
  let total = 0;
  let open = 0;
  for (const col of columns) {
    if (col.kind !== 'method') continue;
    const cell = row.cells[col.key];
    if (!cell || cell.mode === MODE.closed) continue;
    open += 1;
    if (!col.hasSubs) {
      if (cell.mode !== MODE.limit || !positive(cell.limit)) return null;
      total += Number(cell.limit);
      continue;
    }
    for (const sub of columns.filter(c => c.kind === 'sub' && c.method === col.method)) {
      const subCell = row.cells[sub.key];
      if (!subCell || subCell.mode === MODE.unlimited) return null;
      if (subCell.mode === MODE.limit) {
        if (!positive(subCell.limit)) return null;
        total += Number(subCell.limit);
      }
    }
  }
  return open && total > 0 ? total : null;
}

// 表格的一列 → 時段設定。沒改過就回原始內容；改過則保留表上沒有的欄位（已刪除的方式、舊的時段上限）
export function rowToSlot(row, columns) {
  if (!row.dirty) return clone(row.base);
  const base = row.base || {};
  const known = new Set(columns.filter(c => c.kind === 'method').map(c => c.method));
  const knownSubs = new Set(columns.filter(c => c.kind === 'sub').map(c => c.sub));
  const slot = { ...clone(base), capacity: Number(row.capacity) || 0 };
  const methods = (Array.isArray(base.methods) ? base.methods : []).filter(m => !known.has(m));
  const methodLimits = Object.fromEntries(Object.entries(base.methodLimits || {}).filter(([m]) => !known.has(m)));
  const subOptionLimits = Object.fromEntries(Object.entries(base.subOptionLimits || {}).filter(([s]) => !knownSubs.has(s)));
  for (const col of columns) {
    const cell = row.cells[col.key] || { mode: MODE.unlimited };
    if (col.kind === 'method') {
      if (cell.mode === MODE.closed) continue;
      methods.push(col.method);
      if (cell.mode === MODE.limit && positive(cell.limit)) methodLimits[col.method] = Number(cell.limit);
    } else if (cell.mode === MODE.closed) {
      subOptionLimits[col.sub] = 0;
    } else if (cell.mode === MODE.limit && positive(cell.limit)) {
      subOptionLimits[col.sub] = Number(cell.limit);
    }
  }
  slot.methods = methods;
  slot.methodLimits = methodLimits;
  slot.subOptionLimits = subOptionLimits;
  if (slot.maxCapacity && slot.capacity > Number(slot.maxCapacity)) slot.maxCapacity = slot.capacity;
  return slot;
}

// 比對用：鍵排序、方式排序，忽略寫入順序造成的差異
export function normalizeSlots(slots) {
  const sort = (value) => {
    if (Array.isArray(value)) return value.map(sort);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.keys(value).sort().map(k => [k, sort(value[k])]));
    }
    return value;
  };
  const out = {};
  for (const time of Object.keys(slots || {}).sort()) {
    const slot = typeof slots[time] === 'number' ? { capacity: slots[time], methods: [] } : (slots[time] || {});
    out[time] = sort({ ...slot, methods: [...(slot.methods || [])].sort() });
  }
  return JSON.stringify(out);
}

const hasSlots = rule => !!rule && Object.keys(rule.slots || {}).length > 0;

// 設定相同的日期歸成一組。inRange(date)＝是否在可預約區間內；區間外的日期不顯示也不變動
export function groupsFromRules(rules, columns, inRange = () => true) {
  const bySignature = new Map();
  for (const date of Object.keys(rules || {}).sort()) {
    if (!inRange(date) || !hasSlots(rules[date])) continue;
    const signature = normalizeSlots(rules[date].slots);
    if (!bySignature.has(signature)) bySignature.set(signature, { dates: [], slots: rules[date].slots });
    bySignature.get(signature).dates.push(date);
  }
  return [...bySignature.values()].map(({ dates, slots }, index) => ({
    id: `g${index}-${dates[0]}`,
    dates,
    rows: Object.keys(slots).sort().map(time => slotToRow(time, slots[time], columns)),
  }));
}

// 各組 → 每天的時段設定。區間外的日期沿用 prevRules；區間內沒被任何一組選到的日期＝沒有時段
export function rulesFromGroups(groups, columns, prevRules = {}, inRange = () => true) {
  const out = {};
  for (const date of Object.keys(prevRules || {})) if (!inRange(date)) out[date] = prevRules[date];
  for (const group of groups) {
    if (!group.rows.length) continue;
    for (const date of group.dates) {
      const slots = {};
      for (const row of group.rows) slots[row.time] = rowToSlot(row, columns);
      out[date] = { ...(prevRules?.[date] || {}), slots };
    }
  }
  return out;
}

// ---- 日期文字：「12/15–12/24 週一～五」 ----
const DAY_MS = 86400000;
const WEEK_CHARS = '日一二三四五六';
const toUtc = ymd => new Date(`${ymd}T00:00:00Z`);
const toYmd = date => date.toISOString().slice(0, 10);
export const weekdayOf = ymd => toUtc(ymd).getUTCDay();
export const shortDate = ymd => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`;

export function datesBetween(start, end) {
  const out = [];
  if (!start || !end || end < start) return out;
  for (let d = toUtc(start); d <= toUtc(end) && out.length < 400; d = new Date(d.getTime() + DAY_MS)) out.push(toYmd(d));
  return out;
}

// 已排序的日期 → [{ start, end, days: [0-6] }]，展開後剛好等於原本的日期
export function compressDates(dates) {
  if (!dates.length) return [];
  const start = dates[0];
  const end = dates[dates.length - 1];
  const present = [...new Set(dates.map(weekdayOf))];
  const matches = (days) => {
    const expanded = datesBetween(start, end).filter(d => days.includes(weekdayOf(d)));
    return expanded.length === dates.length && expanded.every((d, i) => d === dates[i]);
  };
  for (const days of [[1, 2, 3, 4, 5], [0, 1, 2, 3, 4, 5, 6], present]) {
    if (present.every(d => days.includes(d)) && matches(days)) return [{ start, end, days }];
  }
  let cut = 1;
  let widest = 0;
  for (let i = 1; i < dates.length; i++) {
    const gap = toUtc(dates[i]) - toUtc(dates[i - 1]);
    if (gap > widest) { widest = gap; cut = i; }
  }
  return [...compressDates(dates.slice(0, cut)), ...compressDates(dates.slice(cut))];
}

export function describeDates(dates) {
  const sorted = [...dates].sort();
  return compressDates(sorted).map(({ start, end, days }) => {
    if (start === end) return `${shortDate(start)}（${WEEK_CHARS[weekdayOf(start)]}）`;
    const ordered = [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    const week = ordered.length === 7 ? '每天'
      : ordered.join('') === '12345' ? '週一～五'
        : `週${ordered.map(d => WEEK_CHARS[d]).join('、')}`;
    return `${shortDate(start)}–${shortDate(end)} ${week}`;
  }).join('、');
}

// ---- 儲存：只處理內容有變的日期 ----
// saved／current：{ 日期: { slots, ruleId? } }；conflicts：checkDateConflicts 的 conflictingDates
//   （該日期有其他批次在用的共用設定）。回傳 saveBatchWithRules 用的 resolutions：
//   update_shared 更新自己的設定｜create_independent 拆成本批次自己的一份（不動其他批次）｜
//   link 內容相同直接共用｜create_shared 新日期｜remove 取消這天
export function planSave({ saved = {}, current = {}, conflicts = [] }) {
  const resolutions = {};
  const split = []; // [{ date, sharedBy }]：原本與其他批次共用，這次拆開
  const dates = [...new Set([...Object.keys(saved), ...Object.keys(current)])].sort();
  for (const date of dates) {
    const before = hasSlots(saved[date]) ? saved[date] : null;
    const after = hasSlots(current[date]) ? current[date] : null;
    if (!before && !after) continue;
    if (before && after && normalizeSlots(before.slots) === normalizeSlots(after.slots)) continue;
    if (!after) { resolutions[date] = { mode: 'remove' }; continue; }
    const others = conflicts.filter(c => c.date === date);
    if (before?.ruleId) {
      const shared = others.find(c => c.existingRule?.ruleId === before.ruleId);
      if (shared) {
        resolutions[date] = { mode: 'create_independent' };
        split.push({ date, sharedBy: shared.existingRule.sharedBy || [] });
      } else {
        resolutions[date] = { mode: 'update_shared', targetRuleId: before.ruleId };
      }
      continue;
    }
    const same = others.find(c => normalizeSlots(c.existingRule?.rule) === normalizeSlots(after.slots));
    if (same) resolutions[date] = { mode: 'link', targetRuleId: same.existingRule.ruleId };
    else resolutions[date] = { mode: others.length ? 'create_independent' : 'create_shared' };
  }
  return { resolutions, split };
}

// 儲存前檢查：回傳第一個問題的文字，沒有問題回 ''
export function validateGroups(groups) {
  for (const group of groups) {
    if (!group.dates.length || !group.rows.length) continue;
    const seen = new Set();
    for (const row of group.rows) {
      if (seen.has(row.time)) return `時段 ${row.time} 重複`;
      seen.add(row.time);
      if (!row.dirty) continue; // 沒改過的列照原樣保留，不擋儲存
      if (!(Number.isSafeInteger(Number(row.capacity)) && Number(row.capacity) >= 1)) return `時段 ${row.time} 的名額要填 1 以上`;
      for (const cell of Object.values(row.cells)) {
        if (cell.mode === MODE.limit && !(Number.isSafeInteger(Number(cell.limit)) && Number(cell.limit) >= 1)) {
          return `時段 ${row.time} 的限額要填 1 以上`;
        }
      }
    }
  }
  return '';
}
