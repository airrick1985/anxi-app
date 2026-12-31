/**
 * MacGrid 欄位模型：把 colDef 整理成欄位物件、維護順序／顯示／凍結／欄寬，並算出畫面上的位置
 *
 * colDef 沿用總表原本的寫法（headerName、field、colId、valueGetter、cellRenderer、filter: 'agNumberColumnFilter'…），
 * 新舊表格共用同一份欄位定義，切換時不必維護兩套。
 */

export const colKeyOf = (def, index = 0) => def?.colId || def?.field || `col_${index}`;

const FILTER_KINDS = {
  agTextColumnFilter: 'text',
  agNumberColumnFilter: 'number',
  agDateColumnFilter: 'date',
};

const SELECT_EDITORS = new Set(['agRichSelectCellEditor', 'agSelectCellEditor']);

const toClassList = (value) => (Array.isArray(value) ? value : String(value || '').split(/\s+/)).filter(Boolean);
const RIGHT_CLASSES = ['ag-right-aligned-cell', 'ag-right-aligned-header'];

/** 攤平欄群組（{ headerName, children }）→ [{ def, group }]；沒有群組的欄位 group 為 null */
export const flattenDefs = (defs) => defs.flatMap((def, i) => (Array.isArray(def.children)
  ? def.children.map(child => ({ def: child, group: { id: def.groupId || `g${i}`, label: def.headerName || '' } }))
  : [{ def, group: null }]));

/** colDef → 欄位物件（唯讀的描述；順序、寬度等可變狀態另存在 state） */
export function buildColumn(rawDef, defaultColDef = {}, index = 0, group = null) {
  const def = { ...defaultColDef, ...rawDef };
  const colId = colKeyOf(def, index);
  const isSwitch = def.cellRenderer?.gridCellType === 'switch';
  const isSelect = SELECT_EDITORS.has(def.cellEditor);
  const headerClasses = toClassList(typeof def.headerClass === 'function' ? '' : def.headerClass);
  const right = def.type === 'rightAligned' || headerClasses.includes('ag-right-aligned-header');
  const flex = Number(def.flex) > 0 ? Number(def.flex) : 0;
  const ownWidth = Number(rawDef.width ?? rawDef.initialWidth) || 0;
  return {
    colId,
    def,
    group,
    headText: def.headerName ?? colId, // 表頭上的字
    // 清單、匯出用的完整名稱，群組裡的欄位前面加群組名稱（權狀(㎡)／主建物 → 權狀主建物）
    label: `${group ? group.label.replace(/\(.*\)$/, '') : ''}${def.headerName ?? colId}`,
    path: def.field ? String(def.field).split('.') : null,
    kind: isSwitch ? 'switch' : isSelect ? 'select' : (def.cellEditor && typeof def.cellEditor !== 'string') ? 'component' : 'text',
    filterKind: def.filter ? (FILTER_KINDS[def.filter] || 'set') : null,
    right,
    headerClasses: headerClasses.filter(c => !RIGHT_CLASSES.includes(c)),
    minWidth: Number(def.minWidth) || 60,
    maxWidth: Number(def.maxWidth) || Infinity,
    ownWidth,
    baseWidth: ownWidth || Number(def.width) || 160,
    flex,
    defaultPinned: normalizePin(rawDef.pinned ?? rawDef.initialPinned),
    // 沿用 AG Grid 的讀法，給表頭元件與頁面使用
    getColId: () => colId,
    getColDef: () => def,
  };
}

export const normalizePin = (pin) => (pin === true || pin === 'left' ? 'left' : pin === 'right' ? 'right' : null);

export const isEditable = (col, node) => {
  const { editable } = col.def;
  return typeof editable === 'function' ? !!editable({ node, data: node?.data, colDef: col.def, column: col }) : editable === true;
};

/** 儲存格 class（colDef.cellClass 可為字串、陣列、函式），右靠齊的舊 class 轉成 is-right */
export function resolveCellClass(col, params) {
  const raw = typeof col.def.cellClass === 'function' ? col.def.cellClass(params) : col.def.cellClass;
  const list = toClassList(raw);
  const right = col.right || list.includes('ag-right-aligned-cell');
  const own = list.filter(c => !RIGHT_CLASSES.includes(c));
  if (right) own.push('is-right');
  return own;
}

const blankState = (col) => ({ colId: col.colId, hide: false, pinned: col.defaultPinned, width: null });

/**
 * 欄位定義更新後合併狀態：既有欄位保留順序與調整，新欄位插在「預設順序的前一欄」後面，消失的欄位移除
 * @returns {{ state: object[], added: boolean }}
 */
export function mergeState(columns, prev) {
  const byId = new Map(columns.map(c => [c.colId, c]));
  const state = (prev || []).filter(s => byId.has(s.colId));
  const placed = new Set(state.map(s => s.colId));
  let added = false;
  columns.forEach((col, i) => {
    if (placed.has(col.colId)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j -= 1) {
      const idx = state.findIndex(s => s.colId === columns[j].colId);
      if (idx !== -1) { at = idx + 1; break; }
    }
    state.splice(at, 0, blankState(col));
    placed.add(col.colId);
    added = true;
  });
  return { state, added };
}

export const defaultState = (columns) => columns.map(blankState);

/** 套用外部狀態：[{ colId, hide, pinned, width }]；applyOrder 時依清單順序排，沒列到的排最後 */
export function applyState(state, patch, applyOrder = false) {
  const byId = new Map(patch.map(p => [p.colId, p]));
  const next = state.map((s) => {
    const p = byId.get(s.colId);
    if (!p) return s;
    return {
      ...s,
      ...('hide' in p ? { hide: !!p.hide } : {}),
      ...('pinned' in p ? { pinned: normalizePin(p.pinned) } : {}),
      ...('width' in p ? { width: Number(p.width) > 0 ? Number(p.width) : null } : {}),
    };
  });
  if (!applyOrder) return next;
  const rank = new Map(patch.map((p, i) => [p.colId, i]));
  return next
    .map((s, i) => ({ s, r: rank.has(s.colId) ? rank.get(s.colId) : patch.length + i }))
    .sort((a, b) => a.r - b.r)
    .map(x => x.s);
}

/** 把一欄移到 beforeId 前面（null＝最後），並設定凍結位置 */
export function moveColumn(state, colId, beforeId, pinned) {
  if (colId === beforeId) return state.map(s => (s.colId === colId ? { ...s, pinned } : s));
  const moving = state.find(s => s.colId === colId);
  if (!moving) return state;
  const rest = state.filter(s => s.colId !== colId);
  const at = beforeId === null ? rest.length : rest.findIndex(s => s.colId === beforeId);
  rest.splice(at === -1 ? rest.length : at, 0, { ...moving, pinned });
  return rest;
}

/** 一次移動多欄（拖曳群組表頭），維持彼此的順序；pinnedOf(colId) → 凍結位置 */
export function moveColumns(state, colIds, beforeId, pinnedOf) {
  const moving = new Set(colIds);
  let at = state.findIndex(s => s.colId === beforeId);
  while (at !== -1 && at < state.length && moving.has(state[at].colId)) at += 1;
  const before = at === -1 ? null : (state[at]?.colId ?? null);
  return colIds.reduce((s, id) => moveColumn(s, id, before, pinnedOf(id)), state);
}

/** 凍結欄太寬時（手機、窄視窗）至少留給捲動區的寬度 */
export const minScrollWidth = (viewWidth) => Math.max(160, viewWidth * 0.3);

/**
 * 計算欄位位置
 * @param {object[]} columns buildColumn 的結果
 * @param {object[]} state
 * @param {number} viewWidth 可視寬度
 * @param {string} keyColumn 放不下時最優先保留凍結的欄位（戶號）
 * @param {(col) => number} headerMin 表頭文字需要的最小寬度
 */
export function computeLayout(columns, state, viewWidth, keyColumn = '', headerMin = () => 0) {
  const byId = new Map(columns.map(c => [c.colId, c]));
  const shown = state.filter(s => !s.hide && byId.has(s.colId)).map(s => ({ s, col: byId.get(s.colId) }));
  const clamp = (col, w) => Math.round(Math.min(col.maxWidth, Math.max(40, w)));
  // 凍結欄：有自己的寬度就用自己的，不套共用的最小寬度
  const pinnedWidth = ({ s, col }) => clamp(col, s.width ?? Math.max(col.ownWidth || Math.max(col.baseWidth, col.minWidth), headerMin(col)));

  // 放不下就只取消畫面上的凍結，使用者的設定不變；優先保留 keyColumn
  const room = viewWidth > 0 ? viewWidth - minScrollWidth(viewWidth) : Infinity;
  const candidates = shown.filter(x => x.s.pinned).sort((a, b) => (b.col.colId === keyColumn) - (a.col.colId === keyColumn));
  const kept = new Set();
  let used = 0;
  for (const x of candidates) {
    const w = pinnedWidth(x);
    if (used + w > room) continue;
    used += w;
    kept.add(x.col.colId);
  }

  const groups = { left: [], center: [], right: [] };
  for (const x of shown) {
    const pin = kept.has(x.col.colId) ? x.s.pinned : null;
    groups[pin || 'center'].push(x);
  }

  const place = (list, widthOf) => {
    let x = 0;
    const cells = list.map((item) => {
      const w = widthOf(item);
      const cell = { col: item.col, colId: item.col.colId, x, w, ci: 0, pin: '' };
      x += w;
      return cell;
    });
    return { cells, width: x };
  };

  const left = place(groups.left, pinnedWidth);
  const right = place(groups.right, pinnedWidth);

  // 捲動區：固定寬的先扣掉，剩下的依 flex 分配，不足最小寬度的取最小寬度
  const minOf = (col) => Math.max(col.minWidth, headerMin(col));
  const widths = new Map();
  const flexing = [];
  let free = viewWidth - left.width - right.width;
  for (const { s, col } of groups.center) {
    if (s.width === null && col.flex > 0) flexing.push(col);
    else {
      const w = clamp(col, s.width ?? Math.max(col.baseWidth, minOf(col)));
      widths.set(col.colId, w);
      free -= w;
    }
  }
  let pending = flexing;
  while (pending.length > 0) {
    const total = pending.reduce((sum, c) => sum + c.flex, 0);
    const tooSmall = pending.filter(c => (free * c.flex) / total < minOf(c));
    if (tooSmall.length === 0) {
      let rest = Math.max(0, Math.floor(free));
      pending.forEach((c, i) => {
        const w = i === pending.length - 1 ? rest : Math.floor((free * c.flex) / total);
        widths.set(c.colId, w);
        rest -= w;
      });
      break;
    }
    for (const c of tooSmall) {
      widths.set(c.colId, Math.round(minOf(c)));
      free -= Math.round(minOf(c));
    }
    pending = pending.filter(c => !tooSmall.includes(c));
  }
  const center = place(groups.center, x => widths.get(x.col.colId));

  // 顯示順序編號（框選、鍵盤移動、貼上都用這個）
  const all = [...left.cells, ...center.cells, ...right.cells];
  all.forEach((cell, i) => { cell.ci = i; });
  left.cells.forEach((c) => { c.pin = 'left'; });
  right.cells.forEach((c) => { c.pin = 'right'; });
  return {
    left: left.cells, center: center.cells, right: right.cells, all,
    leftWidth: left.width, centerWidth: center.width, rightWidth: right.width,
    totalWidth: left.width + center.width + right.width,
    indexOf: new Map(all.map(c => [c.colId, c.ci])),
  };
}

/** 群組表頭：同一群組相鄰的欄位合成一段，欄位被移開就分成兩段 */
export function computeBands(cells) {
  const bands = [];
  for (const c of cells) {
    const { group } = c.col;
    const last = bands[bands.length - 1];
    if (!group) bands.push(null);
    else if (last?.id === group.id) {
      last.w += c.w;
      last.colIds.push(c.colId);
    } else bands.push({ id: group.id, label: group.label, x: c.x, w: c.w, colIds: [c.colId] });
  }
  return bands.filter(Boolean);
}

/** 捲動區要畫的欄位範圍（含左右預留） */
export function visibleColumnRange(cells, from, to, overscan = 2) {
  if (cells.length === 0) return [0, 0];
  let a = 0;
  while (a < cells.length - 1 && cells[a].x + cells[a].w <= from) a += 1;
  let b = a;
  while (b < cells.length && cells[b].x < to) b += 1;
  return [Math.max(0, a - overscan), Math.min(cells.length, b + overscan)];
}
