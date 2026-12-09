<template>
  <v-dialog
    :model-value="modelValue"
    max-width="1080"
    scrollable
    content-class="mac-dialog-fit"
    @update:model-value="v => { if (!v) close(); }"
  >
    <v-card class="mac-sheet sud sud-snap" :class="{ 'is-narrow': isNarrow }">
      <div class="mac-sheet-head">
        <button
          v-if="isNarrow && pane === 'detail'"
          type="button"
          class="mac-icon-btn sud-back"
          aria-label="返回清單"
          @click="pane = 'list'"
        ><v-icon size="22">mdi-chevron-left</v-icon></button>
        <v-icon v-else size="18">mdi-camera-outline</v-icon>
        <span class="sud-head-title">{{ headTitle }}</span>
        <button type="button" class="mac-sheet-close" aria-label="關閉" @click="close">
          <v-icon size="18">mdi-close</v-icon>
        </button>
      </div>

      <div class="sud-body" :class="{ 'is-narrow': isNarrow, 'show-detail': pane === 'detail' }">
        <!-- 左：快照清單 -->
        <aside class="sud-list">
          <div class="sud-list-actions">
            <button type="button" class="mac-btn mac-btn--sm" :class="{ 'is-active': mode === 'create' }" @click="startCreate">
              <v-icon size="15">mdi-camera-plus-outline</v-icon><span>建立快照</span>
            </button>
            <button type="button" class="mac-icon-btn" aria-label="重新整理" :disabled="loadingList" @click="loadList">
              <v-icon size="17">mdi-refresh</v-icon>
            </button>
          </div>
          <div v-if="loadingList && !snapshots.length" class="sud-list-empty">載入中…</div>
          <div v-else-if="!snapshots.length" class="sud-list-empty">尚無快照</div>
          <div v-else class="sud-rows">
            <div
              v-for="s in snapshots"
              :key="s.id"
              class="sud-row"
              :class="{ 'is-active': selectedId === s.id }"
              role="button"
              tabindex="0"
              @click="openSnapshot(s.id)"
              @keydown.enter="openSnapshot(s.id)"
            >
              <span class="sud-row-main">
                <span class="sud-row-line">
                  <span class="sud-row-time">{{ fmtTime(s.createdAt) }}</span>
                  <span class="mac-tag" :class="sourceMeta(s.source).cls">{{ sourceMeta(s.source).label }}</span>
                </span>
                <span v-if="describeSource(s) || s.note" class="sud-row-sub">{{ describeSource(s) || s.note }}</span>
                <span class="sud-row-sub">{{ s.createdBy?.name || '—' }} · {{ s.unitCount || 0 }} 戶・{{ s.parkingCount || 0 }} 車位</span>
              </span>
              <v-icon size="16" class="sud-row-chev">mdi-chevron-right</v-icon>
            </div>
          </div>
        </aside>

        <!-- 右：建立／檢視 -->
        <section ref="detailRef" class="sud-detail mac-form">
          <div v-if="mode === 'none'" class="sud-placeholder">
            <v-icon size="40">mdi-camera-outline</v-icon>
            <span>全案戶別與車位的價格快照</span>
          </div>

          <template v-if="mode === 'create'">
            <div class="mac-form-label">建立快照</div>
            <div class="mac-form-group">
              <label class="mac-form-row">
                <span class="mac-form-row-label">備註</span>
                <input v-model="note" type="text" maxlength="200" class="mac-form-input sud-snap-note" placeholder="選填" aria-label="備註">
              </label>
            </div>
          </template>

          <template v-if="mode === 'view'">
            <div v-if="loadingDetail && !detail" class="sud-loading">載入中…</div>
            <template v-if="snap">
              <div class="mac-form-label">快照</div>
              <div class="mac-form-group">
                <div class="mac-form-row">
                  <span class="mac-form-row-label">時間</span>
                  <span class="sud-value">{{ fmtTime(snap.createdAt, true) }}</span>
                </div>
                <div class="mac-form-row">
                  <span class="mac-form-row-label">來源</span>
                  <span class="sud-value"><span class="mac-tag" :class="sourceMeta(snap.source).cls">{{ sourceMeta(snap.source).label }}</span></span>
                </div>
                <div v-if="describeSource(snap)" class="mac-form-row">
                  <span class="mac-form-row-label">內容</span>
                  <span class="sud-value">
                    {{ describeSource(snap) }}
                    <button v-if="snap.source === 'beforeRestore' && snap.restoreOf" type="button" class="mac-link-btn" @click="openSnapshot(snap.restoreOf)">開啟</button>
                  </span>
                </div>
                <div v-if="snap.note" class="mac-form-row">
                  <span class="mac-form-row-label">備註</span>
                  <span class="sud-value">{{ snap.note }}</span>
                </div>
                <div class="mac-form-row">
                  <span class="mac-form-row-label">建立者</span>
                  <span class="sud-value">{{ snap.createdBy?.name || '—' }}</span>
                </div>
                <div class="mac-form-row">
                  <span class="mac-form-row-label">筆數</span>
                  <span class="sud-value">戶別 {{ snap.unitCount || 0 }} 戶・車位 {{ snap.parkingCount || 0 }} 個</span>
                </div>
              </div>

              <template v-if="restores.length">
                <div class="mac-form-label">還原紀錄</div>
                <div class="mac-form-group">
                  <div v-for="(r, i) in restores" :key="i" class="mac-form-row">
                    <span class="mac-form-row-main sud-snap-rec">
                      <span class="sud-snap-rec-title">{{ fmtTime(r.at, true) }} · {{ r.by?.name || '—' }}</span>
                      <span class="sud-snap-rec-sub">房屋 {{ r.unitsRestored || 0 }} 戶・車位 {{ r.parkingsRestored || 0 }} 個<template v-if="r.skippedCount">・略過 {{ r.skippedCount }} 筆</template></span>
                    </span>
                    <button v-if="r.preSnapshotId" type="button" class="mac-link-btn" @click="openSnapshot(r.preSnapshotId)">還原前快照</button>
                  </div>
                </div>
              </template>

              <div v-if="lastResult?.skippedCount" class="mac-callout mac-callout--warning sud-callout">
                <v-icon size="16">mdi-alert-outline</v-icon>
                <span>略過 {{ lastResult.skippedCount }} 筆：{{ skippedText }}</span>
              </div>

              <div class="sud-snap-bar">
                <div class="mac-form-seg" role="radiogroup" aria-label="檢視">
                  <button
                    v-for="v in VIEW_OPTIONS"
                    :key="v.value"
                    type="button"
                    role="radio"
                    class="mac-form-seg-btn"
                    :class="{ 'is-active': view === v.value }"
                    :aria-checked="view === v.value"
                    @click="view = v.value"
                  >{{ v.label }}</button>
                </div>
                <div class="mac-form-seg" role="radiogroup" aria-label="類別">
                  <button
                    v-for="k in KIND_OPTIONS"
                    :key="k.value"
                    type="button"
                    role="radio"
                    class="mac-form-seg-btn"
                    :class="{ 'is-active': kind === k.value }"
                    :aria-checked="kind === k.value"
                    @click="kind = k.value"
                  >{{ k.label }}<span class="sud-snap-seg-n">{{ kindCount(k.value) }}</span></button>
                </div>
                <span class="mac-spacer"></span>
                <button type="button" class="mac-btn mac-btn--sm" :disabled="!detail || downloading" @click="download">
                  <v-icon size="15">mdi-microsoft-excel</v-icon><span>下載 Excel</span>
                </button>
              </div>

              <div class="mac-form-label">
                {{ KIND_LABEL[kind] }}{{ view === 'diff' ? '差異' : '價格表' }}
                <span class="mac-spacer"></span>
                <span class="sud-label-stat">{{ statText }}</span>
              </div>

              <!-- 差異 -->
              <div v-if="view === 'diff'" ref="tableWrapRef" class="mac-form-group sud-table-wrap">
                <table class="sud-table sud-snap-diff">
                  <thead>
                    <tr>
                      <th class="sud-col-check">
                        <input
                          type="checkbox"
                          class="mac-check"
                          aria-label="全選"
                          :checked="headerChecked"
                          :indeterminate="headerIndeterminate"
                          :disabled="!defaultRows.length"
                          @change="toggleAll"
                        >
                      </th>
                      <th>{{ KIND_LABEL[kind] }}</th>
                      <th>欄位</th>
                      <th class="num">當時</th>
                      <th class="num">現在</th>
                      <th class="num">價差</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-if="!diffRows.length"><td colspan="6" class="sud-table-empty">與目前資料相同</td></tr>
                    <template v-for="row in diffRows" :key="row.id">
                      <tr
                        v-for="(line, i) in diffLines(row)"
                        :key="`${row.id}-${i}`"
                        :class="{ 'is-first': i === 0, 'is-picked': isSelected(row) }"
                      >
                        <td v-if="i === 0" :rowspan="diffLines(row).length" class="sud-col-check">
                          <input
                            type="checkbox"
                            class="mac-check"
                            :aria-label="`還原 ${row.id}`"
                            :checked="isSelected(row)"
                            :disabled="!isRestorable(row)"
                            @change="toggleRow(row)"
                          >
                        </td>
                        <td v-if="i === 0" :rowspan="diffLines(row).length" class="sud-snap-id">
                          <span class="sud-strong">{{ row.id }}</span>
                          <span v-if="row.newlyDealt" class="mac-tag mac-tag--orange">快照後成交</span>
                          <span v-else-if="row.change === 'removed'" class="mac-tag mac-tag--red">已刪除</span>
                          <span v-else-if="row.change === 'added'" class="mac-tag">新增</span>
                        </td>
                        <td v-if="line.note" colspan="4" class="sud-muted">{{ line.note }}</td>
                        <template v-else>
                          <td class="sud-snap-field" :class="{ 'is-view': !line.restore }">{{ fieldLabel(kind, line.key) }}</td>
                          <td class="num sud-from">{{ fmtField(kind, line.key, line.then) }}</td>
                          <td class="num sud-to">{{ fmtField(kind, line.key, line.now) }}</td>
                          <td class="num sud-delta" :class="{ 'is-minus': line.delta < 0 }">{{ fmtSigned(line.delta) }}</td>
                        </template>
                      </tr>
                    </template>
                  </tbody>
                </table>
              </div>

              <!-- 完整價格表 -->
              <div v-else ref="tableWrapRef" class="mac-form-group sud-table-wrap">
                <table class="sud-table sud-table--nowrap">
                  <thead>
                    <tr>
                      <th v-for="(c, ci) in columns" :key="c.key" :class="{ num: c.num, 'sud-col-id': ci === 0 }">{{ c.label }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-if="!fullRows.length"><td :colspan="columns.length" class="sud-table-empty">沒有資料</td></tr>
                    <tr v-for="row in fullRows" :key="row[columns[0].key]">
                      <td
                        v-for="(c, ci) in columns"
                        :key="c.key"
                        :class="{ num: c.num, 'sud-strong': ci === 0 }"
                      >{{ fmtField(kind, c.key, row[c.key]) }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
          </template>
        </section>
      </div>

      <div v-if="footVisible" class="mac-sheet-foot">
        <template v-if="confirmAction">
          <span class="sud-confirm-text">{{ confirmText }}</span>
          <span class="mac-spacer"></span>
          <button type="button" class="mac-btn" :disabled="busy" @click="confirmAction = null">返回</button>
          <button type="button" class="mac-btn mac-btn--danger-fill" :disabled="busy" @click="runConfirm">
            {{ confirmAction === 'restore' ? '確定還原' : '確定刪除' }}
          </button>
        </template>
        <template v-else>
          <button
            v-if="mode === 'view' && snap?.deletable"
            type="button"
            class="mac-btn mac-btn--danger"
            :disabled="busy"
            @click="confirmAction = 'delete'"
          >刪除快照</button>
          <span class="mac-spacer"></span>
          <template v-if="mode === 'view' && detail && view === 'diff'">
            <span class="sud-snap-picked">已選 {{ selectedText }}</span>
            <button
              type="button"
              class="mac-btn mac-btn--primary"
              :disabled="busy || loadingDetail || !selectedTotal"
              @click="confirmAction = 'restore'"
            ><v-icon size="15">mdi-backup-restore</v-icon><span>還原到快照</span></button>
          </template>
          <button v-if="mode === 'create'" type="button" class="mac-btn mac-btn--primary" :disabled="busy" @click="createSnapshot">
            建立快照
          </button>
        </template>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, nextTick, reactive, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useToast } from 'vue-toastification';
import { useUserStore } from '@/store/user';
import { scheduledUpdateApi } from '@/api';
import {
  SNAPSHOT_COLUMNS, KIND_LABEL, sourceMeta, fieldLabel, fmtField, fmtSigned, diffLines, isRestorable,
  isDefaultSelected, defaultSelection, restoreConfirmText, fullSheetRows, diffSheetRows, sheetColumnWidths,
} from '@/utils/priceSnapshotView';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  projectId: { type: String, default: '' },
  // 開啟時直接顯示的快照（排程明細的執行前／執行後快照）
  snapshotId: { type: String, default: '' },
});
// data-updated：還原後價格已寫入，請上層重新載入銷控資料
const emit = defineEmits(['update:modelValue', 'data-updated']);

const toast = useToast();
const userStore = useUserStore();
const { width } = useDisplay();
const isNarrow = computed(() => width.value < 760);

const VIEW_OPTIONS = [
  { value: 'diff', label: '差異' },
  { value: 'full', label: '價格表' },
];
const KIND_OPTIONS = [
  { value: 'household', label: '戶別' },
  { value: 'parking', label: '車位' },
];
const SKIP_PREVIEW = 12;

// ───── 時間（台灣時間） ─────
const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
function taipeiParts(ms) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  const week = WEEK[new Date(`${p.year}-${p.month}-${p.day}T12:00:00+08:00`).getUTCDay()];
  return { ...p, week };
}
function fmtTime(ms, withYear = false) {
  if (!ms) return '—';
  const p = taipeiParts(ms);
  const head = withYear ? `${p.year}/${Number(p.month)}/${Number(p.day)}` : `${Number(p.month)}/${Number(p.day)}`;
  return `${head}（${p.week}）${p.hour}:${p.minute}`;
}
function fileStamp(ms) {
  const p = taipeiParts(ms || Date.now());
  return `${p.year}${p.month}${p.day}-${p.hour}${p.minute}`;
}

// ───── 狀態 ─────
const pane = ref('list');
const mode = ref('none'); // none | create | view
const snapshots = ref([]);
const loadingList = ref(false);
const selectedId = ref('');
const detail = ref(null);
const loadingDetail = ref(false);
const view = ref('diff');
const kind = ref('household');
const selected = reactive({ household: new Set(), parking: new Set() });
const note = ref('');
const confirmAction = ref(null);
const busy = ref(false);
const downloading = ref(false);
const lastResult = ref(null);
const detailRef = ref(null);
const tableWrapRef = ref(null);

const call = (action, extra = {}) => scheduledUpdateApi({
  action, projectId: props.projectId, userKey: userStore.user?.key || '', ...extra,
});

const snap = computed(() => detail.value?.snapshot || null);
const restores = computed(() => [...(snap.value?.restores || [])].sort((a, b) => (b.at || 0) - (a.at || 0)));
const diffOf = (k) => (k === 'household' ? detail.value?.diff?.households : detail.value?.diff?.parkings) || [];
const fullOf = (k) => (k === 'household' ? detail.value?.households : detail.value?.parkings) || [];
const diffRows = computed(() => diffOf(kind.value));
const fullRows = computed(() => fullOf(kind.value));
const columns = computed(() => SNAPSHOT_COLUMNS[kind.value]);
const kindCount = (k) => (view.value === 'diff' ? diffOf(k).length : fullOf(k).length);

const statText = computed(() => {
  if (view.value === 'full') return `${fullRows.value.length} ${kind.value === 'household' ? '戶' : '個'}`;
  const rows = diffRows.value;
  const n = change => rows.filter(r => r.change === change).length;
  const parts = [];
  if (n('changed')) parts.push(`不同 ${n('changed')}`);
  if (n('removed')) parts.push(`已刪除 ${n('removed')}`);
  if (n('added')) parts.push(`新增 ${n('added')}`);
  return parts.join('・') || '無差異';
});

const headTitle = computed(() => {
  if (isNarrow.value && pane.value === 'list') return '價格快照';
  if (mode.value === 'create') return '建立快照';
  if (mode.value === 'view') return '快照內容';
  return '價格快照';
});

function describeSource(s) {
  if (!s) return '';
  if (s.source === 'beforeJob' || s.source === 'afterJob') {
    return `${s.jobType === 'excel' ? 'Excel' : '調價'} · ${s.jobSummary || '—'}`;
  }
  if (s.source === 'beforeRestore') return s.restoreOfAt ? `還原到 ${fmtTime(s.restoreOfAt, true)} 的快照` : '還原到快照';
  return '';
}

// ───── 勾選 ─────
const isSelected = (row) => selected[row.kind]?.has(row.id) || false;
function toggleRow(row) {
  if (!isRestorable(row)) return;
  const set = selected[row.kind];
  if (set.has(row.id)) set.delete(row.id);
  else set.add(row.id);
}
// 全選只勾預設項目；快照後成交的列需逐筆勾選
const defaultRows = computed(() => diffRows.value.filter(isDefaultSelected));
const headerChecked = computed(() => defaultRows.value.length > 0 && defaultRows.value.every(r => selected[kind.value].has(r.id)));
const headerIndeterminate = computed(() => !headerChecked.value && diffRows.value.some(r => selected[kind.value].has(r.id)));
function toggleAll() {
  const set = selected[kind.value];
  if (headerChecked.value) {
    set.clear();
    return;
  }
  defaultRows.value.forEach(r => set.add(r.id));
}
const selectedTotal = computed(() => selected.household.size + selected.parking.size);
const selectedText = computed(() => `${selected.household.size} 戶・${selected.parking.size} 車位`);
const newlyDealtSelected = computed(() => ['household', 'parking']
  .reduce((n, k) => n + diffOf(k).filter(r => r.newlyDealt && selected[k].has(r.id)).length, 0));

const confirmText = computed(() => (confirmAction.value === 'restore'
  ? restoreConfirmText(selected.household.size, selected.parking.size, newlyDealtSelected.value)
  : '刪除這個快照？'));

const skippedText = computed(() => {
  const list = lastResult.value?.skipped || [];
  const head = list.slice(0, SKIP_PREVIEW).map(s => `${s.id}（${s.reason}）`).join('、');
  return list.length > SKIP_PREVIEW || (lastResult.value?.skippedCount || 0) > list.length ? `${head}…` : head;
});

const footVisible = computed(() => {
  if (isNarrow.value && pane.value !== 'detail') return false;
  if (mode.value === 'create') return true;
  if (mode.value !== 'view' || !detail.value) return false;
  return view.value === 'diff' || !!snap.value?.deletable || !!confirmAction.value;
});

// ───── 載入 ─────
function scrollTop() {
  nextTick(() => { if (detailRef.value) detailRef.value.scrollTop = 0; });
}

async function loadList() {
  if (!props.projectId) return;
  loadingList.value = true;
  try {
    const res = await call('snapshotList');
    if (res?.status !== 'success') throw new Error(res?.message || '載入快照失敗');
    snapshots.value = res.snapshots || [];
  } catch (e) {
    toast.error(e.message);
  } finally {
    loadingList.value = false;
  }
}

async function loadDetail(id, keepKind = false) {
  loadingDetail.value = true;
  try {
    const res = await call('snapshotDetail', { snapshotId: id });
    if (res?.status !== 'success') throw new Error(res?.message || '載入快照失敗');
    if (selectedId.value !== id) return;
    detail.value = res;
    const sel = res.defaults
      ? { household: res.defaults.unitIds || [], parking: res.defaults.spotIds || [] }
      : defaultSelection(res.diff);
    selected.household = new Set(sel.household);
    selected.parking = new Set(sel.parking);
    if (!keepKind) {
      const diff = res.diff || {};
      kind.value = !diff.households?.length && diff.parkings?.length ? 'parking' : 'household';
    }
  } catch (e) {
    toast.error(e.message);
  } finally {
    loadingDetail.value = false;
  }
}

function openSnapshot(id) {
  if (!id) return;
  confirmAction.value = null;
  lastResult.value = null;
  selectedId.value = id;
  detail.value = null;
  view.value = 'diff';
  mode.value = 'view';
  pane.value = 'detail';
  scrollTop();
  loadDetail(id);
}

function startCreate() {
  confirmAction.value = null;
  lastResult.value = null;
  selectedId.value = '';
  detail.value = null;
  note.value = '';
  mode.value = 'create';
  pane.value = 'detail';
  scrollTop();
}

// ───── 動作 ─────
async function createSnapshot() {
  busy.value = true;
  try {
    const res = await call('snapshotCreate', { note: note.value });
    if (res?.status !== 'success') throw new Error(res?.message || '建立快照失敗');
    toast.success(`已建立快照：${res.unitCount} 戶、${res.parkingCount} 個車位`);
    await loadList();
    openSnapshot(res.snapshotId);
  } catch (e) {
    toast.error(e.message);
  } finally {
    busy.value = false;
  }
}

async function runConfirm() {
  const action = confirmAction.value;
  const id = selectedId.value;
  if (!action || !id) return;
  busy.value = true;
  try {
    if (action === 'restore') {
      const res = await call('snapshotRestore', {
        snapshotId: id,
        unitIds: [...selected.household],
        spotIds: [...selected.parking],
      });
      if (res?.status !== 'success') throw new Error(res?.message || '還原失敗');
      toast.success(`已還原：房屋 ${res.unitsRestored} 戶、車位 ${res.parkingsRestored} 個${res.skippedCount ? `，略過 ${res.skippedCount} 筆` : ''}`);
      confirmAction.value = null;
      lastResult.value = res;
      emit('data-updated');
      await Promise.all([loadList(), loadDetail(id, true)]);
    } else {
      const res = await call('snapshotDelete', { snapshotId: id });
      if (res?.status !== 'success') throw new Error(res?.message || '刪除失敗');
      toast.success('快照已刪除');
      confirmAction.value = null;
      selectedId.value = '';
      detail.value = null;
      mode.value = 'none';
      pane.value = 'list';
      await loadList();
    }
  } catch (e) {
    toast.error(e.message);
  } finally {
    busy.value = false;
  }
}

async function download() {
  if (!detail.value) return;
  downloading.value = true;
  try {
    const mod = await import('xlsx');
    const XLSX = mod.utils ? mod : mod.default;
    const sheets = view.value === 'diff'
      ? [['戶別差異', diffSheetRows('household', diffOf('household'))], ['車位差異', diffSheetRows('parking', diffOf('parking'))]]
      : [['戶別價格', fullSheetRows('household', fullOf('household'))], ['車位價格', fullSheetRows('parking', fullOf('parking'))]];
    const wb = XLSX.utils.book_new();
    sheets.forEach(([name, aoa]) => {
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws['!cols'] = sheetColumnWidths(aoa);
      XLSX.utils.book_append_sheet(wb, ws, name);
    });
    XLSX.writeFile(wb, `價格快照_${fileStamp(snap.value?.createdAt)}_${view.value === 'diff' ? '差異' : '價格表'}.xlsx`);
  } catch (e) {
    console.error('[PriceSnapshotDialog] 下載失敗', e);
    toast.error('下載失敗');
  } finally {
    downloading.value = false;
  }
}

// ───── 開關 ─────
watch(() => props.modelValue, (open) => {
  if (!open) return;
  mode.value = 'none';
  pane.value = 'list';
  selectedId.value = '';
  detail.value = null;
  confirmAction.value = null;
  lastResult.value = null;
  snapshots.value = [];
  loadList();
  if (props.snapshotId) openSnapshot(props.snapshotId);
}, { immediate: true });

watch(() => props.snapshotId, (id) => {
  if (props.modelValue && id && id !== selectedId.value) openSnapshot(id);
});

watch(isNarrow, (narrow) => { if (!narrow) pane.value = 'detail'; });

// 切換差異／價格表、戶別／車位或快照時，表格回到左上
watch([view, kind, selectedId], () => {
  nextTick(() => {
    const el = tableWrapRef.value;
    if (el) { el.scrollTop = 0; el.scrollLeft = 0; }
  });
});

function close() {
  if (busy.value) return;
  emit('update:modelValue', false);
}
</script>

<style scoped>
/* 版面沿用 ScheduledUpdateDialog 的 sud- 樣式（scoped，需在此重複宣告） */
.sud { display: flex; flex-direction: column; }
/* scrollable v-dialog 的 v-card 會被 flex 縮成內容高度，用 min-height 固定，切換內容時不跳動 */
.sud-snap { height: min(790px, calc(100vh - 64px)); min-height: min(790px, calc(100vh - 64px)); }
.sud-snap.is-narrow { height: calc(100dvh - 24px); min-height: calc(100dvh - 24px); }
.sud-head-title { min-width: 0; overflow-wrap: anywhere; }
.sud-back { width: 30px; height: 30px; margin-left: -6px; }

.sud-body {
  display: grid;
  grid-template-columns: 280px minmax(0, 1fr);
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

/* 左：清單 */
.sud-list {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid rgba(0, 0, 0, 0.08);
  background: #fbfbfd;
}
.sud-list-actions { display: flex; align-items: center; gap: 6px; padding: 10px 10px 8px; }
.sud-list-actions .mac-btn { flex: 1 1 auto; }
.sud-list-empty { padding: 28px 16px; text-align: center; color: #8e8e93; font-size: 13px; }
.sud-rows { flex: 1 1 auto; overflow-y: auto; padding: 0 6px 10px; }
.sud-row {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 52px;
  padding: 6px 6px 6px 10px;
  border-radius: 7px;
  color: #1d1d1f;
  cursor: pointer;
  outline: none;
  -webkit-tap-highlight-color: transparent;
}
.sud-row + .sud-row { margin-top: 1px; }
.sud-row:hover { background: rgba(0, 0, 0, 0.04); }
.sud-row:focus-visible { box-shadow: inset 0 0 0 2px rgba(0, 113, 227, 0.4); }
.sud-row.is-active { background: #0071e3; color: #fff; }
.sud-row.is-active .sud-row-sub,
.sud-row.is-active .sud-row-chev { color: rgba(255, 255, 255, 0.85); }
.sud-row.is-active .mac-tag { --mac-tag-bg: rgba(255, 255, 255, 0.22); --mac-tag-color: #fff; }
.sud-row-main { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; gap: 3px; }
.sud-row-line { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.sud-row-time { font-size: 13.5px; font-weight: 600; font-variant-numeric: tabular-nums; }
.sud-row-sub { font-size: 11.5px; color: #6e6e73; line-height: 1.35; overflow-wrap: anywhere; }
.sud-row-chev { flex-shrink: 0; color: #c7c7cc; }

/* 右：內容 */
.sud-detail { min-width: 0; min-height: 0; overflow-y: auto; padding: 0 18px 18px; }
.sud-detail > .mac-form-label:first-child { margin-top: 14px; }
.sud-placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  height: 100%;
  color: #8e8e93;
  font-size: 13px;
  text-align: center;
}
.sud-placeholder .v-icon { color: #c7c7cc; }
.sud-callout { margin-top: 12px; }
.sud-label-stat { font-weight: 500; color: #3a3a3c; font-variant-numeric: tabular-nums; }
.sud-value { margin-left: auto; min-width: 0; text-align: right; overflow-wrap: anywhere; }
.sud-muted { color: #8e8e93; }
.sud-loading { padding: 18px 4px; color: #8e8e93; font-size: 13px; }

/* 表格 */
.sud-table-wrap { max-height: 520px; overflow: auto; }
.sud-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.sud-table th {
  position: sticky;
  top: 0;
  z-index: 2;
  padding: 7px 10px;
  background: #f6f6f8;
  color: #6e6e73;
  font-size: 12px;
  font-weight: 600;
  text-align: left;
  white-space: nowrap;
  border-bottom: 1px solid rgba(0, 0, 0, 0.08);
}
.sud-table td {
  padding: 6px 10px;
  border-bottom: 1px solid #f0f0f3;
  vertical-align: middle;
}
.sud-table tr:last-child td { border-bottom: 0; }
.sud-table .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.sud-col-check { width: 34px; }
.sud-strong { font-weight: 600; white-space: nowrap; }
.sud-table-empty { padding: 18px 10px; text-align: center; color: #8e8e93; }
.sud-table--nowrap td { white-space: nowrap; }
/* 橫向捲動時第一欄固定在左側 */
.sud-table--nowrap th.sud-col-id,
.sud-table--nowrap td.sud-strong { position: sticky; left: 0; }
.sud-table--nowrap tbody td.sud-strong { z-index: 1; background: #fff; }
.sud-table--nowrap th.sud-col-id { z-index: 3; }
.sud-from { color: #8e8e93; }
.sud-to { font-weight: 600; }
.sud-table td.sud-delta { color: #1f7a36; font-weight: 600; }
.sud-table td.sud-delta.is-minus { color: #d70015; }

.sud-confirm-text { font-size: 13px; font-weight: 600; overflow-wrap: anywhere; }

/* 快照專用 */
.sud-snap-note { max-width: 420px !important; }
.sud-snap-rec { display: flex; flex-direction: column; gap: 2px; }
.sud-snap-rec-title { font-weight: 500; overflow-wrap: anywhere; }
.sud-snap-rec-sub { font-size: 12px; color: #6e6e73; }
.sud-snap-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin: 16px 0 0;
}
.sud-snap-bar .mac-spacer { flex: 1 1 auto; }
.sud-snap-seg-n { margin-left: 4px; font-size: 11px; color: #8e8e93; font-variant-numeric: tabular-nums; }
.sud-snap-diff td { white-space: nowrap; }
.sud-snap-diff tr.is-first td { border-top: 1px solid #e3e3e8; }
.sud-snap-diff tbody tr:first-child td { border-top: 0; }
.sud-snap-diff tr.is-picked td { background: #f5f9ff; }
.sud-snap-diff td.sud-col-check,
.sud-snap-diff td.sud-snap-id { vertical-align: top; padding-top: 8px; }
.sud-snap-id .mac-tag { display: flex; width: max-content; margin-top: 3px; font-size: 11px; }
.sud-snap-field.is-view { color: #8e8e93; }
.sud-snap-picked { color: #6e6e73; font-size: 12.5px; white-space: nowrap; font-variant-numeric: tabular-nums; }

/* 窄螢幕：清單與內容切換顯示 */
.sud-body.is-narrow { grid-template-columns: minmax(0, 1fr); }
.sud-body.is-narrow .sud-list { border-right: 0; background: #fff; }
.sud-body.is-narrow .sud-detail { display: none; padding: 0 12px 16px; }
.sud-body.is-narrow.show-detail .sud-list { display: none; }
.sud-body.is-narrow.show-detail .sud-detail { display: block; }

@media (max-width: 600px) {
  .sud-value { text-align: left; margin-left: 0; }
  .sud-table th, .sud-table td { padding-left: 7px; padding-right: 7px; }
  .sud-snap-note { font-size: 16px; }
  .sud-table-wrap { max-height: none; }
}
</style>
