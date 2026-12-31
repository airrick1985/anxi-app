<template>
  <div ref="rootEl" class="mg" :class="{ 'is-dragging': !!drag, 'is-flash': flash, 'is-narrow': narrow }" :style="cssVars">
    <div class="mg-main">
      <!-- 表頭、凍結欄、內容在同一個捲動區，用 sticky 固定，捲動時不會錯位 -->
      <div
        ref="viewEl"
        class="mg-view"
        role="grid"
        :aria-rowcount="displayed.length + 1"
        :aria-colcount="layout.all.length"
        @scroll.passive="onScroll"
        @pointerdown="onPointerDown"
        @mousedown="onMouseDown"
        @click="onClick"
        @dblclick="onDblClick"
        @contextmenu="onContextMenu"
        @pointerover="onPointerOver"
        @pointerleave="hideTip"
      >
        <div class="mg-canvas" :style="{ width: `${canvasWidth}px`, height: `${headHeight + displayed.length * rowHeight}px` }">
          <div class="mg-head" :style="{ height: `${headHeight}px`, width: `${canvasWidth}px` }">
            <template v-for="g in headGroups" :key="g.side">
              <div v-if="g.cells.length || g.side === 'center'" class="mg-group" :class="`is-${g.side}`" :style="{ width: `${g.width}px` }">
                <div v-for="b in g.bands" :key="`${b.id}-${b.colIds[0]}`" class="mg-band" :style="{ left: `${b.x}px`, width: `${b.w}px` }" @pointerdown="startColumnDrag(b.colIds, b.label, $event)">
                  <span :style="{ left: `${(g.side === 'center' ? layout.leftWidth : 0) + 10}px` }">{{ b.label }}</span>
                </div>
                <MacGridHeaderCell
                  v-for="c in g.cells"
                  :key="c.colId"
                  :cell="c"
                  :sort="sortInfo.get(c.colId) || null"
                  :model="filterModel[c.colId] || null"
                  :menu="headerMenu"
                  :class="hasGroups && (c.col.group ? 'is-grouped' : 'is-tall')"
                  @sort="toggleSort(c.colId, $event)"
                  @menu="openPopup('menu', c.colId, $event)"
                  @filter="openPopup('filter', c.colId, $event)"
                  @drag="startColumnDrag([c.colId], c.col.label, $event)"
                  @resize="startResize(c, $event)"
                  @autosize="autosizeColumns([c.colId])"
                />
              </div>
            </template>
          </div>
          <MacGridRow
            v-for="r in rows"
            :key="r.node.id"
            :node="r.node"
            :index="r.index"
            :top="headHeight + r.index * rowHeight"
            :height="rowHeight"
            :width="canvasWidth"
            :layout="layout"
            :center="centerCells"
            :version="paint >= 0 ? r.node.v : 0"
            :tick="tick"
            :sel="rowSelection(r.index)"
            :focus-col="focus && focus.r === r.index ? focus.c : -1"
            :ops="ops"
          />
        </div>
      </div>

      <div v-if="displayed.length === 0" class="mg-empty">{{ nodes.length ? '沒有符合的資料' : '沒有資料' }}</div>
      <div v-if="drag" class="mg-dropline" :style="{ left: `${drag.lineX}px` }"></div>

      <!-- 輸入層：平時是看不見的輸入框，負責接鍵盤、輸入法與剪貼簿；編輯時蓋在儲存格上 -->
      <div ref="layerEl" class="mg-layer">
        <div ref="boxEl" class="mg-box" :class="{ 'is-editing': !!editing, 'is-right': editing?.col.right }" @keydown="onKeydown">
          <textarea
            v-show="!editing || editing.kind === 'text'"
            ref="inputEl"
            class="mg-input"
            rows="1"
            autocomplete="off"
            autocorrect="off"
            autocapitalize="off"
            spellcheck="false"
            :aria-label="focusLabel"
            @input="onInput"
            @compositionstart="onCompositionStart"
            @compositionend="onCompositionEnd"
            @copy="onCopy"
            @cut="onCut"
            @paste="onPaste"
          ></textarea>
          <component :is="editorComponent" v-if="editing && editing.kind !== 'text'" :key="editing.seq" ref="editorRef" :params="editing.params" />
        </div>
      </div>
    </div>

    <template v-if="sidePanel && !narrow">
      <MacGridPanel v-if="panel" class="mg-panel" :tab="panel" />
      <div class="mg-side">
        <button v-for="t in SIDE_TABS" :key="t.key" type="button" class="mg-sidebtn" :class="{ 'is-on': panel === t.key }" :aria-pressed="panel === t.key" @click="panel = panel === t.key ? '' : t.key">
          <v-icon size="16">{{ t.icon }}</v-icon><span>{{ t.label }}</span>
        </button>
      </div>
    </template>

    <MacGridPopup v-if="popup" :key="popup.seq" :anchor="popup.anchor" :menu="popup.type !== 'filter'" @close="closePopup">
      <MacGridFilter v-if="popup.type === 'filter' && popupColumn" :col="popupColumn" autofocus @close="closePopup" />
      <template v-else>
        <template v-for="(m, i) in menuItems" :key="i">
          <div v-if="!m" class="mg-menu-line"></div>
          <button v-else type="button" role="menuitem" class="mg-menu-item" :disabled="m.disabled" @click="runMenu(m)">
            <v-icon size="16">{{ m.icon }}</v-icon>{{ m.label }}<span v-if="m.keys" class="mg-menu-key">{{ m.keys }}</span>
          </button>
        </template>
      </template>
    </MacGridPopup>

    <Teleport to="body">
      <div v-if="tip" class="mg-tip" :style="tip.style">{{ tip.text }}</div>
      <div v-if="drag" class="mg-ghost" :style="{ left: `${drag.x + 12}px`, top: `${drag.y + 12}px` }">{{ drag.label }}</div>
    </Teleport>
  </div>
</template>

<script setup>
/**
 * MacGrid：自製表格（戶別資料總表、交屋結算）
 *
 * 欄位定義與事件、api 的名稱沿用 AG Grid 的寫法（專案已不使用該套件）。
 * 編輯會就地改列資料並送出 cell-value-changed，由頁面負責寫入與失敗還原；
 * 篩選、排序在資料更新時重算，編輯當下不會跳動。
 */
import {
  computed, markRaw, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, toRaw, watch,
} from 'vue';
import MacGridRow from './MacGridRow.js';
import MacGridHeaderCell from './MacGridHeaderCell.vue';
import MacGridPopup from './MacGridPopup.vue';
import MacGridFilter from './MacGridFilter.vue';
import MacGridPanel from './MacGridPanel.vue';
import SelectEditor from './SelectEditor.vue';
import {
  applyState, buildColumn, computeBands, computeLayout, defaultState, flattenDefs, isEditable, mergeState, moveColumn, moveColumns, resolveCellClass, visibleColumnRange,
} from './gridColumns';
import {
  cellParams, copyText, displayText, editText, isBlank, parseInput, readValue, selectValues, sortNodes, writeValue,
} from './gridValues';
import { describeModel, filterNodes, setKeysOf, setOptions } from './gridFilter';
import { parseTsv, planCopy, planPaste, toCsv, toTsv } from './gridClipboard';

const props = defineProps({
  columnDefs: { type: Array, required: true },
  rowData: { type: Array, default: () => [] },
  defaultColDef: { type: Object, default: () => ({}) },
  getRowId: { type: Function, required: true },
  context: { type: Object, default: () => ({}) },
  rowHeight: { type: Number, default: 40 },
  labelHeight: { type: Number, default: 46 }, // 欄名列高度
  headerMenu: { type: Boolean, default: true }, // 表頭右側的選單鈕；關閉時仍可在表頭按右鍵
  sidePanel: { type: Boolean, default: true }, // 右側「欄位」「篩選器」面板
  keyColumn: { type: String, default: '' }, // 識別欄（戶號）：畫面太窄時最優先保持凍結
  lockedColumns: { type: Array, default: () => [] }, // 不可隱藏的欄位
  exportName: { type: String, default: '表格' },
});
const emit = defineEmits([
  'grid-ready', 'cell-value-changed', 'model-updated', 'filter-changed', 'sort-changed',
  'column-moved', 'column-visible', 'column-pinned', 'column-resized', 'new-columns-loaded',
  'cell-clicked', 'grid-pre-destroyed',
  'undo', 'notice', // notice(文字)：要提示使用者的訊息
]);

const FILTER_HEIGHT = 36;
const GROUP_HEIGHT = 27;
const ROW_OVERSCAN = 6;
const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang TC", "Noto Sans TC", sans-serif';
const SIDE_TABS = [
  { key: 'columns', label: '欄位', icon: 'mdi-view-column-outline' },
  { key: 'filters', label: '篩選器', icon: 'mdi-filter-variant' },
];
const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
const MOD = IS_MAC ? '⌘' : 'Ctrl+';


const rootEl = ref(null);
const viewEl = ref(null);
const layerEl = ref(null);
const boxEl = ref(null);
const inputEl = ref(null);
const editorRef = ref(null);

let destroyed = false;
let ready = false;

// ───────────── 事件 ─────────────
const listeners = new Map();
const EVENT_NAMES = {
  modelUpdated: 'model-updated', filterChanged: 'filter-changed', sortChanged: 'sort-changed', cellValueChanged: 'cell-value-changed',
  columnMoved: 'column-moved', columnVisible: 'column-visible', columnPinned: 'column-pinned', columnResized: 'column-resized', newColumnsLoaded: 'new-columns-loaded',
};
const fire = (type, payload = {}) => {
  const event = { type, api, ...payload };
  emit(EVENT_NAMES[type], event);
  listeners.get(type)?.forEach(fn => fn(event));
};

// ───────────── 欄位 ─────────────
const columns = computed(() => flattenDefs(props.columnDefs.map(toRaw)).map((d, i) => buildColumn(toRaw(d.def), props.defaultColDef, i, d.group)));
const colById = computed(() => new Map(columns.value.map(c => [c.colId, c])));
const hasGroups = computed(() => columns.value.some(c => c.group));
const groupHeight = computed(() => (hasGroups.value ? GROUP_HEIGHT : 0));
const headHeight = computed(() => groupHeight.value + props.labelHeight + FILTER_HEIGHT);
const cssVars = computed(() => ({
  '--mg-row-h': `${props.rowHeight}px`, '--mg-group-h': `${groupHeight.value}px`, '--mg-label-h': `${props.labelHeight}px`,
  '--mg-tall-h': `${groupHeight.value + props.labelHeight}px`, '--mg-filter-h': `${FILTER_HEIGHT}px`, '--mg-head-h': `${headHeight.value}px`,
}));
const colState = shallowRef([]);
watch(columns, (cols) => {
  colState.value = mergeState(cols, colState.value).state;
  // 不存在的欄位不留篩選與排序
  if (Object.keys(filterModel.value).some(id => !colById.value.has(id))) {
    filterModel.value = Object.fromEntries(Object.entries(filterModel.value).filter(([id]) => colById.value.has(id)));
  }
  if (sortModel.value.some(s => !colById.value.has(s.colId))) sortModel.value = sortModel.value.filter(s => colById.value.has(s.colId));
  if (ready) fire('newColumnsLoaded');
});

const viewW = ref(0);
const viewH = ref(0);
const narrow = ref(false);

let measureCtx = null;
const textWidth = (text, font = `13px ${FONT}`) => {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
  measureCtx.font = font;
  return measureCtx.measureText(String(text)).width;
};
// 表頭文字最多折成兩行，欄寬要放得下
const headerMinCache = new Map();
const headerExtra = props.headerMenu ? 48 : 22; // 左右留白＋選單鈕
const headerMin = (col) => {
  const key = `${col.headText}|${col.def.headerComponent ? 1 : 0}`;
  if (!headerMinCache.has(key)) {
    const w = textWidth(col.headText, `600 12.5px ${FONT}`);
    headerMinCache.set(key, Math.ceil(col.def.headerComponent ? w + 44 : (w <= 60 ? w : w / 2 + 14) + headerExtra));
  }
  return headerMinCache.get(key);
};
const layout = computed(() => computeLayout(columns.value, colState.value, viewW.value, props.keyColumn, headerMin));
const canvasWidth = computed(() => Math.max(layout.value.totalWidth, viewW.value));

const columnItems = computed(() => {
  const pinOrder = { left: 0, right: 2 };
  return colState.value
    .map((s, i) => ({ colId: s.colId, label: colById.value.get(s.colId)?.label || s.colId, hide: s.hide, pinned: s.pinned, i }))
    .sort((a, b) => (pinOrder[a.pinned] ?? 1) - (pinOrder[b.pinned] ?? 1) || a.i - b.i);
});

const colsOf = (ids) => ids.map(id => colById.value.get(id)).filter(Boolean);
const isLocked = (colId) => props.lockedColumns.includes(colId);

function setColumnsVisible(colIds, visible, source) {
  const ids = colIds.filter(id => visible || !isLocked(id));
  if (!ids.length) return;
  colState.value = applyState(colState.value, ids.map(colId => ({ colId, hide: !visible })));
  fire('columnVisible', { columns: colsOf(ids), visible, source });
}
function setColumnPinned(colId, pinned, source) {
  colState.value = applyState(colState.value, [{ colId, pinned }]);
  fire('columnPinned', { columns: colsOf([colId]), pinned, source });
}
function moveColumnTo(colId, beforeId, pinned, source) {
  const old = colState.value.find(s => s.colId === colId);
  if (!old) return;
  colState.value = moveColumn(colState.value, colId, beforeId, pinned);
  if (old.pinned !== pinned) fire('columnPinned', { columns: colsOf([colId]), pinned, source });
  fire('columnMoved', { columns: colsOf([colId]), column: colById.value.get(colId), finished: true, source });
}
/** 拖曳表頭：一欄或整個群組 */
function moveColumnsTo(colIds, beforeId, pinnedOf, source) {
  const oldPins = new Map(colState.value.map(s => [s.colId, s.pinned]));
  colState.value = moveColumns(colState.value, colIds, beforeId, pinnedOf);
  const repinned = colIds.filter(id => oldPins.get(id) !== pinnedOf(id));
  if (repinned.length) fire('columnPinned', { columns: colsOf(repinned), pinned: pinnedOf(repinned[0]), source });
  fire('columnMoved', { columns: colsOf(colIds), column: colById.value.get(colIds[0]), finished: true, source });
}
function setColumnWidths(widths, source, finished = true) {
  colState.value = applyState(colState.value, Object.entries(widths).map(([colId, width]) => ({ colId, width })));
  fire('columnResized', { columns: colsOf(Object.keys(widths)), finished, source });
}
function resetColumns(source) {
  colState.value = defaultState(columns.value);
  fire('columnPinned', { columns: columns.value, pinned: null, source });
  fire('columnVisible', { columns: columns.value, visible: true, source });
  fire('columnResized', { columns: columns.value, finished: true, source });
  fire('columnMoved', { columns: columns.value, finished: true, source });
}

/** 依內容調整欄寬：文字欄量全部資料，開關與檔案等元件欄只看表頭 */
function autosizeColumns(colIds, source = 'autosizeColumns') {
  const widths = {};
  for (const col of colsOf(colIds)) {
    let w = textWidth(col.headText, `600 12.5px ${FONT}`) + headerExtra;
    const isComponent = col.kind === 'switch' || (col.def.cellRenderer && typeof col.def.cellRenderer !== 'function');
    if (isComponent) w = Math.max(w, col.kind === 'switch' ? 70 : (layout.value.all.find(c => c.colId === col.colId)?.w || 0));
    else for (const node of displayed.value) w = Math.max(w, textWidth(displayText(col, node, env)) + 24);
    widths[col.colId] = Math.ceil(Math.min(600, Math.max(60, w)));
  }
  setColumnWidths(widths, source);
}

// ───────────── 列 ─────────────
const nodeMap = new Map();
const nodes = shallowRef([]);
const paint = ref(0); // 列資料就地修改後，讓那一列重畫
const tick = ref(0); // 整張表重讀

const makeNode = (id, data) => {
  const node = { id, data, v: 0 };
  node.setDataValue = (colKey, value, source = 'api') => setCell(node, resolveCol(colKey), value, source);
  return node;
};
const resolveCol = (key) => (typeof key === 'string' ? colById.value.get(key) : colById.value.get(key?.colId ?? key?.getColId?.()));

const loadRows = (rowData) => {
  const next = [];
  const seen = new Set();
  (toRaw(rowData) || []).forEach((raw, i) => {
    const data = toRaw(raw);
    let id = String(props.getRowId({ data }) ?? `row_${i}`);
    if (seen.has(id)) id = `${id}#${i}`;
    seen.add(id);
    let node = nodeMap.get(id);
    if (!node) nodeMap.set(id, node = makeNode(id, data));
    else if (node.data !== data) {
      node.data = data;
      node.v += 1;
    }
    next.push(node);
  });
  for (const id of [...nodeMap.keys()]) if (!seen.has(id)) nodeMap.delete(id);
  nodes.value = next;
};

const env = {
  api: null,
  get context() { return props.context; },
  getValue: (key, node) => {
    const col = resolveCol(key);
    return col ? readValue(col, node, env) : undefined;
  },
};

// ───────────── 篩選與排序 ─────────────
const filterModel = shallowRef({});
const sortModel = shallowRef([]); // [{ colId, dir }]
const filtered = computed(() => filterNodes(nodes.value, filterModel.value, colById.value, env));
const displayed = computed(() => sortNodes(
  filtered.value,
  sortModel.value.map(s => ({ col: colById.value.get(s.colId), dir: s.dir })).filter(s => s.col),
  env,
));
const sortInfo = computed(() => new Map(sortModel.value.map((s, i) => [s.colId, { dir: s.dir, order: sortModel.value.length > 1 ? i + 1 : 0 }])));

function setFilterModel(model) {
  filterModel.value = Object.fromEntries(Object.entries(model || {}).filter(([, m]) => m));
  nextTick(() => { if (!destroyed) fire('filterChanged'); });
}
const setColumnFilter = (colId, model) => {
  const next = { ...filterModel.value };
  if (model) next[colId] = model;
  else delete next[colId];
  setFilterModel(next);
};
const filterOptions = (col) => setOptions(col, filterNodes(nodes.value, filterModel.value, colById.value, env, col.colId), env);
const filterKeys = (col) => [...new Set(nodes.value.flatMap(n => setKeysOf(col, n, env)))];
const describeFilter = (colId) => {
  const col = colById.value.get(colId);
  const model = filterModel.value[colId];
  if (!col || !model) return '';
  if (model.filterType !== 'set') return describeModel(col, model);
  const labels = new Map(setOptions(col, nodes.value, env).map(o => [o.key, o.label]));
  return describeModel(col, model, k => labels.get(k) ?? k);
};

function setSort(colId, dir, keepOthers = false) {
  const others = keepOthers ? sortModel.value.filter(s => s.colId !== colId) : [];
  const at = keepOthers ? sortModel.value.findIndex(s => s.colId === colId) : -1;
  if (dir) others.splice(at === -1 ? others.length : at, 0, { colId, dir });
  sortModel.value = others;
  fire('sortChanged');
}
// 點欄名：遞增 → 遞減 → 取消；按住 Shift／⌘／Ctrl 可多欄排序
const toggleSort = (colId, e) => {
  const cur = sortModel.value.find(s => s.colId === colId)?.dir;
  setSort(colId, cur === 'asc' ? 'desc' : cur === 'desc' ? null : 'asc', e.shiftKey || e.metaKey || e.ctrlKey);
};

// ───────────── 只畫看得到的範圍 ─────────────
const win = shallowRef({ r0: 0, r1: 0, c0: 0, c1: 0 });
const updateWindow = () => {
  const el = viewEl.value;
  if (!el || !viewH.value) return;
  const { left, center, right, leftWidth, rightWidth } = layout.value;
  const r0 = Math.max(0, Math.floor(el.scrollTop / props.rowHeight) - ROW_OVERSCAN);
  const r1 = Math.min(displayed.value.length, Math.ceil((el.scrollTop + viewH.value - headHeight.value) / props.rowHeight) + ROW_OVERSCAN);
  const [c0, c1] = visibleColumnRange(center, el.scrollLeft, el.scrollLeft + viewW.value - (left.length ? leftWidth : 0) - (right.length ? rightWidth : 0));
  const w = win.value;
  if (w.r0 !== r0 || w.r1 !== r1 || w.c0 !== c0 || w.c1 !== c1) win.value = { r0, r1, c0, c1 };
};
const rows = computed(() => displayed.value.slice(win.value.r0, win.value.r1).map((node, i) => ({ node, index: win.value.r0 + i })));
const centerCells = computed(() => layout.value.center.slice(win.value.c0, win.value.c1));
const centerBands = computed(() => computeBands(layout.value.center));
const headGroups = computed(() => [
  { side: 'left', cells: layout.value.left, width: layout.value.leftWidth, bands: computeBands(layout.value.left) },
  { side: 'center', cells: centerCells.value, width: layout.value.centerWidth, bands: centerBands.value },
  { side: 'right', cells: layout.value.right, width: layout.value.rightWidth, bands: computeBands(layout.value.right) },
]);

const onScroll = () => {
  updateWindow();
  placeBox();
  hideTip();
};

// ───────────── 儲存格內容 ─────────────
// 給元件的 params 依列資料快取：資料沒變就傳同一個物件，元件不重畫
const rendererCache = new WeakMap();
const ops = {
  value: (col, node) => readValue(col, node, env),
  text: (col, node) => displayText(col, node, env),
  editable: isEditable,
  cellClass: (col, node) => (col.def.cellClass || col.right
    ? resolveCellClass(col, typeof col.def.cellClass === 'function' ? cellParams(col, node, env, { value: readValue(col, node, env) }) : null)
    : []),
  rendererParams: (col, node, currentTick) => {
    let byCol = rendererCache.get(node.data);
    if (!byCol) rendererCache.set(node.data, byCol = new Map());
    const value = readValue(col, node, env);
    const hit = byCol.get(col.colId);
    if (hit && hit.def === col.def && hit.tick === currentTick && hit.v === node.v && Object.is(hit.params.value, value)) return hit;
    const entry = {
      def: col.def, tick: currentTick, v: node.v,
      params: markRaw(cellParams(col, node, env, {
        value,
        valueFormatted: col.def.valueFormatter ? displayText(col, node, env, value) : undefined,
        setValue: (v) => setCell(node, col, v, 'edit'),
      })),
    };
    byCol.set(col.colId, entry);
    return entry;
  },
};

/** 寫入一格並通知頁面；沒有變更時不通知 */
function setCell(node, col, newValue, source) {
  if (!node || !col) return false;
  const { changed, oldValue } = writeValue(col, node, env, newValue);
  if (!changed) return false;
  node.v += 1;
  paint.value += 1;
  fire('cellValueChanged', { data: node.data, node, colDef: col.def, column: col, oldValue, newValue, source });
  return true;
}

// ───────────── 選取 ─────────────
const focus = shallowRef(null); // { r, c }（顯示順序的列、欄編號）
const ranges = shallowRef([]); // [{ ar, ac, er, ec, r0, r1, c0, c1 }]，最後一個是目前的
const makeRange = (ar, ac, er, ec) => ({ ar, ac, er, ec, r0: Math.min(ar, er), r1: Math.max(ar, er), c0: Math.min(ac, ec), c1: Math.max(ac, ec) });
const isMulti = computed(() => ranges.value.length > 1 || (ranges.value.length === 1 && (ranges.value[0].r0 !== ranges.value[0].r1 || ranges.value[0].c0 !== ranges.value[0].c1)));
const rowSelection = (r) => {
  if (!isMulti.value) return '';
  return ranges.value.filter(g => r >= g.r0 && r <= g.r1).map(g => `${g.c0}-${g.c1}-${r === g.r0 ? 1 : 0}-${r === g.r1 ? 1 : 0}`).join(',');
};

const selectCell = (r, c, { extend = false, add = false } = {}) => {
  const last = ranges.value[ranges.value.length - 1];
  if (extend && last) {
    ranges.value = [...ranges.value.slice(0, -1), makeRange(last.ar, last.ac, r, c)];
    return;
  }
  focus.value = { r, c };
  ranges.value = [...(add ? ranges.value : []), makeRange(r, c, r, c)];
};
const clearSelection = () => { focus.value = null; ranges.value = []; };

// 資料、篩選、排序、欄位變動後，選取要跟著原本那幾格走；範圍裡的列或欄不再相連就縮回單格，避免貼到別戶
const sameIds = (a, b, id) => a === b || (a.length === b.length && a.every((x, i) => id(x) === id(b[i])));
watch([displayed, layout], ([rowsNow, layNow], [rowsOld, layOld]) => {
  if (focus.value && !(sameIds(rowsNow, rowsOld, n => n.id) && sameIds(layNow.all, layOld.all, c => c.colId))) {
    const rowIndex = new Map(rowsNow.map((n, i) => [n.id, i]));
    const newRow = (r) => rowIndex.get(rowsOld[r]?.id);
    const newCol = (c) => layNow.indexOf.get(layOld.all[c]?.colId);
    const r = newRow(focus.value.r);
    const c = newCol(focus.value.c);
    if (r === undefined || c === undefined) clearSelection();
    else {
      const intact = ranges.value.every((g) => {
        for (let i = g.r0; i <= g.r1; i += 1) if (newRow(i) !== newRow(g.r0) + (i - g.r0)) return false;
        for (let i = g.c0; i <= g.c1; i += 1) if (newCol(i) !== newCol(g.c0) + (i - g.c0)) return false;
        return true;
      });
      ranges.value = intact ? ranges.value.map(g => makeRange(newRow(g.ar), newCol(g.ac), newRow(g.er), newCol(g.ec))) : [makeRange(r, c, r, c)];
      focus.value = { r, c };
    }
  }
  updateWindow();
}, { flush: 'pre' });
watch([displayed, layout, focus], () => { updateWindow(); placeBox(); }, { flush: 'post' });
watch(displayed, () => { if (ready) fire('modelUpdated'); }, { flush: 'post' });

const nodeAt = (r) => displayed.value[r];
const colAt = (c) => layout.value.all[c]?.col;
const focusCell = () => {
  if (!focus.value) return null;
  const node = nodeAt(focus.value.r);
  const col = colAt(focus.value.c);
  return node && col ? { node, col } : null;
};
const focusLabel = computed(() => {
  const cell = focusCell();
  return cell ? `${cell.col.label} ${displayText(cell.col, cell.node, env)}` : '表格';
});
/** 選取範圍內的格子（不重複） */
const selectedCells = () => {
  const { rows: rs, cols: cs, has } = planCopy(ranges.value);
  const out = [];
  for (const r of rs) for (const c of cs) if (has(r, c)) out.push({ node: nodeAt(r), col: colAt(c) });
  return out.filter(x => x.node && x.col);
};

// ───────────── 位置換算 ─────────────
const leftOf = (cell) => {
  const { leftWidth, centerWidth, rightWidth } = layout.value;
  const { scrollLeft } = viewEl.value;
  if (cell.pin === 'left') return cell.x;
  if (cell.pin === 'right') return Math.min(leftWidth + centerWidth - scrollLeft, viewW.value - rightWidth) + cell.x;
  return leftWidth + cell.x - scrollLeft;
};
const topOf = (r) => headHeight.value + r * props.rowHeight - viewEl.value.scrollTop;

const cellAtPoint = (clientX, clientY) => {
  const lay = layout.value;
  if (!displayed.value.length || !lay.all.length) return null;
  const rect = viewEl.value.getBoundingClientRect();
  const x = Math.max(0, Math.min(clientX - rect.left, viewW.value - 1));
  const r = Math.max(0, Math.min(displayed.value.length - 1, Math.floor((clientY - rect.top - headHeight.value + viewEl.value.scrollTop) / props.rowHeight)));
  const inGroup = (cells, start) => (cells.find(c => x < start + c.x + c.w) || cells[cells.length - 1])?.ci;
  let c;
  if (lay.left.length && x < lay.leftWidth) c = inGroup(lay.left, 0);
  else if (lay.right.length && x >= leftOf(lay.right[0])) c = inGroup(lay.right, leftOf(lay.right[0]));
  else c = inGroup(lay.center.length ? lay.center : lay.all, lay.leftWidth - viewEl.value.scrollLeft);
  return { r, c };
};

const ensureVisible = (r, c) => {
  const el = viewEl.value;
  if (!el) return;
  const top = r * props.rowHeight;
  const room = viewH.value - headHeight.value;
  if (top < el.scrollTop) el.scrollTop = top;
  else if (top + props.rowHeight > el.scrollTop + room) el.scrollTop = top + props.rowHeight - room;
  const cell = layout.value.all[c];
  if (cell && !cell.pin) {
    const width = viewW.value - layout.value.leftWidth - layout.value.rightWidth;
    if (cell.x < el.scrollLeft || cell.w > width) el.scrollLeft = cell.x;
    else if (cell.x + cell.w > el.scrollLeft + width) el.scrollLeft = cell.x + cell.w - width;
  }
  updateWindow();
};

// ───────────── 輸入框 ─────────────
// 平時內容是一個被選取的空白：打字、輸入法會直接取代它；有選取內容，Safari 才會送出複製事件
const IDLE = ' ';
const resetInput = () => {
  const el = inputEl.value;
  if (!el) return;
  el.value = IDLE;
  if (document.activeElement === el) el.select();
};
let lastPointer = 'mouse';
/** 鍵盤焦點交給表格；觸控不取得焦點，才不會每點一格就跳出鍵盤 */
const focusGrid = () => {
  if (lastPointer === 'touch' || !inputEl.value) return;
  inputEl.value.focus({ preventScroll: true });
  resetInput();
};

const placeBox = () => {
  const box = boxEl.value;
  const layer = layerEl.value;
  if (!box || !layer || !viewEl.value) return;
  const ed = editing.value;
  const at = ed ? { r: displayed.value.indexOf(ed.node), c: layout.value.indexOf.get(ed.col.colId) } : focus.value;
  const cell = at && at.r >= 0 && at.c !== undefined ? layout.value.all[at.c] : null;
  if (!cell) {
    if (!ed) Object.assign(box.style, { left: '0px', top: `${headHeight.value}px`, width: '1px', height: '1px' });
    return;
  }
  const left = leftOf(cell);
  let top = topOf(at.r);
  let height = props.rowHeight;
  let width = cell.w;
  if (ed?.kind === 'text') {
    width = Math.min(Math.max(cell.w, 140), Math.max(cell.w, viewW.value - Math.max(0, left)));
    height = ed.height || height;
    top = Math.max(headHeight.value, Math.min(top, viewH.value - height));
  }
  Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  // 捲動時編輯框不蓋到表頭與凍結欄
  const clipLeft = cell.pin ? 0 : layout.value.leftWidth;
  const clipRight = cell.pin ? 0 : layout.value.rightWidth;
  layer.style.clipPath = `inset(${headHeight.value}px ${clipRight}px 0px ${clipLeft}px)`;
};

/** 內容多時編輯框往下長，最多約 8 行 */
const growInput = () => {
  const ed = editing.value;
  const el = inputEl.value;
  if (!ed || ed.kind !== 'text' || !el) return;
  placeBox();
  el.style.height = '0px';
  ed.height = Math.max(props.rowHeight, Math.min(el.scrollHeight, 176));
  el.style.height = '';
  placeBox();
};

// ───────────── 編輯 ─────────────
const editing = shallowRef(null); // { node, col, kind, initial, height, params, seq }
const editorComponent = computed(() => (editing.value?.kind === 'select' ? SelectEditor : editing.value?.col.def.cellEditor));
let seq = 0;
let composing = false;

/**
 * 開始編輯目前的格子
 * @param {{ key?: string|null, clear?: boolean, typed?: boolean, caret?: 'all'|'end' }} o
 *   typed：文字已經在輸入框裡（直接打字、輸入法）
 */
function startEditing({ key = null, clear = false, typed = false, caret = 'all' } = {}) {
  const cell = focusCell();
  if (!cell || editing.value || !isEditable(cell.col, cell.node) || cell.col.kind === 'switch') return false;
  const { node, col } = cell;
  if (!typed) ensureVisible(focus.value.r, focus.value.c);
  hideTip();
  seq += 1;
  if (col.kind === 'text') {
    const initial = editText(col, node, env);
    editing.value = { node, col, kind: 'text', initial, height: 0, seq };
    if (!typed) {
      const el = inputEl.value;
      el.value = clear ? '' : initial;
      el.focus({ preventScroll: true });
      if (caret === 'all') el.select();
      else el.setSelectionRange(el.value.length, el.value.length);
    }
    nextTick(growInput);
    return true;
  }
  const value = readValue(col, node, env);
  editing.value = {
    node, col, kind: col.kind, seq,
    params: markRaw(cellParams(col, node, env, {
      value, eventKey: clear ? 'Backspace' : key, values: col.kind === 'select' ? selectValues(col, node, env) : undefined,
      stopEditing: (cancel = false) => stopEditing({ cancel }),
    })),
  };
  resetInput();
  nextTick(() => {
    placeBox();
    editorRef.value?.afterGuiAttached?.();
  });
  return true;
}

/** 結束編輯；fill：把輸入的內容填入所有選取的格子 */
function stopEditing({ cancel = false, fill = false, byEnter = false } = {}) {
  const ed = editing.value;
  if (!ed) return;
  let text = null;
  let value;
  if (!cancel) {
    if (ed.kind === 'text') text = inputEl.value.value.replace(/\r\n?/g, '\n');
    else value = editorRef.value?.getValue?.({ byEnter });
  }
  editing.value = null;
  composing = false;
  if (lastPointer !== 'touch') focusGrid();
  else {
    inputEl.value?.blur();
    resetInput();
  }
  nextTick(placeBox);
  if (cancel || nodeMap.get(ed.node.id) !== ed.node) return;

  if (ed.kind === 'text') {
    if (!fill && text === ed.initial) return;
    applyTexts(fill && isMulti.value ? selectedCells().map(c => ({ ...c, text })) : [{ node: ed.node, col: ed.col, text }], 'edit');
    return;
  }
  const same = (a, b) => (isBlank(a) && isBlank(b)) || Object.is(a, b);
  const targets = fill && isMulti.value ? selectedCells().filter(c => c.col === ed.col) : [ed];
  targets.forEach(({ node, col }) => { if (!same(readValue(col, node, env), value) && isEditable(col, node)) setCell(node, col, value, 'edit'); });
}

// 沒有自訂 parser 的欄位：現有資料全部是數字時，輸入的數字也存成數字
const isNumericColumn = (col) => {
  let any = false;
  for (const node of nodes.value) {
    const v = readValue(col, node, env);
    if (isBlank(v)) continue;
    if (typeof v !== 'number') return false;
    any = true;
  }
  return any;
};

/** 多格文字寫入（貼上、清除、填滿、編輯）；唯讀欄略過，開關與選單認不得的內容略過並提示 */
function applyTexts(cells, source) {
  const numeric = new Map();
  let skipped = 0;
  for (const { node, col, text } of cells) {
    if (!isEditable(col, node)) continue;
    if (!numeric.has(col)) numeric.set(col, isNumericColumn(col));
    const r = parseInput(col, node, env, text, numeric.get(col));
    if (!r.ok || (!setCell(node, col, r.value, source) && r.unsure)) skipped += 1;
  }
  if (skipped) emit('notice', `略過 ${skipped} 格不符合欄位格式的內容`);
}

const toggleSwitch = (node, col) => {
  if (isEditable(col, node)) setCell(node, col, readValue(col, node, env) !== true, 'edit');
};

const onInput = () => {
  if (editing.value) {
    growInput();
    return;
  }
  if (composing) return;
  const cell = focusCell();
  const text = inputEl.value.value;
  if (cell && cell.col.kind === 'text' && startEditing({ typed: true })) return;
  resetInput();
  if (cell && text.trim()) startEditing({ key: text.trim()[0] });
};
const onCompositionStart = () => {
  if (editing.value) return;
  composing = true;
  const cell = focusCell();
  if (cell?.col.kind === 'text') startEditing({ typed: true });
  else startEditing(); // 日期、選單：打開它自己的輸入框
};
const onCompositionEnd = () => {
  composing = false;
  if (!editing.value) resetInput();
};

// ───────────── 鍵盤 ─────────────
const clampRow = (r) => Math.max(0, Math.min(displayed.value.length - 1, r));
const clampCol = (c) => Math.max(0, Math.min(layout.value.all.length - 1, c));

const moveTo = (r, c, extend = false) => {
  if (extend) {
    selectCell(clampRow(r), clampCol(c), { extend: true });
  } else selectCell(clampRow(r), clampCol(c));
  ensureVisible(clampRow(r), clampCol(c));
};
/** Tab：往下一格，行尾接下一列；到表格最後一格回傳 false（讓瀏覽器移到表格外） */
const tabMove = (back, editableOnly = false) => {
  let { r, c } = focus.value;
  for (;;) {
    c += back ? -1 : 1;
    if (c >= layout.value.all.length) { c = 0; r += 1; }
    if (c < 0) { c = layout.value.all.length - 1; r -= 1; }
    if (r < 0 || r >= displayed.value.length) return false;
    if (!editableOnly || isEditable(colAt(c), nodeAt(r))) break;
  }
  moveTo(r, c);
  return true;
};

const onKeydown = (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  if (editing.value) {
    onEditKeydown(e);
    return;
  }
  if (!focus.value) return;
  const mod = e.metaKey || e.ctrlKey;
  const { r, c } = focus.value;
  const last = ranges.value[ranges.value.length - 1];
  const from = e.shiftKey && last ? { r: last.er, c: last.ec } : { r, c };
  const page = Math.max(1, Math.floor((viewH.value - headHeight.value) / props.rowHeight) - 1);
  const cell = focusCell();
  const run = (fn) => { e.preventDefault(); fn(); };

  switch (e.key) {
    case 'ArrowUp': run(() => moveTo(mod ? 0 : from.r - 1, from.c, e.shiftKey)); return;
    case 'ArrowDown': run(() => moveTo(mod ? Infinity : from.r + 1, from.c, e.shiftKey)); return;
    case 'ArrowLeft': run(() => moveTo(from.r, mod ? 0 : from.c - 1, e.shiftKey)); return;
    case 'ArrowRight': run(() => moveTo(from.r, mod ? Infinity : from.c + 1, e.shiftKey)); return;
    case 'PageUp': run(() => moveTo(from.r - page, from.c, e.shiftKey)); return;
    case 'PageDown': run(() => moveTo(from.r + page, from.c, e.shiftKey)); return;
    case 'Home': run(() => moveTo(mod ? 0 : from.r, 0, e.shiftKey)); return;
    case 'End': run(() => moveTo(mod ? Infinity : from.r, Infinity, e.shiftKey)); return;
    case 'Tab': if (tabMove(e.shiftKey)) e.preventDefault(); return;
    case 'Enter':
    case 'F2':
      run(() => { if (cell?.col.kind === 'switch') toggleSwitch(cell.node, cell.col); else startEditing({ caret: e.key === 'F2' ? 'end' : 'all' }); });
      return;
    case 'Escape': run(() => selectCell(r, c)); return;
    case 'Delete': run(clearCells); return;
    // Mac 的 Delete 鍵送出的是 Backspace：清除；Windows 的 Backspace：清空並開始輸入
    case 'Backspace': run(() => { if (IS_MAC || cell?.col.kind === 'switch') clearCells(); else startEditing({ clear: true }); }); return;
    default:
  }
  if (mod) {
    const key = e.key.toLowerCase();
    if (key === 'a') run(selectAll);
    else if (key === 'd') run(fillDown);
    else if (key === 'z' && !e.shiftKey) run(() => emit('undo'));
    return;
  }
  if (e.key.length !== 1 || e.altKey || !cell) return;
  if (cell.col.kind === 'switch') run(() => { if (e.key === ' ') toggleSwitch(cell.node, cell.col); });
  else if (cell.col.kind !== 'text') run(() => startEditing({ key: e.key }));
  // 文字欄不處理：字元直接進輸入框，由 onInput 開始編輯
};

const onEditKeydown = (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    e.stopPropagation();
    stopEditing({ fill: e.metaKey || e.ctrlKey, byEnter: true });
  } else if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    stopEditing({ cancel: true });
  } else if (e.key === 'Tab') {
    e.preventDefault();
    stopEditing({ byEnter: true });
    if (tabMove(e.shiftKey, true)) startEditing();
  }
};

const selectAll = () => {
  if (!displayed.value.length || !layout.value.all.length) return;
  ranges.value = [makeRange(0, 0, displayed.value.length - 1, layout.value.all.length - 1)];
};
const clearCells = () => applyTexts(selectedCells().map(c => ({ ...c, text: '' })), 'cellClear');
const fillDown = () => {
  const cells = [];
  for (const g of ranges.value) {
    for (let c = g.c0; c <= g.c1; c += 1) {
      const text = copyText(colAt(c), nodeAt(g.r0), env);
      for (let r = g.r0 + 1; r <= g.r1; r += 1) cells.push({ node: nodeAt(r), col: colAt(c), text });
    }
  }
  applyTexts(cells, 'paste');
};

// ───────────── 剪貼簿 ─────────────
const flash = ref(false);
let flashTimer = null;
const showFlash = () => {
  flash.value = true;
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => { flash.value = false; }, 260);
};

const selectionText = (withHeaders = false) => {
  const { rows: rs, cols: cs, has } = planCopy(ranges.value);
  const table = rs.map(r => cs.map(c => (has(r, c) ? copyText(colAt(c), nodeAt(r), env) : '')));
  if (withHeaders) table.unshift(cs.map(c => colAt(c).label));
  // 單獨一個空白格也要能貼成空白
  return toTsv(table);
};
const putClipboard = (e) => {
  e.preventDefault();
  e.clipboardData.setData('text/plain', selectionText());
  showFlash();
};
const onCopy = (e) => { if (!editing.value && ranges.value.length) putClipboard(e); };
const onCut = (e) => {
  if (editing.value || !ranges.value.length) return;
  putClipboard(e);
  clearCells();
};
const onPaste = (e) => {
  if (editing.value) return;
  e.preventDefault();
  pasteText(e.clipboardData.getData('text/plain') || e.clipboardData.getData('text'));
};
const pasteText = (text) => {
  if (!ranges.value.length) return;
  const { cells, area } = planPaste(parseTsv(text), ranges.value, { rows: displayed.value.length, cols: layout.value.all.length });
  if (!cells.length) return;
  applyTexts(cells.map(({ r, c, text: t }) => ({ node: nodeAt(r), col: colAt(c), text: t })), 'paste');
  ranges.value = area.map(g => makeRange(g.r0, g.c0, g.r1, g.c1));
  showFlash();
};

// 右鍵選單的複製／貼上：沒有剪貼簿事件，改用非同步 API
const copyByMenu = async (withHeaders = false) => {
  const text = selectionText(withHeaders);
  try {
    await navigator.clipboard.writeText(text);
    showFlash();
  } catch {
    emit('notice', `瀏覽器不允許複製，請按 ${MOD}C`);
  }
};
const pasteByMenu = async () => {
  try {
    pasteText(await navigator.clipboard.readText());
  } catch {
    emit('notice', `瀏覽器不允許讀取剪貼簿，請按 ${MOD}V`);
  }
};

// ───────────── 滑鼠與觸控 ─────────────
const cellFromEvent = (e) => {
  const cellEl = e.target.closest?.('.mg-cell');
  if (!cellEl || !viewEl.value.contains(cellEl)) return null;
  const r = displayed.value.findIndex(n => n.id === cellEl.parentElement.parentElement.dataset.row);
  const c = layout.value.indexOf.get(cellEl.dataset.col);
  return r === -1 || c === undefined ? null : { r, c };
};
const isControl = (t) => !!t.closest?.('a, button, input, label, .v-btn');

const onPointerDown = (e) => {
  lastPointer = e.pointerType || 'mouse';
  hideTip();
  if (lastPointer === 'touch') {
    startLongPress(e);
    return;
  }
  if (e.button !== 0) return;
  const at = cellFromEvent(e);
  if (!at) return;
  selectCell(at.r, at.c, { extend: e.shiftKey, add: e.metaKey || e.ctrlKey });
  if (isControl(e.target)) return;
  startSelecting(e);
};
// 不讓瀏覽器把焦點從輸入框移走，也不選取文字
const onMouseDown = (e) => {
  if (!e.target.closest?.('.mg-cell')) return;
  if (!isControl(e.target)) e.preventDefault();
  if (lastPointer !== 'touch' && e.button === 0) focusGrid();
};

let stopDrag = null;
const track = (onMove, onUp) => {
  const move = (e) => onMove(e);
  const up = (e) => {
    document.removeEventListener('pointermove', move);
    document.removeEventListener('pointerup', up);
    document.removeEventListener('pointercancel', up);
    stopDrag = null;
    onUp?.(e);
  };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
  document.addEventListener('pointercancel', up);
  stopDrag = up;
};

/** 拖曳到邊緣時持續捲動；step 每次捲動後呼叫 */
const autoScroller = (vertical, step) => {
  let point = null;
  let frame = 0;
  const loop = () => {
    frame = 0;
    const el = viewEl.value;
    if (!point || !el) return;
    const rect = el.getBoundingClientRect();
    const speed = (d) => Math.sign(d) * Math.min(24, 4 + Math.abs(d) / 3);
    const before = [el.scrollLeft, el.scrollTop];
    const leftEdge = rect.left + layout.value.leftWidth;
    const rightEdge = rect.left + viewW.value - layout.value.rightWidth;
    if (point.x > rightEdge - 24) el.scrollLeft += speed(point.x - rightEdge + 24);
    else if (point.x < leftEdge + 24 && el.scrollLeft > 0 && point.fromCenter) el.scrollLeft += speed(point.x - leftEdge - 24);
    if (vertical) {
      if (point.y > rect.top + viewH.value - 20) el.scrollTop += speed(point.y - rect.top - viewH.value + 20);
      else if (point.y < rect.top + headHeight.value) el.scrollTop += speed(point.y - rect.top - headHeight.value);
    }
    if (before[0] !== el.scrollLeft || before[1] !== el.scrollTop) {
      step(point);
      frame = requestAnimationFrame(loop);
    }
  };
  return {
    move: (x, y, fromCenter) => { point = { x, y, fromCenter }; if (!frame) frame = requestAnimationFrame(loop); },
    stop: () => { point = null; cancelAnimationFrame(frame); },
  };
};

const startSelecting = (down) => {
  const fromCenter = !layout.value.all[focus.value.c]?.pin;
  let moved = false;
  const extendTo = (x, y) => {
    const at = cellAtPoint(x, y);
    const last = ranges.value[ranges.value.length - 1];
    if (at && last && (last.er !== at.r || last.ec !== at.c)) selectCell(at.r, at.c, { extend: true });
  };
  const scroller = autoScroller(true, p => extendTo(p.x, p.y));
  track((e) => {
    if (!moved && Math.abs(e.clientX - down.clientX) < 4 && Math.abs(e.clientY - down.clientY) < 4) return;
    moved = true;
    extendTo(e.clientX, e.clientY);
    scroller.move(e.clientX, e.clientY, fromCenter);
  }, () => scroller.stop());
};

// 觸控：點一下選取、再點一下編輯；長按開選單
let lastTap = { key: '', time: 0 };
let longPress = null;
const cancelLongPress = () => { clearTimeout(longPress?.timer); longPress = null; };
const startLongPress = (e) => {
  const { clientX: x, clientY: y } = e;
  const at = cellFromEvent(e);
  if (!at) return;
  cancelLongPress();
  longPress = { x, y, timer: setTimeout(() => { longPress = null; openContext(at, x, y); }, 550) };
  const cancel = (ev) => {
    if (ev.type === 'pointermove' && Math.abs(ev.clientX - x) < 8 && Math.abs(ev.clientY - y) < 8) return;
    cancelLongPress();
    ['pointermove', 'pointerup', 'pointercancel'].forEach(t => document.removeEventListener(t, cancel));
  };
  ['pointermove', 'pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, cancel));
};

const onClick = (e) => {
  const at = cellFromEvent(e);
  if (!at) return;
  const sw = e.target.closest('.mg-switch');
  if (lastPointer === 'touch') selectCell(at.r, at.c);
  if (sw) {
    toggleSwitch(nodeAt(at.r), colAt(at.c));
    return;
  }
  if (!isControl(e.target) && !e.shiftKey && !e.metaKey && !e.ctrlKey) {
    const node = nodeAt(at.r);
    const column = colAt(at.c);
    emit('cell-clicked', { type: 'cellClicked', api, data: node.data, node, column, colDef: column.def, event: e });
  }
  if (lastPointer !== 'touch' || isControl(e.target)) return;
  const key = `${at.r},${at.c}`;
  const now = Date.now();
  if (lastTap.key === key && now - lastTap.time < 450) startEditing({ caret: 'end' });
  lastTap = { key, time: now };
};
const onDblClick = (e) => {
  if (lastPointer === 'touch' || isControl(e.target) || !cellFromEvent(e)) return;
  startEditing();
};

// 編輯中點到其他地方：完成編輯（日曆、選單等浮層除外）
const onDocumentPointerDown = (e) => {
  if (!editing.value || boxEl.value?.contains(e.target)) return;
  if (e.target instanceof Element && e.target.closest('.v-overlay-container, .mg-editor-popup')) return;
  stopEditing();
};

// ───────────── 欄寬與欄位拖曳 ─────────────
const startResize = (cell, down) => {
  const start = cell.w;
  const { colId } = cell;
  const dir = cell.pin === 'right' ? -1 : 1;
  let width = start;
  track((e) => {
    width = Math.max(50, Math.round(start + (e.clientX - down.clientX) * dir));
    colState.value = applyState(colState.value, [{ colId, width }]);
  }, () => { if (width !== start) setColumnWidths({ [colId]: width }, 'uiColumnResized'); });
};

const drag = shallowRef(null); // { label, x, y, lineX, beforeId, pinned }
/** 拖到哪一欄前面；拖進左右凍結區就一起凍結 */
const dropTarget = (clientX) => {
  const lay = layout.value;
  const x = clientX - viewEl.value.getBoundingClientRect().left;
  const pin = lay.left.length && x < lay.leftWidth ? 'left' : lay.right.length && x >= leftOf(lay.right[0]) ? 'right' : null;
  const cells = pin ? lay[pin] : lay.center;
  const i = cells.findIndex(c => x < leftOf(c) + c.w / 2);
  const next = i === -1 ? null : cells[i];
  const last = cells[cells.length - 1];
  const lineX = next ? leftOf(next) : last ? leftOf(last) + last.w : lay.leftWidth;
  let beforeId = next?.colId ?? null;
  // 放在這一區最後：插在最後一欄的後面，不是整張表的最後（右邊可能還有隱藏欄）
  if (!next && last) {
    const at = colState.value.findIndex(s => s.colId === last.colId);
    beforeId = colState.value[at + 1]?.colId ?? null;
  }
  return { beforeId, pinned: pin, lineX: Math.max(pin ? 0 : lay.leftWidth, Math.min(lineX, viewW.value - 1)) };
};
const startColumnDrag = (colIds, label, down) => {
  if (down.button !== 0 || down.pointerType === 'touch') return;
  const update = (x, y) => { drag.value = { label, x, y, ...dropTarget(x) }; };
  const scroller = autoScroller(false, p => update(p.x, p.y));
  track((e) => {
    if (!drag.value && Math.abs(e.clientX - down.clientX) < 6) return;
    update(e.clientX, e.clientY);
    scroller.move(e.clientX, e.clientY, true);
  }, (e) => {
    scroller.stop();
    const d = drag.value;
    if (!d) return;
    drag.value = null;
    // 拖曳結束的那一次 click 不當成排序
    const swallow = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    window.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
    if (e.type === 'pointerup') moveColumnsTo(colIds, d.beforeId, id => resolveDropPin(id, d.pinned), 'uiColumnMoved');
  });
};
// 因畫面太窄而暫時沒凍結的欄位，在捲動區內移動時保留原本的凍結設定
const resolveDropPin = (colId, pinned) => {
  const s = colState.value.find(x => x.colId === colId);
  const suppressed = s?.pinned && !layout.value.all.find(c => c.colId === colId)?.pin;
  return !pinned && suppressed ? s.pinned : pinned;
};

// ───────────── 浮層與選單 ─────────────
const panel = ref('');
const popup = shallowRef(null); // { type: 'menu'|'filter'|'context', colId, anchor, seq }
const popupColumn = computed(() => colById.value.get(popup.value?.colId));
const openPopup = (type, colId, anchor) => {
  stopEditing();
  hideTip();
  seq += 1;
  popup.value = { type, colId, anchor, seq };
};
const closePopup = (backToGrid = false) => {
  popup.value = null;
  if (backToGrid && focus.value) focusGrid();
};
const openContext = (at, x, y) => {
  if (!ranges.value.some(g => at.r >= g.r0 && at.r <= g.r1 && at.c >= g.c0 && at.c <= g.c1)) selectCell(at.r, at.c);
  openPopup('context', layout.value.all[at.c].colId, { x, y, w: 0, h: 0 });
};
const onContextMenu = (e) => {
  // 連結保留瀏覽器選單（複製網址、另開分頁）
  if (e.target.closest?.('a[href]')) return;
  const head = e.target.closest?.('.mg-hcell');
  if (head) {
    if (e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    openPopup('menu', head.dataset.col, { x: e.clientX, y: e.clientY, w: 0, h: 0 });
    return;
  }
  const at = cellFromEvent(e);
  if (!at) return;
  e.preventDefault();
  cancelLongPress();
  openContext(at, e.clientX, e.clientY);
};

const menuItems = computed(() => {
  if (!popup.value) return [];
  return popup.value.type === 'context' ? contextItems() : columnMenuItems(popupColumn.value);
});
const contextItems = () => {
  const writable = selectedCells().some(({ col, node }) => isEditable(col, node));
  return [
    { label: '剪下', icon: 'mdi-content-cut', keys: `${MOD}X`, disabled: !writable, run: async () => { await copyByMenu(); clearCells(); } },
    { label: '複製', icon: 'mdi-content-copy', keys: `${MOD}C`, run: () => copyByMenu() },
    { label: '複製（含欄名）', icon: 'mdi-table-headers-eye', run: () => copyByMenu(true) },
    { label: '貼上', icon: 'mdi-content-paste', keys: `${MOD}V`, disabled: !writable, run: pasteByMenu },
    { label: '清除內容', icon: 'mdi-eraser', keys: 'Delete', disabled: !writable, run: clearCells },
    null,
    { label: '匯出 Excel', icon: 'mdi-microsoft-excel', run: () => exportRows('xlsx') },
    { label: '匯出 CSV', icon: 'mdi-file-delimited-outline', run: () => exportRows('csv') },
  ];
};
const columnMenuItems = (col) => {
  if (!col) return [];
  const s = colState.value.find(x => x.colId === col.colId);
  const dir = sortInfo.value.get(col.colId)?.dir;
  const { anchor } = popup.value;
  const src = 'columnMenu';
  return [
    { label: '遞增排序', icon: 'mdi-sort-ascending', disabled: dir === 'asc', run: () => setSort(col.colId, 'asc') },
    { label: '遞減排序', icon: 'mdi-sort-descending', disabled: dir === 'desc', run: () => setSort(col.colId, 'desc') },
    ...(dir ? [{ label: '取消排序', icon: 'mdi-sort-variant-remove', run: () => setSort(col.colId, null, true) }] : []),
    ...(col.filterKind ? [{ label: '篩選…', icon: 'mdi-filter-variant', run: () => openPopup('filter', col.colId, anchor) }] : []),
    null,
    ...(s?.pinned !== 'left' ? [{ label: '凍結在左側', icon: 'mdi-pin-outline', run: () => setColumnPinned(col.colId, 'left', src) }] : []),
    ...(s?.pinned !== 'right' ? [{ label: '凍結在右側', icon: 'mdi-pin-outline', run: () => setColumnPinned(col.colId, 'right', src) }] : []),
    ...(s?.pinned ? [{ label: '取消凍結', icon: 'mdi-pin-off-outline', run: () => setColumnPinned(col.colId, null, src) }] : []),
    null,
    { label: '自動調整此欄寬度', icon: 'mdi-arrow-expand-horizontal', run: () => autosizeColumns([col.colId]) },
    { label: '自動調整所有欄寬度', icon: 'mdi-table-column-width', run: () => autosizeColumns(layout.value.all.map(c => c.colId)) },
    null,
    { label: '隱藏此欄', icon: 'mdi-eye-off-outline', disabled: isLocked(col.colId), run: () => setColumnsVisible([col.colId], false, src) },
    ...(narrow.value || !props.sidePanel ? [] : [{ label: '選擇欄位', icon: 'mdi-view-column-outline', run: () => { panel.value = 'columns'; } }]),
    { label: '重設欄位', icon: 'mdi-restore', run: () => resetColumns(src) },
  ];
};
const runMenu = (item) => {
  const opened = popup.value;
  item.run();
  if (popup.value === opened) closePopup(true);
};

// ───────────── 匯出（目前篩選、排序後的列與顯示的欄位） ─────────────
async function exportRows(kind) {
  const cols = layout.value.all.map(c => c.col);
  const cellOf = (col, node) => {
    if (col.kind === 'switch') return readValue(col, node, env) === true;
    const v = readValue(col, node, env);
    return kind === 'xlsx' && typeof v === 'number' ? v : displayText(col, node, env, v);
  };
  const table = [cols.map(c => c.label), ...displayed.value.map(node => cols.map(c => cellOf(c, node)))];
  const name = `${props.exportName.replace(/[\\/:*?"<>|]/g, '_')}.${kind}`;
  try {
    if (kind === 'csv') {
      const text = toCsv(table.map(r => r.map(v => (typeof v === 'boolean' ? String(v).toUpperCase() : v))));
      download(new Blob([`\uFEFF${text}`], { type: 'text/csv;charset=utf-8' }), name);
      return;
    }
    const mod = await import('xlsx-js-style');
    const XLSX = mod.utils ? mod : mod.default;
    const sheet = XLSX.utils.aoa_to_sheet(table);
    sheet['!cols'] = layout.value.all.map(c => ({ wch: Math.max(8, Math.round(c.w / 8)) }));
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, '工作表1');
    XLSX.writeFile(book, name);
  } catch (err) {
    console.error('匯出失敗:', err);
    emit('notice', `匯出失敗：${err.message || err}`);
  }
}
const download = (blob, name) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
};

// ───────────── 滑過提示：欄位說明，或被切掉的完整內容 ─────────────
const tip = shallowRef(null);
let tipTimer = null;
let tipCell = null;
const hideTip = () => {
  clearTimeout(tipTimer);
  tipCell = null;
  if (tip.value) tip.value = null;
};
const onPointerOver = (e) => {
  if (e.pointerType === 'touch' || stopDrag || editing.value) return;
  const el = e.target.closest?.('.mg-cell');
  if (el === tipCell) return;
  hideTip();
  if (!el) return;
  tipCell = el;
  tipTimer = setTimeout(() => {
    const at = el.isConnected ? cellFromEvent({ target: el }) : null;
    if (!at) return;
    const node = nodeAt(at.r);
    const col = colAt(at.c);
    const value = readValue(col, node, env);
    const own = col.def.tooltipValueGetter?.(cellParams(col, node, env, { value }));
    const cut = !col.def.cellRenderer && el.scrollWidth > el.clientWidth ? displayText(col, node, env, value) : '';
    const text = own || cut;
    if (!text) return;
    const r = el.getBoundingClientRect();
    const below = r.bottom + 120 < window.innerHeight;
    tip.value = {
      text,
      style: {
        left: `${Math.max(8, Math.min(r.left, window.innerWidth - 340))}px`,
        ...(below ? { top: `${r.bottom + 4}px` } : { bottom: `${window.innerHeight - r.top + 4}px` }),
      },
    };
  }, 450);
};

// ───────────── 對外介面 ─────────────
const api = markRaw({
  isDestroyed: () => destroyed,
  getColumn: (key) => resolveCol(key) || null,
  getColumns: () => columns.value,
  getAllDisplayedColumns: () => layout.value.all.map(c => c.col),
  getColumnState: () => {
    const widths = new Map(layout.value.all.map(c => [c.colId, c.w]));
    return colState.value.map(s => ({ colId: s.colId, hide: s.hide, pinned: s.pinned, width: s.width ?? widths.get(s.colId) ?? null }));
  },
  applyColumnState: ({ state = [], applyOrder = false } = {}) => { colState.value = applyState(colState.value, state, applyOrder); },
  resetColumnState: () => { colState.value = defaultState(columns.value); },
  getFilterModel: () => ({ ...filterModel.value }),
  setFilterModel,
  isAnyFilterPresent: () => Object.keys(filterModel.value).length > 0,
  describeFilter,
  getSortModel: () => sortModel.value.map(s => ({ ...s })),
  setSortModel: (list) => { sortModel.value = (list || []).map(s => ({ colId: s.colId, dir: s.dir })); },
  getDisplayedRowCount: () => displayed.value.length,
  getDisplayedRowAtIndex: (i) => displayed.value[i],
  forEachNode: (fn) => nodes.value.forEach(fn),
  forEachNodeAfterFilterAndSort: (fn) => displayed.value.forEach(fn),
  getRowNode: (id) => nodeMap.get(String(id)),
  getCellValue: ({ rowNode, colKey }) => env.getValue(colKey, rowNode),
  refreshCells: () => { tick.value += 1; },
  ensureColumnVisible: (key) => {
    const c = layout.value.indexOf.get(resolveCol(key)?.colId);
    if (c === undefined) return;
    const cell = layout.value.all[c];
    if (!cell.pin) viewEl.value.scrollLeft = cell.x;
    updateWindow();
  },
  ensureIndexVisible: (r) => { ensureVisible(r, focus.value?.c ?? 0); },
  getFocusedCell: () => (focus.value ? { rowIndex: focus.value.r, column: colAt(focus.value.c) } : null),
  setFocusedCell: (r, key) => {
    const c = layout.value.indexOf.get(resolveCol(key)?.colId);
    if (c !== undefined && nodeAt(r)) moveTo(r, c);
  },
  getCellRanges: () => ranges.value.map(({ r0, r1, c0, c1 }) => ({ r0, r1, c0, c1 })),
  isEditing: () => !!editing.value,
  stopEditing: (cancel = false) => stopEditing({ cancel }),
  focus: focusGrid,
  autoSizeColumns: autosizeColumns,
  exportData: exportRows,
  addEventListener: (type, fn) => {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
  },
  removeEventListener: (type, fn) => { listeners.get(type)?.delete(fn); },
});
env.api = api;

provide('macGrid', {
  api, env, colById, columnItems, filterModel, setColumnFilter, filterOptions, filterKeys, describeFilter,
  setColumnsVisible, moveColumnTo, isLocked,
});

colState.value = mergeState(columns.value, []).state;
watch(() => props.rowData, loadRows, { immediate: true });

let observer = null;
const measure = () => {
  const el = viewEl.value;
  if (!el || !el.clientWidth) return; // 切到其他工作表（隱藏中）時保留原本的尺寸
  viewW.value = el.clientWidth;
  viewH.value = el.clientHeight;
  narrow.value = rootEl.value.clientWidth < 600;
  updateWindow();
  placeBox();
};
let measureFrame = 0;
onMounted(() => {
  measure();
  observer = new ResizeObserver(() => { cancelAnimationFrame(measureFrame); measureFrame = requestAnimationFrame(measure); }); // 同一輪改版面會被瀏覽器警告
  observer.observe(viewEl.value);
  document.addEventListener('pointerdown', onDocumentPointerDown, true);
  resetInput();
  ready = true;
  emit('grid-ready', { type: 'gridReady', api });
  nextTick(() => { if (!destroyed) fire('modelUpdated'); });
});
onBeforeUnmount(() => {
  cancelAnimationFrame(measureFrame);
  emit('grid-pre-destroyed', { type: 'gridPreDestroyed', api });
  destroyed = true;
  observer?.disconnect();
  stopDrag?.({ type: 'pointercancel' });
  cancelLongPress();
  hideTip();
  clearTimeout(flashTimer);
  document.removeEventListener('pointerdown', onDocumentPointerDown, true);
});

defineExpose({ api });
</script>

<style>
/* 列與表頭是子元件，樣式以 .mg 為範圍，不用 scoped */
.mg {
  --mg-pad: 10px;
  --mg-line: rgba(0, 0, 0, 0.07);
  --mg-accent: #0071e3;
  display: flex;
  height: 100%;
  overflow: hidden;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.18);
  color: #1d1d1f;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang TC", "Noto Sans TC", sans-serif;
  font-size: 13px;
}
.mg-main { position: relative; flex: 1; min-width: 0; }
.mg-view { width: 100%; height: 100%; overflow: auto; overscroll-behavior-x: contain; -webkit-overflow-scrolling: touch; }
.mg-canvas { position: relative; }

/* 表頭 */
.mg-head { position: sticky; top: 0; z-index: 3; display: flex; background: #f5f5f7; box-shadow: inset 0 -1px 0 rgba(0, 0, 0, 0.1); }
.mg-group { position: relative; flex: none; height: 100%; }
.mg-group.is-left, .mg-group.is-right { position: sticky; z-index: 2; }
.mg-group.is-left { left: 0; box-shadow: 1px 0 0 rgba(0, 0, 0, 0.14); }
.mg-group.is-right { right: 0; margin-left: auto; box-shadow: -1px 0 0 rgba(0, 0, 0, 0.14); }
.mg-head .mg-group.is-left, .mg-head .mg-group.is-right { background: #f5f5f7; }
.mg-hcell { position: absolute; top: 0; height: 100%; box-sizing: border-box; background: #f5f5f7; box-shadow: inset 0 -1px 0 rgba(0, 0, 0, 0.1); }
/* 欄群組：群組名稱在上層；沒有群組的欄位欄名佔兩層 */
.mg-hcell.is-grouped { top: var(--mg-group-h); height: calc(100% - var(--mg-group-h)); }
.mg-hcell.is-tall { --mg-label-h: var(--mg-tall-h); }
.mg-band { position: absolute; top: 0; display: flex; align-items: center; height: var(--mg-group-h); box-sizing: border-box; box-shadow: inset 0 -1px 0 rgba(0, 0, 0, 0.1); color: #3a3a3c; font-size: 12.5px; font-weight: 600; cursor: grab; user-select: none; -webkit-user-select: none; }
.mg-band::after { content: ''; position: absolute; top: 7px; right: 0; bottom: 7px; width: 1px; background: rgba(0, 0, 0, 0.16); }
/* 捲動時群組名稱留在看得到的範圍 */
.mg-band > span { position: sticky; flex: none; margin-left: var(--mg-pad); padding-right: 6px; white-space: nowrap; }
.mg-hlabel {
  display: flex;
  align-items: center;
  gap: 4px;
  height: var(--mg-label-h);
  padding: 0 4px 0 var(--mg-pad);
  color: #3a3a3c;
  font-size: 12.5px;
  font-weight: 600;
  line-height: 1.25;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
}
.mg-hcell.no-menu .mg-hlabel { padding-right: var(--mg-pad); }
.mg-htext { min-width: 0; overflow-wrap: anywhere; }
.mg-hcell.is-right .mg-hlabel { justify-content: flex-end; text-align: right; }
.mg-hcell.is-custom .mg-hlabel { cursor: default; }
.mg-hcell.is-custom .mg-hlabel > :first-child { flex: 1; min-width: 0; }
.mg-hcell.is-custom .mg-hlabel .d-flex.flex-column { gap: 1px; line-height: 1.2; }
.mg-hcell.is-custom .mg-hlabel .mt-n2 { height: 20px; margin-top: 0 !important; }
.mg-hcell.is-custom .mg-hlabel .v-switch { transform: scale(0.8); transform-origin: left center; }
.mg-hcell.is-custom .mg-hlabel .v-switch .v-selection-control { min-height: 20px; }
.mg-hsort { display: inline-flex; flex: none; align-items: center; color: var(--mg-accent); }
.mg-hsort .v-icon { color: inherit; }
.mg-hsort b { font-size: 10px; }
.mg-hmenu {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 24px;
  margin-left: auto;
  padding: 0;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: #8e8e93;
  cursor: pointer;
}
.mg-hcell.is-right .mg-hmenu { margin-left: 0; }
.mg-hmenu:hover { background: rgba(0, 0, 0, 0.07); color: #1d1d1f; }
.mg-hmenu .v-icon { color: inherit; }
/* 只佔欄名那一列，不蓋到下方的篩選鈕 */
.mg-hresize { position: absolute; top: 0; right: -4px; z-index: 1; width: 9px; height: var(--mg-label-h); cursor: col-resize; touch-action: none; }
.mg-hresize::after { content: ''; position: absolute; top: 11px; left: 4px; width: 1px; height: calc(var(--mg-label-h) - 22px); background: rgba(0, 0, 0, 0.16); }
.mg-hresize:hover::after { top: 0; left: 3px; width: 2px; height: 100%; background: var(--mg-accent); }
.mg-group > .mg-hcell:last-child .mg-hresize { right: 0; width: 5px; }

.mg-hfilter { display: flex; align-items: center; gap: 2px; height: var(--mg-filter-h); padding: 0 4px 6px 6px; box-sizing: border-box; }
.mg-finput {
  flex: 1;
  min-width: 0;
  height: 24px;
  padding: 0 7px;
  border: 0.5px solid rgba(0, 0, 0, 0.16);
  border-radius: 6px;
  outline: none;
  background: #fff;
  color: #1d1d1f;
  font: inherit;
  font-size: 12px;
  text-align: left;
}
.mg-finput.is-button { overflow: hidden; background: rgba(255, 255, 255, 0.6); text-overflow: ellipsis; white-space: nowrap; cursor: pointer; }
.mg-finput:focus { border-color: var(--mg-accent); box-shadow: 0 0 0 2.5px rgba(0, 113, 227, 0.22); }
.mg-finput.is-invalid { border-color: #d70015; color: #d70015; }
.mg-hcell.is-filtered .mg-finput { border-color: var(--mg-accent); background: #fff; }
.mg-fbtn { display: inline-flex; flex: none; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: #8e8e93; cursor: pointer; }
.mg-fbtn:hover { background: rgba(0, 0, 0, 0.07); color: #1d1d1f; }
.mg-fbtn.is-on { color: var(--mg-accent); }
.mg-fbtn .v-icon { color: inherit; }

/* 列 */
.mg-row { position: absolute; left: 0; display: flex; background: #fff; }
.mg-row.is-odd { background: #fafafb; }
.mg-row:hover { background: #f1f6fd; }
.mg-row > .mg-group.is-left, .mg-row > .mg-group.is-right { background: inherit; }
.mg-cell {
  position: absolute;
  top: 0;
  height: 100%;
  box-sizing: border-box;
  padding: 0 var(--mg-pad);
  overflow: hidden;
  border-bottom: 1px solid var(--mg-line);
  line-height: calc(var(--mg-row-h) - 1px);
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: default;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.mg-cell.is-right { text-align: right; font-variant-numeric: tabular-nums; }
.mg-cell.is-switch { display: flex; align-items: center; justify-content: center; }
.mg-cell > .d-flex { overflow: hidden; line-height: normal; }
.mg-cell.is-sel {
  background-image: linear-gradient(rgba(0, 113, 227, 0.12), rgba(0, 113, 227, 0.12));
  box-shadow:
    inset var(--sl, 0) 0 0 var(--mg-accent), inset calc(-1 * var(--sr, 0px)) 0 0 var(--mg-accent),
    inset 0 var(--st, 0) 0 var(--mg-accent), inset 0 calc(-1 * var(--sb, 0px)) 0 var(--mg-accent);
}
.mg-cell.sel-l { --sl: 1px; }
.mg-cell.sel-r { --sr: 1px; }
.mg-cell.sel-t { --st: 1px; }
.mg-cell.sel-b { --sb: 1px; }
.mg-cell.is-focus { box-shadow: inset 0 0 0 2px var(--mg-accent); }
.is-flash .mg-cell.is-sel, .is-flash .mg-cell.is-focus { background-image: linear-gradient(rgba(0, 113, 227, 0.32), rgba(0, 113, 227, 0.32)); }
.is-dragging, .is-dragging * { cursor: grabbing !important; }

.mg-switch { position: relative; flex: none; width: 36px; height: 21px; padding: 0; border: 0; border-radius: 11px; background: #d1d1d6; cursor: pointer; transition: background-color 0.16s; }
.mg-switch::after { content: ''; position: absolute; top: 2px; left: 2px; width: 17px; height: 17px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.28); transition: transform 0.16s; }
.mg-switch.is-on { background: #34c759; }
.mg-switch.is-on::after { transform: translateX(15px); }
.mg-switch:disabled { opacity: 0.5; cursor: default; }

.mg-empty { position: absolute; top: calc(var(--mg-head-h) + 28px); left: 0; right: 0; color: #8e8e93; text-align: center; pointer-events: none; }
.mg-dropline { position: absolute; top: 0; bottom: 0; z-index: 4; width: 2px; margin-left: -1px; background: var(--mg-accent); pointer-events: none; }

/* 輸入層 */
.mg-layer { position: absolute; inset: 0; z-index: 4; overflow: hidden; overflow: clip; pointer-events: none; }
.mg-box { position: absolute; box-sizing: border-box; }
.mg-input { display: block; width: 100%; height: 100%; box-sizing: border-box; margin: 0; padding: calc((var(--mg-row-h) - 20px) / 2) var(--mg-pad); border: 0; outline: none; resize: none; overflow: hidden; background: transparent; color: inherit; font: inherit; line-height: 19px; opacity: 0; }
/* 框線畫在格子內側，貼著凍結線時才不會被裁掉 */
.mg-box.is-editing { background: #fff; outline: 2px solid var(--mg-accent); outline-offset: -2px; box-shadow: 0 4px 14px rgba(0, 0, 0, 0.16); pointer-events: auto; }
.mg-box.is-editing .mg-input { overflow-y: auto; opacity: 1; }
.mg-box.is-editing.is-right .mg-input { text-align: right; }

/* 右側面板 */
.mg-panel { flex: none; border-left: 1px solid rgba(0, 0, 0, 0.1); }
.mg-side { display: flex; flex: none; flex-direction: column; gap: 4px; width: 30px; padding: 6px 3px; box-sizing: border-box; border-left: 1px solid rgba(0, 0, 0, 0.1); background: #f5f5f7; }
.mg-sidebtn { display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 8px 0; border: 0; border-radius: 6px; background: transparent; color: #6e6e73; font: inherit; font-size: 12px; cursor: pointer; }
.mg-sidebtn span { writing-mode: vertical-rl; letter-spacing: 0.08em; }
.mg-sidebtn .v-icon { color: inherit; }
.mg-sidebtn:hover { background: rgba(0, 0, 0, 0.06); color: #1d1d1f; }
.mg-sidebtn.is-on { background: #fff; color: var(--mg-accent); box-shadow: 0 0.5px 1.5px rgba(0, 0, 0, 0.2); }

.mg-tip { position: fixed; z-index: 1995; max-width: 330px; padding: 6px 9px; border-radius: 7px; background: rgba(29, 29, 31, 0.94); color: #fff; font: 12px/1.5 -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "Noto Sans TC", sans-serif; white-space: pre-line; overflow-wrap: anywhere; pointer-events: none; }
.mg-ghost { position: fixed; z-index: 1995; padding: 6px 12px; border-radius: 7px; background: #fff; box-shadow: 0 6px 20px rgba(0, 0, 0, 0.22), 0 0 0 0.5px rgba(0, 0, 0, 0.14); color: #1d1d1f; font: 600 12.5px -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "Noto Sans TC", sans-serif; pointer-events: none; }

@media (pointer: coarse) {
  /* iOS 輸入框字級小於 16px 會在聚焦時自動放大畫面 */
  .mg-input, .mg-finput { font-size: 16px; }
  .mg-hresize { width: 13px; right: -6px; }
}
@media (hover: none) { .mg-row:hover { background: #fff; } .mg-row.is-odd:hover { background: #fafafb; } }
</style>
