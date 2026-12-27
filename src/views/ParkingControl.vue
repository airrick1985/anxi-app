<template>
  <!-- 車位銷控視窗的「清單」分頁（components/parking/ParkingHubDialog.vue），標題與關閉鈕在視窗的共用標題列 -->
  <v-card class="d-flex flex-column" flat style="height: 100%; overflow: hidden;">
    <v-card-title class="d-flex align-center pe-2 flex-shrink-0">
       <template v-if="!mdAndUp && isSearching">
        <v-text-field
          v-model="search"
          density="compact"
          placeholder="搜尋 (可搜號碼、戶別、買方...)"
          prepend-inner-icon="mdi-arrow-left"
          @click:prepend-inner="isSearching = false"
          variant="solo-filled"
          autofocus
          flat
          hide-details
          single-line
        ></v-text-field>
      </template>
      
       <template v-else>
        <v-spacer></v-spacer>

        <template v-if="mdAndUp">
           <v-text-field
            v-model="search"
            density="compact"
            label="搜尋 (可搜號碼、戶別、買方...)"
            prepend-inner-icon="mdi-magnify"
            variant="solo-filled"
            flat
            hide-details
            single-line
            class="ms-4"
            style="max-width: 350px;"
          ></v-text-field>
        <v-tooltip location="bottom">
          <template v-slot:activator="{ props }">
            <v-btn
              v-bind="props"
              :color="activeFilterCount > 0 ? 'primary' : 'black'"
              variant="text"
              class="ms-2 me-2"
              @click="showFilterPanel = !showFilterPanel"
            >
              <v-badge :content="activeFilterCount" :model-value="activeFilterCount > 0" color="error" floating>
                <v-icon>mdi-filter-variant</v-icon>
              </v-badge>
            </v-btn>
          </template>
          <span>篩選條件</span>
        </v-tooltip>
      <v-tooltip location="bottom">
        <template v-slot:activator="{ props }">
          <v-btn
            v-bind="props"
            color="black"
            variant="text"
            icon="mdi-tray-arrow-down"
            class="me-2"
            @click="exportToExcel"
          ></v-btn>
        </template>
        <span>下載車位EXCEL資料</span>
      </v-tooltip>

     
      <v-tooltip location="bottom">
        <template v-slot:activator="{ props }">
          <v-btn
            v-bind="props"
            color="black"
            variant="text"
            icon="mdi-tray-arrow-up"
            @click="uploadDialog = true"
          ></v-btn>
        </template>
        <span>上傳車位EXCEL資料</span>
      </v-tooltip>

       <v-tooltip location="bottom">
        <template v-slot:activator="{ props }">
          <v-btn
            v-bind="props"
            v-if="isSystemAdmin"
            color="black"
            variant="text"
            icon="mdi-file-excel-outline"
            class="me-2"
            @click="exportAdminExcel"
           
          ></v-btn>
        </template>
        <span>匯出EXCEL(限系管)</span>
      </v-tooltip>
   
        </template>

        <template v-else>
          <!-- <v-btn icon="mdi-magnify" variant="text" @click="isSearching = true"></v-btn> -->
          <v-menu location="bottom end">
            <template v-slot:activator="{ props }">
              <v-btn v-bind="props" icon="mdi-dots-vertical" variant="text"></v-btn>
            </template>
            <v-list density="compact">
              <v-list-item @click="showFilterPanel = !showFilterPanel">
                <template v-slot:prepend>
                  <v-icon icon="mdi-filter-variant" color="primary"></v-icon>
                </template>
                <v-list-item-title>篩選條件{{ activeFilterCount > 0 ? `（${activeFilterCount}）` : '' }}</v-list-item-title>
              </v-list-item>
              <v-list-item @click="exportToExcel">
                <template v-slot:prepend>
                  <v-icon icon="mdi-file-excel" color="teal"></v-icon>
                </template>
                <v-list-item-title>匯出 EXCEL</v-list-item-title>
              </v-list-item>
              <v-list-item v-if="isSystemAdmin" @click="exportAdminExcel">
                <template v-slot:prepend>
                  <v-icon icon="mdi-file-excel-outline" color="orange"></v-icon>
                </template>
                <v-list-item-title>匯出EXCEL(管理員)</v-list-item-title>
              </v-list-item>
              <v-list-item @click="uploadDialog = true">
                <template v-slot:prepend>
                  <v-icon icon="mdi-upload" color="red-darken-2"></v-icon>
                </template>
                <v-list-item-title>上傳車位資料</v-list-item-title>
              </v-list-item>
            </v-list>
          </v-menu>
        </template>
        
        
      </template>
    </v-card-title>

    <v-divider></v-divider>

    <!-- 篩選面板 -->
    <v-expand-transition>
      <div v-if="showFilterPanel" class="filter-panel-container flex-shrink-0 px-4 px-md-10 pt-3">
        <v-card variant="outlined" class="bg-white pa-3">
          <v-row dense>
            <v-col cols="12" sm="6" md="3">
              <v-select
                v-model="filters.floors"
                :items="floorOptions"
                label="樓層 (多選)"
                multiple chips closable-chips clearable
                variant="outlined" density="compact" hide-details
                :menu-props="{ maxHeight: 320 }"
              ></v-select>
            </v-col>
            <v-col cols="12" sm="6" md="3">
              <v-select
                v-model="filters.types"
                :items="typeOptions"
                label="車位類型 (多選)"
                multiple chips closable-chips clearable
                variant="outlined" density="compact" hide-details
                :menu-props="{ maxHeight: 320 }"
              ></v-select>
            </v-col>
            <v-col cols="12" sm="6" md="3">
              <v-select
                v-model="filters.types2"
                :items="type2Options"
                label="車位形式 (多選)"
                multiple chips closable-chips clearable
                variant="outlined" density="compact" hide-details
                :menu-props="{ maxHeight: 320 }"
              ></v-select>
            </v-col>
            <v-col cols="12" sm="6" md="3">
              <v-select
                v-model="filters.statuses"
                :items="statusOptions"
                label="銷控後台狀態 (多選)"
                multiple chips closable-chips clearable
                variant="outlined" density="compact" hide-details
                :menu-props="{ maxHeight: 320 }"
              >
                <template v-slot:chip="{ props: chipProps, item }">
                  <v-chip v-bind="chipProps" variant="flat" class="status-chip" :style="statusStyle(item.raw === '可售' ? '' : item.raw)" size="small">{{ item.raw }}</v-chip>
                </template>
              </v-select>
            </v-col>
            <v-col cols="12" sm="6" md="3">
              <v-autocomplete
                v-model="filters.salespersons"
                :items="salespersonOptions"
                label="銷售人員 (多選)"
                multiple chips closable-chips clearable
                variant="outlined" density="compact" hide-details
                :menu-props="{ maxHeight: 320 }"
              ></v-autocomplete>
            </v-col>
            <v-col cols="12" sm="6" md="3">
              <v-select
                v-model="filters.buyerState"
                :items="buyerStateOptions"
                label="購買戶別"
                clearable
                variant="outlined" density="compact" hide-details
              ></v-select>
            </v-col>
            <v-col cols="12" sm="6" md="3">
              <div class="d-flex align-center ga-2">
                <v-text-field v-model.number="filters.priceListMin" label="表價 最小(萬)" type="number" variant="outlined" density="compact" hide-details></v-text-field>
                <span class="text-grey">~</span>
                <v-text-field v-model.number="filters.priceListMax" label="最大(萬)" type="number" variant="outlined" density="compact" hide-details></v-text-field>
              </div>
            </v-col>
            <v-col cols="12" sm="6" md="3">
              <div class="d-flex align-center ga-2">
                <v-text-field v-model.number="filters.priceTransMin" label="成交價 最小(萬)" type="number" variant="outlined" density="compact" hide-details></v-text-field>
                <span class="text-grey">~</span>
                <v-text-field v-model.number="filters.priceTransMax" label="最大(萬)" type="number" variant="outlined" density="compact" hide-details></v-text-field>
              </div>
            </v-col>
          </v-row>
          <div class="d-flex align-center justify-space-between flex-wrap ga-2 mt-3">
            <span class="text-caption text-grey-darken-1">
              符合條件：<strong class="text-primary">{{ filteredItems.length }}</strong> / {{ allItems.length }} 車
            </span>
            <v-btn
              variant="text" color="grey-darken-1" size="small"
              prepend-icon="mdi-filter-remove-outline"
              :disabled="activeFilterCount === 0"
              @click="clearFilters"
            >清除篩選</v-btn>
          </div>
        </v-card>
      </div>
    </v-expand-transition>

    <div ref="tableContainerRef" class="table-container flex-grow-1 pa-10">
      <v-data-table
         v-model:items-per-page="itemsPerPage"
        :headers="headers"
        :items="filteredItems"
        :loading="loading"
        class="elevation-1"
        item-value="docId"
        density="compact"
        hover
        :sort-by="[{ key: 'number', order: 'asc' }]"
        fixed-header
        height="calc(85vh - 60px)" 
        items-per-page-text="每頁數量："
        :page-text="'{0}-{1} 共 {2} 車'"
        :items-per-page-options="[{value: 10, title: '10'}, {value: 25, title: '25'}, {value: 50, title: '50'},{value: 100, title: '100'}, {value: -1, title: '全部'}]"
      >
        <!-- 頂部合計列：依目前搜尋／篩選結果加總 -->
        <template v-slot:body.prepend="{ columns }">
          <tr v-if="summaryRow" class="summary-row">
            <td
              v-for="col in columns"
              :key="`sum-${col.key}`"
              :class="`text-${col.align || 'start'}`"
            >
              <template v-if="col.key === 'floor'">合計</template>
              <template v-else-if="col.key === 'number'">{{ summaryRow.count }} 車</template>
              <template v-else-if="col.key === 'area'">{{ formatNumber(summaryRow.areaTotal, 2) }}</template>
              <template v-else-if="col.key === 'area_ping'">{{ formatNumber(summaryRow.areaPingTotal, 2) }}</template>
              <template v-else-if="col.key === 'price_list'">{{ formatPrice(summaryRow.priceListTotal) }}</template>
              <template v-else-if="col.key === 'price_floor'">
                <span class="text-red">{{ formatPrice(summaryRow.priceFloorTotal) }}</span>
              </template>
              <template v-else-if="col.key === 'price_transaction'">
                <span v-if="summaryRow.priceTransTotal > 0" class="text-success">{{ formatPrice(summaryRow.priceTransTotal) }}</span>
                <span v-else>-</span>
              </template>
              <template v-else-if="col.key === 'status_backend'">
                <span class="text-no-wrap">可售 {{ summaryRow.availableCount }}・已簽 {{ summaryRow.signedCount }}・已訂 {{ summaryRow.bookedCount }}・保留 {{ summaryRow.heldCount }}</span>
              </template>
            </td>
          </tr>
        </template>
        <template v-slot:item.price_list="{ value }">
          {{ formatPrice(value) }}
        </template>
        <template v-slot:item.price_floor="{ value }">
          {{ formatPrice(value) }}
        </template>
        <template v-slot:item.price_transaction="{ value }">
          {{ formatPrice(value) }}
        </template>
        <template v-slot:item.status_backend="{ value, item }">
          <div class="d-flex align-center flex-wrap" style="gap: 4px;">
            <v-chip variant="flat" class="status-chip" :style="statusStyle(value)" size="small">{{ value || '可售' }}</v-chip>
            <!-- 確定度層級：已簽約／已訂未簽／暫時保留 一眼可辨 -->
            <v-chip v-if="tierOf(item).occupied" size="x-small" variant="tonal" :color="tierOf(item).color">{{ tierOf(item).label }}</v-chip>
          </div>
        </template>
        <template v-slot:item.reservedUntil="{ value, item }">
          <span v-if="value" :class="isReservationOverdue(item) ? 'text-error font-weight-bold text-no-wrap' : 'text-no-wrap'">
            {{ toDateKey(value) }}<template v-if="isReservationOverdue(item)">（逾期）</template>
          </span>
          <span v-else>-</span>
        </template>
        <template v-slot:item.salesperson="{ value }">
          {{ formatSalespersons(value) }}
        </template>
        <template v-slot:item.actions="{ item }">
          <div class="d-flex align-center justify-center" style="gap: 10px;">
            <v-icon size="small" title="在圖上看" @click="emit('show-on-map', item)">mdi-map-marker-outline</v-icon>
            <v-icon size="small" title="編輯" @click="editItem(item)">mdi-pencil</v-icon>
          </div>
        </template>
      </v-data-table>
    </div>

    <!-- Mobile Floating Search Bar -->
    <div v-if="!mdAndUp" class="floating-search-container">
      <v-slide-y-reverse-transition>
        <v-text-field
          v-show="isSearching"
          v-model="search"
          placeholder="搜尋車位..."
          variant="solo"
          rounded="pill"
          density="default"
          hide-details
          prepend-inner-icon="mdi-magnify"
          clearable
          class="floating-search-field"
        >
          <template v-slot:append-inner>
            <v-btn icon="mdi-close" variant="text" size="small" @click="isSearching = false"></v-btn>
          </template>
        </v-text-field>
      </v-slide-y-reverse-transition>

      <v-fab
        v-show="!isSearching"
        icon="mdi-magnify"
        location="bottom end"
        size="large"
        app
        appear
        @click="isSearching = true"
      ></v-fab>
    </div>

    <ParkingSpotEditDialog v-model="dialog" :parking="editedItem" :tier-overrides="tierOverrides" :status-colors="statusColors" />


    <v-dialog v-model="uploadDialog" max-width="600px" persistent>
        <v-card>
            <v-card-title class="bg-red-darken-2">
                <span class="text-h5">上傳 Excel 更新車位資料</span>
            </v-card-title>
            <v-card-text class="pt-4" v-file-drop>

                <v-alert
                  type="warning"
                  color="error"
                  variant="tonal"
                  class="mb-4"
                  title="重要提示"
                  text="上傳的 Excel 將會根據「車位編號」覆蓋現有資料。為避免資料遺失，強烈建議您先匯出目前的資料作為備份。"
                ></v-alert>

                <v-btn 
                  color="teal" 
                  @click="exportToExcel" 
                  block 
                  class="mb-6"
                  prepend-icon="mdi-download"
                >
                  匯出目前車位資料 (備份)
                </v-btn>

                <v-file-input
                    v-model="uploadedFile"
                    label="選擇或拖曳 Excel 檔案"
                    accept=".xlsx, .xls"
                    variant="outlined"
                    density="compact"
                    :loading="isParsing"
                    @change="handleFileChange"
                ></v-file-input>

                <div v-if="blankedCount && !isUploading" class="blank-fields">
                  <v-checkbox v-model="clearBlank" :label="`空白格清空原資料（${blankedCount} 格）`" color="error" density="compact" hide-details></v-checkbox>
                  <div class="blank-fields-list">{{ blankedSummary }}</div>
                </div>

             <v-alert
             v-if="uploadMessage"
             :type="uploadMessageType"
             variant="tonal"
             class="mt-4 pre-wrap-alert" 
             density="compact"
           
           >
             {{ uploadMessage }}
           </v-alert>


            </v-card-text>
            <v-card-actions>
                <v-spacer></v-spacer>
                <v-btn color="grey" variant="text" @click="closeUploadDialog">取消</v-btn>
                <v-btn 
                  color="error" 
                  variant="flat" 
                  @click="uploadData" 
                  :loading="isUploading"
                  :disabled="parsedData.length === 0"
                >
                  確認上傳
                </v-btn>
            </v-card-actions>
        </v-card>
    </v-dialog>

  </v-card>
</template>

<script setup>
import { useDisplay } from 'vuetify';
import { ref, onMounted, onUnmounted, computed } from 'vue';
import { useUserStore } from '@/store/user';
import { useProjectStore } from '@/store/projectStore';
import { useToast } from 'vue-toastification';
import { listenToParkingLots, uploadParkingLots } from '@/api';
import { useSalesDataStore } from '@/store/salesDataStore';
// ✅ [效能] xlsx-js-style 約 1.3MB，只在匯出 / 上傳 Excel 時才動態載入，不再隨車位頁進入時下載
const loadXLSX = () => import('xlsx-js-style');
import { formatSalespersons, normalizeSalespersons } from '@/utils/salespersonUtils';
import ParkingSpotEditDialog from '@/components/ParkingSpotEditDialog.vue';
import { classifyCommitment, COMMITMENT_TIERS } from '@/utils/salesStatusGroups';
import { toDateKey, todayKey } from '@/composables/useParkingRatio';
import { useStickyHeaderOffset } from '@/composables/useStickyHeaderOffset';
import { spotColor } from '@/utils/parkingSpotCard';
import { toExcelValue, parseParkingRow, findBlankedFields } from '@/utils/parkingExcel';

// 接收 projectId 作為 prop
const props = defineProps({
  projectId: {
    type: String,
    required: true
  },
  // 開啟時帶入的搜尋關鍵字（房車比速覽、車位圖「在清單看」）
  initialSearch: {
    type: String,
    default: ''
  },
  // 建案在銷控設定指定的確定度層級覆蓋表 { 狀態名稱: tier }，與車位圖相同
  tierOverrides: {
    type: Object,
    default: () => ({})
  },
  // 狀態顏色設定，與車位圖相同
  statusColors: {
    type: Object,
    default: undefined
  }
});

// show-on-map：這一列的車位要在車位圖上定位
const emit = defineEmits(['show-on-map']);
const { mdAndUp } = useDisplay();
const isSearching = ref(false);
const userStore = useUserStore();
const projectStore = useProjectStore(); 
const toast = useToast();

//  =================================================================
// /  1.【核心修改】建立唯一的標頭定義來源 (Single Source of Truth)
//  =================================================================
const COLUMN_DEFINITIONS = [
    { key: 'floor', title: '樓層' },
     { 
        key: 'number', 
        title: '號碼',
        // 【新增】自訂排序函式，啟用數字感知排序 (Natural Sort)
        sort: (a, b) => String(a ?? '').localeCompare(String(b ?? ''), 'zh-TW', { numeric: true, sensitivity: 'base' })
    },
    { key: 'spotId', title: '車位編號' },
    { key: 'type', title: '車位類型' },
    { key: 'type2', title: '車位形式' },
    // 合約套印用（有獨立權狀／無獨立權狀）；空白時採建案設定的預設值。匯入時可省略此欄
    { key: 'deed_type', title: '車位權狀', optional: true },
    { key: 'size', title: '車位尺寸' },
    { key: 'area', title: '車位面積(m²)', align: 'end' },
    { key: 'area_ping', title: '車位面積_坪', align: 'end' },
    { key: 'price_list', title: '車位表價', align: 'end' },
    { key: 'price_floor', title: '車位底價', align: 'end' },   
    { key: 'price_transaction', title: '車位成交價', align: 'end' },
    { key: 'status_backend', title: '銷控後台狀態' },
    { key: 'reservedBy', title: '保留人' },
    { key: 'reservedUntil', title: '保留到期' },
    { key: 'status', title: '銷控狀態(報價系統)' },
    { key: 'buyerUnitId', title: '購買戶別' },
    { key: 'buyerName', title: '買方姓名' },
    { key: 'salesperson', title: '銷售人員' },
    { key: 'remarks', title: '備註', cellClass: 'text-truncate' },
    { key: 'actions', title: '操作', sortable: false, width: '96px', align: 'center', exportable: false },
];

//  =================================================================
// /  2. 從唯一定義來源，動態產生所有需要的變數
//  =================================================================

// 用於 v-data-table 的標頭
const headers = computed(() => COLUMN_DEFINITIONS);

// 過濾掉不需匯出/匯入的欄位 (例如 "操作")
const exportableColumns = COLUMN_DEFINITIONS.filter(c => c.exportable !== false);

// 用於中英文轉換的 mapping 物件
const fieldMapping = computed(() => Object.fromEntries(
    exportableColumns.map(col => [col.key, col.title])
));

// 用於匯出的中文標頭陣列
const chineseHeaders = computed(() => exportableColumns.map(c => c.title));

// 用於匯出的資料排序鍵名陣列
const exportOrder = computed(() => exportableColumns.map(c => c.key));


const projectName = computed(() => {
  return projectStore.idToNameMap[props.projectId] || '載入中...';
});

// 檢查是否為系統管理員或超級管理員
const isSystemAdmin = computed(() => {
  return userStore.user?.roles?.includes('系統管理員') || 
         userStore.user?.roles?.includes('超級管理員');
});

const search = ref('');
const itemsPerPage = ref(-1);
const loading = ref(true);
const allItems = ref([]);
let unsubscribe = null;
const dialog = ref(false);
const editedItem = ref({});
const uploadDialog = ref(false);
const uploadedFile = ref(null);
const parsedData = ref([]);
const isParsing = ref(false);
const isUploading = ref(false);
const uploadMessage = ref('');
const uploadMessageType = ref('success');

// =================================================================
// / 篩選功能
// =================================================================
const showFilterPanel = ref(false);

// 實測 thead 高度寫入 --sticky-header-height（表頭可能換行，不能寫死），讓合計列凍結在表頭正下方
const tableContainerRef = ref(null);
useStickyHeaderOffset(tableContainerRef);
const createEmptyFilters = () => ({
  floors: [],
  types: [],
  types2: [],
  statuses: [],
  salespersons: [],
  buyerState: null,          // 'has' | 'none' | null
  priceListMin: null,
  priceListMax: null,
  priceTransMin: null,
  priceTransMax: null,
});
const filters = ref(createEmptyFilters());

const buyerStateOptions = [
  { title: '有購買戶別', value: 'has' },
  { title: '無購買戶別', value: 'none' },
];

const hasText = (v) => v !== null && v !== undefined && String(v).trim() !== '';
const isNumInput = (v) => v !== null && v !== undefined && v !== '' && !isNaN(v);
const uniqueSorted = (values) => [...new Set(values.filter(hasText).map(v => String(v).trim()))]
  .sort((a, b) => a.localeCompare(b, 'zh-TW', { numeric: true, sensitivity: 'base' }));

const displayStatus = (item) => (hasText(item?.status_backend) ? String(item.status_backend).trim() : '可售');

const floorOptions = computed(() => uniqueSorted(allItems.value.map(i => i.floor)));
const typeOptions = computed(() => uniqueSorted(allItems.value.map(i => i.type)));
const type2Options = computed(() => uniqueSorted(allItems.value.map(i => i.type2)));
const statusOptions = computed(() => uniqueSorted(allItems.value.map(displayStatus)));
const salespersonOptions = computed(() => uniqueSorted(allItems.value.flatMap(i => normalizeSalespersons(i.salesperson))));

const activeFilterCount = computed(() => {
  const f = filters.value;
  let n = 0;
  if (f.floors.length) n++;
  if (f.types.length) n++;
  if (f.types2.length) n++;
  if (f.statuses.length) n++;
  if (f.salespersons.length) n++;
  if (f.buyerState) n++;
  if (isNumInput(f.priceListMin) || isNumInput(f.priceListMax)) n++;
  if (isNumInput(f.priceTransMin) || isNumInput(f.priceTransMax)) n++;
  return n;
});

const clearFilters = () => {
  filters.value = createEmptyFilters();
};

// 關鍵字搜尋：比對所有可匯出欄位的文字（銷售人員陣列先轉成文字）
const itemMatchesKeyword = (item, kw) => {
  if (!kw) return true;
  const haystack = exportableColumns
    .map(c => (c.key === 'salesperson' ? formatSalespersons(item.salesperson, '、', '') : item[c.key]))
    .filter(v => v !== null && v !== undefined && v !== '')
    .join(' ')
    .toLowerCase();
  return haystack.includes(kw);
};

const inRange = (value, min, max) => {
  const hasMin = isNumInput(min);
  const hasMax = isNumInput(max);
  if (!hasMin && !hasMax) return true;
  if (!isNumInput(value)) return false;
  const n = Number(value);
  if (hasMin && n < Number(min)) return false;
  if (hasMax && n > Number(max)) return false;
  return true;
};

const filteredItems = computed(() => {
  const f = filters.value;
  const kw = String(search.value || '').trim().toLowerCase();
  return allItems.value.filter(item => {
    if (f.floors.length && !f.floors.includes(String(item.floor ?? '').trim())) return false;
    if (f.types.length && !f.types.includes(String(item.type ?? '').trim())) return false;
    if (f.types2.length && !f.types2.includes(String(item.type2 ?? '').trim())) return false;
    if (f.statuses.length && !f.statuses.includes(displayStatus(item))) return false;
    if (f.salespersons.length) {
      const list = normalizeSalespersons(item.salesperson);
      if (!list.some(s => f.salespersons.includes(s))) return false;
    }
    if (f.buyerState === 'has' && !hasText(item.buyerUnitId)) return false;
    if (f.buyerState === 'none' && hasText(item.buyerUnitId)) return false;
    if (!inRange(item.price_list, f.priceListMin, f.priceListMax)) return false;
    if (!inRange(item.price_transaction, f.priceTransMin, f.priceTransMax)) return false;
    return itemMatchesKeyword(item, kw);
  });
});

// =================================================================
// / 合計列（依目前搜尋／篩選結果）
// =================================================================
// 確定度層級（與房車比速覽相同規則）
const tierOf = (item) => COMMITMENT_TIERS[classifyCommitment(item?.status_backend, props.tierOverrides)] || COMMITMENT_TIERS.available;
const isReservationOverdue = (item) => {
  if (tierOf(item).key !== 'held') return false;
  const key = toDateKey(item?.reservedUntil);
  return !!key && key < todayKey();
};

const summaryRow = computed(() => {
  const items = filteredItems.value;
  if (items.length === 0) return null;
  const acc = {
    count: items.length,
    areaTotal: 0,
    areaPingTotal: 0,
    priceListTotal: 0,
    priceFloorTotal: 0,
    priceTransTotal: 0,
    availableCount: 0,
    soldCount: 0,
    signedCount: 0,
    bookedCount: 0,
    heldCount: 0,
  };
  items.forEach(item => {
    acc.areaTotal += Number(item.area) || 0;
    acc.areaPingTotal += Number(item.area_ping) || 0;
    acc.priceListTotal += Number(item.price_list) || 0;
    acc.priceFloorTotal += Number(item.price_floor) || 0;
    acc.priceTransTotal += Number(item.price_transaction) || 0;
    const tier = tierOf(item).key;
    if (tier === 'available' || tier === 'released') acc.availableCount++;
    else if (tier === 'signed') { acc.signedCount++; acc.soldCount++; }
    else if (tier === 'booked') { acc.bookedCount++; acc.soldCount++; }
    else if (tier === 'held') acc.heldCount++;
  });
  return acc;
});

const formatNumber = (value, digits = 0) => {
  const n = Number(value);
  if (!Number.isFinite(n)) return '-';
  return new Intl.NumberFormat('zh-TW', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(n);
};


// =================================================================
// / 生命週期鉤子
// =================================================================
onMounted(() => {
  if (props.initialSearch) search.value = props.initialSearch;
  projectStore.fetchProjects();
  if (props.projectId) {
    loading.value = true;

    // ✅ [效能] 從銷控頁跳過來時，salesDataStore 已持有同一份 salesParkings，先用它立刻渲染首屏，
    // 監聽器第一批資料到達後再整批覆蓋（欄位對齊 listenToParkingLots：docId = 文件 ID，依車位編號排序）
    try {
      const cachedParkings = useSalesDataStore().getProjectData(props.projectId).parkings || [];
      if (cachedParkings.length > 0) {
        allItems.value = cachedParkings
          .map(p => ({ docId: p.id, ...p }))
          .sort((a, b) => String(a.spotId ?? '').localeCompare(String(b.spotId ?? ''), 'zh-TW', { numeric: true }));
        loading.value = false;
      }
    } catch (e) {
      console.warn('[ParkingControl] 讀取銷控快取車位失敗（忽略）:', e?.message || e);
    }

    unsubscribe = listenToParkingLots(
      props.projectId,
      (data) => {
        allItems.value = data;
        if (loading.value) loading.value = false;
      },
      (error) => {
        toast.error(`讀取車位資料失敗: ${error.message}`);
        loading.value = false;
      }
    );
  } else {
    toast.error('無法獲取建案資訊，請返回上一頁。');
    loading.value = false;
  }
});

onUnmounted(() => {
  if (unsubscribe) {
    unsubscribe();
  }
});

// =================================================================
// / 方法
// =================================================================
// 由車位銷控視窗呼叫：車位圖「在清單看」時帶入搜尋關鍵字
const setSearch = (text) => { search.value = String(text ?? ''); };
defineExpose({ setSearch });

const editItem = (item) => {
  editedItem.value = { ...item };
  dialog.value = true;
};

// 與車位圖的後台狀態同色
const statusStyle = (status) => {
  const { backgroundColor, textColor } = spotColor(props.statusColors, 'backend', { status_backend: status }, props.tierOverrides);
  return { backgroundColor, color: textColor };
};

const formatPrice = (value) => {
  if (value === null || value === undefined || value === '') return '-';
  if(isNaN(value)) return '-';
  return `${new Intl.NumberFormat().format(value)} 萬`;
};

const exportToExcel = async () => {
    const XLSX = await loadXLSX();
    if (allItems.value.length === 0) {
        toast.info('目前沒有資料可匯出。');
        return;
    }
    const sortedItems = [...allItems.value].sort((a, b) => {
        return String(a.number ?? '').localeCompare(String(b.number ?? ''), 'zh-TW', { numeric: true, sensitivity: 'base' });
    });

    const dataAsArray = sortedItems.map(item => {
        return exportOrder.value.map(key => toExcelValue(item[key]));
    });

    const warningRow = ['注意：為確保資料能正確重新上傳，請勿修改第二列的標頭名稱。'];
    const dataWithHeader = [warningRow, chineseHeaders.value, ...dataAsArray];
    const ws = XLSX.utils.aoa_to_sheet(dataWithHeader);

    const warningStyle = { font: { color: { rgb: "FFFF0000" }, bold: true }, fill: { fgColor: { rgb: "FFFFFF00" } } };
    ws['A1'].s = warningStyle;
    
    if (!ws['!merges']) ws['!merges'] = [];
    ws['!merges'].push({ s: { r: 0, c: 0 }, e: { r: 0, c: exportOrder.value.length - 1 } });

    const headerStyle = { font: { bold: true }, fill: { fgColor: { rgb: "FFD3D3D3" } } };
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let C = range.s.c; C <= range.e.c; ++C) {
        const address = XLSX.utils.encode_cell({ r: 1, c: C });
        if(ws[address]) {
            ws[address].s = headerStyle;
        }
    }
    ws['!freeze'] = { ySplit: 2 };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, '車位資料');
    const exportFileName = projectName.value || 'unknown-project';
    XLSX.writeFile(wb, `${exportFileName}_車位資料備份_${new Date().toISOString().slice(0, 10)}.xlsx`);
};

// 管理員專用：匯出所有原始欄位的 Excel
const exportAdminExcel = async () => {
    const XLSX = await loadXLSX();
    if (allItems.value.length === 0) {
        toast.info('目前沒有資料可匯出。');
        return;
    }

    // 取得第一個項目的所有欄位作為標頭（使用英文原始欄位名）
    const firstItem = allItems.value[0];
    const allFields = Object.keys(firstItem);
    
    // 按車位編號排序
    const sortedItems = [...allItems.value].sort((a, b) => {
        return String(a.number ?? '').localeCompare(String(b.number ?? ''), 'zh-TW', { numeric: true, sensitivity: 'base' });
    });

    // 將資料轉換為二維陣列，保持原始格式
    const dataAsArray = sortedItems.map(item => {
        return allFields.map(field => {
            const value = toExcelValue(item[field]);
            // 保持原始格式：數字保持數字，空值保持空值，布林值保持布林值
            if (value === null || value === undefined) {
                return '';  // 空值顯示為空白
            }
            return value;  // 其他值保持原樣
        });
    });

    // 建立 Excel 工作表
    const dataWithHeader = [allFields, ...dataAsArray];  // 使用英文欄位名作為標頭
    const ws = XLSX.utils.aoa_to_sheet(dataWithHeader);

    // 設定標頭樣式
    const headerStyle = { 
        font: { bold: true, color: { rgb: "FFFFFF" } }, 
        fill: { fgColor: { rgb: "FF4472C4" } }  // 藍色背景
    };
    
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let C = range.s.c; C <= range.e.c; ++C) {
        const address = XLSX.utils.encode_cell({ r: 0, c: C });
        if(ws[address]) {
            ws[address].s = headerStyle;
        }
    }

    // 凍結第一列標頭
    ws['!freeze'] = { ySplit: 1 };
    
    // 建立工作簿並匯出
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'salesParkings_Raw_Data');
    
    const exportFileName = projectName.value || 'unknown-project';
    const timestamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '_');
    XLSX.writeFile(wb, `${exportFileName}_管理員原始資料_${timestamp}.xlsx`);
    
    toast.success(`已匯出 ${sortedItems.length} 筆原始資料`);
};

const closeUploadDialog = () => {
    uploadDialog.value = false;
    uploadedFile.value = null;
    parsedData.value = [];
    uploadMessage.value = '';
    clearBlank.value = false;
};

// 檔案裡空白、但系統有資料的欄位：由使用者決定要清空還是維持原資料
const clearBlank = ref(false);
const blankedFields = computed(() => findBlankedFields(parsedData.value, allItems.value));
const blankedSummary = computed(() => {
    const counts = {};
    Object.values(blankedFields.value).flat().forEach(key => { counts[key] = (counts[key] || 0) + 1; });
    return Object.entries(counts).map(([key, count]) => `${fieldMapping.value[key] || key} ${count}`).join('、');
});
const blankedCount = computed(() => Object.values(blankedFields.value).flat().length);

const handleFileChange = () => {
    uploadMessage.value = ''; 
    clearBlank.value = false;
    const file = uploadedFile.value;
    if (!file) {
        parsedData.value = [];
        return;
    }
    isParsing.value = true;
    const reader = new FileReader();
    reader.onload = async (e) => {
        try {
            const XLSX = await loadXLSX();
            const data = new Uint8Array(e.target.result);
            const workbook = XLSX.read(data, { type: 'array' });
            const sheetName = workbook.SheetNames[0];
            const worksheet = workbook.Sheets[sheetName];
            
            // ========================================================
            // 智能檔案格式檢測：支援一般匯出和管理員匯出兩種格式
            // ========================================================
            
            let dataAsArrays, isAdminFormat = false;
            
            // 先嘗試從第一行讀取（管理員格式）
            const adminFormatData = XLSX.utils.sheet_to_json(worksheet, { header: 1, range: 0 });
            
            // 再嘗試從第二行讀取（一般格式，跳過警告行）
            const normalFormatData = XLSX.utils.sheet_to_json(worksheet, { header: 1, range: 1 });
            
            // 檢測是否為管理員格式
            if (adminFormatData.length > 0) {
                const firstRowHeaders = adminFormatData[0].map(h => String(h || '').trim());
                const englishFieldsCount = exportOrder.value.filter(field => firstRowHeaders.includes(field)).length;
                
                // 如果第一行包含一定數量的英文欄位名，判定為管理員格式
                if (englishFieldsCount >= Math.min(5, exportOrder.value.length * 0.5)) {
                    dataAsArrays = adminFormatData;
                    isAdminFormat = true;
                    console.log('檢測到管理員格式 Excel 檔案');
                } else {
                    dataAsArrays = normalFormatData;
                    console.log('檢測到一般格式 Excel 檔案');
                }
            } else {
                dataAsArrays = normalFormatData;
            }

            // 至少要有一行標頭
            if (dataAsArrays.length < 1) {
                throw new Error(`檔案格式錯誤或為空檔案`);
            }
            
            // 根據檔案格式進行不同的標頭驗證
            const uploadedHeaders = dataAsArrays[0].map(h => String(h || '').trim());
            let requiredHeaders, headerMapping;
            
            if (isAdminFormat) {
                // 管理員格式：只驗證核心必要欄位，允許額外欄位
                const coreRequiredFields = ['spotId', 'number', 'floor', 'size'];
                requiredHeaders = coreRequiredFields;
                headerMapping = {}; // 管理員格式不需要固定的 mapping
                
                console.log('使用管理員格式驗證，核心必要欄位:', requiredHeaders);
                console.log('檢測到的所有欄位:', uploadedHeaders);
            } else {
                // 一般格式：使用中文標頭驗證（optional 欄位可省略，相容新增欄位前匯出的舊檔）
                requiredHeaders = exportableColumns.filter(c => !c.optional).map(c => c.title);
                headerMapping = exportOrder.value.reduce((map, field, index) => {
                    map[chineseHeaders.value[index]] = index;
                    return map;
                }, {});
                
                console.log('使用一般格式驗證，必要欄位:', requiredHeaders);
            }

            // 找出缺少的標頭
            const missingHeaders = requiredHeaders.filter(h => !uploadedHeaders.includes(h));
            
            // 標頭驗證
            if (isAdminFormat) {
                // 管理員格式：只檢查必要欄位是否存在，允許額外欄位
                if (missingHeaders.length > 0) {
                    let errorMessage = `檔案標頭不符（檢測為管理員格式）。`;
                    errorMessage += `\n缺少核心必要標頭: ${missingHeaders.join('、')}`;
                    errorMessage += `\n\n建議解決方案:`;
                    errorMessage += `\n1. 確認檔案包含核心欄位: ${requiredHeaders.join('、')}`;
                    errorMessage += `\n2. 使用系統管理員匯出功能重新產生範本`;
                    throw new Error(errorMessage);
                }
                console.log(`✓ 管理員格式驗證通過，包含 ${uploadedHeaders.length} 個欄位`);
            } else {
                // 一般格式：嚴格檢查標頭完全匹配
                const extraHeaders = uploadedHeaders.filter(h => h && !chineseHeaders.value.includes(h));
                
                if (missingHeaders.length > 0 || extraHeaders.length > 0) {
                    let errorMessage = `檔案標頭不符（檢測為一般格式）。`;
                    if (missingHeaders.length > 0) {
                        errorMessage += `\n缺少必要標頭: ${missingHeaders.join('、')}`;
                    }
                    if (extraHeaders.length > 0) {
                        errorMessage += `\n發現非預期標頭: ${extraHeaders.join('、')}`;
                    }
                    errorMessage += `\n\n建議解決方案:`;
                    errorMessage += `\n1. 使用系統一般匯出功能重新產生範本`;
                    errorMessage += `\n2. 確認標頭格式與系統要求一致`;
                    throw new Error(errorMessage);
                }
                console.log(`✓ 一般格式驗證通過，標頭完全符合要求`);
            }

            const dataRows = dataAsArrays.slice(1);

            const nonEmptyRows = dataRows.filter(row => 
                row.some(cell => cell !== null && cell !== undefined && cell !== '')
            );

            // 根據檔案格式進行不同的資料解析
            let jsonDataWithEnglishKeys;
            
            if (isAdminFormat) {
                // 管理員格式：接受所有欄位，直接按英文欄位名對應
                const columns = uploadedHeaders.map((header, index) => [header, index]);
                jsonDataWithEnglishKeys = nonEmptyRows.map(rowArray => parseParkingRow(rowArray, columns));
                
                console.log(`管理員格式解析完成，共 ${jsonDataWithEnglishKeys.length} 筆資料，包含 ${uploadedHeaders.length} 個欄位`);
            } else {
                // 一般格式：中文標頭轉英文欄位名（依標頭名稱對應欄位，檔案沒有的 optional 欄位不送出，保留既有值）
                const columnIndexByKey = exportableColumns
                    .map(c => [c.key, uploadedHeaders.indexOf(c.title)])
                    .filter(([, index]) => index >= 0);
                jsonDataWithEnglishKeys = nonEmptyRows.map(rowArray => parseParkingRow(rowArray, columnIndexByKey));
                
                console.log(`一般格式解析完成，共 ${jsonDataWithEnglishKeys.length} 筆資料`);
            }

            parsedData.value = jsonDataWithEnglishKeys;
            uploadMessageType.value = 'success';
            uploadMessage.value = `成功解析 ${jsonDataWithEnglishKeys.length} 筆資料（${isAdminFormat ? '管理員格式' : '一般格式'}），可以開始上傳。`;
            
        } catch (err) {
            uploadMessageType.value = 'error';
            uploadMessage.value = err.message || '解析檔案失敗，請使用系統匯出的範本。';
            parsedData.value = [];
        } finally {
            isParsing.value = false;
        }
    };
    reader.readAsArrayBuffer(file);
};

const uploadData = async () => {
    if (parsedData.value.length === 0) {
        uploadMessageType.value = 'warning';
        uploadMessage.value = '沒有可上傳的資料。';
        return;
    }
    isUploading.value = true;
    uploadMessage.value = '';
    const keptBlank = clearBlank.value ? 0 : blankedCount.value;
    try {
        const result = await uploadParkingLots(props.projectId, parsedData.value, clearBlank.value ? blankedFields.value : {});
        
        if (result.status === 'success') {
          uploadMessageType.value = 'success';
          uploadMessage.value = (result.message || '車位資料已成功上傳更新！') + (keptBlank ? `\n空白 ${keptBlank} 格維持原資料` : '');
          setTimeout(() => {
            closeUploadDialog();
          }, 2000); 
        } else {
          throw new Error(result.message || '發生未知錯誤');
        }
    } catch (err) {
        uploadMessageType.value = 'error';
        uploadMessage.value = `上傳失敗: ${err.message}`;
    } finally {
        isUploading.value = false;
    }
};


</script>


<style scoped>
/* 狀態底色取自車位圖的顏色設定，淺色也要看得出範圍 */
.status-chip { border: 1px solid rgba(0, 0, 0, 0.22); }
.blank-fields-list { padding-left: 40px; font-size: 13.5px; color: #6e6e73; line-height: 1.5; }
.table-container {
  overflow-y: auto;
}
:deep(tbody tr:hover) {
    background-color: #E3F2FD !important;
}

/* 頂部合計列：凍結在表頭正下方（top = Vuetify 依 density 定義的表頭高度） */
:deep(tr.summary-row > td) {
  background-color: #f0f0f0 !important;
  font-weight: 700 !important;
  color: #1a3a6e !important;
  border-bottom: 2px solid #c0c0c0 !important;
  white-space: nowrap;
  /* !important：壓過 Vuetify .v-table--hover > ... > tbody > tr > td { position: relative } */
  position: sticky !important;
  /* thead 實際高度由 useStickyHeaderOffset 量測寫入；未量到時退回 Vuetify 的密度表頭高度 */
  top: var(--sticky-header-height, var(--v-table-header-height, 40px));
  z-index: 1;
}
:deep(tr.summary-row:hover > td) {
  background-color: #e6e6e6 !important;
  cursor: default;
}
.text-truncate {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}
.pre-wrap-alert {
   white-space: pre-wrap;
}

/* Floating Search for Mobile */
.floating-search-container {
  position: fixed;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  width: 90%;
  max-width: 500px;
  z-index: 100;
  pointer-events: none; /* Allow clicks to pass through container */
}

.floating-search-field {
  pointer-events: auto; /* Enable clicks on the text field */
  box-shadow: 0 8px 20px rgba(0,0,0,0.2);
}
</style>