<template>
  <div ref="rootEl" class="stb">
    <div class="stb-toolbar">
      <v-text-field
        v-model="search"
        class="mac-vfield mac-vfield--search stb-search"
        variant="solo" flat density="compact" hide-details clearable
        prepend-inner-icon="mdi-magnify"
        placeholder="戶號或買方"
      ></v-text-field>
      <div class="mac-form-seg stb-filter" role="tablist" aria-label="篩選">
        <button
          v-for="f in filters"
          :key="f.key"
          type="button"
          role="tab"
          class="mac-form-seg-btn"
          :class="{ 'is-active': filter === f.key }"
          :aria-selected="filter === f.key"
          @click="filter = f.key"
        >{{ f.label }}<span class="stb-seg-count">{{ f.count }}</span></button>
      </div>
      <slot name="view"></slot>
      <button v-if="columnFilter.active" type="button" class="mac-btn stb-clear" title="清除欄位篩選" @click="clearColumnFilters">
        <v-icon size="15">mdi-filter-remove-outline</v-icon>{{ columnFilter.count }}／{{ viewRows.length }}
      </button>
      <span class="stb-spacer"></span>
      <span v-if="summary.length" class="stb-sum">
        <template v-for="(s, i) in summary" :key="s.label">
          <span v-if="i > 0" class="stb-sum-sep">·</span>
          {{ s.label }} <b :class="{ 'is-neg': s.neg }">{{ s.value }}</b>
        </template>
      </span>
      <button type="button" class="mac-btn" :disabled="!canUndo" title="還原上一步（⌘Z／Ctrl+Z）" aria-label="還原上一步" @click="undoLastStep">
        <v-icon size="16">mdi-undo</v-icon>
      </button>
      <button v-if="prefsKey" type="button" class="mac-btn" :disabled="!gridReady" title="欄位" aria-label="欄位" @click="openColumns">
        <v-icon size="16">mdi-view-column-outline</v-icon><span class="mac-hide-xs">欄位</span>
      </button>
      <slot name="actions"></slot>
    </div>

    <slot v-if="$slots.empty" name="empty"></slot>
    <div v-else class="stb-grid">
      <ag-grid-vue
        style="width: 100%; height: 100%;"
        :theme="gridTheme"
        :columnDefs="gridColumnDefs"
        :rowData="viewRows"
        :defaultColDef="defaultColDef"
        :maintainColumnOrder="true"
        :floatingFiltersHeight="34"
        :getRowId="getRowId"
        :localeText="AG_GRID_LOCALE_TW"
        :cellSelection="true"
        :stopEditingWhenCellsLoseFocus="true"
        :tooltipShowDelay="300"
        @grid-ready="onGridReady"
        @grid-pre-destroyed="gridReady = false"
        @cell-value-changed="onCellValueChanged"
        @cell-clicked="onCellClicked"
        @model-updated="updateFilterState"
        @filter-changed="updateFilterState"
        @column-moved="columnPrefs.onLayoutChanged"
        @column-visible="columnPrefs.onLayoutChanged"
        @column-pinned="columnPrefs.onLayoutChanged"
        @column-resized="columnPrefs.onLayoutChanged"
        @new-columns-loaded="columnPrefs.apply"
      ></ag-grid-vue>
    </div>

    <ColumnPrefsDialog
      v-if="columnsMounted"
      v-model="columnPrefs.isOpen.value"
      :items="columnPrefs.items.value"
      @change="columnPrefs.applyItems"
      @reset="columnPrefs.reset"
    />

    <!-- 貼上／清除／還原多格：寫入前確認 -->
    <v-dialog :model-value="confirm.show" max-width="420" persistent content-class="mac-dialog-fit" @keydown.esc="cancelConfirm">
      <v-card class="mac-sheet">
        <div class="mac-sheet-section stb-confirm">
          <v-icon size="20" :color="confirm.mode === 'clear' ? '#d62d20' : '#0071e3'">{{ CONFIRM_ICON[confirm.mode] }}</v-icon>
          <div class="stb-confirm-msg">{{ confirm.message }}</div>
        </div>
        <ul v-if="confirm.columns.length > 1" class="stb-confirm-cols">
          <li v-for="col in confirm.columns" :key="col.colId">
            <span>{{ col.headerName }}</span><span class="stb-confirm-count">{{ col.count }} 筆</span>
          </li>
        </ul>
        <div class="mac-sheet-foot">
          <span class="mac-spacer"></span>
          <button type="button" class="mac-btn" :disabled="confirm.saving" @click="cancelConfirm">取消</button>
          <button
            type="button"
            class="mac-btn"
            :class="confirm.mode === 'clear' ? 'mac-btn--danger-fill' : 'mac-btn--primary'"
            :disabled="confirm.saving"
            @click="acceptConfirm"
          >{{ confirm.saving ? '處理中…' : CONFIRM_OK[confirm.mode] }}</button>
        </div>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
/**
 * 交屋結算的表格（面積找補、利息補貼、稅金補貼共用）
 * 列＝戶別；可編輯欄直接寫回戶別資料（households），寫入後由總表的即時監聽帶回新值重算，總表與其他分頁同步更新。
 * 一次改多格（貼上、清除）先確認；單格直接寫入。每張表各自記錄還原（最多 20 步，只存在記憶體）。
 */
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { AgGridVue } from 'ag-grid-vue3';
import { themeQuartz } from 'ag-grid-community';
import { Timestamp, deleteField } from 'firebase/firestore';
import { batchUpdateHouseholds } from '@/api';
import { AG_GRID_LOCALE_TW } from '@/utils/agGridLocale';
import { columnKey } from '@/utils/householdColumnAccess';
import {
  buildHouseholdUpdates, buildUndoUpdates, FIELD_MISSING, isEmptyEditValue, pushUndoStep, readStoredField,
  sameStoredValue, splitUndoCells, summarizeCellChanges, summarizeUndoCells, writeInChunks,
} from '@/utils/householdGridEdits';
import { useBoardColumnPrefs } from './useBoardColumnPrefs';

const ColumnPrefsDialog = defineAsyncComponent(() => import('./ColumnPrefsDialog.vue'));

const props = defineProps({
  rows: { type: Array, default: () => [] }, // [{ _docId, unitId, _name, ... }]
  columnDefs: { type: Array, required: true },
  // [{ key, label, test(row) }]；第一個為預設
  filterDefs: { type: Array, default: () => [] },
  summary: { type: Array, default: () => [] }, // [{ label, value, neg }]
  // 欄位 → 要寫入的戶別欄位（可為 Firestore dot path）；回傳空字串＝不寫入
  writeKey: { type: Function, default: (colDef) => colDef.field || colDef.colId },
  dateFields: { type: Array, default: () => ['handoverDate', 'appropriationDate'] },
  prefsKey: { type: String, default: '' }, // 個人欄位偏好的儲存 key；空白＝不提供「欄位」
});
// unit-click：點戶號（戶號欄要用 unitCols({ link: true })）
const emit = defineEmits(['notify', 'unit-click']);

const CONFIRM_ICON = { edit: 'mdi-pencil-outline', clear: 'mdi-eraser', undo: 'mdi-undo' };
const CONFIRM_OK = { edit: '修改', clear: '清空', undo: '還原' };

const gridTheme = themeQuartz.withParams({
  fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang TC", "Noto Sans TC", sans-serif',
  fontSize: 13,
  headerFontSize: 12,
  headerFontWeight: 600,
  headerTextColor: '#6e6e73',
  headerBackgroundColor: '#f5f5f7',
  rowHeight: 34,
  headerHeight: 34,
  accentColor: '#0071e3',
  borderColor: 'rgba(0, 0, 0, 0.08)',
  wrapperBorderRadius: 12,
  spacing: 6,
});

const defaultColDef = {
  sortable: true,
  resizable: true,
  filter: true,
  floatingFilter: true,
  suppressHeaderMenuButton: true,
  minWidth: 70,
};

// ───── 欄位 ─────
const { xs } = useDisplay();
// 凍結與欄寬用 initial*：欄位定義重算時不會蓋掉使用者調整的；手機只固定戶號，其餘欄位才有空間左右捲動
const defaultPinned = (def) => (xs.value && def.field !== 'unitId' ? null : (def.pinned || null));
const toInitial = (def) => {
  if (def.children) return { ...def, children: def.children.map(toInitial) };
  const { pinned, width, ...rest } = def;
  return { ...rest, initialPinned: pinned || null, initialWidth: width };
};
const gridColumnDefs = computed(() => props.columnDefs.map(toInitial));
// 攤平欄群組；子欄名稱前加群組名稱（地價稅稅額、權狀主建物）
const flatColumns = computed(() => {
  const out = [];
  const walk = (defs, group) => {
    for (const def of defs) {
      if (def.children) walk(def.children, (def.headerName || '').replace(/\(.*\)$/, ''));
      else out.push({ key: columnKey(def), label: `${group}${def.headerName}`, defaultPinned: defaultPinned(def), defaultWidth: def.width });
    }
  };
  walk(props.columnDefs, '');
  return out;
});
const columnLabel = (colId) => flatColumns.value.find(c => c.key === colId)?.label || colId;

let gridApi = null;
const gridReady = ref(false);
const columnPrefs = useBoardColumnPrefs({ storageKey: () => props.prefsKey, columns: () => flatColumns.value });
const onGridReady = (e) => {
  gridApi = e.api;
  gridReady.value = true;
  columnPrefs.onGridReady(e.api);
};
watch(xs, () => columnPrefs.apply());
const columnsMounted = ref(false);
const openColumns = () => {
  columnsMounted.value = true;
  columnPrefs.open();
};

const getRowId = (p) => p.data._docId;
const onCellClicked = (e) => {
  if (e.column.getColId() === 'unitId') emit('unit-click', e.data._docId);
};

// ───── 搜尋與篩選 ─────
const search = ref('');
const filter = ref(props.filterDefs[0]?.key || 'all');
const searchText = computed(() => String(search.value || '').trim().toLowerCase());
const filters = computed(() => props.filterDefs.map(f => ({
  ...f,
  count: props.rows.filter(r => f.test(r)).length,
})));
// 取消多格修改時換成新物件，讓表格還原成資料庫的值
const version = shallowRef(0);
const viewRows = computed(() => {
  // eslint-disable-next-line no-unused-expressions
  version.value;
  const f = props.filterDefs.find(x => x.key === filter.value);
  const q = searchText.value;
  return props.rows
    .filter(r => !f || f.test(r))
    .filter(r => !q || String(r.unitId).toLowerCase().includes(q) || String(r._name || '').toLowerCase().includes(q))
    .map(r => ({ ...r }));
});
// 表頭下方的欄位篩選
const columnFilter = reactive({ active: false, count: 0 });
const updateFilterState = (e) => {
  columnFilter.active = e.api.isAnyFilterPresent();
  columnFilter.count = e.api.getDisplayedRowCount();
};
const clearColumnFilters = () => gridApi?.setFilterModel(null);

// ───── 編輯寫入 ─────
let queue = [];
let flushTimer = null;
const confirm = reactive({ show: false, saving: false, message: '', mode: 'edit', columns: [], run: null });
const rowsById = computed(() => new Map(props.rows.map(r => [r._docId, r])));

const readPath = (obj, path) => {
  const v = readStoredField(obj, path);
  return v === FIELD_MISSING ? null : v;
};
const isEmpty = (v) => v === FIELD_MISSING || isEmptyEditValue(v);

const onCellValueChanged = (e) => {
  const field = props.writeKey(e.colDef, e.data);
  if (!field) return;
  const colId = e.column.getColId();
  queue.push({
    docId: e.data._docId,
    unitId: e.data.unitId,
    colId,
    headerName: columnLabel(colId),
    field,
    // 以列資料為準：顯示計算結果的欄（交屋日、基準、方向）事件帶的新舊值可能相同
    value: readPath(e.data, field),
  });
  // 貼上／清除會連續觸發多格，收集完再一起處理
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, 30);
};

const flush = () => {
  const byCell = new Map(queue.map(c => [`${c.docId}\u0000${c.colId}`, c]));
  queue = [];
  // 和資料庫目前的值相同就不寫
  const changes = [...byCell.values()].filter((c) => {
    const stored = readStoredField(rowsById.value.get(c.docId), c.field);
    return !(isEmpty(stored) && isEmpty(c.value)) && !sameStoredValue(stored, c.value);
  });
  if (changes.length === 0) return;
  if (changes.length === 1) {
    save(changes);
    return;
  }
  ask(summarizeCellChanges(changes), () => save(changes));
};
const ask = (summary, run) => Object.assign(confirm, { show: true, saving: false, message: summary.message, mode: summary.mode, columns: summary.columns, run });

const restore = () => { version.value += 1; };

const save = async (changes) => {
  const { updates, skipped, written } = buildHouseholdUpdates(changes, {
    toTimestamp: (d) => Timestamp.fromDate(d),
    dateFields: props.dateFields,
  });
  const undoCells = written.map(c => ({
    docId: c.docId, field: c.field, colId: c.colId, headerName: c.headerName, unitId: c.unitId,
    before: readStoredField(rowsById.value.get(c.docId), c.field),
    after: c.after,
  }));
  writing.value += 1;
  try {
    await writeInChunks(updates, batchUpdateHouseholds);
  } catch (err) {
    console.error('交屋結算寫入失敗:', err);
    restore();
    emit('notify', `更新失敗：${err.message || err}`, 'error');
    return;
  } finally {
    writing.value -= 1;
  }
  if (undoCells.length > 0) undoStack.value = pushUndoStep(undoStack.value, { cells: undoCells });
  if (skipped.length) restore();
  if (written.length === 1 && skipped.length === 0) {
    emit('notify', `已更新 ${written[0].unitId} 的${written[0].headerName}`, 'success');
  } else if (skipped.length === 0) {
    emit('notify', `已更新 ${written.length} 格`, 'success');
  } else {
    emit('notify', `已更新 ${written.length} 格，略過 ${skipped.length} 格無效日期`, 'warning');
  }
};

const cancelConfirm = () => {
  if (confirm.saving) return;
  confirm.show = false;
  confirm.run = null;
  restore();
};
const acceptConfirm = async () => {
  if (confirm.saving) return;
  confirm.saving = true;
  try {
    await confirm.run?.();
  } finally {
    confirm.show = false;
    confirm.saving = false;
    confirm.run = null;
  }
};

// ───── 還原上一步 ─────
const undoStack = shallowRef([]); // [{ cells: [{ docId, field, colId, headerName, unitId, before, after }] }]
const writing = ref(0); // 寫入中還沒記進堆疊，先停用還原
const canUndo = computed(() => undoStack.value.length > 0 && writing.value === 0 && !confirm.show);
const dropStep = (step) => { undoStack.value = undoStack.value.filter(s => s !== step); };

const undoLastStep = () => {
  if (!canUndo.value) return;
  const step = undoStack.value[undoStack.value.length - 1];
  const { restorable } = splitUndoCells(step.cells, rowsById.value);
  if (restorable.length > 1) ask(summarizeUndoCells(restorable), () => applyUndo(step));
  else applyUndo(step);
};
const applyUndo = async (step) => {
  // 目前的值已不是當初寫入的（別人或總表改過）就不還原該格
  const { restorable, changed } = splitUndoCells(step.cells, rowsById.value);
  if (restorable.length === 0) {
    dropStep(step);
    emit('notify', '資料已被修改，無法還原', 'warning');
    return;
  }
  writing.value += 1;
  try {
    await writeInChunks(
      buildUndoUpdates(restorable, { toTimestamp: (d) => Timestamp.fromDate(d), deleteValue: deleteField() }),
      batchUpdateHouseholds,
    );
  } catch (err) {
    console.error('交屋結算還原失敗:', err);
    emit('notify', `還原失敗：${err.message || err}`, 'error');
    return;
  } finally {
    writing.value -= 1;
  }
  dropStep(step);
  if (changed.length > 0) emit('notify', `已還原 ${restorable.length} 格，略過 ${changed.length} 格已被修改`, 'warning');
  else if (restorable.length === 1) emit('notify', `已還原 ${restorable[0].unitId} 的${restorable[0].headerName}`, 'success');
  else emit('notify', `已還原 ${restorable.length} 格`, 'success');
};

// ⌘Z／Ctrl+Z：這張表正在畫面上、沒有對話框、焦點不在輸入框時
const rootEl = ref(null);
const onKeydown = (e) => {
  if (e.isComposing || e.shiftKey || e.altKey || !(e.ctrlKey || e.metaKey) || (e.key || '').toLowerCase() !== 'z') return;
  if (!canUndo.value || !rootEl.value?.offsetParent) return;
  const t = e.target;
  if (t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
  if (document.querySelector('.v-dialog.v-overlay--active')) return;
  e.preventDefault();
  undoLastStep();
};
onMounted(() => window.addEventListener('keydown', onKeydown));
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown);
  clearTimeout(flushTimer);
});
</script>

<style scoped>
.stb {
  color: #1d1d1f;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang TC", "Noto Sans TC", sans-serif;
  font-size: 13px;
}
.stb-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 12px;
}
.stb-search { flex: 0 1 200px; min-width: 160px; }
.stb-seg-count {
  margin-left: 4px;
  color: #6e6e73;
  font-size: 11.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.stb-spacer { flex: 1 1 auto; }
.stb-clear { padding: 0 9px; color: #0071e3; font-variant-numeric: tabular-nums; }
.stb-sum { font-size: 12.5px; color: #6e6e73; white-space: nowrap; }
.stb-sum b { color: #1d1d1f; font-variant-numeric: tabular-nums; }
.stb-sum b.is-neg { color: #d70015; }
.stb-sum-sep { margin: 0 4px; }
.stb-grid { height: calc(100vh - 260px); min-height: 360px; }

.stb-confirm { display: flex; align-items: flex-start; gap: 10px; }
.stb-confirm-msg { font-size: 14px; line-height: 1.5; }
.stb-confirm-cols { margin: 0 16px 8px; padding: 0; list-style: none; font-size: 13px; }
.stb-confirm-cols li { display: flex; justify-content: space-between; padding: 4px 0; border-bottom: 0.5px solid rgba(0, 0, 0, 0.08); }
.stb-confirm-count { color: #6e6e73; font-variant-numeric: tabular-nums; }

@media (max-width: 600px) {
  .stb-toolbar { gap: 6px; }
  .stb-toolbar .mac-btn, .stb-toolbar :slotted(.mac-btn) { padding: 0 9px; }
  .stb-search { flex: 1 1 140px; min-width: 0; }
  .stb-sum { order: 10; width: 100%; white-space: normal; }
  .stb-grid { height: calc(100vh - 300px); }
}
</style>

<!-- 表格內容（AG Grid 掛載的格子不吃 scoped 樣式） -->
<style>
.stb .ag-cell.stb-num { text-align: right; font-variant-numeric: tabular-nums; }
.stb .ag-cell.stb-strong { font-weight: 600; }
.stb .ag-cell.stb-link { color: #0071e3; cursor: pointer; }
.stb .ag-cell.stb-link:hover { text-decoration: underline; }
.stb .ag-cell.stb-neg { color: #d70015; }
.stb .ag-cell.stb-muted { color: #8e8e93; }
.stb .ag-cell.stb-derived { color: #8e8e93; font-style: italic; }
.stb .ag-cell.stb-warn { color: #b25000; font-size: 12px; }
.stb .ag-cell.stb-edit { background: rgba(0, 113, 227, 0.035); }
.stb .ag-cell .v-switch { transform: scale(0.72); }
.stb .ag-header-cell.stb-right .ag-header-cell-label { justify-content: flex-end; }
.stb .stb-tag {
  display: inline-block;
  margin-left: 6px;
  padding: 0 5px;
  border-radius: 4px;
  background: rgba(0, 113, 227, 0.12);
  color: #0058b0;
  font-size: 11px;
  font-weight: 600;
  line-height: 17px;
}
</style>
