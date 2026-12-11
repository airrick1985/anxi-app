<template>
  <v-dialog
    :model-value="show"
    @update:model-value="$emit('update:show', $event)"
    max-width="1140"
    :fullscreen="smAndDown"
    scrollable
  >
    <v-card>
      <v-toolbar color="primary" density="compact">
        <v-toolbar-title>下載銷控表</v-toolbar-title>
        <v-spacer />
        <v-btn icon="mdi-close" @click="$emit('update:show', false)" />
      </v-toolbar>

      <v-card-text class="pa-4">
        <!-- 版型（價格表只在銷控模式提供） -->
        <div v-if="viewMode === 'sales'" class="template-bar">
          <div class="param-label">版型</div>
          <v-btn-toggle v-model="template" color="primary" variant="outlined" density="compact" mandatory>
            <v-btn value="grid" size="small">銷控網格</v-btn>
            <v-btn value="price" size="small">價格表</v-btn>
          </v-btn-toggle>
        </div>

        <!-- 價格表版型：參數與預覽都在面板內 -->
        <SalesPriceSheetPanel
          v-if="isPriceTemplate"
          ref="pricePanelRef"
          :active="show && isPriceTemplate"
          :households="households"
          :parkings="parkings"
          :status-color-map="statusColorMap"
          :sales-parameters="salesParameters"
          :price-display-mode="priceDisplayMode"
          :project-name="projectName"
          :project-id="projectId"
          @notify="showNotice"
        />

        <!-- 參數列 -->
        <div v-if="!isPriceTemplate" class="params-bar">
          <div class="param-item">
            <div class="param-label">紙張</div>
            <v-btn-toggle v-model="paper" color="primary" variant="outlined" density="compact" mandatory>
              <v-btn value="A4" size="small">A4</v-btn>
              <v-btn value="A3" size="small">A3</v-btn>
            </v-btn-toggle>
          </div>

          <div class="param-item">
            <div class="param-label">方向</div>
            <v-btn-toggle v-model="orientation" color="primary" variant="outlined" density="compact" mandatory>
              <v-btn value="landscape" size="small">橫式</v-btn>
              <v-btn value="portrait" size="small">直式</v-btn>
            </v-btn-toggle>
          </div>

          <div v-if="viewMode === 'sales'" class="param-item">
            <div class="param-label">價格</div>
            <v-btn-toggle v-model="priceMode" color="primary" variant="outlined" density="compact" mandatory>
              <v-btn v-for="opt in PRICE_MODES" :key="opt.value" :value="opt.value" size="small">{{ opt.label }}</v-btn>
            </v-btn-toggle>
          </div>

          <div class="param-item param-slider">
            <div class="param-label">每頁樓層數：{{ rowsPerPage }} / {{ floors.length }}</div>
            <v-slider
              v-model="rowsPerPage"
              :min="1"
              :max="Math.max(1, floors.length)"
              :step="1"
              density="compact"
              hide-details
              color="primary"
            />
          </div>

          <div class="param-item param-slider">
            <div class="param-label">每頁棟別數：{{ colsPerPage }} / {{ buildings.length }}</div>
            <v-slider
              v-model="colsPerPage"
              :min="1"
              :max="Math.max(1, buildings.length)"
              :step="1"
              density="compact"
              hide-details
              color="primary"
            />
          </div>

          <div class="param-item">
            <div class="param-label">格子內容</div>
            <div class="content-checks">
              <v-checkbox v-model="content.total" label="總價" density="compact" hide-details />
              <v-checkbox v-model="content.area" label="坪數" density="compact" hide-details />
              <v-checkbox v-model="content.unit" label="單價" density="compact" hide-details />
              <v-checkbox v-model="content.terrace" label="露台標示" density="compact" hide-details />
              <v-checkbox v-model="content.tags" label="文字標籤" density="compact" hide-details />
              <v-checkbox v-model="content.color" label="網格顏色" density="compact" hide-details />
              <v-checkbox v-if="viewMode === 'sales'" v-model="content.summary" label="總銷統計" density="compact" hide-details />
            </div>
          </div>
        </div>

        <!-- 資訊列 -->
        <div v-if="!isPriceTemplate" class="info-bar">
          <v-chip size="small" variant="tonal" color="primary" class="mr-2">
            共 {{ plan.totalPages }} 頁（樓層 {{ floorChunkCount }} 段 × 棟別 {{ buildingChunkCount }} 段）
          </v-chip>
          <v-chip size="small" variant="tonal" class="mr-2">
            格寬約 {{ plan.cellWidthMm.toFixed(1) }} mm
          </v-chip>
          <v-chip v-if="plan.cellWidthMm < 12" size="small" color="warning" variant="tonal">
            <v-icon start size="small">mdi-alert</v-icon>
            格子過小可能難以閱讀，建議減少每頁棟別數或改用 A3 / 橫式
          </v-chip>
        </div>

        <!-- 分頁即時預覽 -->
        <div v-if="!isPriceTemplate" class="preview-scroll">
          <div
            v-for="page in previewPages"
            :key="page.pageNo"
            class="preview-wrap"
          >
            <div class="preview-page-label">第 {{ page.pageNo }} / {{ page.totalPages }} 頁</div>
            <div class="preview-page" :style="{ width: px(plan.paperW), height: px(plan.paperH) }">
              <!-- 頁首 -->
              <div class="pv-title" :style="{
                left: px(plan.margin), top: px(plan.margin),
                width: px(contentW * 0.45), height: px(plan.headerH),
                fontSize: px(plan.fonts.title)
              }">{{ docTitle }}</div>
              <div v-if="priceModeLabel" class="pv-meta" :style="{
                left: px(plan.margin + contentW * 0.45), top: px(plan.margin),
                width: px(contentW * 0.15), height: px(plan.headerH),
                fontSize: px(plan.fonts.meta), justifyContent: 'center'
              }">價格：{{ priceModeLabel }}</div>
              <div class="pv-meta" :style="{
                left: px(plan.margin + contentW * 0.6), top: px(plan.margin),
                width: px(contentW * 0.4), height: px(plan.headerH),
                fontSize: px(plan.fonts.meta), justifyContent: 'flex-end'
              }">{{ generatedAt }}　第 {{ page.pageNo }} / {{ page.totalPages }} 頁</div>

              <!-- 棟別表頭 -->
              <div
                v-for="(building, j) in page.buildings"
                :key="'b' + building"
                class="pv-header-cell"
                :style="{
                  left: px(colX(j)), top: px(plan.gridTop),
                  width: px(plan.cellW), height: px(plan.buildingHeaderH),
                  fontSize: px(plan.fonts.header)
                }"
              >{{ building }}</div>

              <!-- 樓層表頭 -->
              <div
                v-for="(floor, i) in page.floors"
                :key="'f' + floor"
                class="pv-header-cell"
                :style="{
                  left: px(plan.gridLeft), top: px(rowY(i)),
                  width: px(plan.floorHeaderW), height: px(plan.cellH),
                  fontSize: px(plan.fonts.header)
                }"
              >{{ floor }}F</div>

              <!-- 格子 -->
              <div
                v-for="(cell, idx) in page.cells"
                :key="'c' + idx"
                class="pv-cell"
                :class="{ empty: cell.empty }"
                :style="{
                  paddingTop: (!cell.empty && cell.tags && cell.tags.length > 0 && plan.cellW >= 40) ? px(TAG_TOP_INSET * plan.scale) : 0,
                  left: px(colX(idx % page.buildings.length)),
                  top: px(rowY(Math.floor(idx / page.buildings.length))),
                  width: px(plan.cellW), height: px(plan.cellH),
                  borderRadius: px(Math.min(4 * plan.scale, plan.cellW / 4, plan.cellH / 4)),
                  backgroundColor: cell.empty ? '#e9ecef' : (cell.bgColor || '#ffffff'),
                  ...(cell.effectColor ? { borderColor: cell.effectColor, borderWidth: px(Math.max(1, 1.5 * plan.scale)) } : {})
                }"
              >
                <template v-if="!cell.empty">
                  <span
                    v-if="cell.hasTerrace && plan.cellW >= 40"
                    class="pv-dot"
                    :style="{ width: px(5 * plan.scale), height: px(5 * plan.scale), top: px(2.5 * plan.scale), right: px(2.5 * plan.scale) }"
                  ></span>
                  <!-- ✅ 文字標籤帶：右上角，最多 2 個 + '+N'（格子過小則省略） -->
                  <div
                    v-if="cell.tags && cell.tags.length > 0 && plan.cellW >= 40"
                    class="pv-tags"
                    :style="{
                      top: px(2 * plan.scale), left: px(3 * plan.scale),
                      right: px((cell.hasTerrace ? 11 : 3) * plan.scale),
                      height: px(TAG_STRIP_H * plan.scale), gap: px(2 * plan.scale)
                    }"
                  >
                    <span
                      v-for="(tag, ti) in cell.tags.slice(0, 2)"
                      :key="ti"
                      class="pv-tag"
                      :style="{
                        backgroundColor: tag.bgColor, color: tag.textColor,
                        fontSize: px(plan.fonts.tag), height: px(TAG_CHIP_H * plan.scale), lineHeight: px(TAG_CHIP_H * plan.scale),
                        padding: `0 ${px(4 * plan.scale)}`, borderRadius: px(TAG_CHIP_H / 2 * plan.scale),
                        maxWidth: px(TAG_MAX_W * plan.scale)
                      }"
                    >{{ tag.text }}</span>
                    <span
                      v-if="cell.tags.length > 2"
                      class="pv-tag pv-tag-more"
                      :style="{
                        fontSize: px(plan.fonts.tag), height: px(TAG_CHIP_H * plan.scale), lineHeight: px(TAG_CHIP_H * plan.scale),
                        padding: `0 ${px(4 * plan.scale)}`, borderRadius: px(TAG_CHIP_H / 2 * plan.scale)
                      }"
                    >+{{ cell.tags.length - 2 }}</span>
                  </div>
                  <!-- 內容行：放不下時縮字（fitCellLines，與後端同公式） -->
                  <span
                    v-for="line in fitCellLines(cell, plan).lines"
                    :key="line.key"
                    class="pv-line"
                    :class="LINE_CLASS[line.key] || 'pv-sub'"
                    :style="{ fontSize: px(line.size), height: px(line.lineH), lineHeight: px(line.lineH) }"
                  >{{ line.text }}</span>
                </template>
              </div>

              <!-- 總銷統計（網格右側） -->
              <div
                v-if="plan.summary && summaryRows"
                class="pv-summary"
                :style="{ left: px(plan.summary.x), top: px(plan.summary.y), width: px(plan.summary.w) }"
              >
                <div
                  v-for="row in summaryRows"
                  :key="row.key"
                  class="pv-summary-row"
                  :class="{ highlight: row.highlight }"
                  :style="{ height: px(plan.summary.rowH), fontSize: px(plan.summary.font) }"
                >
                  <span class="pv-summary-label" :style="{ width: px(plan.summary.labelW) }">{{ row.label }}</span>
                  <span class="pv-summary-value" :style="{ width: px(plan.summary.valueW) }">{{ row.value }}</span>
                </div>
              </div>

              <!-- 圖例 -->
              <div
                v-if="legendItems.length > 0"
                class="pv-legend"
                :style="{
                  left: px(plan.margin), width: px(contentW),
                  top: px(plan.paperH - plan.margin - plan.legendH + 4)
                }"
              >
                <div
                  v-for="(row, r) in legendRows"
                  :key="'lr' + r"
                  class="pv-legend-row"
                  :style="{ height: px(plan.legendRowH), fontSize: px(plan.fonts.legend) }"
                >
                  <span v-for="item in row.items" :key="item.statusName" class="pv-legend-item">
                    <i :style="{ backgroundColor: item.colorCode || '#ffffff', width: px(10), height: px(10) }"></i>
                    {{ item.statusName }}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <v-alert
            v-if="plan.totalPages > PREVIEW_PAGE_LIMIT"
            type="info"
            variant="tonal"
            density="compact"
            class="mt-2"
          >
            預覽僅顯示前 {{ PREVIEW_PAGE_LIMIT }} 頁，下載的 PDF 仍包含全部 {{ plan.totalPages }} 頁。
          </v-alert>
        </div>
      </v-card-text>

      <v-divider />
      <v-card-actions class="pa-3">
        <v-spacer />
        <v-btn variant="text" @click="$emit('update:show', false)">關閉</v-btn>
        <template v-if="isPriceTemplate">
          <v-btn
            color="primary"
            variant="tonal"
            prepend-icon="mdi-file-excel-box"
            :loading="pricePanelRef?.excelBusy"
            @click="pricePanelRef?.downloadExcel()"
          >
            下載 Excel
          </v-btn>
          <v-btn
            color="primary"
            variant="flat"
            prepend-icon="mdi-file-pdf-box"
            :loading="pricePanelRef?.pdfBusy"
            @click="pricePanelRef?.downloadPdf()"
          >
            下載 PDF
          </v-btn>
        </template>
        <v-btn
          v-else
          color="primary"
          variant="flat"
          prepend-icon="mdi-file-pdf-box"
          :loading="isGenerating"
          @click="handleDownload"
        >
          下載 PDF
        </v-btn>
      </v-card-actions>
    </v-card>

    <v-snackbar v-model="snackbar.show" :color="snackbar.color" :timeout="4000" location="top">
      {{ snackbar.message }}
    </v-snackbar>
  </v-dialog>
</template>

<script setup>
import { ref, reactive, computed, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { saveAs } from 'file-saver';
import { generateSalesGridPdf } from '@/api';
import { buildPagePlan, groupLegendRows, fitCellLines, TAG_TOP_INSET } from '@/utils/salesGridLayout';
import { buildSalesSummaryRows, getHouseholdPrice } from '@/utils/salesGridSummary';
import { getUnitTags } from '@/utils/unitTags';
import { getUnitEffect } from '@/utils/unitEffects';
import SalesPriceSheetPanel from '@/components/salesGrid/SalesPriceSheetPanel.vue';

// 文字標籤帶尺寸（畫面 px 基準，乘 scale；與後端 salesGridDocument.js 同值）
const TAG_STRIP_H = 14;
const TAG_CHIP_H = 13;
const TAG_MAX_W = 48;

// 格內文字行的樣式（key 來自 salesGridLayout.js cellLines）
const LINE_CLASS = { unit: 'pv-unit', total: 'pv-total', sold: 'pv-sold' };

const PRICE_MODES = [
  { value: 'list', label: '表價' },
  { value: 'floor', label: '底價' },
  { value: 'transaction', label: '成交價' },
];

const props = defineProps({
  show: { type: Boolean, default: false },
  buildings: { type: Array, default: () => [] },   // 棟別（左→右）
  floors: { type: Array, default: () => [] },      // 樓層（高→低）
  gridData: { type: Object, default: () => ({}) }, // dataMap[floor][building] = household
  statusColorMap: { type: Object, default: () => new Map() },
  salesParameters: { type: Array, default: () => [] },
  viewMode: { type: String, default: 'sales' },    // 'sales' | 'quote'
  priceDisplayMode: { type: String, default: 'list' }, // 開啟時的預設價格：'list' | 'floor' | 'transaction'（sales 模式）
  projectName: { type: String, default: '' },
  projectId: { type: String, default: '' },
  displayType: { type: String, default: '住家' },  // '住家' | '店面'
  households: { type: Array, default: () => [] }, // 全案戶別（總銷統計用，不分住家/店面）
  parkings: { type: Array, default: () => [] },   // 全案車位（總銷統計用）
});

defineEmits(['update:show']);

const { smAndDown } = useDisplay();

const PREVIEW_PAGE_LIMIT = 60;
const PREVIEW_W = 660; // 預覽頁面顯示寬（px）

// --- 參數 state ---
const paper = ref('A4');
const orientation = ref('landscape');
const rowsPerPage = ref(1);
const colsPerPage = ref(1);
const priceMode = ref('list'); // 對話框內切換，不影響畫面網格
const content = reactive({ total: true, area: true, unit: true, terrace: true, tags: true, color: true, summary: true });
const isGenerating = ref(false);
const snackbar = reactive({ show: false, message: '', color: 'success' });
const generatedAt = ref('');

// 版型：'grid' 銷控網格｜'price' 價格表（報價模式只有銷控網格）
const template = ref('grid');
const pricePanelRef = ref(null);
const isPriceTemplate = computed(() => props.viewMode === 'sales' && template.value === 'price');
function showNotice({ message, color }) {
  snackbar.message = message;
  snackbar.color = color;
  snackbar.show = true;
}

// 開啟時重置為「全部塞一頁」預設
watch(() => props.show, (val) => {
  if (val) {
    paper.value = 'A4';
    orientation.value = 'landscape';
    rowsPerPage.value = Math.max(1, props.floors.length);
    colsPerPage.value = Math.max(1, props.buildings.length);
    priceMode.value = PRICE_MODES.some(m => m.value === props.priceDisplayMode) ? props.priceDisplayMode : 'list';
    content.total = true;
    content.area = true;
    content.unit = true;
    content.terrace = true;
    content.tags = true;
    content.color = true;
    content.summary = true;
    generatedAt.value = formatTaiwanNow();
  }
});

// 資料變動（例如樓層數）時把超界值夾回範圍
watch(() => props.floors.length, (n) => { if (rowsPerPage.value > n) rowsPerPage.value = Math.max(1, n); });
watch(() => props.buildings.length, (n) => { if (colsPerPage.value > n) colsPerPage.value = Math.max(1, n); });

function formatTaiwanNow() {
  const parts = new Intl.DateTimeFormat('zh-TW', {
    timeZone: 'Asia/Taipei',
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date());
  const get = (type) => parts.find(p => p.type === type)?.value || '';
  return `${get('year')}年${get('month')}月${get('day')}日 ${get('hour')}:${get('minute')}`;
}

// --- 資料組裝 ---
const statusField = computed(() => props.viewMode === 'quote' ? 'salesStatus_quote' : 'salesStatus_backend');
// 報價模式固定表價，且不顯示價格模式標註（空字串 → 頁首該欄整個省略）
const activePriceMode = computed(() => props.viewMode === 'sales' ? priceMode.value : 'list');
const priceModeLabel = computed(() => props.viewMode === 'quote'
  ? ''
  : (PRICE_MODES.find(m => m.value === priceMode.value)?.label || ''));
const titleSuffix = computed(() => props.displayType === '店面' ? '（店面）' : '');
const docTitle = computed(() => `${props.projectName}${titleSuffix.value} 銷控表`);

const legendItems = computed(() => {
  // 報價模式或不顯示網格顏色：不顯示銷控狀態顏色圖例（圖例高度歸零，網格空間變大）
  if (props.viewMode === 'quote' || !content.color) return [];
  return [...props.salesParameters]
    .filter(p => p.statusName)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map(p => ({ statusName: p.statusName, colorCode: p.colorCode || '#ffffff' }));
});

const fmtWan = (v) => Math.round(Number(v) || 0).toLocaleString('en-US');

// 每戶總價／單價：與畫面網格 getDisplayTotalPrice／calculateUnitPrice 同口徑
const getTotalPrice = (data) => Math.round(getHouseholdPrice(data, activePriceMode.value).total);
function getUnitPrice(data) {
  const area = parseFloat(data.area_house_ping);
  if (isNaN(area) || area === 0) return '-';
  return (getHouseholdPrice(data, activePriceMode.value).total / area).toFixed(2);
}

/**
 * 露臺戶拆分加註「房屋+露臺」（精簡：'1,100+134'）。
 * 取與顯示總價同一價格模式的欄位；成交價為單一議定價無拆分 → 不加註。
 */
function getTerraceBreakdown(data) {
  if (!(Number(data.area_terrace_ping) > 0)) return null;
  const mode = activePriceMode.value;
  const showTransaction = mode === 'transaction'
    && ['小訂', '補足', '簽約'].includes(data.salesStatus_backend) && data.price_transaction_house;
  if (showTransaction) return null;
  const useFloor = mode === 'floor' && data.price_floor_house_total;
  const house = useFloor ? data.price_floor_house_only : data.price_list_house_only;
  const terrace = useFloor ? data.price_floor_terrace : data.price_list_terrace;
  if (!Number(house) || !Number(terrace)) return null;
  return `${fmtWan(house)}+${fmtWan(terrace)}`;
}

function getCell(floor, building) {
  const data = props.gridData[floor]?.[building];
  if (!data) return { empty: true };
  const soldOnly = props.viewMode === 'quote' && data.salesStatus_quote === '已售';
  const cell = {
    unitId: data.unitId ?? '',
    bgColor: content.color ? (props.statusColorMap.get(data[statusField.value]) || '#ffffff') : '#ffffff',
    soldOnly,
    hasTerrace: content.terrace && Number(data.area_terrace_ping) > 0,
    // ✅ 文字標籤（右上角 chip，最多 2 個 + '+N'；後端照 text/bgColor/textColor 繪製）
    tags: content.tags ? getUnitTags(data).map(t => ({ text: t.text, bgColor: t.bgColor, textColor: t.textColor })) : [],
    // ✅ 網格邊框特效：PDF 無法動畫，以特效顏色畫一圈加粗實線邊框代替（跟隨「文字標籤」勾選）
    effectColor: content.tags ? (getUnitEffect(data)?.color || '') : '',
    lines: {},
  };
  if (!soldOnly) {
    if (content.total) {
      cell.lines.total = fmtWan(getTotalPrice(data)); // 紅色粗體、無「萬」
      if (content.terrace) {
        const breakdown = getTerraceBreakdown(data);
        if (breakdown) cell.lines.breakdown = breakdown;
      }
    }
    if (content.area) cell.lines.area = `${data.area_house_ping ?? '-'}坪`;
    if (content.unit) cell.lines.unit = `${getUnitPrice(data)}萬/坪`;
  }
  return cell;
}

// 總銷統計：僅銷控模式且勾選時產生（全案數字，不受住家/店面切換影響）
const summaryRows = computed(() => {
  if (props.viewMode !== 'sales' || !content.summary) return null;
  return buildSalesSummaryRows({
    households: props.households,
    parkings: props.parkings,
    priceDisplayMode: priceMode.value,
  });
});

const plan = computed(() => buildPagePlan({
  paper: paper.value,
  orientation: orientation.value,
  rowsPerPage: rowsPerPage.value,
  colsPerPage: colsPerPage.value,
  buildings: props.buildings,
  floors: props.floors,
  getCell,
  legendItems: legendItems.value,
  summaryRows: summaryRows.value,
}));

const contentW = computed(() => plan.value.paperW - plan.value.margin * 2);
const floorChunkCount = computed(() => Math.ceil(props.floors.length / Math.max(1, rowsPerPage.value)));
const buildingChunkCount = computed(() => Math.ceil(props.buildings.length / Math.max(1, colsPerPage.value)));
const previewPages = computed(() => plan.value.pages.slice(0, PREVIEW_PAGE_LIMIT));
const legendRows = computed(() => groupLegendRows(legendItems.value, contentW.value, plan.value.fonts.legend));

// --- 預覽座標（pt → px） ---
const zoom = computed(() => PREVIEW_W / plan.value.paperW);
function px(v) {
  return `${v * zoom.value}px`;
}
function colX(j) {
  const p = plan.value;
  return p.gridLeft + p.floorHeaderW + p.gapX + j * (p.cellW + p.gapX);
}
function rowY(i) {
  const p = plan.value;
  return p.gridTop + p.buildingHeaderH + p.gapY + i * (p.cellH + p.gapY);
}

// --- 下載 ---
function base64ToBlob(base64, mimeType) {
  const byteChars = atob(base64);
  const byteNumbers = new Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++) byteNumbers[i] = byteChars.charCodeAt(i);
  return new Blob([new Uint8Array(byteNumbers)], { type: mimeType });
}

async function handleDownload() {
  if (isGenerating.value) return;
  isGenerating.value = true;
  generatedAt.value = formatTaiwanNow();
  try {
    const p = plan.value;
    const layout = {
      paperW: p.paperW, paperH: p.paperH,
      margin: p.margin, headerH: p.headerH,
      legendH: p.legendH, legendRowH: p.legendRowH,
      floorHeaderW: p.floorHeaderW, buildingHeaderH: p.buildingHeaderH,
      cellW: p.cellW, cellH: p.cellH, gapX: p.gapX, gapY: p.gapY,
      gridLeft: p.gridLeft, gridTop: p.gridTop, scale: p.scale,
      fonts: p.fonts,
    };
    const doc = {
      projectName: props.projectName,
      titleSuffix: titleSuffix.value,
      generatedAt: generatedAt.value,
      priceModeLabel: priceModeLabel.value,
      layout,
      legend: legendItems.value,
      pages: p.pages,
    };
    // 總銷統計：未勾選或報價模式兩者都不帶
    if (p.summary && summaryRows.value?.length) {
      layout.summary = p.summary;
      doc.summary = summaryRows.value;
    }
    const payload = { projectId: props.projectId, doc };
    const result = await generateSalesGridPdf(payload);
    if (result?.status === 'success' && result.base64) {
      saveAs(base64ToBlob(result.base64, result.mimeType), result.fileName);
      snackbar.message = 'PDF 已下載';
      snackbar.color = 'success';
    } else {
      throw new Error(result?.message || '產製失敗');
    }
  } catch (e) {
    console.error('[SalesGridDownloadDialog] 下載失敗:', e);
    snackbar.message = e.message || '銷控表產製失敗，請稍後重試';
    snackbar.color = 'error';
  } finally {
    snackbar.show = true;
    isGenerating.value = false;
  }
}
</script>

<style scoped>
.params-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 24px;
  align-items: flex-end;
  margin-bottom: 12px;
}
.template-bar {
  margin-bottom: 12px;
}
.param-label {
  font-size: 12px;
  color: #666;
  margin-bottom: 4px;
}
.param-slider {
  min-width: 200px;
  flex: 1 1 200px;
}
.content-checks {
  display: flex;
  gap: 0 8px;
  flex-wrap: wrap;
}
.info-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 0;
  align-items: center;
  margin-bottom: 12px;
}
.preview-scroll {
  background: #eceff1;
  border-radius: 8px;
  padding: 16px;
  overflow-x: auto;
}
.preview-wrap {
  margin-bottom: 20px;
}
.preview-page-label {
  font-size: 12px;
  color: #666;
  margin-bottom: 4px;
}
.preview-page {
  position: relative;
  background: #fff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.25);
  overflow: hidden;
}
.pv-title {
  position: absolute;
  display: flex;
  align-items: center;
  font-weight: 700;
  color: #212121;
  white-space: nowrap;
  overflow: hidden;
}
.pv-meta {
  position: absolute;
  display: flex;
  align-items: center;
  color: #555;
  white-space: nowrap;
  overflow: hidden;
}
.pv-header-cell {
  position: absolute;
  background: #f5f5f5;
  display: flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  color: #212121;
  overflow: hidden;
  white-space: nowrap;
}
.pv-cell {
  position: absolute;
  border: 1px solid #d0d0d0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.pv-cell.empty {
  border-color: #e0e0e0;
}
.pv-line {
  display: block;
  flex: none;
  white-space: nowrap;
  color: #212121;
  text-align: center;
}
.pv-unit {
  font-weight: 700;
}
.pv-total {
  color: #C00000;
  font-weight: 700;
}
.pv-sub {
  color: #555;
}
.pv-sold {
  color: #d32f2f;
  font-weight: 700;
}
.pv-dot {
  position: absolute;
  border-radius: 50%;
  background: #2e7d32;
}
.pv-tags {
  position: absolute;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  overflow: hidden;
}
.pv-tag {
  display: inline-block;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  box-sizing: border-box;
}
.pv-tag-more {
  background: #eceff1;
  color: #455a64;
}
.pv-summary {
  position: absolute;
}
.pv-summary-row {
  display: flex;
  background: #ffffff;
  color: #212121;
  line-height: 1;
}
.pv-summary-row.highlight {
  background: #FFEB3B;
  color: #C00000;
}
.pv-summary-label,
.pv-summary-value {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  box-sizing: border-box;
  border-right: 1px solid #9e9e9e;
  border-bottom: 1px solid #9e9e9e;
  white-space: nowrap;
  overflow: hidden;
}
.pv-summary-label {
  border-left: 1px solid #9e9e9e;
}
.pv-summary-row:first-child > span {
  border-top: 1px solid #9e9e9e;
}
.pv-summary-label,
.pv-summary-row.highlight .pv-summary-value {
  font-weight: 700;
}
.pv-legend {
  position: absolute;
}
.pv-legend-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0;
}
.pv-legend-item {
  display: inline-flex;
  align-items: center;
  margin-right: 14px;
  color: #212121;
  white-space: nowrap;
}
.pv-legend-item i {
  display: inline-block;
  border: 1px solid #d0d0d0;
  margin-right: 4px;
}
</style>
