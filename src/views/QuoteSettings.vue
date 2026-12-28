<template>
  <v-container fluid>
    <v-overlay 
      :model-value="isGeneratingPdf" 
      class="align-center justify-center blur-background" 
      persistent
    >
      <div class="d-flex flex-column align-center">
        <v-progress-circular 
          indeterminate 
          size="64" 
          color="#008CFF"  
          class="mb-4"
        ></v-progress-circular>
        <p class="text-h6 text-black">正在產生報價單，請稍候...</p>
      </div>
    </v-overlay>

   <!-- ✅ [改版] 頁首工具列：macOS 風格（淡灰毛玻璃底、細底線、統一白底/藍底按鈕、建案下拉改為 popup button 樣式）
        群組 1 建案下拉＋標題｜群組 2 返回／新增戶別／移除全部｜群組 3 活動訊息＋「功能」分群磚格選單（管理功能整合）
        手機：標題與右側鈕同列 → 建案下拉整行 → 動作鈕整行 -->
   <div class="page-toolbar">
    <div class="toolbar-group toolbar-group-project">
      <v-select
        :model-value="projectId"
        @update:model-value="onToolbarProjectSelect"
        :items="authorizedProjects"
        item-title="name"
        item-value="id"
        placeholder="選擇建案"
        variant="solo"
        flat
        density="compact"
        hide-details
        prepend-inner-icon="mdi-office-building-marker-outline"
        menu-icon="mdi-unfold-more-horizontal"
        class="project-selector"
      ></v-select>
    </div>

    <!-- 🔐 隱藏解鎖：連點標題 8 次（或鍵盤連按 8 次 a）→ 期款類別/方式可選條件外範本；解鎖後顯示開鎖 icon，點擊重新上鎖 -->
    <span class="toolbar-title tap-unlock-target" @click="tapTemplateUnlock">
      <v-icon size="18" class="toolbar-title-icon">mdi-file-document-edit-outline</v-icon>
      <span class="d-none d-md-inline toolbar-title-project">{{ projectName }}</span>
      <span class="d-none d-md-inline toolbar-title-sep">/</span>
      <span>報價單設定</span>
      <v-icon
        v-if="templateUnlocked"
        size="16"
        color="orange-darken-2"
        class="ml-1 template-unlock-icon"
        title="已解鎖：可選擇條件外的期款範本（點擊重新上鎖）"
        @click.stop="lockTemplateSelection"
      >mdi-lock-open-variant</v-icon>
    </span>

    <span class="toolbar-divider" aria-hidden="true"></span>

    <div class="toolbar-group toolbar-group-main">
      <!-- 從「列印報價」(?pick=1) 進入時不提供返回（避免回到報價系統銷控模式） -->
      <button v-if="!isPickEntry" type="button" class="mac-btn" @click="goBack">
        <v-icon size="16">mdi-chevron-left</v-icon><span>返回銷控</span>
      </button>

      <button type="button" class="mac-btn mac-btn--primary" @click="openUnitPicker">
        <v-icon size="16">mdi-plus</v-icon><span>新增戶別</span>
      </button>

      <!-- 全域房貸試算（與漢堡選單同一個視窗） -->
      <button type="button" class="mac-btn toolbar-mortgage-btn" @click="uiStore.openMortgageCalculator()">
        <v-icon size="16">mdi-calculator-variant-outline</v-icon><span>房貸試算</span>
      </button>

      <button type="button" class="mac-btn" @click="isLoanQuoteVisible = true">
        <v-icon size="16">mdi-bank-outline</v-icon><span>公司借貸報價</span>
      </button>

      <button
        v-if="quoteStore.items.length > 0"
        type="button"
        class="mac-btn mac-btn--danger"
        @click="confirmClearDialog = true"
      >
        <v-icon size="16">mdi-trash-can-outline</v-icon><span>移除全部戶別</span>
      </button>
    </div>

    <div class="toolbar-group toolbar-group-actions">
      <v-tooltip text="活動訊息" location="bottom">
        <template v-slot:activator="{ props }">
          <button v-bind="props" type="button" class="mac-btn mac-btn--icon" aria-label="活動訊息" @click="handleOpenActivityMessage">
            <v-icon size="17">mdi-bullhorn-outline</v-icon>
          </button>
        </template>
      </v-tooltip>

      <!-- ✅ 功能選單：報價單備註／方案編輯器／配套門檻／核准設定／簡介網址，僅銷控管理權限人員可見 -->
      <v-menu
        v-if="canEditQuoteRemark"
        v-model="isToolsMenuOpen"
        :close-on-content-click="false"
        location="bottom end"
        :offset="8"
      >
        <template v-slot:activator="{ props }">
          <button v-bind="props" type="button" class="mac-btn" :class="{ 'is-open': isToolsMenuOpen }">
            <v-icon size="16">mdi-view-grid-outline</v-icon><span>功能</span><v-icon size="14" class="mac-btn-chevron">mdi-chevron-down</v-icon>
          </button>
        </template>
        <v-card class="desktop-tools-menu" rounded="lg" elevation="8">
          <div v-for="group in toolGroups" :key="group.title" class="desktop-tools-section">
            <div class="desktop-tools-label">{{ group.title }}</div>
            <div class="desktop-tools-grid">
              <button
                v-for="tool in group.tools"
                :key="tool.label"
                type="button"
                class="desktop-tool"
                @click="runTool(tool.action)"
              >
                <span class="desktop-tool-icon"><v-icon size="22">{{ tool.icon }}</v-icon></span>
                <span class="desktop-tool-label">{{ tool.label }}</span>
              </button>
            </div>
          </div>
        </v-card>
      </v-menu>
    </div>
   </div>

      <v-dialog
      v-model="isQuoteEditorDialogVisible"
      fullscreen
      persistent
      transition="dialog-bottom-transition"
    >
     <PrintQuotation
        v-if="isQuoteEditorDialogVisible" 
        @close="isQuoteEditorDialogVisible = false"
        :project-name="projectName" :project-id="projectId" :personnel="selectedPersonnel"
      />
    </v-dialog>

      <v-spacer></v-spacer>
     



    <v-card class="mt-4">
      <v-card-text>
        <div v-if="quoteStore.items.length === 0" class="text-center py-10">
          <p>報價單中沒有任何戶別。</p>
          <v-btn
            v-if="isPickEntry"
            color="primary"
            class="mt-4"
            prepend-icon="mdi-home-plus"
            @click="openUnitPicker"
          >新增戶別</v-btn>
          <v-btn v-else color="primary" class="mt-4" @click="goBack">返回銷控表</v-btn>
        </div>
        <div v-else class="quote-list">
          <!-- ✅ [重構] 表頭與 QuoteItem 桌機列同步：5 個資訊群組（戶別／房屋價格／車位／購屋條件／總價）＋ 操作欄 -->
          <div class="quote-item-header d-none d-md-flex">
            <div class="qi-cell qi-col-unit">戶別</div>
            <div class="qi-cell qi-col-house">房屋價格</div>
            <div class="qi-cell qi-col-parking">車位</div>
            <div class="qi-cell qi-col-options">購屋條件</div>
            <div class="qi-cell qi-col-total">總價</div>
            <div class="qi-cell qi-col-actions"></div>
          </div>
          <v-card v-for="item in quoteStore.items" :key="item.internalId" class="quote-item-card">
          <QuoteItem
              :item="item"
              :payment-terms-data="paymentTermsData"
              :package-terms-data="packageTermsData"
              :payment-templates="paymentTemplates"
              :company-loan-templates="companyLoanTemplates"
              :quote-plans="quotePlans"
              :show-package-deal="showPackageDealColumns"
              :is-loading="loading"
              :all-parking-data="parkingStore.parkingData || []"
              :project-id="projectId"
              :all-sales-images="projectSalesImages"
              :template-unlocked="templateUnlocked"
              @remove="quoteStore.removeItem(item.internalId)"
              
            />
          </v-card>
        </div>
      </v-card-text>
    </v-card>
    
    <v-card class="mt-4" v-if="quoteStore.items.length > 0">
      <v-card-text>
        <v-row align="center">
          <v-col cols="12" md="2">
          <v-select 
                  variant="outlined" 
                  label="報價人員" 
                  :items="personnelOptions" 
                  v-model="selectedPersonnel" 
                  :readonly="!canEditPersonnel" 
                  item-title="name" 
                  return-object
                  :loading="loading"  ></v-select>
          </v-col>

          <v-col cols="12" md="2">
              <v-text-field 
                  variant="outlined" 
                  label="聯絡電話" 
                  :model-value="personnelPhone" 
                  readonly
                  :loading="loading"  ></v-text-field>
          </v-col>
          <v-col cols="12" md="8" class="text-center text-md-right">
          <!-- ✅ [新增] 列印報價單(含期款)：勾選戶別後每戶產生一頁 A4 報價單；macOS 主要按鈕，手機版滿版 -->
          <button
            type="button"
            class="mac-btn mac-btn--primary mac-btn--lg mb-2 mb-md-0"
            :class="{ 'mac-btn--block': smAndDown, 'mr-3': showLegacyQuotePrintButton && !smAndDown }"
            @click="handleOpenQuotePrint"
          >
            <v-icon size="18">mdi-printer-outline</v-icon><span>列印報價單(含期款)</span>
          </button>
          <!-- ✅ [停用] 舊版「列印報價單」：暫時隱藏，僅保留上方(含期款)版本。
               欲恢復顯示，將 showLegacyQuotePrintButton 改為 true 即可。 -->
          <v-btn
          v-if="showLegacyQuotePrintButton"
          color="green"
          size="x-large"

          @click="openQuoteEditor" prepend-icon="mdi-printer"
        >
          列印報價單 </v-btn>

          </v-col>
        </v-row>
      </v-card-text>
    </v-card>

    <!-- ✅ [新增] 釘選活動訊息：燈箱管理模式釘選的文件以橫向縮圖列顯示，點縮圖開燈箱直接跳到該張 -->
    <v-card v-if="pinnedActivityMessages.length > 0" class="mt-4 pinned-activity-card">
      <div class="pinned-activity-header">
        <span class="pinned-activity-title">
          <v-icon size="18" color="orange-darken-2">mdi-bullhorn-outline</v-icon>活動訊息
        </span>
        <button type="button" class="mac-btn" @click="handleOpenActivityMessage">
          <v-icon size="16">mdi-image-multiple-outline</v-icon><span>看全部</span>
        </button>
      </div>
      <div class="pinned-activity-strip">
        <button
          v-for="item in pinnedActivityMessages"
          :key="item.id"
          type="button"
          class="pinned-activity-thumb"
          :title="activityPublicName(item)"
          @click="openPinnedActivityMessage(item)"
        >
          <div class="pinned-activity-media">
            <ActivityThumb :item="item" fit="height" class="pinned-activity-preview" />
            <span class="pinned-activity-zoom"><v-icon size="16">mdi-magnify-plus-outline</v-icon></span>
          </div>
          <!-- 只顯示標題（放在圖片下方，不蓋住海報；PDF 沒標題用檔名）；說明在點開後的字幕列 -->
          <span v-if="activityPublicName(item)" class="pinned-activity-caption">{{ activityPublicName(item) }}</span>
        </button>
      </div>
    </v-card>

    <v-dialog v-model="isSlideDialogVisible" fullscreen hide-overlay transition="dialog-bottom-transition">
      <v-card class="d-flex flex-column">
        <v-toolbar dark color="primary" density="compact">
          <v-btn icon dark @click="isSlideDialogVisible = false">
            <v-icon>mdi-close</v-icon>
          </v-btn>
          <v-toolbar-title>車位表</v-toolbar-title>
          <v-spacer></v-spacer>
        </v-toolbar>

        <div class="flex-grow-1" style="position: relative;">
          <v-overlay
            :model-value="isLoadingSlide"
            class="align-center justify-center"
            persistent
            scrim="rgba(0, 0, 0, 0.6)"
          >
            <div class="text-center">
              <v-progress-circular
                indeterminate
                color="#008CFF"
                size="64"
              ></v-progress-circular>
              <p class="mt-4 text-body-1 text-black">正在載入最新車位表...</p>
            </div>
          </v-overlay>

          <div v-if="isContentLoaded" class="fill-height">
            <iframe
              v-if="slideEmbedUrl"
              :src="slideEmbedUrl"
              frameborder="0"
              width="100%"
              height="100%"
              allowfullscreen="true"
              style="display: block;"
            ></iframe>
            <div v-else class="d-flex flex-column justify-center align-center fill-height">
              <v-icon size="80" color="grey-lighten-1">mdi-alert-circle-outline</v-icon>
              <p class="mt-4 text-h6 text-grey">無法載入車位表</p>
              <p class="text-body-1 text-grey">點擊左上角關閉按鈕，或手動重新整理。</p>
            </div>
          </div>
        </div>
      </v-card>
    </v-dialog>
    
    <!-- 活動訊息彈窗 (圖檔燈箱版) -->
    <ActivityMessageViewer
      v-model="isActivityDialogVisible"
      :project-id="projectId"
      :project-name="projectName"
      :can-upload="canUploadActivityMessage"
      :initial-id="activityInitialId"
    />

    <!-- ✅ [新增] 列印前配套提醒：有配套價但未勾選配套的戶別，先讓使用者決定再進入列印 -->
    <QuotePackageReminderDialog
      v-model="isPackageReminderVisible"
      :units="packageReminderUnits"
      @confirm="handlePackageReminderConfirm"
    />

    <!-- ✅ [新增] 列印報價單(含期款)：勾選戶別 → 每戶一頁 A4 報價單 -->
    <QuotePrintDialog
      v-model="isQuotePrintDialogVisible"
      :project-id="projectId"
      :project-name="projectName"
      :personnel-name="selectedPersonnel?.name || ''"
      :personnel-phone="personnelPhone"
    />

    <!-- 公司借貸報價單：任意借款金額／利率／期數＋費用明細，A4 直式列印（所有報價人員可用） -->
    <CompanyLoanQuoteDialog
      v-model="isLoanQuoteVisible"
      :project-id="projectId"
      :project-name="projectName"
      :personnel-name="selectedPersonnel?.name || ''"
      :personnel-phone="personnelPhone"
      :unit-options="loanQuoteUnitOptions"
      :can-manage-templates="canEditQuoteRemark"
    />

    <!-- ✅ [新增] 報價單備註富文本編輯器（銷控管理權限） -->
    <QuoteRemarkEditorDialog
      v-model="isRemarkEditorVisible"
      :project-id="projectId"
    />

    <!-- ✅ [新增] 配套總價上限設定（銷控管理權限） -->
    <QuotePackageLimitDialog
      v-model="isPackageLimitDialogVisible"
      :project-id="projectId"
    />

    <!-- ✅ [新增] 報價核准設定：主管清單＋議價授權額度（銷控管理權限） -->
    <QuoteApprovalSettingDialog
      v-model="isApprovalSettingDialogVisible"
      :project-id="projectId"
    />

    <!-- ✅ [新增] 方案編輯器（銷控管理權限） -->
    <QuotePlanEditorDialog
      v-model="isPlanEditorVisible"
      :project-id="projectId"
      :payment-templates="paymentTemplates"
    />

    <!-- ✅ [新增] 建案簡介網址設定（銷控管理權限）：供列印報價單產生 QR Code -->
    <QuoteIntroUrlDialog
      v-model="isIntroUrlDialogVisible"
      :project-id="projectId"
      :project-name="projectName"
    />

    <v-dialog v-model="pdfResultDialog" max-width="600px" persistent>
      <v-card>
        <v-card-title class="d-flex justify-space-between align-center">
          <span>報價單產出成功</span>
          <v-btn icon="mdi-close" variant="text" @click="pdfResultDialog = false"></v-btn>
        </v-card-title>
        <v-card-text class="text-center">
          <p class="mb-4">您可以點擊下方連結查看，或使用手機掃描QR Code。</p>
          <v-btn :href="generatedPdfUrl" target="_blank" color="primary" class="mb-4" prepend-icon="mdi-open-in-new">
            開啟報價單
          </v-btn>
          <div class="d-flex justify-center qr-code-container">
              <qrcode-vue :value="generatedPdfUrl" :size="200" level="H" />
          </div>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="pdfResultDialog = false">關閉</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
    
    <!-- 新增：期款範本選擇對話框 -->
    <v-dialog v-model="templateSelectionDialog" persistent max-width="700px">
      <v-card>
        <v-card-title class="bg-primary text-white d-flex align-center">
          <v-icon start>mdi-format-list-bulleted</v-icon>
          選擇期款範本
        </v-card-title>
        
        <v-card-text class="pt-4">
          <div v-if="currentQuoteItem">
            <v-alert type="info" class="mb-4">
              <div class="font-weight-medium">
                <strong>{{ currentQuoteItem.unitId }}</strong> 有多個適用的期款範本，請選擇一個：
              </div>
              <div class="text-caption mt-1">
                總價：{{ quoteStore.getFinalTotalPrice(currentQuoteItem.internalId).toLocaleString() }}萬 | 
                {{ currentQuoteItem.isFirstTimeBuyer === '是' ? '首購' : '非首購' }}
              </div>
            </v-alert>
            
            <v-radio-group v-model="selectedTemplateId" mandatory class="mt-4">
              <v-radio
                v-for="template in availableTemplates"
                :key="template.id"
                :value="template.id"
                class="mb-3"
              >
                <template v-slot:label>
                  <div class="ml-2">
                    <div class="font-weight-medium text-h6">{{ template.templateName }}</div>
                    <div class="text-caption text-grey-darken-1 mt-1">
                      <v-chip size="small" color="blue" variant="outlined" class="mr-2">
                        {{ formatTemplatePriceRange(template) }}
                      </v-chip>
                      <v-chip size="small" color="green" variant="outlined" class="mr-2">
                        {{ formatTemplateBuyerType(template) }}
                      </v-chip>
                      <v-chip size="small" color="orange" variant="outlined">
                        {{ template.paymentCategory }}
                      </v-chip>
                    </div>
                    <div class="text-caption text-grey mt-1">
                      包含 {{ template.items?.length || 0 }} 個期款項目
                    </div>
                  </div>
                </template>
              </v-radio>
            </v-radio-group>
          </div>
        </v-card-text>
        
        <v-divider></v-divider>
        <v-card-actions class="pa-4">
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="cancelTemplateSelection">
            取消
          </v-btn>
          <v-btn 
            color="primary" 
            variant="flat"
            @click="confirmTemplateSelection"
            :disabled="!selectedTemplateId"
          >
            確認選擇
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 走「列印報價」進入時的戶別選擇彈窗（也供報價設定內「新增戶別」重複開啟） -->
    <QuoteUnitPickerDialog
      v-model="unitPickerVisible"
      :units="pickerUnits"
      :project="salesProject"
      @confirm="onPickerConfirm"
      @cancel="onPickerCancel"
    />

    <!-- 移除全部戶別 確認 -->
    <v-dialog v-model="confirmClearDialog" max-width="400" persistent>
      <v-card>
        <v-card-title class="d-flex align-center">
          <v-icon start color="error">mdi-delete-sweep</v-icon>
          移除全部戶別
        </v-card-title>
        <v-card-text>確定要移除報價單中的全部戶別嗎？此動作無法復原。</v-card-text>
        <v-card-actions class="pa-4">
          <v-spacer></v-spacer>
          <v-btn variant="text" @click="confirmClearDialog = false">取消</v-btn>
          <v-btn color="error" variant="flat" @click="removeAllUnits">確定移除</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-container>
</template>

<script setup>
import { useAiContext } from '@/aiAvatar/context.js';
import { ref, onMounted, onUnmounted, computed, watch, nextTick, defineAsyncComponent } from 'vue';
import { useToast, POSITION } from 'vue-toastification';
import { useRoute, useRouter } from 'vue-router';
import { useDisplay } from 'vuetify';
import { formatTemplateBuyerType, formatTemplatePriceRange } from '@/utils/paymentTemplateMatch';
import { useQuoteStore } from '@/store/quoteStore';
import { useUserStore } from '@/store/user';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { useParkingStore } from '@/store/parkingStore';
import { useAdminStore } from '@/store/adminStore'; // 1. 引入 adminStore
import {
  generateQuotePdf,
  fetchQuotePersonnelList,
  fetchSalesPersonnelList, // 新增 Firestore 版本
  fetchPaymentTermTemplates, // 新增：期款範本 API
  fetchCompanyLoanTemplates, // 公司借貸範本 API（期款範本附掛用）
  selectApplicableTemplates, // 新增：範本選擇邏輯
  listenToQuotePlans, // ✅ [新增] 方案編輯器：即時監聽方案清單
  listenToActivityMessages, // ✅ [新增] 釘選活動訊息縮圖列
} from '@/api';
import { useSlideViewer } from '@/composables/useSlideViewer';
import { useTapUnlock } from '@/composables/useTapUnlock';
import { useKeyUnlock } from '@/composables/useKeyUnlock';
import QrcodeVue from 'qrcode.vue';
import QuoteItem from '@/components/QuoteItem.vue';
// 改為 async 載入：PrintQuotation 帶入 fabric/jspdf 等大型套件，僅在使用者點「列印報價單」時才下載
const PrintQuotation = defineAsyncComponent(() => import('@/views/PrintQuotation.vue'));
import ActivityMessageViewer from '@/components/ActivityMessageViewer.vue';
import ActivityThumb from '@/components/activity/ActivityThumb.vue';
import { activityPublicName } from '@/utils/activityMessage';
import QuoteUnitPickerDialog from '@/components/QuoteUnitPickerDialog.vue';
import QuotePrintDialog from '@/components/QuotePrintDialog.vue';
import QuotePackageReminderDialog from '@/components/QuotePackageReminderDialog.vue';
import QuoteRemarkEditorDialog from '@/components/QuoteRemarkEditorDialog.vue';
import QuotePackageLimitDialog from '@/components/QuotePackageLimitDialog.vue';
import QuoteApprovalSettingDialog from '@/components/QuoteApprovalSettingDialog.vue';
import QuoteIntroUrlDialog from '@/components/QuoteIntroUrlDialog.vue';
import QuotePlanEditorDialog from '@/components/QuotePlanEditorDialog.vue';
import CompanyLoanQuoteDialog from '@/components/CompanyLoanQuoteDialog.vue';
import { useSalesDataStore } from '@/store/salesDataStore';
import { toQuoteUnitData } from '@/utils/quoteUnitData';

// ✅ [停用] 舊版「列印報價單」按鈕開關：暫時隱藏，只保留「列印報價單(含期款)」。
// 改為 true 即可恢復顯示（相關的 openQuoteEditor / PrintQuotation 邏輯皆保留未刪除）。
const showLegacyQuotePrintButton = false;

const route = useRoute();
const router = useRouter();
const { smAndDown } = useDisplay(); // ✅ [優化] 手機版功能列/按鈕尺寸
const quoteStore = useQuoteStore();
const userStore = useUserStore();
const uiStore = useUiStore();
const projectStore = useProjectStore();
const parkingStore = useParkingStore();
const adminStore = useAdminStore();
const salesDataStore = useSalesDataStore();
const toast = useToast();

onUnmounted(() => {
    parkingStore.cleanup();
});

// ✅ [A2] 車位資料到位／異動時，依 spotId 刷新各戶已選車位的表價、底價與面積（persist 快照不再過期）
const parkingSpotKey = p => String(p?.spotId || p?.['車位編號'] || '');
let parkingSyncToastShown = false;
function syncSelectedParkingFromStore() {
  const source = parkingStore.parkingData || [];
  if (source.length === 0 || quoteStore.items.length === 0) return;
  const byId = new Map();
  source.forEach(p => { const k = parkingSpotKey(p); if (k) byId.set(k, p); });

  const changedUnits = [];
  const missingSpots = [];
  quoteStore.items.forEach(item => {
    let changed = false;
    const refreshed = (item.selectedParking || []).map(sp => {
      const key = parkingSpotKey(sp);
      const fresh = key ? byId.get(key) : null;
      if (!fresh) {
        if (key && !missingSpots.includes(key)) missingSpots.push(key);
        return sp;
      }
      const next = {
        ...sp,
        price_list: fresh.price_list ?? fresh['表價'] ?? fresh['車位表價'] ?? sp.price_list,
        price_floor: fresh.price_floor ?? fresh['底價'] ?? fresh['車位底價'] ?? sp.price_floor,
        area: fresh.area ?? fresh['車位面積(m²)'] ?? fresh['車位面積'] ?? sp.area ?? null,
        area_ping: fresh.area_ping ?? fresh['車位面積_坪'] ?? fresh['車位面積(坪)'] ?? sp.area_ping ?? null,
      };
      if (Number(next.price_list) !== Number(sp.price_list)) changed = true;
      return next;
    });
    if (changed) {
      quoteStore.updateParking(item.internalId, refreshed);
      changedUnits.push(item.unitId);
    } else if (refreshed.some((r, i) => r !== (item.selectedParking || [])[i])) {
      // 僅底價／面積異動：靜默更新
      quoteStore.updateParking(item.internalId, refreshed);
    }
  });

  if (!parkingSyncToastShown && (changedUnits.length > 0 || missingSpots.length > 0)) {
    parkingSyncToastShown = true;
    if (changedUnits.length > 0) toast.info(`${changedUnits.join('、')} 的車位表價已依最新資料更新`);
    if (missingSpots.length > 0) toast.warning(`車位 ${missingSpots.join('、')} 已不存在於銷控資料，請重新選擇車位`);
  }
}
watch(() => parkingStore.parkingData, syncSelectedParkingFromStore, { immediate: true });

const { 
  isSlideDialogVisible,
  slideEmbedUrl,
  openSlideViewer,
  isLoadingSlide,
  isContentLoaded
} = useSlideViewer();

const loading = ref(true);
const error = ref(null);
const projectId = computed(() => route.params.projectName);
const projectName = computed(() => {
  if (!projectStore.idToNameMap || !projectId.value) {
    return '載入中...';
  }
  return projectStore.idToNameMap[projectId.value] || '載入中...';
});

// 是否由「列印報價」入口進入（?pick=1）→ 不提供返回功能
const isPickEntry = computed(() => route.query.pick === '1');
const confirmClearDialog = ref(false);

// 可切換的建案：使用者於「報價系統」有權限的建案（供標題切換建案，免回入口頁）
const authorizedProjects = computed(() =>
  (projectStore.projectsList || []).filter(p =>
    userStore.hasProjectPermission('報價系統', p.name)
  )
);

const personnelOptions = ref([]);
const canEditPersonnel = ref(false);
const selectedPersonnel = ref(null);
const quoteParkingSlideId = ref('');
const paymentTermsData = ref([]); // 保留向後相容性
const packageTermsData = ref([]); 
const isGeneratingPdf = ref(false);
const pdfResultDialog = ref(false);
const generatedPdfUrl = ref('');
const isQuoteEditorDialogVisible = ref(false);

// ✅ [新增] 走「列印報價」(?pick=1) 進入時的戶別選擇彈窗
const unitPickerVisible = ref(false);

// 🔐 [新增] 期款範本條件外解鎖：期款類別/期款方式預設只能選符合「物件類型、總價區間、首購/非首購」的範本，
// 解鎖後可選任意範本。狀態只存在本頁生命週期（不持久化），離開頁面或切換建案自動上鎖。
// 觸發：鍵盤連按 8 次 a（aaaaaaaa，keyup 偵測）或連點標題「報價單設定」8 次。
const templateUnlocked = ref(false);
function unlockTemplateSelection() {
  if (templateUnlocked.value) return;
  templateUnlocked.value = true;
  toast.success('已解鎖：可選擇條件外的期款範本', { position: POSITION.BOTTOM_CENTER, timeout: 2000 });
}
function lockTemplateSelection() {
  if (!templateUnlocked.value) return;
  templateUnlocked.value = false;
  resetTapTemplateUnlock();
  toast.info('已重新上鎖期款範本選擇', { position: POSITION.BOTTOM_CENTER, timeout: 1500 });
}
const { tap: tapTemplateUnlock, reset: resetTapTemplateUnlock } = useTapUnlock(unlockTemplateSelection);
// 戶別選擇彈窗開啟期間暫停（該彈窗使用同一組解鎖碼，避免一次按鍵同時解鎖兩層）
const { attach: attachTemplateKeyUnlock, detach: detachTemplateKeyUnlock } = useKeyUnlock(
  unlockTemplateSelection,
  { isPaused: () => unitPickerVisible.value }
);
onMounted(attachTemplateKeyUnlock);
onUnmounted(detachTemplateKeyUnlock);
watch(projectId, (newId, oldId) => {
  if (newId !== oldId) {
    templateUnlocked.value = false;
    resetTapTemplateUnlock();
  }
});
const pickerUnits = ref([]);

// --- 新增：期款範本選擇相關狀態 ---
const paymentTemplates = ref([]); // 只存放啟用的期款範本
const companyLoanTemplates = ref([]); // 公司借貸範本（期款範本附掛時顯示攤還表）
const templateSelectionDialog = ref(false); // 範本選擇對話框
const availableTemplates = ref([]); // 符合條件的範本列表
const selectedTemplateId = ref(''); // 使用者選擇的範本ID
const currentQuoteItem = ref(null); // 目前處理的報價項目

// --- 活動訊息相關狀態 ---
const isActivityDialogVisible = ref(false);
const activityInitialId = ref('');

// ✅ [新增] 釘選活動訊息：監聽該建案活動訊息，過濾出「已釘選且未隱藏」者，順序沿用活動訊息排序
const activityMessages = ref([]);
let unsubActivityMessages = null;
const pinnedActivityMessages = computed(() =>
  activityMessages.value.filter(m => m.pinnedToQuote && !m.hidden)
);
function subscribeActivityMessages() {
  if (unsubActivityMessages) unsubActivityMessages();
  activityMessages.value = [];
  if (!projectId.value) return;
  unsubActivityMessages = listenToActivityMessages(
    projectId.value,
    (items) => { activityMessages.value = items; },
    () => { activityMessages.value = []; }
  );
}
onMounted(subscribeActivityMessages);
onUnmounted(() => {
  if (unsubActivityMessages) unsubActivityMessages();
});
watch(projectId, (newId, oldId) => {
  if (newId && newId !== oldId) subscribeActivityMessages();
});
function openPinnedActivityMessage(item) {
  activityInitialId.value = item?.id || '';
  isActivityDialogVisible.value = true;
}

// ✅ [新增] 列印報價單(含期款) 對話框
const isQuotePrintDialogVisible = ref(false);

// ✅ [新增] 列印前配套提醒：找出「有配套價、達配套門檻、但尚未勾選配套」的戶別
const isPackageReminderVisible = ref(false);
const packageReminderUnits = ref([]);
const packagePriceThreshold = computed(() => {
  const project = projectStore.getProjectById(projectId.value) || projectStore.currentProject;
  const raw = project?.quotePackageThreshold;
  if (raw === null || raw === undefined || raw === '') return null;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : null;
});
function collectPackageReminderUnits() {
  return quoteStore.items
    .filter(item => {
      const pkg = Number(item.unitDetails?.price_package_deal) || 0;
      if (pkg <= 0 || item.usePackageDeal) return false;
      // 與 QuoteItem 的 isPackageDealAllowed 一致：以未套配套的原始總價（房屋表價＋車位）判斷門檻
      if (packagePriceThreshold.value !== null) {
        const housePrice = Number(item.unitDetails?.price_list_house_total) || 0;
        const parkingTotal = quoteStore.getParkingTotalPrice(item.internalId);
        if ((housePrice + parkingTotal) < packagePriceThreshold.value) return false;
      }
      return true;
    })
    .map(item => {
      const originalTotal = quoteStore.getNegotiatedHousePrice(item.internalId) + quoteStore.getParkingTotalPrice(item.internalId);
      const packagePrice = Number(item.unitDetails?.price_package_deal) || 0;
      return {
        internalId: item.internalId,
        unitId: item.unitId,
        propertyType: item.unitDetails?.propertyType || item.unitDetails?.layout || '',
        originalTotal,
        packagePrice,
        packageAmount: originalTotal - packagePrice
      };
    });
}
function handleOpenQuotePrint() {
  const pending = collectPackageReminderUnits();
  if (pending.length === 0) {
    isQuotePrintDialogVisible.value = true;
    return;
  }
  packageReminderUnits.value = pending;
  isPackageReminderVisible.value = true;
}
async function handlePackageReminderConfirm(selectedIds) {
  (selectedIds || []).forEach(id => quoteStore.updateUnitField(id, 'usePackageDeal', true));
  // 等 QuoteItem 的 watcher 依新配套狀態同步 printPaymentData 後，再開啟列印視窗
  await nextTick();
  isQuotePrintDialogVisible.value = true;
}

// ✅ [新增] 報價單備註編輯器對話框
const isRemarkEditorVisible = ref(false);

// 公司借貸報價單：戶別選項取自目前報價清單
const isLoanQuoteVisible = ref(false);
const loanQuoteUnitOptions = computed(() => [...new Set(quoteStore.items.map(i => i.unitId).filter(Boolean))]);

// ✅ [新增] 配套總價上限設定對話框
const isPackageLimitDialogVisible = ref(false);

// ✅ [新增] 報價核准設定對話框（主管清單＋議價授權額度）
const isApprovalSettingDialogVisible = ref(false);

// ✅ [新增] 建案簡介網址（報價單 QR Code）設定對話框
const isIntroUrlDialogVisible = ref(false);

// ✅ [新增] 方案編輯器對話框與方案清單（即時監聽，供 QuoteItem「選擇方案」使用）
const isPlanEditorVisible = ref(false);
const quotePlans = ref([]);
let unsubQuotePlans = null;
function subscribeQuotePlans() {
  if (unsubQuotePlans) unsubQuotePlans();
  quotePlans.value = [];
  if (!projectId.value) return;
  unsubQuotePlans = listenToQuotePlans(projectId.value, (plans) => {
    quotePlans.value = plans;
  });
}
onMounted(subscribeQuotePlans);
onUnmounted(() => {
  if (unsubQuotePlans) unsubQuotePlans();
});
watch(projectId, (newId, oldId) => {
  if (newId && newId !== oldId) subscribeQuotePlans();
});

// ✅ [新增] 報價單備註編輯權限：系統/超級管理員或具該案「銷控系統」權限（與活動訊息管理相同標準）
useAiContext(() => ({ projectId: projectId.value, page: '報價單設定' }), {
  // 報價人員與所選戶別不動，只換價格與範本
  refresh: async () => {
    if (loading.value) return true;
    const [templates, loanTemplates] = await Promise.all([fetchPaymentTermTemplates(projectId.value), fetchCompanyLoanTemplates(projectId.value)]);
    remapQuoteItems(salesDataStore.getProjectData(projectId.value).households || []);
    if (templates.status === 'success') paymentTemplates.value = templates.data;
    if (loanTemplates.status === 'success') companyLoanTemplates.value = loanTemplates.data;
    return templates.status === 'success' && loanTemplates.status === 'success';
  },
});

const canEditQuoteRemark = computed(() => {
  const roles = userStore.user?.roles || [];
  if (roles.includes('超級管理員') || roles.includes('系統管理員')) return true;
  return userStore.hasProjectPermission('銷控系統', projectName.value);
});

const canUploadActivityMessage = computed(() => {
  const roles = userStore.user?.roles || [];
  if (roles.includes('超級管理員') || roles.includes('系統管理員')) return true;
  return userStore.hasProjectPermission('銷控系統', projectName.value);
});

// 報價系統可見欄位：以銷控資料 store 的即時專案文件為準（含 quoteFieldDefaults）
const salesProject = computed(() => salesDataStore.getProjectData(projectId.value)?.project || null);

// --- 計算引擎 (維持不變) ---
function applyRounding(value, method, precisionSpec) {
    const precision = String(precisionSpec).includes('.') ? String(precisionSpec).split('.')[1].length : 0;
    if (!method) return Number(value.toFixed(precision));
    const multiplier = Math.pow(10, precision);
    let roundedValue;
    switch (method) {
          case '無條件進位': roundedValue = Math.ceil(value * multiplier) / multiplier; break;
          case '四捨五入': roundedValue = Math.round(value * multiplier) / multiplier; break;
          case '無條件捨去': roundedValue = Math.floor(value * multiplier) / multiplier; break;
          default: roundedValue = value;
    }
    return Number(roundedValue.toFixed(precision));
}
function parseFormula(formula, context) {
    let expression = String(formula);
    expression = expression.replace(/(\d+(\.\d+)?)%/g, (match, number) => `(${number}/100)`);
    expression = expression.replace(new RegExp(context.priceKeyword, 'g'), context.priceValue);
    if (expression.includes('條件設定值')) {
       expression = expression.replace(/條件設定值/g, context.currentTermValue);
    }
    const references = expression.match(/[A-Z]/g) || [];
    for (const refId of references) {
       if (context.results[refId] === undefined) {
          throw new Error(`公式無法計算，因為參照的項目 '${refId}' 尚未被計算。`);
       }
       expression = expression.replace(new RegExp(refId, 'g'), context.results[refId]);
    }
    try {
       return new Function(`return ${expression}`)();
    } catch (e) {
       throw new Error(`公式錯誤 "${formula}" -> 最終表達式 "${expression}": ${e.message}`);
    }
}
function runCalculationEngine(terms, priceValue, priceKeyword, conditionContext = null) {
    const results = {};
    if (!terms || terms.length === 0) return results;
    const pendingTerms = new Map(terms.map(t => [t['編號'], t]));
    let calculationMadeInLoop = true;
    let loops = 0;
    while (pendingTerms.size > 0 && calculationMadeInLoop && loops < terms.length + 5) {
       calculationMadeInLoop = false;
       loops++;
       pendingTerms.forEach((term, id) => {
          if (!term['計算方式']) return;
          try {
             let currentTermValue = 0;
             if (conditionContext && term[conditionContext.conditionCol]) {
                currentTermValue = parseFloat(term[conditionContext.conditionCol]) || 0;
             }
             const context = { priceValue, priceKeyword, currentTermValue, results };
             const amount = parseFormula(term['計算方式'], context);
             results[id] = applyRounding(amount, term['進位方式'], term['進位值']);
             pendingTerms.delete(id);
             calculationMadeInLoop = true;
          } catch (e) {
         // Silent catch
          }
       });
    }
    if (pendingTerms.size > 0) {
       const unresolvedIds = Array.from(pendingTerms.keys()).join(', ');
       throw new Error(`項目 ${unresolvedIds} 可能存在循環依賴或公式錯誤。`);
    }
    return results;
}

// --- 新增：適用於新資料格式的計算引擎 ---

// 新的計算引擎，適用於 Firestore 期款範本格式
function runNewCalculationEngine(templateItems, totalPrice) {
    const results = {};
    const calculations = {};
    
    // 第一步：設定基本變數
    calculations['總價'] = totalPrice;
    calculations['配套金額'] = 0; // 如果需要配套金額變數
    
    // 第二步：處理所有項目（按依賴順序）
    const processedItems = new Set();
    let maxIterations = templateItems.length * 3; // 防止無限循環
    
    while (processedItems.size < templateItems.length && maxIterations > 0) {
        maxIterations--;
        
        for (const item of templateItems) {
            if (processedItems.has(item.id)) continue;
            
            try {
                // 嘗試計算這個項目
                const result = evaluateFormula(item.formula, calculations);
                
                // 應用四捨五入規則
                const roundedResult = applyNewRounding(
                    result, 
                    item.roundingMethod, 
                    item.roundingValue
                );
                
                calculations[item.name] = roundedResult;
                results[item.id] = {
                    name: item.name,
                    value: roundedResult,
                    formula: item.formula,
                    parentId: item.parentId
                };
                
                processedItems.add(item.id);
                
            } catch (error) {
                // 如果計算失敗，可能是因為依賴項目還未計算
                // 在下一輪迭代中再試
                continue;
            }
        }
    }
    
    // 檢查是否還有未處理的項目
    if (processedItems.size < templateItems.length) {
        const unprocessed = templateItems
            .filter(item => !processedItems.has(item.id))
            .map(item => item.name)
            .join(', ');
        throw new Error(`無法計算期款項目: ${unprocessed}。可能存在循環依賴或公式錯誤。`);
    }
    
    return results;
}

// 公式計算函數
function evaluateFormula(formula, variables) {
    let expression = String(formula);
    
    console.log(`[DEBUG] 開始計算公式: ${formula}`);
    console.log(`[DEBUG] 可用變數:`, variables);
    
    // 按變數名稱長度排序（長的先替換，避免部分匹配問題）
    const sortedVars = Object.entries(variables).sort((a, b) => b[0].length - a[0].length);
    
    // 替換變數
    for (const [varName, value] of sortedVars) {
        if (typeof value === 'number' && !isNaN(value)) {
            // 使用全域替換，但要確保變數名稱的完整匹配
            const escapedVarName = varName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const regex = new RegExp(`\\b${escapedVarName}\\b`, 'g');
            expression = expression.replace(regex, value.toString());
        }
    }
    
    console.log(`[DEBUG] 變數替換後: ${expression}`);
    
    // 處理百分比（5% -> 0.05）
    expression = expression.replace(/(\d+(?:\.\d+)?)%/g, '($1/100)');
    
    console.log(`[DEBUG] 百分比處理後: ${expression}`);
    
    // 驗證表達式只包含安全字符
    if (!/^[0-9+\-*/.() ]+$/.test(expression)) {
        console.warn(`[DEBUG] 表達式包含非安全字符: ${expression}`);
        throw new Error(`公式包含不支援的字符: ${expression}`);
    }
    
    try {
        const result = Function('"use strict"; return (' + expression + ')')();
        console.log(`[DEBUG] 計算結果: ${result}`);
        
        if (typeof result !== 'number' || isNaN(result)) {
            throw new Error('計算結果不是有效數字');
        }
        
        return result;
    } catch (error) {
        console.error(`[DEBUG] 計算錯誤:`, error);
        throw new Error(`公式計算錯誤: "${formula}" -> "${expression}": ${error.message}`);
    }
}

// 四捨五入規則應用（新版本）
function applyNewRounding(value, method, roundingValue = 1) {
    const divisor = roundingValue || 1;
    
    switch (method) {
        case '四捨五入':
            return Math.round(value / divisor) * divisor;
        case '無條件進位':
            return Math.ceil(value / divisor) * divisor;
        case '無條件捨去':
            return Math.floor(value / divisor) * divisor;
        default:
            return Math.round(value); // 預設四捨五入到整數
    }
}





// --- 其他所有函式 ---


// --- 處理活動訊息點擊事件 ---
function handleOpenActivityMessage() {
  activityInitialId.value = '';
  isActivityDialogVisible.value = true;
}

const showPackageDealColumns = computed(() => {
    if (quoteStore.items.length === 0) return false;
    return quoteStore.items.some(item => item.unitDetails && item.unitDetails.price_package_deal);
});
const personnelPhone = computed(() => selectedPersonnel.value?.phone || '');
const formatNumber = (val, frac = 2) => {
    if (val === null || val === undefined || val === '') return 'N/A';
    const num = parseFloat(val);
    if (isNaN(num)) return 'N/A';
    return num.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: frac });
};
// 依最新戶別資料更新報價單內容
function remapQuoteItems(households) {
    const allUnitData = households;
    pickerUnits.value = allUnitData;

    // 更新 quoteStore 中每個 item 的 unitDetails（伺服器快照整包替換；議價由參數推導，無需重套）
    const repricedUnits = [];
    const missingUnits = [];
    const lockedUnits = []; // ✅ 銷控議價開關已關閉但仍有議價 → 恢復表價
    quoteStore.items.forEach(item => {
        const matchedUnit = allUnitData.find(unit => unit.unitId === item.unitId);
        if (matchedUnit) {
            const prevList = Number(item.unitDetails?.price_list_house_total) || 0;
            const mapped = toQuoteUnitData(matchedUnit, salesProject.value);
            // 確保 price_package_deal 正確對應
            // 整包以伺服器快照替換（不保留舊鍵），被「報價顯示」設定隱藏的欄位才不會殘留在報價單裡
            item.unitDetails = {
                ...mapped,
                price_package_deal: mapped.price_package_deal || mapped['配套價格'] || mapped['配套價']
            };
            const nextList = Number(item.unitDetails?.price_list_house_total) || 0;
            // ✅ [A2] 表價異動且有議價 → 告知使用者議價已依新表價重新計算
            if (item.unitDetails.allowNegotiation === false && quoteStore.hasNegotiation(item.internalId)) {
                quoteStore.resetNegotiationPrice(item.internalId);
                lockedUnits.push(item.unitId);
            } else if (prevList !== nextList && quoteStore.hasNegotiation(item.internalId)) {
                repricedUnits.push(item.unitId);
            }
        } else if (!missingUnits.includes(item.unitId)) {
            missingUnits.push(item.unitId);
        }
    });
    if (lockedUnits.length > 0) {
        toast.warning(`${lockedUnits.join('、')} 已由銷控設為不可議價，議價調整已恢復表價`);
    }
    if (repricedUnits.length > 0) {
        toast.info(`${repricedUnits.join('、')} 表價已更新，議價已依新表價重新計算`);
    }
    if (missingUnits.length > 0) {
        toast.warning(`${missingUnits.join('、')} 已不存在於銷控資料，請移除後重新加入`);
    }
}

async function loadPageData() {
    loading.value = true;

    // ✅ [A5] 正規化 persist 還原的舊資料：補齊缺欄位、舊版「改寫表價」議價資料遷移為推導模式
    quoteStore.normalizeItems();

    // ✅ [新增] 進入報價頁正規化：所有戶別（含 persist 還原的舊資料）首購狀態一律重設為「首購」
    quoteStore.resetAllToFirstTimeBuyer();

    projectStore.setCurrentProject(projectId.value);
    
    // 確保 projectStore 已初始化
    if (!projectStore.idToNameMap || Object.keys(projectStore.idToNameMap).length === 0) {
        await projectStore.fetchProjects();
    }
    
    const actualProjectName = projectId.value;
    
    // 初始化車位資料監聽
    parkingStore.initializeParkingData(actualProjectName);
    
    // ✅ [效能] 所有資料一次並行載入：
    //   - 戶別資料改由 salesDataStore（Firestore salesHouseholds，30 分鐘快取 + 即時監聽）提供，
    //     取代舊的 fetchSalesControlData（Vercel 代理 → Apps Script → Google Sheets，是整頁最慢的一段）。
    //     欄位映射與「新增戶別」彈窗 / 戶別詳情「加入報價」共用 toQuoteUnitData，確保三處一致。
    //   - 報價人員清單與管理員資料原本串在戶別資料之後才開始，現在一起並行。
    // 舊版「配套期款範本」（Apps Script 回傳）只餵給早已停用的舊版 PaymentDetails（paymentTermsData 恆為空），固定給空陣列。
    packageTermsData.value = [];
    const [salesDataRes, templatesRes, loanTemplatesRes, personnelRes, adminDataRes] = await Promise.allSettled([
        salesDataStore.loadProjectData(actualProjectName), // 戶別資料（Firestore）
        fetchPaymentTermTemplates(projectId.value), // 載入期款範本
        fetchCompanyLoanTemplates(projectId.value), // 載入公司借貸範本
        fetchSalesPersonnelList(projectId.value), // 報價人員
        adminStore.loadAdminData(userStore.user.key) // 權限資料
    ]);

    try {
        // 處理銷控資料 - 更新 unitDetails
        if (salesDataRes.status === 'rejected') {
            throw new Error(`載入戶別資料失敗: ${salesDataRes.reason?.message || salesDataRes.reason}`);
        }
        remapQuoteItems(salesDataStore.getProjectData(actualProjectName).households || []);

        // 處理期款範本資料
        if (templatesRes.status === 'fulfilled' && templatesRes.value.status === 'success') {
            paymentTemplates.value = templatesRes.value.data;
            // 清除暫存報價的失效選擇，避免下拉欄位顯示已停用的範本 ID 或類別。
            const disabledIds = new Set(templatesRes.value.disabledTemplateIds);
            const resetUnits = [];
            for (const item of quoteStore.items) {
                const general = disabledIds.has(item.manualTemplate?.templateId);
                const pkg = disabledIds.has(item.manualPackageTemplate?.templateId);
                if (general) quoteStore.updateItemManualTemplate(item.internalId, { category: null, templateId: null });
                if (pkg) quoteStore.updateItemManualPackageTemplate(item.internalId, { category: null, templateId: null });
                if (general || pkg) resetUnits.push(item.unitId);
                for (const plan of item.appliedPlans || []) {
                    if (disabledIds.has(plan.selectedPaymentTemplateId)) plan.selectedPaymentTemplateName = null;
                }
            }
            if (resetUnits.length) toast.warning(`${resetUnits.join('、')} 原選期款範本已停用，已恢復自動判斷，請確認期款。`);
            console.log(`載入了 ${templatesRes.value.data.length} 個期款範本`);
        } else {
            const msg = templatesRes.status === 'fulfilled' ? templatesRes.value.message : templatesRes.reason?.message;
            throw new Error(`載入期款範本失敗: ${msg}`);
        }

        // 處理公司借貸範本（載入失敗不阻斷報價流程，僅不顯示攤還表）
        if (loanTemplatesRes.status === 'fulfilled' && loanTemplatesRes.value.status === 'success') {
            companyLoanTemplates.value = loanTemplatesRes.value.data;
        } else {
            const msg = loanTemplatesRes.status === 'fulfilled' ? loanTemplatesRes.value.message : loanTemplatesRes.reason?.message;
            console.warn(`載入公司借貸範本失敗: ${msg}`);
            companyLoanTemplates.value = [];
        }

    } catch (err) {
        console.error('載入資料失敗:', err);
        error.value = err.message;
    }

  try {
        if (adminDataRes.status === 'rejected') {
            console.warn('載入管理員資料失敗（不阻斷）:', adminDataRes.reason?.message || adminDataRes.reason);
        }
        if (personnelRes.status === 'rejected') {
            throw new Error('無法獲取報價人員列表: ' + (personnelRes.reason?.message || personnelRes.reason));
        }

        if (personnelRes.value.status === 'success') {
            const allPersonnelList = personnelRes.value.data.personnelList;

            // 排序邏輯 (維持不變)
            allPersonnelList.sort((a, b) => {
                const orderA = (a.order !== undefined && a.order !== null) ? Number(a.order) : 999999;
                const orderB = (b.order !== undefined && b.order !== null) ? Number(b.order) : 999999;
                return orderA !== orderB ? orderA - orderB : (a.name || '').localeCompare(b.name || '', 'zh-Hant');
            });

            // --- 2. 權限判斷（adminStore 已在上方並行載入） ---
            // 檢查該用戶在「當前建案」下，是否擁有「報價系統銷售選單」權限
            // ✅ 使用 userStore 自身綁定的權限，避免使用 adminStore 導致一般用戶誤判
            const userPermissions = userStore.user?.permissions || {};
            const hasMenuPermission = userPermissions[projectId.value]?.systems?.includes('報價系統銷售選單');

            // 權限判斷：
            // 只要擁有「報價系統銷售選單」權限，或者本身是系統管理員/超級管理員，即可選擇其他人員
            const isSalesManager = hasMenuPermission || 
                                   userStore.user.roles?.includes('系統管理員') || 
                                   userStore.user.roles?.includes('超級管理員');
            
            if (isSalesManager) {
                // 管理權限：可選擇所有人員
                personnelOptions.value = allPersonnelList;
                canEditPersonnel.value = true;
                
                const currentUser = allPersonnelList.find(p => p.phone === userStore.user.key);
                if (currentUser) {
                    selectedPersonnel.value = currentUser;
                } else if (allPersonnelList.length > 0) {
                    selectedPersonnel.value = allPersonnelList[0];
                }
            } else {
                // 一般用戶：只能使用自己的資料
                const currentUserData = {
                    name: userStore.user.name,
                    phone: userStore.user.key
                };
                personnelOptions.value = [currentUserData];
                selectedPersonnel.value = currentUserData;
                canEditPersonnel.value = false;
            }
        } else {
            throw new Error('無法獲取報價人員列表: ' + personnelRes.value.message);
        }
    } catch (err) {
        console.error('載入權限或報價人員失敗:', err);
        error.value = err.message;
    } finally {
        loading.value = false;
    }
}
onMounted(loadPageData);

// --- 新增：範本選擇邏輯函數 ---

// 檢查並選擇期款範本的函數
function checkAndSelectPaymentTemplate(item) {
    const finalTotal = quoteStore.getFinalTotalPrice(item.internalId);
    const buyerType = item.isFirstTimeBuyer === '是' ? '首購' : '非首購';
    
    // ✅ [新增] 取得物件類型 (優先讀取 propertyType，若無則讀取 layout 或預設 '住家')
    // 注意：這裡必須從 item.unitDetails 讀取，因為 item 本身可能沒有這個欄位
    const propertyType = item.unitDetails?.propertyType || item.unitDetails?.layout || '住家';
    
    // 找出符合條件的範本
    const applicableTemplates = selectApplicableTemplates(
        paymentTemplates.value, 
        finalTotal, 
        buyerType,
        propertyType // ✅ [修改] 將物件類型傳入 API
    );
    
    if (applicableTemplates.length === 0) {
        throw new Error(
            `找不到適用於「${item.unitId}」的期款範本。\n` +
            `條件：${propertyType}、總價 ${finalTotal.toLocaleString()}萬、${buyerType}`
        );
    } else if (applicableTemplates.length === 1) {
        // 只有一個符合的範本，直接使用
        return applicableTemplates[0];
    } else {
        // 多個符合的範本，需要讓使用者選擇
        currentQuoteItem.value = item;
        availableTemplates.value = applicableTemplates;
        templateSelectionDialog.value = true;
        return null; // 等待使用者選擇
    }
}

// 確認範本選擇的函數
function confirmTemplateSelection() {
    const selectedTemplate = availableTemplates.value.find(
        t => t.id === selectedTemplateId.value
    );
    
    if (selectedTemplate) {
        templateSelectionDialog.value = false;
        // 繼續生成報價單，使用選中的範本
        continueGenerateQuote(currentQuoteItem.value, selectedTemplate);
    }
}

// 取消範本選擇的函數
function cancelTemplateSelection() {
    templateSelectionDialog.value = false;
    selectedTemplateId.value = '';
    currentQuoteItem.value = null;
    availableTemplates.value = [];
    isGeneratingPdf.value = false; // 停止生成流程
}

// 繼續生成報價單（使用者選擇範本後）
async function continueGenerateQuote(item, selectedTemplate) {
    item.selectedPaymentTemplate = selectedTemplate;
    
    // 檢查是否所有項目都已選擇範本
    const allHaveTemplates = quoteStore.items.every(i => i.selectedPaymentTemplate);
    
    if (allHaveTemplates) {
        await generateQuoteWithTemplates();
    }
}

function goBack() {
    const sourceMode = route.query.viewMode;
    const backRouteName = sourceMode === 'quote' ? 'QuoteSystem' : 'SalesControlSystem';
    
    // 修改：保留 query 參數，確保返回上一頁時狀態 (viewMode) 能被正確識別，
    // 避免上一頁誤判為新進入而清空 store 中的資料。
    router.push({ 
        name: backRouteName, 
        params: { projectName: projectId.value },
        query: { ...route.query } 
    });
}

function openQuoteEditor() {
  isQuoteEditorDialogVisible.value = true;
}

// ✅ [新增] 建案銷控圖片：供 QuoteItem 點擊戶別開啟圖片燈箱（salesDataStore 已快取，重複呼叫不會重載）
const projectSalesImages = computed(() => salesDataStore.getProjectData(projectId.value).images || []);

async function ensureSalesImagesLoaded() {
  try {
    await salesDataStore.loadProjectData(projectId.value);
  } catch (e) {
    console.error('[QuoteSettings] 載入銷控圖片失敗:', e);
  }
}
onMounted(ensureSalesImagesLoaded);
watch(projectId, (newId) => { if (newId) ensureSalesImagesLoaded(); });

// ✅ [新增] 走「列印報價」進入（?pick=1）且報價單為空 → 開戶別選擇彈窗
async function maybeOpenPickerOnEntry() {
  if (route.query.pick === '1' && quoteStore.items.length === 0) {
    try {
      await salesDataStore.loadProjectData(projectId.value);
      pickerUnits.value = salesDataStore.getProjectData(projectId.value).households || [];
    } catch (e) {
      console.error('[QuoteSettings] 載入戶別清單失敗:', e);
      pickerUnits.value = [];
    }
    unitPickerVisible.value = true;
  }
}
onMounted(maybeOpenPickerOnEntry);

// 切換建案（SPA 內，不 full reload，避免冷啟動時路由守衛建案資料未就緒）：
// route param 變更 → 就地清空並重載本頁資料
watch(projectId, async (newId, oldId) => {
  if (!newId || newId === oldId) return;
  parkingStore.cleanup();
  error.value = null;
  unitPickerVisible.value = false;
  pickerUnits.value = [];
  quoteStore.clearAllNegotiations();
  quoteStore.clearQuote();
  await loadPageData();
  await maybeOpenPickerOnEntry();
});

// 報價設定內「新增戶別」：載入戶別清單（快取）後開啟選擇彈窗
async function openUnitPicker() {
  if (!pickerUnits.value || pickerUnits.value.length === 0) {
    try {
      await salesDataStore.loadProjectData(projectId.value);
      pickerUnits.value = salesDataStore.getProjectData(projectId.value).households || [];
    } catch (e) {
      console.error('[QuoteSettings] 載入戶別清單失敗:', e);
      pickerUnits.value = [];
    }
  }
  unitPickerVisible.value = true;
}

// 移除全部戶別
function removeAllUnits() {
  quoteStore.clearQuote();
  confirmClearDialog.value = false;
}

// 切換建案（免回入口頁；SPA 內導向，watch(projectId) 會就地清空並重載資料，
// 不做 window.location.reload 以免冷啟動時路由守衛建案資料未就緒被踢回 Home）
async function switchProject(p) {
  if (!p || p.id === projectId.value) return;
  await router.push({
    name: 'QuoteSettings',
    params: { projectName: p.id },
    query: { ...route.query },
  });
}

// 戶別選擇彈窗：確認 → 逐筆加入 quoteStore（沿用允許重複）
function onPickerConfirm(unitDataArr) {
  (unitDataArr || []).forEach(u => quoteStore.addItem(u));
  unitPickerVisible.value = false;
}

// 戶別選擇彈窗：取消 → 僅關閉彈窗（不提供返回，停留在報價設定）
function onPickerCancel() {
  unitPickerVisible.value = false;
}



// ✅ [改版] 頁首工具列（對齊銷控系統）：建案下拉切換、管理功能整合為「功能」分群磚格選單
function onToolbarProjectSelect(id) {
  const target = authorizedProjects.value.find(p => p.id === id);
  if (target) switchProject(target);
}
const isToolsMenuOpen = ref(false);
const toolGroups = computed(() => [
  {
    title: '報價內容',
    tools: [
      { icon: 'mdi-note-edit-outline', label: '報價單備註', action: () => { isRemarkEditorVisible.value = true; } },
      { icon: 'mdi-star-box-multiple', label: '方案編輯器', action: () => { isPlanEditorVisible.value = true; } },
    ],
  },
  {
    title: '設定',
    tools: [
      { icon: 'mdi-cash-lock', label: '配套總價門檻', action: () => { isPackageLimitDialogVisible.value = true; } },
      { icon: 'mdi-account-check', label: '報價核准設定', action: () => { isApprovalSettingDialogVisible.value = true; } },
      { icon: 'mdi-qrcode', label: '建案簡介網址', action: () => { isIntroUrlDialogVisible.value = true; } },
    ],
  },
]);
// 磚點擊：先收合選單再執行，避免開啟 dialog 時選單殘留
function runTool(action) {
  isToolsMenuOpen.value = false;
  action();
}
</script>

<style scoped>

/* ✅ [改版] 頁首工具列：macOS 風格（淡灰毛玻璃底、細底線、群組＋分隔線）
   以負邊距貼齊 v-container 邊緣，左側留空給全域浮動漢堡鈕（fixed 左上角，寬約 50px） */
.page-toolbar {
  --tb-text: #1d1d1f;
  --tb-secondary: #6e6e73;
  --tb-tertiary: #aeaeb2;
  --tb-accent: #0071e3;
  --tb-danger: #d62d20;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  margin: -16px -16px 14px;
  padding: 8px 14px 8px 58px;
  row-gap: 8px;
  column-gap: 12px;
  background: rgba(246, 246, 248, 0.92);
  backdrop-filter: saturate(180%) blur(16px);
  -webkit-backdrop-filter: saturate(180%) blur(16px);
  border-bottom: 1px solid rgba(0, 0, 0, 0.08);
  font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "PingFang TC", "Noto Sans TC", sans-serif;
  color: var(--tb-text);
}
.toolbar-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.toolbar-group-actions {
  margin-left: auto;
}
.toolbar-divider {
  width: 1px;
  height: 22px;
  background-color: rgba(0, 0, 0, 0.12);
  flex-shrink: 0;
  align-self: center;
}
.toolbar-title {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: -0.1px;
  color: var(--tb-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  flex: 0 1 auto;
  max-width: 360px;
}
.toolbar-title-icon { color: var(--tb-secondary); margin-right: 2px; }
.toolbar-title-project { color: var(--tb-secondary); font-weight: 500; overflow: hidden; text-overflow: ellipsis; }
.toolbar-title-sep { color: var(--tb-tertiary); font-weight: 400; margin: 0 2px; }
/* 房貸試算：計算機同款橘色，與其他白底／藍底按鈕區隔 */
.toolbar-mortgage-btn {
  background: linear-gradient(180deg, #ffb340, #ff9f0a);
  color: #1d1d1f;
  font-weight: 600;
  box-shadow: 0 0.5px 1px rgba(0, 0, 0, 0.18), inset 0 0.5px 0 rgba(255, 255, 255, 0.35);
}
.toolbar-mortgage-btn .v-icon { color: #1d1d1f; }
/* 🔐 隱藏解鎖點按目標：無可點擊暗示、防連點選取文字 */
.tap-unlock-target {
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;
  cursor: default;
}
.template-unlock-icon {
  cursor: pointer;
  flex-shrink: 0;
}

/* 建案下拉：macOS popup button（白底、7px 圓角、細陰影） */
.project-selector {
  min-width: 190px;
  max-width: 240px;
}
.project-selector :deep(.v-field) {
  border-radius: 7px;
  background: #fff;
  box-shadow: 0 0.5px 1px rgba(0, 0, 0, 0.2), 0 0 0 0.5px rgba(0, 0, 0, 0.08);
  font-size: 13px;
  font-weight: 500;
  color: var(--tb-text);
}
.project-selector :deep(.v-field--focused) { box-shadow: 0 0 0 3px rgba(0, 113, 227, 0.3), 0 0 0 0.5px rgba(0, 0, 0, 0.08); }
.project-selector :deep(.v-field__input) { min-height: 30px; padding-top: 0; padding-bottom: 0; font-size: 13px; }
.project-selector :deep(.v-field__prepend-inner .v-icon) { color: var(--tb-secondary); font-size: 17px; opacity: 1; }
.project-selector :deep(.v-field__append-inner .v-icon) { color: var(--tb-secondary); font-size: 16px; opacity: 1; }

@media (max-width: 1400px) {
  .toolbar-divider { display: none; }
}
/* 手機：第一列 標題＋右側鈕，第二列 建案下拉整行，第三列起 動作鈕依文字寬度換行並撐滿（不截字） */
@media (max-width: 959px) {
  .page-toolbar { padding: 8px 10px 8px 54px; column-gap: 8px; }
  .toolbar-title { order: 1; flex: 1 1 0; font-size: 14px; }
  .toolbar-group-actions { order: 2; margin-left: 0; }
  .toolbar-group-project { order: 3; flex: 1 1 100%; }
  .project-selector { max-width: none; width: 100%; }
  .toolbar-group-main { order: 4; flex: 1 1 100%; }
  .toolbar-group-main > .mac-btn { flex: 1 1 auto; padding: 0 8px; }
}
/* 「功能」下拉選單：分群磚格（與銷控系統桌面版功能選單一致，配色改為工具列同套中性色） */
.desktop-tools-menu {
  width: 396px;
  max-width: calc(100vw - 24px);
  padding: 14px 16px 16px;
  background: #ffffff;
}
.desktop-tools-section { margin-bottom: 12px; }
.desktop-tools-section:last-child { margin-bottom: 0; }
.desktop-tools-label {
  font-size: .75rem;
  font-weight: 700;
  color: #6e6e73;
  letter-spacing: .05em;
  margin-bottom: 6px;
}
.desktop-tools-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.desktop-tool {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: #f5f5f7;
  border: 1px solid #e5e5ea;
  border-radius: 10px;
  padding: 12px 6px;
  min-height: 72px;
  cursor: pointer;
  color: #1d1d1f;
  font: inherit;
  transition: background-color .15s ease, border-color .15s ease;
}
.desktop-tool:hover { background: #ebebf0; border-color: #d2d2d7; }
.desktop-tool:active { background: #e1e1e6; }
.desktop-tool-icon { color: #0071e3; }
.desktop-tool-label { font-size: .74rem; line-height: 1.25; text-align: center; }
/* ✅ [重構] 報價項目表頭／卡片：macOS 風格（灰色小標、平面白卡、細邊框、圓角） */
.quote-item-header {
  display: flex;
  align-items: center;
  padding: 4px 8px 8px;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: #6e6e73;
}
.quote-item-header .qi-cell { display: flex; align-items: center; padding: 0 10px; min-width: 0; }
.qi-col-unit { flex: 1.1 1 0; }
.qi-col-house { flex: 1.5 1 0; }
.qi-col-parking { flex: 1.2 1 0; }
.qi-col-options { flex: 1.9 1 0; }
.qi-col-total { flex: 1.1 1 0; justify-content: flex-end; }
.qi-col-actions { flex: 0 0 44px; padding: 0 !important; }
.flex-1 { flex: 1; }
.flex-2 { flex: 2; }
.flex-shrink-0 { flex-shrink: 0; }
.quote-item-card {
  margin-bottom: 10px;
  border: 1px solid #e5e5ea;
  border-radius: 12px;
  box-shadow: none !important;
  overflow: hidden;
  transition: border-color 0.15s ease;
}
.quote-item-card:hover { border-color: #c7c7cc; }
.iframe-container { width: 100%; height: calc(100vh - 48px); overflow: hidden; }
.iframe-container iframe { width: 100%; height: 100%; border: none; }
.qr-code-container { border: 1px solid #e0e0e0; padding: 16px; border-radius: 8px; background-color: white; }
.blur-background :deep(.v-overlay__scrim) {
  background: rgba(255, 255, 255, 0.7) !important;
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}

/* ✅ 釘選活動訊息縮圖列 */
.pinned-activity-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px 0;
}
.pinned-activity-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 15px;
  font-weight: 600;
  color: #1d1d1f;
}
.pinned-activity-strip {
  display: flex;
  gap: 12px;
  padding: 12px 16px 16px;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  scroll-snap-type: x proximity;
  scrollbar-width: thin;
}
/* 卡片：上方圖片、下方標題；同一列卡片等高（標題行數不同時底部仍對齊） */
.pinned-activity-thumb {
  position: relative;
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  max-width: 320px;
  padding: 0;
  border: 1px solid rgba(0, 0, 0, 0.08);
  border-radius: 10px;
  overflow: hidden;
  background: #fff;
  cursor: zoom-in;
  scroll-snap-align: start;
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.pinned-activity-thumb:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.14);
}
.pinned-activity-media {
  position: relative;
  flex-shrink: 0;
  height: 200px;
  background: #f5f5f7;
}
/* 縮圖滿版貼齊卡片（不要圓角陰影），寬度上限內等比 */
.pinned-activity-preview :deep(.amt-paper) { border-radius: 0; box-shadow: none; }
.pinned-activity-preview :deep(.amt-img) { max-width: 320px; object-fit: cover; }
/* 標題列：白底深色字；width 0 + min-width 100% 讓長標題換行而不撐寬卡片（卡片寬度跟著圖片） */
.pinned-activity-caption {
  width: 0;
  min-width: 100%;
  box-sizing: border-box;
  padding: 8px 10px 9px;
  border-top: 1px solid rgba(0, 0, 0, 0.06);
  color: #1d1d1f;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
  text-align: left;
  word-break: break-word;
  overflow: hidden;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.pinned-activity-zoom {
  position: absolute;
  right: 6px;
  bottom: 6px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.55);
  color: #fff;
  pointer-events: none;
}
@media (max-width: 599px) {
  .pinned-activity-thumb { max-width: 260px; }
  .pinned-activity-media { height: 160px; }
  .pinned-activity-preview :deep(.amt-img) { max-width: 260px; }
  .pinned-activity-caption { font-size: 13px; }
}
</style>
