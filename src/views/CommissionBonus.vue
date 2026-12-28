<template>
  <v-container fluid class="commission-bonus-page pa-4">
    <div class="commission-head d-flex align-center mb-3 flex-wrap ga-2">
      <v-btn icon="mdi-arrow-left" variant="text" @click="goBack"></v-btn>
      <h1 class="text-h5 font-weight-bold mr-2">請佣獎金</h1>
      <v-autocomplete :model-value="projectId" :items="commissionProjects" item-title="name" item-value="id"
        label="建案" variant="outlined" density="compact" hide-details auto-select-first
        class="project-switch" :disabled="isLoading" @update:model-value="switchProject" />
      <v-spacer></v-spacer>
      <v-btn
        variant="text"
        prepend-icon="mdi-refresh"
        :loading="isLoading"
        @click="reloadAll"
      >重新載入</v-btn>
    </div>

    <div class="d-flex align-center flex-wrap ga-3 mb-4">
      <v-select :model-value="selectedPlanId" :items="plans" item-title="name" item-value="id"
        label="請佣方案" variant="outlined" density="comfortable" hide-details
        style="max-width: 320px" :disabled="isLoading || switchingPlan" @update:model-value="switchPlan" />
      <v-btn variant="text" prepend-icon="mdi-plus" :disabled="isLoading || switchingPlan" @click="openPlanDialog()">新增方案</v-btn>
      <v-btn variant="text" prepend-icon="mdi-pencil-outline" :disabled="isLoading || switchingPlan" @click="openPlanDialog(activePlan, true)">修改名稱</v-btn>
      <v-btn v-if="!isBuiltInPlan(selectedPlanId)" variant="text" :disabled="isLoading || switchingPlan" @click="openPlanDialog(activePlan)">管理方案</v-btn>
      <span class="text-body-2 text-medium-emphasis">{{ activePlan.priceBasis === 'package' ? '配套價格，不計車位' : '房屋價格，含車位' }}｜請佣與獎金獨立計算，額度 100%</span>
    </div>
    <v-dialog v-model="planDialog" max-width="480" :persistent="savingPlan">
      <v-card :title="renameOnly ? '修改方案名稱' : (planForm.id ? '編輯請佣方案' : '新增請佣方案')">
        <v-card-text>
          <v-text-field v-model="planForm.name" label="方案名稱" placeholder="例如：裝修請佣" maxlength="30" counter="30" variant="outlined" :disabled="savingPlan" />
          <v-alert v-if="planForm.id" type="info" variant="tonal" density="compact" class="mb-4">名稱只儲存於「{{ projectName }}」，可隨時再修改。既有請佣、獎金、保留款與額度紀錄保持不變；畫面及重新匯出的報表使用新名稱，歷史紀錄保留建立時的名稱。</v-alert>
          <v-select v-if="!renameOnly" v-model="planForm.priceBasis" label="採用價格" :items="[{ title: '配套價格（不含車位）', value: 'package' }, { title: '房屋價格（含車位）', value: 'house' }]" variant="outlined" :disabled="planLocked" />
          <p v-if="planLocked && !renameOnly" class="text-caption text-medium-emphasis">內建或已使用的方案只能修改名稱，保留價格來源與歷史帳務。</p>
        </v-card-text>
        <v-card-actions>
          <v-btn v-if="!renameOnly && planForm.id && !isBuiltInPlan(planForm.id)" color="error" variant="text" :disabled="savingPlan || planHasData(planForm.id)" :loading="deletingPlan" @click="removePlan">刪除方案</v-btn>
          <v-spacer />
          <v-btn :disabled="savingPlan" @click="planDialog = false">取消</v-btn>
          <v-btn color="primary" :loading="savingPlan" :disabled="!planForm.name.trim()" @click="savePlan">{{ renameOnly ? '儲存名稱' : (planForm.id ? '儲存方案' : '建立方案') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-tabs v-model="tab" color="primary" density="comfortable" show-arrows>
      <v-tab value="workbench" prepend-icon="mdi-briefcase-edit-outline">請佣編輯</v-tab>
      <v-tab value="bonus" prepend-icon="mdi-account-cash-outline">獎金編輯</v-tab>
      <v-tab value="periods" prepend-icon="mdi-history">歷期總覽</v-tab>
      <v-tab value="stats" prepend-icon="mdi-chart-bar">累計統計</v-tab>
      <v-tab value="export" prepend-icon="mdi-file-export-outline">匯出中心</v-tab>
      <v-tab value="settings" prepend-icon="mdi-cog-outline">設定</v-tab>
      <v-tab value="import" prepend-icon="mdi-database-import-outline">歷史匯入</v-tab>
    </v-tabs>
    <v-divider class="mb-4"></v-divider>

    <div v-if="isLoading" class="text-center py-16">
      <v-progress-circular indeterminate color="primary" size="56"></v-progress-circular>
      <div class="text-body-2 text-medium-emphasis mt-4">載入建案與請佣資料中…</div>
    </div>

    <v-window :class="{ 'workbench-window': ['workbench', 'bonus'].includes(tab) }" v-else :key="selectedPlanId + activePlan.priceBasis" v-model="tab" :touch="false">
      <v-window-item value="workbench">
        <CommissionWorkbench
          ref="workbenchRef"
          mode="claim"
          :project-id="projectId"
          :project-name="projectName"
          :settings="settings"
          :households="households"
          :parkings="parkings"
          :personnel="personnel"
          :ledgers="ledgerMap"
          :next-period="nextPeriod"
          :records="records"
          :bonus-records="bonusRecords"
          :remark-records="remarkRecords"
          :remark-bonus-rows="allBonusRecords"
          :person-order="personOrder"
          :unit-sort="unitSort"
          @update:unit-sort="saveUnitSort"
          :bonus-paging="bonusPaging"
          @update:bonus-paging="saveBonusPaging"
          :bonus-column-order="bonusColumnOrder"
          @update:bonus-column-order="saveBonusColumnOrder"
          @submitted="handleSubmitted"
        />
      </v-window-item>

      <v-window-item value="bonus">
        <CommissionWorkbench
          ref="bonusWorkbenchRef"
          mode="bonus"
          :project-id="projectId"
          :project-name="projectName"
          :settings="settings"
          :households="households"
          :parkings="parkings"
          :personnel="personnel"
          :ledgers="bonusLedgerMap"
          :next-period="nextBonusPeriod"
          :records="planBonusSources"
          :claim-records="records"
          :bonus-records="bonusRecords"
          :all-bonus-records="allBonusRecords"
          :all-bonus-sources="allBonusSources"
          :remark-records="remarkRecords"
          :remark-bonus-rows="allBonusRecords"
          :period-notes="periodNotes"
          @notes-saved="loadPeriodNotes"
          :person-order="personOrder"
          :unit-sort="unitSort"
          @update:unit-sort="saveUnitSort"
          :bonus-paging="bonusPaging"
          @update:bonus-paging="saveBonusPaging"
          :bonus-column-order="bonusColumnOrder"
          @update:bonus-column-order="saveBonusColumnOrder"
          @submitted="handleSubmitted"
        />
      </v-window-item>

      <v-window-item value="periods">
        <CommissionPeriodList
          :project-id="projectId"
          :project-name="projectName"
          :settings="settings"
          :records="records"
          :bonus-records="bonusRecords"
          :bonus-entries="planBonusEntries"
          :loading="recordsLoading"
          @refresh="handleSubmitted"
          @refresh-quiet="reloadQuietly"
          @export-period="goExportPeriod"
          @reimport-period="goReimportPeriod"
          @edit-record="r => goEditRecords([r])"
          @edit-records="goEditRecords"
          @edit-bonus-record="r => goEditBonusRecords([r])"
          @edit-bonus-records="goEditBonusRecords"
          @edit-bonus-period="goEditBonusPeriod"
        />
      </v-window-item>

      <v-window-item value="stats">
        <CommissionStats
          :project-id="projectId"
          :project-name="projectName"
          :records="records"
          :bonus-records="bonusRecords"
          :bonus-sources="planBonusSources"
          :loading="recordsLoading"
        />
      </v-window-item>

      <v-window-item value="export">
        <CommissionExportCenter
          ref="exportCenterRef"
          :bonus-source-records="allBonusSources"
          :period-notes="periodNotes"
          :all-records="allRecords"
          :all-bonus-records="allBonusRecords"
          :plans="plans"
          :project-id="projectId"
          :project-name="projectName"
          :settings="settings"
          :records="records"
          :bonus-records="bonusRecords"
          :personnel="personnel"
          :loading="recordsLoading"
          :preset-period="exportPeriod"
          :preset-doc-type="exportDocType"
          :person-order="personOrder"
          @update:person-order="v => { personOrder = v; }"
          :unit-orders="unitOrders"
          @update:unit-orders="v => { unitOrders = v; }"
          :unit-sort="unitSort"
          @update:unit-sort="saveUnitSort"
          :bonus-paging="bonusPaging"
          @update:bonus-paging="saveBonusPaging"
          :bonus-column-order="bonusColumnOrder"
          @update:bonus-column-order="saveBonusColumnOrder"
          @settings-saved="loadSettings"
        />
      </v-window-item>

      <v-window-item value="settings">
        <CommissionSettingsTab
          ref="settingsRef"
          :project-id="projectId"
          :settings="settings"
          :personnel="personnel"
          @saved="loadSettings"
        />
      </v-window-item>

      <v-window-item value="import">
        <CommissionHistoryImport
          ref="importRef"
          :project-id="projectId"
          :project-name="projectName"
          :settings="settings"
          :households="households"
          :parkings="parkings"
          :personnel="personnel"
          :ledgers="ledgerMap"
          :records="records"
          :bonus-sources="planBonusSources"
          @imported="handleSubmitted"
        />
      </v-window-item>
    </v-window>
  </v-container>
</template>

<script setup>
import { ref, computed, watch, onMounted, defineAsyncComponent, provide } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAiContext } from '@/aiAvatar/context';
import { useToast } from 'vue-toastification';
import { useUserStore } from '@/store/user';
import { useSalesDataStore } from '@/store/salesDataStore';
import { useProjectStore } from '@/store/projectStore';
import {
  fetchCommissionSettings, fetchCommissionPlans, createCommissionPlan, updateCommissionPlan, deleteCommissionPlan,
  fetchCommissionRecords,
  fetchBonusRecords, fetchBonusEntries, fetchBonusPeriodNotes,
  fetchCommissionLedgers,
  fetchCommissionPersonOrder,
  fetchCommissionUnitOrders,
  setCommissionUnitSort,
  fetchCommissionBonusColumnOrder,
  setCommissionBonusColumnOrder,
} from '@/api';
import { DEFAULT_PLANS, planIdOf, isBuiltInPlan, mergePlans } from '@/utils/commissionPlans';
import { bonusSourceRecords } from '@/utils/commissionPeriodBonus';
import { mergeSettings, toNum } from '@/utils/commissionCalculation';

const CommissionWorkbench = defineAsyncComponent(() => import('@/components/commission/CommissionWorkbench.vue'));
const CommissionPeriodList = defineAsyncComponent(() => import('@/components/commission/CommissionPeriodList.vue'));
const CommissionSettingsTab = defineAsyncComponent(() => import('@/components/commission/CommissionSettingsTab.vue'));
const CommissionStats = defineAsyncComponent(() => import('@/components/commission/CommissionStats.vue'));
const CommissionExportCenter = defineAsyncComponent(() => import('@/components/commission/CommissionExportCenter.vue'));
const CommissionHistoryImport = defineAsyncComponent(() => import('@/components/commission/CommissionHistoryImport.vue'));

const route = useRoute();
const router = useRouter();
const toast = useToast();
const salesDataStore = useSalesDataStore();
const userStore = useUserStore();
const projectStore = useProjectStore();
const planOperator = () => ({ operatorKey: userStore.user?.key || userStore.user?.phone || '', operatorName: userStore.user?.name || '' });

const projectId = computed(() => route.params.projectId);
const tab = ref(route.query.tab || 'workbench');
watch(() => route.query.tab, value => { if (value) tab.value = value; });
useAiContext(() => ({
  projectId: projectId.value, page: '請佣獎金',
  details: { 分頁: { workbench: '請佣編輯', bonus: '獎金編輯', periods: '歷期總覽', stats: '累計統計', export: '匯出中心', settings: '設定', import: '歷史匯入' }[tab.value] || tab.value, 方案ID: selectedPlanId.value },
}), {
  refresh: async ({ force }) => {
    if (!force && hasDraft()) return false; // 重新載入會蓋掉尚未送出的編輯
    await salesDataStore.loadProjectData(projectId.value);
    await Promise.all([loadPlans(), loadSettings(), loadLedgers(), loadRecords(true), loadPersonOrder()]);
    return true;
  },
});
const isLoading = ref(true);
const recordsLoading = ref(false);
const exportCenterRef = ref(null);
const importRef = ref(null);
const exportPeriod = ref(null);
const exportDocType = ref('claim');   // 匯出中心要帶入的期別（歷期總覽「匯出此期」／工作台送出後）

const settings = ref(mergeSettings(null));
const personOrder = ref([]);   // 建案層級：獎金表人員欄排序（personKey 清單；即時預覽拖曳儲存）
const unitOrders = ref({});    // 戶別列順序 { [planId]: { [period]: [unitId] } }（即時預覽拖曳儲存）
const unitSort = ref('unit');  // 建案層級：未拖曳戶別的排序方式 'unit'｜'contractDate'（送出前預覽、匯出中心共用）
const bonusColumnOrder = ref([]);   // 建案層級：獎金表上方固定欄順序（欄位 key 清單；空＝預設）
const allRecords = ref([]);
const allBonusRecords = ref([]);
const allBonusEntries = ref([]);
const periodNotes = ref([]);
const allBonusSources = computed(() => bonusSourceRecords(allRecords.value, allBonusEntries.value, allBonusRecords.value));
const planBonusSources = computed(() => allBonusSources.value.filter(r => planIdOf(r) === selectedPlanId.value));
const remarkRecords = computed(() => [...allRecords.value, ...allBonusEntries.value]);   // 工作台戶別備註視窗：全方案請佣＋獎金紀錄
const planBonusEntries = computed(() => allBonusEntries.value.filter(r => planIdOf(r) === selectedPlanId.value));
const bonusLedgerMap = computed(() => {
  const map = {};
  planBonusSources.value.forEach(r => { map[r.unitId] = (map[r.unitId] || 0) + toNum(r.ratioPct); });
  return map;
});
const nextBonusPeriod = computed(() => Math.max(0, ...allBonusSources.value.map(r => toNum(r.period))) + 1);
async function loadPeriodNotes() { periodNotes.value = await fetchBonusPeriodNotes(projectId.value); }

const savedPlans = ref([]);
const selectedPlanId = ref('general');
const switchingPlan = ref(false);
const plans = computed(() => mergePlans(savedPlans.value));
const activePlan = computed(() => plans.value.find(p => p.id === selectedPlanId.value) || DEFAULT_PLANS[0]);
provide('commissionPlan', activePlan);
const records = computed(() => allRecords.value.filter(r => planIdOf(r) === selectedPlanId.value));
const bonusRecords = computed(() => allBonusRecords.value.filter(r => planIdOf(r) === selectedPlanId.value));
const workbenchRef = ref(null);
const bonusWorkbenchRef = ref(null);
const settingsRef = ref(null);
const planDialog = ref(false);
const renameOnly = ref(false);
const savingPlan = ref(false);
const deletingPlan = ref(false);
const planForm = ref({ id: '', name: '', priceBasis: 'package' });
const planLocked = computed(() => !!planForm.value.id && (isBuiltInPlan(planForm.value.id) || planHasData(planForm.value.id)));

function hasDraft() {
  return !!(workbenchRef.value?.hasDraft || bonusWorkbenchRef.value?.hasDraft || settingsRef.value?.hasDraft || importRef.value?.hasDraft || exportCenterRef.value?.hasDraft);
}
// 有請佣、獎金紀錄或已請額度的方案不可刪除或變更價格來源。
function planHasData(id) {
  return savedPlans.value.some(p => p.id === id && p.used) || allRecords.value.some(r => planIdOf(r) === id)
    || allBonusRecords.value.some(r => planIdOf(r) === id)
    || ledgers.value.some(l => planIdOf(l) === id && toNum(l.claimedRatioPct) > 0);
}
function openPlanDialog(plan = null, nameOnly = false) {
  renameOnly.value = !!plan && nameOnly;
  planForm.value = plan ? { id: plan.id, name: plan.name, priceBasis: plan.priceBasis } : { id: '', name: '', priceBasis: 'package' };
  planDialog.value = true;
}
async function switchPlan(id) {
  if (switchingPlan.value) return false;
  if (id === selectedPlanId.value) return true;
  if (hasDraft() && !window.confirm('切換方案將捨棄尚未儲存的變更，確定切換？')) return false;
  try {
    switchingPlan.value = true;
    const saved = await fetchCommissionSettings(projectId.value, id);
    selectedPlanId.value = id;
    settings.value = mergeSettings(saved);
    return true;
  } catch (e) { toast.error(`切換方案失敗：${e.message}`); return false; }
  finally { switchingPlan.value = false; }
}
function upsertSavedPlan(plan) {
  const i = savedPlans.value.findIndex(p => p.id === plan.id);
  if (i >= 0) savedPlans.value[i] = { ...savedPlans.value[i], ...plan };
  else savedPlans.value.push(plan);
}
async function savePlan() {
  const { id, priceBasis } = planForm.value;
  const name = planForm.value.name.trim();
  if (!name || plans.value.some(p => p.name === name && p.id !== id)) { toast.warning('請使用不同的方案名稱'); return; }
  savingPlan.value = true;
  try {
    if (id) {
      const current = plans.value.find(p => p.id === id);
      const basis = renameOnly.value || planLocked.value ? current.priceBasis : priceBasis;
      if (basis !== current.priceBasis && hasDraft() && !window.confirm('變更價格來源將捨棄尚未儲存的變更，確定變更？')) return;
      const plan = { id, name, priceBasis: basis };
      await updateCommissionPlan(projectId.value, plan, planOperator());
      upsertSavedPlan(plan);
      planDialog.value = false;
      toast.success(`已更新「${name}」`);
    } else {
      const plan = { id: `plan_${crypto.randomUUID()}`, name, priceBasis };
      await createCommissionPlan(projectId.value, plan, planOperator());
      upsertSavedPlan(plan);
      planDialog.value = false;
      if (await switchPlan(plan.id)) tab.value = 'settings';
      toast.success(`已新增「${name}」`);
    }
  } catch (e) { toast.error(`${id ? '更新' : '新增'}方案失敗：${e.message}`); }
  finally { savingPlan.value = false; }
}
async function removePlan() {
  const { id, name } = planForm.value;
  if (!id || isBuiltInPlan(id)) return;
  if (hasDraft() && !window.confirm('刪除方案將捨棄尚未儲存的內容，確定繼續？')) return;
  if (!window.confirm(`確定刪除「${name}」？方案將從清單移除，設定與匯出版型不連帶刪除。`)) return;
  deletingPlan.value = true;
  savingPlan.value = true;
  try {
    await Promise.all([loadLedgers(), loadRecords()]);
    if (planHasData(id)) { toast.warning('此方案已有請佣紀錄，無法刪除'); return; }
    await deleteCommissionPlan(projectId.value, id, planOperator());
    savedPlans.value = savedPlans.value.filter(p => p.id !== id);
    planDialog.value = false;
    if (selectedPlanId.value === id) {
      selectedPlanId.value = 'general';
      await loadSettings();
    }
    toast.success(`已刪除「${name}」`);
  } catch (e) { toast.error(`刪除方案失敗：${e.message}`); }
  finally { deletingPlan.value = false; savingPlan.value = false; }
}
async function loadPlans() { savedPlans.value = await fetchCommissionPlans(projectId.value); }

const ledgers = ref([]);

const projectData = computed(() => salesDataStore.getProjectData(projectId.value));
const projectName = computed(() => projectData.value?.project?.name || '');
const households = computed(() => projectData.value?.households || []);
const parkings = computed(() => projectData.value?.parkings || []);
const personnel = computed(() => projectData.value?.personnel || []);

const ledgerMap = computed(() => {
  const map = {};
  ledgers.value.filter(l => planIdOf(l) === selectedPlanId.value).forEach(l => { map[l.unitId] = toNum(l.claimedRatioPct); });
  return map;
});

// 下一期別：目前方案（含作廢與匯入）最大期別 + 1
const nextPeriod = computed(() => {
  let max = 0;
  records.value.forEach(r => {
    const p = toNum(r.period);
    if (p > max) max = p;
  });
  return max + 1;
});

async function loadSettings() {
  const saved = await fetchCommissionSettings(projectId.value, selectedPlanId.value);
  settings.value = mergeSettings(saved);
}

async function loadPersonOrder() {
  try {
    const [po, uo, co] = await Promise.all([
      fetchCommissionPersonOrder(projectId.value), fetchCommissionUnitOrders(projectId.value), fetchCommissionBonusColumnOrder(projectId.value),
    ]);
    personOrder.value = po;
    unitOrders.value = uo.orders;
    unitSort.value = uo.unitSort;
    bonusColumnOrder.value = co;
  } catch (e) {
    console.warn('[CommissionBonus] 載入人員欄／戶別排序失敗:', e);
    personOrder.value = [];
    unitOrders.value = {};
    unitSort.value = 'unit';
    bonusColumnOrder.value = [];
  }
}

/** 獎金表上方固定欄拖曳／還原後：先更新預覽，再寫入；失敗還原 */
async function saveBonusColumnOrder(next) {
  const prev = bonusColumnOrder.value;
  bonusColumnOrder.value = next || [];
  try {
    await setCommissionBonusColumnOrder(projectId.value, bonusColumnOrder.value, userStore.user?.name || '');
    toast.success(bonusColumnOrder.value.length ? '欄位順序已儲存' : '已還原欄位順序');
  } catch (e) {
    console.error('[CommissionBonus] 儲存獎金表欄位順序失敗:', e);
    toast.error(`儲存欄位順序失敗：${e.message}`);
    bonusColumnOrder.value = prev;
  }
}

// 獎金表分頁方式（ratio＝依比例分頁、single＝統整一頁）：送出前預覽與匯出中心共用，記在各人各建案的匯出偏好
const exportPrefKey = computed(() => `commission-export-grouping:${userStore.user?.key || userStore.user?.phone || 'local'}:${projectId.value}`);
function readExportPrefs() {
  try { return JSON.parse(localStorage.getItem(exportPrefKey.value) || '{}') || {}; } catch { return {}; }
}
const bonusPaging = ref('ratio');
watch(exportPrefKey, () => { bonusPaging.value = readExportPrefs().bonusPaging === 'single' ? 'single' : 'ratio'; }, { immediate: true });
function saveBonusPaging(v) {
  bonusPaging.value = v === 'single' ? 'single' : 'ratio';
  try { localStorage.setItem(exportPrefKey.value, JSON.stringify({ ...readExportPrefs(), bonusPaging: bonusPaging.value })); } catch { /* private browsing */ }
}

/** 切換戶別排序方式：先更新預覽，再寫入；失敗還原 */
async function saveUnitSort(v) {
  const next = v === 'contractDate' ? 'contractDate' : 'unit';
  const prev = unitSort.value;
  if (next === prev) return;
  unitSort.value = next;
  try {
    await setCommissionUnitSort(projectId.value, next, userStore.user?.name || '');
  } catch (e) {
    console.error('[CommissionBonus] 儲存戶別排序方式失敗:', e);
    toast.error(`儲存排序方式失敗：${e.message}`);
    unitSort.value = prev;
  }
}

async function loadLedgers() {
  ledgers.value = await fetchCommissionLedgers(projectId.value);
}

async function loadRecords(quiet = false) {
  if (!quiet) recordsLoading.value = true;
  try {
    const [recs, bonuses, bonusEntries, notes] = await Promise.all([
      fetchCommissionRecords(projectId.value),
      fetchBonusRecords(projectId.value),
      fetchBonusEntries(projectId.value),
      fetchBonusPeriodNotes(projectId.value),
    ]);
    allRecords.value = recs;
    allBonusRecords.value = bonuses;
    allBonusEntries.value = bonusEntries;
    periodNotes.value = notes;
  } catch (e) {
    console.error('[CommissionBonus] 載入請佣紀錄失敗:', e);
    toast.error(`載入請佣紀錄失敗：${e.message}`);
  } finally {
    recordsLoading.value = false;
  }
}

async function reloadAll() {
  isLoading.value = true;
  try {
    await salesDataStore.loadProjectData(projectId.value, true);
    await Promise.all([loadPlans(), loadSettings(), loadLedgers(), loadRecords(), loadPersonOrder()]);
  } catch (e) {
    console.error('[CommissionBonus] 載入失敗:', e);
    toast.error(`載入失敗：${e.message}`);
  } finally {
    isLoading.value = false;
  }
}

/** 送出/匯入完成後：刷新 ledger 與紀錄；工作台送出帶期別時直接跳到匯出中心該期 */
async function handleSubmitted(payload = null) {
  await Promise.all([loadLedgers(), loadRecords()]);
  if (payload?.period) {
    exportDocType.value = payload.docType || 'claim';
    goExportPeriod(payload.period);
  }
}

/** 歷期總覽連點修改後：背景同步紀錄與額度，不顯示載入畫面（保留表格篩選、分頁與捲動） */
async function reloadQuietly() {
  try {
    await Promise.all([loadLedgers(), loadRecords(true)]);
  } catch (e) {
    console.warn('[CommissionBonus] 背景同步失敗:', e);
  }
}

/** 歷期總覽「重新匯入此期」：切到歷史匯入並預帶期別（自動勾選覆蓋） */
function goReimportPeriod(period) {
  tab.value = 'import';
  requestAnimationFrame(() => {
    importRef.value?.presetPeriod?.(period);
  });
}

/** 歷期總覽「拉回編輯」：切到工作台並把紀錄載回卡片（送出時取代原紀錄） */
function goEditRecords(list) {
  const records = (list || []).filter(Boolean);
  if (!records.length) return;
  tab.value = 'workbench';
  let tries = 0;
  const tick = () => {
    if (workbenchRef.value?.loadFromRecords) {
      workbenchRef.value.loadFromRecords(records, bonusRecords.value);
    } else if (tries++ < 60) {
      requestAnimationFrame(tick);
    } else {
      toast.error('工作台尚未就緒，請再試一次');
    }
  };
  requestAnimationFrame(tick);
}
/** 歷期總覽（獎金檢視）「拉回編輯」：載入獎金編輯工作台 */
function goEditBonusRecords(list) {
  const records = (list || []).filter(Boolean);
  if (!records.length) return;
  tab.value = 'bonus';
  let tries = 0;
  const tick = () => {
    if (bonusWorkbenchRef.value?.loadFromRecords) {
      bonusWorkbenchRef.value.loadFromRecords(records, bonusRecords.value);
    } else if (tries++ < 60) {
      requestAnimationFrame(tick);
    } else {
      toast.error('獎金編輯尚未就緒，請再試一次');
    }
  };
  requestAnimationFrame(tick);
}

function goEditBonusPeriod(period) {
  const list = planBonusSources.value.filter(r => toNum(r.period) === toNum(period) && r.status === 'active' && r.type !== 'refund' && !r.bonusRefundedBy);
  if (!list.length) { toast.info('此期沒有可拉回編輯的獎金紀錄'); return; }
  goEditBonusRecords(list);
}

function goExportPeriod(period, docType = 'claim') {
  exportDocType.value = docType === 'bonus' ? 'bonus' : 'claim';
  exportPeriod.value = toNum(period);
  tab.value = 'export';
  // 匯出中心已掛載時直接選取（同一期別再次點選也能生效）；尚未掛載則由 preset-period 帶入
  exportCenterRef.value?.selectPeriod?.(toNum(period));
}

function goBack() {
  router.push({ name: 'SalesControlSystem', params: { projectName: projectId.value } });
}

// 切換建案：只列有「請佣獎金」權限的建案（與路由守衛一致）
const commissionProjects = computed(() => {
  const list = (projectStore.projectsList || [])
    .filter(p => userStore.hasProjectPermission('請佣獎金', p.name))
    .map(p => ({ id: p.id, name: p.name }));
  // 清單未載入或未含目前建案時仍顯示建案名稱（不閃出建案代碼）
  if (!list.some(p => p.id === projectId.value)) list.unshift({ id: projectId.value, name: projectName.value || projectId.value });
  return list;
});
function switchProject(id) {
  if (!id || id === projectId.value) return;
  if (hasDraft() && !window.confirm('切換建案將捨棄尚未儲存的變更，確定切換？')) return;
  router.push({ name: 'CommissionBonus', params: { projectId: id } });
}

/** 載入建案：首次進入與切換建案共用；方案回到一般請佣，分頁維持不變 */
async function loadProject() {
  isLoading.value = true;
  selectedPlanId.value = 'general';
  exportPeriod.value = null;
  planDialog.value = false;
  try {
    await salesDataStore.loadProjectData(projectId.value);
    await Promise.all([loadPlans(), loadSettings(), loadLedgers(), loadRecords(), loadPersonOrder()]);
  } catch (e) {
    console.error('[CommissionBonus] 初始化失敗:', e);
    toast.error(`初始化失敗：${e.message}`);
  } finally {
    isLoading.value = false;
  }
}
// 同一頁換建案（路由參數變更）時元件沿用，需自行重新載入
watch(projectId, (id, old) => { if (id && id !== old) loadProject(); });

onMounted(() => {
  loadProject();
  if (!projectStore.projectsList?.length) projectStore.fetchProjects().catch(e => console.warn('[CommissionBonus] 載入建案清單失敗:', e));
});
</script>

<style scoped>
.commission-bonus-page {
  max-width: 1600px;
  margin: 0 auto;
}
/* 左側讓出全站浮動漢堡鈕（fixed 左上 10px+40px） */
.commission-head { padding-left: 44px; }
.project-switch { flex: 0 1 260px; min-width: 200px; }
</style>

<style scoped>
.workbench-window { overflow: visible; }
</style>
