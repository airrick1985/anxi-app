<template>
  <div class="ssb">
    <div class="ssb-toolbar">
      <v-text-field
        v-model="search"
        class="mac-vfield mac-vfield--search ssb-search"
        variant="solo" flat density="compact" hide-details clearable
        prepend-inner-icon="mdi-magnify"
        placeholder="戶號或買方"
      ></v-text-field>
      <div class="mac-form-seg" role="tablist" aria-label="篩選">
        <button
          v-for="f in filterOptions"
          :key="f.key"
          type="button"
          role="tab"
          class="mac-form-seg-btn"
          :class="{ 'is-active': filter === f.key }"
          :aria-selected="filter === f.key"
          @click="filter = f.key"
        >{{ f.label }}<span class="ssb-seg-count">{{ f.count }}</span></button>
      </div>
      <span class="ssb-spacer"></span>
      <button type="button" class="mac-btn" :disabled="!canExportOne || copying" title="把這一戶的結算單複製成圖片" @click="copyImage">
        <v-progress-circular v-if="copying" indeterminate size="14" width="2"></v-progress-circular>
        <v-icon v-else size="16">mdi-image-multiple-outline</v-icon><span class="mac-hide-xs">複製圖片</span>
      </button>
      <button v-if="pdfJob.running" type="button" class="mac-btn" title="取消產生 PDF" @click="pdfJob.cancelled = true">
        <v-progress-circular indeterminate size="14" width="2"></v-progress-circular>
        <span>PDF {{ pdfJob.done }}/{{ pdfJob.total }}</span>
        <v-icon size="14">mdi-close</v-icon>
      </button>
      <v-menu v-else location="bottom end" content-class="mac-menu">
        <template #activator="{ props: menuProps }">
          <button type="button" class="mac-btn" v-bind="menuProps" :disabled="readyInView.length === 0" title="下載 PDF">
            <v-icon size="16">mdi-file-pdf-box</v-icon><span class="mac-hide-xs">下載 PDF</span><v-icon size="14" class="ssb-chevron">mdi-chevron-down</v-icon>
          </button>
        </template>
        <v-list density="compact">
          <v-list-item :disabled="!canExportOne" @click="downloadPdf('one')">
            <v-list-item-title>這一戶{{ selected ? `（${selected.unit.unitId}）` : '' }}</v-list-item-title>
          </v-list-item>
          <v-list-item :disabled="readyInView.length === 0" @click="downloadPdf('all')">
            <v-list-item-title>{{ filter === 'all' && !searchText ? '全部' : '目前清單' }}（{{ readyInView.length }} 戶，每戶一頁）</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-menu>
    </div>

    <div class="ssb-body" :class="{ 'is-narrow': isNarrow, 'show-detail': isNarrow && showDetail }">
      <aside class="ssb-card ssb-list">
        <div v-if="entries.length === 0" class="ssb-empty">尚無戶別資料</div>
        <div v-else-if="viewEntries.length === 0" class="ssb-empty">沒有符合的戶別</div>
        <template v-for="g in viewGroups" :key="g.name">
          <div v-if="viewGroups.length > 1" class="ssb-group">{{ g.name }}</div>
          <button
            v-for="e in g.entries"
            :key="e.unit.docId"
            type="button"
            class="ssb-row"
            :class="{ 'is-selected': selected && e.unit.docId === selected.unit.docId, 'is-empty': !e.statement.ready }"
            @click="selectEntry(e)"
          >
            <span class="ssb-row-main">
              <span class="ssb-row-unit">{{ e.unit.unitId }}</span>
              <span class="ssb-row-name">{{ e.unit.name || '—' }}</span>
            </span>
            <span v-if="e.statement.ready" class="ssb-row-amt" :class="{ 'is-neg': e.statement.total < 0 }">{{ fmtSigned(e.statement.total) }}</span>
            <span v-else class="ssb-row-tag">無資料</span>
            <v-icon v-if="e.statement.ready && e.statement.missing.length" size="14" class="ssb-row-warn" title="有項目資料不足">mdi-alert-circle</v-icon>
          </button>
        </template>
      </aside>

      <section class="ssb-detail">
        <div v-if="isNarrow" class="ssb-back">
          <button type="button" class="mac-link-btn" @click="showDetail = false">
            <v-icon size="18">mdi-chevron-left</v-icon>戶別清單
          </button>
          <span v-if="selected" class="ssb-back-unit">{{ selected.unit.unitId }}</span>
        </div>

        <div v-if="!selected" class="ssb-card ssb-empty ssb-empty--detail">從左側選擇戶別</div>
        <template v-else>
          <div v-if="selected.statement.missing.length" class="mac-callout mac-callout--warning ssb-missing">
            <v-icon size="16">mdi-alert-outline</v-icon>
            <span>未列入：<template v-for="(m, i) in selected.statement.missing" :key="m.label">{{ i > 0 ? '；' : '' }}{{ m.label }}（{{ m.reasons.join('、') }}）</template></span>
          </div>
          <div ref="fitEl" class="ssb-fit">
            <div class="ssb-paper-box" :style="{ width: `${paperW * scale}px`, height: `${paperH * scale}px` }">
              <!-- eslint-disable-next-line vue/no-v-html -->
              <div ref="paperEl" class="ssb-paper" :style="{ transform: `scale(${scale})` }" @click="onPaperClick" v-html="sheetHtml"></div>
            </div>
          </div>
        </template>
      </section>
    </div>

    <!-- 修改標題 -->
    <div v-if="editor.open" ref="editorEl" class="ssb-editor" :style="{ top: `${editor.y}px`, left: `${editor.x}px` }">
      <div class="ssb-editor-label">結算單標題</div>
      <div class="ssb-editor-row">
        <input
          ref="editorInput"
          v-model="editor.value"
          class="mac-form-input"
          @keydown.enter.prevent="commitTitle"
          @keydown.esc.prevent="editor.open = false"
        >
        <button type="button" class="mac-btn mac-btn--primary" :disabled="editor.saving" @click="commitTitle">確定</button>
      </div>
    </div>

    <v-dialog v-model="imagePreview.show" max-width="900" scrollable content-class="mac-dialog-fit">
      <v-card class="mac-sheet">
        <div class="mac-sheet-head">
          <v-icon size="18">mdi-image-outline</v-icon>
          <span>交屋結算單圖片</span>
          <button type="button" class="mac-sheet-close" title="關閉" @click="imagePreview.show = false"><v-icon size="18">mdi-close</v-icon></button>
        </div>
        <div class="ssb-preview-body">
          <div class="mac-callout ssb-preview-note">
            <v-icon size="16">mdi-information-outline</v-icon>
            <span>{{ isTouchDevice ? '長按圖片可複製或儲存' : '在圖片上按右鍵選「複製圖片」' }}</span>
          </div>
          <img v-if="imagePreview.url" :src="imagePreview.url" class="ssb-preview-img" alt="交屋結算單">
        </div>
        <div class="mac-sheet-foot">
          <span class="mac-spacer"></span>
          <button type="button" class="mac-btn mac-btn--primary" @click="downloadImage">
            <v-icon size="16">mdi-download</v-icon>下載 PNG
          </button>
        </div>
      </v-card>
    </v-dialog>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { buildAreaUnits, resolveAreaSettings } from '@/utils/areaSettlement';
import { buildStatement } from '@/utils/handoverSettlement';
import {
  STATEMENT_CSS, STATEMENT_WIDTH, buildStatementHtml, downloadStatementPdf, renderStatementPng, statementImageFileName,
} from '@/utils/handoverSettlementExport';
import { canCopyImage, copyPngToClipboard } from '@/utils/handoverBoardImage';
import { useSettleSettings } from './useSettleSettings';
import { fmtSigned } from './settleColumns';

const props = defineProps({
  projectId: { type: String, required: true },
  projectName: { type: String, default: '' },
  projectConfig: { type: Object, default: null },
  households: { type: Array, default: () => [] },
});
const emit = defineEmits(['notify', 'update:settlement']);

const { settings, units, saveSection } = useSettleSettings(props, emit);
const areaSettings = computed(() => resolveAreaSettings(props.projectConfig?.areaSettlement, props.projectName));
const areaByDoc = computed(() => new Map(buildAreaUnits(props.households, areaSettings.value).map(u => [u.docId, u])));

// 每戶：計算結果＋結算單內容
const entries = computed(() => units.value.map(unit => ({
  unit,
  statement: buildStatement(areaByDoc.value.get(unit.docId) || null, unit, areaSettings.value),
})));

const search = ref('');
const filter = ref('all');
const searchText = computed(() => String(search.value || '').trim().toLowerCase());
const filterOptions = computed(() => [
  { key: 'all', label: '全部', count: entries.value.length },
  { key: 'ready', label: '有結算項目', count: entries.value.filter(e => e.statement.ready).length },
  { key: 'missing', label: '資料不足', count: entries.value.filter(e => e.statement.missing.length > 0).length },
]);
const viewEntries = computed(() => entries.value.filter((e) => {
  if (filter.value === 'ready' && !e.statement.ready) return false;
  if (filter.value === 'missing' && e.statement.missing.length === 0) return false;
  const q = searchText.value;
  return !q || e.unit.unitId.toLowerCase().includes(q) || e.unit.name.toLowerCase().includes(q);
}));
const viewGroups = computed(() => {
  const groups = [];
  for (const e of viewEntries.value) {
    let g = groups[groups.length - 1];
    if (!g || g.name !== e.unit.group) {
      g = { name: e.unit.group, entries: [] };
      groups.push(g);
    }
    g.entries.push(e);
  }
  return groups;
});
const readyInView = computed(() => viewEntries.value.filter(e => e.statement.ready));

const selectedId = ref('');
const showDetail = ref(false);
const selected = computed(() => entries.value.find(e => e.unit.docId === selectedId.value) || null);
const canExportOne = computed(() => !!selected.value?.statement.ready);
const selectEntry = (e) => {
  editor.open = false;
  selectedId.value = e.unit.docId;
  showDetail.value = true;
};
watch(entries, (list) => {
  if (!list.some(e => e.unit.docId === selectedId.value)) selectedId.value = list[0]?.unit.docId || '';
}, { immediate: true });

// ───── 預覽與縮放 ─────
const sheetHtml = computed(() => (selected.value
  ? buildStatementHtml(selected.value.unit, selected.value.statement, settings.value, { editable: true })
  : ''));
const fitEl = ref(null);
const paperEl = ref(null);
const paperW = STATEMENT_WIDTH;
const paperH = ref(1123);
const scale = ref(1);
const measurePaper = () => {
  const box = fitEl.value;
  const paper = paperEl.value;
  if (!box || !paper) return;
  const cs = getComputedStyle(box);
  const avail = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  if (avail > 0) scale.value = Math.min(1, avail / paperW);
  if (paper.offsetHeight > 0) paperH.value = paper.offsetHeight;
};
let resizeObserver = null;
const observePaper = () => {
  resizeObserver?.disconnect();
  if (typeof ResizeObserver !== 'function') return;
  resizeObserver = new ResizeObserver(() => requestAnimationFrame(measurePaper));
  if (fitEl.value) resizeObserver.observe(fitEl.value);
  if (paperEl.value) resizeObserver.observe(paperEl.value);
};
watch([fitEl, paperEl], () => nextTick(() => { observePaper(); measurePaper(); }));
watch(sheetHtml, () => nextTick(measurePaper));

const STYLE_ID = 'settlement-statement-css';
const ensureSheetStyle = () => {
  if (document.getElementById(STYLE_ID)) return;
  const el = document.createElement('style');
  el.id = STYLE_ID;
  el.textContent = STATEMENT_CSS;
  document.head.appendChild(el);
};

const NARROW_QUERY = '(max-width: 760px)';
const mq = typeof window !== 'undefined' ? window.matchMedia?.(NARROW_QUERY) : null;
const isNarrow = ref(!!mq?.matches);
const onMqChange = (e) => { isNarrow.value = e.matches; };

// ───── 點標題修改 ─────
const editor = reactive({ open: false, value: '', x: 0, y: 0, saving: false });
const editorEl = ref(null);
const editorInput = ref(null);
const onPaperClick = (e) => {
  const el = e.target.closest?.('[data-edit="@title"]');
  if (!el) return;
  const rect = el.getBoundingClientRect();
  const w = 280;
  editor.x = Math.max(8, Math.min(rect.left + rect.width / 2 - w / 2, window.innerWidth - w - 8));
  editor.y = rect.bottom + 6;
  editor.value = settings.value.statement.displayTitle;
  editor.open = true;
  nextTick(() => {
    editorInput.value?.focus();
    editorInput.value?.select();
  });
};
const commitTitle = async () => {
  if (editor.saving) return;
  const raw = String(editor.value || '').trim();
  const defaultTitle = `${props.projectName}交屋結算單`;
  const title = raw === defaultTitle ? '' : raw;
  if (title !== settings.value.statement.title) {
    editor.saving = true;
    await saveSection('statement', { title }, '已更新結算單標題');
    editor.saving = false;
  }
  editor.open = false;
};
const onDocPointerDown = (e) => {
  if (!editor.open) return;
  if (editorEl.value?.contains(e.target)) return;
  if (e.target.closest?.('[data-edit="@title"]')) return;
  editor.open = false;
};

// ───── 複製圖片 ─────
const canHover = typeof window !== 'undefined' && window.matchMedia?.('(hover: hover)').matches;
const isTouchDevice = typeof window !== 'undefined' && (navigator.maxTouchPoints || 0) > 0 && !canHover;
const copying = ref(false);
const imagePreview = reactive({ show: false, url: '', name: '' });
const copyImage = async () => {
  const e = selected.value;
  if (!e?.statement.ready || copying.value) return;
  copying.value = true;
  editor.open = false;
  const pngPromise = renderStatementPng(e.unit, e.statement, settings.value);
  pngPromise.catch(() => {});
  try {
    if (!canCopyImage()) throw new Error('瀏覽器不支援複製圖片');
    await copyPngToClipboard(pngPromise);
    emit('notify', `已複製 ${e.unit.unitId} 的結算單圖片，可直接貼上`, 'success');
  } catch (err) {
    console.warn('寫入剪貼簿失敗，改開預覽:', err);
    try {
      const blob = await pngPromise;
      if (imagePreview.url) URL.revokeObjectURL(imagePreview.url);
      imagePreview.url = URL.createObjectURL(blob);
      imagePreview.name = statementImageFileName(props.projectName, e.unit);
      imagePreview.show = true;
    } catch (renderErr) {
      console.error('產生結算單圖片失敗:', renderErr);
      emit('notify', `產生圖片失敗：${renderErr.message || renderErr}`, 'error');
    }
  } finally {
    copying.value = false;
  }
};
const downloadImage = () => {
  if (!imagePreview.url) return;
  const a = document.createElement('a');
  a.href = imagePreview.url;
  a.download = imagePreview.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
};
watch(() => imagePreview.show, (open) => {
  if (open || !imagePreview.url) return;
  URL.revokeObjectURL(imagePreview.url);
  imagePreview.url = '';
});

// ───── PDF ─────
const pdfJob = reactive({ running: false, done: 0, total: 0, cancelled: false });
const downloadPdf = async (scope) => {
  if (pdfJob.running) return;
  const list = scope === 'one' ? (selected.value?.statement.ready ? [selected.value] : []) : [...readyInView.value];
  if (list.length === 0) return;
  editor.open = false;
  Object.assign(pdfJob, { running: true, done: 0, total: list.length, cancelled: false });
  try {
    const finished = await downloadStatementPdf(list, settings.value, {
      projectName: props.projectName,
      onProgress: (done) => { pdfJob.done = done; },
      isCancelled: () => pdfJob.cancelled,
    });
    if (!finished) emit('notify', '已取消產生 PDF', 'info');
  } catch (err) {
    console.error('產生結算單 PDF 失敗:', err);
    emit('notify', `產生 PDF 失敗：${err.message || err}`, 'error');
  } finally {
    pdfJob.running = false;
  }
};

onMounted(() => {
  ensureSheetStyle();
  mq?.addEventListener?.('change', onMqChange);
  document.addEventListener('pointerdown', onDocPointerDown, true);
  nextTick(() => { observePaper(); measurePaper(); });
});
onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  mq?.removeEventListener?.('change', onMqChange);
  document.removeEventListener('pointerdown', onDocPointerDown, true);
  pdfJob.cancelled = true;
});
</script>

<style scoped>
.ssb {
  --ssb-sub: #6e6e73;
  color: #1d1d1f;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang TC", "Noto Sans TC", sans-serif;
  font-size: 13px;
}
.ssb-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
.ssb-search { flex: 0 1 220px; min-width: 160px; }
.ssb-seg-count { margin-left: 4px; color: var(--ssb-sub); font-size: 11.5px; font-weight: 500; font-variant-numeric: tabular-nums; }
.ssb-spacer { flex: 1 1 auto; }
.ssb-chevron { margin-left: -2px; opacity: 0.7; }

.ssb-body { display: grid; grid-template-columns: 260px minmax(0, 1fr); gap: 14px; align-items: start; }
.ssb-card { background: #fff; border-radius: 12px; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.1), 0 1px 3px rgba(0, 0, 0, 0.05); }
.ssb-empty { padding: 40px 16px; text-align: center; color: #8e8e93; }
.ssb-empty--detail { padding: 80px 16px; }

.ssb-list {
  position: sticky;
  top: 8px;
  max-height: calc(100vh - 220px);
  min-height: 240px;
  overflow-y: auto;
  padding: 6px;
  -webkit-overflow-scrolling: touch;
}
.ssb-group {
  position: sticky;
  top: -6px;
  z-index: 1;
  margin: 0 -6px;
  padding: 8px 14px 4px;
  background: rgba(255, 255, 255, 0.96);
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  color: var(--ssb-sub);
  font-size: 11.5px;
  font-weight: 600;
}
.ssb-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 40px;
  padding: 6px 10px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.ssb-row:hover { background: rgba(0, 0, 0, 0.045); }
.ssb-row:focus-visible { outline: 2px solid #0071e3; outline-offset: -2px; }
.ssb-row-main { display: flex; flex-direction: column; flex: 1 1 auto; min-width: 0; line-height: 1.25; }
.ssb-row-unit { font-size: 13.5px; font-weight: 600; overflow-wrap: anywhere; }
.ssb-row-name { font-size: 12px; color: var(--ssb-sub); overflow-wrap: anywhere; }
.ssb-row-amt { font-size: 12.5px; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
.ssb-row-amt.is-neg { color: #d70015; }
.ssb-row-tag { padding: 1px 6px; border-radius: 5px; background: rgba(0, 0, 0, 0.06); color: #8e8e93; font-size: 11px; font-weight: 600; white-space: nowrap; }
.ssb-row-warn { color: #f5a623; flex-shrink: 0; }
.ssb-row.is-empty .ssb-row-unit { color: var(--ssb-sub); }
.ssb-row.is-selected { background: #0071e3; color: #fff; }
.ssb-row.is-selected .ssb-row-name,
.ssb-row.is-selected .ssb-row-unit,
.ssb-row.is-selected .ssb-row-amt,
.ssb-row.is-selected .ssb-row-warn { color: #fff; }
.ssb-row.is-selected .ssb-row-tag { background: rgba(255, 255, 255, 0.22); color: #fff; }

.ssb-detail { min-width: 0; }
.ssb-back { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.ssb-back .mac-link-btn { display: inline-flex; align-items: center; padding-left: 0; }
.ssb-back-unit { font-weight: 600; }
.ssb-missing { margin-bottom: 10px; }
.ssb-fit { width: 100%; min-width: 0; padding: 20px; border-radius: 12px; background: #f2f2f5; }
.ssb-paper-box { margin: 0 auto; overflow: hidden; }
.ssb-paper {
  width: 794px;
  transform-origin: top left;
  border-radius: 4px;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.1), 0 2px 6px rgba(0, 0, 0, 0.05), 0 14px 36px rgba(0, 0, 0, 0.08);
  overflow: hidden;
}

.ssb-editor {
  position: fixed;
  z-index: 2350;
  width: 280px;
  padding: 10px;
  border-radius: 12px;
  background: rgba(250, 250, 252, 0.98);
  -webkit-backdrop-filter: saturate(180%) blur(20px);
  backdrop-filter: saturate(180%) blur(20px);
  box-shadow: 0 12px 36px rgba(0, 0, 0, 0.2), 0 0 0 0.5px rgba(0, 0, 0, 0.12);
}
.ssb-editor-label { margin-bottom: 6px; font-size: 12px; font-weight: 600; color: var(--ssb-sub); }
.ssb-editor-row { display: flex; gap: 6px; }
.ssb-editor-row .mac-form-input { flex: 1 1 auto; min-width: 0; }

.ssb-preview-body { max-height: 75vh; overflow: auto; padding: 12px 16px 16px; background: #f5f5f7; }
.ssb-preview-note { margin-bottom: 10px; }
.ssb-preview-img { display: block; max-width: 100%; height: auto; margin: 0 auto; border-radius: 6px; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.12), 0 4px 14px rgba(0, 0, 0, 0.08); -webkit-touch-callout: default; }

.ssb-body.is-narrow { grid-template-columns: minmax(0, 1fr); }
.ssb-body.is-narrow .ssb-list { position: static; max-height: none; }
.ssb-body.is-narrow .ssb-detail { display: none; }
.ssb-body.is-narrow.show-detail .ssb-list { display: none; }
.ssb-body.is-narrow.show-detail .ssb-detail { display: block; }

@media (max-width: 600px) {
  .ssb-toolbar { gap: 6px; }
  .ssb-search { flex: 1 1 140px; min-width: 0; }
  .ssb-toolbar > .mac-btn { padding: 0 9px; }
  /* 搜尋與按鈕同一列，篩選放下一列 */
  .ssb-toolbar > .mac-form-seg { order: 1; flex: 1 1 100%; display: flex; }
  .ssb-toolbar > .mac-form-seg .mac-form-seg-btn { flex: 1 1 0; }
  .ssb-spacer { display: none; }
  .ssb-fit { padding: 10px; }
  .ssb-editor .mac-form-input { height: 36px; font-size: 16px; }
}
</style>

<!-- 預覽可點的標題（v-html 內容，不能用 scoped） -->
<style>
.ssb-paper .st-title.ed { cursor: text; border-radius: 4px; transition: background-color 0.12s, box-shadow 0.12s; }
.ssb-paper .st-title.ed:hover { background: rgba(0, 113, 227, 0.07); box-shadow: inset 0 0 0 1.5px rgba(0, 113, 227, 0.5); }
</style>
