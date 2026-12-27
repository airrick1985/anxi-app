<template>
  <!--
    車位銷控視窗：把車位圖、車位清單、圖面設定收在同一個全螢幕視窗的三個分頁。
    蓋在銷控系統上，關掉就回到原本的網格，不離開頁面。
    報價系統只有車位圖，不顯示分頁。
  -->
  <v-dialog
    :model-value="modelValue"
    fullscreen
    transition="dialog-bottom-transition"
    @update:model-value="onDialogToggle"
    @after-leave="resetContent"
  >
    <v-card class="phub">
      <div class="phub-head">
        <div class="phub-lead">
          <button class="phub-close" title="關閉" @click="requestClose">
            <v-icon size="22">mdi-close</v-icon>
          </button>
          <span class="phub-title">{{ title }}</span>
        </div>
        <div v-if="showTabs" class="mac-form-seg phub-tabs" role="tablist">
          <button
            v-for="t in TABS"
            :key="t.key"
            role="tab"
            :aria-selected="tab === t.key"
            :class="['mac-form-seg-btn', { 'is-active': tab === t.key }]"
            @click="switchTab(t.key)"
          >{{ t.label }}</button>
        </div>
      </div>

      <div v-if="contentAlive" class="phub-body">
        <!-- 車位圖：車位資料即時更新，切走再回來不必重新載入，樓層與縮放都保留 -->
        <div v-if="mapMounted" v-show="tab === 'map'" class="phub-pane phub-pane--map">
          <div v-if="mapLoading" class="phub-state">
            <v-progress-circular indeterminate color="#0071e3" size="48"></v-progress-circular>
            <p>載入車位圖⋯</p>
          </div>
          <div v-else-if="!activePlan" class="phub-state">
            <v-icon size="56" color="grey">mdi-map-outline</v-icon>
            <p>尚未建立車位圖</p>
            <button v-if="showTabs" class="mac-btn mac-btn--primary mac-btn--lg" @click="switchTab('settings')">前往圖面設定</button>
          </div>
          <ParkingCanvas
            v-else
            ref="canvasRef"
            :key="mapVersion"
            :project-id="projectId"
            :floor-plan="activePlan"
            :tier-overrides="tierOverrides"
            :preview-mode="true"
            :show-tools="true"
            v-model:display-mode="displayMode"
            :allow-import="false"
            :allow-adjust-all="false"
            :show-status-toggle="viewMode === 'sales'"
            :context-mode="viewMode"
            :text-styles="textStyles"
            :status-colors="statusColors"
            :header-title="title"
            hide-header-lead
            :show-list-link="showTabs"
            :focus-parking-id="focusParkingId"
            style="height: 100%; width: 100%;"
            @floor-switched="onFloorSwitched"
            @show-in-list="showInList"
          >
            <template v-if="showTabs" #header-extra>
              <v-menu v-model="colorMenu" :close-on-content-click="false" location="bottom end" offset="6">
                <template #activator="{ props: menuProps }">
                  <button v-bind="menuProps" :class="['mac-btn', 'phub-color', { 'is-active': colorMenu }]" title="設定狀態顏色">
                    <v-icon size="20">mdi-palette-outline</v-icon> 顏色
                  </button>
                </template>
                <StatusColorEditor
                  v-model="statusColorStore.colors"
                  :mode="displayMode"
                  :used-statuses="canvasRef?.usedStatuses"
                  :tier-overrides="tierOverrides"
                  @close="colorMenu = false"
                />
              </v-menu>
            </template>
          </ParkingCanvas>
        </div>

        <!-- 清單：第一次切到才載入，之後保留搜尋與篩選條件 -->
        <div v-if="listMounted" v-show="tab === 'list'" class="phub-pane">
          <ParkingControl
            ref="listRef"
            :project-id="projectId"
            :initial-search="listInitialSearch"
            :tier-overrides="tierOverrides"
            :status-colors="statusColors"
            @show-on-map="showOnMap"
          />
        </div>

        <div v-if="tab === 'settings'" class="phub-pane">
          <ParkingFloorplanManager
            :project-id="projectId"
            :tier-overrides="tierOverrides"
            @changed="mapStale = true"
            @dirty-change="settingsDirty = $event"
          />
        </div>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { ref, computed, watch, defineAsyncComponent, nextTick } from 'vue';
import { useToast, POSITION } from 'vue-toastification';
import ParkingCanvas from '@/components/ParkingCanvas.vue';
import { getFloorPlansAPI } from '@/api';
import { useStatusColorStore } from '@/store/statusColorStore';

// 清單與圖面設定只有銷控系統會用到，報價系統不必下載
const ParkingControl = defineAsyncComponent(() => import('@/views/ParkingControl.vue'));
const ParkingFloorplanManager = defineAsyncComponent(() => import('@/views/ParkingFloorplanManager.vue'));
const StatusColorEditor = defineAsyncComponent(() => import('@/components/StatusColorEditor.vue'));

const TABS = [
  { key: 'map', label: '車位圖' },
  { key: 'list', label: '清單' },
  { key: 'settings', label: '圖面設定' },
];

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  projectId: { type: String, default: '' },
  projectName: { type: String, default: '' },
  // sales＝銷控系統（三個分頁）；quote＝報價系統（只有車位圖、銷售狀態）
  viewMode: { type: String, default: 'sales' },
  tierOverrides: { type: Object, default: undefined },
  textStyles: { type: Object, default: undefined },
  statusColors: { type: Object, default: undefined },
});
const emit = defineEmits(['update:modelValue']);

const toast = useToast();

const showTabs = computed(() => props.viewMode === 'sales');
const title = computed(() => `${props.projectName || ''} 車位銷控`.trim());

const tab = ref('map');
const contentAlive = ref(false);

// ---- 車位圖 ----
const floorPlans = ref([]);
const activePlan = ref(null);
const mapLoading = ref(false);
const mapMounted = ref(false);
// 圖面設定改過（或還沒載入過）時才需要重新載入；重新載入後 mapVersion 加一，讓車位圖重新掛載
const mapStale = ref(true);
const mapVersion = ref(0);
const displayMode = ref('backend');
const focusParkingId = ref('');
let mapLoadSeq = 0;

const floorOf = (plan) => {
  const f = plan?.floor;
  return String((f && typeof f === 'object' ? f.value : f) ?? '').trim();
};

const fetchPlans = async () => {
  const result = await getFloorPlansAPI(props.projectId);
  const plans = result?.status === 'success' && Array.isArray(result.data) ? [...result.data] : [];
  return plans.sort((a, b) => floorOf(a).localeCompare(floorOf(b), 'zh-Hant', { numeric: true }));
};
// 換上新的樓層清單，留在原本那一層
const setPlans = (plans) => {
  floorPlans.value = plans;
  activePlan.value = plans.find(p => p.id === activePlan.value?.id) || plans[0] || null;
  mapLoading.value = false;
  mapStale.value = false;
  mapVersion.value++;
};

// ---- 狀態顏色 ----
const statusColorStore = useStatusColorStore();
const canvasRef = ref(null);
const colorMenu = ref(false);
// 設定還沒載入成功時不開放編輯，否則改了也存不進去
watch(colorMenu, async (open) => {
  if (!open) return;
  await statusColorStore.fetchColors(props.projectId);
  if (statusColorStore.currentProjectId === props.projectId) return;
  colorMenu.value = false;
  toast.error('狀態顏色載入失敗，請稍後再試', { position: POSITION.BOTTOM_CENTER });
});

// 重新載入樓層清單，留在原本那一層
const loadMap = async () => {
  const seq = ++mapLoadSeq;
  mapLoading.value = true;
  try {
    const plans = await fetchPlans();
    if (seq !== mapLoadSeq) return;
    setPlans(plans);
    if (!plans.length && !showTabs.value) {
      // 報價系統沒有圖面設定可去，直接關閉
      toast.error('此建案尚未建立車位圖', { position: POSITION.BOTTOM_CENTER });
      emit('update:modelValue', false);
    }
  } catch (error) {
    if (seq !== mapLoadSeq) return;
    floorPlans.value = [];
    activePlan.value = null;
    toast.error(`載入車位圖失敗: ${error.message}`, { position: POSITION.BOTTOM_CENTER });
    if (!showTabs.value) emit('update:modelValue', false);
  } finally {
    if (seq === mapLoadSeq) mapLoading.value = false;
  }
};

const onFloorSwitched = (plan) => {
  focusParkingId.value = '';
  activePlan.value = plan;
};

// ---- 清單 ----
const listMounted = ref(false);
const listInitialSearch = ref('');
const listRef = ref(null);

const openList = (search) => {
  if (search != null) {
    listInitialSearch.value = String(search);
    // 已掛載過：直接改搜尋字；還沒掛載：由 initial-search 帶入
    listRef.value?.setSearch?.(search);
  }
  listMounted.value = true;
};

// ---- 圖面設定 ----
const settingsDirty = ref(false);
const confirmLeaveSettings = () => {
  if (tab.value !== 'settings' || !settingsDirty.value) return true;
  return window.confirm('圖面設定有未儲存的變更，確定要離開嗎？');
};

// ---- 分頁切換 ----
const enterTab = (key, { search } = {}) => {
  if (key === 'list') openList(search);
  tab.value = key;
  if (key === 'map') {
    mapMounted.value = true;
    if (mapStale.value) loadMap();
  }
};

const switchTab = (key) => {
  if (key === tab.value) return;
  if (!showTabs.value && key !== 'map') return;
  if (!confirmLeaveSettings()) return;
  settingsDirty.value = false;
  focusParkingId.value = '';
  enterTab(key);
};

// 清單「在圖上看」：切到車位圖、該車位的樓層，並把車位標出來
// 該樓層還沒有車位圖就留在清單
const locating = ref(false);
const showOnMap = async (item) => {
  if (locating.value) return;
  const floor = String(item?.floor ?? '').trim();
  locating.value = true;
  try {
    const stale = mapStale.value;
    const seq = stale ? ++mapLoadSeq : mapLoadSeq;
    const plans = stale ? await fetchPlans() : floorPlans.value;
    if (seq !== mapLoadSeq || tab.value !== 'list') return;
    if (stale) setPlans(plans);
    const plan = plans.find(p => floorOf(p) === floor);
    if (!plan) {
      toast.info(`${floor || '這個樓層'} 還沒有車位圖`, { position: POSITION.BOTTOM_CENTER });
      return;
    }
    activePlan.value = plan;
    focusParkingId.value = String(item?.docId || item?.id || '');
    mapMounted.value = true;
    tab.value = 'map';
  } catch (error) {
    toast.error(`載入車位圖失敗: ${error.message}`, { position: POSITION.BOTTOM_CENTER });
  } finally {
    locating.value = false;
  }
};

// 車位圖「在清單看」：切到清單並搜尋這個車位
const showInList = (parking) => {
  focusParkingId.value = '';
  enterTab('list', { search: parking?.spotId || parking?.number || '' });
};

// ---- 開關 ----
const open = ({ tab: wantedTab = 'map', search } = {}) => {
  const key = showTabs.value && TABS.some(t => t.key === wantedTab) ? wantedTab : 'map';
  displayMode.value = props.viewMode === 'quote' ? 'sales' : 'backend';
  focusParkingId.value = '';
  settingsDirty.value = false;
  contentAlive.value = true;
  emit('update:modelValue', true);
  // 已開著（例如從車位表再點一次）也照樣切到指定分頁
  nextTick(() => enterTab(key, { search }));
};

const requestClose = () => {
  if (!confirmLeaveSettings()) return;
  settingsDirty.value = false;
  emit('update:modelValue', false);
};

// ESC 或其他由 v-dialog 發出的關閉：一樣先確認未儲存的變更
const onDialogToggle = (value) => {
  if (value) emit('update:modelValue', true);
  else requestClose();
};

// 關閉動畫結束後卸載內容，下次開啟重新載入
const resetContent = () => {
  if (props.modelValue) return;
  mapLoadSeq++;
  contentAlive.value = false;
  listMounted.value = false;
  listInitialSearch.value = '';
  floorPlans.value = [];
  activePlan.value = null;
  mapLoading.value = false;
  mapMounted.value = false;
  mapStale.value = true;
  tab.value = 'map';
};

defineExpose({ open });
</script>

<style scoped>
.phub {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
  border-radius: 0;
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang TC", "Noto Sans TC", sans-serif;
}

/* 共用標題列：左邊關閉＋標題，中間分頁 */
.phub-head {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  align-items: center;
  gap: 8px 16px;
  min-height: 56px;
  padding: 8px 16px 8px 10px;
  background: #f6f6f8;
  border-bottom: 1px solid rgba(0, 0, 0, 0.08);
  color: #1d1d1f;
  flex: 0 0 auto;
  user-select: none;
}
.phub-lead {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.phub-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border: 0;
  border-radius: 9px;
  background: transparent;
  color: #6e6e73;
  cursor: pointer;
  flex: 0 0 auto;
  transition: background-color 0.12s, color 0.12s;
}
.phub-close:hover { background: rgba(0, 0, 0, 0.06); color: #1d1d1f; }
.phub-title {
  font-size: 17px;
  font-weight: 600;
  line-height: 1.3;
  overflow-wrap: anywhere;
}
.phub-tabs { padding: 3px; border-radius: 10px; }
.phub-tabs .mac-form-seg-btn {
  height: 34px;
  min-width: 88px;
  padding: 0 18px;
  border-radius: 8px;
  font-size: 15px;
}

.phub-body {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  background: #f0f2f5;
}
.phub-pane {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: #fff;
}
.phub-pane--map { background: #f0f2f5; }

.phub-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  height: 100%;
  padding: 24px;
  color: #6e6e73;
  font-size: 15px;
  text-align: center;
}
.phub-state p { margin: 0; }

/* 與車位圖工具列的其他按鈕同大小 */
.phub-color { height: 40px; padding: 0 16px; gap: 6px; border-radius: 9px; font-size: 15px; }
@media (max-width: 600px) {
  .phub-color { height: 36px; padding: 0 12px; font-size: 14px; }
}

/* 手機：標題一列、三個分頁在下方佔滿一整排 */
@media (max-width: 720px) {
  .phub-head {
    grid-template-columns: minmax(0, 1fr);
    padding: 6px 8px 8px;
  }
  .phub-title { font-size: 16px; }
  .phub-tabs { display: flex; width: 100%; }
  .phub-tabs .mac-form-seg-btn { flex: 1 1 0; min-width: 0; padding: 0 6px; height: 36px; }
}
</style>
