/**
 * 戶別資料總表：欄位權限（管理者逐人設定）與個人欄位偏好（順序／顯示／凍結）— 純邏輯
 *
 * 欄位權限存在 projects/{projectId}.householdColumnAccess[userKey] = { readonly: string[], hidden: string[] }
 *   沒列到的欄位＝可編輯（預設）；沒有這筆的人＝全部可編輯。只作用在總表的表格。
 *   具「戶別資料總表管理」權限或系統管理員不受限制。
 * 個人偏好存在 users/{key}.preferences[`householdGridColumns_${projectId}`] = { order, hidden, pinned }
 *
 * 欄位 key＝colId 優先、其次 field（與下載戶別資料的 exportColKey 相同），也是 AG Grid 的 colId
 */

export const MANAGE_SYSTEM = '戶別資料總表管理';
export const EDIT_SYSTEM = '驗屋預約管理-修改';
export const ADMIN_ROLES = ['超級管理員', '系統管理員'];

export const ACCESS_EDIT = 'edit';
export const ACCESS_READ = 'read';
export const ACCESS_HIDDEN = 'hidden';

// 一律顯示、不可隱藏的欄位（列的識別）
export const LOCKED_KEYS = ['unitId'];

export const columnKey = (def) => def?.colId || def?.field || '';

export const prefsKey = (projectId) => `householdGridColumns_${projectId}`;

const toKeyList = (value) => (Array.isArray(value) ? [...new Set(value.filter(k => typeof k === 'string' && k))] : []);

/** 這個人在這個建案是否不受欄位權限限制 */
export function isAccessExempt({ roles = [], systems = [] } = {}) {
  return roles.some(r => ADMIN_ROLES.includes(r)) || systems.includes(MANAGE_SYSTEM);
}

/** 儲存格式 → { readonly: Set, hidden: Set }；格式不對視為沒有設定 */
export function parseAccessEntry(entry) {
  const hidden = new Set(toKeyList(entry?.hidden).filter(k => !LOCKED_KEYS.includes(k)));
  const readonly = new Set(toKeyList(entry?.readonly).filter(k => !hidden.has(k)));
  return { readonly, hidden };
}

export function accessLevel(entry, key) {
  const { readonly, hidden } = entry?.readonly instanceof Set ? entry : parseAccessEntry(entry);
  if (hidden.has(key)) return ACCESS_HIDDEN;
  if (readonly.has(key)) return ACCESS_READ;
  return ACCESS_EDIT;
}

/**
 * 設定視窗的欄位清單：[{ key, label, canEdit, locked }]
 * canEdit＝欄位本身可編輯（否則只有檢視／隱藏兩種）；locked＝不可隱藏
 */
export function describeColumns(colDefs) {
  const seen = new Set();
  const list = [];
  for (const def of colDefs || []) {
    const key = columnKey(def);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    list.push({ key, label: def.headerName || key, canEdit: def.editable === true, locked: LOCKED_KEYS.includes(key) });
  }
  return list;
}

/** 視窗裡的 { key: level } → 儲存格式；本來就不可編輯的欄位不記 readonly，全部可編輯回傳 null（＝刪除這筆） */
export function buildAccessEntry(levels, columns) {
  const readonly = [];
  const hidden = [];
  for (const col of columns) {
    const level = levels?.[col.key];
    if (level === ACCESS_HIDDEN && !col.locked) hidden.push(col.key);
    else if (level === ACCESS_READ && col.canEdit) readonly.push(col.key);
  }
  return readonly.length === 0 && hidden.length === 0 ? null : { readonly, hidden };
}

/** 儲存格式 → 視窗裡的 { key: level }；本來就不可編輯的欄位顯示為僅檢視 */
export function levelsFromEntry(entry, columns) {
  const parsed = parseAccessEntry(entry);
  const levels = {};
  for (const col of columns) {
    const level = accessLevel(parsed, col.key);
    levels[col.key] = level === ACCESS_EDIT && !col.canEdit ? ACCESS_READ : level;
  }
  return levels;
}

export const sameAccessEntry = (a, b) => {
  const norm = (e) => {
    const p = parseAccessEntry(e);
    return JSON.stringify([[...p.readonly].sort(), [...p.hidden].sort()]);
  };
  return norm(a) === norm(b);
};

/**
 * 套用到表格欄位定義：隱藏的欄位拿掉；僅檢視的欄位 editable 改 false（開關欄與表頭全選依此停用）。
 * pinned 一律改成 initialPinned：重設欄位定義時不會把使用者自己調整的凍結狀態蓋回去。
 * entry 為 null＝不受限制。
 */
export function applyColumnAccess(colDefs, entry) {
  const parsed = entry ? parseAccessEntry(entry) : null;
  const result = [];
  for (const def of colDefs || []) {
    const key = columnKey(def);
    const level = parsed && key ? accessLevel(parsed, key) : ACCESS_EDIT;
    if (level === ACCESS_HIDDEN) continue;
    const next = { ...def };
    if ('pinned' in next) {
      next.initialPinned = next.pinned;
      delete next.pinned;
    }
    if (level === ACCESS_READ && next.editable) next.editable = false;
    result.push(next);
  }
  return result;
}

// ───────────── 個人欄位偏好 ─────────────

const PIN_VALUES = ['left', 'right'];

/** 儲存格式整理：{ order: string[], hidden: string[], pinned: { key: 'left'|'right'|null } }；空的回傳 null */
export function parseColumnPrefs(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const order = toKeyList(raw.order);
  const hidden = toKeyList(raw.hidden).filter(k => !LOCKED_KEYS.includes(k));
  const pinned = {};
  if (raw.pinned && typeof raw.pinned === 'object') {
    for (const [key, value] of Object.entries(raw.pinned)) {
      if (value === null || PIN_VALUES.includes(value)) pinned[key] = value;
    }
  }
  if (order.length === 0 && hidden.length === 0 && Object.keys(pinned).length === 0) return null;
  return { order, hidden, pinned };
}

/**
 * 合併順序：存過的照存的順序，之後才出現的新欄位插在「預設順序的前一欄」後面
 * @param {string[]} defaultKeys 目前可見的全部欄位（預設順序）
 * @param {string[]} savedOrder
 */
export function mergeColumnOrder(defaultKeys, savedOrder) {
  const valid = new Set(defaultKeys);
  const result = toKeyList(savedOrder).filter(k => valid.has(k));
  const placed = new Set(result);
  defaultKeys.forEach((key, i) => {
    if (placed.has(key)) return;
    // 往前找最近一個已排好的欄位，插在它後面；前面都沒有就放最前面
    let at = 0;
    for (let j = i - 1; j >= 0; j -= 1) {
      const idx = result.indexOf(defaultKeys[j]);
      if (idx !== -1) { at = idx + 1; break; }
    }
    result.splice(at, 0, key);
    placed.add(key);
  });
  return result;
}

/**
 * 偏好 → AG Grid applyColumnState 的 state（涵蓋目前全部欄位，含順序）
 * @param {{ key: string, defaultPinned?: string|null }[]} columns 目前表格的欄位（預設順序）
 * @param {object|null} prefs parseColumnPrefs 的結果；null＝預設
 */
export function buildColumnState(columns, prefs) {
  const byKey = new Map(columns.map(c => [c.key, c]));
  const order = mergeColumnOrder(columns.map(c => c.key), prefs?.order || []);
  const hidden = new Set(prefs?.hidden || []);
  return order.map((key) => {
    const col = byKey.get(key);
    const pinned = prefs && Object.prototype.hasOwnProperty.call(prefs.pinned || {}, key)
      ? prefs.pinned[key]
      : (col.defaultPinned || null);
    return { colId: key, hide: hidden.has(key) && !LOCKED_KEYS.includes(key), pinned: pinned || null };
  });
}

const normPin = (value) => (value === true ? 'left' : PIN_VALUES.includes(value) ? value : null);

/**
 * AG Grid getColumnState() → 偏好；只記與預設不同的順序與凍結狀態，全部與預設相同回傳 null
 * @param {{ colId: string, hide?: boolean, pinned?: any }[]} state
 * @param {{ key: string, defaultPinned?: string|null }[]} columns
 */
export function extractColumnPrefs(state, columns) {
  const byKey = new Map(columns.map(c => [c.key, c]));
  const rows = (state || []).filter(s => byKey.has(s.colId));
  const order = rows.map(s => s.colId);
  const hidden = rows.filter(s => s.hide && !LOCKED_KEYS.includes(s.colId)).map(s => s.colId);
  const pinned = {};
  for (const s of rows) {
    const pin = normPin(s.pinned);
    if (pin !== (byKey.get(s.colId).defaultPinned || null)) pinned[s.colId] = pin;
  }
  // 順序與預設相同就不記順序：只調整顯示／凍結的人，之後預設順序變動（例：自訂欄位重新排序）仍會跟著變
  const defaultOrder = columns.map(c => c.key);
  const sameOrder = order.length === defaultOrder.length && order.every((k, i) => k === defaultOrder[i]);
  if (sameOrder && hidden.length === 0 && Object.keys(pinned).length === 0) return null;
  return { order: sameOrder ? [] : order, hidden, pinned };
}

export const sameColumnPrefs = (a, b) => JSON.stringify(parseColumnPrefs(a)) === JSON.stringify(parseColumnPrefs(b));

/** 清單顯示順序：左凍結在前、右凍結在後，其餘維持原順序 */
export function sortByPinned(state) {
  const left = [];
  const center = [];
  const right = [];
  for (const s of state || []) {
    const pin = normPin(s.pinned);
    (pin === 'left' ? left : pin === 'right' ? right : center).push(s);
  }
  return [...left, ...center, ...right];
}
