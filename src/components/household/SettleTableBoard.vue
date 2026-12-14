<template>
  <div class="stb">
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
      <span class="stb-spacer"></span>
      <span v-if="summary.length" class="stb-sum">
        <template v-for="(s, i) in summary" :key="s.label">
          <span v-if="i > 0" class="stb-sum-sep">·</span>
          {{ s.label }} <b :class="{ 'is-neg': s.neg }">{{ s.value }}</b>
        </template>
      </span>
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
        :getRowId="getRowId"
        :localeText="AG_GRID_LOCALE_TW"
        :cellSelection="true"
        :stopEditingWhenCellsLoseFocus="true"
        :tooltipShowDelay="300"
        @cell-value-changed="onCellValueChanged"
      ></ag-grid-vue>
    </div>

    <!-- 貼上／填滿多格：寫入前確認 -->
    <v-dialog :model-value="confirm.show" max-width="420" persistent content-class="mac-dialog-fit" @keydown.esc="cancelConfirm">
      <v-card class="mac-sheet">
        <div class="mac-sheet-section stb-confirm">
          <v-icon size="20" :color="confirm.mode === 'clear' ? '#d62d20' : '#0071e3'">{{ confirm.mode === 'clear' ? 'mdi-eraser' : 'mdi-pencil-outline' }}</v-icon>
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
          >{{ confirm.saving ? '處理中…' : (confirm.mode === 'clear' ? '清空' : '修改') }}</button>
        </div>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
/**
 * 交屋結算的表格看板（利息補貼、稅金補貼共用）
 * 列＝戶別；可編輯欄直接寫回戶別資料（households），寫入後由總表的即時監聽帶回新值重算。
 * 一次改多格（貼上、填滿）先確認；單格直接寫入。
 */
import { computed, reactive, ref, shallowRef } from 'vue';
import { useDisplay } from 'vuetify';
import { AgGridVue } from 'ag-grid-vue3';
import { themeQuartz } from 'ag-grid-community';
import { Timestamp } from 'firebase/firestore';
import { batchUpdateHouseholds } from '@/api';
import { AG_GRID_LOCALE_TW } from '@/utils/agGridLocale';
import { buildHouseholdUpdates, summarizeCellChanges, writeInChunks } from '@/utils/householdGridEdits';

const props = defineProps({
  rows: { type: Array, default: () => [] }, // [{ _docId, unitId, _name, ... }]
  columnDefs: { type: Array, required: true },
  // [{ key, label, test(row) }]；第一個為預設
  filterDefs: { type: Array, default: () => [] },
  summary: { type: Array, default: () => [] }, // [{ label, value, neg }]
  // 欄位 → 要寫入的戶別欄位（可為 Firestore dot path）；回傳空字串＝不寫入
  writeKey: { type: Function, default: (colDef) => colDef.field || colDef.colId },
  dateFields: { type: Array, default: () => ['handoverDate', 'appropriationDate'] },
});
const emit = defineEmits(['notify']);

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

// 手機只固定戶號，其餘欄位才有空間左右捲動
const { xs } = useDisplay();
const gridColumnDefs = computed(() => (xs.value
  ? props.columnDefs.map(c => (c.pinned && c.field !== 'unitId' ? { ...c, pinned: null } : c))
  : props.columnDefs));

const defaultColDef = {
  sortable: true,
  resizable: true,
  suppressHeaderMenuButton: true,
  minWidth: 70,
};

const getRowId = (p) => p.data._docId;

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

// ───── 編輯寫入 ─────
let queue = [];
let flushTimer = null;
const confirm = reactive({ show: false, saving: false, message: '', mode: 'edit', columns: [], changes: [] });

const readPath = (obj, path) => String(path).split('.').reduce((cur, k) => (cur == null ? undefined : cur[k]), obj) ?? null;

const onCellValueChanged = (e) => {
  if (e.source === 'settleRestore') return;
  const field = props.writeKey(e.colDef, e.data);
  if (!field) return;
  if (Object.is(e.oldValue, e.newValue)) return;
  queue.push({
    docId: e.data._docId,
    unitId: e.data.unitId,
    colId: e.column.getColId(),
    headerName: e.colDef.headerName,
    field,
    oldValue: e.oldValue,
    newValue: e.newValue,
    // 寫入的值以列資料為準（valueSetter 可能把顯示用的選項轉成存放值，例如「依建案設定」→ 空白）
    value: readPath(e.data, field),
  });
  // 貼上／填滿會連續觸發多格，收集完再一起處理
  clearTimeout(flushTimer);
  flushTimer = setTimeout(flush, 30);
};

const flush = () => {
  const changes = queue;
  queue = [];
  if (changes.length === 0) return;
  if (changes.length === 1) {
    save(changes);
    return;
  }
  const s = summarizeCellChanges(changes);
  Object.assign(confirm, { show: true, saving: false, message: s.message, mode: s.mode, columns: s.columns, changes });
};

const restore = () => { version.value += 1; };

const save = async (changes) => {
  const { updates, skipped, written } = buildHouseholdUpdates(changes, {
    toTimestamp: (d) => Timestamp.fromDate(d),
    dateFields: props.dateFields,
  });
  try {
    await writeInChunks(updates, batchUpdateHouseholds);
  } catch (err) {
    console.error('交屋結算寫入失敗:', err);
    restore();
    emit('notify', `更新失敗：${err.message || err}`, 'error');
    return;
  }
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
  confirm.changes = [];
  restore();
};
const acceptConfirm = async () => {
  if (confirm.saving) return;
  confirm.saving = true;
  try {
    await save(confirm.changes);
  } finally {
    confirm.show = false;
    confirm.saving = false;
    confirm.changes = [];
  }
};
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
.stb-search { flex: 0 1 220px; min-width: 160px; }
.stb-seg-count {
  margin-left: 4px;
  color: #6e6e73;
  font-size: 11.5px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}
.stb-spacer { flex: 1 1 auto; }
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
  .stb-search { flex: 1 1 140px; min-width: 0; }
  .stb-sum { order: 10; width: 100%; white-space: normal; }
  .stb-grid { height: calc(100vh - 300px); }
}
</style>

<!-- 表格內容（AG Grid 掛載的格子不吃 scoped 樣式） -->
<style>
.stb .ag-cell.stb-num { text-align: right; font-variant-numeric: tabular-nums; }
.stb .ag-cell.stb-strong { font-weight: 600; }
.stb .ag-cell.stb-neg { color: #d70015; }
.stb .ag-cell.stb-muted { color: #8e8e93; }
.stb .ag-cell.stb-derived { color: #8e8e93; font-style: italic; }
.stb .ag-cell.stb-warn { color: #b25000; font-size: 12px; }
.stb .ag-cell.stb-edit { background: rgba(0, 113, 227, 0.035); }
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
