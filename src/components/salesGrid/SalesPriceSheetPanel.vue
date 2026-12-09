<template>
  <div class="ps-panel">
    <!-- 參數列 -->
    <div class="ps-params">
      <div class="ps-param">
        <div class="ps-label">紙張</div>
        <v-btn-toggle v-model="paper" color="primary" variant="outlined" density="compact" mandatory>
          <v-btn value="A4" size="small">A4</v-btn>
          <v-btn value="A3" size="small">A3</v-btn>
        </v-btn-toggle>
      </div>

      <div class="ps-param">
        <div class="ps-label">方向</div>
        <v-btn-toggle v-model="orientation" color="primary" variant="outlined" density="compact" mandatory>
          <v-btn value="landscape" size="small">橫式</v-btn>
          <v-btn value="portrait" size="small">直式</v-btn>
        </v-btn-toggle>
      </div>

      <div class="ps-param">
        <div class="ps-label">價格</div>
        <v-btn-toggle v-model="priceMode" color="primary" variant="outlined" density="compact" mandatory>
          <v-btn v-for="opt in PRICE_MODES" :key="opt.value" :value="opt.value" size="small">{{ opt.label }}</v-btn>
        </v-btn-toggle>
      </div>

      <div class="ps-param">
        <div class="ps-label">樓層並排</div>
        <v-btn-toggle v-model="blocks" color="primary" variant="outlined" density="compact" mandatory>
          <v-btn v-for="n in blockOptions" :key="n" :value="n" size="small">{{ n }} 塊</v-btn>
        </v-btn-toggle>
      </div>

      <div class="ps-param">
        <div class="ps-label">內容</div>
        <div class="ps-checks">
          <v-checkbox v-model="content.color" label="狀態顏色" density="compact" hide-details />
          <v-checkbox v-model="content.parking" label="車位表" density="compact" hide-details />
          <v-checkbox v-model="content.summary" label="總銷統計" density="compact" hide-details />
          <v-checkbox v-model="content.floorHistory" label="底價調整明細（Excel）" density="compact" hide-details />
        </div>
      </div>
    </div>

    <!-- 資訊列 -->
    <div class="ps-info">
      <v-chip size="small" variant="tonal" color="primary">共 1 頁</v-chip>
      <v-chip size="small" variant="tonal">字級約 {{ page.minFont.toFixed(1) }} pt</v-chip>
      <v-chip v-if="page.minFont < 5" size="small" color="warning" variant="tonal">
        <v-icon start size="small">mdi-alert</v-icon>
        字太小，建議增加並排或改用 A3
      </v-chip>
    </div>

    <!-- 即時預覽 -->
    <div class="ps-scroll">
      <div class="ps-page" :style="{ width: `${PREVIEW_W}px`, height: `${page.paperH * zoom}px` }">
        <div
          class="ps-sheet"
          :style="{
            left: `${page.x0 * zoom}px`, top: `${page.y0 * zoom}px`,
            width: `${page.width}px`, height: `${page.height}px`,
            transform: `scale(${page.scale * zoom})`,
          }"
        >
          <div
            v-for="(box, i) in boxes"
            :key="i"
            class="ps-cell"
            :class="{ 'no-border': box.noBorder }"
            :style="box.style"
          >{{ box.text }}</div>
          <div v-for="(f, i) in frameBoxes" :key="'f' + i" class="ps-frame" :style="f"></div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue';
import { saveAs } from 'file-saver';
import { generateSalesGridPdf, scheduledUpdateApi } from '@/api';
import { useUserStore } from '@/store/user';
import { buildPriceSheet, fitPriceSheet, prefixSums, fitSheetFont, MAX_BLOCKS } from '@/utils/salesPriceSheet';
import { priceSheetToXlsxBlob } from '@/utils/salesPriceSheetExcel';
import { pickDoneJobs, buildFloorAdjustSheets } from '@/utils/floorPriceHistory';

const PRICE_MODES = [
  { value: 'list', label: '表價' },
  { value: 'floor', label: '底價' },
  { value: 'transaction', label: '成交價' },
];
const PREVIEW_W = 1040; // 預覽頁面顯示寬（px）
const AUTO_SPLIT_FLOORS = 8; // 樓層超過這個數，預設拆成 2 塊並排

const props = defineProps({
  active: { type: Boolean, default: false },      // 對話框開啟且選到本版型
  households: { type: Array, default: () => [] },
  parkings: { type: Array, default: () => [] },
  statusColorMap: { type: Object, default: () => new Map() },
  salesParameters: { type: Array, default: () => [] },
  priceDisplayMode: { type: String, default: 'list' },
  projectName: { type: String, default: '' },
  projectId: { type: String, default: '' },
});

const emit = defineEmits(['notify']);

const paper = ref('A4');
const orientation = ref('landscape');
const priceMode = ref('list');
const blocks = ref(2);
const content = reactive({ color: false, parking: true, summary: true, floorHistory: true });
const userStore = useUserStore();
const dateText = ref('');
const pdfBusy = ref(false);
const excelBusy = ref(false);

function taiwanDate(sep) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(new Date());
  const get = (type) => parts.find(p => p.type === type)?.value || '';
  return [get('year'), get('month'), get('day')].join(sep);
}

const floorCount = computed(() => buildPriceSheet({ households: props.households, blocks: 1, showParking: false, showSummary: false }).floorCount);
const blockOptions = computed(() => {
  const max = Math.max(1, Math.min(MAX_BLOCKS, floorCount.value));
  return Array.from({ length: max }, (_, i) => i + 1);
});

// 啟用時重置為預設
watch(() => props.active, (val) => {
  if (!val) return;
  paper.value = 'A4';
  orientation.value = 'landscape';
  priceMode.value = PRICE_MODES.some(m => m.value === props.priceDisplayMode) ? props.priceDisplayMode : 'list';
  blocks.value = floorCount.value > AUTO_SPLIT_FLOORS ? 2 : 1;
  content.color = false;
  content.parking = true;
  content.summary = true;
  content.floorHistory = true;
  dateText.value = taiwanDate('/');
}, { immediate: true });

watch(blockOptions, (opts) => { if (!opts.includes(blocks.value)) blocks.value = opts[opts.length - 1]; });

const legendItems = computed(() => [...props.salesParameters]
  .filter(p => p.statusName)
  .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
  .map(p => ({ statusName: p.statusName, colorCode: p.colorCode || '#ffffff' })));

const sheet = computed(() => buildPriceSheet({
  projectName: props.projectName,
  households: props.households,
  parkings: props.parkings,
  priceMode: priceMode.value,
  blocks: blocks.value,
  showColor: content.color,
  statusColorMap: props.statusColorMap,
  legendItems: legendItems.value,
  showParking: content.parking,
  showSummary: content.summary,
  dateText: dateText.value,
}));

const page = computed(() => fitPriceSheet(sheet.value, { paper: paper.value, orientation: orientation.value }));
const zoom = computed(() => PREVIEW_W / page.value.paperW);

// 預覽：座標用縮放前的 pt 當 px，整張表再用 transform 縮放（避免瀏覽器最小字級影響）
const boxes = computed(() => {
  const s = sheet.value;
  const X = prefixSums(s.cols);
  const Y = prefixSums(s.rows);
  return s.cells.map((cell) => {
    const style = s.styles[cell.s] || {};
    const w = X[cell.c + cell.cs] - X[cell.c];
    const h = Y[cell.r + cell.rs] - Y[cell.r];
    const size = Math.min(fitSheetFont(cell.t, style.size || 12, w, !!style.bold), (h - 2) / 1.25);
    return {
      text: cell.t,
      noBorder: style.border === false,
      style: {
        left: `${X[cell.c]}px`, top: `${Y[cell.r]}px`, width: `${w}px`, height: `${h}px`,
        fontSize: `${size}px`,
        fontWeight: style.bold ? 700 : 400,
        fontStyle: style.italic ? 'italic' : 'normal',
        color: style.color || '#000000',
        backgroundColor: cell.fill || style.fill || 'transparent',
        justifyContent: style.align === 'right' ? 'flex-end' : (style.align === 'left' ? 'flex-start' : 'center'),
      },
    };
  });
});

const frameBoxes = computed(() => {
  const s = sheet.value;
  const X = prefixSums(s.cols);
  const Y = prefixSums(s.rows);
  return s.frames.map(f => ({
    left: `${X[f.c1]}px`, top: `${Y[f.r1]}px`,
    width: `${X[f.c2 + 1] - X[f.c1]}px`, height: `${Y[f.r2 + 1] - Y[f.r1]}px`,
  }));
});

function base64ToBlob(base64, mimeType) {
  const bytes = atob(base64);
  const buf = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) buf[i] = bytes.charCodeAt(i);
  return new Blob([buf], { type: mimeType });
}

async function downloadPdf() {
  if (pdfBusy.value) return;
  pdfBusy.value = true;
  dateText.value = taiwanDate('/');
  try {
    const s = sheet.value;
    const p = page.value;
    const result = await generateSalesGridPdf({
      projectId: props.projectId,
      doc: {
        template: 'priceSheet',
        projectName: props.projectName,
        priceLabel: s.priceLabel,
        page: { paperW: p.paperW, paperH: p.paperH, scale: p.scale, x0: p.x0, y0: p.y0 },
        sheet: {
          cols: s.cols,
          rows: s.rows,
          styles: s.styles,
          frames: s.frames,
          cells: s.cells.map(({ r, c, rs, cs, s: style, t, fill }) => ({ r, c, rs, cs, s: style, t, ...(fill ? { fill } : {}) })),
        },
      },
    });
    if (result?.status !== 'success' || !result.base64) throw new Error(result?.message || '產製失敗');
    saveAs(base64ToBlob(result.base64, result.mimeType), result.fileName);
    emit('notify', { message: 'PDF 已下載', color: 'success' });
  } catch (e) {
    console.error('[SalesPriceSheetPanel] PDF 下載失敗:', e);
    emit('notify', { message: e.message || '價格表產製失敗，請稍後重試', color: 'error' });
  } finally {
    pdfBusy.value = false;
  }
}

// 底價調整明細：每一次已執行、未還原、有動到底價的調價排程一頁
async function loadFloorSheets() {
  const call = (action, extra = {}) => scheduledUpdateApi({
    action, projectId: props.projectId, userKey: userStore.user?.key || '', ...extra,
  });
  const list = await call('list');
  if (list?.status !== 'success') throw new Error(list?.message || '讀取調價排程失敗');
  const jobs = pickDoneJobs(list.jobs);
  const details = [];
  for (let i = 0; i < jobs.length; i += 4) { // 一次讀 4 筆
    details.push(...await Promise.all(jobs.slice(i, i + 4).map(async (job) => {
      const detail = await call('detail', { jobId: job.id });
      if (detail?.status !== 'success') throw new Error(detail?.message || '讀取調價排程失敗');
      return { job, changes: detail.changes || [] };
    })));
  }
  return buildFloorAdjustSheets(details, {
    households: props.households, parkings: props.parkings, projectName: props.projectName,
  });
}

async function downloadExcel() {
  if (excelBusy.value) return;
  excelBusy.value = true;
  dateText.value = taiwanDate('/');
  try {
    const s = sheet.value;
    let extraSheets = [];
    let historyFailed = false;
    if (content.floorHistory) {
      try {
        extraSheets = await loadFloorSheets();
      } catch (e) {
        console.error('[SalesPriceSheetPanel] 底價調整明細讀取失敗:', e);
        historyFailed = true;
      }
    }
    const blob = await priceSheetToXlsxBlob(s, { paper: paper.value, orientation: orientation.value, extraSheets });
    saveAs(blob, `${taiwanDate('')}-${props.projectName}-${s.priceLabel}表.xlsx`);
    if (historyFailed) emit('notify', { message: '底價調整明細讀取失敗，只下載價格表', color: 'warning' });
    else emit('notify', { message: extraSheets.length ? `Excel 已下載（含底價調整 ${extraSheets.length} 頁）` : 'Excel 已下載', color: 'success' });
  } catch (e) {
    console.error('[SalesPriceSheetPanel] Excel 下載失敗:', e);
    emit('notify', { message: e.message || 'Excel 產製失敗，請稍後重試', color: 'error' });
  } finally {
    excelBusy.value = false;
  }
}

defineExpose({ downloadPdf, downloadExcel, pdfBusy, excelBusy });
</script>

<style scoped>
.ps-params {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 24px;
  align-items: flex-end;
  margin-bottom: 12px;
}
.ps-label {
  font-size: 12px;
  color: #666;
  margin-bottom: 4px;
}
.ps-checks {
  display: flex;
  gap: 0 8px;
  flex-wrap: wrap;
}
.ps-info {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 8px;
  align-items: center;
  margin-bottom: 12px;
}
.ps-scroll {
  background: #eceff1;
  border-radius: 8px;
  padding: 16px;
  overflow-x: auto;
}
.ps-page {
  position: relative;
  background: #fff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
  overflow: hidden;
  flex: none;
}
.ps-sheet {
  position: absolute;
  transform-origin: 0 0;
}
.ps-cell {
  position: absolute;
  display: flex;
  align-items: center;
  box-sizing: border-box;
  padding: 0 2px;
  white-space: nowrap;
  overflow: hidden;
  line-height: 1.25;
  box-shadow: 0 0 0 0.5px #000;
}
.ps-cell.no-border {
  box-shadow: none;
}
.ps-frame {
  position: absolute;
  box-sizing: border-box;
  box-shadow: 0 0 0 1px #000;
  pointer-events: none;
}
</style>
