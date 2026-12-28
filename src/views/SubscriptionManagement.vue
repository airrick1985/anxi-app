<template>
  <v-container fluid class="sub-page">
    <v-card class="mx-auto">
      <v-toolbar color="#004383" dark>
        <v-toolbar-title>
          <v-icon left>mdi-calendar-star</v-icon>
          訂閱管理
        </v-toolbar-title>
        <v-spacer></v-spacer>
        <v-btn variant="text" :icon="mobile" :to="{ name: 'SubscriptionUsageReport' }">
          <v-icon :start="!mobile">mdi-chart-box-outline</v-icon>
          <span v-if="!mobile">使用報表</span>
        </v-btn>
        <v-btn variant="text" :icon="mobile" @click="settingsDialog = true">
          <v-icon :start="!mobile">mdi-cog-outline</v-icon>
          <span v-if="!mobile">報價單設定</span>
        </v-btn>
        <v-menu>
          <template v-slot:activator="{ props: menuProps }">
            <v-btn v-bind="menuProps" color="white" :icon="mobile">
              <v-icon :start="!mobile">mdi-plus</v-icon>
              <span v-if="!mobile">新增</span>
            </v-btn>
          </template>
          <v-list density="compact">
            <v-list-item title="訂閱" prepend-icon="mdi-calendar-star" @click="openEditDialog()"></v-list-item>
            <v-list-item title="專案服務" prepend-icon="mdi-briefcase-outline" @click="openServiceDialog()"></v-list-item>
          </v-list>
        </v-menu>
      </v-toolbar>

      <v-tabs v-model="pageTab" density="compact" color="primary">
        <v-tab value="cases">案件</v-tab>
        <v-tab value="quotes">報價單紀錄</v-tab>
      </v-tabs>
      <v-divider></v-divider>

      <QuoteRecordList v-if="pageTab === 'quotes'" :records="quoteRecords" :loading="loading" @open="openQuoteRecord" />

      <div v-show="pageTab === 'cases'">
      <div class="kind-bar">
        <v-btn-toggle v-model="kindFilter" mandatory density="compact" color="primary" variant="outlined" divided>
          <v-btn v-for="k in KIND_TABS" :key="k.value" :value="k.value" size="small">{{ k.title }}</v-btn>
        </v-btn-toggle>
      </div>

      <!-- 階段卡 -->
      <div class="stage-cards">
        <div
          v-for="card in stageCards"
          :key="card.key"
          class="stage-card"
          :class="{ 'is-active': stageFilter === card.key }"
          @click="stageFilter = card.key"
        >
          <div class="stage-card-label">
            <span v-if="card.color" class="stage-dot" :class="`bg-${card.color}`"></span>{{ card.label }}
          </div>
          <div class="stage-card-count">{{ card.count }}</div>
          <div class="stage-card-sub" :class="{ 'text-red': card.overdue > 0 }">
            {{ card.overdue > 0 ? `逾期 ${card.overdue}` : '' }}
          </div>
        </div>
      </div>

      <v-card-title class="pb-0">
        <v-row dense align="center">
          <v-col cols="12" md="4">
            <v-text-field
              v-model="search"
              label="搜尋建案、服務、買受人、聯絡人或發票號碼..."
              prepend-inner-icon="mdi-magnify"
              variant="outlined"
              density="compact"
              hide-details
              clearable
            ></v-text-field>
          </v-col>
          <v-col v-if="kindFilter !== 'service'" cols="6" sm="4" md="3">
            <v-select
              v-model="statusFilter"
              :items="statusFilterOptions"
              label="訂閱狀態"
              variant="outlined"
              density="compact"
              hide-details
              multiple
              clearable
              chips
              closable-chips
            ></v-select>
          </v-col>
          <v-col v-if="kindFilter !== 'service'" cols="6" sm="4" md="3">
            <v-select
              v-model="systemFilter"
              :items="masterData.systemFunctions"
              label="系統功能"
              variant="outlined"
              density="compact"
              hide-details
              multiple
              clearable
              chips
              closable-chips
            ></v-select>
          </v-col>
          <v-col cols="12" sm="4" md="2" class="d-flex align-center">
            <span class="text-caption text-grey me-2">共 {{ filteredRows.length }} 筆</span>
            <v-btn
              v-if="hasActiveFilters"
              size="small"
              variant="text"
              color="primary"
              prepend-icon="mdi-filter-off-outline"
              @click="clearFilters"
            >清除篩選</v-btn>
          </v-col>
        </v-row>
      </v-card-title>

      <v-data-table
        :headers="headers"
        :items="filteredRows"
        :sort-by="[{ key: 'stageRank', order: 'asc' }]"
        :loading="loading"
        :items-per-page="25"
        density="comfortable"
        hover
        fixed-header
        class="elevation-1 subscription-table mt-3"
        items-per-page-text="每頁顯示："
        :page-text="`第 {0} - {1} 筆，共 {2} 筆`"
        @click:row="(e, { item }) => openDrawer(item)"
      >
        <template v-slot:item.status="{ item }">
          <v-chip v-if="item.kind !== 'service'" :color="item.color" size="small" label>{{ item.status }}</v-chip>
          <span v-else class="text-grey">—</span>
        </template>

        <template v-slot:item.displayName="{ item }">
          <div class="font-weight-medium">{{ item.displayName }}</div>
          <div v-if="item.displaySub" class="text-caption text-grey text-no-wrap">{{ item.displaySub }}</div>
        </template>

        <template v-slot:item.systemFunction="{ item }">
          <v-chip v-if="item.kind === 'service'" color="deep-purple" size="small" label variant="tonal">專案服務</v-chip>
          <template v-else>{{ item.systemFunction }}</template>
        </template>

        <template v-slot:item.stageRank="{ item }">
          <div class="d-flex align-center ga-2">
            <v-chip :color="stageMeta(item.pipeline.stage).color" size="small" label variant="flat">
              {{ stageMeta(item.pipeline.stage).label }}
            </v-chip>
            <span v-if="item.cycles.length > 1" class="text-caption text-grey">第{{ item.cycles[item.cycles.length - 1].no }}輪</span>
            <span v-if="item.pipeline.installmentCount > 1" class="text-caption text-grey">{{ item.pipeline.installmentNo }}/{{ item.pipeline.installmentCount }} 期</span>
          </div>
          <div class="progress-bar mt-1" :title="(item.kind === 'service' ? SERVICE_PROGRESS_LABELS : PROGRESS_LABELS).join(' → ')">
            <span
              v-for="(label, i) in PROGRESS_LABELS"
              :key="i"
              :class="{ 'is-on': i < item.pipeline.progress }"
            ></span>
          </div>
        </template>

        <template v-slot:item.nextDate="{ item }">
          <template v-if="item.pipeline.action">
            <div class="text-no-wrap">
              {{ item.pipeline.action }}
              <span v-if="item.pipeline.installment" class="text-caption text-grey">
                {{ item.pipeline.installment.label }} · ${{ (Number(item.pipeline.installment.amount) || 0).toLocaleString() }}
              </span>
            </div>
            <div class="text-caption text-no-wrap" :class="TONE_CLASS[item.pipeline.tone]">{{ item.pipeline.hint }}</div>
          </template>
          <span v-else class="text-caption text-grey">{{ item.pipeline.hint }}</span>
        </template>

        <template v-slot:item.invoices="{ item }">
          <template v-if="item.invoices.length">
            <div
              v-for="inv in shownInvoices(item)"
              :key="inv.key"
              class="text-no-wrap"
              :class="{ 'text-primary font-weight-medium': invoiceMatched(inv) }"
            >
              {{ inv.no }} <span class="text-caption text-grey">{{ inv.label }}</span>
            </div>
            <v-tooltip v-if="item.invoices.length > INVOICE_SHOWN" location="top">
              <template v-slot:activator="{ props }">
                <span v-bind="props" class="text-caption text-primary" @click.stop>+{{ item.invoices.length - INVOICE_SHOWN }} 筆</span>
              </template>
              <div v-for="inv in item.invoices" :key="inv.key" class="text-no-wrap">{{ inv.no }}　{{ inv.label }}</div>
            </v-tooltip>
          </template>
          <span v-else class="text-grey">—</span>
        </template>

        <template v-slot:item.nextFollowUpDate="{ item }">
          <div v-if="item.nextFollowUpDate">
            <div class="text-no-wrap">{{ item.nextFollowUpDate }}</div>
            <div class="text-caption text-no-wrap" :class="followUpHint(item).class">{{ followUpHint(item).text }}</div>
          </div>
          <span v-else class="text-grey">—</span>
        </template>

        <template v-slot:item.currentUserLimit="{ item }">
          <v-chip v-if="item.currentUserLimit" color="primary" size="small" label>
            <v-icon start>mdi-account-group</v-icon>
            {{ item.currentUserLimit }} 人
          </v-chip>
          <span v-else class="text-grey">—</span>
        </template>

        <template v-slot:item.endDate="{ item }">
          <template v-if="item.startDate">
            <div class="text-no-wrap">{{ item.startDate }} ～ {{ item.endDate || '—' }}</div>
            <div v-if="typeof item.durationDays === 'number'" class="text-caption text-grey">共 {{ item.durationDays }} 天</div>
          </template>
          <span v-else class="text-grey">—</span>
        </template>

        <template v-slot:item.contactName="{ item }">
          <div v-if="item.contactName || item.contactPhone">
            <div class="text-no-wrap">{{ item.contactName || '—' }}</div>
            <div class="text-caption text-grey text-no-wrap">{{ item.contactPhone }}</div>
          </div>
          <span v-else class="text-grey">—</span>
        </template>

        <template v-slot:item.earliestAppointmentDate="{ item }">
          <div v-if="item.earliestAppointmentDate">
            <div class="text-no-wrap font-weight-medium">{{ item.earliestAppointmentDate }}</div>
            <div class="text-caption text-grey text-no-wrap">{{ earliestElapsedText(item) }}</div>
            <div v-if="earliestVsDueText(item)" class="text-caption text-blue-grey text-no-wrap">{{ earliestVsDueText(item) }}</div>
          </div>
          <v-progress-circular v-else-if="earliestLoading" size="16" width="2" indeterminate color="grey"></v-progress-circular>
          <span v-else class="text-grey">—</span>
        </template>

        <template v-slot:item.remarks="{ item }">
          <v-tooltip v-if="item.remarks" location="top" max-width="400">
            <template v-slot:activator="{ props }">
              <div v-bind="props" class="remarks-cell">{{ item.remarks }}</div>
            </template>
            <span style="white-space: pre-line;">{{ item.remarks }}</span>
          </v-tooltip>
          <span v-else class="text-grey">—</span>
        </template>

        <template v-slot:item.actions="{ item }">
          <v-icon class="me-2" @click.stop="openEditDialog(item)">mdi-pencil</v-icon>
          <v-icon color="error" @click.stop="openDeleteDialog(item)">mdi-delete</v-icon>
        </template>
        <template v-slot:no-data>
          <div class="pa-4 text-center">
            <p>目前沒有任何紀錄</p>
          </div>
        </template>
      </v-data-table>
      </div>
    </v-card>

    <!-- 訂閱資料 -->
    <v-dialog v-model="dialog" persistent max-width="1000px" scrollable>
      <v-card>
        <v-card-title class="bg-blue-darken-4 text-white d-flex align-center">
          <span class="text-h6">{{ isEditing ? '訂閱資料' : '新增訂閱' }}</span>
          <v-spacer></v-spacer>
          <v-btn icon="mdi-close" variant="text" @click="closeDialog"></v-btn>
        </v-card-title>
        <v-card-text>
          <v-row dense class="pt-2">
            <v-col cols="12" sm="6">
              <v-combobox
                v-model="editedItem.projectName"
                :items="masterData.projectNames"
                label="建案名稱*"
                :rules="rules.required"
                variant="outlined"
                density="compact"
              ></v-combobox>
            </v-col>
            <v-col cols="12" sm="6">
              <v-text-field
                v-model="editedItem.projectId"
                label="建案 ID"
                placeholder="啟用時再設定"
                persistent-placeholder
                :rules="!isProjectIdDisabled ? rules.projectId : []"
                :disabled="isProjectIdDisabled"
                variant="outlined"
                density="compact"
              ></v-text-field>
            </v-col>
            <v-col cols="12" sm="6">
              <v-select
                v-model="editedItem.systemFunction"
                :items="masterData.systemFunctions"
                label="系統功能*"
                :rules="rules.requiredArray"
                multiple
                chips
                closable-chips
                :disabled="isEditing"
                variant="outlined"
                density="compact"
              ></v-select>
            </v-col>
            <v-col cols="12" sm="6">
              <div class="text-caption text-medium-emphasis mb-1">建案圖示</div>
              <div class="d-flex align-center flex-wrap ga-2">
                <button v-if="iconPreviewUrl" type="button" class="icon-thumb" title="放大檢視" @click="iconViewerOpen = true">
                  <v-avatar size="56" rounded><v-img :src="iconPreviewUrl" cover></v-img></v-avatar>
                  <span class="icon-thumb-zoom"><v-icon size="14">mdi-magnify-plus-outline</v-icon></span>
                </button>
                <UploadDropZone accept="image/png,image/jpeg,image/gif" :multiple="false" @files="onIconFiles" />
                <v-btn v-if="fileToUpload" icon="mdi-close" size="small" variant="text" @click="fileToUpload = null"></v-btn>
              </div>
            </v-col>

            <v-col cols="12"><div class="form-section">買受人</div></v-col>
            <v-col cols="12" sm="8">
              <v-text-field v-model="editedItem.billTo.name" label="公司名稱" variant="outlined" density="compact" hide-details autocomplete="off"></v-text-field>
              <BillToSuggest :query="editedItem.billTo.name" :history="billToHistory" @select="applyBillTo" />
            </v-col>
            <v-col cols="12" sm="4"><v-text-field v-model="editedItem.billTo.taxId" label="統編" variant="outlined" density="compact" hide-details></v-text-field></v-col>
            <v-col cols="12" sm="4"><v-text-field v-model="editedItem.contactName" label="聯絡人" variant="outlined" density="compact" hide-details></v-text-field></v-col>
            <v-col cols="12" sm="4"><v-text-field v-model="editedItem.contactPhone" label="聯絡人手機" variant="outlined" density="compact" hide-details></v-text-field></v-col>
            <v-col cols="12" sm="4"><v-text-field v-model="editedItem.contactEmail" label="聯絡人Email" :rules="rules.email" variant="outlined" density="compact" hide-details="auto"></v-text-field></v-col>
            <v-col cols="12" sm="4">
              <v-select
                v-model="subscriptionTypeSelection"
                :items="subscriptionTypeOptions"
                label="訂閱類型"
                variant="outlined"
                density="compact"
                hide-details
              ></v-select>
            </v-col>
            <v-col v-if="subscriptionTypeSelection === '其他'" cols="12" sm="4">
              <v-text-field v-model="otherSubscriptionType" label="其他類型" variant="outlined" density="compact" hide-details></v-text-field>
            </v-col>

            <template v-if="isEditing && editedItem.startDate">
              <v-col cols="12"><div class="form-section">訂閱期間</div></v-col>
              <v-col cols="6" sm="4"><v-text-field v-model="editedItem.startDate" label="啟用日期" type="date" variant="outlined" density="compact" hide-details></v-text-field></v-col>
              <v-col cols="6" sm="4"><v-text-field v-model="editedItem.endDate" label="停用日期" type="date" variant="outlined" density="compact" hide-details></v-text-field></v-col>

              <v-col cols="12">
                <div class="form-section d-flex align-center">
                  使用者人數方案
                  <v-spacer></v-spacer>
                  <v-btn size="small" variant="text" color="primary" prepend-icon="mdi-plus" @click="addUserTier">新增方案</v-btn>
                </div>
                <div
                  v-if="!editedItem.userLimitTiers || editedItem.userLimitTiers.length === 0"
                  class="text-center text-grey py-3"
                  style="border: 2px dashed #ccc; border-radius: 8px;"
                >尚未設定</div>
                <div v-for="(tier, index) in editedItem.userLimitTiers" :key="index" class="d-flex flex-wrap ga-2 align-center mb-2">
                  <v-text-field v-model.number="tier.count" label="人數" type="number" variant="outlined" density="compact" hide-details style="max-width: 100px;"></v-text-field>
                  <v-text-field v-model="tier.startDate" label="啟用日期" type="date" variant="outlined" density="compact" hide-details style="max-width: 170px;"></v-text-field>
                  <v-text-field v-model="tier.endDate" label="停用日期" type="date" variant="outlined" density="compact" hide-details style="max-width: 170px;"></v-text-field>
                  <v-chip v-if="tier.cycleId" size="x-small" label>系統啟用</v-chip>
                  <v-btn icon="mdi-delete" color="error" variant="text" size="small" @click="removeUserTier(index)"></v-btn>
                </div>
              </v-col>
            </template>

            <v-col cols="12">
              <div class="form-section">附件</div>
              <AttachmentField
                v-model="editedItem.attachments"
                :path-prefix="`subscriptions/${editedItem.projectId || 'misc'}/attachments`"
                :project-id="editedItem.projectId"
              />
            </v-col>

            <v-col cols="12" class="mt-2">
              <v-textarea v-model="editedItem.remarks" label="備註" rows="2" auto-grow variant="outlined" density="compact" hide-details></v-textarea>
            </v-col>
          </v-row>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="blue-darken-1" variant="text" @click="closeDialog">取消</v-btn>
          <v-btn color="blue-darken-1" variant="flat" @click="save" :loading="saving">{{ isEditing ? '儲存' : '建立並開始報價' }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <AttachmentViewer v-model="iconViewerOpen" :items="iconViewerItems" />

    <v-dialog v-model="deleteDialog" persistent max-width="400">
      <v-card>
        <v-card-title class="text-h6 d-flex align-center bg-red-lighten-4">
          <v-icon start color="red-darken-2">mdi-alert-circle-outline</v-icon>
          {{ itemToDelete.kind === 'service' ? '確認刪除專案服務' : '確認刪除訂閱' }}
        </v-card-title>
        <v-card-text>
          <template v-if="itemToDelete.kind === 'service'">
            您確定要刪除這筆專案服務嗎？<br>
            <br>
            <strong>服務:</strong> {{ itemToDelete.serviceName }} <br>
            <strong>買受人:</strong> {{ itemToDelete.billTo?.name || '—' }} <br>
          </template>
          <template v-else>
            您確定要刪除這筆訂閱紀錄嗎？<br>
            <br>
            <strong>建案:</strong> {{ itemToDelete.projectName }} <br>
            <strong>系統:</strong> {{ itemToDelete.systemFunction }} <br>
          </template>
          <br>
          此操作無法復原。
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn text @click="closeDeleteDialog">取消</v-btn>
          <v-btn color="error" text @click="confirmDelete" :loading="saving">確認刪除</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <PipelineDrawer
      v-model="drawerOpen"
      :subscription="drawerSub"
      :initial-cycle-no="drawerCycleNo"
      :first-appointment-date="drawerSub ? earliestAppointmentMap[drawerSub.projectId] || '' : ''"
      :settings="quoteSettings"
      :copy-sources="copySources"
      :bill-to-history="billToHistory"
      :quote-nos="quoteNos"
      :user="currentUser"
      :admin-key="adminKey"
      :project-id-validator="(id, s) => projectIdError(id, s.projectName, s.id, true)"
      :assign-project-id="assignProjectId"
      @updated="loadData"
      @edit="openEditDialog"
      @settings-saved="quoteSettings = mergeQuoteSettings($event)"
    />

    <ServiceCaseDialog
      v-model="serviceDialog"
      :item="serviceItem"
      :project-names="masterData.projectNames"
      :resolve-project-id="(name) => knownProjectByName(name)?.id || ''"
      :copy-sources="copySources"
      :bill-to-history="billToHistory"
      :user="currentUser"
      :admin-key="adminKey"
      @saved="onServiceSaved"
    />

    <QuoteSettingsDialog
      v-model="settingsDialog"
      :settings="quoteSettings"
      :admin-key="adminKey"
      @saved="quoteSettings = mergeQuoteSettings($event)"
    />
  </v-container>
</template>

<script setup>
import { useAiContext, mergeForm, cloneForm } from '@/aiAvatar/context';
import { projectIdError as checkProjectId, projectIdSiblings } from '@/services/admin/subscriptionFlow.js';
import { ref, onMounted, computed, nextTick, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { useRoute } from 'vue-router';
import { useUserStore } from '@/store/user';
import {
  fetchAllSubscriptions,
  fetchAllServiceProjects,
  deleteServiceProject,
  fetchMasterDataForSubscriptionForm,
  fetchEarliestValidAppointmentDates,
  fetchSubscriptionQuoteSettings,
  saveSubscriptionFields,
  addSubscription,
  updateSubscription,
  deleteSubscription,
  uploadSalesImage,
  updateProjectSalesSettings,
} from '@/api.js';
import {
  STAGES, PROGRESS_LABELS, SERVICE_PROGRESS_LABELS, legacyToCycles, normalizeCycle, currentCycleOf, cycleSummary, createCycle,
  quoteTotals, quoteStatusOf, taiwanToday, diffDays,
} from '@/utils/subscriptionPipeline';
import PipelineDrawer from '@/components/subscription/PipelineDrawer.vue';
import ServiceCaseDialog from '@/components/subscription/ServiceCaseDialog.vue';
import QuoteRecordList from '@/components/subscription/QuoteRecordList.vue';
import QuoteSettingsDialog from '@/components/subscription/QuoteSettingsDialog.vue';
import AttachmentField from '@/components/subscription/AttachmentField.vue';
import AttachmentViewer from '@/components/subscription/AttachmentViewer.vue';
import UploadDropZone from '@/components/subscription/UploadDropZone.vue';
import BillToSuggest from '@/components/subscription/BillToSuggest.vue';
import { mergeQuoteSettings } from '@/components/subscription/quoteDefaults';
import { prepareImageForUpload } from '@/utils/canvasCompress';
import { fileExtension } from '@/utils/attachmentFile';

const userStore = useUserStore();
const adminKey = computed(() => userStore.user?.key);
const currentUser = computed(() => ({ key: userStore.user?.key || '', name: userStore.user?.name || '' }));
const { mobile } = useDisplay();

const loading = ref(true);
const saving = ref(false);
const search = ref('');
const subscriptions = ref([]);
// 專案服務：不需訂閱的客製服務，與訂閱共用報價單與請款流程
const services = ref([]);
const cases = computed(() => [...subscriptions.value, ...services.value]);
const pageTab = ref(useRoute().query.tab === 'quotes' ? 'quotes' : 'cases');
const masterData = ref({ projectNames: [], systemFunctions: [] });
const projects = ref([]);
const quoteSettings = ref(mergeQuoteSettings(null));

// --- 篩選 ---
const statusFilter = ref([]);
const systemFilter = ref([]);
const stageFilter = ref('all');
const kindFilter = ref('all');
const KIND_TABS = [
  { value: 'all', title: '全部' },
  { value: 'subscription', title: '訂閱' },
  { value: 'service', title: '專案服務' },
];
const statusFilterOptions = ['啟用中', '即將到期', '已到期', '尚未啟用', '未啟用'];

const hasActiveFilters = computed(() =>
  statusFilter.value.length > 0 || systemFilter.value.length > 0 || !!search.value || stageFilter.value !== 'all' || kindFilter.value !== 'all'
);

function clearFilters() {
  statusFilter.value = [];
  systemFilter.value = [];
  stageFilter.value = 'all';
  kindFilter.value = 'all';
  search.value = '';
}

// 訂閱狀態／系統功能只適用訂閱
watch(kindFilter, (kind) => {
  if (kind === 'service') {
    statusFilter.value = [];
    systemFilter.value = [];
  }
  if ((kind === 'service' && stageFilter.value === 'activated') || (kind === 'subscription' && stageFilter.value === 'delivered')) {
    stageFilter.value = 'all';
  }
});

function stageMeta(key) {
  return STAGES.find(s => s.key === key) || STAGES[0];
}

// --- 最早有效驗屋預約 ---
const earliestLoading = ref(false);
const earliestAppointmentMap = ref({});

// --- 發票號碼 ---
const INVOICE_SHOWN = 2;

// 比對時忽略大小寫、連字號與空白（AB-12345678 ＝ ab12345678）
function normalizeInvoiceNo(s) {
  return String(s || '').toLowerCase().replace(/[^0-9a-z]/g, '');
}

// 各輪各期的發票號碼，新→舊；同一期填多張時以逗號／頓號／空白分隔
function invoicesOf(cycles) {
  const multiCycle = cycles.length > 1;
  const list = [];
  cycles.forEach(c => c.installments.forEach(inst => {
    String(inst.steps.invoice.invoiceNo || '').split(/[\s,，、;；]+/).filter(Boolean).forEach((no, i) => {
      list.push({ key: `${c.id}-${inst.id}-${i}`, no, norm: normalizeInvoiceNo(no), label: `${multiCycle ? `第${c.no}輪 ` : ''}${inst.label}` });
    });
  }));
  return list.reverse();
}

const invoiceKeyword = computed(() => normalizeInvoiceNo(search.value));

function invoiceMatched(inv) {
  return !!invoiceKeyword.value && inv.norm.includes(invoiceKeyword.value);
}

// 搜尋到的發票排到前面顯示
function shownInvoices(item) {
  const list = invoiceKeyword.value
    ? [...item.invoices].sort((a, b) => Number(invoiceMatched(b)) - Number(invoiceMatched(a)))
    : item.invoices;
  return list.slice(0, INVOICE_SHOWN);
}

const rows = computed(() => cases.value.map(sub => {
  const service = sub.kind === 'service';
  const earliest = service ? '' : earliestAppointmentMap.value[sub.projectId] || '';
  const pipeline = cycleSummary(currentCycleOf(sub.cycles), { firstAppointmentDate: earliest });
  return {
    ...sub,
    pipeline,
    stageRank: STAGES.findIndex(s => s.key === pipeline.stage),
    nextDate: pipeline.date,
    earliestAppointmentDate: earliest,
    invoices: invoicesOf(sub.cycles),
    displayName: service ? sub.serviceName : sub.projectName,
    displaySub: service ? [sub.billTo?.name, sub.projectName].filter(Boolean).join(' · ') : sub.billTo?.name || '',
  };
}));

const baseFilteredRows = computed(() => {
  const keyword = (search.value || '').trim().toLowerCase();
  return rows.value.filter(item => {
    if (kindFilter.value !== 'all' && item.kind !== kindFilter.value) return false;
    if (keyword) {
      const text = [item.projectName, item.serviceName, item.systemFunction, item.contactName, item.contactPhone, item.billTo?.name, item.remarks]
        .filter(Boolean).join(' ').toLowerCase();
      if (!text.includes(keyword) && !item.invoices.some(invoiceMatched)) return false;
    }
    if (statusFilter.value.length > 0) {
      const matched = statusFilter.value.some(f =>
        f === '即將到期' ? (item.status || '').startsWith('即將到期') : item.status === f
      );
      if (!matched) return false;
    }
    if (systemFilter.value.length > 0 && !systemFilter.value.includes(item.systemFunction)) return false;
    return true;
  });
});

// 未成交只在點「未成交」階段卡時列出，不計入「全部」
const filteredRows = computed(() => (
  stageFilter.value === 'all'
    ? baseFilteredRows.value.filter(r => r.pipeline.stage !== 'lost')
    : baseFilteredRows.value.filter(r => r.pipeline.stage === stageFilter.value)
));

// 「待啟用」只有訂閱、「待交付」只有專案服務
const shownStages = computed(() => STAGES.filter(s => !(
  (kindFilter.value === 'service' && s.key === 'activated') || (kindFilter.value === 'subscription' && s.key === 'delivered')
)));

const stageCards = computed(() => {
  const list = baseFilteredRows.value;
  const active = list.filter(r => r.pipeline.stage !== 'lost');
  return [
    { key: 'all', label: '全部', color: '', count: active.length, overdue: active.filter(r => r.pipeline.overdue).length },
    ...shownStages.value.map(s => {
      const inStage = list.filter(r => r.pipeline.stage === s.key);
      return { ...s, count: inStage.length, overdue: inStage.filter(r => r.pipeline.overdue).length };
    }),
  ];
});

// --- 排序 ---
function compareDatesEmptyLast(a, b) {
  if (a === b) return 0;
  if (!a) return 1;
  if (!b) return -1;
  return a < b ? -1 : 1;
}

function statusRank(item) {
  const s = item.status || '';
  if (s.startsWith('即將到期')) return 0;
  if (s === '啟用中') return 1;
  if (s === '尚未啟用') return 2;
  if (s === '未啟用') return 3;
  if (s === '已到期') return 4;
  return 5;
}

// 只看專案服務時，隱藏訂閱專用的欄位
const SUBSCRIPTION_ONLY_COLUMNS = ['status', 'systemFunction', 'currentUserLimit', 'endDate', 'earliestAppointmentDate'];
const headers = computed(() => ALL_HEADERS
  .filter(h => kindFilter.value !== 'service' || !SUBSCRIPTION_ONLY_COLUMNS.includes(h.key))
  .map(h => (h.key === 'displayName' ? { ...h, title: kindFilter.value === 'subscription' ? '建案名稱' : (kindFilter.value === 'service' ? '服務名稱' : '案件') } : h)));

const ALL_HEADERS = [
  { title: '狀態', key: 'status', width: 110, sortRaw: (a, b) => (statusRank(a) - statusRank(b)) || compareDatesEmptyLast(a.endDate, b.endDate) },
  { title: '案件', key: 'displayName', minWidth: 130 },
  { title: '系統功能', key: 'systemFunction', minWidth: 100 },
  { title: '進度', key: 'stageRank', minWidth: 150, sortRaw: (a, b) => (a.stageRank - b.stageRank) || compareDatesEmptyLast(a.nextDate, b.nextDate) },
  { title: '下一步', key: 'nextDate', minWidth: 170, sort: compareDatesEmptyLast },
  { title: '發票號碼', key: 'invoices', minWidth: 150, sortable: false },
  { title: '下次跟進', key: 'nextFollowUpDate', minWidth: 110, sort: compareDatesEmptyLast },
  { title: '使用者上限', key: 'currentUserLimit', align: 'center', width: 100 },
  { title: '訂閱期間', key: 'endDate', minWidth: 190, sort: compareDatesEmptyLast },
  { title: '聯絡人', key: 'contactName', minWidth: 110 },
  { title: '最早有效預約', key: 'earliestAppointmentDate', minWidth: 140, sort: compareDatesEmptyLast },
  { title: '備註', key: 'remarks', minWidth: 140 },
  { title: '操作', key: 'actions', sortable: false, align: 'center', width: 100 },
];

function relativeText(dateStr) {
  const d = diffDays(dateStr, taiwanToday());
  if (d === null) return { text: '', class: 'text-grey' };
  if (d < 0) return { text: `逾期 ${-d} 天`, class: 'text-red' };
  if (d === 0) return { text: '今天', class: 'text-red' };
  return { text: `${d} 天後`, class: d <= 30 ? 'text-orange' : 'text-grey' };
}

// 下一步提示色：灰＝尚未到、橘＝該請款／今天、紅＝逾期
const TONE_CLASS = { grey: 'text-grey', orange: 'text-orange-darken-2', red: 'text-red' };

function followUpHint(item) {
  return relativeText(item.nextFollowUpDate);
}

function earliestElapsedText(item) {
  const diff = diffDays(item.earliestAppointmentDate, taiwanToday());
  if (diff > 0) return `${diff} 天後`;
  if (diff === 0) return '就是今天';
  return `已過 ${-diff} 天`;
}

// 「最早有效預約」與目前款項預計請款日的差異
function earliestVsDueText(item) {
  const due = item.pipeline.installment?.dueDate;
  if (!due || !item.earliestAppointmentDate) return '';
  const diff = diffDays(due, item.earliestAppointmentDate);
  if (diff === 0) return '與請款日同日';
  return diff > 0 ? `請款日晚 ${diff} 天` : `請款日早 ${-diff} 天`;
}

// --- 抽屜 ---
const drawerOpen = ref(false);
const drawerSubId = ref(null);
const drawerCycleNo = ref(null);
const drawerSub = computed(() => rows.value.find(r => r.id === drawerSubId.value) || null);
useAiContext(() => {
  const sub = drawerOpen.value ? drawerSub.value : null;
  return { page: '訂閱管理', details: sub?.kind === 'subscription' ? { 目前訂閱: `${sub.displayName}・${sub.systemFunction}（訂閱編號 ${sub.id}）` } : {} };
}, {
  refresh: async ({ force }) => {
    if (!(await loadData())) return false;
    if (serviceDialog.value) return force; // 專案服務視窗不併入，關閉後就是最新
    if (!dialog.value || !isEditing.value || !editedBase) return true;
    const latest = subscriptions.value.find(s => s.id === editedItem.value.id);
    return latest ? mergeForm(editedItem.value, editedBase, toEditItem(latest), force) : false;
  },
});

function openDrawer(item, cycleNo = null) {
  drawerSubId.value = item.id;
  drawerCycleNo.value = cycleNo;
  drawerOpen.value = true;
}

// 報價單「從其他報價複製」來源
const copySources = computed(() => {
  const list = [];
  cases.value.forEach(s => {
    s.cycles.forEach(c => {
      if (!c.quote) return;
      const name = s.kind === 'service'
        ? [s.serviceName, s.billTo?.name].filter(Boolean).join(' · ')
        : `${s.projectName} · ${s.systemFunction} · 第${c.no}輪`;
      list.push({ title: `${name} · ${c.quote.date}`, quote: c.quote, sub: s });
    });
  });
  return list.sort((a, b) => (b.quote.date || '').localeCompare(a.quote.date || ''));
});

// --- 報價單紀錄：訂閱各輪與專案服務，一張報價單一列 ---
const isPdf = (att) => /pdf/i.test(att.contentType || '') || /\.pdf$/i.test(att.name || '');

const quoteRecords = computed(() => {
  const list = [];
  rows.value.forEach(r => {
    const service = r.kind === 'service';
    r.cycles.forEach(c => {
      if (!c.quote) return;
      const q = c.quote;
      const pdfs = (c.steps.quote.attachments || []).filter(isPdf);
      list.push({
        key: `${r.id}-${c.id}`,
        caseId: r.id,
        kind: r.kind,
        cycleNo: c.no,
        no: q.no || '',
        billToName: q.billTo?.name || r.billTo?.name || '',
        caseName: r.displayName,
        caseSub: service ? r.projectName || '' : `${r.systemFunction}${r.cycles.length > 1 ? ` · 第${c.no}輪` : ''}`,
        firstItem: q.items?.[0]?.name || '',
        amount: quoteTotals(q).finalAmount,
        version: q.version,
        date: q.date || '',
        status: quoteStatusOf(c, { firstAppointmentDate: r.earliestAppointmentDate }),
        pdf: pdfs[pdfs.length - 1] || null,
      });
    });
  });
  return list;
});

// 報價單編號可手動修改，存檔前檢查是否與其他報價單重複
const quoteNos = computed(() => {
  const list = [];
  cases.value.forEach(s => s.cycles.forEach(c => {
    if (c.quote?.no) list.push({ no: c.quote.no, caseId: s.id, cycleId: c.id });
  }));
  return list;
});

function openQuoteRecord(record) {
  openDrawer({ id: record.caseId }, record.cycleNo);
}

// --- 專案服務 ---
const serviceDialog = ref(false);
const serviceItem = ref(null);

function openServiceDialog(item = null) {
  serviceItem.value = item;
  serviceDialog.value = true;
}

async function onServiceSaved({ id, isNew }) {
  await loadData();
  if (isNew) {
    kindFilter.value = kindFilter.value === 'subscription' ? 'all' : kindFilter.value;
    pageTab.value = 'cases';
    openDrawer({ id });
  }
}

// 歷史買受人：同公司名稱＋統編合併為一筆
const billToHistory = computed(() => {
  const map = new Map();
  cases.value.forEach(s => {
    const name = (s.billTo?.name || '').trim();
    if (!name) return;
    const taxId = (s.billTo.taxId || '').trim();
    const key = `${name}|${taxId}`;
    const prev = map.get(key);
    map.set(key, {
      key,
      name,
      taxId,
      contactName: prev?.contactName || s.billTo.contactName || s.contactName || '',
      phone: prev?.phone || s.billTo.phone || s.contactPhone || '',
    });
  });
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
});

function applyBillTo(b) {
  editedItem.value.billTo = { ...editedItem.value.billTo, name: b.name, taxId: b.taxId };
  editedItem.value.contactName = b.contactName;
  editedItem.value.contactPhone = b.phone;
}

// --- 資料載入 ---
function userLimitOf(tiers) {
  const today = taiwanToday();
  return (tiers || []).reduce((sum, t) => (
    t.startDate && t.endDate && t.startDate <= today && today <= t.endDate ? sum + (Number(t.count) || 0) : sum
  ), 0);
}

async function loadData() {
  if (!adminKey.value) {
    alert('無法獲取管理者資訊，請重新登入。');
    return;
  }
  if (subscriptions.value.length === 0) loading.value = true;
  try {
    const [subs, mData, settings, svcs] = await Promise.all([
      fetchAllSubscriptions(adminKey.value),
      fetchMasterDataForSubscriptionForm(adminKey.value),
      fetchSubscriptionQuoteSettings().catch(() => null),
      fetchAllServiceProjects(adminKey.value).catch((e) => {
        console.warn('載入專案服務失敗:', e);
        return [];
      }),
    ]);

    services.value = svcs.map(svc => {
      const cycles = (svc.cycles || []).map(c => normalizeCycle({ ...c, kind: 'service' })).sort((a, b) => a.no - b.no);
      return {
        ...svc,
        kind: 'service',
        serviceName: svc.serviceName || '',
        projectName: svc.projectName || '',
        projectId: svc.projectId || '',
        billTo: { name: '', taxId: '', ...(svc.billTo || {}) },
        cycles: cycles.length ? cycles : [{ ...createCycle(1, 'service'), id: 'CYC-1' }],
      };
    });

    subscriptions.value = subs.map(sub => {
      const cycles = legacyToCycles(sub);
      const days = sub.startDate && sub.endDate ? (diffDays(sub.endDate, sub.startDate) + 1) : null;
      return {
        ...sub,
        kind: 'subscription',
        billTo: { name: '', taxId: '', ...(sub.billTo || {}) },
        // 無任何紀錄的訂閱給一個固定 id 的第 1 輪，首次操作時寫入
        cycles: cycles.length ? cycles : [{ ...createCycle(1), id: 'CYC-1' }],
        durationDays: days,
        currentUserLimit: userLimitOf(sub.userLimitTiers),
      };
    });

    projects.value = mData.projects;
    const pendingNames = subs.map(s => s.projectName).filter(Boolean);
    masterData.value = {
      projectNames: [...new Set([...mData.projects.map(p => p.name), ...pendingNames])],
      systemFunctions: mData.systemFunctions,
    };
    quoteSettings.value = mergeQuoteSettings(settings);

    loadEarliestAppointments();
    return true;
  } catch (error) {
    console.error('載入資料失敗:', error);
    alert('載入資料失敗: ' + error.message);
    return false;
  } finally {
    loading.value = false;
  }
}

async function loadEarliestAppointments() {
  earliestLoading.value = true;
  try {
    earliestAppointmentMap.value = await fetchEarliestValidAppointmentDates(subscriptions.value.map(s => s.projectId));
  } catch (e) {
    console.warn('載入最早有效預約日失敗:', e);
  } finally {
    earliestLoading.value = false;
  }
}

onMounted(loadData);

// --- 訂閱資料 Dialog ---
const dialog = ref(false);
const deleteDialog = ref(false);
const isEditing = ref(false);
const settingsDialog = ref(false);

const defaultItem = {
  id: null,
  projectName: '',
  projectId: '',
  iconUrl: '',
  systemFunction: [],
  userLimitTiers: [],
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  billTo: { name: '', taxId: '' },
  subscriptionType: '',
  startDate: '',
  endDate: '',
  remarks: '',
  attachments: [],
};
const editedItem = ref({ ...defaultItem });
const itemToDelete = ref({});

const fileToUpload = ref(null);
const newIconPreview = ref(null);
const iconPreviewUrl = computed(() => newIconPreview.value || editedItem.value.iconUrl);

// 建案圖示放大檢視：剛選的圖是 blob 網址、沒有副檔名，要指定 contentType 才會當圖片開
const iconViewerOpen = ref(false);
const iconViewerItems = computed(() => {
  const url = iconPreviewUrl.value;
  if (!url) return [];
  const ext = fileExtension(newIconPreview.value ? fileToUpload.value : { url }) || 'png';
  return [{ name: `${editedItem.value.projectName || ''}建案圖示.${ext}`, url, contentType: 'image/*' }];
});

watch(fileToUpload, (newFile) => {
  if (newIconPreview.value) {
    URL.revokeObjectURL(newIconPreview.value);
    newIconPreview.value = null;
  }
  const file = Array.isArray(newFile) ? newFile[0] : newFile;
  if (file) newIconPreview.value = URL.createObjectURL(file);
});

async function onIconFiles(files) {
  fileToUpload.value = await prepareImageForUpload(files[0]);
}

const subscriptionTypeOptions = ['月繳', '年繳', '季繳', '試用', '其他'];
const subscriptionTypeSelection = ref('');
const otherSubscriptionType = ref('');

// 已建立的建案，或尚在報價中 (僅存在於訂閱) 的建案
function knownProjectByName(name) {
  const project = projects.value.find(p => p.name === name);
  if (project) return { id: project.id, iconUrl: project.iconUrl || '' };
  const pending = subscriptions.value.find(s => s.projectName === name && s.projectId);
  return pending ? { id: pending.projectId, iconUrl: pending.projectIconUrl || '' } : null;
}

const projectIdError = (id, projectName, selfId = null, required = false) =>
  checkProjectId(id, projectName, { projects: projects.value, subscriptions: subscriptions.value, selfId, required });

async function assignProjectId(sub, projectId, oldId = '') {
  const siblings = projectIdSiblings(subscriptions.value, sub, oldId);
  await Promise.all(siblings.map(s => saveSubscriptionFields(s.id, { projectId }, adminKey.value)));
}

const rules = {
  required: [value => !!value || '此欄位為必填項。'],
  requiredArray: [value => (value && value.length > 0) || '請至少選擇一個項目。'],
  email: [value => !value || /.+@.+\..+/.test(value) || 'E-mail 格式不正確。'],
  projectId: [v => projectIdError(v, editedItem.value.projectName, editedItem.value.id) || true],
};

// 編輯時：已啟用或建案已建立則鎖定；新增時：既有建案自動帶入並鎖定
const originalProjectId = ref('');
const originalActivated = ref(false);
const isProjectIdDisabled = computed(() => {
  if (isEditing.value) {
    return originalActivated.value || (!!originalProjectId.value && projects.value.some(p => p.id === originalProjectId.value));
  }
  return !!knownProjectByName(editedItem.value.projectName);
});

watch(() => editedItem.value.projectName, (newName) => {
  if (isEditing.value) return;
  const known = knownProjectByName(newName);
  editedItem.value.projectId = known ? known.id : '';
  editedItem.value.iconUrl = known ? known.iconUrl : '';
});

function toEditItem(item) {
  const form = {
    ...item,
    billTo: { name: '', taxId: '', ...(item.billTo || {}) },
    userLimitTiers: (item.userLimitTiers || []).map(t => ({ ...t })),
    attachments: (item.attachments || []).map(att => ({ ...att })),
  };
  if (typeof form.systemFunction === 'string') form.systemFunction = [form.systemFunction];
  form.iconUrl = knownProjectByName(item.projectName)?.iconUrl || item.projectIconUrl || '';
  return form;
}

let editedBase = null;
function openEditDialog(item) {
  if (item?.kind === 'service') {
    openServiceDialog(item);
    return;
  }
  isEditing.value = !!item;
  fileToUpload.value = null;
  if (newIconPreview.value) {
    URL.revokeObjectURL(newIconPreview.value);
    newIconPreview.value = null;
  }

  if (item) {
    editedItem.value = toEditItem(item);
    editedBase = cloneForm(editedItem.value);
    originalProjectId.value = item.projectId || '';
    originalActivated.value = !!item.startDate;
  } else {
    editedItem.value = { ...defaultItem, billTo: { name: '', taxId: '' }, userLimitTiers: [], attachments: [], systemFunction: [] };
  }

  const currentType = item ? item.subscriptionType : '';
  if (currentType && subscriptionTypeOptions.includes(currentType)) {
    subscriptionTypeSelection.value = currentType;
    otherSubscriptionType.value = '';
  } else if (currentType) {
    subscriptionTypeSelection.value = '其他';
    otherSubscriptionType.value = currentType;
  } else {
    subscriptionTypeSelection.value = '';
    otherSubscriptionType.value = '';
  }
  dialog.value = true;
}

function closeDialog() {
  dialog.value = false;
}

function openDeleteDialog(item) {
  itemToDelete.value = { ...item };
  deleteDialog.value = true;
}

function closeDeleteDialog() {
  deleteDialog.value = false;
  nextTick(() => {
    itemToDelete.value = {};
  });
}

function addUserTier() {
  const today = taiwanToday();
  editedItem.value.userLimitTiers.push({ count: 1, paymentAmount: 0, paymentDate: today, startDate: today, endDate: today });
}

function removeUserTier(index) {
  editedItem.value.userLimitTiers.splice(index, 1);
}

const fileToBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.readAsDataURL(file);
  reader.onload = () => resolve(reader.result.split(',')[1]);
  reader.onerror = error => reject(error);
});

// 表格衍生欄位，不寫入 Firestore
const DERIVED_FIELDS = [
  'pipeline', 'stageRank', 'nextDate', 'earliestAppointmentDate', 'nextAgreedDate',
  'status', 'color', 'durationDays', 'currentUserLimit', 'iconUrl', 'cycles', 'invoices',
  'kind', 'displayName', 'displaySub',
];

async function save() {
  saving.value = true;
  try {
    if (!editedItem.value.projectName) throw new Error('請填寫建案名稱。');
    const projectId = (editedItem.value.projectId || '').trim();
    editedItem.value.projectId = projectId;
    if (!isProjectIdDisabled.value) {
      const idError = projectIdError(projectId, editedItem.value.projectName, editedItem.value.id);
      if (idError) throw new Error(idError);
    }
    const projectExists = !!projectId && projects.value.some(p => p.id === projectId);

    // 建案圖示：建案已存在 → 更新建案；尚未建立 → 暫存於訂閱，啟用時帶入
    let uploadedIconUrl = null;
    const iconFile = Array.isArray(fileToUpload.value) ? fileToUpload.value[0] : fileToUpload.value;
    if (iconFile) {
      const ext = iconFile.name.split('.').pop();
      const iconPath = projectId ? `projects/${projectId}/icon.${ext}` : `subscriptions/pending/icon_${Date.now()}.${ext}`;
      const { downloadURL } = await uploadSalesImage(iconPath, iconFile.name, await fileToBase64(iconFile), projectId || 'subscription');
      uploadedIconUrl = downloadURL;
    }

    const basePayload = { ...editedItem.value };
    DERIVED_FIELDS.forEach(k => delete basePayload[k]);
    basePayload.attachments = editedItem.value.attachments || [];
    basePayload.billTo = { ...(basePayload.billTo || {}) };
    basePayload.userLimitTiers = (basePayload.userLimitTiers || []).map(tier => ({
      ...tier,
      count: Number(tier.count) || 0,
      paymentAmount: Number(tier.paymentAmount) || 0,
    })).filter(tier => tier.startDate && tier.endDate);
    basePayload.subscriptionType = subscriptionTypeSelection.value === '其他' ? otherSubscriptionType.value : subscriptionTypeSelection.value;
    if (uploadedIconUrl && !projectExists) basePayload.projectIconUrl = uploadedIconUrl;

    let openId = null;
    if (isEditing.value) {
      basePayload.systemFunction = basePayload.systemFunction[0] || '';
      await updateSubscription(basePayload.id, basePayload, adminKey.value);
      if (projectId && projectId !== originalProjectId.value) {
        await assignProjectId(basePayload, projectId, originalProjectId.value);
      }
    } else {
      const systems = basePayload.systemFunction || [];
      if (systems.length === 0) throw new Error('請至少選擇一個系統功能。');
      const duplicate = systems.find(system => subscriptions.value.some(s =>
        ((projectId && s.projectId === projectId) || s.projectName === basePayload.projectName) && s.systemFunction === system
      ));
      if (duplicate) throw new Error(`「${basePayload.projectName}」的「${duplicate}」已有訂閱，續約請在該筆訂閱「開新一輪」。`);

      const stamp = Date.now();
      await Promise.all(systems.map((system, index) => {
        const id = `SUB-${stamp}-${index}`;
        if (index === 0) openId = id;
        return addSubscription(id, {
          ...basePayload,
          systemFunction: system,
          startDate: '',
          endDate: '',
          userLimitTiers: [],
          cycles: [createCycle(1)],
        }, adminKey.value);
      }));
      if (projectId) await assignProjectId({ id: null, projectName: basePayload.projectName }, projectId);
    }

    if (uploadedIconUrl && projectExists) {
      await updateProjectSalesSettings(projectId, { iconUrl: uploadedIconUrl });
    }

    closeDialog();
    await loadData();
    if (openId) openDrawer({ id: openId });
  } catch (error) {
    console.error('儲存失敗:', error);
    alert('儲存失敗: ' + error.message);
  } finally {
    saving.value = false;
  }
}

async function confirmDelete() {
  saving.value = true;
  try {
    if (itemToDelete.value.kind === 'service') await deleteServiceProject(itemToDelete.value.id, adminKey.value);
    else await deleteSubscription(itemToDelete.value.id, adminKey.value);
    if (drawerSubId.value === itemToDelete.value.id) drawerOpen.value = false;
    closeDeleteDialog();
    await loadData();
  } catch (error) {
    console.error('刪除失敗:', error);
    alert('刪除失敗: ' + error.message);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.subscription-table :deep(thead th) {
  white-space: nowrap;
  background-color: #f5f7fa !important;
  font-weight: 600 !important;
}
.subscription-table :deep(tbody td) {
  vertical-align: middle;
  padding-top: 6px !important;
  padding-bottom: 6px !important;
}
.subscription-table :deep(tbody tr) {
  cursor: pointer;
}
.remarks-cell {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 類型切換 */
.kind-bar {
  padding: 12px 16px 0;
}
.kind-bar :deep(.v-btn) {
  text-transform: none;
  letter-spacing: 0;
}

/* 階段卡 */
.stage-cards {
  display: flex;
  gap: 8px;
  padding: 12px 16px 4px;
  overflow-x: auto;
}
.stage-card {
  flex: 1 0 96px;
  padding: 8px 12px;
  border: 1px solid #e0e0e0;
  border-radius: 8px;
  cursor: pointer;
  background: #fff;
  transition: border-color 0.15s, background-color 0.15s;
}
.stage-card:hover {
  border-color: #90a4ae;
}
.stage-card.is-active {
  border-color: #004383;
  background: #eef4fb;
}
.stage-card-label {
  font-size: 12px;
  color: #546e7a;
  display: flex;
  align-items: center;
  white-space: nowrap;
}
.stage-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-right: 6px;
  display: inline-block;
}
.stage-card-count {
  font-size: 22px;
  font-weight: 700;
  line-height: 1.3;
}
.stage-card-sub {
  font-size: 11px;
  min-height: 15px;
}

/* 7 段進度條 */
.progress-bar {
  display: flex;
  gap: 2px;
  width: 112px;
}
.progress-bar span {
  flex: 1;
  height: 5px;
  border-radius: 2px;
  background: #e0e0e0;
}
.progress-bar span.is-on {
  background: #43a047;
}

.form-section {
  font-size: 13px;
  font-weight: 700;
  color: #004383;
  margin-top: 8px;
}

/* 建案圖示縮圖：點擊放大 */
.icon-thumb {
  position: relative;
  display: inline-flex;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  cursor: zoom-in;
}
.icon-thumb:focus-visible {
  outline: 2px solid #004383;
  outline-offset: 2px;
}
.icon-thumb-zoom {
  position: absolute;
  right: 2px;
  bottom: 2px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
}

@media (max-width: 959.98px) {
  /* 避開全站左上角漢堡鈕 */
  .sub-page {
    padding-top: 58px;
  }
}
</style>
