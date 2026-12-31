<template>
  <div class="mac-page ld-page" :class="{ 'ld-page--standalone': !hideBack }">
    <!-- 標題列：標題＋筆數｜分段（聯絡狀況／統計）｜解析與分配、匯出、更多 -->
    <div class="mac-page-bar ld-bar">
      <button
        v-if="!hideBack"
        type="button"
        class="mac-icon-btn ld-back"
        title="返回"
        @click="router.push({ name: 'LeadDistributionEntry' })"
      >
        <v-icon size="22">mdi-chevron-left</v-icon>
      </button>
      <div class="mac-page-title">
        <span class="mac-page-title-main">聯絡名單</span>
        <span v-if="activeTab === 'status'" class="mac-page-count">{{ filteredLeads.length }} 筆</span>
        <span v-if="!hideBack" class="mac-page-count ld-project">{{ projectName }}</span>
      </div>

      <div v-if="isReceptionist || isAdmin" class="mac-form-seg ld-seg" role="tablist">
        <button type="button" role="tab" class="mac-form-seg-btn" :class="{ 'is-active': activeTab === 'status' }" @click="activeTab = 'status'">聯絡狀況</button>
        <button type="button" role="tab" class="mac-form-seg-btn" :class="{ 'is-active': activeTab === 'management' }" @click="activeTab = 'management'">統計</button>
      </div>

      <div class="mac-page-actions">
        <button v-if="isAdmin || isReceptionist" type="button" class="mac-btn mac-btn--primary" @click="showUploadDialog = true">
          <v-icon size="16">mdi-text-box-plus-outline</v-icon>解析與分配
        </button>
        <button type="button" class="mac-btn" title="資料透視" @click="openLeadPivot">
          <v-icon size="16">mdi-table-pivot</v-icon><span class="mac-hide-xs">資料透視</span>
        </button>
        <v-menu location="bottom end" content-class="mac-menu">
          <template #activator="{ props: menuProps }">
            <button type="button" class="mac-btn" title="匯出" :disabled="isLeadsExporting" v-bind="menuProps">
              <v-progress-circular v-if="isLeadsExporting" indeterminate size="14" width="2"></v-progress-circular>
              <v-icon v-else size="16">mdi-tray-arrow-down</v-icon><span class="mac-hide-xs">匯出</span>
            </button>
          </template>
          <v-list density="compact">
            <v-list-item
              prepend-icon="mdi-microsoft-excel"
              title="下載聯絡狀況 EXCEL"
              :subtitle="`全部 ${exportScopeLeads.length} 筆`"
              @click="executeLeadsExport"
            ></v-list-item>
            <v-list-item
              v-if="isReceptionist || isAdmin"
              prepend-icon="mdi-google-spreadsheet"
              title="同步到 Google Sheet"
              @click="openSyncDialog"
            ></v-list-item>
          </v-list>
        </v-menu>
        <v-menu v-if="isAdmin || isReceptionist" location="bottom end" content-class="mac-menu">
          <template #activator="{ props: menuProps }">
            <button type="button" class="mac-icon-btn" title="更多" v-bind="menuProps">
              <v-icon size="20">mdi-dots-horizontal-circle-outline</v-icon>
            </button>
          </template>
          <v-list density="compact">
            <v-list-item prepend-icon="mdi-trash-can-outline" title="名單垃圾桶" @click="showRecycleBin = true"></v-list-item>
            <v-list-item prepend-icon="mdi-cog-outline" title="聯絡名單系統設定" @click="showSettings = true"></v-list-item>
            <!-- ✅ [危險操作] 清除該建案全部名單（僅限超級管理員） -->
            <template v-if="isSuperAdmin">
              <v-divider class="my-1"></v-divider>
              <v-list-item prepend-icon="mdi-delete-forever" title="清除全部名單" base-color="error" @click="openClearAllDialog"></v-list-item>
            </template>
          </v-list>
        </v-menu>
      </div>
    </div>

    <v-window v-model="activeTab" :touch="false">
      <v-window-item value="management" v-if="isReceptionist || isAdmin">
        <div class="ld-stats">
          <div class="ld-stats-grid">
            <div class="ld-stat-card">
              <div class="ld-stat-title">處理進度</div>
              <div style="height: 200px; position: relative;" class="d-flex justify-center">
                <Doughnut :data="progressChartData" :options="chartOptions" />
                <div class="chart-center-label">
                  <div class="ld-stat-big">{{ completionRate }}%</div>
                  <div class="ld-stat-sub">總計 {{ allLeads.length }} 筆</div>
                </div>
              </div>
              <div class="ld-stat-pair">
                <div><div class="ld-stat-sub">已完成</div><div class="ld-stat-num ld-stat-num--ok">{{ leadStats.done }}</div></div>
                <div class="text-right"><div class="ld-stat-sub">未處理</div><div class="ld-stat-num ld-stat-num--bad">{{ leadStats.pending }}</div></div>
              </div>
            </div>
            <div class="ld-stat-card">
              <div class="ld-stat-title">人員處理狀況</div>
              <div style="position: relative; height: 250px;">
                <Bar :data="staffLoadChartData" :options="barOptions" />
              </div>
            </div>
            <div class="ld-stat-card">
              <div class="ld-stat-title">預算佔比</div>
              <div style="height: 250px;">
                <Pie :data="budgetChartData" :options="pieOptions" />
              </div>
            </div>
            <div class="ld-stat-card">
              <div class="ld-stat-title">來源管道</div>
              <div style="height: 250px;">
                <Pie :data="sourceChartData" :options="pieOptions" />
              </div>
            </div>
            <div class="ld-stat-card">
              <div class="ld-stat-title">聯絡狀況</div>
              <div v-if="allProjectLogs.length > 0" style="height: 250px;">
                <Pie :data="statusDistributionChartData" :options="pieOptions" />
              </div>
              <div v-else class="ld-stat-empty">尚無聯絡回報資料</div>
            </div>
            <div class="ld-stat-card">
              <div class="ld-stat-title">不考慮原因</div>
              <div v-if="allProjectLogs.some(log => log.status === '不考慮')" style="height: 250px;">
                <Pie :data="deniedReasonChartData" :options="pieOptions" />
              </div>
              <div v-else class="ld-stat-empty">尚無不考慮名單資料</div>
            </div>
          </div>
        </div>
      </v-window-item>

      <v-window-item value="status">
        <!-- 搜尋＋篩選（桌機彈出面板、手機底部面板）＋已套用條件標籤 -->
        <div class="mac-searchbar">
          <v-text-field
            v-model="namePhoneSearch"
            placeholder="搜尋姓名、電話、備註"
            prepend-inner-icon="mdi-magnify"
            variant="solo"
            flat
            density="compact"
            hide-details
            clearable
            class="mac-vfield mac-vfield--search"
          ></v-text-field>
          <MacFilterPopover
            :sheet="smAndDown"
            :count="activeFilterCount"
            :result-count="filteredLeads.length"
            @clear="clearAllFilters"
          >
            <div v-if="isReceptionist || isAdmin" class="mac-filter-field">
              <div class="mac-sheet-label">人員</div>
              <v-select v-model="assignedSearch" :items="salesStaff" item-title="name" item-value="id" multiple placeholder="全部" v-bind="macFieldProps"></v-select>
            </div>
            <div class="mac-filter-field">
              <div class="mac-sheet-label">狀態</div>
              <v-select v-model="statusSearch" :items="['未處理', ...statusOptions, '舊資料上傳']" multiple placeholder="全部" v-bind="macFieldProps"></v-select>
            </div>
            <div class="mac-filter-field">
              <div class="mac-sheet-label">不考慮原因</div>
              <v-select v-model="reasonSearch" :items="reasonFilterOptions" multiple placeholder="全部" v-bind="macFieldProps"></v-select>
            </div>
            <div class="mac-filter-field">
              <div class="mac-sheet-label">來源</div>
              <v-select v-model="sourceSearch" :items="sourceOptions" multiple placeholder="全部" v-bind="macFieldProps"></v-select>
            </div>
            <div class="mac-filter-field">
              <div class="mac-sheet-label">預算</div>
              <v-select v-model="budgetSearch" :items="budgetOptions" multiple placeholder="全部" v-bind="macFieldProps"></v-select>
            </div>
            <div class="mac-filter-field mac-filter-field--wide">
              <div class="mac-sheet-label">填表日期</div>
              <div class="mac-filter-range">
                <v-text-field v-model="startDate" type="date" clearable v-bind="macFieldProps"></v-text-field>
                <span class="mac-filter-range-sep">～</span>
                <v-text-field v-model="endDate" type="date" clearable :min="startDate || undefined" v-bind="macFieldProps"></v-text-field>
              </div>
            </div>
            <div class="mac-filter-field mac-filter-field--wide">
              <div class="mac-sheet-label">指派時間</div>
              <div class="mac-filter-range">
                <v-text-field v-model="assignedStartDate" type="date" clearable v-bind="macFieldProps"></v-text-field>
                <span class="mac-filter-range-sep">～</span>
                <v-text-field v-model="assignedEndDate" type="date" clearable :min="assignedStartDate || undefined" v-bind="macFieldProps"></v-text-field>
              </div>
            </div>
          </MacFilterPopover>
        </div>

        <div v-if="activeFilterChips.length" class="mac-tokens">
          <span v-for="chip in activeFilterChips" :key="chip.key" class="mac-token">
            {{ chip.label }}
            <button type="button" class="mac-token-x" :title="`移除 ${chip.label}`" @click="removeFilterChip(chip.key)">
              <v-icon size="13">mdi-close</v-icon>
            </button>
          </span>
          <button type="button" class="mac-link-btn" @click="clearAllFilters">清除全部</button>
        </div>

        <!-- Google Sheet 同步視窗：已綁定一鍵同步，與客資共用同一張卡片 -->
        <v-dialog v-model="googleSheetDialog" max-width="560" scrollable content-class="mac-dialog-fit">
          <v-card class="mac-sheet">
            <div class="mac-sheet-head">
              <v-icon size="18">mdi-google-spreadsheet</v-icon>同步到 Google Sheet
              <button type="button" class="mac-sheet-close" title="關閉" @click="googleSheetDialog = false">
                <v-icon size="18">mdi-close</v-icon>
              </button>
            </div>
            <v-card-text class="pa-0">
              <div class="mac-form ld-sync-body">
                <GoogleSheetSyncCard v-if="googleSheetDialog" :project-id="projectId" target="leads" />
              </div>
            </v-card-text>
          </v-card>
        </v-dialog>

        <!-- 💻 桌機：勾選名單後批次改派 -->
        <div v-if="!smAndDown && canReassign && selectedLeadIds.length" class="ld-selbar">
          <span>已選 <b>{{ selectedLeadIds.length }}</b> 筆</span>
          <button type="button" class="mac-btn mac-btn--primary" @click="openBatchReassign">
            <v-icon size="16">mdi-account-switch-outline</v-icon>改派
          </button>
          <button type="button" class="mac-link-btn" @click="selectedLeadIds = []">取消選取</button>
        </div>

        <!-- 💻 桌機：表格（整列可點擊進入聯絡回報） -->
        <v-data-table
          v-if="!smAndDown"
          v-model="selectedLeadIds"
          :headers="statusHeaders"
          :items="filteredLeads"
          item-value="id"
          :show-select="canReassign"
          select-strategy="all"
          :row-props="leadRowProps"
          :items-per-page="25"
          class="mac-table ld-table"
          :class="{ 'ld-table--select': canReassign }"
          no-data-text="找不到符合的名單"
          hover
          @click:row="(_, { item }) => openReport(item)"
        >
          <template v-slot:item.name="{ item }">
            <div class="ld-name-cell">
              <span class="ld-name">{{ item.name }}</span>
              <button v-if="canRename(item)" type="button" class="mac-icon-btn ld-name-edit" title="修改姓名" @click.stop="openRename(item)">
                <v-icon size="15">mdi-pencil-outline</v-icon>
              </button>
            </div>
            <div v-if="getLinkedLeads(item).length" class="ld-linked">
              <span v-for="l in getLinkedLeads(item)" :key="l.id" class="mac-tag ld-tag-linked" :style="statusTagStyle(l.status)">
                <v-icon size="12">mdi-link-variant</v-icon>{{ linkedTagText(l) }}
              </span>
            </div>
          </template>

          <template v-slot:item.date="{ item }">
            <span class="ld-muted">{{ formatLeadDate(item.date) }}</span>
          </template>

          <template v-slot:item.assignedAt="{ item }">
            <span class="ld-muted">{{ item.assignedAt ? formatDateTime(item.assignedAt) : '-' }}</span>
          </template>

          <template v-slot:item.status="{ item }">
            <span class="mac-tag" :class="{ 'ld-tag-pending': isUnprocessedLead(item) }" :style="statusTagStyle(item.status)">
              <v-icon v-if="isUnprocessedLead(item)" size="12">mdi-alert-circle</v-icon>{{ item.status || '未處理' }}
            </span>
          </template>

          <!-- ✅ 最後回報時間（yyyy/mm/dd hh:mm:ss） -->
          <template v-slot:item.lastReportedAt="{ item }">
            <span class="ld-muted">{{ item.lastReportedAt ? formatDateTime(item.lastReportedAt) : '-' }}</span>
          </template>

          <!-- 最新回報：最新一筆回報的談話紀錄全文（空白改顯示原因）＋回報人 -->
          <template v-slot:item.lastReport="{ item }">
            <div v-if="item.lastReport" class="ld-lr">
              <div class="ld-lr-text">{{ lastReportText(item.lastReport) }}</div>
              <div class="ld-lr-by">{{ item.lastReport.createdBy }}</div>
            </div>
            <span v-else class="ld-muted">-</span>
          </template>

          <!-- ✅ 預約狀態欄位（支援排序且保留樣式） -->
          <template v-slot:item.reservationCount="{ item }">
            <div v-if="getCustomerReservations(item.phone)?.length > 0" class="d-flex align-center ga-1">
              <span class="mac-tag ld-tag-res" :class="{ 'ld-tag-res--past': !hasUpcomingReservation(item.phone) }"><v-icon size="12">mdi-calendar-check</v-icon>{{ getCustomerReservations(item.phone).length }} 筆</span>
              <v-menu content-class="mac-menu">
                <template v-slot:activator="{ props }">
                  <button type="button" class="mac-icon-btn" title="預約明細" v-bind="props" @click.stop>
                    <v-icon size="16">mdi-information-outline</v-icon>
                  </button>
                </template>
                <v-list density="compact" max-width="300">
                  <v-list-item
                    v-for="res in getCustomerReservations(item.phone)"
                    :key="res.id"
                    :title="formatTime(res.reservationTime)"
                    :subtitle="`銷售：${res.salesName || '未指定'}${isPastReservation(res) ? '・已過' : ''}`"
                    :class="{ 'ld-res-past': isPastReservation(res) }"
                  ></v-list-item>
                </v-list>
              </v-menu>
            </div>
            <span v-else class="ld-muted">無預約</span>
          </template>

          <template v-slot:item.actions="{ item }">
            <div class="d-flex align-center ga-1">
              <button type="button" class="mac-icon-btn" title="聯絡回報" @click.stop="openReport(item)">
                <v-icon size="18">mdi-comment-edit-outline</v-icon>
              </button>
              <button v-if="canReassign" type="button" class="mac-icon-btn" title="改派" @click.stop="openReassign(item)">
                <v-icon size="18">mdi-account-switch-outline</v-icon>
              </button>
              <button v-if="isReceptionist" type="button" class="mac-icon-btn mac-icon-btn--danger" title="移至回收站" @click.stop="handleSoftDelete(item)">
                <v-icon size="18">mdi-trash-can-outline</v-icon>
              </button>
            </div>
          </template>
        </v-data-table>

        <!-- 📱 手機：精簡清單列（狀態色條／姓名＋狀態／電話・負責人・填表日／原因或備註），分批渲染 -->
        <div v-else class="mac-list">
          <div
            v-for="item in mobileLeads"
            :key="item.id"
            class="mac-list-row"
            role="button"
            tabindex="0"
            :style="leadListRowStyle(item.status)"
            @click="openReport(item)"
            @keydown.enter="openReport(item)"
          >
            <div class="mac-list-main">
              <div class="mac-list-line1">
                <span class="mac-list-title">{{ item.name || '未填姓名' }}</span>
                <span class="mac-tag" :class="{ 'ld-tag-pending': isUnprocessedLead(item) }" :style="statusTagStyle(item.status)">
                  <v-icon v-if="isUnprocessedLead(item)" size="12">mdi-alert-circle</v-icon>{{ item.status || '未處理' }}
                </span>
                <button v-if="item.lastReport" type="button" class="mac-icon-btn ld-lr-btn" title="最新回報" @click.stop="openLastReport(item)" @keydown.enter.stop>
                  <v-icon size="16">mdi-message-text-outline</v-icon>
                </button>
              </div>
              <div class="mac-list-meta">{{ item.phone }}・{{ item.assignedName || '尚未指派' }}・{{ formatLeadDate(item.date) }}</div>
              <div v-if="getLinkedLeads(item).length" class="ld-linked">
                <span v-for="l in getLinkedLeads(item)" :key="l.id" class="mac-tag ld-tag-linked" :style="statusTagStyle(l.status)">
                  <v-icon size="12">mdi-link-variant</v-icon>{{ linkedTagText(l) }}
                </span>
              </div>
              <div v-if="item.status === '不考慮' && item.reason" class="mac-list-preview ld-reason">{{ item.reason }}</div>
              <div v-else-if="item.note" class="mac-list-preview">{{ item.note }}</div>
              <div v-if="getCustomerReservations(item.phone)?.length" class="ld-mres" :class="{ 'ld-mres--past': !hasUpcomingReservation(item.phone) }">
                <v-icon size="13">mdi-calendar-check</v-icon>已預約 {{ formatTime(getCustomerReservations(item.phone)[0]?.reservationTime) }}
              </div>
            </div>
            <v-menu v-if="canReassign || canRename(item)" location="bottom end" content-class="mac-menu">
              <template v-slot:activator="{ props }">
                <button type="button" class="mac-icon-btn ld-row-more" title="更多" v-bind="props" @click.stop>
                  <v-icon size="18">mdi-dots-horizontal</v-icon>
                </button>
              </template>
              <v-list density="compact">
                <v-list-item v-if="canRename(item)" prepend-icon="mdi-pencil-outline" title="修改姓名" @click="openRename(item)"></v-list-item>
                <v-list-item v-if="canReassign" prepend-icon="mdi-account-switch-outline" title="改派" @click="openReassign(item)"></v-list-item>
                <v-list-item v-if="isReceptionist" prepend-icon="mdi-trash-can-outline" title="移至回收站" base-color="error" @click="handleSoftDelete(item)"></v-list-item>
              </v-list>
            </v-menu>
          </div>
          <div v-if="!mobileLeads.length" class="mac-list-empty">找不到符合的名單</div>
          <div v-if="filteredLeads.length > mobileVisibleCount" class="mac-list-more">
            <button type="button" class="mac-btn mac-btn--lg mac-btn--block" @click="mobileVisibleCount += MOBILE_PAGE_SIZE">
              載入更多（還有 {{ filteredLeads.length - mobileVisibleCount }} 筆）
            </button>
          </div>
        </div>
      </v-window-item>
    </v-window>

   <!-- 資料透視：第一次開啟才載入元件 -->
   <LeadPivotDialog
     v-if="leadPivotOpened"
     :key="props.projectId"
     v-model="leadPivotDialog"
     :project-id="props.projectId"
     :project-name="projectName"
     :leads="exportScopeLeads"
     :report-logs="allProjectLogs"
     :reports-loading="reportLogsLoading"
     :reports-error="reportLogsError"
     :status-options="statusOptions"
     :reservations-by-phone="reservationsByPhone"
     :can-manage-presets="isReceptionist || isAdmin"
     @load-reports="subscribeProjectLogs"
     @open-lead="openReport"
   />

   <!-- ✅ 效能優化：聯絡回報 Dialog 抽成獨立子元件，
        表單輸入只重繪 Dialog 本身，不再連動整份名單列表 -->
   <LeadReportDialog
     v-model="showReportDialog"
     :lead="currentLead"
     :project-id="projectId"
     :project-name="projectName"
     :status-options="statusOptions"
     :status-colors="statusColors"
     :reason-options="reasonOptions"
     :reservations="currentLead ? getCustomerReservations(currentLead.phone) : []"
     :can-rename="canRename(currentLead)"
     @notify="showMsg"
     @rename="openRename"
   />

   <LeadNameDialog v-model="renameDialog.show" :name="renameDialog.lead?.name || ''" :phone="renameDialog.lead?.phone || ''" :save="saveLeadName" />

    <!-- 📱 手機：最新回報 -->
    <v-dialog v-model="showLastReportDialog" max-width="480" scrollable content-class="mac-dialog-fit">
      <v-card v-if="lastReportLead?.lastReport" class="mac-sheet">
        <div class="mac-sheet-head">
          <v-icon size="18">mdi-message-text-outline</v-icon>最新回報・{{ lastReportLead.name || '未填姓名' }}
          <button type="button" class="mac-sheet-close" title="關閉" @click="showLastReportDialog = false">
            <v-icon size="18">mdi-close</v-icon>
          </button>
        </div>
        <v-card-text class="pa-0">
          <div class="mac-sheet-section ld-lr-dl">
            <span>狀態</span>
            <span><span class="mac-tag" :style="statusTagStyle(lastReportLead.lastReport.status)">{{ lastReportLead.lastReport.status || '-' }}</span></span>
            <span>回報時間</span>
            <span>{{ formatDateTime(lastReportLead.lastReport.createdAt) }}</span>
            <template v-if="lastReportLead.lastReport.reason">
              <span>原因</span>
              <span>{{ lastReportLead.lastReport.reason }}</span>
            </template>
            <span>談話紀錄</span>
            <span class="ld-lr-text">{{ lastReportLead.lastReport.note?.trim() || '-' }}</span>
            <span>回報人</span>
            <span>{{ lastReportLead.lastReport.createdBy || '-' }}</span>
          </div>
        </v-card-text>
      </v-card>
    </v-dialog>

    <v-dialog v-model="showSoftDeleteDialog" max-width="480" persistent>
      <v-card class="rounded-xl">
        <v-toolbar color="error" density="compact" class="px-4">
          <v-icon start>mdi-alert-circle-outline</v-icon>
          <v-toolbar-title class="text-subtitle-1 font-weight-bold">確認移至回收站</v-toolbar-title>
          <v-spacer></v-spacer>
          <v-btn icon="mdi-close" variant="text" @click="showSoftDeleteDialog = false" :disabled="softDeleteLoading"></v-btn>
        </v-toolbar>
        <v-card-text class="pt-4">
          <div class="text-body-2 mb-3">
            此操作會將以下名單移至回收站，請輸入下方文件 ID 以確認刪除。
          </div>
          <div v-if="softDeleteTarget" class="mb-3 pa-3 rounded bg-grey-lighten-4">
            <div class="text-caption text-grey mb-1">客戶姓名</div>
            <div class="text-body-2 font-weight-medium mb-2">{{ softDeleteTarget.name || '—' }}</div>
            <div class="text-caption text-grey mb-1">電話</div>
            <div class="text-body-2 mb-2">{{ softDeleteTarget.phone || '—' }}</div>
            <div class="text-caption text-grey mb-1">文件 ID</div>
            <div class="d-flex align-center">
              <code class="text-caption flex-grow-1 text-truncate" :title="softDeleteTarget.id">{{ softDeleteTarget.id }}</code>
              <v-btn
                icon="mdi-content-copy"
                size="x-small"
                variant="text"
                @click="copySoftDeleteId"
                v-tooltip:bottom="'複製文件 ID'"
              ></v-btn>
            </div>
          </div>
          <v-text-field
            v-model="softDeleteInputId"
            label="請輸入文件 ID 以確認"
            placeholder="貼上上方文件 ID"
            variant="outlined"
            density="compact"
            hide-details="auto"
            autofocus
            :disabled="softDeleteLoading"
          ></v-text-field>
        </v-card-text>
        <v-card-actions class="px-4 pb-4">
          <v-spacer></v-spacer>
          <v-btn variant="text" @click="showSoftDeleteDialog = false" :disabled="softDeleteLoading">取消</v-btn>
          <v-btn
            color="error"
            variant="flat"
            :loading="softDeleteLoading"
            :disabled="!softDeleteTarget || softDeleteInputId.trim() !== softDeleteTarget.id"
            @click="confirmSoftDelete"
          >
            確認移至回收站
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="showPermDeleteDialog" max-width="480" persistent>
      <v-card class="rounded-xl">
        <v-toolbar color="error" density="compact" class="px-4">
          <v-icon start>mdi-alert-octagon-outline</v-icon>
          <v-toolbar-title class="text-subtitle-1 font-weight-bold">確認永久刪除</v-toolbar-title>
          <v-spacer></v-spacer>
          <v-btn icon="mdi-close" variant="text" @click="showPermDeleteDialog = false" :disabled="permDeleteLoading"></v-btn>
        </v-toolbar>
        <v-card-text class="pt-4">
          <v-alert type="error" variant="tonal" density="compact" class="mb-3">
            此操作將永久刪除資料且無法復原，請輸入下方文件 ID 以確認。
          </v-alert>
          <div v-if="permDeleteTarget" class="mb-3 pa-3 rounded bg-grey-lighten-4">
            <div class="text-caption text-grey mb-1">客戶姓名</div>
            <div class="text-body-2 font-weight-medium mb-2">{{ permDeleteTarget.name || '—' }}</div>
            <div class="text-caption text-grey mb-1">電話</div>
            <div class="text-body-2 mb-2">{{ permDeleteTarget.phone || '—' }}</div>
            <div class="text-caption text-grey mb-1">文件 ID</div>
            <div class="d-flex align-center">
              <code class="text-caption flex-grow-1 text-truncate" :title="permDeleteTarget.id">{{ permDeleteTarget.id }}</code>
              <v-btn
                icon="mdi-content-copy"
                size="x-small"
                variant="text"
                @click="copyPermDeleteId"
                v-tooltip:bottom="'複製文件 ID'"
              ></v-btn>
            </div>
          </div>
          <v-text-field
            v-model="permDeleteInputId"
            label="請輸入文件 ID 以確認"
            placeholder="貼上上方文件 ID"
            variant="outlined"
            density="compact"
            hide-details="auto"
            autofocus
            :disabled="permDeleteLoading"
          ></v-text-field>
        </v-card-text>
        <v-card-actions class="px-4 pb-4">
          <v-spacer></v-spacer>
          <v-btn variant="text" @click="showPermDeleteDialog = false" :disabled="permDeleteLoading">取消</v-btn>
          <v-btn
            color="error"
            variant="flat"
            :loading="permDeleteLoading"
            :disabled="!permDeleteTarget || permDeleteInputId.trim() !== permDeleteTarget.id"
            @click="confirmPermDelete"
          >
            確認永久刪除
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="showRecycleBin" max-width="900" scrollable>
      <v-card class="rounded-xl">
        <v-toolbar color="error" density="compact" class="px-4">
          <v-icon start>mdi-trash-can-outline</v-icon>
          <v-toolbar-title class="text-subtitle-1 font-weight-bold">回收站</v-toolbar-title>
          <v-spacer></v-spacer>
          <v-btn icon="mdi-close" variant="text" @click="showRecycleBin = false"></v-btn>
        </v-toolbar>
        
        <v-card-text class="pa-0">
          <v-data-table
            :headers="recycleHeaders"
            :items="deletedLeads"
            density="comfortable"
            no-data-text="回收站目前沒有任何名單"
          >
            <template v-slot:item.deletedAt="{ item }">
              <div class="text-caption text-grey">{{ formatDateTime(item.deletedAt) }}</div>
            </template>
            <template v-slot:item.actions="{ item }">
              <div class="d-flex gap-1">
                <v-btn size="x-small" color="success" variant="tonal" @click="restoreLead(item)">還原</v-btn>
                <v-btn size="x-small" color="error" variant="text" @click="permanentlyDeleteLead(item)">永久刪除</v-btn>
              </div>
            </template>
          </v-data-table>
        </v-card-text>
      </v-card>
    </v-dialog>

    <LeadSettingsDialog
      v-model="showSettings"
      :project-id="projectId"
      :staff-list="salesStaff"
      :can-edit-colors="isReceptionist"
      @settings-updated="onSettingsUpdated"
    />

    <v-dialog v-model="showUploadDialog" max-width="1200" persistent scrollable content-class="mac-dialog-fit">
      <v-card class="mac-sheet ld-sheet">
        <div class="mac-sheet-head">
          <div class="ld-steps">
            <span class="ld-step" :class="{ 'is-active': uploadStep === 1 }"><b>1</b>貼入名單</span>
            <v-icon size="16" class="ld-step-sep">mdi-chevron-right</v-icon>
            <span class="ld-step" :class="{ 'is-active': uploadStep === 2 }"><b>2</b>解析與分配</span>
          </div>
          <button type="button" class="mac-sheet-close" title="關閉" @click="closeUploadDialog">
            <v-icon size="18">mdi-close</v-icon>
          </button>
        </div>
<v-card-text v-if="uploadStep === 1" class="pa-6 bg-grey-lighten-4">
<v-tabs v-model="uploadMode" color="primary" class="mb-4" grow density="compact">
  <v-tab value="text">文本模式</v-tab>
  <v-tab value="excel">EXCEL 模式</v-tab>
  <v-tab value="manual">手動輸入</v-tab>
</v-tabs>

  <v-window v-model="uploadMode">
    <v-window-item value="text">
      <div v-for="(input, index) in uploadInputs" :key="index" class="mb-3">
        <v-textarea
          v-model="uploadInputs[index]"
          label="請貼入完整的客戶訊息 (系統將自動偵測格式並解析)"
          variant="flat"
          bg-color="white"
          rounded="lg"
          auto-grow
          rows="3"
          density="comfortable"
          prepend-inner-icon="mdi-card-text-outline"
          persistent-placeholder
          hide-details
          @update:model-value="(val) => onTextInput(index, val)"
        ></v-textarea>
        <!-- ✅ 即時偵測結果提示（每個文本框獨立） -->
        <v-slide-y-transition>
          <v-alert
            v-if="input && input.trim() && detectedTemplateInfoMap[index]"
            :type="detectedTemplateInfoMap[index].type"
            variant="tonal"
            density="compact"
            class="mt-1 text-caption"
            :icon="detectedTemplateInfoMap[index].icon"
          >
            {{ detectedTemplateInfoMap[index].message }}
          </v-alert>
        </v-slide-y-transition>
      </div>
      <v-btn variant="dashed" color="primary" block class="mt-2 rounded-lg" prepend-icon="mdi-plus" @click="uploadInputs.push('')">
        新增另一組文本內容
      </v-btn>

      <!-- ✅ 手動指定範本（可選覆蓋） -->
      <v-expansion-panels variant="accordion" class="mt-3">
        <v-expansion-panel>
          <v-expansion-panel-title class="text-caption py-2">
            <v-icon size="small" class="me-2">mdi-tune-variant</v-icon>
            進階：手動指定解析範本（覆蓋自動偵測）
          </v-expansion-panel-title>
          <v-expansion-panel-text>
            <v-select
              v-model="selectedTemplateId"
              :items="templateOptions"
              item-title="title"
              item-value="value"
              label="選擇解析範本"
              variant="outlined"
              density="compact"
              bg-color="white"
              rounded="lg"
              hide-details
              prepend-inner-icon="mdi-file-document-check-outline"
            >
              <template v-slot:item="{ item, props: itemProps }">
                <v-list-item v-bind="itemProps">
                  <template v-slot:subtitle v-if="item.value !== 'auto'">
                    <span class="text-caption text-grey">
                      關鍵字：{{ customParsingRules.find(r => r.id === item.value)?.keywords?.join('、') || '未設定' }}
                    </span>
                  </template>
                </v-list-item>
              </template>
            </v-select>
            <v-alert v-if="selectedTemplateId !== 'auto'" type="warning" variant="tonal" density="compact" class="mt-2 text-caption">
              ⚠️ 已手動指定範本「{{ customParsingRules.find(r => r.id === selectedTemplateId)?.templateName }}」，
              將忽略自動偵測結果。
              <v-btn size="x-small" variant="text" color="warning" class="ms-2" @click="selectedTemplateId = 'auto'">清除手動指定</v-btn>
            </v-alert>
          </v-expansion-panel-text>
        </v-expansion-panel>
      </v-expansion-panels>
    </v-window-item>

    <v-window-item value="excel">
      <!-- ✅ 匯出目前名單（供下載後編輯再回匯入） -->
      <v-card variant="tonal" color="blue-grey-lighten-5" class="pa-4 mb-4 rounded-lg">
        <div class="d-flex align-center mb-2">
          <v-icon color="blue-grey-darken-2" class="me-2">mdi-download</v-icon>
          <span class="text-subtitle-2 font-weight-bold text-blue-grey-darken-2">步驟一：先下載目前的聯絡名單</span>
        </div>
        <div class="text-caption text-grey-darken-1 mb-3">
          下載的 EXCEL 檔案使用與匯入相同的表頭格式，您可以在此基礎上新增資料後再上傳匯入。
        </div>
        <v-btn
          color="blue-grey-darken-1"
          variant="elevated"
          prepend-icon="mdi-file-download"
          rounded="lg"
          :loading="isTemplateExporting"
          @click="exportLeadsForImport"
          class="font-weight-bold"
        >
          下載目前名單 EXCEL ({{ allLeads.length }} 筆)
        </v-btn>
      </v-card>

      <v-divider class="mb-4"></v-divider>

      <!-- ✅ 上傳匯入區塊 -->
      <div class="d-flex align-center mb-2">
        <v-icon color="primary" class="me-2">mdi-upload</v-icon>
        <span class="text-subtitle-2 font-weight-bold text-primary">步驟二：上傳 EXCEL 檔案匯入名單</span>
      </div>
      <v-file-input
        v-model="excelFile"
        label="點擊或拖放 EXCEL 檔案至此"
        accept=".xlsx, .xls"
        variant="outlined" 
        bg-color="white"
        prepend-inner-icon="mdi-file-excel"
        rounded="lg"
        show-size
        hide-details
        @update:model-value="handleExcelFileSelect"
      ></v-file-input>
      <v-alert type="info" variant="tonal" density="compact" class="mt-2 text-caption">
        請確保第一列為表頭：客戶姓名、聯絡電話、來源管道、購屋預算、填表日期、指派銷售(選填)、備註(選填)、
        名單狀態(選填)、不考慮原因(選填)、最後回報時間(選填)。<br>
        單檔上限 3,000 列；歷史資料移轉可直接填入名單狀態等回報結果，詳見下載檔案中的「填寫說明」工作表。
      </v-alert>

      <!-- ✅ 快速匯入模式（大量資料移轉：略過預覽直接寫入） -->
      <v-card variant="tonal" :color="excelFastMode ? 'green-lighten-5' : 'grey-lighten-4'" class="pa-3 mt-3 rounded-lg">
        <div class="d-flex align-center">
          <v-switch
            v-model="excelFastMode"
            color="green-darken-1"
            density="compact"
            hide-details
            inset
            class="me-2 flex-grow-0"
          ></v-switch>
          <div>
            <div class="text-subtitle-2 font-weight-bold" :class="excelFastMode ? 'text-green-darken-2' : 'text-grey-darken-1'">
              <v-icon size="16" class="me-1">{{ excelFastMode ? 'mdi-lightning-bolt' : 'mdi-table-eye' }}</v-icon>
              {{ excelFastMode ? '快速匯入模式（建議大量資料使用）' : '預覽模式（可逐筆檢查與調整）' }}
            </div>
            <div class="text-caption text-grey-darken-1">
              {{ excelFastMode
                ? '解析驗證後顯示摘要即直接寫入資料庫，不經預覽表格（上千筆不卡頓）。每列須填妥「指派銷售」。'
                : '解析後進入預覽表格，可逐筆調整指派與內容後再匯入（大量資料會較慢）。' }}
            </div>
          </div>
        </div>
        <v-select
          v-if="excelFastMode"
          v-model="excelFastDupAction"
          :items="[
            { title: '跳過（保留既有資料，不匯入該列）', value: 'skip' },
            { title: '覆蓋（以 Excel 有填的欄位更新既有名單）', value: 'overwrite' },
            { title: '仍新增（允許同電話多筆名單）', value: 'create' }
          ]"
          label="電話與既有名單重複時"
          variant="outlined"
          density="compact"
          bg-color="white"
          rounded="lg"
          hide-details
          class="mt-3"
          prepend-inner-icon="mdi-content-duplicate"
        ></v-select>
        <div v-if="excelFastMode" class="text-caption text-grey mt-2">
          ⚡ 快速模式僅以電話比對既有聯絡名單，不做客資／賞屋預約交叉查重；需要逐筆確認時請關閉此模式。
        </div>
      </v-card>

      <!-- ✅ 舊資料上傳狀態標記 -->
      <v-card variant="tonal" :color="excelLegacyStatusEnabled ? 'blue-grey-lighten-5' : 'grey-lighten-4'" class="pa-3 mt-3 rounded-lg">
        <div class="d-flex align-center">
          <v-switch
            v-model="excelLegacyStatusEnabled"
            color="blue-grey-darken-1"
            density="compact"
            hide-details
            inset
            class="me-2 flex-grow-0"
          ></v-switch>
          <div>
            <div class="text-subtitle-2 font-weight-bold" :class="excelLegacyStatusEnabled ? 'text-blue-grey-darken-2' : 'text-grey-darken-1'">
              <v-icon size="16" class="me-1">mdi-archive-clock</v-icon>
              未填名單狀態的列自動標記為「舊資料上傳」
            </div>
            <div class="text-caption text-grey-darken-1">
              {{ excelLegacyStatusEnabled
                ? '移轉的舊名單不會被視為「未處理」，定時 LINE 回報提醒不會通知業務；業務之後回報時會覆蓋為實際狀態。'
                : '⚠️ 關閉後，未填狀態的列將以「未處理」匯入，定時提醒會每天通知被指派的業務。' }}
            </div>
          </div>
        </div>
      </v-card>
    </v-window-item>

<v-window-item value="manual">
  <div v-for="(item, index) in manualInputs" :key="index" class="mb-4 pa-4 border rounded-lg bg-white">
    <v-row dense>
      <v-col cols="12" sm="6">
        <v-text-field v-model="item.name" label="客戶姓名" variant="outlined" density="comfortable" hide-details class="mb-2"></v-text-field>
      </v-col>
      <v-col cols="12" sm="6">
        <v-text-field v-model="item.phone" label="聯絡電話" variant="outlined" density="comfortable" hide-details class="mb-2"></v-text-field>
      </v-col>
      
      <v-col cols="12" sm="4">
        <v-text-field 
          v-model="item.source" 
          label="來源管道 (如：公司介紹、跑單介紹..." 
          variant="outlined" 
          density="comfortable" 
          hide-details
          prepend-inner-icon="mdi-tray-arrow-down"
        ></v-text-field>
      </v-col>

      <v-col cols="12" sm="4">
        <v-select v-model="item.budget" :items="budgetOptions" label="預算" variant="outlined" density="comfortable" hide-details></v-select>
      </v-col>
      <v-col cols="12" sm="4">
        <v-text-field v-model="item.date" label="填表日期" type="date" variant="outlined" density="comfortable" hide-details></v-text-field>
      </v-col>
      <v-col cols="12">
        <v-text-field v-model="item.note" label="備註事項" variant="outlined" density="comfortable" hide-details prepend-inner-icon="mdi-note-edit"></v-text-field>
      </v-col>
    </v-row>
    </div>
</v-window-item>


  </v-window>
</v-card-text>

        <template v-if="uploadStep === 2">
          <!-- 解析摘要（固定在列表上方） -->
          <div class="ld-summary">
            <span class="ld-stat ld-stat--total">共 <b>{{ previewLeads.length }}</b> 筆</span>
            <span v-if="summaryCount.unassigned" class="ld-stat ld-stat--red">待指派 <b>{{ summaryCount.unassigned }}</b></span>
            <span v-if="summaryCount.reservationPending" class="ld-stat ld-stat--purple">預約待裁決 <b>{{ summaryCount.reservationPending }}</b></span>
            <span v-if="summaryCount.new" class="ld-stat ld-stat--green">全新 <b>{{ summaryCount.new }}</b></span>
            <span v-if="summaryCount.vip" class="ld-stat ld-stat--orange">既有客資 <b>{{ summaryCount.vip }}</b></span>
            <span v-if="summaryCount.lead" class="ld-stat ld-stat--slate">重複名單 <b>{{ summaryCount.lead }}</b></span>
            <span v-if="summaryCount.reservation" class="ld-stat ld-stat--purple">賞屋預約 <b>{{ summaryCount.reservation }}</b></span>
            <span v-if="summaryCount.purchased" class="ld-stat ld-stat--green">本案已購 <b>{{ summaryCount.purchased }}</b></span>
            <span v-if="summaryCount.internalDup" class="ld-stat ld-stat--yellow">本次重複 <b>{{ summaryCount.internalDup }}</b></span>
            <span v-if="summaryCount.crossHit" class="ld-stat ld-stat--indigo">他案命中 <b>{{ summaryCount.crossHit }}</b></span>
            <span v-if="pendingOverwrites.length" class="ld-stat ld-stat--slate">待覆蓋 <b>{{ pendingOverwrites.length }}</b></span>
            <span v-if="isCheckingDuplicates" class="ld-stat ld-stat--plain">
              <v-progress-circular indeterminate size="12" width="2" color="#0071e3"></v-progress-circular>查重中
            </span>
          </div>

          <!-- 有賞屋預約但預約未指定銷售：鎖定不分配，執行時改 LINE 通知櫃台 -->
          <div v-if="summaryCount.reservationPending" class="ld-callout-wrap">
            <div class="mac-callout mac-callout--warning">
              <v-icon size="16">mdi-calendar-alert</v-icon>
              <span><b>{{ summaryCount.reservationPending }}</b> 筆已有賞屋預約但未指定銷售：不寫入名單，執行時改 LINE 通知櫃台</span>
            </div>
          </div>

          <div class="ld-list-head">
            <span>客戶</span>
            <span>查重結果</span>
            <span>指派銷售</span>
            <span>名單資料</span>
            <span></span>
          </div>

          <v-card-text class="ld-list-body">
            <div
              v-for="(lead, idx) in previewLeads"
              :key="idx"
              class="ld-row"
              :class="leadRowTone(lead) && `ld-row--${leadRowTone(lead)}`"
            >
              <!-- 客戶 -->
              <div class="ld-cell ld-cell--who">
                <v-text-field
                  v-model="lead.name"
                  placeholder="姓名"
                  variant="solo"
                  flat
                  density="compact"
                  hide-details
                  prepend-inner-icon="mdi-account-outline"
                  class="mac-vfield ld-name"
                ></v-text-field>
                <v-text-field
                  v-model="lead.phone"
                  placeholder="電話"
                  variant="solo"
                  flat
                  density="compact"
                  hide-details="auto"
                  prepend-inner-icon="mdi-phone-outline"
                  class="mac-vfield"
                  :error-messages="lead.phone?.length !== 10 ? '電話長度異常' : ''"
                ></v-text-field>
              </div>

              <!-- 查重結果 -->
              <div class="ld-cell ld-cell--check">
                <div v-for="item in leadCheckItems(lead)" :key="item.key" class="ld-hit">
                  <span class="ld-tag" :class="`ld-tag--${item.tone}`">
                    <v-icon size="13">{{ item.icon }}</v-icon>{{ item.label }}
                  </span>
                  <span v-if="item.meta" class="ld-hit-meta">{{ item.meta }}</span>
                  <button v-if="item.open" type="button" class="ld-link" @click="item.open()">詳情</button>
                </div>
                <div v-if="!duplicateResults[lead.phone]" class="ld-hit ld-hit-meta">
                  <v-progress-circular indeterminate size="12" width="2" color="#0071e3"></v-progress-circular>查重中
                </div>

                <!-- 他案命中（僅標示） -->
                <div v-if="getCrossHits(lead.phone).length" class="ld-cross">
                  <div class="ld-cross-title"><v-icon size="14">mdi-swap-horizontal</v-icon>他案命中</div>
                  <div v-for="hit in getCrossHits(lead.phone)" :key="hit.projectId" class="ld-hit">
                    <span class="ld-tag ld-tag--indigo">{{ crossProjectName(hit.projectId) }}・{{ crossHitType(hit) }}</span>
                    <span v-if="crossHitSales(hit)" class="ld-hit-meta">{{ crossHitSales(hit) }}</span>
                    <button type="button" class="ld-link" @click="openCrossDetail(lead.phone, hit)">詳情</button>
                  </div>
                </div>
              </div>

              <!-- 指派銷售 -->
              <div class="ld-cell ld-cell--assign">
                <v-select
                  :model-value="lead.assignedTo || null"
                  :items="salesStaffWithCounts"
                  item-title="displayName"
                  item-value="id"
                  :placeholder="isReservationPending(lead) ? '預約待裁決，不分配' : '選擇銷售'"
                  persistent-placeholder
                  :error="!lead.assignedTo && !isReservationPending(lead)"
                  :disabled="isReservationPending(lead)"
                  variant="solo"
                  flat
                  density="compact"
                  hide-details
                  class="mac-vfield"
                  menu-icon="mdi-unfold-more-horizontal"
                  :menu-props="{ contentClass: 'mac-menu', maxHeight: 400 }"
                  @update:model-value="(val) => { lead.assignedTo = val; updateAssignedInfo(lead, val); lead.autoAssignInfo = null; applySorting(); }"
                >
                  <template v-slot:item="{ props: itemProps, item }">
                    <v-list-item
                      v-bind="itemProps"
                      :title="item.raw.name"
                      :subtitle="`共 ${item.raw.totalCount}・本週 ${item.raw.weekCount}・上週 ${item.raw.lastWeekCount}・本月 ${item.raw.monthCount}｜最後分配 ${item.raw.lastAssignedText}`"
                    ></v-list-item>
                  </template>
                  <template v-slot:selection="{ item }">{{ item.raw.name }}</template>
                </v-select>
                <div v-if="assignedStaffStats(lead)" class="ld-assign-meta">
                  共 {{ assignedStaffStats(lead).totalCount }}・本週 {{ assignedStaffStats(lead).weekCount }}・本月 {{ assignedStaffStats(lead).monthCount }}
                </div>
                <div
                  v-if="lead.assignedTo && lead.autoAssignInfo"
                  class="ld-assign-auto"
                  :class="AUTO_SOURCE_META[lead.autoAssignInfo.source]?.color"
                >
                  <v-icon size="13">mdi-auto-fix</v-icon>
                  <span>自動帶入{{ AUTO_SOURCE_META[lead.autoAssignInfo.source]?.label }}銷售<template v-if="lead.autoAssignInfo.basisDate">（{{ lead.autoAssignInfo.basisLabel }} {{ lead.autoAssignInfo.basisDate }}）</template></span>
                </div>
              </div>

              <!-- 名單資料 -->
              <div class="ld-cell ld-cell--attrs">
                <v-text-field v-model="lead.source" prefix="來源" variant="solo" flat density="compact" hide-details class="mac-vfield"></v-text-field>
                <v-text-field v-model="lead.budget" prefix="預算" variant="solo" flat density="compact" hide-details class="mac-vfield"></v-text-field>
                <v-text-field v-model="lead.date" prefix="日期" variant="solo" flat density="compact" hide-details class="mac-vfield"></v-text-field>
                <v-textarea v-model="lead.note" prefix="備註" variant="solo" flat density="compact" hide-details auto-grow rows="1" class="mac-vfield"></v-textarea>
              </div>

              <button type="button" class="mac-icon-btn ld-del" title="移除" @click="previewLeads.splice(idx, 1)">
                <v-icon size="18">mdi-trash-can-outline</v-icon>
              </button>
            </div>
          </v-card-text>
        </template>

        <div class="mac-sheet-foot">
          <template v-if="uploadStep === 1">
            <button v-if="isAdmin" type="button" class="mac-btn" @click="showAITemplateDialog = true">
              <v-icon size="16">mdi-robot-outline</v-icon>AI 解析範本管理
            </button>
            <span class="mac-spacer"></span>
            <button type="button" class="mac-btn mac-btn--primary mac-btn--lg" @click="handleParsing">開始解析文本</button>
          </template>
          <template v-else>
            <button type="button" class="mac-btn" @click="uploadStep = 1">
              <v-icon size="16">mdi-chevron-left</v-icon>返回修改
            </button>
            <span class="mac-spacer"></span>
            <div class="ld-notify" :class="{ 'is-off': !sendLineNotify }">
              <v-switch v-model="sendLineNotify" color="#34c759" density="compact" hide-details inset></v-switch>
              <span @click="sendLineNotify = !sendLineNotify">{{ sendLineNotify ? 'LINE 通知銷售' : '不發 LINE 通知' }}</span>
            </div>
            <button
              type="button"
              class="mac-btn mac-btn--primary mac-btn--lg mac-btn--wrap ld-exec"
              :disabled="isImporting || isCheckingDuplicates || summaryCount.unassigned > 0 || (previewLeads.length + pendingOverwrites.length === 0)"
              @click="executeBatchImportAndAssign"
            >
              <v-progress-circular v-if="isImporting" indeterminate size="14" width="2" color="#fff"></v-progress-circular>
              {{ executeButtonLabel }}
            </button>
          </template>
        </div>
      </v-card>
    </v-dialog>

    <!-- ✅ Excel 匯入重複名單比對 Dialog -->
    <v-dialog v-model="excelDuplicateDialog" max-width="1000" persistent scrollable>
      <v-card class="rounded-xl overflow-hidden">
        <v-toolbar color="orange-darken-2" density="compact" class="px-4">
          <v-icon start>mdi-file-compare</v-icon>
          <v-toolbar-title class="text-subtitle-1 font-weight-bold">
            偵測到重複名單 — 請選擇處理方式
          </v-toolbar-title>
          <v-spacer></v-spacer>
          <v-btn icon="mdi-close" variant="text" @click="cancelExcelDuplicates"></v-btn>
        </v-toolbar>

        <div class="bg-orange-lighten-5 pa-3 d-flex align-center gap-3 flex-wrap border-bottom">
          <v-chip size="small" color="orange" variant="flat" class="font-weight-bold">
            ⚠️ 重複 {{ excelDuplicates.length }} 筆
          </v-chip>
          <v-chip size="small" color="success" variant="flat" class="font-weight-bold">
            ✨ 全新 {{ excelParsedNewLeads.length }} 筆
          </v-chip>
          <v-spacer></v-spacer>
          <v-btn size="small" variant="tonal" color="orange-darken-3" prepend-icon="mdi-select-all" @click="setAllDuplicateAction('overwrite')">
            全部覆蓋
          </v-btn>
          <v-btn size="small" variant="tonal" color="blue-grey" prepend-icon="mdi-select-remove" @click="setAllDuplicateAction('skip')">
            全部跳過
          </v-btn>
          <v-btn size="small" variant="tonal" color="green-darken-2" prepend-icon="mdi-plus-box-multiple" @click="setAllDuplicateAction('create')">
            全部仍新增
          </v-btn>
        </div>

        <v-card-text class="pa-0" style="max-height: 500px; overflow-y: auto;">
          <v-table density="comfortable" fixed-header class="d-none d-md-block">
            <thead>
              <tr class="bg-grey-lighten-4">
                <th width="80">處理</th>
                <th>客戶姓名</th>
                <th>聯絡電話</th>
                <th>來源管道</th>
                <th>購屋預算</th>
                <th>指派銷售</th>
                <th>備註</th>
              </tr>
            </thead>
            <tbody>
              <template v-for="(dup, idx) in excelDuplicates" :key="idx">
                <!-- 舊資料列 -->
                <tr class="bg-red-lighten-5">
                  <td rowspan="2" class="text-center" style="vertical-align: middle;">
                    <v-btn-toggle v-model="dup.action" mandatory density="compact" color="orange-darken-2" rounded="lg" class="flex-column">
                      <v-btn value="overwrite" size="x-small" class="font-weight-bold px-2">覆蓋</v-btn>
                      <v-btn value="skip" size="x-small" class="font-weight-bold px-2">跳過</v-btn>
                      <v-btn value="create" size="x-small" class="font-weight-bold px-2">仍新增</v-btn>
                    </v-btn-toggle>
                  </td>
                  <td>
                    <div class="d-flex align-center">
                      <v-chip size="x-small" color="red-lighten-1" variant="flat" class="me-2 text-white">舊</v-chip>
                      {{ dup.existing.name }}
                    </div>
                  </td>
                  <td class="text-caption">{{ dup.existing.phone }}</td>
                  <td class="text-caption">{{ dup.existing.source || '—' }}</td>
                  <td class="text-caption">{{ dup.existing.budget || '—' }}</td>
                  <td class="text-caption">{{ dup.existing.assignedName || '—' }}</td>
                  <td class="text-caption">{{ dup.existing.note || '—' }}</td>
                </tr>
                <!-- 新資料列 -->
                <tr :class="dup.action === 'overwrite' ? 'bg-green-lighten-5' : 'bg-grey-lighten-4'">
                  <td>
                    <div class="d-flex align-center">
                      <v-chip size="x-small" color="green" variant="flat" class="me-2 text-white">新</v-chip>
                      <span :class="dup.incoming.name !== dup.existing.name ? 'font-weight-bold text-orange-darken-3' : ''">
                        {{ dup.incoming.name }}
                      </span>
                    </div>
                  </td>
                  <td class="text-caption">{{ dup.incoming.phone }}</td>
                  <td class="text-caption" :class="dup.incoming.source !== dup.existing.source ? 'font-weight-bold text-orange-darken-3' : ''">
                    {{ dup.incoming.source || '—' }}
                  </td>
                  <td class="text-caption" :class="dup.incoming.budget !== dup.existing.budget ? 'font-weight-bold text-orange-darken-3' : ''">
                    {{ dup.incoming.budget || '—' }}
                  </td>
                  <td class="text-caption" :class="dup.incoming.assignedName !== dup.existing.assignedName ? 'font-weight-bold text-orange-darken-3' : ''">
                    {{ dup.incoming.assignedName || '—' }}
                  </td>
                  <td class="text-caption" :class="dup.incoming.note !== (dup.existing.note || '') ? 'font-weight-bold text-orange-darken-3' : ''">
                    {{ dup.incoming.note || '—' }}
                  </td>
                </tr>
                <!-- 分隔線 -->
                <tr v-if="idx < excelDuplicates.length - 1"><td colspan="7" class="pa-0"><v-divider></v-divider></td></tr>
              </template>
            </tbody>
          </v-table>

          <!-- 手機版卡片 -->
          <div class="d-block d-md-none pa-3">
            <v-card v-for="(dup, idx) in excelDuplicates" :key="idx" class="mb-3 rounded-lg" border elevation="1">
              <v-card-text class="pa-3">
                <div class="d-flex justify-space-between align-center mb-2">
                  <div class="font-weight-bold">{{ dup.existing.phone }}</div>
                  <v-btn-toggle v-model="dup.action" mandatory density="compact" color="orange-darken-2" rounded="lg">
                    <v-btn value="overwrite" size="x-small" class="font-weight-bold">覆蓋</v-btn>
                    <v-btn value="skip" size="x-small" class="font-weight-bold">跳過</v-btn>
                    <v-btn value="create" size="x-small" class="font-weight-bold">仍新增</v-btn>
                  </v-btn-toggle>
                </div>
                <v-row dense>
                  <v-col cols="6">
                    <div class="text-caption text-red font-weight-bold mb-1">舊資料</div>
                    <div class="text-caption">姓名：{{ dup.existing.name }}</div>
                    <div class="text-caption">來源：{{ dup.existing.source || '—' }}</div>
                    <div class="text-caption">預算：{{ dup.existing.budget || '—' }}</div>
                    <div class="text-caption">銷售：{{ dup.existing.assignedName || '—' }}</div>
                  </v-col>
                  <v-col cols="6">
                    <div class="text-caption text-green font-weight-bold mb-1">新資料</div>
                    <div class="text-caption">姓名：{{ dup.incoming.name }}</div>
                    <div class="text-caption">來源：{{ dup.incoming.source || '—' }}</div>
                    <div class="text-caption">預算：{{ dup.incoming.budget || '—' }}</div>
                    <div class="text-caption">銷售：{{ dup.incoming.assignedName || '—' }}</div>
                  </v-col>
                </v-row>
              </v-card-text>
            </v-card>
          </div>
        </v-card-text>

        <v-divider></v-divider>
        <v-card-actions class="pa-4 bg-white">
          <v-btn variant="text" color="grey-darken-1" @click="cancelExcelDuplicates">取消匯入</v-btn>
          <v-spacer></v-spacer>
          <v-btn
            color="primary"
            variant="elevated"
            rounded="lg"
            prepend-icon="mdi-check-bold"
            class="font-weight-bold"
            :loading="isResolvingDuplicates"
            @click="resolveExcelDuplicates"
          >
            確認並繼續 (匯入 {{ excelResolvedCount }} 筆)
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- ✅ Excel 匯入：欄位驗證錯誤 Dialog -->
    <v-dialog v-model="excelErrorDialog" max-width="700" persistent>
      <v-card class="rounded-xl overflow-hidden">
        <v-toolbar color="error" density="compact" class="px-4">
          <v-icon start>mdi-alert-octagon</v-icon>
          <v-toolbar-title class="text-subtitle-1 font-weight-bold">部分資料格式錯誤</v-toolbar-title>
        </v-toolbar>
        <v-card-text class="pa-5">
          <div class="text-body-2 mb-3">
            共解析 <b>{{ excelErrorSummary.total }}</b> 列：
            <span class="text-success font-weight-bold">有效 {{ excelValidRowsPending.length }} 列</span>、
            <span class="text-error font-weight-bold">錯誤 {{ excelErrorSummary.errors }} 列</span>
            <span v-if="excelErrorSummary.warnings">
              、<span class="text-warning font-weight-bold">警告 {{ excelErrorSummary.warnings }} 列（含在有效列中）</span>
            </span>
          </div>
          <v-alert type="info" variant="tonal" density="compact" class="text-caption mb-3">
            「錯誤」列將不會匯入，請下載明細修正後重新上傳；「警告」列仍會匯入，僅供確認提醒。
          </v-alert>
          <v-list density="compact" class="border rounded-lg" max-height="240" style="overflow-y: auto;">
            <v-list-item v-for="(row, i) in excelErrorRows.slice(0, 50)" :key="i" class="py-1">
              <template v-slot:prepend>
                <v-chip size="x-small" :color="row.type === '錯誤' ? 'error' : 'warning'" variant="flat" class="me-2">
                  第 {{ row.rowNumber }} 列
                </v-chip>
              </template>
              <v-list-item-title class="text-caption">{{ row.messages.join('；') }}</v-list-item-title>
            </v-list-item>
            <v-list-item v-if="excelErrorRows.length > 50" class="text-caption text-grey">
              …還有 {{ excelErrorRows.length - 50 }} 列，請下載明細查看
            </v-list-item>
          </v-list>
        </v-card-text>
        <v-divider></v-divider>
        <v-card-actions class="pa-4">
          <v-btn variant="text" color="grey-darken-1" @click="cancelExcelErrorDialog">取消匯入</v-btn>
          <v-spacer></v-spacer>
          <v-btn variant="tonal" color="error" prepend-icon="mdi-file-download" @click="downloadExcelErrorRows">
            下載錯誤明細
          </v-btn>
          <v-btn
            v-if="excelValidRowsPending.length > 0"
            color="primary"
            variant="elevated"
            rounded="lg"
            prepend-icon="mdi-arrow-right-bold"
            @click="confirmImportValidRowsOnly"
          >
            僅匯入有效列 ({{ excelValidRowsPending.length }} 筆)
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- ✅ [危險操作] 清除該建案全部名單 Dialog（僅限超級管理員） -->
    <v-dialog v-model="clearAllDialog.show" max-width="560" persistent>
      <v-card class="rounded-xl overflow-hidden">
        <v-toolbar color="red-darken-3" density="compact" class="px-4">
          <v-icon start>mdi-alert-octagon</v-icon>
          <v-toolbar-title class="text-subtitle-1 font-weight-bold">危險操作：清除建案全部名單</v-toolbar-title>
          <v-spacer></v-spacer>
          <v-btn icon="mdi-close" variant="text" :disabled="clearAllDialog.loading" @click="closeClearAllDialog"></v-btn>
        </v-toolbar>
        <v-card-text class="pa-5">
          <v-alert type="error" variant="tonal" density="compact" class="mb-4">
            <div class="font-weight-bold mb-1">此操作將「永久刪除」以下建案的全部聯絡名單，無法復原！</div>
            <div class="text-caption">
              包含：目前顯示的名單、垃圾桶中的已刪除名單，以及所有洽談回報紀錄（contactLogs）。<br>
              僅影響本建案，其他建案的資料不受影響。若有綁定 Google Sheet 自動同步，工作表也會同步清空。
            </div>
          </v-alert>

          <v-list density="compact" class="border rounded-lg mb-4">
            <v-list-item>
              <v-list-item-title class="text-body-2">
                目標建案：<b class="text-red-darken-3">{{ clearAllDialog.officialName || '讀取中…' }}</b>
              </v-list-item-title>
            </v-list-item>
            <v-list-item>
              <v-list-item-title class="text-body-2">
                目前名單：<b>{{ allLeads.length }}</b> 筆（另含垃圾桶中的已刪除名單）
              </v-list-item-title>
            </v-list-item>
          </v-list>

          <v-checkbox
            v-model="clearAllDialog.confirmed"
            color="red-darken-3"
            density="compact"
            hide-details
            class="mb-3"
            label="我了解此操作將永久刪除本建案全部名單與洽談紀錄，且無法復原"
          ></v-checkbox>

          <v-text-field
            v-model="clearAllDialog.inputName"
            :label="`請輸入建案名稱「${clearAllDialog.officialName}」以確認`"
            variant="outlined"
            density="comfortable"
            color="red-darken-3"
            prepend-inner-icon="mdi-form-textbox"
            :disabled="clearAllDialog.loading"
            hide-details
          ></v-text-field>
        </v-card-text>
        <v-divider></v-divider>
        <v-card-actions class="pa-4">
          <v-btn variant="text" color="grey-darken-1" :disabled="clearAllDialog.loading" @click="closeClearAllDialog">取消</v-btn>
          <v-spacer></v-spacer>
          <v-btn
            color="red-darken-3"
            variant="elevated"
            rounded="lg"
            prepend-icon="mdi-delete-forever"
            class="font-weight-bold"
            :disabled="!clearAllDialog.confirmed || !clearAllDialog.officialName || clearAllDialog.inputName.trim() !== clearAllDialog.officialName"
            :loading="clearAllDialog.loading"
            @click="executeClearAllLeads"
          >
            永久清除全部名單
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- ✅ 快速匯入：確認摘要 Dialog（不渲染逐筆預覽，大量資料不卡頓） -->
    <v-dialog v-model="fastImportPlan.show" max-width="520" persistent>
      <v-card class="rounded-xl overflow-hidden">
        <v-toolbar color="green-darken-1" density="compact" class="px-4">
          <v-icon start>mdi-lightning-bolt</v-icon>
          <v-toolbar-title class="text-subtitle-1 font-weight-bold">快速匯入確認</v-toolbar-title>
        </v-toolbar>
        <v-card-text class="pa-5">
          <div class="d-flex flex-wrap gap-2 mb-3">
            <v-chip color="primary" variant="flat" class="font-weight-bold">總計 {{ fastImportPlan.newCount + fastImportPlan.dupCount }} 筆</v-chip>
            <v-chip color="success" variant="flat" class="font-weight-bold">✨ 全新 {{ fastImportPlan.newCount }} 筆</v-chip>
            <v-chip v-if="fastImportPlan.dupCount" color="orange-darken-2" variant="flat" class="font-weight-bold">
              ⚠️ 電話重複 {{ fastImportPlan.dupCount }} 筆
            </v-chip>
          </div>
          <v-alert v-if="fastImportPlan.dupCount" type="warning" variant="tonal" density="compact" class="text-caption mb-3">
            重複名單將依所選策略處理：<b>{{ FAST_DUP_ACTION_LABELS[excelFastDupAction] }}</b>
          </v-alert>

          <div class="text-body-2 font-weight-bold mb-2">指派分佈：</div>
          <v-list density="compact" class="border rounded-lg mb-3" max-height="180" style="overflow-y: auto;">
            <v-list-item v-for="(s, i) in fastImportPlan.perSales" :key="i" class="py-0">
              <v-list-item-title class="text-caption d-flex justify-space-between">
                <span>{{ s.name }}</span><b>{{ s.count }} 筆</b>
              </v-list-item-title>
            </v-list-item>
          </v-list>

          <v-alert type="info" variant="tonal" density="compact" class="text-caption">
            確認後將<b>直接分批寫入資料庫</b>（不經預覽表格）；LINE 通知目前為
            <b>{{ sendLineNotify ? '開啟（每位業務一則彙總）' : '關閉' }}</b>。
          </v-alert>
        </v-card-text>
        <v-divider></v-divider>
        <v-card-actions class="pa-4">
          <v-btn variant="text" color="grey-darken-1" @click="cancelFastImport">取消</v-btn>
          <v-spacer></v-spacer>
          <div class="d-flex align-center me-3">
            <v-switch v-model="sendLineNotify" color="green" density="compact" hide-details inset class="me-1"></v-switch>
            <span class="text-caption" :class="sendLineNotify ? 'text-green-darken-2' : 'text-grey'">LINE 通知</span>
          </div>
          <v-btn
            color="green-darken-1"
            variant="elevated"
            rounded="lg"
            prepend-icon="mdi-database-import"
            class="font-weight-bold"
            @click="executeFastImport"
          >
            開始匯入 ({{ fastImportPlan.newCount + fastImportPlan.dupCount }} 筆)
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- ✅ Excel 匯入：進度 Dialog -->
    <v-dialog :model-value="importProgress.active" max-width="450" persistent>
      <v-card class="rounded-xl pa-6">
        <div class="d-flex align-center mb-3">
          <v-icon color="primary" class="me-2">mdi-database-import</v-icon>
          <span class="text-subtitle-1 font-weight-bold">名單匯入中，請勿關閉視窗</span>
        </div>
        <v-progress-linear
          :model-value="importProgress.total ? (importProgress.current / importProgress.total) * 100 : 0"
          color="primary"
          height="14"
          rounded
          striped
        ></v-progress-linear>
        <div class="text-center text-caption text-grey-darken-1 mt-2">
          已處理 {{ importProgress.current }} / {{ importProgress.total }} 筆
        </div>
      </v-card>
    </v-dialog>

    <!-- ✅ Excel 匯入：結果報告 Dialog -->
    <v-dialog v-model="importReport.show" max-width="700" persistent>
      <v-card class="rounded-xl overflow-hidden">
        <v-toolbar :color="importReport.failed > 0 ? 'orange-darken-2' : 'success'" density="compact" class="px-4">
          <v-icon start>{{ importReport.failed > 0 ? 'mdi-alert-circle' : 'mdi-check-circle' }}</v-icon>
          <v-toolbar-title class="text-subtitle-1 font-weight-bold">匯入結果報告</v-toolbar-title>
        </v-toolbar>
        <v-card-text class="pa-5">
          <div class="d-flex flex-wrap gap-2 mb-4">
            <v-chip color="success" variant="flat" class="font-weight-bold">✨ 新增 {{ importReport.created }} 筆</v-chip>
            <v-chip color="deep-orange-darken-1" variant="flat" class="font-weight-bold" v-if="importReport.overwritten">♻️ 覆蓋 {{ importReport.overwritten }} 筆</v-chip>
            <v-chip color="blue-grey" variant="flat" class="font-weight-bold" v-if="importReport.skipped">⏭️ 跳過 {{ importReport.skipped }} 筆</v-chip>
            <v-chip color="error" variant="flat" class="font-weight-bold" v-if="importReport.failed">❌ 失敗 {{ importReport.failed }} 筆</v-chip>
          </div>
          <template v-if="importReport.failedRows.length">
            <div class="text-body-2 font-weight-bold mb-2 text-error">失敗明細（前 20 筆）：</div>
            <v-list density="compact" class="border rounded-lg" max-height="220" style="overflow-y: auto;">
              <v-list-item v-for="(f, i) in importReport.failedRows.slice(0, 20)" :key="i" class="py-1">
                <v-list-item-title class="text-caption">
                  <b>{{ f.row.name || '(無姓名)' }} / {{ f.row.phone || '(無電話)' }}</b> — {{ f.error }}
                </v-list-item-title>
              </v-list-item>
            </v-list>
          </template>
          <v-alert v-else type="success" variant="tonal" density="compact" class="text-caption">
            全部資料處理完成，沒有失敗項目。
          </v-alert>
        </v-card-text>
        <v-divider></v-divider>
        <v-card-actions class="pa-4">
          <v-btn
            v-if="importReport.failedRows.length"
            variant="tonal"
            color="error"
            prepend-icon="mdi-file-download"
            @click="downloadImportFailedRows"
          >
            下載失敗明細
          </v-btn>
          <v-spacer></v-spacer>
          <v-btn color="primary" variant="elevated" rounded="lg" @click="importReport.show = false">完成</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="showAITemplateDialog" max-width="800">
      <v-card class="rounded-xl">
        <v-toolbar color="info" title="🤖 AI 解析範本管理 (限管理員)" dark>
          <v-btn icon="mdi-close" @click="showAITemplateDialog = false"></v-btn>
        </v-toolbar>
        <v-card-text class="pa-4 bg-grey-lighten-4">
          <v-window v-model="aiTab">
            <v-window-item value="list">
              <div class="d-flex justify-space-between align-center mb-4">
                <div class="text-subtitle-1 font-weight-bold">已儲存的解析範本 ({{ customParsingRules.length }})</div>
                <v-btn color="primary" prepend-icon="mdi-plus" @click="startAddTemplate">新增範本</v-btn>
              </div>
              <v-card v-for="(rule, idx) in customParsingRules" :key="idx" class="mb-3 pa-3 rounded-lg elevation-1 bg-white">
                 <div class="d-flex justify-space-between align-center">
                     <div class="font-weight-bold text-primary">📋 {{ rule.templateName }}</div>
                     <div class="d-flex gap-1">
                       <v-btn icon="mdi-pencil" size="small" color="info" variant="text" @click="editAITemplate(rule)" v-tooltip:bottom="'編輯範本'"></v-btn>
                       <v-btn icon="mdi-delete" size="small" color="error" variant="text" @click="deleteAITemplate(rule.id)" v-tooltip:bottom="'刪除範本'"></v-btn>
                     </div>
                 </div>
                 <!-- ✅ 顯示識別關鍵字 -->
                 <div v-if="rule.keywords && rule.keywords.length" class="mt-1 mb-1 d-flex flex-wrap gap-1">
                     <v-chip v-for="kw in rule.keywords" :key="kw" size="x-small" color="info" variant="tonal" label class="font-weight-bold">
                         🔑 {{ kw }}
                     </v-chip>
                 </div>
                 <v-divider class="my-2"></v-divider>
                 <div style="font-size: 11px" class="text-grey-darken-2">
                     <div>姓名 > {{ rule.nameRegex }}</div>
                     <div>電話 > {{ rule.phoneRegex }}</div>
                     <div>預算 > {{ rule.budgetRegex || '未設定' }}</div>
                     <div>來源 > {{ rule.sourceRegex || '未設定' }}</div>
                     <div>日期 > {{ rule.dateRegex }}</div>
                     <div v-if="rule.noteRegex">備註 > {{ rule.noteRegex }}</div>
                 </div>
              </v-card>
              <div v-if="customParsingRules.length === 0" class="text-center py-6 text-grey">
                 尚未建立任何自訂範本，請點擊右上方新增。
              </div>
            </v-window-item>
            <v-window-item value="add">
              <v-btn variant="text" prepend-icon="mdi-arrow-left" class="mb-2" @click="cancelTemplateEdit">返回列表</v-btn>
              
              <v-alert v-if="editingTemplateId" type="info" variant="tonal" density="compact" class="mb-3 text-caption">
                ✏️ 正在編輯範本，修改後請測試並儲存
              </v-alert>

              <v-text-field v-model="newAITemplate.name" label="範本名稱 (例如: 樂居留單)" variant="outlined" density="compact" bg-color="white" class="mb-3"></v-text-field>
              <v-textarea v-model="newAITemplate.sampleText" label="貼上範例文字" rows="5" variant="outlined" bg-color="white" class="mb-3" hint="請貼上完整的一筆客戶留單文字" persistent-hint></v-textarea>
              
              <div class="d-flex gap-2 mb-4">
                <v-btn color="info" @click="generateRegexWithAI" :loading="isGeneratingRegex" :disabled="!newAITemplate.sampleText" prepend-icon="mdi-auto-fix" class="flex-grow-1">
                  1. 使用 AI 產生解析規則
                </v-btn>
              </div>
              
              <v-card v-if="newAITemplate.regexResult" class="pa-3 mb-4 rounded-lg border bg-white">
                 <div class="text-subtitle-2 font-weight-bold mb-2 text-primary">AI 產生的 Regex 規則 (可手動微調)：</div>
                 <v-row dense>
                     <v-col cols="12"><v-text-field v-model="newAITemplate.regexResult.nameRegex" label="姓名 Regex" density="compact" variant="underlined" hide-details></v-text-field></v-col>
                     <v-col cols="12"><v-text-field v-model="newAITemplate.regexResult.phoneRegex" label="電話 Regex" density="compact" variant="underlined" hide-details></v-text-field></v-col>
                     <v-col cols="12"><v-text-field v-model="newAITemplate.regexResult.budgetRegex" label="預算 Regex" density="compact" variant="underlined" hide-details></v-text-field></v-col>
                     <v-col cols="12"><v-text-field v-model="newAITemplate.regexResult.sourceRegex" label="來源 Regex" density="compact" variant="underlined" hide-details></v-text-field></v-col>
                     <v-col cols="12"><v-text-field v-model="newAITemplate.regexResult.dateRegex" label="日期 Regex" density="compact" variant="underlined" hide-details></v-text-field></v-col>
                     <v-col cols="12"><v-text-field v-model="newAITemplate.regexResult.noteRegex" label="備註 Regex" density="compact" variant="underlined" hide-details></v-text-field></v-col>
                 </v-row>

                 <!-- ✅ 識別關鍵字設定 -->
                 <v-divider class="my-3"></v-divider>
                 <div class="text-subtitle-2 font-weight-bold mb-2 text-info">
                   🔑 識別關鍵字 <span class="text-caption text-grey font-weight-regular">(用於自動匹配範本，文本中包含任一關鍵字即自動選擇此範本)</span>
                 </div>
                 <v-combobox
                   v-model="newAITemplate.keywords"
                   label="輸入關鍵字後按 Enter 新增"
                   variant="outlined"
                   density="compact"
                   bg-color="white"
                   multiple
                   chips
                   closable-chips
                   hide-details
                   class="mb-2"
                   prepend-inner-icon="mdi-key-variant"
                   hint="例如：【樂居用戶留單通知】、【591】、官網 提交了"
                   persistent-hint
                 ></v-combobox>

                 <div class="mt-3 text-center">
                     <v-btn color="secondary" variant="tonal" @click="testRegexExtraction" size="small">2. 測試擷取結果</v-btn>
                 </div>
              </v-card>
              
              <v-card v-if="newAITemplate.testResult" class="pa-3 mb-4 rounded-lg bg-green-lighten-5 border-success">
                  <div class="text-subtitle-2 font-weight-bold text-success mb-2">測試結果預覽：</div>
                  <div class="text-body-2">
                     <div><span class="font-weight-bold">姓名：</span>{{ newAITemplate.testResult.name }}</div>
                     <div><span class="font-weight-bold">電話：</span>{{ newAITemplate.testResult.phone }}</div>
                     <div><span class="font-weight-bold">預算：</span>{{ newAITemplate.testResult.budget }}</div>
                     <div><span class="font-weight-bold">來源：</span>{{ newAITemplate.testResult.source }}</div>
                     <div><span class="font-weight-bold">日期：</span>{{ newAITemplate.testResult.date }}</div>
                     <div v-if="newAITemplate.testResult.note"><span class="font-weight-bold">備註：</span>{{ newAITemplate.testResult.note }}</div>
                  </div>
              </v-card>
            </v-window-item>
          </v-window>
        </v-card-text>
        <v-card-actions class="pa-3 bg-white" v-if="aiTab === 'add'">
            <v-spacer></v-spacer>
            <v-btn 
              :color="editingTemplateId ? 'info' : 'success'" 
              variant="elevated" 
              @click="saveAITemplate" 
              :disabled="!newAITemplate.name || (!newAITemplate.testResult && !editingTemplateId)" 
              :loading="isSavingAITemplate"
              :prepend-icon="editingTemplateId ? 'mdi-content-save-edit' : 'mdi-content-save'"
            >
                {{ editingTemplateId ? '更新範本' : '3. 確認無誤並儲存' }}
            </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Lead Detail Dialog -->
    <LeadDetailDialog
        v-model="detailDialog.visible"
        :lead-data="detailDialog.data"
        :type="detailDialog.type"
        :project-name="detailDialog.projectName"
        @assign="handleQuickAssignFromDialog"
    />

    <!-- 跨建案比對：選擇一併比對的建案 -->
    <v-dialog v-model="crossProjectPicker.show" max-width="420" persistent scrollable content-class="mac-dialog-fit">
      <v-card class="mac-sheet">
        <div class="mac-sheet-head">
          <v-icon size="18">mdi-swap-horizontal</v-icon>選擇比對建案
          <button type="button" class="mac-sheet-close" title="取消" @click="closeCrossProjectPicker(false)">
            <v-icon size="18">mdi-close</v-icon>
          </button>
        </div>
        <v-card-text class="mac-form pa-3">
          <div class="mac-form-group">
            <label class="mac-form-row ld-pick-row is-locked">
              <input type="checkbox" class="mac-check" checked disabled>
              <span class="mac-form-row-main">{{ projectName }}</span>
              <span class="ld-pick-note">本案</span>
            </label>
            <label v-for="p in crossProjectOptions" :key="p.id" class="mac-form-row ld-pick-row">
              <input v-model="crossProjectPicker.selected" type="checkbox" class="mac-check" :value="p.id">
              <span class="mac-form-row-main">{{ p.name }}</span>
            </label>
          </div>
        </v-card-text>
        <div class="mac-sheet-foot">
          <button
            type="button"
            class="mac-btn"
            @click="crossProjectPicker.selected = crossProjectPicker.selected.length === crossProjectOptions.length ? [] : crossProjectOptions.map(p => p.id)"
          >{{ crossProjectPicker.selected.length === crossProjectOptions.length ? '取消全選' : '全選' }}</button>
          <span class="mac-spacer"></span>
          <button type="button" class="mac-btn" @click="closeCrossProjectPicker(false)">取消</button>
          <button type="button" class="mac-btn mac-btn--primary" @click="closeCrossProjectPicker(true)">開始解析</button>
        </div>
      </v-card>
    </v-dialog>

    <!-- 改派銷售（單筆／批次） -->
    <v-dialog v-model="reassignDialog.show" max-width="460" :persistent="reassignDialog.loading" content-class="mac-dialog-fit">
      <v-card class="mac-sheet">
        <div class="mac-sheet-head">
          <v-icon size="18">mdi-account-switch-outline</v-icon>改派
          <button type="button" class="mac-sheet-close" title="關閉" :disabled="reassignDialog.loading" @click="reassignDialog.show = false">
            <v-icon size="18">mdi-close</v-icon>
          </button>
        </div>
        <v-card-text class="mac-form pa-3">
          <div class="mac-form-group">
            <div class="mac-form-row">
              <span class="ld-reassign-label">名單</span>
              <span class="mac-form-row-main ld-reassign-value">
                <template v-if="reassignTargets.length === 1">{{ reassignTargets[0].name || '未填姓名' }}・{{ reassignTargets[0].phone }}</template>
                <template v-else>{{ reassignTargets.length }} 筆</template>
              </span>
            </div>
            <div class="mac-form-row">
              <span class="ld-reassign-label">目前</span>
              <span class="mac-form-row-main ld-reassign-value">{{ reassignFromSummary }}</span>
            </div>
            <div class="mac-form-row">
              <span class="ld-reassign-label">改派給</span>
              <v-select
                v-model="reassignDialog.salesId"
                :items="reassignStaffOptions"
                item-title="name"
                item-value="id"
                placeholder="選擇銷售"
                class="mac-form-row-main"
                menu-icon="mdi-unfold-more-horizontal"
                v-bind="macFieldProps"
                :menu-props="{ contentClass: 'mac-menu', maxHeight: 400 }"
              >
                <template v-slot:item="{ props: itemProps, item }">
                  <v-list-item
                    v-bind="itemProps"
                    :title="item.raw.name"
                    :subtitle="`共 ${item.raw.totalCount}・本週 ${item.raw.weekCount}・本月 ${item.raw.monthCount}`"
                  ></v-list-item>
                </template>
              </v-select>
            </div>
          </div>
          <div v-if="reassignLinked.loading || reassignLinked.groups.length" class="ld-reassign-linked">
            <div class="ld-reassign-linked-head">
              同客戶名單一起改派
              <v-progress-circular v-if="reassignLinked.loading" indeterminate size="12" width="2" color="#0071e3"></v-progress-circular>
            </div>
            <div v-if="reassignLinked.groups.length" class="mac-form-group">
              <label v-for="g in reassignLinked.groups" :key="g.projectId" class="mac-form-row ld-pick-row" :class="{ 'is-locked': !linkedTargetCanTake(g.projectId) }">
                <input
                  type="checkbox"
                  class="mac-check"
                  :checked="linkedTargetCanTake(g.projectId) && reassignLinked.selected.includes(g.projectId)"
                  :disabled="!linkedTargetCanTake(g.projectId) || reassignDialog.loading"
                  @change="toggleReassignLinked(g.projectId, $event.target.checked)"
                >
                <span class="mac-form-row-main">{{ g.name }}・{{ g.leads.length === 1 ? (g.leads[0].name || '未填姓名') : `${g.leads.length} 筆` }}</span>
                <span v-if="!linkedTargetCanTake(g.projectId)" class="ld-pick-note">無此建案權限</span>
              </label>
            </div>
          </div>
        </v-card-text>
        <div class="mac-sheet-foot">
          <span class="mac-spacer"></span>
          <button type="button" class="mac-btn" :disabled="reassignDialog.loading" @click="reassignDialog.show = false">取消</button>
          <button
            type="button"
            class="mac-btn mac-btn--primary"
            :disabled="!reassignDialog.salesId || reassignDialog.loading || reassignLinked.loading"
            @click="executeReassign"
          >
            <v-progress-circular v-if="reassignDialog.loading" indeterminate size="14" width="2"></v-progress-circular>改派
          </button>
        </div>
      </v-card>
    </v-dialog>

    <v-snackbar v-model="snackbar.show" :color="snackbar.color" timeout="3000">
      {{ snackbar.text }}
    </v-snackbar>
  </div>
</template>

<script setup>
import LeadDetailDialog from '@/components/LeadDetailDialog.vue'; // Import Component
import { ref, computed, onMounted, onUnmounted, reactive, watch, defineAsyncComponent } from 'vue';
import { useRouter } from 'vue-router';
import { useUserStore } from '@/store/user';
import { useAiContext } from '@/aiAvatar/context';
import { useUiStore } from '@/store/uiStore';
import { useProjectStore } from '@/store/projectStore';
import { getViewingProjects } from '@/utils/viewingReservationAccess';
import { trashLead, restoreLead as restoreTrashedLead, purgeLead } from '@/services/leads/leadTrash';
import { renameLead } from '@/services/leads/leadName';
import { isLinkedLead, canReportLeadClient, leadProjectName, linkedLeadLabel } from '@/utils/linkedLeads';
import { db } from '@/firebase';
import {
  getFirestore,
  query,
  where,
  getDocs,
  addDoc,
  collection,
  serverTimestamp,
  orderBy,
  limit,
  deleteDoc,  
  doc,
  updateDoc,
  getDoc,
  collectionGroup,
  onSnapshot // ✅ 補回
} from 'firebase/firestore';

import { checkLeadDuplicates, batchImportAndAssignLeadsAPI,
  batchImportLeadsV2API,
  notifyPendingReservationLeadsAPI,
  clearProjectLeadsAPI,
  reassignLeadsAPI
} from '@/api';
import { getFunctions, httpsCallable } from 'firebase/functions'; 
import ChartDataLabels from 'chartjs-plugin-datalabels';

// 修改項目：新增 Pie 圖表註冊
// 修改項目：新增 Pie 圖表註冊
import { Doughnut, Bar, Pie } from 'vue-chartjs';
import { Chart as ChartJS, Title, Tooltip, Legend, ArcElement, CategoryScale, LinearScale, BarElement } from 'chart.js';
import { useDisplay } from 'vuetify'; // Import useDisplay
ChartJS.register(Title, Tooltip, Legend, ArcElement, CategoryScale, LinearScale, BarElement, ChartDataLabels);

// --- Detail Dialog Logic ---
const detailDialog = reactive({
    visible: false,
    type: 'vip',
    data: {},
    projectName: '' // 他案命中時為該建案名稱（唯讀，不提供指派）
});

const currentDetailPhone = ref('');
const { mobile, smAndDown } = useDisplay(); // smAndDown（<960px）與名單卡片列表的 d-md-none 斷點一致

const openDetail = (phone, result, type) => {
    currentDetailPhone.value = phone;
    detailDialog.type = type;
    detailDialog.data = result.data;
    detailDialog.projectName = '';
    detailDialog.visible = true;
};

const openCrossDetail = (phone, hit) => {
    openDetail(phone, hit, hit.type);
    detailDialog.projectName = crossProjectName(hit.projectId);
};

const executeDialogAssign = (salesId) => {
    detailDialog.visible = false;
    if (!salesId || !currentDetailPhone.value) return;
    
    // 執行指派
    let count = 0;
    previewLeads.value.forEach(lead => {
        if (lead.phone === currentDetailPhone.value) {
            // 找到對應業務物件
            const sales = salesStaffWithCounts.value.find(s => s.id === salesId);
            if (sales) {
               updateAssignedInfo(lead, salesId); 
               count++;
            }
        }
    });

    // 強制觸發搜尋排序，確保畫面更新
    applySorting();
    
    if (count > 0) {
        snackbar.color = 'success';
        snackbar.text = `已將名單指派給業務`;
        snackbar.show = true;
    }
};


import LeadSettingsDialog from '@/components/LeadSettingsDialog.vue';


import LeadReportDialog from '@/components/LeadReportDialog.vue';
import LeadNameDialog from '@/components/LeadNameDialog.vue';
const LeadPivotDialog = defineAsyncComponent(() => import('@/components/pivot/LeadPivotDialog.vue'));
import MacFilterPopover from '@/components/MacFilterPopover.vue';
import GoogleSheetSyncCard from '@/components/GoogleSheetSyncCard.vue';
import { resolveLeadStatusColor, buildLeadStatusStyle, hexToRgba } from '@/utils/leadStatusColors';
import * as XLSX from 'xlsx-js-style';


ChartJS.register(
  Title, Tooltip, Legend, ArcElement, CategoryScale, LinearScale, BarElement,
  ChartDataLabels // ✅ 新增註冊
);

const props = defineProps({
  projectId: {
    type: String,
    required: true
  },
  // ✅ 新增：用來控制是否隱藏返回按鈕
  hideBack: {
    type: Boolean,
    default: false
  }
});
const router = useRouter();
const userStore = useUserStore();
const projectStore = useProjectStore();
const uiStore = useUiStore();
// 2. 定義儲存所有日誌的變數
const allProjectLogs = ref([]);


// --- 狀態定義 ---
const activeTab = ref('status'); // 進入時預設停留在「名單聯絡狀況」
const allLeads = ref([]);
const deletedLeads = ref([]);
const salesStaff = ref([]);
const allReservations = ref([]); // ✅ 新增：存儲所有預約記錄
const currentLead = ref(null);

const showSettings = ref(false);
const showUploadDialog = ref(false);
const showRecycleBin = ref(false);
const showReportDialog = ref(false);
const showLastReportDialog = ref(false);
const lastReportLead = ref(null);

const showSoftDeleteDialog = ref(false);
const softDeleteTarget = ref(null);
const softDeleteInputId = ref('');
const softDeleteLoading = ref(false);

const showPermDeleteDialog = ref(false);
const permDeleteTarget = ref(null);
const permDeleteInputId = ref('');
const permDeleteLoading = ref(false);

const uploadStep = ref(1);
const uploadInputs = ref(['']);

// --- AI 解析範本管理 --- 
const showAITemplateDialog = ref(false);
const aiTab = ref('list');
const customParsingRules = ref([]);
const isGeneratingRegex = ref(false);
const isSavingAITemplate = ref(false);
const newAITemplate = ref({ name: '', sampleText: '', regexResult: null, testResult: null, keywords: [] });
const editingTemplateId = ref(null); // ✅ 編輯中的範本 ID（null = 新增模式）

// ✅ 重置表單
const resetTemplateForm = () => {
  newAITemplate.value = { name: '', sampleText: '', regexResult: null, testResult: null, keywords: [] };
  editingTemplateId.value = null;
};

// ✅ 開始新增範本
const startAddTemplate = () => {
  resetTemplateForm();
  aiTab.value = 'add';
};

// ✅ 取消編輯 / 返回列表
const cancelTemplateEdit = () => {
  resetTemplateForm();
  aiTab.value = 'list';
};

// ✅ 編輯現有範本
const editAITemplate = (rule) => {
  editingTemplateId.value = rule.id;
  newAITemplate.value = {
    name: rule.templateName || '',
    sampleText: rule.sampleText || '',
    keywords: rule.keywords ? [...rule.keywords] : [],
    regexResult: {
      nameRegex: rule.nameRegex || '',
      phoneRegex: rule.phoneRegex || '',
      budgetRegex: rule.budgetRegex || '',
      sourceRegex: rule.sourceRegex || '',
      dateRegex: rule.dateRegex || '',
      noteRegex: rule.noteRegex || ''
    },
    testResult: null // 編輯模式不強制要求重新測試
  };
  aiTab.value = 'add';
};

// ✅ 統一收集 Firestore 監聽器的 unsubscribe，於 onUnmounted 一併釋放
const snapshotUnsubs = [];

const fetchAITemplates = async () => {
  try {
    const unsub = onSnapshot(query(collection(db, 'aiLeadTemplates'), where('projectId', '==', props.projectId), orderBy('createdAt', 'desc')), (snap) => {
      customParsingRules.value = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    });
    snapshotUnsubs.push(unsub);
  } catch (err) {
    console.error('獲取 AI 範本失敗', err);
  }
};

const generateRegexWithAI = async () => {
  if (!newAITemplate.value.sampleText) return;
  try {
    isGeneratingRegex.value = true;
    const generateLeadParsingRegex = httpsCallable(getFunctions(undefined, 'asia-east1'), 'generateLeadParsingRegex');
    const result = await generateLeadParsingRegex({ sampleText: newAITemplate.value.sampleText });
    if (result.data.status === 'success') {
      newAITemplate.value.regexResult = result.data.data;

      // ✅ 自動從範例文本提取識別關鍵字
      const sampleText = newAITemplate.value.sampleText;
      const autoKeywords = [];
      const bracketMatches = sampleText.match(/【[^】]+】/g);
      if (bracketMatches) autoKeywords.push(...bracketMatches);
      const submitMatch = sampleText.match(/(\S+\s*提交了[「「].*?[」」])/); 
      if (submitMatch) autoKeywords.push(submitMatch[1]);
      if (sampleText.includes('樂居')) autoKeywords.push('樂居');
      if (sampleText.includes('591')) autoKeywords.push('591');
      if (sampleText.includes('官網')) autoKeywords.push('官網');
      // 去重，保留現有的關鍵字
      const existing = newAITemplate.value.keywords || [];
      newAITemplate.value.keywords = [...new Set([...existing, ...autoKeywords])];

      showMsg('✅ 成功產生規則與關鍵字，請確認後測試', 'success');
    }
  } catch (err) {
    showMsg('❌ AI 產生規則失敗：' + err.message, 'error');
  } finally {
    isGeneratingRegex.value = false;
  }
};

const testRegexExtraction = () => {
  if (!newAITemplate.value.regexResult || !newAITemplate.value.sampleText) return;
  const text = newAITemplate.value.sampleText;
  const rules = newAITemplate.value.regexResult;
  
  const extract = (regexStr) => {
      if (!regexStr) return '';
      if (!regexStr.includes('(')) return regexStr;

      try {
          const match = text.match(new RegExp(regexStr, 'm'));
          return match ? match[1].trim() : '';
      } catch (e) {
          console.warn('Invalid regex:', regexStr);
          return '正則錯誤';
      }
  };

  // noteRegex 特殊處理：支援多筆備註串聯成「標題：內容|標題：內容」
  const extractNote = (regexStr) => {
      if (!regexStr) return '';
      if (!regexStr.includes('(')) return regexStr;
      try {
          const matches = [...text.matchAll(new RegExp(regexStr, 'gm'))];
          if (matches.length === 0) return '';
          if (matches[0].length >= 3) {
              return matches.map(m => `${m[1]}：${m[2].trim()}`).join('|');
          }
          return matches.map(m => m[1].trim()).join('|');
      } catch (e) {
          console.warn('Invalid noteRegex:', regexStr);
          return '正則錯誤';
      }
  };

  newAITemplate.value.testResult = {
      name: extract(rules.nameRegex),
      phone: normalizePhone(extract(rules.phoneRegex)),
      budget: extract(rules.budgetRegex),
      source: normalizeSource(extract(rules.sourceRegex)),
      date: extract(rules.dateRegex) || normalizeDate(new Date()),
      note: extractNote(rules.noteRegex)
  };
};

const saveAITemplate = async () => {
  if (!newAITemplate.value.name) return;
  // ✅ 新增模式必須有測試結果，編輯模式可以沒有
  if (!editingTemplateId.value && !newAITemplate.value.testResult) return;
  // ✅ 驗證至少要有一個關鍵字
  if (!newAITemplate.value.keywords || newAITemplate.value.keywords.length === 0) {
    showMsg('⚠️ 請至少設定一個識別關鍵字，以便自動匹配範本', 'warning');
    return;
  }
  // ✅ 驗證必須有 regex 規則
  if (!newAITemplate.value.regexResult) {
    showMsg('⚠️ 請先產生或填寫解析規則', 'warning');
    return;
  }
  try {
      isSavingAITemplate.value = true;
      
      const templateData = {
          projectId: props.projectId,
          templateName: newAITemplate.value.name,
          sampleText: newAITemplate.value.sampleText,
          keywords: newAITemplate.value.keywords,
          ...newAITemplate.value.regexResult,
          updatedBy: userStore.user?.name || '管理員',
          updatedAt: serverTimestamp()
      };

      if (editingTemplateId.value) {
        // ✅ 編輯模式：更新現有範本
        await updateDoc(doc(db, 'aiLeadTemplates', editingTemplateId.value), templateData);
        showMsg('✅ 範本已更新', 'success');
      } else {
        // ✅ 新增模式：建立新範本
        templateData.createdBy = userStore.user?.name || '管理員';
        templateData.createdAt = serverTimestamp();
        await addDoc(collection(db, 'aiLeadTemplates'), templateData);
        showMsg('✅ 成功儲存解析範本', 'success');
      }

      cancelTemplateEdit();
  } catch (err) {
      showMsg('❌ 儲存失敗：' + err.message, 'error');
  } finally {
      isSavingAITemplate.value = false;
  }
};

const deleteAITemplate = async (id) => {
   if (!confirm('確定要刪除這組解析範本嗎？')) return;
   try {
       await deleteDoc(doc(db, 'aiLeadTemplates', id));
       showMsg('已刪除範本', 'info');
   } catch (err) {
       showMsg('刪除失敗', 'error');
   }
};

// --- AI 解析範本管理結束 --- 
const previewLeads = ref([]);   
const duplicateResults = ref({}); 
const isCheckingDuplicates = ref(false);

// --- 跨建案比對：解析時一併比對使用者有客資系統權限的他案（客資／聯絡名單／賞屋預約），僅標示不影響指派 ---
const crossProjectIds = ref([]); // 本次解析一併比對的他案 ID
const crossProjectPicker = reactive({ show: false, selected: [] });
let crossPickerResolve = null;
const crossProjectOptions = computed(() =>
  getViewingProjects(userStore, projectStore).filter(p => p.id !== props.projectId)
);
const crossProjectName = (id) => crossProjectOptions.value.find(p => p.id === id)?.name || id;
const crossProjectsStorageKey = () => `leadCrossProjects:${props.projectId}`;
// 選擇他案：只有本案時略過；回傳他案 ID 陣列，取消回傳 null。他案預設全不勾
const pickCrossProjects = async () => {
  if (projectStore.projectsList.length === 0) {
    try { await projectStore.fetchProjects(); } catch (err) { console.warn('載入建案清單失敗，改用權限內建案名稱', err); }
  }
  if (crossProjectOptions.value.length === 0) return [];

  // 記住上次勾選的比對建案（他案名單銷售自動帶入要有勾才查得到）
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(crossProjectsStorageKey()) || '[]'); } catch { saved = []; }
  const valid = new Set(crossProjectOptions.value.map(p => p.id));
  crossProjectPicker.selected = Array.isArray(saved) ? saved.filter(id => valid.has(id)) : [];
  crossProjectPicker.show = true;
  return new Promise(resolve => { crossPickerResolve = resolve; });
};

const closeCrossProjectPicker = (confirmed) => {
  crossProjectPicker.show = false;
  const ids = confirmed ? [...crossProjectPicker.selected] : null;
  if (ids) {
    try { localStorage.setItem(crossProjectsStorageKey(), JSON.stringify(ids)); } catch { /* 無痕模式等無法寫入時略過 */ }
  }
  crossPickerResolve?.(ids);
  crossPickerResolve = null;
};

const CROSS_HIT_TYPE_LABELS = { vip: '客資', lead: '名單', reservation: '預約' };
const crossHitType = (hit) => CROSS_HIT_TYPE_LABELS[hit.type] + (hit.type === 'vip' && hit.data?.leadDup ? '＋名單' : '');
const crossHitSales = (hit) => (hit.type === 'vip' ? hit.data?.latestSalesName : hit.data?.assignedName) || '';
const crossHitText = (hit) => {
  const sales = crossHitSales(hit);
  return `${crossProjectName(hit.projectId)} ${crossHitType(hit)}${sales ? `（銷售 ${sales}）` : ''}`;
};
const getCrossHits = (phone) => duplicateResults.value[phone]?.crossHits || [];
const sendLineNotify = ref(true); // ✅ LINE 通知開關（預設開啟）

// --- Excel 匯入重複比對 ---
const excelDuplicateDialog = ref(false);
const excelDuplicates = ref([]); // { existing, incoming, action: 'skip'|'overwrite'|'create' }
const excelParsedNewLeads = ref([]);
const isResolvingDuplicates = ref(false);

// --- Excel 匯入 V2（資料移轉強化版）狀態 ---
const excelImportActive = ref(false);            // 本次上傳流程是否為 EXCEL 模式（決定走 V2 後端）
const pendingOverwrites = ref([]);               // 待覆蓋既有名單：{ incoming, overwriteLeadId, overwriteAssigned }
const excelSkippedCount = ref(0);                // 重複比對中選「跳過」的筆數（僅計入報告，不送後端）
const excelErrorDialog = ref(false);
const excelErrorRows = ref([]);                  // { rowNumber, raw, type: '錯誤'|'警告', messages: [] }
const excelValidRowsPending = ref([]);           // 驗證通過、等待使用者確認「僅匯入有效列」的資料
const importProgress = reactive({ active: false, current: 0, total: 0 });
const importReport = reactive({ show: false, created: 0, overwritten: 0, skipped: 0, failed: 0, failedRows: [] });

// --- 快速匯入模式（資料移轉用：略過預覽與交叉查重，直接寫入資料庫）---
// 大量資料（上千筆）在預覽表格會渲染數千個可編輯元件導致嚴重卡頓，快速模式只顯示輕量確認摘要
const excelFastMode = ref(true);
const excelFastDupAction = ref('skip'); // 電話重複時的整批策略：skip | overwrite | create

// ✅ 舊資料上傳特殊狀態：移轉的名單若狀態空白會被視為「未處理」，
//    導致 scheduledLeadReminder 定時 LINE 提醒持續轟炸業務；標記此狀態即不再被提醒
const LEGACY_IMPORT_STATUS = '舊資料上傳';
const excelLegacyStatusEnabled = ref(true); // EXCEL 匯入時，未填名單狀態的列自動標記為「舊資料上傳」
let fastNewRowsBuf = [];   // 非 reactive 緩衝（避免上千列被深層代理拖慢效能）
let fastDupRowsBuf = [];   // { row, existingId }
const fastImportPlan = reactive({ show: false, newCount: 0, dupCount: 0, perSales: [] });

const FAST_DUP_ACTION_LABELS = {
  skip: '跳過（保留既有資料）',
  overwrite: '覆蓋（以 Excel 資料更新既有名單）',
  create: '仍新增（允許同電話多筆名單）'
};

const resetExcelImportState = () => {
  excelImportActive.value = false;
  pendingOverwrites.value = [];
  excelSkippedCount.value = 0;
  excelErrorDialog.value = false;
  excelErrorRows.value = [];
  excelValidRowsPending.value = [];
  fastNewRowsBuf = [];
  fastDupRowsBuf = [];
  fastImportPlan.show = false;
  fastImportPlan.newCount = 0;
  fastImportPlan.dupCount = 0;
  fastImportPlan.perSales = [];
};

const excelResolvedCount = computed(() => {
  const keptCount = excelDuplicates.value.filter(d => d.action === 'overwrite' || d.action === 'create').length;
  return excelParsedNewLeads.value.length + keptCount;
});

// 驗證錯誤 Dialog 的計數摘要（警告列同時存在於有效列中，總數以「有效＋錯誤」計，避免重複計數）
const excelErrorSummary = computed(() => {
  let errors = 0, warnings = 0;
  excelErrorRows.value.forEach(r => { r.type === '錯誤' ? errors++ : warnings++; });
  return { errors, warnings, total: excelValidRowsPending.value.length + errors };
});

const setAllDuplicateAction = (action) => {
  excelDuplicates.value.forEach(d => { d.action = action; });
};

const cancelExcelDuplicates = () => {
  excelDuplicateDialog.value = false;
  excelDuplicates.value = [];
  excelParsedNewLeads.value = [];
  resetExcelImportState();
};

// ✅ 進入預覽（EXCEL 流程共用）：查重 → 自動指派 → 排序
// 查重分批呼叫（每批 300 支電話），避免大檔案單次呼叫超過 checkLeadDuplicates 的 60 秒限制
const RUNCHECK_PHONE_CHUNK = 300;

const enterExcelPreview = async (newLeads) => {
  previewLeads.value = newLeads;
  uploadStep.value = 2;

  const phones = [...new Set(newLeads.map(l => l.phone).filter(p => p))];
  for (let i = 0; i < phones.length; i += RUNCHECK_PHONE_CHUNK) {
    await runCheck(phones.slice(i, i + RUNCHECK_PHONE_CHUNK));
  }

  // 查重服務逾時/失敗時 runCheck 只記 log，這裡補上明確提示（缺漏的電話不會自動比對與指派）
  const missing = phones.filter(p => !duplicateResults.value[p]).length;
  if (missing > 0) {
    showMsg(`⚠️ 有 ${missing} 支電話未完成查重（服務逾時），請檢查網路後重新解析，或手動確認指派`, 'warning');
  }

  previewLeads.value.forEach(lead => {
    // Excel 有填指派銷售者也要檢查：預約未指定銷售時一律鎖定
    if (!lead.assignedTo || isReservationPending(lead)) {
      autoAssignByDuplicate(lead);
    }
  });
  applySorting();
};

// ✅ V2 版：重複名單三種策略（跳過/覆蓋/仍新增），覆蓋改由後端 batchImportLeadsV2 統一執行
const resolveExcelDuplicates = async () => {
  isResolvingDuplicates.value = true;
  try {
    const overwriteItems = excelDuplicates.value.filter(d => d.action === 'overwrite');
    const createItems = excelDuplicates.value.filter(d => d.action === 'create');
    excelSkippedCount.value = excelDuplicates.value.filter(d => d.action === 'skip').length;

    // 覆蓋項目存入待送清單（決策：Excel 有填指派銷售且比對成功才覆蓋歸屬）
    // 同一筆既有名單只接受一列覆蓋（檔案內同電話多列時，後續列改列為跳過）
    const seenOverwriteIds = new Set();
    const dedupedOverwrites = [];
    overwriteItems.forEach(dup => {
      if (seenOverwriteIds.has(dup.existing.id)) {
        excelSkippedCount.value++;
        return;
      }
      seenOverwriteIds.add(dup.existing.id);
      dedupedOverwrites.push({
        incoming: dup.incoming,
        overwriteLeadId: dup.existing.id,
        overwriteAssigned: !!dup.incoming.assignedTo
      });
    });
    pendingOverwrites.value = dedupedOverwrites;

    // 「仍新增」項目與全新名單一起進入預覽（照常需指派銷售）
    const newLeads = [...excelParsedNewLeads.value, ...createItems.map(d => d.incoming)];

    excelDuplicateDialog.value = false;
    excelDuplicates.value = [];
    excelParsedNewLeads.value = [];

    if (newLeads.length === 0 && pendingOverwrites.value.length === 0) {
      showMsg(`已跳過全部 ${excelSkippedCount.value} 筆重複名單，無資料需匯入`, 'info');
      resetExcelImportState();
      return;
    }

    await enterExcelPreview(newLeads);
  } catch (err) {
    showMsg('處理重複名單失敗：' + err.message, 'error');
  } finally {
    isResolvingDuplicates.value = false;
  }
};

const statusOptions = ref(['不考慮', '已約賞屋', '空號', '未接']);
const reasonOptions = ref(['家人討論', '總價太高', '單價太高', '暫不買房', '要找成屋', '號碼錯誤/空號', '未接電話']);
// 🎨 各狀態自訂顏色（projectSettings.statusColors），由櫃台在系統設定維護
const statusColors = ref({});
// 1. 新增搜尋變數
const reasonSearch = ref([]);

// 2. 自動提取現有的「不考慮原因」供篩選使用
const reasonFilterOptions = computed(() => {
  const reasons = allLeads.value
    .filter(l => l.status === '不考慮' && l.reason)
    .map(l => l.reason);
  return [...new Set(reasons), '未註明'];
});


const snackbar = reactive({ show: false, text: '', color: '' });

// ✅ 效能優化：回報表單相關邏輯已移至 LeadReportDialog.vue 子元件

// --- 計算屬性 ---
const userUid = computed(() => userStore.user?.key || userStore.user?.phone || '');

// --- 同客戶名單（同電話、同一位負責銷售）：列表標示其他名單與回報狀況 ---
// 本案重複由 allLeads 比對；銷售個人端另外監聽自己在其他建案的名單
const ownLeadsOtherProjects = ref([]);
const linkedPool = computed(() => {
  const byPhone = new Map();
  const add = (l) => {
    if (!l.phone || !l.assignedTo || l.isDeleted) return;
    if (!byPhone.has(l.phone)) byPhone.set(l.phone, []);
    byPhone.get(l.phone).push(l);
  };
  allLeads.value.forEach(add);
  ownLeadsOtherProjects.value.forEach(add);
  return byPhone;
});
const getLinkedLeads = (lead) => {
  const group = linkedPool.value.get(lead.phone);
  return group && group.length > 1 ? group.filter(l => isLinkedLead(lead, l)) : [];
};
const linkedTagText = (l) => `${linkedLeadLabel(l, props.projectId, leadProjectName(userStore.user, l))}・${l.status || '未處理'}`;
const projectName = computed(() => userStore.user?.permissions?.[props.projectId]?.projectName || props.projectId);
const userSystems = computed(() => userStore.user?.permissions?.[props.projectId]?.systems || []);

const isReceptionist = computed(() => userSystems.value.includes('客資系統-櫃台'));
const isAdmin = computed(() => userStore.user?.roles?.includes('系統管理員') || userStore.user?.roles?.includes('超級管理員'));
const isSuperAdmin = computed(() => userStore.user?.roles?.includes('超級管理員'));

// --- 改派銷售（單筆／勾選批次）：只換負責人，聯絡狀況與回報紀錄保留 ---
const canReassign = computed(() => isReceptionist.value || isAdmin.value);
const selectedLeadIds = ref([]);

// --- 修改姓名：負責銷售本人、櫃台、管理員；只改這一筆 ---
const canRename = (lead) => canReportLeadClient(userStore.user, lead);
const renameDialog = reactive({ show: false, lead: null });
const openRename = (lead) => {
  renameDialog.lead = lead;
  renameDialog.show = true;
};
const saveLeadName = async (name) => {
  const { id } = renameDialog.lead;
  const { after } = await renameLead(id, name, userStore.user);
  // 回報視窗用的是開啟當下的資料，不會跟著名單監聽更新
  if (currentLead.value?.id === id) currentLead.value = { ...currentLead.value, name: after };
  showMsg('已修改姓名', 'success');
};

// 內嵌於客資系統分頁時頁面名稱由外層提供，只補目前選取的名單
useAiContext(() => {
  const details = {};
  if (showReportDialog.value && currentLead.value) Object.assign(details, { 目前名單: currentLead.value.name, 名單編號: currentLead.value.id });
  if (selectedLeadIds.value.length) details.已勾選名單數 = selectedLeadIds.value.length;
  if (router.currentRoute.value.name === 'LeadDistribution') return { projectId: props.projectId, page: '名單分派', details };
  return Object.keys(details).length ? { details } : null;
}, {
  refresh: () => {
    const fresh = showReportDialog.value && allLeads.value.find(l => l.id === currentLead.value?.id);
    if (fresh) currentLead.value = { ...currentLead.value, ...fresh };
  },
});
// 名單被刪除／移到垃圾桶後，從勾選中移除
watch(allLeads, (list) => {
  if (!selectedLeadIds.value.length) return;
  const ids = new Set(list.map(l => l.id));
  const kept = selectedLeadIds.value.filter(id => ids.has(id));
  if (kept.length !== selectedLeadIds.value.length) selectedLeadIds.value = kept;
});
const reassignDialog = reactive({ show: false, leadIds: [], salesId: null, loading: false });
const reassignTargets = computed(() => {
  const ids = new Set(reassignDialog.leadIds);
  return allLeads.value.filter(l => ids.has(l.id));
});
const reassignStaffOptions = computed(() => salesStaffWithCounts.value.filter(s => !s.disabled));
const reassignFromSummary = computed(() => {
  const counts = new Map();
  reassignTargets.value.forEach(l => {
    const name = l.assignedName || '尚未指派';
    counts.set(name, (counts.get(name) || 0) + 1);
  });
  const multi = reassignTargets.value.length > 1;
  const parts = [...counts].map(([name, n]) => (multi ? `${name} ${n}` : name));
  return parts.length > 3 ? `${parts.slice(0, 3).join('、')} 等 ${parts.length} 位` : (parts.join('、') || '-');
});

const openReassign = (lead) => {
  if (!lead?.id) return;
  reassignDialog.leadIds = [lead.id];
  reassignDialog.salesId = null;
  reassignDialog.show = true;
  loadReassignLinked();
};
const openBatchReassign = () => {
  if (!selectedLeadIds.value.length) return;
  reassignDialog.leadIds = [...selectedLeadIds.value];
  reassignDialog.salesId = null;
  reassignDialog.show = true;
  loadReassignLinked();
};

// 同客戶名單（同電話、原本同一位銷售）：改派時依建案分組詢問是否一起改派
// 只列操作者可改派的建案（管理員或該建案櫃台）；新銷售沒有該建案客資權限時不可勾選
const reassignLinked = reactive({ loading: false, groups: [], selected: [], targetPerms: null });
let reassignLinkedSeq = 0;
const canManageLeadsOf = (pid) => isAdmin.value || (userStore.user?.permissions?.[pid]?.systems || []).includes('客資系統-櫃台');
const loadReassignLinked = async () => {
  const seq = ++reassignLinkedSeq;
  Object.assign(reassignLinked, { loading: true, groups: [], selected: [] });
  try {
    const targets = reassignTargets.value.filter(l => l.phone && l.assignedTo);
    const targetIds = new Set(reassignDialog.leadIds);
    const found = new Map();
    const consider = (l) => {
      if (targetIds.has(l.id) || l.isDeleted || !canManageLeadsOf(l.projectId)) return;
      if (targets.some(t => isLinkedLead(t, l))) found.set(l.id, l);
    };
    allLeads.value.forEach(consider);
    const phones = [...new Set(targets.map(t => t.phone))];
    for (let i = 0; i < phones.length; i += 30) {
      const snap = await getDocs(query(collection(db, 'leads'), where('phone', 'in', phones.slice(i, i + 30))));
      snap.docs.forEach(d => { if (d.data().projectId !== props.projectId) consider({ id: d.id, ...d.data() }); });
      if (seq !== reassignLinkedSeq) return;
    }
    const groups = new Map();
    found.forEach(l => {
      if (!groups.has(l.projectId)) {
        groups.set(l.projectId, { projectId: l.projectId, name: linkedLeadLabel(l, props.projectId, leadProjectName(userStore.user, l)), leads: [] });
      }
      groups.get(l.projectId).leads.push(l);
    });
    // 本案排第一
    reassignLinked.groups = [...groups.values()].sort((a, b) => (a.projectId === props.projectId ? -1 : b.projectId === props.projectId ? 1 : 0));
    reassignLinked.selected = reassignLinked.groups.map(g => g.projectId);
  } catch (err) {
    console.warn('載入同客戶名單失敗', err);
  } finally {
    if (seq === reassignLinkedSeq) reassignLinked.loading = false;
  }
};
watch(() => reassignDialog.salesId, async (salesId) => {
  reassignLinked.targetPerms = null;
  if (!salesId) return;
  const snap = await getDoc(doc(db, 'userPermissions', String(salesId))).catch(() => null);
  if (reassignDialog.salesId === salesId) reassignLinked.targetPerms = snap?.exists() ? (snap.data().permissions || {}) : {};
});
// 新銷售沒有權限的建案顯示不勾選；換回有權限的銷售時保留原本的勾選
const toggleReassignLinked = (pid, checked) => {
  reassignLinked.selected = checked ? [...new Set([...reassignLinked.selected, pid])] : reassignLinked.selected.filter(id => id !== pid);
};
const linkedTargetCanTake = (pid) => pid === props.projectId || !reassignLinked.targetPerms ||
  (reassignLinked.targetPerms[pid]?.systems || []).some(s => s.includes('客資系統'));

const REASSIGN_CHUNK = 400; // 後端單次上限 450
const executeReassign = async () => {
  const salesId = reassignDialog.salesId;
  if (!salesId || reassignDialog.loading) return;
  const salesName = salesStaff.value.find(s => s.id === salesId)?.name || '';
  if (reassignLinked.loading) return;
  // 勾選的同客戶名單：本案併入同一次改派，他案依建案分別送出（權限由後端逐案檢查）
  const linkedGroups = reassignLinked.groups.filter(g => reassignLinked.selected.includes(g.projectId) && linkedTargetCanTake(g.projectId));
  const linkedIds = (pid) => linkedGroups.filter(g => g.projectId === pid).flatMap(g => g.leads).filter(l => l.assignedTo !== salesId).map(l => l.id);
  const otherGroups = linkedGroups.filter(g => g.projectId !== props.projectId).map(g => ({ ...g, ids: linkedIds(g.projectId) })).filter(g => g.ids.length);
  const ids = [...new Set([...reassignTargets.value.filter(l => l.assignedTo !== salesId).map(l => l.id), ...linkedIds(props.projectId)])];
  if (!ids.length && !otherGroups.length) {
    showMsg(`名單已是 ${salesName} 負責`, 'info');
    reassignDialog.show = false;
    return;
  }
  reassignDialog.loading = true;
  let updated = 0;
  let failed = 0;
  try {
    for (let i = 0; i < ids.length; i += REASSIGN_CHUNK) {
      const res = await reassignLeadsAPI({
        projectId: props.projectId,
        leadIds: ids.slice(i, i + REASSIGN_CHUNK),
        salesId,
        operatorKey: userUid.value,
        operator: userStore.user?.name || ''
      });
      updated += res?.updated || 0;
      failed += res?.failed?.length || 0;
    }
    for (const g of otherGroups) {
      try {
        const res = await reassignLeadsAPI({
          projectId: g.projectId,
          leadIds: g.ids,
          salesId,
          operatorKey: userUid.value,
          operator: userStore.user?.name || ''
        });
        updated += res?.updated || 0;
        failed += res?.failed?.length || 0;
      } catch (err) {
        console.warn(`同客戶名單改派失敗（${g.name}）`, err);
        failed += g.ids.length;
      }
    }
    showMsg(
      failed ? `已改派 ${updated} 筆給 ${salesName}，${failed} 筆失敗` : `已改派 ${updated} 筆給 ${salesName}`,
      failed ? 'warning' : 'success'
    );
    const done = new Set(reassignDialog.leadIds);
    selectedLeadIds.value = selectedLeadIds.value.filter(id => !done.has(id));
    reassignDialog.show = false;
  } catch (err) {
    const prefix = updated ? `已改派 ${updated} 筆，其餘失敗：` : '改派失敗：';
    showMsg(prefix + (err?.message || err), 'error');
  } finally {
    reassignDialog.loading = false;
  }
};

// --- [危險操作] 清除該建案全部名單（僅限超級管理員） ---
const clearAllDialog = reactive({
  show: false,
  officialName: '',   // projects/{id}.name 正式名稱（後端逐字比對用，避免與權限顯示名稱不一致）
  inputName: '',
  confirmed: false,
  loading: false
});

const openClearAllDialog = async () => {
  clearAllDialog.show = true;
  clearAllDialog.inputName = '';
  clearAllDialog.confirmed = false;
  clearAllDialog.officialName = '';
  try {
    const pDoc = await getDoc(doc(db, 'projects', props.projectId));
    clearAllDialog.officialName = pDoc.exists() ? (pDoc.data().name || props.projectId) : props.projectId;
  } catch (err) {
    showMsg('讀取建案資料失敗：' + err.message, 'error');
    clearAllDialog.show = false;
  }
};

const closeClearAllDialog = () => {
  clearAllDialog.show = false;
  clearAllDialog.inputName = '';
  clearAllDialog.confirmed = false;
};

const executeClearAllLeads = async () => {
  if (!clearAllDialog.confirmed || clearAllDialog.inputName.trim() !== clearAllDialog.officialName) return;
  clearAllDialog.loading = true;
  try {
    const res = await clearProjectLeadsAPI({
      projectId: props.projectId,
      operatorKey: userUid.value,
      operator: userStore.user?.name || '',
      confirmProjectName: clearAllDialog.inputName.trim()
    });
    showMsg(`✅ 已永久清除「${res.projectName}」全部名單，共 ${res.deletedCount} 筆`, 'success');
    closeClearAllDialog();
  } catch (err) {
    showMsg('清除失敗：' + err.message, 'error');
  } finally {
    clearAllDialog.loading = false;
  }
};
const leadStats = computed(() => { 
  const done = allLeads.value.filter(l => l.status && l.status !== '').length;
  const pending = allLeads.value.length - done;
  return { total: allLeads.value.length, done, pending };
});

const completionRate = computed(() => {
  if (leadStats.value.total === 0) return 0;
  return Math.round((leadStats.value.done / leadStats.value.total) * 100);
});

const progressChartData = computed(() => ({
  labels: ['已完成', '未處理'],
  datasets: [{
    data: [leadStats.value.done, leadStats.value.pending],
    backgroundColor: ['#4CAF50', '#F44336'], 
    borderWidth: 0
  }]
}));

//儀表計算圖選項
// 修改項目：新增 Budget 與 Source 統計邏輯
const budgetChartData = computed(() => {
  const counts = {};
  allLeads.value.forEach(l => {
    const key = l.budget || '未填寫';
    counts[key] = (counts[key] || 0) + 1;
  });
  return {
    labels: Object.keys(counts),
    datasets: [{
      data: Object.values(counts),
      backgroundColor: ['#42A5F5', '#66BB6A', '#FFA726', '#EF5350', '#AB47BC', '#26A69A', '#78909C']
    }]
  };
});

const sourceChartData = computed(() => {
  const counts = {};
  allLeads.value.forEach(l => {
    // 1. 取得原始來源並去除首尾空格
    const rawSource = (l.source || '未知來源').trim();
    const upper = rawSource.toUpperCase();
    
    let normalizedSource = rawSource;

    // 🚩 [優化點]：合併邏輯
    // 只要包含「官網」兩字，一律視為目前的動態專案官網
    if (rawSource.includes('官網')) {
      normalizedSource = `${projectName.value}官網`;
    } else if (upper === 'FB' || rawSource.includes('臉書')) {
      normalizedSource = 'FB';
    } else if (upper === 'IG' || rawSource.includes('Instagram')) {
      normalizedSource = 'IG';
    } else if (upper === 'LINE') {
      normalizedSource = 'LINE';
    }

    // 2. 執行統計
    counts[normalizedSource] = (counts[normalizedSource] || 0) + 1;
  });

  return {
    labels: Object.keys(counts),
    datasets: [{
      data: Object.values(counts),
      backgroundColor: ['#EC407A', '#5C6BC0', '#26C6DA', '#9CCC65', '#FFEE58', '#FF7043', '#8D6E63']
    }]
  };
});
// 修改項目結束

const staffLoadChartData = computed(() => { 
  // 輔助函式：計算特定人員或全案的統計數據
  const getCounts = (staffId = null) => {
    const leads = staffId ? allLeads.value.filter(l => l.assignedTo === staffId) : allLeads.value;
    const total = leads.length;
    const done = leads.filter(l => l.status && l.status !== '').length;
    const pending = total - done;
    return { total, done, pending };
  };

  // 🚩 1. 先計算所有銷售人員的數據並存入陣列
  const staffListWithStats = salesStaff.value.map(s => ({
    name: s.name,
    stats: getCounts(s.id)
  }));

  // 🚩 2. 依照「總名單數量 (total)」進行遞減排序 (大 -> 小)
  staffListWithStats.sort((a, b) => b.stats.total - a.stats.total);

  // 🚩 3. 組合最終的標籤與數據
  // 第一位始終保留「全案總計」
  const projectTotal = getCounts();
  const labels = ['全案總計', ...staffListWithStats.map(s => s.name)];
  const finalStats = [projectTotal, ...staffListWithStats.map(s => s.stats)];

  return {
    labels,
    datasets: [
      { 
        label: '總名單', 
        data: finalStats.map(s => s.total), 
        backgroundColor: '#90A4AE', 
        borderRadius: 4 
      },
      { 
        label: '已完成', 
        data: finalStats.map(s => s.done), 
        backgroundColor: '#43A047', 
        borderRadius: 4 
      },
      { 
        label: '未處理', 
        data: finalStats.map(s => s.pending), 
        backgroundColor: '#E53935', 
        borderRadius: 4 
      }
    ]
  };
});

// --- 新增：不考慮狀態與原因統計邏輯 ---


const statusDistributionChartData = computed(() => {
  const counts = {};
  // 顏色對照表
  const colorMap = {
    '不考慮': '#F44336',
    '已約賞屋': '#4CAF50',
    '還在討論': '#2196F3',
    '未接': '#FF9800',
    '空號': '#9E9E9E',
    '未處理': '#E0E0E0',
    '舊資料上傳': '#607D8B'
  };

  // 1. 初始化統計：包含自定義選項與「未處理」
  statusOptions.value.forEach(opt => { counts[opt] = 0; });
  counts['未處理'] = 0;

  // 2. 改從 allLeads.value (目前顯示的名單) 進行統計
  allLeads.value.forEach(lead => {
    const key = lead.status || '未處理'; // 若無狀態則歸類為未處理
    counts[key] = (counts[key] || 0) + 1;
  });

  // 3. 過濾掉筆數為 0 的項目，確保圖表乾淨
  const labels = Object.keys(counts).filter(k => counts[k] > 0);
  
  if (labels.length === 0) {
    return { 
      labels: ['尚無資料'], 
      datasets: [{ data: [1], backgroundColor: ['#E0E0E0'] }] 
    };
  }

  const bgColors = labels.map(label => colorMap[label] || '#3949AB');

  return {
    labels: labels,
    datasets: [{
      data: labels.map(l => counts[l]),
      backgroundColor: bgColors,
      hoverOffset: 4
    }]
  };
});


const deniedReasonChartData = computed(() => {
  const counts = {};
  
  // 1. 取得所有「目前狀態」為「不考慮」的名單 (基準點與狀況總計一致)
  const deniedLeads = allLeads.value.filter(l => l.status === '不考慮');
  
  // 2. 預處理日誌：將日誌按 leadId 索引，取出每個客戶最新的不考慮原因
  const latestLogMap = {};
  allProjectLogs.value.forEach(log => {
    if (log.status === '不考慮' && log.leadId) {
      const logDate = log.createdAt?.toDate?.() || new Date(0);
      if (!latestLogMap[log.leadId] || logDate > latestLogMap[log.leadId].date) {
        latestLogMap[log.leadId] = { reason: log.reason, date: logDate };
      }
    }
  });

  deniedLeads.forEach(lead => {
    // 優先權：名單主表欄位 > 最新日誌原因 > 未註明原因
    const reason = lead.reason || latestLogMap[lead.id]?.reason || '未註明原因';
    counts[reason] = (counts[reason] || 0) + 1;
  });

  const labels = Object.keys(counts);
  if (labels.length === 0) {
    return { labels: ['無原因資料'], datasets: [{ data: [1], backgroundColor: ['#EEEEEE'] }] };
  }

  return {
    labels: labels,
    datasets: [{
      data: labels.map(l => counts[l]),
      backgroundColor: ['#E91E63', '#9C27B0', '#673AB7', '#3F51B5', '#009688', '#FF9800', '#795548']
    }]
  };
});

// ✅ 優化後的計算屬性：結合資料庫現有量與本次分配量
// 將時間戳格式化為 YYYY-MM-DD HH:MM
const formatYMDHM = (ms) => {
  if (!ms) return null;
  const d = new Date(ms);
  if (isNaN(d.getTime())) return null;
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

// ✅ [新增] 取得本週／上週 (週一～週日，台灣時區) 的日期字串範圍與本月月份字串，
//           供「本週 / 上週 / 本月分配數量」統計
const currentWeekRange = () => {
  const todayStr = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }); // YYYY-MM-DD
  const d = new Date(todayStr); // 解析為 UTC 午夜，僅用於推算星期與加減天數
  const mondayOffset = (d.getUTCDay() + 6) % 7; // 週一=0 ... 週日=6
  const start = new Date(d);
  start.setUTCDate(d.getUTCDate() - mondayOffset);
  const end = new Date(start);
  end.setUTCDate(start.getUTCDate() + 6);
  // 上週 = 本週往前推 7 天的週一～週日
  const prevStart = new Date(start);
  prevStart.setUTCDate(start.getUTCDate() - 7);
  const prevEnd = new Date(start);
  prevEnd.setUTCDate(start.getUTCDate() - 1);
  const fmt = (x) => x.toISOString().split('T')[0];
  return {
    startStr: fmt(start),
    endStr: fmt(end),
    prevStartStr: fmt(prevStart),
    prevEndStr: fmt(prevEnd),
    monthStr: todayStr.slice(0, 7) // YYYY-MM，本月分配數量以此前綴比對
  };
};

const salesStaffWithCounts = computed(() => {
  const { startStr, endStr, prevStartStr, prevEndStr, monthStr } = currentWeekRange();
  return salesStaff.value.map(staff => {
    // A. 統計資料庫中已有的名單數量
    const dbLeads = allLeads.value.filter(l => l.assignedTo === staff.id);
    const dbCount = dbLeads.length;

    // B. 即時統計本次預覽表格中已選擇該銷售人員的數量
    const previewCount = previewLeads.value.filter(l => l.assignedTo === staff.id).length;

    // 總計 = 現有 + 預計
    const totalCount = dbCount + previewCount;

    // C. 取得該銷售名下所有名單中「最後一次被分配」的時間，並統計本週／上週／本月分配數
    let lastAssignedMs = 0;
    let weekDbCount = 0;
    let lastWeekDbCount = 0;
    let monthDbCount = 0;
    dbLeads.forEach(l => {
      const ms = l.assignedAt?.toMillis ? l.assignedAt.toMillis()
               : (l.assignedAt?.toDate ? l.assignedAt.toDate().getTime() : 0);
      if (ms > lastAssignedMs) lastAssignedMs = ms;
      if (ms) {
        const dateStr = new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });
        if (dateStr >= startStr && dateStr <= endStr) weekDbCount++;
        else if (dateStr >= prevStartStr && dateStr <= prevEndStr) lastWeekDbCount++;
        if (dateStr.startsWith(monthStr)) monthDbCount++;
      }
    });
    const lastAssignedText = lastAssignedMs ? formatYMDHM(lastAssignedMs) : '尚未分配';

    // 本週分配 = 資料庫中本週已分配 + 本次預覽已選擇 (即將於本週分配)
    const weekCount = weekDbCount + previewCount;
    // 上週分配為已成定局的歷史數字，不含本次預覽
    const lastWeekCount = lastWeekDbCount;
    // 本月分配 = 資料庫中本月已分配 + 本次預覽已選擇 (即將於本月分配)
    const monthCount = monthDbCount + previewCount;

    return {
      ...staff,
      totalCount,
      weekCount,
      lastWeekCount,
      monthCount,
      lastAssignedMs,
      lastAssignedText,
      // 精簡顯示格式 (下拉選單改用自訂 slot 呈現完整資訊)
      displayName: `${staff.name}（共 ${totalCount}．本週 ${weekCount}．本月 ${monthCount}）`
    };
  }).sort((a, b) => {
    // 🚩 排序邏輯：被分配的時間最早的排最前面
    //（尚未分配者 lastAssignedMs = 0，視為最久未分配，最優先）
    if (a.lastAssignedMs !== b.lastAssignedMs) {
      return a.lastAssignedMs - b.lastAssignedMs;
    }
    // 時間相同時，再以數量少到多作為次要排序
    return a.totalCount - b.totalCount;
  });
});




// ✅ [新增] 將 Firestore Timestamp / 日期字串轉為毫秒，供表格排序使用（無值排最舊）
const toLeadMillis = (ts) => {
  if (!ts) return 0;
  if (ts.toMillis) return ts.toMillis();
  const d = new Date(ts);
  return isNaN(d.getTime()) ? 0 : d.getTime();
};

// 1. 更新表格欄位定義 (新增 來源、預算、填表日期)
const statusHeaders = [
  { title: '狀態', key: 'status' },
  { title: '姓名', key: 'name' },
  { title: '最新回報', key: 'lastReport', sortable: false },
  { title: '電話', key: 'phone' },
  { title: '來源', key: 'source' },
  { title: '預算', key: 'budget' },
  { title: '填表日期', key: 'date' },
  { title: '指派給', key: 'assignedName' },
  { title: '指派時間', key: 'assignedAt' },
  // ✅ [新增] 最後回報時間：以 sortRaw 轉毫秒排序（Timestamp 物件無法直接比較）
  {
    title: '最後回報時間',
    key: 'lastReportedAt',
    sortRaw: (a, b) => toLeadMillis(a.lastReportedAt) - toLeadMillis(b.lastReportedAt)
  },
  { title: '預約紀錄', key: 'reservationCount' }, // ✅ [優化] 使用 reservationCount 欄位支援排序
  { title: '不考慮原因', key: 'reason' },
  { title: '備註', key: 'note' },
  { title: '動作', key: 'actions', sortable: false }
];


// 1. 新增搜尋與過濾的響應式變數
const namePhoneSearch = ref('');
const statusSearch = ref([]);
const assignedSearch = ref([]);
// 2. 新增搜尋變數
const sourceSearch = ref([]);
const budgetSearch = ref([]);
const startDate = ref(null);
const endDate = ref(null);
const dateSearch = ref([]);
const assignedStartDate = ref(null);
const assignedEndDate = ref(null);

// 3. 自動從資料中提取現有的過濾選項 (確保勾選清單準確)
const sourceOptions = computed(() => {
  const sources = allLeads.value.map(l => {
    const raw = (l.source || '未註明').trim();

    
    
    // 🚩 若包含官網，統一回傳目前的動態名稱
    if (raw.includes('官網')) return `${projectName.value}官網`;
    
    const upper = raw.toUpperCase();
    if (upper === 'FB' || raw.includes('臉書')) return 'FB';
    if (upper === 'IG' || raw.includes('Instagram')) return 'IG';
    if (upper === 'LINE') return 'LINE';
    
    return raw;
  });
  // 使用 Set 去除重複項
  return [...new Set(sources)];
});



const budgetOptions = computed(() => [...new Set(allLeads.value.map(l => l.budget || '未填寫'))]);


// 4. 更新過濾邏輯
const filteredLeads = computed(() => {
  let list = allLeads.value;

  // 1. 權限過濾：判斷是管理端還是銷售個人端
  if (!(isReceptionist.value || isAdmin.value)) {
    if (!userUid.value) return []; 
    list = list.filter(l => l.assignedTo === userUid.value);
  }

  // 2. 關鍵字搜尋：支援姓名與電話模糊比對
if (namePhoneSearch.value) {
  const s = namePhoneSearch.value.toLowerCase();
  list = list.filter(l => 
    (l.name && l.name.toLowerCase().includes(s)) || 
    (l.phone && l.phone.includes(s)) ||
    // ✅ 新增：支援搜尋銷售人員姓名
    (l.assignedName && l.assignedName.toLowerCase().includes(s)) ||
    // ✅ 新增：支援搜尋狀態 (如：已約、未接)
    ((l.status || '未處理').toLowerCase().includes(s)) ||
    // ✅ 新增：支援搜尋不考慮原因
    (l.reason && l.reason.toLowerCase().includes(s)) ||
    // ✅ 新增：支援搜尋備註內容
    (l.note && l.note.toLowerCase().includes(s))||
    (l.source && l.source.toLowerCase().includes(s)) // 新增：支援搜尋來源管道
  );
}

  // 3. 狀態勾選過濾
  if (statusSearch.value.length > 0) {
    list = list.filter(l => statusSearch.value.includes(l.status || '未處理'));
  }

  // 4. 指派人員過濾
  if (assignedSearch.value && assignedSearch.value.length > 0) {
    list = list.filter(l => assignedSearch.value.includes(l.assignedTo));
  }

  // 🚩 5. 來源管道過濾 (關鍵優化：支援新舊名稱合併)
  if (sourceSearch.value.length > 0) {
    list = list.filter(l => {
      const raw = (l.source || '未註明').trim();
      
      // 將資料庫原始資料進行「即時標準化」
      let normalized = raw;
      if (raw.includes('官網')) {
        normalized = `${projectName.value}官網`; // 統一轉化為當前專案官網名稱
      } else {
        const upper = raw.toUpperCase();
        if (upper === 'FB' || raw.includes('臉書')) normalized = 'FB';
        else if (upper === 'IG' || raw.includes('Instagram')) normalized = 'IG';
        else if (upper === 'LINE') normalized = 'LINE';
      }

      // 判斷標準化後的結果是否在用戶勾選的篩選清單中
      return sourceSearch.value.includes(normalized);
    });
  }

  // 6. 購屋預算過濾
  if (budgetSearch.value.length > 0) {
    list = list.filter(l => budgetSearch.value.includes(l.budget || '未填寫'));
  }

  // 7. 填表日期範圍過濾
  //    ✅ 先用 formatLeadDate 將任意格式（含「2026年6月11日 下午9:46」）正規化為
  //       yyyy/mm/dd 再比較，避免中文格式與 yyyy/mm/dd 字串比對錯誤
  if (startDate.value) {
    const sDate = startDate.value.replace(/-/g, '/');
    list = list.filter(l => {
      const d = formatLeadDate(l.date);
      return /^\d{4}\/\d{2}\/\d{2}$/.test(d) && d >= sDate;
    });
  }

  if (endDate.value) {
    const eDate = endDate.value.replace(/-/g, '/');
    list = list.filter(l => {
      const d = formatLeadDate(l.date);
      return /^\d{4}\/\d{2}\/\d{2}$/.test(d) && d <= eDate;
    });
  }

  // 8. 不考慮原因過濾
  if (reasonSearch.value.length > 0) {
    list = list.filter(l => reasonSearch.value.includes(l.reason || '未註明'));
  }

  // 9. 指派時間範圍過濾
  if (assignedStartDate.value) {
    const sMs = new Date(assignedStartDate.value + 'T00:00:00').getTime();
    list = list.filter(l => {
      const ts = l.assignedAt?.toMillis ? l.assignedAt.toMillis() : 0;
      return ts >= sMs;
    });
  }
  if (assignedEndDate.value) {
    const eMs = new Date(assignedEndDate.value + 'T23:59:59.999').getTime();
    list = list.filter(l => {
      const ts = l.assignedAt?.toMillis ? l.assignedAt.toMillis() : 0;
      return ts > 0 && ts <= eMs;
    });
  }

  // ✅ 為每筆記錄添加預約計數欄位
  const enriched = list.map(item => ({
    ...item,
    reservationCount: getCustomerReservations(item.phone)?.length || 0
  }));

  // ✅ 預設排序：「未處理」優先，未處理之間按分配日期由舊到新
  const isUnprocessed = (l) => !l.status || l.status === '未處理';
  return enriched.sort((a, b) => {
    const au = isUnprocessed(a);
    const bu = isUnprocessed(b);
    if (au !== bu) return au ? -1 : 1;
    if (au) {
      const ta = a.assignedAt && a.assignedAt.toMillis ? a.assignedAt.toMillis() : 0;
      const tb = b.assignedAt && b.assignedAt.toMillis ? b.assignedAt.toMillis() : 0;
      return ta - tb;
    }
    return 0;
  });
});

// 篩選面板（MacFilterPopover）：生效中的條件數／標籤清單、單項移除與清除全部
// 欄位共用外觀（macOS 輸入框＋選單）
const macFieldProps = {
  variant: 'solo',
  flat: true,
  density: 'compact',
  hideDetails: true,
  class: 'mac-vfield',
  menuProps: { contentClass: 'mac-menu' },
};

const activeFilterCount = computed(() => {
  let n = 0;
  if (assignedSearch.value?.length) n++;
  if (statusSearch.value.length) n++;
  if (reasonSearch.value.length) n++;
  if (sourceSearch.value.length) n++;
  if (budgetSearch.value.length) n++;
  if (startDate.value || endDate.value) n++;
  if (assignedStartDate.value || assignedEndDate.value) n++;
  return n;
});

// 多選值摘要：最多列 2 項，其餘以 +N 表示，避免 chip 過長
const summarizeFilterValues = (arr, max = 2) => {
  if (arr.length <= max) return arr.join('、');
  return `${arr.slice(0, max).join('、')} +${arr.length - max}`;
};
const summarizeDateRange = (from, to) => {
  const f = from ? from.replace(/-/g, '/') : '';
  const t = to ? to.replace(/-/g, '/') : '';
  if (f && t) return `${f}～${t}`;
  if (f) return `${f} 起`;
  return `${t} 止`;
};

const activeFilterChips = computed(() => {
  const chips = [];
  if (assignedSearch.value?.length) {
    const names = assignedSearch.value.map(id => salesStaff.value.find(st => st.id === id)?.name || id);
    chips.push({ key: 'assigned', label: `人員：${summarizeFilterValues(names)}` });
  }
  if (statusSearch.value.length) chips.push({ key: 'status', label: `狀態：${summarizeFilterValues(statusSearch.value)}` });
  if (reasonSearch.value.length) chips.push({ key: 'reason', label: `原因：${summarizeFilterValues(reasonSearch.value)}` });
  if (sourceSearch.value.length) chips.push({ key: 'source', label: `來源：${summarizeFilterValues(sourceSearch.value)}` });
  if (budgetSearch.value.length) chips.push({ key: 'budget', label: `預算：${summarizeFilterValues(budgetSearch.value)}` });
  if (startDate.value || endDate.value) chips.push({ key: 'date', label: `填表：${summarizeDateRange(startDate.value, endDate.value)}` });
  if (assignedStartDate.value || assignedEndDate.value) chips.push({ key: 'assignedAt', label: `指派：${summarizeDateRange(assignedStartDate.value, assignedEndDate.value)}` });
  return chips;
});

const removeFilterChip = (key) => {
  switch (key) {
    case 'assigned': assignedSearch.value = []; break;
    case 'status': statusSearch.value = []; break;
    case 'reason': reasonSearch.value = []; break;
    case 'source': sourceSearch.value = []; break;
    case 'budget': budgetSearch.value = []; break;
    case 'date': startDate.value = null; endDate.value = null; break;
    case 'assignedAt': assignedStartDate.value = null; assignedEndDate.value = null; break;
  }
};

const clearAllFilters = () => {
  assignedSearch.value = [];
  statusSearch.value = [];
  reasonSearch.value = [];
  sourceSearch.value = [];
  budgetSearch.value = [];
  startDate.value = null;
  endDate.value = null;
  assignedStartDate.value = null;
  assignedEndDate.value = null;
};

// ✅ 效能優化：手機版分批渲染（一次 20 筆，按「載入更多」續載）
const MOBILE_PAGE_SIZE = 20;
const mobileVisibleCount = ref(MOBILE_PAGE_SIZE);
const mobileLeads = computed(() => filteredLeads.value.slice(0, mobileVisibleCount.value));

// 篩選條件變動時重置分批數量
watch(
  [namePhoneSearch, statusSearch, assignedSearch, sourceSearch, budgetSearch, reasonSearch, startDate, endDate, assignedStartDate, assignedEndDate],
  () => { mobileVisibleCount.value = MOBILE_PAGE_SIZE; }
);

const recycleHeaders = [
  { title: '客戶姓名', key: 'name' },
  { title: '電話', key: 'phone' },
  { title: '刪除人', key: 'deletedBy' },
  { title: '刪除時間', key: 'deletedAt' },
  { title: '操作', key: 'actions', sortable: false }
];

// --- 回收站邏輯 ---

const fetchDeletedLeads = () => {
  const q = query(
    collection(db, 'leads'),
    where('projectId', '==', props.projectId),
    where('isDeleted', '==', true),
    orderBy('deletedAt', 'desc')
  );

  const unsub = onSnapshot(q, (snap) => {
    deletedLeads.value = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  });
  snapshotUnsubs.push(unsub);
};

const restoreLead = async (item) => {
  try {
    uiStore.setLoading(true);
    await restoreTrashedLead(item.id, userStore.user?.name);
    showMsg('名單已還原', 'success');
  } catch (err) {
    showMsg('還原失敗：' + err.message, 'error');
  } finally {
    uiStore.setLoading(false);
  }
};

const permanentlyDeleteLead = (item) => {
  permDeleteTarget.value = item;
  permDeleteInputId.value = '';
  showPermDeleteDialog.value = true;
};

const copyPermDeleteId = async () => {
  const id = permDeleteTarget.value?.id;
  if (!id) return;
  try {
    await navigator.clipboard.writeText(id);
    showMsg('已複製文件 ID', 'success');
  } catch {
    showMsg('複製失敗，請手動複製', 'error');
  }
};

const confirmPermDelete = async () => {
  const item = permDeleteTarget.value;
  if (!item) return;
  if (permDeleteInputId.value.trim() !== item.id) {
    showMsg('輸入的文件 ID 不相符', 'error');
    return;
  }
  permDeleteLoading.value = true;
  try {
    await purgeLead(item.id);
    showMsg('已永久刪除名單', 'info');
    showPermDeleteDialog.value = false;
    permDeleteTarget.value = null;
    permDeleteInputId.value = '';
  } catch (err) {
    showMsg('刪除失敗：' + err.message, 'error');
  } finally {
    permDeleteLoading.value = false;
  }
};

// --- 核心方法 ---

const runCheck = async (phones) => {
  if (phones.length === 0) return;
  isCheckingDuplicates.value = true;
  try {
    const res = await checkLeadDuplicates(props.projectId, phones, crossProjectIds.value);
    duplicateResults.value = { ...duplicateResults.value, ...res.results };
  } catch (err) {
    console.error("查重 API 異常:", err);
  } finally {
    isCheckingDuplicates.value = false;
  }
};

const quickAssignInPreview = (lead, salesId, autoInfo = null) => {
  if (!salesId) return;
  lead.assignedTo = salesId;
  updateAssignedInfo(lead, salesId);
  lead.autoAssignInfo = autoInfo; // { source, salesName, basisLabel, basisDate } 或 null（手動）
};

// ✅ 自動指派來源標示（讓用戶一眼看出系統帶入的是名單銷售還是客資銷售）
const AUTO_SOURCE_META = {
  customer: { label: '客戶資料', color: 'text-orange-darken-3' },
  lead: { label: '聯絡名單', color: 'text-blue-grey-darken-2' },
  reservation: { label: '賞屋預約', color: 'text-purple-darken-2' },
  crossLead: { label: '他案名單', color: 'text-indigo-darken-2' }
};

// ✅ 預約待現場裁決：該電話有 active 賞屋預約但預約未指定銷售
//    規則：鎖定不可指派、不寫入名單，執行分配時改 LINE 通知本建案櫃台，依現場專案人員指示處理
const getReservationPending = (phone) => duplicateResults.value[phone]?.data?.reservationPending || null;
const isReservationPending = (lead) => !!getReservationPending(lead?.phone);

// 鎖定：清空任何已帶入／手動選擇的銷售
const lockPendingReservationLead = (lead) => {
  lead.assignedTo = '';
  lead.assignedName = '';
  lead.autoAssignInfo = null;
};

// ✅ 共用：依查重結果自動指派銷售
// 既有客資(vip)優先採用後端 autoAssign（比較「客資最近互動」vs「名單最後分配」較新的一筆）
const autoAssignByDuplicate = (lead) => {
  const res = duplicateResults.value[lead.phone];
  if (!res) return;

  // 預約未指定銷售 → 一律鎖定，不自動帶入任何來源的銷售
  if (res.data?.reservationPending) {
    lockPendingReservationLead(lead);
    return;
  }

  if (res.type === 'vip') {
    const auto = res.data?.autoAssign;
    if (auto?.salesId) {
      quickAssignInPreview(lead, auto.salesId, {
        source: auto.source,
        salesName: auto.salesName,
        basisLabel: auto.basisLabel,
        basisDate: auto.basisDate
      });
    } else if (res.data?.latestSalesPhone) {
      // 相容舊版後端（無 autoAssign 欄位）：沿用客資銷售
      quickAssignInPreview(lead, res.data.latestSalesPhone, {
        source: 'customer',
        salesName: res.data.latestSalesName,
        basisLabel: '客資最近互動',
        basisDate: res.data.date || ''
      });
    }
  } else if (res.type === 'lead' && res.data?.assignedTo) {
    quickAssignInPreview(lead, res.data.assignedTo, {
      source: 'lead',
      salesName: res.data.assignedName,
      basisLabel: '名單最後分配',
      basisDate: res.data.assignedAt || res.data.date || ''
    });
  } else if (res.type === 'reservation' && res.data?.assignedTo) {
    quickAssignInPreview(lead, res.data.assignedTo, {
      source: 'reservation',
      salesName: res.data.assignedName,
      basisLabel: '預約時間',
      basisDate: res.data.date || ''
    });
  }

  // 本案沒有可帶入的銷售：改用他案同電話名單最近一次分配的銷售（須在本案銷售名單內）
  if (!lead.assignedTo) {
    const hit = getCrossHits(lead.phone)
      .map(h => ({ projectId: h.projectId, data: h.type === 'lead' ? h.data : h.data?.leadDup }))
      .filter(h => h.data?.assignedTo && salesStaff.value.some(s => s.id === h.data.assignedTo && !s.disabled))
      .sort((a, b) => (b.data.assignedAtMillis || 0) - (a.data.assignedAtMillis || 0))[0];
    if (hit) {
      quickAssignInPreview(lead, hit.data.assignedTo, {
        source: 'crossLead',
        salesName: hit.data.assignedName,
        basisLabel: `${crossProjectName(hit.projectId)} 名單分配`,
        basisDate: hit.data.assignedAt || ''
      });
    }
  }
};

const updateAssignedInfo = (lead, salesId) => {
  const staff = salesStaff.value.find(s => s.id === salesId);
  lead.assignedName = staff ? staff.name : '';
};

const summaryCount = computed(() => {
  const counts = { vip: 0, lead: 0, reservation: 0, new: 0, internalDup: 0, unassigned: 0, purchased: 0, reservationPending: 0, crossHit: 0 };

  previewLeads.value.forEach(l => {
    if (getCrossHits(l.phone).length) counts.crossHit++;

    // 0. 預約未指定銷售（待現場裁決）：獨立計數，不計入待指派
    const res = duplicateResults.value[l.phone];
    if (res?.data?.reservationPending) {
      counts.reservationPending++;
      if (res.type === 'vip') counts.vip++;
      else if (res.type === 'lead') counts.lead++;
      else if (res.type === 'reservation') counts.reservation++;
      else if (res.type === 'purchased') counts.purchased++;
      if (internalDuplicateMap.value[l.phone]?.length > 1) counts.internalDup++;
      return;
    }

    // 1. 檢查查重狀態 (已有客資/重複名單/賞屋預約/全新/已購戶)
    if (res?.type === 'vip') {
      counts.vip++;
      if (res.data?.leadDup) counts.lead++; // 既有客資同時也重複名單，兩者都計
    }
    else if (res?.type === 'lead') counts.lead++;
    else if (res?.type === 'reservation') counts.reservation++;
    else if (res?.type === 'purchased') counts.purchased++;
    else counts.new++;

    // 2. 統計內部重複 (本次名單重複)
    if (internalDuplicateMap.value[l.phone]?.length > 1) {
      counts.internalDup++;
    }

    // 3. 統計尚未選擇銷售
    if (!l.assignedTo) {
      counts.unassigned++;
    }
  });
  return counts;
});

// ✅ 新增：計算預覽名單中內部電話重複的情況
const internalDuplicateMap = computed(() => {
  const map = {};
  previewLeads.value.forEach((lead, index) => {
    if (!lead.phone) return;
    const phone = lead.phone;
    if (!map[phone]) map[phone] = [];
    map[phone].push(index + 1); // 存入行號 (index + 1)
  });
  return map;
});

// 預覽列左側色條：預約待裁決 > 待指派 > 本次名單重複
const leadRowTone = (lead) => {
  if (isReservationPending(lead)) return 'pending';
  if (!lead.assignedTo) return 'unassigned';
  if (internalDuplicateMap.value[lead.phone]?.length > 1) return 'dup';
  return '';
};

const joinMeta = (...parts) => parts.filter(Boolean).join(' · ');

// 預覽列「查重結果」：本案各類命中整理成統一的標籤列 { key, tone, icon, label, meta, open }
const leadCheckItems = (lead) => {
  const phone = lead.phone;
  const items = [];
  if (internalDuplicateMap.value[phone]?.length > 1) {
    items.push({ key: 'internal', tone: 'yellow', icon: 'mdi-content-duplicate', label: '本次名單重複' });
  }
  if (lead.status) {
    const reason = lead.status === '不考慮' && lead.reason ? `（${lead.reason}）` : '';
    items.push({ key: 'history', tone: 'teal', icon: 'mdi-clipboard-text-outline', label: `歷史回報：${lead.status}${reason}` });
  }

  const res = duplicateResults.value[phone];
  if (!res) return items;
  const d = res.data || {};

  if (d.reservationPending) {
    const p = d.reservationPending;
    items.push({
      key: 'pending', tone: 'purple', icon: 'mdi-calendar-alert', label: '預約待現場裁決',
      meta: joinMeta(p.reservationTime || '預約時間未填', p.reservationType, p.note && `備註：${p.note}`)
    });
  }

  if (res.type === 'vip') {
    items.push({ key: 'vip', tone: 'orange', icon: 'mdi-crown-outline', label: '既有客資', meta: joinMeta(d.latestSalesName, d.date), open: () => openDetail(phone, res, 'vip') });
    if (d.leadDup) {
      items.push({ key: 'leadDup', tone: 'slate', icon: 'mdi-account-multiple-outline', label: '重複名單', meta: joinMeta(d.leadDup.assignedName, d.leadDup.assignedAt), open: () => openDetail(phone, { data: d.leadDup }, 'lead') });
    }
  } else if (res.type === 'lead') {
    items.push({ key: 'lead', tone: 'slate', icon: 'mdi-account-multiple-outline', label: '重複名單', meta: joinMeta(d.assignedName, d.date), open: () => openDetail(phone, res, 'lead') });
  } else if (res.type === 'reservation') {
    items.push({ key: 'reservation', tone: 'purple', icon: 'mdi-calendar-check-outline', label: '已有賞屋預約', meta: joinMeta(d.assignedName, d.date), open: () => openDetail(phone, res, 'reservation') });
  } else if (res.type === 'purchased') {
    items.push({ key: 'purchased', tone: 'green', icon: 'mdi-home-heart', label: '本案已購戶', meta: joinMeta(`${d.name || ''}（${d.unitId || '未知戶別'}）`, d.assignedName && `銷售 ${d.assignedName}`) });
  } else {
    items.push({ key: 'new', tone: 'green', icon: 'mdi-check-circle-outline', label: '全新名單' });
  }
  return items;
};

const assignedStaffStats = (lead) => lead.assignedTo ? salesStaffWithCounts.value.find(s => s.id === lead.assignedTo) : null;

const normalizePhone = (p) => {
  if (!p) return '';
  let clean = p.toString().replace(/[\s-()]/g, ''); // 移除符號
  
  // 處理國碼
  if (clean.startsWith('+886')) clean = '0' + clean.slice(4);
  else if (clean.startsWith('886')) clean = '0' + clean.slice(3);
  
  clean = clean.replace(/\D/g, ''); // 僅留數字
  
  // 🚩 [優化] 自動補 0：處理 Excel 數值化導致的開頭遺失 (如 912345678 補為 0912345678)
  if (clean.length === 9 && !clean.startsWith('0')) {
    clean = '0' + clean;
  }
  
  return clean;
};

const normalizeDate = (val) => {
  if (!val) return new Date().toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\//g, '/');

  let date;

  // 1. 處理 Excel 的數值型日期 (例如: 45659)
  if (typeof val === 'number') {
    date = new Date((val - 25569) * 86400 * 1000);
  } else {
    // 2. 處理字串格式 (如 2026-01-20 或 2026/1/2)
    const cleanStr = val.toString().trim().replace(/-/g, '/');
    date = new Date(cleanStr);
  }

  // 3. 檢查日期有效性，若無效則回傳今天
  if (isNaN(date.getTime())) {
    date = new Date();
  }

  // 4. 統一轉化為 YYYY/MM/DD 並補零
  const y = date.getFullYear();
  const m = (date.getMonth() + 1).toString().padStart(2, '0');
  const d = date.getDate().toString().padStart(2, '0');

  return `${y}/${m}/${d}`;
};

const normalizeSource = (s) => {
  if (!s) return '未註明';
  
  const raw = s.toString().trim();
  const upper = raw.toUpperCase();
  
  // 標準化常見管道名稱
  if (upper === 'FB' || raw.includes('臉書') || raw.includes('Facebook')) return 'FB';
  if (upper === 'IG' || raw.includes('Instagram')) return 'IG';
  if (upper === 'LINE') return 'LINE';
  if (raw.includes('591')) return '591平台';
  
  // ✓ [修改] 自動帶入當前建案名稱，例如：「富宇天賦官網」或「首馥官網」
  if (raw.includes('官網')) {
    return `${projectName.value}官網`;
  }
  
  return raw;
};

const parseLeadText = (text) => {
  let result = { 
    name: '', phone: '', date: '', source: '', budget: '', rawText: text, 
    assignedTo: null, assignedName: '', note: ''
  };
  const cleanText = text.trim();

  // 內部輔助函式：標準化日期為 yyyy/mm/dd
  const formatDate = (y, m, d) => `${y}/${m.toString().padStart(2, '0')}/${d.toString().padStart(2, '0')}`;

  // ✅ 內部輔助函式：用指定的範本規則解析文本
  const applyRule = (rule) => {
    try {
      const nameMatch = cleanText.match(new RegExp(rule.nameRegex, 'm'));
      const phoneMatch = cleanText.match(new RegExp(rule.phoneRegex, 'm'));
      
      if (nameMatch && phoneMatch) {
        result.name = nameMatch[1].trim();
        result.phone = normalizePhone(phoneMatch[1]);
        
        if (rule.sourceRegex) {
          if (!rule.sourceRegex.includes('(')) {
            result.source = rule.sourceRegex.trim();
          } else {
            const sourceMatch = cleanText.match(new RegExp(rule.sourceRegex, 'm'));
            if (sourceMatch) result.source = sourceMatch[1].trim();
          }
        }
        if (rule.budgetRegex) {
          if (!rule.budgetRegex.includes('(')) {
            result.budget = rule.budgetRegex.trim();
          } else {
            const budgetMatch = cleanText.match(new RegExp(rule.budgetRegex, 'm'));
            if (budgetMatch) result.budget = budgetMatch[1].trim();
          }
        }
        if (rule.noteRegex) {
          if (!rule.noteRegex.includes('(')) {
            result.note = rule.noteRegex.trim();
          } else {
            try {
              const noteMatches = [...cleanText.matchAll(new RegExp(rule.noteRegex, 'gm'))];
              if (noteMatches.length > 0) {
                if (noteMatches[0].length >= 3) {
                  result.note = noteMatches.map(m => `${m[1]}：${m[2].trim()}`).join('|');
                } else {
                  result.note = noteMatches.map(m => m[1].trim()).join('|');
                }
              }
            } catch (e) {
              console.warn('Invalid noteRegex:', rule.noteRegex);
            }
          }
        }
        if (rule.dateRegex) {
          if (!rule.dateRegex.includes('(')) {
            result.date = rule.dateRegex.trim();
          } else {
            const dateMatch = cleanText.match(new RegExp(rule.dateRegex, 'm'));
            if (dateMatch) {
              const d = dateMatch[1].trim().replace(/[-\.]/g, '/');
              result.date = d;
            }
          }
        }
        return true; // 解析成功
      }
    } catch (e) {
      console.warn('Skip invalid regex in rule:', rule.templateName, e);
    }
    return false; // 解析失敗
  };

  // 0. 根據範本策略進行解析
  if (selectedTemplateId.value !== 'auto') {
    // ✅ 用戶手動指定了特定範本，直接使用
    const selectedRule = customParsingRules.value.find(r => r.id === selectedTemplateId.value);
    if (selectedRule) {
      applyRule(selectedRule);
    }
  } else {
    // ✅ 自動偵測模式：先依關鍵字匹配範本
    const detectedRule = autoDetectTemplate(cleanText);
    if (detectedRule) {
      applyRule(detectedRule);
    } else {
      // 如果關鍵字沒匹配到，嘗試所有範本的 regex（向下相容）
      for (const rule of customParsingRules.value) {
        if (applyRule(rule)) {
          break;
        }
      }
    }
  }

  if (!result.name || !result.phone) {
    // 1. 解析 【新名單】 格式
    if (cleanText.includes('【新名單】')) {
      result.name = cleanText.match(/^姓名：(.*?)$/m)?.[1]?.trim() || '';
      result.phone = normalizePhone(cleanText.match(/^連絡電話：(.*?)$/m)?.[1]);
      result.source = cleanText.match(/^平台途徑：(.*?)$/m)?.[1]?.trim() || '廠商名單';
      
      // 擷取日期: 2025年12月29日
      const dateMatch = cleanText.match(/^日期：(\d{4})年(\d{1,2})月(\d{1,2})日/m);
      if (dateMatch) result.date = formatDate(dateMatch[1], dateMatch[2], dateMatch[3]);
    } 
  
  // 2. 解析 富宇首馥官網 格式 (包含多行內容)
  else if (cleanText.includes('官網 提交了「預約賞屋」')) {
    // 針對多行格式，擷取標籤下一行的內容
    result.name = cleanText.match(/姓名：\s*\n\s*([^\n\r]+)/)?.[1]?.trim() || '';
    result.phone = normalizePhone(cleanText.match(/電話：\s*\n\s*([^\n\r]+)/)?.[1]);
    result.source = `${projectName.value}官網`;
    
    // 擷取提交時間: 2025年12月29日
    const dateMatch = cleanText.match(/提交時間:\s*(\d{4})年(\d{1,2})月(\d{1,2})日/);
    if (dateMatch) result.date = formatDate(dateMatch[1], dateMatch[2], dateMatch[3]);

    // 擷取預算 (優先從多行欄位中擷取)
    const budgetMatch = cleanText.match(/購屋預算：\s*\n\s*([^\n\r]+)/);
    if (budgetMatch) result.budget = budgetMatch[1].trim();
  } 
  
  // 3. 解析 【591】 格式
  else if (cleanText.includes('【591】')) {
    result.name = cleanText.match(/^顧客姓名：(.*?)$/m)?.[1]?.trim() || '';
    result.phone = normalizePhone(cleanText.match(/^行動電話：(.*?)$/m)?.[1]);
    result.source = '591平台';
    
    // 擷取提交時間: 2025/12/27
    const dateMatch = cleanText.match(/提交時間：(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
    if (dateMatch) result.date = formatDate(dateMatch[1], dateMatch[2], dateMatch[3]);
  }
}

  // 通用邏輯：若特定格式未抓到預算，則嘗試從全文本搜尋「xx萬」關鍵字
  if (!result.budget) {
    const budgetMatch = cleanText.match(/(\d+[-~、\d]*萬[以上下]*)/);
    if (budgetMatch) result.budget = budgetMatch[1];
  }

  // 🚩 在 return 之前加入「來源標準化」邏輯
  if (result.source) {
    const s = result.source.trim();
    const upper = s.toUpperCase();
    
    if (upper === 'FB') result.source = 'FB';
    else if (upper === 'IG') result.source = 'IG';
    else if (upper === 'LINE') result.source = 'LINE';
    // 如果有其他需要統一的來源，可以在此繼續添加
  }

  
result.source = normalizeSource(result.source);
  
  return result;
};

// ✅ 新增：手動輸入的響應式變數 (預設帶入台灣今日日期)
const today = new Date().toISOString().split('T')[0];
const manualInputs = ref([{ 
  name: '', 
  phone: '', 
  source: '', // ✅ 取消預設字串
  budget: '', 
  date: today, 
  note: '' 
}]);

const addManualRow = () => {
  manualInputs.value.push({ 
    name: '', 
    phone: '', 
    source: '', // ✅ 保持乾淨
    budget: '', 
    date: today, 
    note: '' 
  });
};

const handleParsing = async () => {
  resetExcelImportState(); // ✅ 文本/手動模式走原有流程，清除 EXCEL V2 狀態
  sendLineNotify.value = true; // ✅ 文本/手動模式恢復預設發送通知（EXCEL 模式會設為關閉）
  let leads = [];

  if (uploadMode.value === 'text') {
    leads = uploadInputs.value
      .filter(txt => txt && txt.trim() !== '')
      .map(txt => parseLeadText(txt));
  } else if (uploadMode.value === 'manual') {
    // 🚩 處理手動輸入資料
    leads = manualInputs.value
      .filter(item => item.name || item.phone)
      .map(item => ({
        ...item,
       source: item.source.trim() || "手動輸入", 
        phone: normalizePhone(item.phone),
        date: item.date.replace(/-/g, '/'),
        rawText: '手動輸入模式' 
      }));
  }

  if (leads.length === 0) {
    showMsg('請先輸入名單資料', 'warning');
    return;
  }

  const crossIds = await pickCrossProjects();
  if (crossIds === null) return;
  crossProjectIds.value = crossIds;

  previewLeads.value = leads;
  uploadStep.value = 2;
  await runCheck(leads.map(l => l.phone).filter(p => p));

  // --- 查重後自動指派銷售人員（含來源標示） ---
  previewLeads.value.forEach(lead => autoAssignByDuplicate(lead));
};

const isImporting = ref(false);

// ✅ 預約待裁決名單：不寫入，改通知櫃台（items 帶預約時間/類型/備註）
//    先以 buildPendingReservationItems 快照（對話框關閉後查重結果會清空），再送通知
const buildPendingReservationItems = (pendingLeads) => pendingLeads.map(l => {
  const p = getReservationPending(l.phone) || {};
  return {
    name: l.name || p.name || '',
    phone: l.phone || '',
    reservationTime: p.reservationTime || '',
    reservationType: p.reservationType || '',
    note: p.note || '',
    source: normalizeSource(l.source) || ''
  };
});

const notifyPendingReservationLeads = async (items) => {
  if (!items?.length) return;
  try {
    const res = await notifyPendingReservationLeadsAPI({
      projectId: props.projectId,
      operator: userStore.user?.name || '櫃檯人員',
      items
    });
    if (res?.skipped === 'no-counter') {
      showMsg(`⚠️ ${items.length} 筆預約待裁決名單未分配，但本建案沒有已綁定 LINE 的櫃台人員，請自行轉知現場`, 'warning');
    } else if (res?.skipped === 'trial') {
      showMsg(`${items.length} 筆預約待裁決名單未分配（測試建案不發送 LINE）`, 'info');
    } else {
      showMsg(`📅 ${items.length} 筆預約待裁決名單未分配，已 LINE 通知櫃台 ${res?.notified || 0} 人`, 'info');
    }
  } catch (err) {
    console.error('通知櫃台失敗:', err);
    showMsg(`⚠️ ${items.length} 筆預約待裁決名單未分配，但 LINE 通知櫃台失敗：${err.message}`, 'warning');
  }
};

// ✅ 共用：整理預覽名單（標準化來源＋依查重結果產生 statusText）
//    預設排除「預約待現場裁決」的列（不寫入名單）
const buildLeadsWithStatus = (list = previewLeads.value.filter(l => !isReservationPending(l))) => {
  return list.map(l => {
    // 🚩 強制標準化來源 (處理預覽中手動修改後的格式不一問題，統一走 normalizeSource)
    const normalizedSource = normalizeSource(l.source);

    const res = duplicateResults.value[l.phone];
    let statusText = "✨ 全新名單";

    if (res?.type === 'vip') {
      const salesName = res.data?.latestSalesName || '未知';
      statusText = `🚩 既有客資 (來客: ${res.data?.name || '無名'} / 銷售: ${salesName})`;
      if (res.data?.leadDup) {
        statusText += ` ＋ ⚠️ 重複名單 (共 ${res.data.leadDup.count || 0} 筆 / 銷售: ${res.data.leadDup.assignedName || '未指派'})`;
      }
    } else if (res?.type === 'purchased') {
      const salesName = res.data?.assignedName || '未知';
      statusText = `🏡 本案已購戶 (銷售: ${salesName} | 戶別: ${res.data?.unitId || '未知'})`;
    } else if (res?.type === 'reservation') {
      const salesName = res.data?.assignedName || '不指定';
      statusText = `📅 已有賞屋預約 (業務: ${salesName} | 預約時間: ${res.data?.date || '--'})`;
    } else if (res?.type === 'lead') {
      statusText = `⚠️ 重複名單 (共 ${res.data?.count || 0} 筆)`;
    }

    const crossHits = getCrossHits(l.phone);
    if (crossHits.length) {
      statusText += ` ＋ 🔁 他案：${crossHits.map(crossHitText).join('、')}`;
    }

    return {
      ...l,
      source: normalizedSource,
      statusText,
      note: l.note || "", // ✅ 確保傳出備註
      rawText: l.rawText || "未註明來源"
    };
  });
};

// 執行按鈕文字：待指派 > 分配 N 筆（＋通知櫃台 M 筆）
const executeButtonLabel = computed(() => {
  if (summaryCount.value.unassigned > 0) return `尚未處理 (待指派 ${summaryCount.value.unassigned}筆)`;
  const pending = summaryCount.value.reservationPending;
  const importable = previewLeads.value.length - pending + pendingOverwrites.value.length;
  if (importable === 0 && pending > 0) return `不分配，僅通知櫃台 (${pending}筆)`;
  return pending > 0
    ? `確認無誤並執行分配 (${importable}筆) ＋ 通知櫃台 (${pending}筆)`
    : `確認無誤並執行分配 (${importable}筆)`;
});

const executeBatchImportAndAssign = async () => {
  // ⚠️ 檢查是否有尚未選擇銷售的名單（預約待裁決者除外），若有則提醒用戶並中止分配流程
  const unassignedLeads = previewLeads.value.filter(l => !l.assignedTo && !isReservationPending(l));
  if (unassignedLeads.length > 0) {
    applySorting(); // 將未指派的名單排到最前面，方便用戶快速找到
    showMsg(`⚠️ 尚有 ${unassignedLeads.length} 筆名單未選擇銷售，請先完成指派再執行分配`, 'warning');
    return;
  }

  // ✅ EXCEL 模式改走 V2 後端（批次寫入、逐筆結果、彙總通知）
  if (excelImportActive.value) {
    return executeExcelImportV2();
  }

  const pendingItems = buildPendingReservationItems(previewLeads.value.filter(l => isReservationPending(l)));

  try {
    // ✓ [打勾] 修正：手動開啟按鈕的 loading 狀態，解決看不到 LOADING 的問題
    isImporting.value = true;
    uiStore.setLoading(true);

    const leadsWithStatus = buildLeadsWithStatus();

    if (leadsWithStatus.length > 0) {
      const res = await batchImportAndAssignLeadsAPI({
        projectId: props.projectId,
        leads: leadsWithStatus,
        operator: userStore.user?.name || "櫃檯人員",
        sendLineNotify: sendLineNotify.value // ✅ 傳入 LINE 通知開關
      });

      if (res.status !== 'success') {
        throw new Error(res.message);
      }
      showMsg(`成功匯入並指派 ${leadsWithStatus.length} 筆名單`, 'success');
    }

    // 預約待裁決名單：不寫入，通知櫃台（失敗不影響已完成的分配）
    await notifyPendingReservationLeads(pendingItems);
    closeUploadDialog();
  } catch (err) {
    // 這裡會捕捉到之前的 "salesName is not defined" 錯誤
    showMsg('執行失敗：' + err.message, 'error');
  } finally {
    // ✓ [打勾] 確保在最後關閉所有載入狀態
    isImporting.value = false;
    uiStore.setLoading(false);
  }
};

// ✅ EXCEL 匯入 V2：分批上傳（200 筆/批）＋進度顯示＋結果報告
const IMPORT_CHUNK_SIZE = 200;

// 只送後端需要的欄位（過濾 _ 開頭的驗證中繼欄位與 UI 專用欄位）
const toImportPayloadRow = (l) => ({
  name: l.name || '',
  phone: l.phone || '',
  source: l.source || '',
  budget: l.budget || '',
  date: l.date || '',
  note: l.note || '',
  statusText: l.statusText || '',
  rawText: 'EXCEL匯入',
  assignedTo: l.assignedTo || null,
  assignedName: l.assignedName || '',
  status: l.status || '',
  reason: l.reason || '',
  lastReportedAt: l.lastReportedAt || ''
});

// 覆蓋列只送 Excel 實際有填的欄位，未填欄位保留既有資料（後端以欄位存在與否判斷）
const toOverwritePayloadRow = (inc, overwriteLeadId, overwriteAssigned) => {
  const row = toImportPayloadRow(inc);
  if (!inc._hasSource) row.source = '';
  if (!inc._hasBudget) row.budget = '';
  if (!inc._hasDate) row.date = '';
  if (!inc._hasNote) row.note = '';
  return {
    ...row,
    duplicateAction: 'overwrite',
    overwriteLeadId,
    overwriteAssigned
  };
};

// 預覽模式：組合預覽名單（新增）＋待覆蓋名單後送共用上傳流程
const executeExcelImportV2 = async () => {
  const pendingItems = buildPendingReservationItems(previewLeads.value.filter(l => isReservationPending(l)));
  const createRows = buildLeadsWithStatus().map(l => ({
    ...toImportPayloadRow(l),
    duplicateAction: 'create'
  }));
  const overwriteRows = pendingOverwrites.value.map(o =>
    toOverwritePayloadRow(o.incoming, o.overwriteLeadId, o.overwriteAssigned)
  );
  const allRows = [...createRows, ...overwriteRows];

  // 全部都是預約待裁決：不匯入，只通知櫃台
  if (allRows.length === 0 && pendingItems.length > 0) {
    isImporting.value = true;
    try {
      await notifyPendingReservationLeads(pendingItems);
    } finally {
      isImporting.value = false;
    }
    closeUploadDialog();
    return;
  }

  await runImportV2(allRows, excelSkippedCount.value);
  // 匯入完成後再通知櫃台（不影響匯入結果報告）
  await notifyPendingReservationLeads(pendingItems);
};

// ✅ 共用上傳流程：分批呼叫 V2 後端（進度、冪等重試、終場通知、結果報告）
const runImportV2 = async (allRows, initialSkippedCount) => {
  if (allRows.length === 0) {
    showMsg('沒有可匯入的資料', 'warning');
    return;
  }

  // 冪等 Session ID：後端據此辨識重試的 chunk，避免重複建立名單
  const importSessionId = `imp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const wantNotify = sendLineNotify.value;

  isImporting.value = true;
  importProgress.active = true;
  importProgress.current = 0;
  importProgress.total = allRows.length;

  const agg = { created: 0, overwritten: 0, skipped: initialSkippedCount || 0, failed: 0 };
  const failedRows = [];
  const perSalesCreated = {}; // assignedTo -> { name, count }（供終場 LINE 彙總通知）

  try {
    for (let i = 0; i < allRows.length; i += IMPORT_CHUNK_SIZE) {
      const chunk = allRows.slice(i, i + IMPORT_CHUNK_SIZE);
      let res = null;
      let lastErr = null;

      // 單批失敗自動重試 1 次（後端有冪等保護，重試不會重複建立）
      for (let attempt = 0; attempt < 2 && !res; attempt++) {
        try {
          res = await batchImportLeadsV2API({
            projectId: props.projectId,
            operator: userStore.user?.name || '櫃檯人員',
            operatorKey: userUid.value,
            sendLineNotify: false, // 通知統一在最後一次呼叫發送
            chunkIndex: Math.floor(i / IMPORT_CHUNK_SIZE),
            importSessionId,
            leads: chunk
          });
        } catch (e) {
          lastErr = e;
          res = null;
        }
      }

      if (!res) {
        // 本批失敗：本批＋後續未送出的列全部記為失敗，中止流程（已成功批次不回滾）
        chunk.forEach(row => failedRows.push({ row, error: '上傳失敗：' + (lastErr?.message || '未知錯誤') }));
        agg.failed += chunk.length;
        allRows.slice(i + IMPORT_CHUNK_SIZE).forEach(row => failedRows.push({ row, error: '未執行（前一批次失敗，已中止）' }));
        agg.failed += Math.max(0, allRows.length - (i + chunk.length));
        break;
      }

      (res.results || []).forEach((r, j) => {
        if (!r) return;
        const srcRow = chunk[typeof r.index === 'number' ? r.index : j] || {};
        if (r.action === 'created') {
          agg.created++;
          if (srcRow.assignedTo) {
            if (!perSalesCreated[srcRow.assignedTo]) {
              perSalesCreated[srcRow.assignedTo] = { name: srcRow.assignedName || srcRow.assignedTo, count: 0 };
            }
            perSalesCreated[srcRow.assignedTo].count++;
          }
        } else if (r.action === 'overwritten') agg.overwritten++;
        else if (r.action === 'skipped') agg.skipped++;
        else {
          agg.failed++;
          failedRows.push({ row: srcRow, error: r.error || '未知錯誤' });
        }
      });

      importProgress.current = Math.min(i + chunk.length, allRows.length);
    }

    // 終場 LINE 彙總通知（一場匯入僅一輪：每位業務一則＋主管/管理員一則總結）
    if (wantNotify && agg.created > 0) {
      try {
        await batchImportLeadsV2API({
          projectId: props.projectId,
          operator: userStore.user?.name || '櫃檯人員',
          operatorKey: userUid.value,
          sendLineNotify: true,
          chunkIndex: -1,
          leads: [],
          notifyStats: {
            perSales: perSalesCreated,
            created: agg.created,
            overwritten: agg.overwritten,
            skipped: agg.skipped
          }
        });
      } catch (notifyErr) {
        console.warn('LINE 彙總通知發送失敗（不影響匯入結果）:', notifyErr);
        showMsg('名單已匯入完成，但 LINE 通知發送失敗', 'warning');
      }
    }
  } finally {
    importProgress.active = false;
    isImporting.value = false;
  }

  // 結果報告
  importReport.created = agg.created;
  importReport.overwritten = agg.overwritten;
  importReport.skipped = agg.skipped;
  importReport.failed = agg.failed;
  importReport.failedRows = failedRows;
  importReport.show = true;

  closeUploadDialog();
};

// ✅ 下載匯入失敗明細（供修正後重新上傳）
const downloadImportFailedRows = () => {
  try {
    const rows = importReport.failedRows.map(f => ({
      '客戶姓名': f.row.name || '',
      '聯絡電話': f.row.phone || '',
      '來源管道': f.row.source || '',
      '購屋預算': f.row.budget || '',
      '填表日期': f.row.date || '',
      '指派銷售': f.row.assignedName || '',
      '備註': f.row.note || '',
      '名單狀態': f.row.status || '',
      '不考慮原因': f.row.reason || '',
      '最後回報時間': f.row.lastReportedAt || '',
      '失敗原因': f.error || ''
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, '匯入失敗明細');
    XLSX.writeFile(wb, `${projectName.value}_名單匯入失敗明細_${taipeiDateTag()}.xlsx`);
  } catch (err) {
    showMsg('下載失敗明細出錯：' + err.message, 'error');
  }
};

const closeUploadDialog = () => {
  showUploadDialog.value = false;
  uploadStep.value = 1;
  uploadMode.value = 'text'; // 重置為文本模式
  uploadInputs.value = [''];
  previewLeads.value = [];
  excelFile.value = null;
  sendLineNotify.value = true; // ✅ 重置 LINE 通知開關
  selectedTemplateId.value = 'auto'; // ✅ 重置範本選擇
  crossProjectIds.value = [];
  resetExcelImportState(); // ✅ 重置 EXCEL V2 匯入狀態
  // ✅ 清空所有偵測結果
  Object.keys(detectedTemplateInfoMap).forEach(k => delete detectedTemplateInfoMap[k]);
};

// ✅ 效能優化：立即開啟 Dialog，日誌由 LeadReportDialog 子元件非同步載入
// 最新回報（lead.lastReport）：談話紀錄空白時改顯示原因
const lastReportText = (r) => r?.note?.trim() || r?.reason || '-';
const openLastReport = (item) => {
  lastReportLead.value = item;
  showLastReportDialog.value = true;
};

const openReport = (item) => {
  currentLead.value = item;
  showReportDialog.value = true;

  // 檢查專案設定 (若 options 為空則重新讀取)：改為非阻塞背景補載
  if (statusOptions.value.length <= 4) {
    getDoc(doc(db, 'projectSettings', props.projectId)).then(setSnap => {
      if (setSnap.exists()) {
        statusOptions.value = setSnap.data().statusOptions || statusOptions.value;
        reasonOptions.value = setSnap.data().reasonOptions || reasonOptions.value;
        statusColors.value = setSnap.data().statusColors || {};
      }
    }).catch(err => console.error('載入專案設定失敗', err));
  }
};

const handleSoftDelete = (item) => {
  softDeleteTarget.value = item;
  softDeleteInputId.value = '';
  showSoftDeleteDialog.value = true;
};

const copySoftDeleteId = async () => {
  const id = softDeleteTarget.value?.id;
  if (!id) return;
  try {
    await navigator.clipboard.writeText(id);
    showMsg('已複製文件 ID', 'success');
  } catch {
    showMsg('複製失敗，請手動複製', 'error');
  }
};

const confirmSoftDelete = async () => {
  const item = softDeleteTarget.value;
  if (!item) return;
  if (softDeleteInputId.value.trim() !== item.id) {
    showMsg('輸入的文件 ID 不相符', 'error');
    return;
  }
  softDeleteLoading.value = true;
  try {
    await trashLead(item.id, userStore.user?.name);
    showMsg('已移至回收站', 'info');
    showSoftDeleteDialog.value = false;
    softDeleteTarget.value = null;
    softDeleteInputId.value = '';
  } catch (err) {
    showMsg('操作失敗', 'error');
  } finally {
    softDeleteLoading.value = false;
  }
};

// 🎨 狀態顏色：自訂（櫃台設定）> 預設色表 > indigo；空狀態視為「未處理」
const getStatusColor = (s) => resolveLeadStatusColor(s, statusColors.value);

// 🎨 名單卡片／表格列依狀態套淡色底 + 左側色條（CSS 變數 --lead-status-color）
const leadStatusStyle = (status, bgAlpha) => buildLeadStatusStyle(status, statusColors.value, { bgAlpha });

// ✅ 桌面 v-data-table：每列依狀態上色；未處理另加 lead-row-unprocessed 強調
// 狀態標籤／手機清單列配色（沿用櫃台自訂的狀態色）
const isUnprocessedLead = (item) => !item.status || item.status === '未處理';
const statusTagStyle = (status) => {
  const color = getStatusColor(status);
  return { '--mac-tag-color': color, '--mac-tag-bg': hexToRgba(color, 0.14) };
};
const leadListRowStyle = (status) => {
  const color = getStatusColor(status);
  return { '--mac-row-accent': color, '--mac-row-bg': hexToRgba(color, 0.05) };
};

const leadRowProps = ({ item }) => {
  const unprocessed = !item.status || item.status === '未處理';
  return {
    class: ['lead-row-status', unprocessed ? 'lead-row-unprocessed' : ''],
    style: leadStatusStyle(item.status, 0.07),
  };
};

// ✅ 效能優化：以電話為 key 預建索引 (computed 快取)，
// 原本每次渲染每張卡片都對全部預約 filter + sort，改為 O(1) 查表
// 已過的預約也列入（否則「已約賞屋」的名單在預約日過後會顯示無預約）；排序：未到的由近到遠在前，已過的由新到舊在後
const reservationsByPhone = computed(() => {
  const map = new Map();
  const now = Date.now();
  for (const res of allReservations.value) {
    if (!res.customerPhone || isNaN(res.reservationTime)) continue;
    const arr = map.get(res.customerPhone);
    if (arr) arr.push(res);
    else map.set(res.customerPhone, [res]);
  }
  for (const arr of map.values()) {
    arr.sort((a, b) => {
      const ap = a.reservationTime <= now, bp = b.reservationTime <= now;
      if (ap !== bp) return ap ? 1 : -1;
      return ap ? b.reservationTime - a.reservationTime : a.reservationTime - b.reservationTime;
    });
  }
  return map;
});

// 根據電話號碼取得該客戶的有效預約記錄（含已過）
const getCustomerReservations = (phone) => {
  if (!phone) return [];
  return reservationsByPhone.value.get(phone) || [];
};

const isPastReservation = (res) => !(res?.reservationTime > Date.now());
const hasUpcomingReservation = (phone) => getCustomerReservations(phone).some(r => !isPastReservation(r));

// ✅ 新增：格式化時間顯示
const formatTime = (date) => {
  if (!date) return '';
  const d = date instanceof Date ? date : new Date(date);
  return d.toLocaleString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
};

const showMsg = (t, c = 'info') => { snackbar.text = t; snackbar.color = c; snackbar.show = true; };

const fetchProjectStaff = async () => {
  try {
    const permSnap = await getDocs(query(collection(db, "userPermissions")));
    const authorizedIds = [];
    permSnap.forEach(d => {
      // ✅ 修復：支持新的權限命名規則（客資系統-銷售 或 客資系統-櫃台）
      const systems = d.data().permissions?.[props.projectId]?.systems || [];
      const hasRole = systems.some(s =>
        s === '客資系統-銷售' ||
        s === '客資系統-櫃台' ||
        s.includes('客資系統')
      );
      if (hasRole) {
        authorizedIds.push(d.id);
      }
    });
    
    if (authorizedIds.length === 0) return;
    
    const staff = [];
    const userSnap = await getDocs(query(collection(db, "users"), where("__name__", "in", authorizedIds.slice(0, 30))));
    
    userSnap.forEach(uDoc => {
      const userData = uDoc.data();
      if (!userData.roles?.includes('超級管理員')) {
        staff.push({ 
          id: uDoc.id, 
          name: userData.name || uDoc.id, 
          lineId: userData.lineId || '',
          disabled: userData.disabled === true
        });
      }
    });
    
    salesStaff.value = staff.sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) { 
    console.error(err); 
  }
};
const onSettingsUpdated = (s) => {
  statusOptions.value = s.statusOptions;
  reasonOptions.value = s.reasonOptions;
  statusColors.value = s.statusColors || {};
};



// ✅ 效能優化：contactLogs (collectionGroup 全專案回報紀錄) 只有統計圖表與資料透視的回報紀錄用得到，
//    改為第一次切到「聯絡名單統計」分頁或透視切到回報紀錄時才訂閱，一般銷售人員不用時不載入
let logsSubscribed = false;
const reportLogsLoading = ref(false);
const reportLogsError = ref('');
const subscribeProjectLogs = () => {
  if (logsSubscribed) return;
  logsSubscribed = true;
  reportLogsLoading.value = true;
  reportLogsError.value = '';

  const logsQuery = query(
    collectionGroup(db, 'contactLogs'),
    where('projectId', '==', props.projectId)
  );

  const unsubLogs = onSnapshot(logsQuery, (snap) => {
    // 在 map 時加入 leadId，方便後續與名單對接
    allProjectLogs.value = snap.docs.map(d => ({
      ...d.data(),
      leadId: d.ref.parent.parent.id // 取得父文件 (leads/{id}) 的 ID
    }));
    reportLogsLoading.value = false;
  }, (err) => {
    console.error('載入回報紀錄失敗:', err);
    reportLogsLoading.value = false;
    reportLogsError.value = '回報紀錄載入失敗';
    logsSubscribed = false; // 允許重試
  });
  snapshotUnsubs.push(unsubLogs);
};

// --- 資料透視 ---
const leadPivotOpened = ref(false);
const leadPivotDialog = ref(false);
const openLeadPivot = () => {
  leadPivotOpened.value = true;
  leadPivotDialog.value = true;
};

onMounted(async () => {
  fetchAITemplates();

  // 1. 設定監聽名單資料
  const unsubLeads = onSnapshot(query(collection(db, 'leads'), where('projectId', '==', props.projectId), where('isDeleted', '==', false), orderBy('createdAt', 'desc')), (snap) => {
    allLeads.value = snap.docs.map(d => ({ id: d.id, ...d.data() }));
  });
  snapshotUnsubs.push(unsubLeads);

  // 銷售個人端：自己在其他建案的名單，供列表標示同客戶名單
  if (!(isReceptionist.value || isAdmin.value) && userUid.value) {
    const unsubOwn = onSnapshot(query(collection(db, 'leads'), where('assignedTo', '==', userUid.value)), (snap) => {
      ownLeadsOtherProjects.value = snap.docs
        .map(d => ({ id: d.id, ...d.data() }))
        .filter(l => l.projectId !== props.projectId && canReportLeadClient(userStore.user, l));
    }, (err) => console.warn('載入同客戶名單失敗', err));
    snapshotUnsubs.push(unsubOwn);
  }

  // ✅ 新增：監聽預約記錄資料
  const unsubReservations = onSnapshot(query(collection(db, 'viewing_reservations'), where('projectId', '==', props.projectId), where('status', '==', 'active')), (snap) => {
    allReservations.value = snap.docs.map(d => {
      const data = d.data();
      return {
        id: d.id,
        ...data,
        reservationTime: data.reservationTime?.toDate ? data.reservationTime.toDate() : new Date(data.reservationTime)
      };
    });
    console.log('📋 預約記錄已加載，共', allReservations.value.length, '筆');
  });
  snapshotUnsubs.push(unsubReservations);

  // ✅ 修改：改用 watch 確保使用者權限載入後才執行切換，避免 onMounted 執行時 userStore 還在載入
  watch(() => userStore.user, (newUser) => {
    if (newUser && !isReceptionist.value && !isAdmin.value) {
      activeTab.value = 'status';
    }
  }, { immediate: true });

  // 2. ✅ 修正點：如果不是櫃檯或管理員，強制將預設分頁設為 'status' (聯絡狀況)
  if (!isReceptionist.value && !isAdmin.value) {
    activeTab.value = 'status';
  }

  // ✅ 新增：權限檢查 - 防止非櫃檯/管理員通過滑動切換進入受保護TAB
  watch(activeTab, (newTab) => {
    const restrictedTabs = ['management'];

    if (restrictedTabs.includes(newTab) && !isReceptionist.value && !isAdmin.value) {
      // 非櫃檯或管理員試圖進入受保護區域，強制重定向回聯絡狀況頁面
      activeTab.value = 'status';
      return;
    }

    if (newTab === 'management') {
      subscribeProjectLogs();
    }
  }, { immediate: true });


  if (isAdmin.value || isReceptionist.value) {
    fetchDeletedLeads();
  }

  await fetchProjectStaff();
  
  const setSnap = await getDoc(doc(db, 'projectSettings', props.projectId));
  if (setSnap.exists()) {
    statusOptions.value = setSnap.data().statusOptions || statusOptions.value;
    reasonOptions.value = setSnap.data().reasonOptions || reasonOptions.value;
    statusColors.value = setSnap.data().statusColors || {};
  }
});

// ✅ 元件卸載時釋放所有 Firestore 監聽器，避免切換建案後舊監聽器仍在背景運作
onUnmounted(() => {
  snapshotUnsubs.forEach(unsub => {
    try { unsub(); } catch (e) { /* noop */ }
  });
  snapshotUnsubs.length = 0;
});

// 修改項目：圖表設定優化
const chartOptions = { 
  cutout: '80%', 
  responsive: true,
  maintainAspectRatio: false,
 plugins: { 
    datalabels: { display: false } // 在不需要的圖表關閉它
  }
};

// 修改項目：圖表設定優化，加入 datalabels 設定
const pieOptions = {
  responsive: true,
  maintainAspectRatio: false,
  plugins: { 
    legend: { 
      display: true, 
      position: 'right',
      labels: { boxWidth: 12, font: { size: 11 } }
    },
    // ✅ 新增 datalabels 配置
    datalabels: {
      color: '#fff', // 數字顏色
      font: {
        weight: 'bold',
        size: 14
      },
      
      // 也可以顯示百分比，若需要請改用以下邏輯：
  
      formatter: (value, ctx) => {
        let sum = 0;
        let dataArr = ctx.chart.data.datasets[0].data;
        dataArr.map(data => { sum += data; });
        let percentage = (value * 100 / sum).toFixed(0) + "%";
        return value > 0 ? `${value}\n(${percentage})` : '';
      }
    
    }
  }
};

const barOptions = { 
  responsive: true, 
  maintainAspectRatio: false, 
  // 🚩 第一層防護：增加佈局頂部內邊距，為標籤留出物理空間
  layout: {
    padding: {
      top: 35 
    }
  },
  scales: { 
    x: { 
      stacked: false,
      grid: { display: false } 
    }, 
    y: { 
      beginAtZero: true, 
      ticks: { precision: 0 },
      // 🚩 第二層防護：使用 grace 屬性。它會自動在最大值上方增加 15% 的空間
      // 這樣無論最大值是多少，頂部永遠會有餘裕
      grace: '15%', 
      grid: { color: '#ECEFF1' }
    } 
  },
  plugins: { 
    legend: { 
      display: true, 
      position: 'bottom',
      labels: { boxWidth: 12, usePointStyle: true }
    },
    datalabels: {
      anchor: 'end',      // 錨點在長條末端
      align: 'top',       // 對齊長條上方
      offset: 5,          // 數值與長條頂端的間距
      color: '#263238',   // 高對比深色文字
      font: {
        weight: 'bold',
        size: 12
      },
      // 🚩 第三層防護：禁用裁切。確保即使超出繪圖區，標籤仍會被繪製出來
      clip: false, 
      formatter: (value) => value > 0 ? value : ''
    },
    tooltip: {
      backgroundColor: 'rgba(33, 33, 33, 0.9)',
      padding: 10
    }
  } 
};

// ✓ [打勾] 在 script setup 內加入此變數宣告
const isLeadsExporting = ref(false);

// ✅ 全量匯出/同步範圍：不受畫面篩選（關鍵字/狀態/來源/日期等）影響，
//    僅保留權限過濾 — 銷售個人端只能匯出自己被分配的名單，避免資料外洩
const exportScopeLeads = computed(() => {
  if (isReceptionist.value || isAdmin.value) return allLeads.value;
  if (!userUid.value) return [];
  return allLeads.value.filter(l => l.assignedTo === userUid.value);
});

// ✓ [打勾] 修正：專用於「聯絡名單」的匯出函數
// ✓ 共用資料準備邏輯（全量：以 exportScopeLeads 為資料來源）
const getLeadsExportData = () => {
  return exportScopeLeads.value.map((item) => {
    return {
      '建檔日期': formatDateTime(item.createdAt), // ✓ [共用] 格式化 YYYY/MM/DD HH:mm:ss
      '填表日期': item.date || '',                // ✓ [原始字串] 如 2026/01/02
      '分配銷售': item.assignedName || '',
      '客戶姓名': item.name || '',
      '客戶電話': item.phone || '',
      '名單來源': item.source || '',
      '預算': item.budget || '',
      '聯絡狀況': item.status || '未處理',
      '不考慮原因': item.reason || '',
      '名單狀態': item.statusText || '',
      '最後回報時間': item.lastReportedAt ? formatDateTime(item.lastReportedAt) : '' // ✓ [共用] YYYY/MM/DD HH:mm:ss
    };
  });
};

const executeLeadsExport = async () => {
  if (exportScopeLeads.value.length === 0) {
    return alert('目前無資料可供匯出');
  }

  isLeadsExporting.value = true;

  try {
    const exportRows = getLeadsExportData();

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(exportRows);
    XLSX.utils.book_append_sheet(wb, ws, "聯絡狀況報表");
    
    const dateTag = new Date().toISOString().split('T')[0];
    const fileName = `${projectName.value}_聯絡名單狀況_${dateTag}.xlsx`;
    XLSX.writeFile(wb, fileName);

  } catch (err) {
    console.error("匯出失敗:", err);
    alert('匯出失敗: ' + err.message);
  } finally {
    isLeadsExporting.value = false;
  }
};

// ✅ 匯出名單（使用與匯入相同的表頭格式，方便下載→編輯→再匯入）
const isTemplateExporting = ref(false);

// 匯入範本表頭（與 handleExcelFileSelect 的欄位別名對應，勿單獨修改）
const IMPORT_TEMPLATE_HEADERS = [
  '客戶姓名', '聯絡電話', '來源管道', '購屋預算', '填表日期',
  '指派銷售', '備註', '名單狀態', '不考慮原因', '最後回報時間'
];

const exportLeadsForImport = async () => {
  isTemplateExporting.value = true;
  try {
    // Timestamp → 'YYYY/MM/DD'（以台北時區取日期，避免瀏覽器時區造成偏移一天）
    const tsToDateStr = (ts) => {
      if (!ts) return '';
      const d = ts.toDate ? ts.toDate() : new Date(ts);
      if (isNaN(d.getTime())) return '';
      return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' }).replace(/-/g, '/');
    };

    // 使用與匯入解析完全對應的中文表頭
    const exportRows = allLeads.value.map((item) => ({
      '客戶姓名': item.name || '',
      '聯絡電話': item.phone || '',
      '來源管道': item.source || '',
      '購屋預算': item.budget || '',
      '填表日期': item.date || '',
      '指派銷售': item.assignedName || '',
      '備註': item.note || '',
      '名單狀態': item.status || '',
      '不考慮原因': item.reason || '',
      '最後回報時間': tsToDateStr(item.lastReportedAt)
    }));

    const wb = XLSX.utils.book_new();
    const ws = exportRows.length > 0
      ? XLSX.utils.json_to_sheet(exportRows, { header: IMPORT_TEMPLATE_HEADERS })
      : XLSX.utils.aoa_to_sheet([IMPORT_TEMPLATE_HEADERS]); // 無資料時仍輸出表頭作為空白範本

    // 設定欄寬，提升可讀性
    ws['!cols'] = [
      { wch: 12 }, // 客戶姓名
      { wch: 14 }, // 聯絡電話
      { wch: 14 }, // 來源管道
      { wch: 14 }, // 購屋預算
      { wch: 14 }, // 填表日期
      { wch: 12 }, // 指派銷售
      { wch: 20 }, // 備註
      { wch: 12 }, // 名單狀態
      { wch: 14 }, // 不考慮原因
      { wch: 14 }  // 最後回報時間
    ];

    XLSX.utils.book_append_sheet(wb, ws, '名單資料');

    // ✅ 填寫說明工作表（名單狀態合法值隨建案設定動態產生）
    const staffNames = salesStaff.value.map(s => s.name).join('、') || '（請先於人員管理設定本建案銷售人員）';
    const guideRows = [
      ['欄位', '必填', '填寫說明'],
      ['客戶姓名', '▲', '與「聯絡電話」至少填一項'],
      ['聯絡電話', '▲', '09 開頭 10 碼手機；支援 +886/886 開頭與 9 碼自動補 0；市話（0 開頭 9-10 碼）允許但會提示確認'],
      ['來源管道', '', '空值自動填「未註明」；FB/IG/LINE/591 會自動統一格式'],
      ['購屋預算', '', '自由文字，如「1500-2000萬」'],
      ['填表日期', '', 'YYYY/MM/DD 或 YYYY-MM-DD；空值自動填匯入當日；格式錯誤該列會被擋下'],
      ['指派銷售', '', `填銷售人員姓名，須與系統人員完全相同。本建案可選：${staffNames}`],
      ['備註', '', '自由文字'],
      ['名單狀態', '', `歷史資料移轉用。僅接受：${statusOptions.value.join('、')}、舊資料上傳；空值時若開啟「舊資料上傳」標記會自動填入（不會被定時提醒通知），未開啟則視為未處理`],
      ['不考慮原因', '', `僅「名單狀態＝不考慮」時保留；建議選項：${reasonOptions.value.join('、')}，也可填自由文字`],
      ['最後回報時間', '', 'YYYY/MM/DD；僅「名單狀態」有填時有效'],
      [],
      ['注意事項'],
      ['1. 單檔上限 3,000 列，超過請分檔上傳'],
      ['2. 電話與既有名單重複時，匯入前可逐筆選擇「跳過／覆蓋／仍新增」'],
      ['3. 範例：王小明 | 0912345678 | FB | 1500-2000萬 | 2026/01/15 | 陳業務 | 想看三房 | 不考慮 | 總價太高 | 2026/02/01']
    ];
    const wsGuide = XLSX.utils.aoa_to_sheet(guideRows);
    wsGuide['!cols'] = [{ wch: 14 }, { wch: 6 }, { wch: 90 }];
    XLSX.utils.book_append_sheet(wb, wsGuide, '填寫說明');

    const fileName = `${projectName.value}_聯絡名單_${taipeiDateTag()}.xlsx`;
    XLSX.writeFile(wb, fileName);

    showMsg(`已匯出 ${exportRows.length} 筆名單（含填寫說明）`, 'success');
  } catch (err) {
    console.error('匯出失敗:', err);
    showMsg('匯出失敗: ' + err.message, 'error');
  } finally {
    isTemplateExporting.value = false;
  }
};

// --- Google Sheet 同步：綁定、自動同步開關與「立即同步」皆在 GoogleSheetSyncCard（全量，與自動同步內容一致） ---
const googleSheetDialog = ref(false);
const openSyncDialog = () => { googleSheetDialog.value = true; };

// ✓ [打勾] 修改後的共用函數：確保兩位數補零 (2-digit)
const formatDateTime = (ts) => {
  if (!ts) return '-';
  const date = ts.toDate ? ts.toDate() : new Date(ts);
  if (isNaN(date.getTime())) return '-';
  
  return date.toLocaleString('zh-TW', {
    year: 'numeric',
    month: '2-digit', // 確保月份為兩位數
    day: '2-digit',   // 確保日期為兩位數
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false     // 24小時制
  }).replace(/\//g, '/'); // 確保斜線分隔
};

// ✅ [新增] 填表日期顯示專用：將任意日期格式統一轉為 yyyy/mm/dd
// 支援：2026年6月11日 下午9:46、2026/1/2、2026-01-02、Date 可解析字串…
const formatLeadDate = (raw) => {
  if (!raw) return '無日期';
  const str = raw.toString().trim();

  // 1. 中文格式：2026年6月11日（忽略後面的時間，如「下午9:46」）
  const zh = str.match(/(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日/);
  if (zh) {
    return `${zh[1]}/${zh[2].padStart(2, '0')}/${zh[3].padStart(2, '0')}`;
  }

  // 2. 數字分隔格式：2026/1/2、2026-01-02、2026.1.2
  const ymd = str.match(/(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})/);
  if (ymd) {
    return `${ymd[1]}/${ymd[2].padStart(2, '0')}/${ymd[3].padStart(2, '0')}`;
  }

  // 3. 退而求其次：交給 Date 解析
  const d = new Date(str.replace(/-/g, '/'));
  if (!isNaN(d.getTime())) {
    const y = d.getFullYear();
    const m = (d.getMonth() + 1).toString().padStart(2, '0');
    const day = d.getDate().toString().padStart(2, '0');
    return `${y}/${m}/${day}`;
  }

  // 4. 無法解析則原樣呈現，避免遺失資訊
  return str;
};

// ✓ [新增] 模式與檔案控制變數
const uploadMode = ref('text');
const excelFile = ref(null);

// ✅ 用戶選擇的解析範本 ID（'auto' = 自動偵測關鍵字匹配）
const selectedTemplateId = ref('auto');

// ✅ 自動偵測到的範本資訊（每個文本框獨立儲存）
const detectedTemplateInfoMap = reactive({});

// ✅ 範本選擇下拉選單的選項（手動覆蓋用）
const templateOptions = computed(() => {
  const options = [{ title: '🔍 自動偵測 (根據關鍵字)', value: 'auto' }];
  customParsingRules.value.forEach(rule => {
    const kwStr = rule.keywords?.length ? ` [${rule.keywords.join(', ')}]` : '';
    options.push({ title: `📋 ${rule.templateName}${kwStr}`, value: rule.id });
  });
  return options;
});

// ✅ 根據文本內容的關鍵字自動偵測匹配的範本
const autoDetectTemplate = (text) => {
  if (!text || !text.trim()) return null;
  const cleanText = text.trim();
  
  // 計算每個範本的關鍵字匹配數，選擇匹配最多的
  let bestMatch = null;
  let bestScore = 0;
  
  for (const rule of customParsingRules.value) {
    if (!rule.keywords || rule.keywords.length === 0) continue;
    
    let score = 0;
    for (const kw of rule.keywords) {
      if (cleanText.includes(kw)) {
        score++;
      }
    }
    
    if (score > 0 && score > bestScore) {
      bestScore = score;
      bestMatch = rule;
    }
  }
  
  return bestMatch;
};

// ✅ 文本輸入時即時偵測範本（每個文本框獨立偵測）
const onTextInput = (index, newValue) => {
  const text = (newValue || '').trim();
  
  if (!text) {
    delete detectedTemplateInfoMap[index];
    return;
  }
  
  const matched = autoDetectTemplate(text);
  
  if (matched) {
    const matchedKws = matched.keywords.filter(kw => text.includes(kw));
    detectedTemplateInfoMap[index] = {
      type: 'success',
      icon: 'mdi-check-circle',
      message: `✅ 自動識別為「${matched.templateName}」格式 (匹配關鍵字：${matchedKws.join('、')})`
    };
  } else {
    // 檢查是否匹配內建格式
    if (text.includes('【新名單】')) {
      detectedTemplateInfoMap[index] = { type: 'info', icon: 'mdi-format-list-bulleted', message: '📋 偵測為【新名單】內建格式' };
    } else if (text.includes('官網 提交了')) {
      detectedTemplateInfoMap[index] = { type: 'info', icon: 'mdi-web', message: '📋 偵測為「官網預約賞屋」內建格式' };
    } else if (text.includes('【591】')) {
      detectedTemplateInfoMap[index] = { type: 'info', icon: 'mdi-home-search', message: '📋 偵測為【591】內建格式' };
    } else {
      detectedTemplateInfoMap[index] = { type: 'warning', icon: 'mdi-help-circle', message: '⚠️ 未識別到匹配的範本，將嘗試自動解析或使用內建格式' };
    }
  }
};

const applySorting = () => {
  previewLeads.value.sort((a, b) => {
    // 0. 預約待現場裁決最優先（鎖定不分配，讓櫃台一眼看到）
    const aPend = isReservationPending(a) ? 0 : 1;
    const bPend = isReservationPending(b) ? 0 : 1;
    if (aPend !== bPend) return aPend - bPend;

    // 1. 待指派次之 (Priority 0)
    const aUn = !a.assignedTo ? 0 : 1;
    const bUn = !b.assignedTo ? 0 : 1;
    if (aUn !== bUn) return aUn - bUn;

    // 2. 既有客資次之 (Priority 1)
    const aVip = duplicateResults.value[a.phone]?.type === 'vip' ? 0 : 1;
    const bVip = duplicateResults.value[b.phone]?.type === 'vip' ? 0 : 1;
    if (aVip !== bVip) return aVip - bVip;

    // 3. 本次內部重複 (Priority 2)
    const aInt = (internalDuplicateMap.value[a.phone]?.length > 1) ? 0 : 1;
    const bInt = (internalDuplicateMap.value[b.phone]?.length > 1) ? 0 : 1;
    if (aInt !== bInt) return aInt - bInt;

    return 0;
  });
};

// ✅ [V2] Excel 匯入常數與驗證輔助
const EXCEL_IMPORT_MAX_ROWS = 3000; // 單檔列數上限

// 嚴格版日期解析：空值回 ''、可解析回 'YYYY/MM/DD'、無法解析回 null（與 normalizeDate 不同，不自動 fallback 今天）
const normalizeDateStrict = (val) => {
  if (val === undefined || val === null || val.toString().trim() === '') return '';

  if (typeof val === 'number') {
    // Excel 序號日期：限制在 1990-01-01 (32874) ~ 2100-12-31 (73415) 之間，
    // 避免使用者輸入 20260115 這類數字被當成序號產生「57310/09/13」的荒謬日期
    if (val < 32874 || val > 73415) return null;
    const date = new Date(Math.round(val - 25569) * 86400 * 1000);
    // 序號轉出的是 UTC 午夜，用 UTC 取值避免瀏覽器時區造成日期偏移一天
    const y = date.getUTCFullYear();
    const m = (date.getUTCMonth() + 1).toString().padStart(2, '0');
    const d = date.getUTCDate().toString().padStart(2, '0');
    return `${y}/${m}/${d}`;
  }

  const cleanStr = val.toString().trim().replace(/-/g, '/');
  const match = cleanStr.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
  if (!match) return null;
  const y = Number(match[1]), m = Number(match[2]), d = Number(match[3]);
  if (y < 1990 || y > 2100) return null;
  const date = new Date(y, m - 1, d);
  // 防止 2/31 之類的無效日期被 Date 自動進位
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return `${y}/${m.toString().padStart(2, '0')}/${d.toString().padStart(2, '0')}`;
};

// 台北時區的日期標籤（檔名用），避免 toISOString 在台北 00:00-08:00 標成前一天
const taipeiDateTag = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Taipei' });

// 逐列驗證：回傳 { errors, warnings }（errors 有值該列不匯入；warnings 僅提示仍匯入）
// opts.requireAssigned：快速匯入模式無預覽可補指派，故「指派銷售」必填且須比對成功
const validateImportRow = (mapped, opts = {}) => {
  const errors = [];
  const warnings = [];

  if (!mapped.name && !mapped.phone) {
    errors.push('客戶姓名與聯絡電話至少須填一項');
  }

  if (opts.requireAssigned && !mapped.assignedTo) {
    errors.push(mapped._excelSalesName
      ? `快速匯入模式：指派銷售「${mapped._excelSalesName}」比對不到本建案人員，請修正姓名`
      : '快速匯入模式：「指派銷售」為必填（須與系統人員姓名完全相同）');
  }

  if (mapped.phone) {
    if (/^09\d{8}$/.test(mapped.phone)) {
      // 標準手機號碼 OK
    } else if (/^0\d{8,9}$/.test(mapped.phone)) {
      warnings.push(`電話「${mapped.phone}」疑似市話，請確認`);
    } else {
      errors.push(`電話「${mapped.phone}」格式異常（需為 09 開頭 10 碼手機，或 0 開頭 9-10 碼市話）`);
    }
  } else if (mapped.name) {
    warnings.push('電話為空，無法進行重複比對（重複上傳同檔案將重複建立此列）');
  }

  if (mapped._dateInvalid) {
    errors.push(`填表日期「${mapped._dateRaw}」無法解析（請用 YYYY/MM/DD 格式）`);
  }

  if (mapped.status && mapped.status !== LEGACY_IMPORT_STATUS && !statusOptions.value.includes(mapped.status)) {
    errors.push(`名單狀態「${mapped.status}」不在合法選項內（${statusOptions.value.join('、')}、${LEGACY_IMPORT_STATUS}）`);
  }

  if (mapped.reason && mapped.status !== '不考慮') {
    warnings.push('「不考慮原因」僅在名單狀態為「不考慮」時保留，已忽略');
  }

  if (mapped._lastReportedRaw) {
    if (!mapped.status) {
      warnings.push('未填名單狀態，「最後回報時間」已忽略');
    } else if (mapped._lastReportedInvalid) {
      errors.push(`最後回報時間「${mapped._lastReportedRaw}」無法解析（請用 YYYY/MM/DD 格式）`);
    }
  }

  if (mapped._excelSalesName && !mapped.assignedTo) {
    warnings.push(`指派銷售「${mapped._excelSalesName}」比對不到本建案人員，需於預覽中重新指派`);
  }

  return { errors, warnings };
};

// 建立「電話 → 最新一筆既有名單」對照表（allLeads 依 createdAt 由新到舊排序，取第一筆＝最新）
const buildExistingPhoneMap = () => {
  const map = {};
  allLeads.value.forEach(lead => {
    if (lead.phone && !map[lead.phone]) map[lead.phone] = lead;
  });
  return map;
};

// ✅ 快速匯入：只以電話比對既有名單分類新增/重複，顯示輕量確認摘要（不渲染預覽表格）
const prepareFastImport = (validLeads) => {
  const existingPhoneMap = buildExistingPhoneMap();
  fastNewRowsBuf = [];
  fastDupRowsBuf = [];
  validLeads.forEach(r => {
    const existing = r.phone ? existingPhoneMap[r.phone] : null;
    if (existing) fastDupRowsBuf.push({ row: r, existingId: existing.id });
    else fastNewRowsBuf.push(r);
  });

  const per = {};
  validLeads.forEach(r => {
    const key = r.assignedName || '未指派';
    per[key] = (per[key] || 0) + 1;
  });
  fastImportPlan.perSales = Object.entries(per)
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count);
  fastImportPlan.newCount = fastNewRowsBuf.length;
  fastImportPlan.dupCount = fastDupRowsBuf.length;
  fastImportPlan.show = true;
};

const cancelFastImport = () => {
  resetExcelImportState();
};

// ✅ 快速匯入：確認後依整批策略組資料，直接送共用上傳流程
const executeFastImport = async () => {
  fastImportPlan.show = false;
  const strategy = excelFastDupAction.value;

  const createRows = fastNewRowsBuf.map(r => ({
    ...toImportPayloadRow(r),
    statusText: '✨ 全新名單',
    duplicateAction: 'create'
  }));

  let skipped = 0;
  const overwriteRows = [];

  if (strategy === 'create') {
    fastDupRowsBuf.forEach(d => createRows.push({
      ...toImportPayloadRow(d.row),
      statusText: '⚠️ 重複名單 (快速匯入)',
      duplicateAction: 'create'
    }));
  } else if (strategy === 'overwrite') {
    // 同一筆既有名單只接受一列覆蓋（檔案內同電話多列時，後續列計入跳過）
    const seen = new Set();
    fastDupRowsBuf.forEach(d => {
      if (seen.has(d.existingId)) { skipped++; return; }
      seen.add(d.existingId);
      overwriteRows.push(toOverwritePayloadRow(d.row, d.existingId, !!d.row.assignedTo));
    });
  } else {
    skipped = fastDupRowsBuf.length;
  }

  const allRows = [...createRows, ...overwriteRows];
  if (allRows.length === 0) {
    showMsg(`已跳過全部 ${skipped} 筆重複名單，無資料需匯入`, 'info');
    resetExcelImportState();
    return;
  }

  await runImportV2(allRows, skipped);
};

// 解析通過驗證後的共同流程：快速模式走摘要確認；預覽模式與既有名單比對重複 → 開啟策略 Dialog 或進入預覽
const continueExcelFlow = async (validLeads) => {
  if (excelFastMode.value) {
    prepareFastImport(validLeads);
    return;
  }

  const existingPhoneMap = buildExistingPhoneMap();

  const newLeads = [];
  const duplicates = [];

  validLeads.forEach(lead => {
    const existing = lead.phone ? existingPhoneMap[lead.phone] : null;
    if (existing) {
      duplicates.push({ existing, incoming: lead, action: 'skip' }); // 預設保留舊資料
    } else {
      newLeads.push(lead);
    }
  });

  if (duplicates.length > 0) {
    excelDuplicates.value = duplicates;
    excelParsedNewLeads.value = newLeads;
    excelDuplicateDialog.value = true;
  } else {
    await enterExcelPreview(newLeads);
  }
};

const cancelExcelErrorDialog = () => {
  excelErrorDialog.value = false;
  excelErrorRows.value = [];
  excelValidRowsPending.value = [];
  resetExcelImportState();
};

const confirmImportValidRowsOnly = async () => {
  const validRows = excelValidRowsPending.value;
  excelErrorDialog.value = false;
  excelValidRowsPending.value = [];
  excelErrorRows.value = []; // 清除，避免殘留的錯誤/警告列影響下一次下載
  try {
    uiStore.setLoading(true);
    await continueExcelFlow(validRows);
  } finally {
    uiStore.setLoading(false);
  }
};

// 下載驗證錯誤/警告明細（原始欄位＋類型＋原因），供修正後重新上傳
const downloadExcelErrorRows = () => {
  try {
    const rows = excelErrorRows.value.map(r => ({
      '列號': r.rowNumber,
      '客戶姓名': r.raw.name || '',
      '聯絡電話': r.raw.phone || '',
      '來源管道': r.raw.source || '',
      '購屋預算': r.raw.budget || '',
      '填表日期': r.raw._dateRaw || r.raw.date || '',
      '指派銷售': r.raw._excelSalesName || r.raw.assignedName || '',
      '備註': r.raw.note || '',
      '名單狀態': r.raw.status || '',
      '不考慮原因': r.raw.reason || '',
      '最後回報時間': r.raw._lastReportedRaw || '',
      '類型': r.type,
      '原因': r.messages.join('；')
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, '驗證明細');
    XLSX.writeFile(wb, `${projectName.value}_名單匯入驗證明細_${taipeiDateTag()}.xlsx`);
  } catch (err) {
    showMsg('下載明細出錯：' + err.message, 'error');
  }
};

// ✓ [V2] Excel 解析：逐列驗證＋錯誤攔截＋重複偵測
const handleExcelFileSelect = async (input) => {
  const file = Array.isArray(input) ? input[0] : input;
  if (!file) return;

  // 預覽模式才做交叉查重，才需選擇他案
  if (excelFastMode.value) {
    crossProjectIds.value = [];
  } else {
    const crossIds = await pickCrossProjects();
    if (crossIds === null) {
      excelFile.value = null;
      return;
    }
    crossProjectIds.value = crossIds;
  }

  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      uiStore.setLoading(true);

      // 確保名單狀態合法值已載入（驗證需要）；空陣列視同未設定，保留預設值
      try {
        const setSnap = await getDoc(doc(db, 'projectSettings', props.projectId));
        if (setSnap.exists()) {
          const s = setSnap.data();
          if (Array.isArray(s.statusOptions) && s.statusOptions.length > 0) statusOptions.value = s.statusOptions;
          if (Array.isArray(s.reasonOptions) && s.reasonOptions.length > 0) reasonOptions.value = s.reasonOptions;
        }
      } catch (err) {
        console.warn('載入名單狀態選項失敗，改用預設值驗證', err);
      }

      const data = new Uint8Array(e.target.result);
      const workbook = XLSX.read(data, { type: 'array' });
      // 優先讀取範本工作表「名單資料」（相容舊版「聯絡名單」與任意第一張工作表）
      const sheetName = ['名單資料', '聯絡名單'].find(n => workbook.SheetNames.includes(n)) || workbook.SheetNames[0];
      const worksheet = workbook.Sheets[sheetName];
      const jsonData = XLSX.utils.sheet_to_json(worksheet);

      // 先清除上一次的 EXCEL 匯入狀態（含檔案被拒收的情況，避免殘留舊資料）
      resetExcelImportState();

      if (jsonData.length === 0) {
        showMsg('檔案中沒有可解析的資料列，請確認第一列為表頭', 'warning');
        return;
      }
      if (jsonData.length > EXCEL_IMPORT_MAX_ROWS) {
        showMsg(`檔案共 ${jsonData.length} 列，超過單檔上限 ${EXCEL_IMPORT_MAX_ROWS} 列，請分檔後再上傳`, 'error');
        return;
      }

      // 本次流程標記為 EXCEL 模式（執行時走 V2 後端）；資料移轉預設不發 LINE 通知
      excelImportActive.value = true;
      sendLineNotify.value = false;

      const errorRows = [];
      const validRows = [];

      jsonData.forEach((row, idx) => {
        const rowNumber = idx + 2; // 表頭佔第 1 列

        // 1. 解析指派人員
        const excelSalesName = (row['指派銷售'] || row['銷售人員'] || row['業務'] || '').toString().trim();
        let assignedTo = null;
        let assignedName = '';
        if (excelSalesName) {
          const foundStaff = salesStaff.value.find(s => s.name === excelSalesName);
          if (foundStaff) {
            assignedTo = foundStaff.id;
            assignedName = foundStaff.name;
          }
        }

        // 2. 欄位對應與正規化
        const dateRaw = row['填表日期'] ?? row['日期'];
        const dateStrict = normalizeDateStrict(dateRaw);
        const lastReportedRaw = row['最後回報時間'];
        const lastReportedStrict = normalizeDateStrict(lastReportedRaw);
        let status = (row['名單狀態'] || row['聯絡狀況'] || '').toString().trim();
        // ✅ 未填名單狀態的列自動標記為「舊資料上傳」，避免移轉名單被定時提醒視為未處理持續通知
        if (!status && excelLegacyStatusEnabled.value) status = LEGACY_IMPORT_STATUS;
        const sourceRaw = (row['來源管道'] || row['來源'] || '').toString().trim();
        const noteRaw = (row['備註'] || row['備註事項'] || '').toString().trim();
        const budgetRaw = (row['購屋預算'] || row['預算'] || '').toString().trim();

        const mapped = {
          name: (row['客戶姓名'] || row['姓名'] || '').toString().trim(),
          phone: normalizePhone(row['聯絡電話'] || row['電話']), // 自動補0
          source: normalizeSource(sourceRaw), // ✅ 統一來源格式
          budget: budgetRaw,
          date: dateStrict === '' ? normalizeDate(null) : (dateStrict || ''), // 空值 → 今日
          note: noteRaw,
          rawText: 'EXCEL匯入',
          assignedTo,
          assignedName,
          // ✅ 歷史資料移轉欄位（reason 保留原值，僅送出時依狀態決定是否採用，錯誤明細才不會遺失原填內容）
          status,
          reason: (row['不考慮原因'] || row['原因'] || '').toString().trim(),
          lastReportedAt: (status && lastReportedStrict) ? lastReportedStrict : '',
          // 驗證/覆蓋判斷用中繼欄位（送出時會過濾，不寫入資料庫）
          _dateRaw: dateRaw !== undefined && dateRaw !== null ? dateRaw.toString() : '',
          _dateInvalid: dateStrict === null,
          _lastReportedRaw: lastReportedRaw !== undefined && lastReportedRaw !== null ? lastReportedRaw.toString() : '',
          _lastReportedInvalid: lastReportedStrict === null,
          _excelSalesName: excelSalesName,
          // Excel 儲存格是否實際有填（覆蓋模式只覆蓋有填的欄位，避免預設值洗掉既有資料）
          _hasDate: dateStrict !== '' && dateStrict !== null,
          _hasSource: !!sourceRaw,
          _hasBudget: !!budgetRaw,
          _hasNote: !!noteRaw
        };

        // 完全空白列直接略過
        if (!mapped.name && !mapped.phone && !mapped.budget && !mapped.note && !status) return;

        const { errors, warnings } = validateImportRow(mapped, { requireAssigned: excelFastMode.value });
        if (errors.length > 0) {
          errorRows.push({ rowNumber, raw: mapped, type: '錯誤', messages: errors });
        } else {
          if (warnings.length > 0) {
            errorRows.push({ rowNumber, raw: mapped, type: '警告', messages: warnings });
          }
          validRows.push(mapped);
        }
      });

      const hardErrorCount = errorRows.filter(r => r.type === '錯誤').length;

      if (hardErrorCount > 0) {
        // 有錯誤列 → 顯示錯誤 Dialog，由使用者決定「僅匯入有效列」或取消
        excelErrorRows.value = errorRows;
        excelValidRowsPending.value = validRows;
        excelErrorDialog.value = true;
        return;
      }

      if (validRows.length === 0) {
        showMsg('沒有可匯入的有效資料列', 'warning');
        resetExcelImportState();
        return;
      }

      if (errorRows.length > 0) {
        // 只有警告 → 提示但不阻擋
        excelErrorRows.value = errorRows;
        showMsg(`有 ${errorRows.length} 列警告（市話/未比對到銷售等），已照常納入預覽`, 'info');
      }

      await continueExcelFlow(validRows);

    } catch (err) {
      showMsg('解析失敗: ' + err.message, 'error');
      resetExcelImportState();
    } finally {
      uiStore.setLoading(false);
      excelFile.value = null;
    }
  };
  reader.readAsArrayBuffer(file);
};



</script>

<style scoped>
/* ===== 聯絡名單頁（macOS 風格，與客戶資料共用 src/styles/macosUi.css 的 mac-page／mac-table／mac-list） ===== */
.ld-page { min-height: 100%; }
/* 獨立頁時第一列避開全站漢堡鈕（左 58px、高 40px），換行後的按鈕／分段從正常位置開始 */
.ld-back { width: 30px; height: 40px; margin-left: 36px; }
.ld-project { overflow-wrap: anywhere; white-space: normal; }
.ld-seg { flex: 0 0 auto; }
.ld-seg .mac-form-seg-btn { height: 26px; padding: 0 14px; }
.ld-name { font-weight: 600; }
.ld-name-cell { display: flex; align-items: center; gap: 2px; }
.ld-name-edit { color: #8e8e93; }
.ld-muted { color: #6e6e73; font-size: 12.5px; }
.ld-table :deep(tbody tr) { cursor: pointer; }
/* 狀態、姓名、電話～指派給、預約紀錄不換行；原因／備註限寬換行（欄位順序見 statusHeaders）
   可改派時最前面多一欄勾選框，索引全部 +1 */
.ld-table:not(.ld-table--select) :deep(tbody td:nth-child(-n+2)),
.ld-table:not(.ld-table--select) :deep(tbody td:nth-child(n+4):nth-child(-n+8)),
.ld-table:not(.ld-table--select) :deep(tbody td:nth-child(11)) { white-space: nowrap; }
.ld-table:not(.ld-table--select) :deep(tbody td:nth-child(12)),
.ld-table:not(.ld-table--select) :deep(tbody td:nth-child(13)) { min-width: 150px; max-width: 240px; }
.ld-table--select :deep(tbody td:nth-child(-n+3)),
.ld-table--select :deep(tbody td:nth-child(n+5):nth-child(-n+9)),
.ld-table--select :deep(tbody td:nth-child(12)) { white-space: nowrap; }
.ld-table--select :deep(tbody td:nth-child(13)),
.ld-table--select :deep(tbody td:nth-child(14)) { min-width: 150px; max-width: 240px; }
/* 勾選後的批次改派列 */
.ld-selbar { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin: 0 16px 10px; padding: 8px 12px; border-radius: 10px; background: rgba(0, 113, 227, 0.08); font-size: 13px; }
.ld-selbar b { color: #0071e3; }
/* 改派視窗 */
.ld-reassign-label { flex-shrink: 0; width: 56px; color: #6e6e73; }
.ld-reassign-value { overflow-wrap: anywhere; }
/* 最新回報：全文保留換行、限寬自動換行 */
.ld-lr { min-width: 200px; max-width: 300px; padding: 6px 0; }
.ld-lr-text { white-space: pre-line; overflow-wrap: anywhere; line-height: 1.45; }
.ld-lr-by { margin-top: 2px; font-size: 12px; color: #8e8e93; }
.ld-lr-btn { width: 22px; height: 22px; margin: -1px -4px 0 -4px; }
.ld-lr-dl { display: grid; grid-template-columns: auto 1fr; gap: 10px 14px; align-items: baseline; font-size: 14px; }
.ld-lr-dl > span:nth-child(odd) { font-size: 12.5px; color: #6e6e73; white-space: nowrap; }
.ld-tag-pending { animation: chip-pulse 2.2s ease-in-out infinite; }
.ld-linked { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 3px; }
.ld-reassign-linked { margin-top: 12px; }
.ld-reassign-linked-head { display: flex; align-items: center; gap: 6px; margin: 0 4px 6px; color: #6e6e73; font-size: 12px; font-weight: 600; }
.ld-tag-res { --mac-tag-bg: rgba(52, 199, 89, 0.14); --mac-tag-color: #248a3d; }
.ld-tag-res--past { --mac-tag-bg: rgba(142, 142, 147, 0.16); --mac-tag-color: #6e6e73; }
.ld-res-past { opacity: 0.6; }
.ld-reason { color: #d70015; }
.ld-mres { display: inline-flex; align-items: center; gap: 4px; font-size: 12.5px; color: #248a3d; font-weight: 500; }
.ld-mres .v-icon { color: #34c759; }
.ld-mres--past, .ld-mres--past .v-icon { color: #8e8e93; }
.ld-row-more { flex-shrink: 0; margin: -2px -4px 0 0; width: 30px; height: 30px; }
.ld-sync-body { padding: 14px 16px 16px; }

/* 統計 */
.ld-stats { padding: 4px 16px 20px; background: #f5f5f7; min-height: calc(100vh - 120px); border-top: 1px solid rgba(0, 0, 0, 0.06); }
.ld-stats-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; padding-top: 12px; }
.ld-stat-card {
  padding: 14px 16px;
  background: #fff;
  border-radius: 10px;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08), 0 0.5px 1.5px rgba(0, 0, 0, 0.05);
}
.ld-stat-title { margin-bottom: 12px; font-size: 13px; font-weight: 600; color: #1d1d1f; }
.ld-stat-big { font-size: 22px; font-weight: 700; }
.ld-stat-sub { font-size: 12px; color: #6e6e73; }
.ld-stat-pair { display: flex; justify-content: space-between; margin-top: 12px; padding: 0 12px; }
.ld-stat-num { font-size: 17px; font-weight: 700; }
.ld-stat-num--ok { color: #248a3d; }
.ld-stat-num--bad { color: #d70015; }
.ld-stat-empty { display: flex; align-items: center; justify-content: center; height: 250px; color: #8e8e93; font-size: 13px; }

@media (max-width: 760px) {
  .ld-seg { order: 3; flex: 1 1 100%; display: flex; }
  .ld-seg .mac-form-seg-btn { flex: 1 1 0; height: 30px; }
}
@media (max-width: 959px) {
  .ld-stats-grid { grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 600px) {
  .ld-stats { padding: 0 12px 16px; }
  .ld-sync-body { padding: 12px; }
}
/* ===== 名單解析與分配視窗（macOS 風格，共用樣式見 src/styles/macosUi.css） ===== */
.ld-steps { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; font-size: 13px; }
.ld-step { display: inline-flex; align-items: center; gap: 6px; color: #8e8e93; font-weight: 500; }
.ld-step b {
  display: inline-grid; place-content: center; width: 18px; height: 18px; border-radius: 50%;
  background: rgba(0, 0, 0, 0.08); color: #6e6e73; font-size: 11px; font-weight: 700;
}
.ld-step.is-active { color: #1d1d1f; font-weight: 600; }
.ld-step.is-active b { background: #0071e3; color: #fff; }
.ld-steps .ld-step-sep { color: #c7c7cc; }

/* 狀態色（Apple 系統色）：--ld-c 圓點／色條、--ld-t 文字、--ld-bg 淡底 */
.ld-stat--red, .ld-tag--red { --ld-c: #ff3b30; --ld-t: #d70015; --ld-bg: rgba(255, 59, 48, 0.11); }
.ld-stat--orange, .ld-tag--orange { --ld-c: #ff9500; --ld-t: #c93400; --ld-bg: rgba(255, 149, 0, 0.13); }
.ld-stat--yellow, .ld-tag--yellow { --ld-c: #ffcc00; --ld-t: #a05a00; --ld-bg: rgba(255, 204, 0, 0.18); }
.ld-stat--green, .ld-tag--green { --ld-c: #34c759; --ld-t: #248a3d; --ld-bg: rgba(52, 199, 89, 0.13); }
.ld-stat--teal, .ld-tag--teal { --ld-c: #30b0c7; --ld-t: #0e7c86; --ld-bg: rgba(48, 176, 199, 0.13); }
.ld-stat--indigo, .ld-tag--indigo { --ld-c: #5856d6; --ld-t: #3634a3; --ld-bg: rgba(88, 86, 214, 0.12); }
.ld-stat--purple, .ld-tag--purple { --ld-c: #af52de; --ld-t: #8944ab; --ld-bg: rgba(175, 82, 222, 0.12); }
.ld-stat--slate, .ld-tag--slate { --ld-c: #8e8e93; --ld-t: #48484a; --ld-bg: rgba(142, 142, 147, 0.15); }

.ld-summary {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px;
  padding: 10px 16px; background: #fff; border-bottom: 1px solid rgba(0, 0, 0, 0.08);
}
.ld-stat {
  display: inline-flex; align-items: center; gap: 5px; height: 24px; padding: 0 10px;
  border-radius: 12px; background: #f2f2f5; color: #3a3a3c; font-size: 12px; white-space: nowrap;
}
.ld-stat::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: var(--ld-c, #8e8e93); }
.ld-stat b { color: #1d1d1f; font-weight: 700; }
.ld-stat--total { background: #1d1d1f; color: #fff; }
.ld-stat--total b { color: #fff; }
.ld-stat--total::before, .ld-stat--plain::before { display: none; }
.ld-stat--red { background: var(--ld-bg); color: var(--ld-t); font-weight: 600; }
.ld-stat--red b { color: var(--ld-t); }

.ld-callout-wrap { padding: 8px 16px; background: #fff; border-bottom: 1px solid rgba(0, 0, 0, 0.06); }

.ld-list-head, .ld-row {
  display: grid;
  grid-template-columns: minmax(150px, 180px) minmax(0, 1fr) minmax(200px, 240px) minmax(0, 1.3fr) 28px;
  gap: 12px;
}
.ld-list-head {
  padding: 7px 24px 7px 27px; background: #f6f6f8; border-bottom: 1px solid rgba(0, 0, 0, 0.08);
  color: #6e6e73; font-size: 11.5px; font-weight: 600; letter-spacing: 0.02em;
}
.ld-list-body { padding: 12px !important; background: #f5f5f7; }
.ld-row {
  position: relative; align-items: start; padding: 12px 12px 12px 15px;
  background: #fff; border-radius: 10px; overflow: hidden;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08), 0 0.5px 1.5px rgba(0, 0, 0, 0.05);
}
.ld-row + .ld-row { margin-top: 8px; }
.ld-row::before { content: ''; position: absolute; top: 0; bottom: 0; left: 0; width: 3px; background: transparent; }
.ld-row--unassigned::before { background: #ff3b30; }
.ld-row--pending::before { background: #af52de; }
.ld-row--dup::before { background: #ffcc00; }

.ld-cell { min-width: 0; }
.ld-cell--who { display: grid; gap: 6px; }
.ld-cell--attrs { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: start; gap: 6px; }
.ld-cell--attrs :deep(.v-text-field__prefix) { opacity: 1; color: #8e8e93; font-size: 12px; }
.ld-cell--attrs :deep(.v-textarea .v-text-field__prefix) { align-items: flex-start; min-height: 0; padding-top: 9px; }
.ld-name :deep(input) { font-weight: 600; }
.ld-del { margin-top: 4px; }
.ld-del:hover { background: rgba(214, 45, 32, 0.08); color: #d62d20; }

.ld-hit { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; font-size: 12px; }
.ld-hit + .ld-hit { margin-top: 6px; }
.ld-tag {
  display: inline-flex; align-items: center; gap: 4px; min-height: 20px; padding: 2px 7px;
  border-radius: 5px; background: var(--ld-bg); color: var(--ld-t);
  font-size: 12px; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere;
}
.ld-tag .v-icon { color: inherit; }
.ld-hit-meta { display: inline-flex; align-items: center; gap: 6px; color: #6e6e73; font-size: 12px; overflow-wrap: anywhere; }
.ld-link { padding: 0 2px; border: 0; background: none; color: #0071e3; font-size: 12px; font-weight: 500; cursor: pointer; }
.ld-link:hover { text-decoration: underline; }
.ld-cross {
  margin-top: 8px; padding: 7px 9px; border-radius: 8px;
  background: rgba(88, 86, 214, 0.07); box-shadow: inset 3px 0 0 #5856d6;
}
.ld-cross-title { display: flex; align-items: center; gap: 4px; margin-bottom: 6px; color: #3634a3; font-size: 12px; font-weight: 700; }
.ld-cross-title .v-icon { color: #5856d6; }

.ld-assign-meta { margin-top: 5px; color: #6e6e73; font-size: 12px; }
.ld-assign-auto { display: flex; align-items: flex-start; gap: 4px; margin-top: 3px; font-size: 12px; line-height: 1.45; }
.ld-assign-auto .v-icon { margin-top: 1px; color: inherit; }

.ld-notify { display: inline-flex; align-items: center; gap: 2px; color: #1d1d1f; font-size: 13px; }
.ld-notify > span { cursor: pointer; white-space: nowrap; }
.ld-notify.is-off { color: #8e8e93; }
.ld-exec { min-width: 220px; }

.ld-pick-row { cursor: pointer; }
.ld-pick-row.is-locked { cursor: default; }
.ld-pick-note { flex-shrink: 0; color: #8e8e93; font-size: 12px; }

@media (max-width: 959px) {
  .ld-list-head { display: none; }
  .ld-row {
    grid-template-columns: minmax(0, 1fr) 28px;
    grid-template-areas: "who del" "check check" "assign assign" "attrs attrs";
    gap: 10px;
  }
  .ld-cell--who { grid-area: who; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); }
  .ld-cell--check { grid-area: check; }
  .ld-cell--assign { grid-area: assign; }
  .ld-cell--attrs { grid-area: attrs; }
  .ld-del { grid-area: del; }
}
@media (max-width: 600px) {
  /* 摘要單行橫向捲動，避免固定區塊佔掉手機畫面 */
  .ld-summary { flex-wrap: nowrap; overflow-x: auto; padding: 8px 12px; scrollbar-width: none; }
  .ld-summary::-webkit-scrollbar { display: none; }
  .ld-stat { flex-shrink: 0; }
  .ld-callout-wrap { padding: 8px 12px; }
  .ld-list-body { padding: 8px !important; }
  .ld-cell--who, .ld-cell--attrs { grid-template-columns: minmax(0, 1fr); }
  .ld-exec { flex: 1 1 100%; min-width: 0; }
}

.chart-center-label {
  position: absolute;
  top: 50%; /* 修改：精準置中 */
  left: 50%;
  transform: translate(-50%, -50%);
  text-align: center;
  pointer-events: none;
}
.gap-2 { gap: 8px; }

.border-s-lg { border-left: 6px solid !important; }

.v-btn--variant-dashed {
  border: 2px dashed rgba(var(--v-theme-primary), 0.3);
  background: transparent;
}

.border-bottom {
  border-bottom: 1px solid #e0e0e0;
}

.bg-orange-lighten-5 {
  background-color: #FFF3E0 !important;
}
.bg-blue-grey-lighten-5 {
  background-color: #ECEFF1 !important;
}

.section-title { 
  font-size: 0.9rem; 
  font-weight: 800; 
  color: #3949ab; 
  border-left: 4px solid #3949ab; 
  padding-left: 10px; 
}

.history-item {
  /* 基礎側邊粗線 (您目前的樣式) */
  border-left: 6px solid #bdbdbd; 
  
  /* ✅ 加入全框線：淡灰色 */
  border: 1px solid #e0e0e0 !important; 
  
  /* ✅ 加入細緻陰影 */
  box-shadow: 0 4px 10px rgba(0, 0, 0, 0.05) !important;
  
  transition: transform 0.2s ease-in-out;
}

/* 滑鼠經過或點擊時的微互動 (選配) */
.history-item:hover {
  transform: translateY(-2px);
  box-shadow: 0 6px 15px rgba(0, 0, 0, 0.1) !important;
}

/* ✅ 依照狀態顯示邊框顏色 */
.status-success { border-left-color: #4caf50 !important; }
.status-error { border-left-color: #f44336 !important; }
.status-warning { border-left-color: #ff9800 !important; }

.border-dashed { border: 2px dashed #e0e0e0; }

/* 資訊卡片內的標籤與數值樣式 */
/* 調整標籤字體大小 */
.info-label {
  font-size: 0.7rem;
  color: #5c6bc0;
  font-weight: 800;
  margin-bottom: 2px;
}

.info-value {
  font-size: 0.85rem; /* 稍微調大一點點，更易讀 */
  font-weight: 800;
  color: #1a237e;
  line-height: 1.3;
  display: flex;      /* 使用 flex 確保圖標與文字對齊 */
  align-items: center;
  white-space: normal; /* 允許換行 */
  word-break: break-all; /* 強制長字串換行 */
}

/* 新增：水平分割線，用於區分來源與下方的預算/日期 */
.border-bottom-custom {
  border-bottom: 1px solid rgba(63, 81, 181, 0.1);
}


/* 調整：原本的垂直分割線 */
.border-left-custom {
  border-left: 1px solid rgba(63, 81, 181, 0.15);
}



.bg-yellow-lighten-5 {
  background-color: #FFFDE7 !important; /* 淡黃色警告 */
  border-left: 4px solid #FBC02D !important; /* 左側加入黃色邊框加強識別 */
}

/* ✓ [打勾] 在 <style scoped> 中新增 */
.bg-red-lighten-5 {
  background-color: #FFEBEE !important;
  border-left: 4px solid #FF5252 !important;
}

/* ✅ 未處理 chip：加粗 + 脈動光環，桌面與手機通用 */
.chip-unprocessed {
  font-weight: 700 !important;
  animation: chip-pulse 2.2s ease-in-out infinite;
}
@keyframes chip-pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(255, 87, 34, 0.55); }
  50%      { box-shadow: 0 0 0 6px rgba(255, 87, 34, 0); }
}

/* 🎨 桌面表格列：底色由 row-props inline style 依狀態給定，左側色條讀 CSS 變數（v-data-table 子元素需 :deep） */
:deep(.lead-row-status > td:first-child) {
  border-left: 4px solid var(--lead-status-color, #3949AB) !important;
}
:deep(.lead-row-unprocessed) {
  font-weight: 600;
}

</style>
