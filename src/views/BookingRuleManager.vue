<template>
  <v-container fluid style="background-color: #f5f5f7;">
    <v-card>
      <v-toolbar color="primary" density="compact">

        <v-card-title class="d-flex align-center text-h5">

          <v-icon start>mdi-cogs</v-icon>
          <span>驗屋預約系統管理：{{ projectName || '讀取中...' }}</span>
          <v-spacer></v-spacer>

        </v-card-title>
        <v-spacer></v-spacer>
        <BookingGuideButton :section="guideSection" />
      </v-toolbar>

      <v-tabs v-model="activeTab" bg-color="primary" :touch="false">
        <v-tab value="batches">批次管理</v-tab>
        <v-tab value="settings">預約系統狀態設定</v-tab>
        <v-tab value="sheet-sync" v-if="isAdmin"><v-icon size="small" color="amber-darken-2"
            class="mr-1">mdi-shield-crown-outline</v-icon>Sheet 同步管理</v-tab>
        <v-tab value="inspSystem" v-if="hasInspectionSystemPermission"><v-icon size="small"
            class="mr-1">mdi-home-search-outline</v-icon>驗屋系統設定</v-tab>
        <v-tab value="diagnostics" v-if="isAdmin"><v-icon size="small" color="red-lighten-2"
            class="mr-1">mdi-bug-check-outline</v-icon>診斷工具</v-tab>

      </v-tabs>

      <div v-if="isLoading" class="text-center pa-10">
        <v-progress-circular indeterminate color="primary" size="64"></v-progress-circular>
      </div>
      <div v-else>

        <v-window v-model="activeTab" :touch="false">
          <v-window-item value="batches" class="pa-4">
            <v-alert v-if="batchQuotaAlerts.length" type="warning" variant="tonal" density="compact"
              icon="mdi-calendar-alert" class="mb-3">
              <div class="d-flex flex-wrap align-center ga-2">
                <span class="font-weight-bold">{{ batchQuotaAlerts.length }} 個批次名額需確認</span>
                <v-chip v-for="alert in batchQuotaAlerts" :key="alert.batch.id" size="small" label variant="flat"
                  :color="alert.issues[0].color" @click="openQuotaAlertInfo(alert.batch)">
                  {{ batchDisplayLabel(alert.batch) }}・{{ alert.issues.map(i => i.label).join('、') }}
                </v-chip>
              </div>
            </v-alert>
            <v-toolbar flat color="transparent">
              <v-text-field v-model="searchQuery" label="搜尋..." prepend-inner-icon="mdi-magnify" variant="solo-filled"
                flat density="compact" hide-details clearable class="mr-4" style="max-width: 350px;"></v-text-field>
              <v-spacer></v-spacer>
              <v-btn color="primary" @click="openBatchDialog()" prepend-icon="mdi-plus">新增批次</v-btn>
            </v-toolbar>

            <div class="d-none d-md-block">
              <v-data-table :headers="batchHeaders" :items="processedBookingBatches" :loading="isBatchLoading"
                :search="searchQuery" item-value="id" class="elevation-1">
                <template v-slot:item.applicationWindow="{ item }">
                  <div>
                    <div class="d-flex align-center">
                      <v-chip size="x-small" color="teal-lighten-3" text-color="teal-darken-4" label
                        class="mr-1 font-weight-bold">起</v-chip>
                      <span v-if="item.applicationStart">{{ formatDisplayDateTime(item.applicationStart) }}</span>
                      <span v-else class="text-grey">未設定</span>
                      <v-btn icon="mdi-pencil-outline" size="x-small" variant="text" density="comfortable"
                        color="primary" class="ml-1" title="修改預約開放時間"
                        @click="openInlineEditDialog(item, 'applicationStart')"></v-btn>
                    </div>
                    <div class="d-flex align-center mt-1">
                      <v-chip size="x-small" color="pink-lighten-3" text-color="pink-darken-4" label
                        class="mr-1 font-weight-bold">迄</v-chip>
                      <span v-if="item.applicationEnd">{{ formatDisplayDateTime(item.applicationEnd) }}</span>
                      <span v-else class="text-grey">未設定</span>
                      <v-btn icon="mdi-pencil-outline" size="x-small" variant="text" density="comfortable"
                        color="primary" class="ml-1" title="修改預約結束時間"
                        @click="openInlineEditDialog(item, 'applicationEnd')"></v-btn>
                    </div>
                  </div>
                </template>
                <template v-slot:item.bookingWindow="{ item }">
                  <div>
                    <div class="d-flex align-center">
                      <v-chip size="x-small" color="teal-lighten-3" text-color="teal-darken-4" label
                        class="mr-1 font-weight-bold">起</v-chip>
                      <span v-if="item.bookingStart">{{ item.bookingStart }}</span>
                      <span v-else class="text-grey">未設定</span>
                      <v-btn icon="mdi-pencil-outline" size="x-small" variant="text" density="comfortable"
                        color="primary" class="ml-1" title="修改可預約起始日"
                        @click="openInlineEditDialog(item, 'bookingStart')"></v-btn>
                    </div>
                    <div class="d-flex align-center mt-1">
                      <v-chip size="x-small" color="pink-lighten-3" text-color="pink-darken-4" label
                        class="mr-1 font-weight-bold">迄</v-chip>
                      <span v-if="item.bookingEnd">{{ item.bookingEnd }}</span>
                      <span v-else class="text-grey">未設定</span>
                      <v-btn icon="mdi-pencil-outline" size="x-small" variant="text" density="comfortable"
                        color="primary" class="ml-1" title="修改可預約結束日"
                        @click="openInlineEditDialog(item, 'bookingEnd')"></v-btn>
                    </div>
                  </div>
                </template>
                <template v-slot:item.quotaMode="{ item }">
                  <v-chip :color="item.quotaMode === 'isolated' ? 'orange' : 'blue'" size="small" label variant="tonal">
                    <v-icon start size="x-small">
                      {{ item.quotaMode === 'isolated' ? 'mdi-lock-outline' : 'mdi-link-variant' }}
                    </v-icon>
                    {{ item.quotaMode === 'isolated' ? '獨立名額' : '共用名額' }}
                  </v-chip>
                </template>
                <template v-slot:item.statusText="{ item }">
                  <div class="py-1">
                    <v-chip :color="getBatchStatus(item).color" size="small">
                      {{ item.statusText }}
                    </v-chip>
                    <div v-if="batchIssueMap[item.id]" class="d-flex flex-wrap ga-1 mt-1">
                      <v-chip v-for="issue in batchIssueMap[item.id]" :key="issue.key" :color="issue.color"
                        size="small" label variant="flat" prepend-icon="mdi-alert-circle-outline"
                        class="text-no-wrap" @click="openQuotaAlertInfo(item)">
                        {{ issue.label }}
                      </v-chip>
                    </div>
                  </div>
                </template>
                <template v-slot:item.openControl="{ item }">
                  <div class="py-2">
                    <v-btn-toggle
                      :model-value="batchOpenMode(item)"
                      :color="BATCH_OPEN_MODE_COLORS[batchOpenMode(item)]"
                      :disabled="!!batchOpenSavingId"
                      :aria-label="`${item.bookingType}(${item.batchCode})：批次開放`"
                      mandatory divided variant="outlined" density="compact"
                      @update:model-value="setBatchOpenMode(item, $event)">
                      <v-btn v-for="opt in BATCH_OPEN_MODE_OPTIONS" :key="opt.value" :value="opt.value"
                        :loading="batchOpenSavingId === item.id && batchOpenSavingMode === opt.value" size="small">
                        {{ opt.label }}
                      </v-btn>
                    </v-btn-toggle>
                    <v-switch
                      :model-value="!isItemHiddenFromCustomer(item.bookingType)"
                      :label="isItemHiddenFromCustomer(item.bookingType) ? '項目已對客戶隱藏' : '項目客戶可見'"
                      :aria-label="`${item.bookingType}：客戶可見開關`"
                      :loading="itemVisibilitySavingTitle === item.bookingType ? 'warning' : false"
                      :disabled="itemVisibilitySaving || !item.bookingType"
                      color="green" inset hide-details density="compact" class="text-no-wrap mt-1"
                      @update:model-value="toggleItemVisibility(item.bookingType, $event)"
                    />
                  </div>
                </template>
                <template v-slot:item.actions="{ item }">
                  <v-btn v-if="isSuperAdmin" icon="mdi-test-tube" variant="text" color="deep-purple" size="small"
                    class="mr-1" title="名額測試" aria-label="名額測試" @click="openQuotaTest(item)"></v-btn>
                  <v-btn icon="mdi-eye" variant="text" color="info" size="small" class="mr-1"
                    @click="openPreviewDialog(item)"></v-btn>
                  <v-btn icon="mdi-pencil" variant="text" color="primary" size="small" class="mr-1"
                    @click="openBatchDialog(item)"></v-btn>
                  <v-btn icon="mdi-delete" variant="text" color="error" size="small"
                    @click="openDeleteDialog(item)"></v-btn>
                </template>
              </v-data-table>
            </div>

            <div class="d-md-none mt-4">
              <div v-if="isBatchLoading" class="text-center pa-10">
                <v-progress-circular indeterminate color="primary"></v-progress-circular>
              </div>
              <div v-else>
                <v-card v-for="item in filteredBatchesForCards" :key="item.id" class="mb-3" variant="outlined">
                  <v-card-title class="d-flex justify-space-between align-center text-body-1 font-weight-bold py-2">
                    <span>{{ item.bookingType }}: {{ item.batchCode }}</span>
                    <div class="d-flex align-center ga-1">
                      <v-chip :color="item.quotaMode === 'isolated' ? 'orange' : 'blue'" size="x-small" label
                        variant="tonal">
                        {{ item.quotaMode === 'isolated' ? '🔒 獨立' : '🔗 共用' }}
                      </v-chip>
                      <v-chip :color="getBatchStatus(item).color" size="small" label>{{ item.statusText }}</v-chip>
                    </div>
                  </v-card-title>
                  <v-divider></v-divider>
                  <v-card-text class="py-2">
                    <div v-if="batchIssueMap[item.id]" class="d-flex flex-wrap ga-1 mb-2">
                      <v-chip v-for="issue in batchIssueMap[item.id]" :key="issue.key" :color="issue.color"
                        size="small" label variant="flat" prepend-icon="mdi-alert-circle-outline"
                        @click="openQuotaAlertInfo(item)">
                        {{ issue.label }}
                      </v-chip>
                    </div>
                    <div class="mb-2">
                      <div class="text-caption text-grey-darken-1">批次開放</div>
                      <v-btn-toggle
                        :model-value="batchOpenMode(item)"
                        :color="BATCH_OPEN_MODE_COLORS[batchOpenMode(item)]"
                        :disabled="!!batchOpenSavingId"
                        :aria-label="`${item.bookingType}(${item.batchCode})：批次開放`"
                        mandatory divided variant="outlined" density="compact" class="mt-1"
                        @update:model-value="setBatchOpenMode(item, $event)">
                        <v-btn v-for="opt in BATCH_OPEN_MODE_OPTIONS" :key="opt.value" :value="opt.value"
                          :loading="batchOpenSavingId === item.id && batchOpenSavingMode === opt.value" size="small">
                          {{ opt.label }}
                        </v-btn>
                      </v-btn-toggle>
                      <v-switch
                        :model-value="!isItemHiddenFromCustomer(item.bookingType)"
                        :label="isItemHiddenFromCustomer(item.bookingType) ? '項目已對客戶隱藏' : '項目客戶可見'"
                        :aria-label="`${item.bookingType}：客戶可見開關`"
                        :loading="itemVisibilitySavingTitle === item.bookingType ? 'warning' : false"
                        :disabled="itemVisibilitySaving || !item.bookingType"
                        color="green" inset hide-details density="compact" class="text-no-wrap"
                        @update:model-value="toggleItemVisibility(item.bookingType, $event)"
                      />
                    </div>
                    <div class="mb-2">
                      <div class="text-caption text-grey-darken-1">預約開放區間</div>
                      <div class="d-flex align-center">
                        <span class="font-weight-bold text-teal-darken-2 mr-1">起:</span>
                        <span>{{ formatDisplayDateTime(item.applicationStart) || '未設定' }}</span>
                        <v-btn icon="mdi-pencil-outline" size="x-small" variant="text" density="comfortable"
                          color="primary" class="ml-1" title="修改預約開放時間"
                          @click="openInlineEditDialog(item, 'applicationStart')"></v-btn>
                      </div>
                      <div class="d-flex align-center">
                        <span class="font-weight-bold text-pink-darken-2 mr-1">迄:</span>
                        <span>{{ formatDisplayDateTime(item.applicationEnd) || '未設定' }}</span>
                        <v-btn icon="mdi-pencil-outline" size="x-small" variant="text" density="comfortable"
                          color="primary" class="ml-1" title="修改預約結束時間"
                          @click="openInlineEditDialog(item, 'applicationEnd')"></v-btn>
                      </div>
                    </div>
                    <div>
                      <div class="text-caption text-grey-darken-1">可預約區間</div>
                      <div class="d-flex align-center">
                        <span class="font-weight-bold text-teal-darken-2 mr-1">起:</span>
                        <span>{{ item.bookingStart || '未設定' }}</span>
                        <v-btn icon="mdi-pencil-outline" size="x-small" variant="text" density="comfortable"
                          color="primary" class="ml-1" title="修改可預約起始日"
                          @click="openInlineEditDialog(item, 'bookingStart')"></v-btn>
                      </div>
                      <div class="d-flex align-center">
                        <span class="font-weight-bold text-pink-darken-2 mr-1">迄:</span>
                        <span>{{ item.bookingEnd || '未設定' }}</span>
                        <v-btn icon="mdi-pencil-outline" size="x-small" variant="text" density="comfortable"
                          color="primary" class="ml-1" title="修改可預約結束日"
                          @click="openInlineEditDialog(item, 'bookingEnd')"></v-btn>
                      </div>
                    </div>
                  </v-card-text>
                  <v-divider></v-divider>
                  <v-card-actions>
                    <v-btn v-if="isSuperAdmin" color="deep-purple" variant="tonal" size="small"
                      @click="openQuotaTest(item)">名額測試</v-btn>
                    <v-spacer></v-spacer>
                    <v-btn color="info" variant="tonal" size="small" @click="openPreviewDialog(item)">預覽</v-btn>
                    <v-btn color="primary" variant="tonal" size="small" @click="openBatchDialog(item)">編輯</v-btn>
                    <v-btn color="error" variant="tonal" size="small" @click="openDeleteDialog(item)">刪除</v-btn>
                  </v-card-actions>
                </v-card>
                <div v-if="filteredBatchesForCards.length === 0" class="text-center text-grey-darken-1 py-10">
                  <p>找不到符合條件的批次</p>
                </div>
              </div>
            </div>
          </v-window-item>

          <v-window-item value="settings" class="settings-tab-content">
            <div v-if="isSettingsLoading" class="d-flex justify-center align-center flex-grow-1 pa-10">
              <v-progress-circular indeterminate color="primary"></v-progress-circular>
            </div>

            <div v-else class="settings-form-container pa-4">
              <v-tabs v-model="settingsSubTab" color="primary" class="mb-4">
                <v-tab value="general">一般與狀態設定</v-tab>
                <v-tab value="shared-page-settings">頁面LOGO及授權書設定</v-tab>
                <v-tab value="content">預約頁面設定</v-tab>
                <v-tab value="rules">預約選單與人員</v-tab>
                <v-tab value="report-settings">驗屋報告上傳設定</v-tab>
                <v-tab value="customer-messages">客戶回傳功能設定</v-tab>
              </v-tabs>

              <v-form>
                <v-window v-model="settingsSubTab" :touch="false">
                  <!-- Tab 1: 一般與狀態設定 -->
                  <v-window-item value="general" transition="fade-transition" reverse-transition="fade-transition">
                    <!-- 預約頁面路徑顯示 -->
                    <v-card variant="outlined" class="mb-6">
                      <v-card-text>
                        <div class="text-subtitle-2 font-weight-bold mb-2">{{ projectName }}-預約系統網址</div>
                        <div class="d-flex align-center ga-2">
                          <v-text-field :model-value="bookingPageUrl" variant="outlined" density="compact" readonly
                            hide-details prepend-inner-icon="mdi-link-variant" bg-color="grey-lighten-4"
                            class="flex-grow-1"></v-text-field>
                          <v-btn color="primary" variant="tonal" prepend-icon="mdi-qrcode" @click="showQrDialog = true">
                            產生網址 QR Code
                          </v-btn>
                        </div>
                      </v-card-text>
                    </v-card>

                    <v-card variant="outlined" class="mb-6">
                      <v-card-text>
                        <div class="d-flex align-center mb-4">
                          <div class="flex-grow-1">
                            <v-switch v-model="projectSettings.validateId" label="啟用驗證碼機制(身分證、手機末碼..驗證碼)" true-value="ON"
                              false-value="OFF" color="primary" inset hide-details></v-switch>
                            <div class="text-caption text-grey-darken-1 ml-4 mt-n2">
                              啟用後，客戶在預約時需輸入與產權人相符的驗證碼，以免預約時戶別及產權人不符</div>
                          </div>
                        </div>
                        <div class="d-flex align-center mb-6">
                          <div class="flex-grow-1">
                            <v-switch v-if="isAdmin" v-model="projectSettings.checkDuplicate" true-value="ON"
                              false-value="OFF" color="primary" inset hide-details>
                              <template v-slot:label>
                                <v-icon color="amber-darken-2" class="mr-2">mdi-shield-crown-outline</v-icon>
                                <span>檢查重複預約</span>
                              </template>
                            </v-switch>
                            <div v-if="isAdmin" class="text-caption text-grey-darken-1 ml-4 mt-n2">
                              啟用後，系統會檢查同一戶別、同一預約項目是否已有有效預約
                            </div>
                          </div>
                        </div>

                        <v-divider class="my-4"></v-divider>

                        <div class="d-flex align-center">
                          <div>
                            <div class="text-h6 font-weight-bold">系統開放狀態</div>
                            <div class="text-caption text-grey-darken-1">總開關必須開啟，排程設定才會生效</div>
                          </div>
                          <v-switch v-model="projectSettings.isPublished"
                            :label="projectSettings.isPublished ? '預約系統啟用中' : '預約系統已關閉'" color="success" hide-details
                            inset></v-switch>
                        </div>

                        <v-divider class="my-4"></v-divider>

                        <v-checkbox v-model="projectSettings.enableScheduledPublish" label="啟用定時開關預約系統" color="primary"
                          hide-details class="mb-2" :disabled="!projectSettings.isPublished"></v-checkbox>

                        <v-expand-transition>
                          <div v-if="projectSettings.enableScheduledPublish">
                            <v-row class="mt-2">
                              <v-col cols="12" sm="6">
                                <v-menu v-model="menuPublishStart" :close-on-content-click="false" location="bottom">
                                  <template v-slot:activator="{ props }">
                                    <v-text-field :model-value="formatDisplayDateTime(projectSettings.publishStartTime)"
                                      label="自動開啟時間" prepend-inner-icon="mdi-calendar-clock" readonly v-bind="props"
                                      variant="outlined" density="compact" clearable
                                      @click:clear="projectSettings.publishStartTime = null"></v-text-field>
                                  </template>
                                  <v-card min-width="300">
                                    <v-tabs v-model="activePickerTabPubStart" grow density="compact">
                                      <v-tab :value="0">日期</v-tab>
                                      <v-tab :value="1">時間</v-tab>
                                    </v-tabs>
                                    <v-window v-model="activePickerTabPubStart">
                                      <v-window-item :value="0">
                                        <v-date-picker v-model="tempPubStartDate" hide-header
                                          @update:model-value="activePickerTabPubStart = 1"></v-date-picker>
                                      </v-window-item>
                                      <v-window-item :value="1">
                                        <v-time-picker v-model="tempPubStartTime" format="24hr"></v-time-picker>
                                      </v-window-item>
                                    </v-window>
                                    <v-card-actions>
                                      <v-spacer></v-spacer>
                                      <v-btn variant="text" @click="menuPublishStart = false">取消</v-btn>
                                      <v-btn color="primary" @click="savePublishStartTime">確定</v-btn>
                                    </v-card-actions>
                                  </v-card>
                                </v-menu>
                              </v-col>

                              <v-col cols="12" sm="6">
                                <v-menu v-model="menuPublishEnd" :close-on-content-click="false" location="bottom">
                                  <template v-slot:activator="{ props }">
                                    <v-text-field :model-value="formatDisplayDateTime(projectSettings.publishEndTime)"
                                      label="自動關閉時間" prepend-inner-icon="mdi-calendar-clock" readonly v-bind="props"
                                      variant="outlined" density="compact" clearable
                                      @click:clear="projectSettings.publishEndTime = null"></v-text-field>
                                  </template>
                                  <v-card min-width="300">
                                    <v-tabs v-model="activePickerTabPubEnd" grow density="compact">
                                      <v-tab :value="0">日期</v-tab>
                                      <v-tab :value="1">時間</v-tab>
                                    </v-tabs>
                                    <v-window v-model="activePickerTabPubEnd">
                                      <v-window-item :value="0">
                                        <v-date-picker v-model="tempPubEndDate" hide-header
                                          @update:model-value="activePickerTabPubEnd = 1"
                                          :min="projectSettings.publishStartTime"></v-date-picker>
                                      </v-window-item>
                                      <v-window-item :value="1">
                                        <v-time-picker v-model="tempPubEndTime" format="24hr"></v-time-picker>
                                      </v-window-item>
                                    </v-window>
                                    <v-card-actions>
                                      <v-spacer></v-spacer>
                                      <v-btn variant="text" @click="menuPublishEnd = false">取消</v-btn>
                                      <v-btn color="primary" @click="savePublishEndTime">確定</v-btn>
                                    </v-card-actions>
                                  </v-card>
                                </v-menu>
                              </v-col>
                            </v-row>
                            <div class="text-caption text-info mt-1">
                              <v-icon icon="mdi-information-outline" size="x-small"></v-icon>
                              若未設定時間，則以手動開關為主。
                            </div>
                          </div>
                        </v-expand-transition>
                      </v-card-text>
                    </v-card>
                    <div class="mb-4"></div>
                  </v-window-item>

                  <!-- Tab 2: 預約規則與人員 -->
                  <v-window-item value="rules" transition="fade-transition" reverse-transition="fade-transition">

                    <!-- NEW: Booking Menu Configuration (Parent-Child Structure) -->
                    <div class="mb-4">
                      <div class="d-flex align-center justify-space-between">
                        <div>
                          <p class="text-subtitle-1 font-weight-bold mb-2">預約選單設定 (項目 > 方式)</p>
                        </div>
                        <div class="d-flex align-center ga-2">
                          <v-btn color="primary" size="small" prepend-icon="mdi-plus"
                            @click="openEditBookingItemDialog()">新增預約項目</v-btn>
                        </div>
                      </div>
                    </div>

                    <div v-if="activeBookingMenu.length === 0 && deletedBookingMenu.length === 0"
                      class="text-center text-grey pa-6 border rounded border-dashed mb-6">
                      <v-icon size="48" color="grey-lighten-1" class="mb-2">mdi-file-tree</v-icon>
                      <p>尚未建立預約選單結構，請點擊上方按鈕新增。</p>
                    </div>

                    <draggable v-if="activeBookingMenu.length > 0" v-model="activeBookingMenu" item-key="title"
                      handle=".drag-handle" tag="v-expansion-panels"
                      :component-data="{ variant: 'accordion', class: 'mb-6', modelValue: openBookingMenuPanel, 'onUpdate:modelValue': setOpenBookingMenuPanel }">
                      <template #item="{ element: item, index: itemIndex }">
                        <v-expansion-panel :value="item.title">
                          <v-expansion-panel-title>
                            <div class="d-flex align-center flex-grow-1">
                              <!-- Drag Handle for item -->
                              <v-icon class="drag-handle mr-3 cursor-move"
                                color="grey">mdi-drag-horizontal-variant</v-icon>

                              <v-icon color="primary" class="mr-3">mdi-folder-outline</v-icon>
                              <span class="font-weight-bold mr-2">{{ item.title }}</span>
                              <v-chip size="x-small" color="grey" variant="outlined" class="mr-2">{{item.methods ?
                                item.methods.filter(m => !m.deleted).length : 0}} 種方式</v-chip>
                              <v-btn icon variant="text" size="small" color="primary"
                                @click.stop="openEditBookingItemDialog(item, itemIndex)" title="編輯項目名稱">
                                <v-icon>mdi-pencil</v-icon>
                              </v-btn>
                              <v-btn icon variant="text" size="small" color="error"
                                @click.stop="deleteBookingItem(itemIndex)" title="刪除項目">
                                <v-icon>mdi-delete</v-icon>
                              </v-btn>
                            </div>
                            <template v-slot:actions="{ expanded }">
                              <v-icon :icon="expanded ? 'mdi-chevron-up' : 'mdi-chevron-down'"></v-icon>
                            </template>
                          </v-expansion-panel-title>
                          <v-expansion-panel-text>
                            <div class="d-flex justify-start mb-2">
                              <v-btn size="small" variant="tonal" color="secondary" prepend-icon="mdi-plus"
                                @click="openEditMethodDialog(itemIndex)">新增選擇方式</v-btn>
                            </div>

                            <div v-if="!item.methods || item.methods.filter(m => !m.deleted).length === 0"
                              class="text-center text-grey-darken-1 text-caption pa-4 bg-grey-lighten-5 rounded">
                              此項目下尚未設定選擇方式
                            </div>

                            <draggable v-if="item.methods && item.methods.filter(m => !m.deleted).length > 0"
                              :model-value="item.methods.filter(m => !m.deleted)"
                              @update:model-value="(newVal) => { const deletedMethods = (item.methods || []).filter(m => m.deleted); item.methods = [...newVal, ...deletedMethods]; }"
                              item-key="title" handle=".method-drag-handle" tag="v-list"
                              :component-data="{ density: 'compact', class: 'bg-grey-lighten-5 rounded' }">
                              <template #item="{ element: method, index: methodIndex }">
                                <div>
                                  <v-list-item class="py-0">
                                    <div class="d-flex flex-column w-100 py-2">
                                      <div class="d-flex align-center">
                                        <!-- Method Drag Handle -->
                                        <v-icon class="method-drag-handle mr-2 cursor-move" size="small"
                                          color="grey">mdi-drag</v-icon>
                                        <v-icon size="small" color="secondary"
                                          class="mr-2">mdi-subdirectory-arrow-right</v-icon>

                                        <span class="font-weight-medium mr-4 text-subtitle-2">{{ method.title }}</span>

                                        <!-- Info Chips -->
                                        <v-chip v-if="method.triggerAuthFlow" size="x-small" color="warning" class="mr-2"
                                          variant="outlined">
                                          需授權
                                        </v-chip>
                                        <v-chip v-if="method.customFields && method.customFields.length > 0"
                                          size="x-small" color="info" class="mr-2" variant="tonal">
                                          {{ method.customFields.length }} 欄位
                                        </v-chip>
                                        <v-chip v-if="method.subOptions && method.subOptions.length > 0"
                                          size="x-small" color="success" variant="tonal">
                                          {{ method.subOptions.length }} 子選項
                                        </v-chip>

                                        <!-- Action Buttons -->
                                        <v-btn icon variant="text" size="x-small" color="primary" class="mr-1"
                                          @click="openDynamicFieldsDialog(method, itemIndex, methodIndex)" title="設定額外欄位">
                                          <v-icon>mdi-cog</v-icon>
                                        </v-btn>
                                        <v-btn icon variant="text" size="x-small" color="grey-darken-1" class="mr-1"
                                          @click="openEditMethodDialog(itemIndex, method, methodIndex)" title="編輯方式名稱">
                                          <v-icon>mdi-pencil</v-icon>
                                        </v-btn>
                                        <v-btn icon variant="text" size="x-small" color="error"
                                          @click="deleteMethod(itemIndex, methodIndex)" title="刪除方式">
                                          <v-icon>mdi-close</v-icon>
                                        </v-btn>

                                        <v-spacer></v-spacer>
                                      </div>
                                      <!-- Sub Options Display -->
                                      <div v-if="method.subOptions && method.subOptions.length > 0" class="mt-2 ml-8">
                                        <div class="text-caption text-grey-darken-1">
                                          {{ method.subOptions.join(', ') }}
                                        </div>
                                      </div>
                                    </div>
                                  </v-list-item>
                                  <v-divider v-if="methodIndex < item.methods.filter(m => !m.deleted).length - 1"
                                    inset></v-divider>
                                </div>
                              </template>
                            </draggable>

                            <!-- 已刪除的方式列表 -->
                            <div v-if="item.methods && item.methods.filter(m => m.deleted).length > 0" class="mt-3">
                              <v-expansion-panels variant="accordion">
                                <v-expansion-panel>
                                  <v-expansion-panel-title class="py-2" style="min-height: auto;">
                                    <v-icon size="small" color="grey" class="mr-2">mdi-delete-clock-outline</v-icon>
                                    <span class="text-caption text-grey-darken-1">已刪除的方式 ({{item.methods.filter(m =>
                                      m.deleted).length}})</span>
                                  </v-expansion-panel-title>
                                  <v-expansion-panel-text>
                                    <v-list density="compact" class="bg-red-lighten-5 rounded">
                                      <v-list-item v-for="(method, delMethodIdx) in item.methods.filter(m => m.deleted)"
                                        :key="'del-' + method.title" class="py-1">
                                        <div class="d-flex align-center w-100">
                                          <v-icon size="small" color="grey"
                                            class="mr-2">mdi-subdirectory-arrow-right</v-icon>
                                          <span
                                            class="text-decoration-line-through text-grey-darken-1 text-subtitle-2 mr-2">{{
                                              method.title }}</span>
                                          <v-chip size="x-small" color="grey" variant="tonal" class="mr-auto">
                                            {{ method.deletedAt ? new Date(method.deletedAt).toLocaleDateString('zh-TW')
                                              + ' 刪除' :
                                              '已刪除' }}
                                          </v-chip>
                                          <v-btn icon variant="text" size="x-small" color="success"
                                            @click="restoreMethod(itemIndex, delMethodIdx)" title="復原">
                                            <v-icon>mdi-restore</v-icon>
                                          </v-btn>
                                          <v-btn icon variant="text" size="x-small" color="error"
                                            @click="permanentlyDeleteMethod(itemIndex, delMethodIdx)" title="永久刪除">
                                            <v-icon>mdi-delete-forever</v-icon>
                                          </v-btn>
                                        </div>
                                      </v-list-item>
                                    </v-list>
                                  </v-expansion-panel-text>
                                </v-expansion-panel>
                              </v-expansion-panels>
                            </div>
                          </v-expansion-panel-text>
                        </v-expansion-panel>
                      </template>
                    </draggable>

                    <!-- 已刪除的預約項目區塊 -->
                    <v-expand-transition>
                      <div v-if="deletedBookingMenu.length > 0" class="mb-6">
                        <v-card variant="outlined" color="error" class="border-dashed">
                          <v-card-title class="d-flex align-center py-2 px-4 bg-red-lighten-5 cursor-pointer"
                            @click="showDeletedItems = !showDeletedItems">
                            <v-icon size="small" color="error" class="mr-2">mdi-delete-clock-outline</v-icon>
                            <span class="text-subtitle-2 text-error">已刪除的預約項目 ({{ deletedBookingMenu.length }})</span>
                            <v-spacer></v-spacer>
                            <v-icon :icon="showDeletedItems ? 'mdi-chevron-up' : 'mdi-chevron-down'" size="small"
                              color="error"></v-icon>
                          </v-card-title>
                          <v-expand-transition>
                            <v-card-text v-if="showDeletedItems" class="pa-2">
                              <v-list density="compact">
                                <v-list-item v-for="(item, delIdx) in deletedBookingMenu" :key="'deleted-' + item.title"
                                  class="mb-1 rounded bg-red-lighten-5">
                                  <div class="d-flex align-center w-100 py-1">
                                    <v-icon color="grey" class="mr-2">mdi-folder-remove-outline</v-icon>
                                    <div class="flex-grow-1">
                                      <span class="text-decoration-line-through font-weight-bold text-grey-darken-1">{{
                                        item.title
                                        }}</span>
                                      <div class="text-caption text-grey">
                                        {{ item.methods ? item.methods.length : 0 }} 種方式
                                        <span v-if="item.deletedAt"> · {{ new
                                          Date(item.deletedAt).toLocaleDateString('zh-TW') }}
                                          刪除</span>
                                      </div>
                                    </div>
                                    <v-btn variant="tonal" size="small" color="success" prepend-icon="mdi-restore"
                                      class="mr-2" @click="restoreBookingItem(delIdx)">復原</v-btn>
                                    <v-btn variant="tonal" size="small" color="error" prepend-icon="mdi-delete-forever"
                                      @click="permanentlyDeleteBookingItem(delIdx)">永久刪除</v-btn>
                                  </div>
                                </v-list-item>
                              </v-list>
                            </v-card-text>
                          </v-expand-transition>
                        </v-card>
                      </div>
                    </v-expand-transition>

                    <div v-if="false">
                      <!-- Hidden Legacy Fields (Keep for logic safety until full migration confirmed) -->
                      <v-combobox v-model="projectSettings.bookingTypes" label="預約項目 (Legacy)" multiple
                        chips></v-combobox>
                      <v-combobox v-model="projectSettings.bookingMethodOptions" label="選擇方式 (Legacy)" multiple
                        chips></v-combobox>
                    </div>

                    <!-- Dialog: Add/Edit Booking Item -->
                    <v-dialog v-model="isBookingItemDialogVisible" max-width="400px">
                      <v-card>
                        <v-card-title class="bg-primary text-white">
                          {{ editedBookingItemIndex === -1 ? '新增預約項目' : '編輯預約項目' }}
                        </v-card-title>
                        <v-card-text class="pa-4">
                          <v-text-field v-model="editedBookingItemTitle" label="項目名稱" placeholder="例如：初驗、複驗"
                            variant="outlined" autofocus @keyup.enter="saveBookingItem"></v-text-field>
                        </v-card-text>
                        <v-card-actions class="pa-4">
                          <v-spacer></v-spacer>
                          <v-btn variant="text" @click="isBookingItemDialogVisible = false">取消</v-btn>
                          <v-btn color="primary" variant="elevated" @click="saveBookingItem"
                            :disabled="!editedBookingItemTitle">確認</v-btn>
                        </v-card-actions>
                      </v-card>
                    </v-dialog>

                    <!-- Dialog: Add/Edit Method -->
                    <v-dialog v-model="isMethodDialogVisible" max-width="400px">
                      <v-card>
                        <v-card-title class="bg-secondary text-white d-flex align-center">
                          <v-icon start size="small">mdi-folder-outline</v-icon>
                          <span class="mr-1">{{ editedMethodParentTitle }}</span>
                          <span class="text-body-2 opacity-80">› {{ editedMethodIndex === -1 ? '新增選擇方式' : '編輯選擇方式' }}</span>
                        </v-card-title>
                        <v-card-text class="pa-4">
                          <v-text-field v-model="editedMethodTitle" label="方式名稱"
                            variant="outlined"></v-text-field>



                          <div class="mt-4">
                            <div class="text-caption text-grey-darken-1 mb-2">常用建議 (點擊帶入)：</div>
                            <v-chip-group column>
                              <v-chip size="small" variant="outlined" @click="editedMethodTitle = '屋主自驗'">屋主自驗</v-chip>
                              <v-chip size="small" variant="outlined" @click="editedMethodTitle = '委託代驗'">委託代驗</v-chip>
                              <v-chip size="small" variant="outlined" @click="editedMethodTitle = '授權驗屋'">授權驗屋</v-chip>
                              <v-chip size="small" variant="outlined"
                                @click="editedMethodTitle = '設計師陪驗'">設計師陪驗</v-chip>
                              <v-chip size="small" variant="outlined" @click="editedMethodTitle = '不貸款'">不貸款</v-chip>
                              <v-chip size="small" variant="outlined" @click="editedMethodTitle = '自覓銀行'">自覓銀行</v-chip>
                            </v-chip-group>
                          </div>
                          <v-switch v-model="editedMethodTriggerAuth" label="啟用授權/委託流程" color="warning" hide-details
                            density="compact" class="mb-2" inset>
                            <template v-slot:label>
                              <div>
                                <div class="font-weight-bold">啟用授權/委託流程</div>
                                <div class="text-caption">使用者選擇此方式時將觸發「授權委託書」簽署流程。</div>
                              </div>
                            </template>
                          </v-switch>

                          <v-expand-transition>
                            <div v-if="editedMethodTriggerAuth" class="pl-4 border-s-md" style="border-color: #eee;">
                              <v-switch v-model="editedMethodAskPresence" label="詢問客戶本人是否到場 (選「否」才觸發)" color="info"
                                hide-details density="compact" class="mt-0 mb-2" inset>
                                <template v-slot:label>
                                  <div>
                                    <div class="font-weight-bold">詢問客戶本人是否到場</div>
                                    <div class="text-caption">
                                      開啟時，詢問本人是否到場，不到場才進行授權流程
                                      關閉時，不詢問本人是否到場，直接進行授權流程
                                    </div>
                                  </div>
                                </template>
                              </v-switch>
                            </div>
                          </v-expand-transition>

                          <!-- 新增：子選項設定 -->
                          <v-divider class="my-4"></v-divider>
                          <div class="text-subtitle-2 font-weight-bold mb-2">子選項設定 (選填)</div>
                          <div class="text-caption text-grey-darken-1 mb-2">
                            若需讓客戶在選擇此方式後進一步選擇項目（例如：填寫需貸款後，需進一步選擇台灣銀行、土地銀行等），請在此設定。輸入項目後按下 Enter 新增。
                          </div>
                          <v-combobox v-model="editedMethodSubOptions" label="子選單項目 (按 Enter 新增多筆)" multiple chips closable-chips clearable variant="outlined" density="compact"></v-combobox>

                        </v-card-text>
                        <v-card-actions class="pa-4">
                          <v-spacer></v-spacer>
                          <v-btn variant="text" @click="isMethodDialogVisible = false">取消</v-btn>
                          <v-btn color="secondary" variant="elevated" @click="saveMethod"
                            :disabled="!editedMethodTitle">確認</v-btn>
                        </v-card-actions>
                      </v-card>
                    </v-dialog>

                    <!-- Dialog: Dynamic Fields Editor -->
                    <v-dialog v-model="isDynamicFieldsDialogVisible" max-width="800px" persistent>
                      <v-card>
                        <v-card-title class="bg-info text-white">
                          設定額外欄位：{{ currentConfiguringMethod }}
                        </v-card-title>
                        <v-card-text class="pa-4" style="max-height: 70vh; overflow-y: auto;">
                          <div class="mb-4 text-caption text-grey-darken-1">
                            在此設定使用者選擇此方式後，需填寫的額外資訊 (例如：代驗公司名稱、銀行及分行、承辦人電話等)。
                          </div>
                          <DynamicFieldEditor v-model:fields="tempDynamicFields" />
                        </v-card-text>
                        <v-card-actions class="pa-4 border-t">
                          <v-spacer></v-spacer>
                          <v-btn variant="text" @click="isDynamicFieldsDialogVisible = false">取消</v-btn>
                          <v-btn color="info" variant="elevated" @click="saveDynamicFieldsConfig"
                            :loading="isSavingDynamicFields">暫存設定</v-btn>
                        </v-card-actions>
                      </v-card>
                    </v-dialog>

                    <v-combobox v-model="projectSettings.inspectionStaff" label="編輯人員" multiple chips closable-chips
                      variant="outlined" density="compact" hint="在此新增修改工作人員" persistent-hint
                      class="mt-6 mb-6"></v-combobox>

                    <v-divider class="my-6"></v-divider>

                    <!-- NEW: Capacity Groups Configuration -->
                    <div class="mb-4">
                      <div class="d-flex align-center justify-space-between mb-2">
                        <p class="text-subtitle-1 font-weight-bold mb-0">預約名額計算群組設定</p>
                        <v-btn color="primary" size="small" prepend-icon="mdi-plus"
                          @click="addCapacityGroup">新增群組</v-btn>
                      </div>
                      <p class="text-caption text-grey-darken-1 mb-4">
                        在此設定哪些預約項目的名額要「合併計算」。例如：設定一個群組包含【初驗、複驗】，代表這兩者在同一時段會共用名額上限。未加入任何群組的項目，將預設為**獨立計算**名額。
                      </p>

                      <div
                        v-if="!projectSettings.bookingCapacityGroups || projectSettings.bookingCapacityGroups.length === 0"
                        class="text-center text-grey pa-6 border rounded border-dashed">
                        <v-icon size="40" color="grey-lighten-1" class="mb-2">mdi-account-group-outline</v-icon>
                        <p>目前所有預約項目皆為「獨立計算」名額</p>
                      </div>

                      <div v-else class="d-flex flex-column gap-3">
                        <v-card v-for="(group, groupIndex) in projectSettings.bookingCapacityGroups" :key="groupIndex"
                          variant="outlined" class="bg-grey-lighten-5">
                          <v-card-title class="d-flex align-center py-2 text-subtitle-2">
                            <v-icon size="small" class="mr-2" color="primary">mdi-set-merge</v-icon>
                            群組 {{ groupIndex + 1 }}
                            <v-spacer></v-spacer>
                            <v-btn icon="mdi-delete" variant="text" size="small" color="error"
                              @click="removeCapacityGroup(groupIndex)"></v-btn>
                          </v-card-title>
                          <v-divider></v-divider>
                          <v-card-text class="pa-3">
                            <v-combobox v-model="projectSettings.bookingCapacityGroups[groupIndex].types"
                              :items="availableBookingTypes" label="選擇要合併計算的預約項目" multiple chips closable-chips
                              variant="outlined" density="compact" hide-details></v-combobox>
                          </v-card-text>
                        </v-card>
                      </div>
                    </div>

                    <div class="mb-4"></div>
                  </v-window-item>

                  <!-- 新增 Tab: 頁面LOGO及授權書設定 -->
                  <v-window-item value="shared-page-settings" transition="fade-transition"
                    reverse-transition="fade-transition">

                    <p class="text-subtitle-1 font-weight-bold mb-2">預約系統首頁Logo上傳</p>
                    <div class="text-caption text-grey mb-2">建議尺寸 1800*500px</div>
                    <v-sheet border rounded class="pa-4 text-center">
                      <!-- 預覽：模擬預約頁面頂部的實際呈現效果 -->
                      <div class="text-caption text-grey mb-1 text-left">預約頁面呈現預覽（依所選尺寸即時更新）：</div>
                      <div class="logo-preview-bar mb-4">
                        <img v-if="projectSettings.logoUrl" :src="projectSettings.logoUrl"
                          :class="['logo-preview-img', 'logo-preview-img--' + (projectSettings.logoSize || 'medium')]"
                          alt="Logo 預覽">
                        <span v-else class="text-grey-darken-1">尚未上傳 LOGO（圖片檔案大小請勿超過 1MB）</span>
                      </div>

                      <!-- LOGO 顯示尺寸設定 -->
                      <div class="d-flex align-center justify-center flex-wrap mb-1">
                        <span class="text-body-2 mr-3 font-weight-medium">LOGO 顯示尺寸：</span>
                        <v-btn-toggle v-model="projectSettings.logoSize" mandatory color="primary"
                          variant="outlined" density="comfortable">
                          <v-btn value="small">小</v-btn>
                          <v-btn value="medium">中</v-btn>
                          <v-btn value="large">大</v-btn>
                          <v-btn value="xlarge">特大</v-btn>
                          <v-btn value="xxlarge">超大</v-btn>
                        </v-btn-toggle>
                      </div>
                      <div class="text-caption text-grey mb-4">
                        小：40px / 中：56px / 大：80px / 特大：110px / 超大：140px（高度），依原圖等比縮放不變形，超寬橫式圖會依螢幕寬度自動縮小；設定後請按「儲存設定」生效。
                      </div>

                      <v-file-input label="選擇 Logo 圖片" accept="image/*" variant="outlined" density="compact"
                        prepend-icon="mdi-camera" hide-details @change="handleLogoUpload"></v-file-input>
                    </v-sheet>

                    <v-divider class="my-6"></v-divider>

                    <!-- 驗屋授權書範本編輯器 -->
                    <v-card variant="outlined" class="mb-6">
                      <v-card-text>
                        <div class="d-flex align-center justify-space-between mb-4">
                          <div>
                            <div class="text-subtitle-1 font-weight-bold d-flex align-center">
                              <v-icon start color="teal">mdi-file-document-edit-outline</v-icon>
                              驗屋授權書格式設定
                              <v-chip v-if="!isAdmin" size="x-small" color="grey" variant="flat"
                                class="ml-2 text-white">
                                <v-icon start size="x-small">mdi-eye-lock-outline</v-icon>
                                僅供預覽
                              </v-chip>
                            </div>
                            <div class="text-caption text-grey-darken-1">
                              {{ isAdmin ? '設定受託人簽署時所看到的授權書內容與版面配置。' : '以下為目前授權書範本的預覽，如需修改請聯繫系統管理員。' }}
                            </div>
                          </div>
                          <!-- 管理員：三段式切換按鈕 -->
                          <v-btn-toggle v-if="isAdmin" v-model="authLetterEditMode" mandatory density="compact"
                            color="primary" variant="outlined">
                            <v-btn value="form" prepend-icon="mdi-form-textbox">表單編輯</v-btn>
                            <v-btn value="html" prepend-icon="mdi-code-tags">HTML 原始碼</v-btn>
                            <v-btn value="preview" prepend-icon="mdi-eye">預覽</v-btn>
                          </v-btn-toggle>
                        </div>

                        <!-- ====== 模式 1：表單編輯（對一般用戶友善） ====== -->
                        <v-expand-transition>
                          <div v-if="isAdmin && authLetterEditMode === 'form'">
                            <v-alert type="info" variant="tonal" density="compact" class="mb-4" closable>
                              <v-icon start size="small">mdi-lightbulb-outline</v-icon>
                              下方為「所見即所得」編輯區，排版即為最終預覽結果。
                              <strong class="auth-var-inline mx-1" style="background:#fef3c7;">黃底</strong>區塊為動態變數的範例值（不可編輯），
                              其餘文字、區段標題、欄位標籤皆可直接點按修改；委託人／受託人資料列可按右側 <v-icon size="x-small" color="error">mdi-minus-circle-outline</v-icon> 移除、於下方加回（簽名列為必要欄位）。
                              所有修改會即時同步至範本，完成後請按頁面下方「儲存設定」。
                            </v-alert>

                            <!-- 可點按插入的變數工具列 -->
                            <v-sheet border rounded class="pa-3 mb-4" color="grey-lighten-5">
                              <div class="d-flex flex-wrap align-center gap-2 mb-2">
                                <v-icon size="small" color="primary">mdi-variable</v-icon>
                                <span class="text-caption font-weight-medium">可用變數（點選欄位後再點變數即可插入游標位置）</span>
                                <v-spacer></v-spacer>
                                <span v-if="activeAuthFieldPath" class="text-caption text-success">
                                  <v-icon size="x-small" color="success">mdi-cursor-text</v-icon>
                                  目前作用欄位：{{ activeAuthFieldPath }}
                                </span>
                                <span v-else class="text-caption text-grey">尚未點選欄位</span>
                              </div>
                              <div class="d-flex flex-wrap gap-1">
                                <v-chip v-for="item in AUTH_LETTER_VARIABLES" :key="item.v" size="small"
                                  variant="tonal" :color="item.color" class="cursor-pointer"
                                  @mousedown.prevent @click="insertAuthVariable(item.v)">
                                  <v-icon start size="x-small">mdi-plus</v-icon>{{ item.v }}
                                </v-chip>
                              </div>
                            </v-sheet>

                            <!-- ========== WYSIWYG 文件樣式編輯器 ========== -->
                            <!-- 以實際輸出寬度（794px）排版再等比縮放，讓編輯時的換行與最終輸出一致 -->
                            <div class="auth-preview-stage">
                            <FixedWidthScaler :width="AUTH_LETTER_OUTPUT_WIDTH" @scale="authEditorScale = $event">
                            <div class="auth-letter-doc-editor">
                              <!-- 頁首：Logo + 主標題 -->
                              <header class="auth-doc-header">
                                <img v-if="projectSettings.logoUrl" :src="projectSettings.logoUrl" class="auth-doc-logo" alt="Logo"
                                  :style="{ height: getAuthLogoHeightPx(projectSettings.logoSize) + 'px' }">
                                <div v-else class="auth-doc-logo-placeholder">[ 建案 Logo ]</div>
                                <h1 class="auth-doc-h1">驗屋授權書</h1>
                              </header>

                              <!-- 宣告文 -->
                              <div class="auth-doc-section">
                                <span class="auth-edit-tag">宣告文</span>
                                <textarea v-model="authLetterFields.declaration"
                                  class="auth-doc-input auth-doc-textarea auth-doc-body"
                                  rows="3"
                                  placeholder="茲因本人 (委託人) {委託人姓名} 不克親自辦理..."
                                  @focus="(e) => handleAuthFieldFocus('declaration', e)"
                                  @input="autoResizeTextarea"></textarea>
                              </div>

                              <!-- 授權標的 -->
                              <div class="auth-doc-section">
                                <h3 class="auth-doc-h3">
                                  <span class="auth-edit-tag">標題</span>
                                  <input v-model="authLetterFields.subjectTitle"
                                    class="auth-doc-input auth-doc-h3-input"
                                    placeholder="授權標的"
                                    @focus="(e) => handleAuthFieldFocus('subjectTitle', e)" />
                                </h3>
                                <p class="auth-doc-p">建案：<strong class="auth-var-inline">{{ projectName || '測試建案' }}</strong></p>
                                <p class="auth-doc-p">戶別：<strong class="auth-var-inline">A1-1</strong></p>
                              </div>

                              <!-- 授權範圍 -->
                              <div class="auth-doc-section">
                                <h3 class="auth-doc-h3">
                                  <span class="auth-edit-tag">標題</span>
                                  <input v-model="authLetterFields.scopeTitle"
                                    class="auth-doc-input auth-doc-h3-input"
                                    placeholder="授權範圍"
                                    @focus="(e) => handleAuthFieldFocus('scopeTitle', e)" />
                                </h3>
                                <span class="auth-edit-tag">內文</span>
                                <textarea v-model="authLetterFields.scope"
                                  class="auth-doc-input auth-doc-textarea auth-doc-body"
                                  rows="3"
                                  placeholder="受託人得代理委託人全權處理上述房地產之驗屋、點交相關作業..."
                                  @focus="(e) => handleAuthFieldFocus('scope', e)"
                                  @input="autoResizeTextarea"></textarea>
                              </div>

                              <!-- 委託人 / 受託人 雙欄表格 -->
                              <table class="auth-doc-table">
                                <tbody>
                                <tr>
                                  <!-- 委託人 (立書人) -->
                                  <td>
                                    <div class="auth-doc-cell-title">
                                      <span class="auth-edit-tag">標題</span>
                                      <input v-model="authLetterFields.principalTitle"
                                        class="auth-doc-input auth-doc-cell-title-input"
                                        placeholder="委託人 (立書人)"
                                        @focus="(e) => handleAuthFieldFocus('principalTitle', e)" />
                                    </div>
                                    <!-- 可加入/移除的資料欄位：每列右側「移除」，移除後顯示於下方可加回 -->
                                    <template v-for="def in PRINCIPAL_FIELD_DEFS" :key="'p-' + def.key">
                                      <p v-if="authLetterFields.principalFields[def.key] !== false" class="auth-doc-p auth-doc-row">
                                        <input v-model="authLetterFields.principalLabels[def.key]"
                                          class="auth-doc-input auth-doc-label-input"
                                          :placeholder="def.label"
                                          @focus="(e) => handleAuthFieldFocus('principalLabels.' + def.key, e)" />：<span class="auth-var-inline">{{ def.sample }}</span>
                                        <v-btn icon="mdi-minus-circle-outline" size="x-small" variant="text" color="error"
                                          class="auth-doc-row-remove" title="移除此欄位"
                                          @click="toggleAuthLetterField('principalFields', def.key, false)"></v-btn>
                                      </p>
                                    </template>
                                    <p class="auth-doc-p">
                                      <input v-model="authLetterFields.principalLabels.signature"
                                        class="auth-doc-input auth-doc-label-input"
                                        placeholder="簽名"
                                        @focus="(e) => handleAuthFieldFocus('principalLabels.signature', e)" />：
                                    </p>
                                    <div class="auth-doc-signature-box">[ 委託人簽名圖檔 ]</div>
                                    <div v-if="removedAuthFields('principalFields', PRINCIPAL_FIELD_DEFS).length" class="auth-doc-removed">
                                      <span class="text-caption text-grey">已移除欄位（點選加回）：</span>
                                      <v-chip v-for="def in removedAuthFields('principalFields', PRINCIPAL_FIELD_DEFS)" :key="'pr-' + def.key"
                                        size="x-small" variant="tonal" color="primary" class="ma-1 cursor-pointer"
                                        prepend-icon="mdi-plus" @click="toggleAuthLetterField('principalFields', def.key, true)">
                                        {{ authLetterFields.principalLabels[def.key] || def.label }}
                                      </v-chip>
                                    </div>
                                  </td>
                                  <!-- 受託人 -->
                                  <td>
                                    <div class="auth-doc-cell-title">
                                      <span class="auth-edit-tag">標題</span>
                                      <input v-model="authLetterFields.trusteeTitle"
                                        class="auth-doc-input auth-doc-cell-title-input"
                                        placeholder="受託人"
                                        @focus="(e) => handleAuthFieldFocus('trusteeTitle', e)" />
                                    </div>
                                    <template v-for="def in TRUSTEE_FIELD_DEFS" :key="'t-' + def.key">
                                      <p v-if="authLetterFields.trusteeFields[def.key] !== false" class="auth-doc-p auth-doc-row">
                                        <input v-model="authLetterFields.trusteeLabels[def.key]"
                                          class="auth-doc-input auth-doc-label-input"
                                          :placeholder="def.label"
                                          @focus="(e) => handleAuthFieldFocus('trusteeLabels.' + def.key, e)" />：<span class="auth-var-inline">{{ def.sample }}</span>
                                        <v-btn icon="mdi-minus-circle-outline" size="x-small" variant="text" color="error"
                                          class="auth-doc-row-remove" title="移除此欄位"
                                          @click="toggleAuthLetterField('trusteeFields', def.key, false)"></v-btn>
                                      </p>
                                    </template>
                                    <p class="auth-doc-p">
                                      <input v-model="authLetterFields.trusteeLabels.signature"
                                        class="auth-doc-input auth-doc-label-input"
                                        placeholder="簽名"
                                        @focus="(e) => handleAuthFieldFocus('trusteeLabels.signature', e)" />：
                                    </p>
                                    <div class="auth-doc-signature-box">[ 受託人簽名圖檔 ]</div>
                                    <div v-if="removedAuthFields('trusteeFields', TRUSTEE_FIELD_DEFS).length" class="auth-doc-removed">
                                      <span class="text-caption text-grey">已移除欄位（點選加回）：</span>
                                      <v-chip v-for="def in removedAuthFields('trusteeFields', TRUSTEE_FIELD_DEFS)" :key="'tr-' + def.key"
                                        size="x-small" variant="tonal" color="primary" class="ma-1 cursor-pointer"
                                        prepend-icon="mdi-plus" @click="toggleAuthLetterField('trusteeFields', def.key, true)">
                                        {{ authLetterFields.trusteeLabels[def.key] || def.label }}
                                      </v-chip>
                                    </div>
                                  </td>
                                </tr>
                                </tbody>
                              </table>

                              <!-- 結語 -->
                              <footer class="auth-doc-footer">
                                <p class="auth-doc-p">
                                  <input v-model="authLetterFields.closingPrefix"
                                    class="auth-doc-input auth-doc-footer-input"
                                    placeholder="此致"
                                    @focus="(e) => handleAuthFieldFocus('closingPrefix', e)" />
                                </p>
                                <p class="auth-doc-p">
                                  <strong>
                                    <input v-model="authLetterFields.closing"
                                      class="auth-doc-input auth-doc-footer-input"
                                      placeholder="{建案名稱} 專案團隊"
                                      style="font-weight: bold;"
                                      @focus="(e) => handleAuthFieldFocus('closing', e)" />
                                  </strong>
                                </p>
                                <p class="auth-doc-p">
                                  <input v-model="authLetterFields.dateLabel"
                                    class="auth-doc-input auth-doc-footer-input"
                                    placeholder="日期"
                                    style="max-width: 80px;"
                                    @focus="(e) => handleAuthFieldFocus('dateLabel', e)" />：<span class="auth-var-inline">{{ todayMinguoSample }}</span>
                                </p>
                              </footer>
                            </div>
                            </FixedWidthScaler>
                            </div>
                            <div v-if="authEditorScale < 1" class="text-caption text-grey mt-1">
                              編輯區依實際輸出寬度 {{ AUTH_LETTER_OUTPUT_WIDTH }}px 排版，目前縮放 {{ Math.round(authEditorScale * 100) }}%。
                            </div>

                            <v-divider class="my-4"></v-divider>
                            <div class="d-flex align-center gap-2">
                              <v-btn variant="tonal" color="warning" prepend-icon="mdi-restore"
                                @click="loadDefaultAuthLetterTemplate">
                                還原系統預設範本
                              </v-btn>
                              <v-spacer></v-spacer>
                              <span class="text-caption text-grey">修改已即時同步至範本，請記得按「儲存設定」</span>
                            </div>
                          </div>
                        </v-expand-transition>

                        <!-- ====== 模式 2：HTML 原始碼編輯（進階使用者） ====== -->
                        <v-expand-transition>
                          <div v-if="isAdmin && authLetterEditMode === 'html'">
                            <v-alert type="warning" variant="tonal" density="compact" class="mb-3">
                              <v-icon start size="small">mdi-alert-outline</v-icon>
                              進階模式：直接編輯 HTML 原始碼，可完全自訂表單欄位。修改後請切換至"預覽"確認效果。
                            </v-alert>
                            <div class="d-flex flex-wrap align-center mb-2 gap-2">
                              <span class="text-caption font-weight-medium">可用變數（點選後可插入游標位置）：</span>
                              <v-chip v-for="item in AUTH_LETTER_VARIABLES" :key="item.v" size="x-small"
                                variant="tonal" :color="item.color" class="cursor-pointer"
                                @mousedown.prevent @click="insertAuthVariable(item.v)">{{ item.v }}</v-chip>
                              <v-spacer></v-spacer>
                              <v-btn size="x-small" variant="tonal" color="warning"
                                @click="loadDefaultAuthLetterTemplate">載入系統預設範本</v-btn>
                            </div>
                            <v-textarea v-model="projectSettings.authLetterTemplate" variant="outlined" rows="15"
                              auto-grow bg-color="grey-lighten-4" placeholder="請輸入 HTML 格式的授權書範本..."
                              class="font-mono text-body-2"
                              @focus="(e) => handleAuthFieldFocus('authLetterTemplate', e)"></v-textarea>
                          </div>
                        </v-expand-transition>

                        <!-- ====== 模式 3：預覽模式（管理員預覽 or 非管理員唯讀預覽） ====== -->
                        <div v-if="!isAdmin || authLetterEditMode === 'preview'">
                          <v-alert v-if="!isAdmin" type="info" variant="tonal" density="compact" class="mb-4">
                            <v-icon start>mdi-information-outline</v-icon>
                            此為唯讀預覽模式，您可以查看目前授權書的版面配置，但無法進行編輯。
                          </v-alert>
                          <!-- 預覽以實際輸出寬度（794px）排版，再依可用寬度等比縮放，與 html2canvas 產出的 PNG 比例一致 -->
                          <div class="auth-preview-stage">
                            <FixedWidthScaler :width="AUTH_LETTER_OUTPUT_WIDTH" @scale="authPreviewScale = $event">
                              <div class="auth-preview-paper" v-html="authLetterPreviewHtml"></div>
                            </FixedWidthScaler>
                          </div>
                          <div class="text-caption text-center text-grey mt-2">
                            <v-icon size="small" class="mr-1">mdi-information-outline</v-icon>此為系統帶入測試資料後的預覽結果。簽名圖片僅供示意。
                          </div>
                          <div class="text-caption text-center text-grey">
                            預覽依實際輸出寬度 {{ AUTH_LETTER_OUTPUT_WIDTH }}px（A4 寬）排版，目前縮放 {{ Math.round(authPreviewScale * 100) }}%；高度隨內容延伸，與受託人簽署後產出的圖檔比例一致。
                          </div>
                        </div>

                        <!-- ====== 授權流程測試：以目前範本實際產生並寄出測試授權書 ====== -->
                        <template v-if="isAdmin">
                          <v-divider class="my-6"></v-divider>
                          <div class="auth-test-panel">
                            <div class="d-flex align-center flex-wrap mb-1">
                              <v-icon start color="deep-purple">mdi-test-tube</v-icon>
                              <span class="text-subtitle-1 font-weight-bold">授權流程測試</span>
                            </div>

                            <v-row dense>
                              <v-col cols="12" md="6">
                                <v-combobox v-model="authTest.emails" :items="authTestRecipientItems"
                                  item-title="title" item-value="value" :return-object="false"
                                  label="測試收件人"
                                  variant="outlined" density="compact" prepend-inner-icon="mdi-email-lock"
                                  multiple chips closable-chips clearable
                                  :loading="authTest.loadingCandidates" :disabled="isAuthTestBusy" hide-details="auto"
                                  :error-messages="authTestInvalidEmails.length ? [`Email 格式不正確：${authTestInvalidEmails.join('、')}`] : []">
                                  <template v-slot:item="{ props: itemProps, item }">
                                    <v-list-item v-bind="itemProps" :title="item.raw.name" :subtitle="item.raw.email || '未設定 Email'"
                                      :disabled="!item.raw.hasEmail">
                                      <template v-slot:prepend>
                                        <v-icon size="small" :color="item.raw.hasEmail ? 'primary' : 'grey'">
                                          {{ item.raw.hasEmail ? 'mdi-account-check-outline' : 'mdi-account-off-outline' }}
                                        </v-icon>
                                      </template>
                                    </v-list-item>
                                  </template>
                                  <template v-slot:append-inner>
                                    <v-btn size="x-small" variant="text" color="primary" class="mr-1"
                                      :disabled="isAuthTestBusy || !authTestRecipientItems.some(i => i.hasEmail)"
                                      @mousedown.prevent @click.stop="selectAllAuthTestRecipients">全選</v-btn>
                                  </template>
                                </v-combobox>
                              </v-col>
                              <v-col cols="12" md="6">
                                <v-autocomplete v-model="authTest.unitId" :items="authTest.units" label="測試戶別"
                                  variant="outlined" density="compact" prepend-inner-icon="mdi-home-search-outline" clearable
                                  :loading="authTest.loadingUnits" :disabled="isAuthTestBusy" hide-details="auto"></v-autocomplete>
                              </v-col>
                            </v-row>

                            <!-- 範例資料（可自訂，預設與上方預覽相同） -->
                            <v-expansion-panels variant="accordion" class="my-3 auth-test-sample-panels">
                              <v-expansion-panel elevation="0">
                                <v-expansion-panel-title class="text-caption">
                                  <v-icon size="small" color="primary" class="mr-2">mdi-account-edit-outline</v-icon>
                                  <span class="font-weight-medium">範例資料</span>
                                  <span class="text-grey-darken-1 ml-2">{{ authTest.sample.委託人姓名 }} → {{ authTest.sample.受託人姓名 }}</span>
                                </v-expansion-panel-title>
                                <v-expansion-panel-text>
                                  <v-row dense>
                                    <v-col cols="12" md="6">
                                      <div class="text-caption font-weight-bold text-primary mb-1">委託人（屋主）</div>
                                      <v-text-field v-model="authTest.sample.委託人姓名" label="姓名" variant="outlined" density="compact" hide-details class="mb-2" :disabled="isAuthTestBusy"></v-text-field>
                                      <v-text-field v-model="authTest.sample.委託人電話" label="聯絡電話" variant="outlined" density="compact" hide-details class="mb-2" :disabled="isAuthTestBusy"></v-text-field>
                                      <v-text-field v-model="authTest.sample.委託人身分證" label="身分證字號" variant="outlined" density="compact" hide-details class="mb-2" :disabled="isAuthTestBusy"></v-text-field>
                                      <v-text-field v-model="authTest.sample.委託人戶籍地" label="戶籍地址" variant="outlined" density="compact" hide-details :disabled="isAuthTestBusy"></v-text-field>
                                    </v-col>
                                    <v-col cols="12" md="6">
                                      <div class="text-caption font-weight-bold text-teal mb-1">受託人</div>
                                      <v-text-field v-model="authTest.sample.受託人姓名" label="姓名" variant="outlined" density="compact" hide-details class="mb-2" :disabled="isAuthTestBusy"></v-text-field>
                                      <v-text-field v-model="authTest.sample.受託人電話" label="聯絡電話" variant="outlined" density="compact" hide-details class="mb-2" :disabled="isAuthTestBusy"></v-text-field>
                                      <v-text-field v-model="authTest.sample.受託人身分證" label="身分證字號" variant="outlined" density="compact" hide-details class="mb-2" :disabled="isAuthTestBusy"></v-text-field>
                                      <v-text-field v-model="authTest.sample.受託人戶籍地" label="戶籍地址" variant="outlined" density="compact" hide-details class="mb-2" :disabled="isAuthTestBusy"></v-text-field>
                                      <v-combobox v-model="authTest.sample.受託人關係" :items="AUTH_TEST_RELATION_OPTIONS" label="與委託人關係" variant="outlined" density="compact" hide-details :disabled="isAuthTestBusy"></v-combobox>
                                    </v-col>
                                  </v-row>
                                  <div class="d-flex justify-end mt-2">
                                    <v-btn size="x-small" variant="text" color="grey-darken-1" prepend-icon="mdi-restore" :disabled="isAuthTestBusy" @click="resetAuthTestSample">還原預設</v-btn>
                                  </div>
                                </v-expansion-panel-text>
                              </v-expansion-panel>
                            </v-expansion-panels>

                            <v-checkbox v-model="authTest.autoComplete" density="compact" hide-details class="mb-2" :disabled="isAuthTestBusy">
                              <template v-slot:label>
                                <span class="text-body-2">自動模擬受託人簽署</span>
                              </template>
                            </v-checkbox>

                            <div class="d-flex flex-wrap align-center ga-2 mb-3">
                              <v-btn color="deep-purple" prepend-icon="mdi-email-fast-outline"
                                :loading="authTest.sending" :disabled="!canRunAuthTest || authTest.runningFlow || authTest.cleaning"
                                @click="sendTestAuthLetterNow">
                                寄出測試授權書
                              </v-btn>
                              <v-btn color="primary" variant="tonal" prepend-icon="mdi-play-circle-outline"
                                :loading="authTest.runningFlow" :disabled="!canRunAuthTest || authTest.sending || authTest.cleaning"
                                @click="runAuthFlowTest">
                                完整流程測試
                              </v-btn>
                              <v-btn variant="text" color="grey-darken-1" prepend-icon="mdi-broom"
                                :loading="authTest.cleaning" :disabled="isAuthTestBusy"
                                @click="cleanupAuthTestData">
                                清除測試資料
                              </v-btn>
                              <v-spacer></v-spacer>
                              <v-btn v-if="authTest.lastImage" size="small" variant="text" color="primary" prepend-icon="mdi-download"
                                @click="downloadAuthTestImage">下載圖檔</v-btn>
                            </div>

                            <!-- 執行步驟結果 -->
                            <v-sheet v-if="authTest.steps.length" border rounded class="pa-3 mb-3">
                              <div v-for="(step, idx) in authTest.steps" :key="idx" class="d-flex align-start text-caption py-1">
                                <v-progress-circular v-if="step.status === 'running'" indeterminate size="14" width="2" color="primary" class="mr-2 mt-1"></v-progress-circular>
                                <v-icon v-else size="16" :color="authTestStatusColor(step.status)" class="mr-2 mt-1">{{ authTestStatusIcon(step.status) }}</v-icon>
                                <div>
                                  <span class="font-weight-medium mr-2">{{ step.label }}</span>
                                  <span class="text-medium-emphasis">{{ step.message }}</span>
                                </div>
                              </div>
                            </v-sheet>

                            <!-- 最近一次產生的圖檔 -->
                            <div v-if="authTest.lastImage">
                              <div class="text-caption text-grey mb-1">
                                <v-icon size="small" class="mr-1">mdi-image-check-outline</v-icon>
                                {{ authTest.lastFileName }}
                              </div>
                              <div class="auth-preview-stage">
                                <img :src="authTest.lastImage" alt="測試授權書" class="auth-test-result-img">
                              </div>
                            </div>
                          </div>
                        </template>
                      </v-card-text>
                    </v-card>
                  </v-window-item>

                  <!-- Tab 3: 預約頁面設定 -->
                  <v-window-item value="content" transition="fade-transition" reverse-transition="fade-transition">

                    <!-- ====== 全建案共用：預約欄位標籤自訂 ====== -->
                    <v-sheet v-if="projectSettings.fieldLabels" border rounded class="pa-4 mb-6 field-labels-block">
                      <div class="d-flex align-center mb-1">
                        <v-icon color="primary" class="mr-2" size="small">mdi-form-textbox</v-icon>
                        <span class="text-subtitle-1 font-weight-bold">預約欄位標籤自訂</span>
                        <v-chip size="x-small" color="primary" variant="tonal" class="ml-2">全建案共用</v-chip>
                        <v-spacer></v-spacer>
                        <v-btn size="x-small" variant="text" color="grey-darken-1"
                          prepend-icon="mdi-restore" @click="resetAllFieldLabels">全部清空</v-btn>
                      </div>
                      <p class="text-caption text-grey-darken-1 mb-3">
                        留空即沿用預設文字；hint 留空時前台不顯示提示。此設定不分預約項目，整個建案共用。
                      </p>

                      <v-expansion-panels multiple variant="accordion" class="field-labels-panels">
                        <v-expansion-panel v-for="group in BOOKING_FIELD_LABEL_GROUPS" :key="group.group"
                          elevation="0">
                          <v-expansion-panel-title class="text-caption">
                            <v-icon size="small" color="primary" class="mr-2">mdi-form-textbox</v-icon>
                            <span class="font-weight-bold text-primary">{{ group.group }}</span>
                            <span class="text-grey-darken-1 ml-2">（{{ group.fields.length }} 個欄位）</span>
                            <v-chip v-if="customizedLabelCount(group) > 0" size="x-small" color="orange"
                              variant="tonal" class="ml-2">
                              已自訂 {{ customizedLabelCount(group) }} 項
                            </v-chip>
                          </v-expansion-panel-title>
                          <v-expansion-panel-text>
                            <v-table density="compact" class="field-labels-table">
                              <thead>
                                <tr>
                                  <th style="width: 28%;" class="text-caption">原本標籤</th>
                                  <th class="text-caption">自訂標籤</th>
                                  <th class="text-caption">修改提示文字</th>
                                </tr>
                              </thead>
                              <tbody>
                                <tr v-for="f in group.fields" :key="f.key">
                                  <td class="text-body-2 text-grey-darken-2">{{ f.defaultLabel }}</td>
                                  <td>
                                    <v-text-field
                                      v-model="projectSettings.fieldLabels[f.key].label"
                                      :placeholder="f.defaultLabel"
                                      variant="plain" density="compact" hide-details
                                      single-line clearable></v-text-field>
                                  </td>
                                  <td>
                                    <v-text-field
                                      v-model="projectSettings.fieldLabels[f.key].hint"
                                      placeholder="（留空不顯示）"
                                      variant="plain" density="compact" hide-details
                                      single-line clearable></v-text-field>
                                  </td>
                                </tr>
                              </tbody>
                            </v-table>
                          </v-expansion-panel-text>
                        </v-expansion-panel>
                      </v-expansion-panels>
                    </v-sheet>
                    <!-- ====== /預約欄位標籤自訂 ====== -->

                    <div v-if="!projectSettings.bookingMenu || projectSettings.bookingMenu.length === 0"
                      class="text-center text-grey pa-6 border rounded border-dashed my-6">
                      <v-icon size="48" color="grey-lighten-1" class="mb-2">mdi-file-tree</v-icon>
                      <p>尚未建立預約選單結構，請先至「預約選單與人員」分頁新增預約項目。</p>
                    </div>
                    <div v-else>
                      <p class="text-subtitle-1 font-weight-bold mb-2">請選擇要設定的預約項目：</p>
                      <v-chip-group v-model="selectedBookingItemForSetting"
                        selected-class="bg-primary text-white font-weight-bold"
                        mandatory column class="mb-2">
                        <v-chip v-for="item in activeBookingMenu" :key="item.title" :value="item.title"
                          variant="outlined" size="large"
                          :prepend-icon="selectedBookingItemForSetting === item.title ? 'mdi-check-circle' : undefined"
                          :append-icon="isItemHiddenFromCustomer(item.title) ? 'mdi-eye-off' : undefined">{{
                            item.title }}</v-chip>
                      </v-chip-group>

                      <!-- 目前設定項目醒目提示：讓用戶捲動時也清楚知道正在設定哪個預約項目 -->
                      <v-sheet v-if="selectedBookingItemForSetting"
                        color="primary" rounded="lg" class="d-flex align-center px-4 py-3 mb-5 current-setting-banner"
                        elevation="2">
                        <v-icon color="white" class="mr-2">mdi-cog</v-icon>
                        <span class="text-white">目前正在設定：</span>
                        <span class="text-white text-h6 font-weight-bold ml-1">{{ selectedBookingItemForSetting }}</span>
                      </v-sheet>

                      <div
                        v-if="selectedBookingItemForSetting && projectSettings.pageSettingsByItem && projectSettings.pageSettingsByItem[selectedBookingItemForSetting]">

                        <!-- 客戶可見開關：控制此預約項目是否顯示在客戶預約頁面的服務選單 -->
                        <v-sheet
                          :color="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].visibleToCustomer !== false ? 'green-lighten-5' : 'grey-lighten-3'"
                          rounded="lg" class="px-4 py-2 mb-4 d-flex align-center flex-wrap" border>
                          <v-switch
                            :model-value="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].visibleToCustomer !== false"
                            color="green" inset hide-details density="compact" class="flex-grow-0"
                            :loading="itemVisibilitySaving ? 'warning' : false"
                            :disabled="itemVisibilitySaving"
                            @update:model-value="toggleItemVisibility(selectedBookingItemForSetting, $event)">
                          </v-switch>
                          <span class="font-weight-bold ml-2"
                            :class="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].visibleToCustomer !== false ? 'text-green-darken-2' : 'text-grey-darken-1'">
                            <v-icon size="small" class="mr-1">
                              {{ projectSettings.pageSettingsByItem[selectedBookingItemForSetting].visibleToCustomer !== false ? 'mdi-eye' : 'mdi-eye-off' }}
                            </v-icon>
                            {{ projectSettings.pageSettingsByItem[selectedBookingItemForSetting].visibleToCustomer !== false ? '客戶可以看到此預約項目' : '已對客戶隱藏此預約項目' }}
                          </span>
                          <span class="text-caption text-grey-darken-1 ml-3">
                            批次到達開放時間後，系統會在約 1 分鐘內自動開啟客戶可見；開放後仍可手動隱藏。切換後立即生效，不需按「儲存設定」。
                          </span>
                        </v-sheet>

                        <v-text-field
                          v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].pageTitle"
                          label="預約頁面大標題" variant="outlined" density="compact" hint="顯示在預約頁面最上方的標題文字" persistent-hint
                          class="mt-2"></v-text-field>



                        <p class="text-subtitle-1 font-weight-bold mb-2">預約說明設定</p>
                        <v-switch
                          v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.alert.show"
                          label="顯示預約說明" color="primary" inset
                          @update:model-value="(val) => { if (!val) projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.alert.showConfirmation = false; }"></v-switch>
                        <v-switch
                          v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.alert.showConfirmation"
                          label="須勾選「我已閱讀」後才可開始預約" color="primary" inset persistent-hint
                          :disabled="!projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.alert.show"></v-switch>
                        <v-text-field
                          v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.alert.title"
                          label="預約說明標題" variant="outlined" density="compact" class="mt-2"
                          :disabled="!projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.alert.show"></v-text-field>
                        <div class="d-flex align-center"> <label class="v-label text-caption">提示框內容</label>
                          <v-btn size="x-small" variant="tonal" @click="applyTemplate('alertText')"
                            :disabled="!projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.alert.show"
                            class="ml-4">套用範本</v-btn>
                        </div>
                        <RichTextEditor
                          v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.alert.text"
                          class="mb-4"
                          :disabled="!projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.alert.show" />

                        <v-divider class="my-6"></v-divider>

                        <!-- 聯絡資訊設定 -->
                        <p class="text-subtitle-1 font-weight-bold mb-2">聯絡資訊設定</p>
                        <v-alert type="warning" variant="tonal" density="compact" class="mb-4" border="start">
                          此處設定的聯絡單位名稱及電話，將會顯示於<strong>公開預約網站頁面</strong>及系統發送的<strong>通知 EMAIL</strong> 中，請確認資訊正確。
                        </v-alert>
                        <v-text-field
                          v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.contact.name"
                          label="聯絡單位名稱" variant="outlined" density="compact"></v-text-field>
                        <v-text-field
                          v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.contact.phone"
                          label="聯絡電話" variant="outlined" density="compact" class="mt-2"></v-text-field>

                        <v-divider class="my-6"></v-divider>

                        <div class="d-flex align-center mt-2"> <label class="v-label text-caption">招呼語</label>
                          <v-btn size="x-small" variant="tonal" @click="applyTemplate('greeting')"
                            class="ml-4">套用範本</v-btn>
                        </div>
                        <RichTextEditor
                          v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.greeting"
                          class="mb-4" />
                        <div class="d-flex align-center"> <label class="v-label text-caption">內文說明</label>
                          <v-btn size="x-small" variant="tonal" @click="applyTemplate('body')" class="ml-4">套用範本</v-btn>
                        </div>
                        <RichTextEditor
                          v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.body"
                          class="mb-4" />
                        <div class="d-flex align-center"> <label class="v-label text-caption">頁尾文字</label>
                          <v-btn size="x-small" variant="tonal" @click="applyTemplate('footer')"
                            class="ml-4">套用範本</v-btn>
                        </div>
                        <RichTextEditor
                          v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.footer"
                          class="mb-4" />
                        <div class="d-flex align-center"> <label class="v-label text-caption">結束語</label>
                          <v-btn size="x-small" variant="tonal" @click="applyTemplate('closingText')"
                            class="ml-4">套用範本</v-btn>
                        </div>
                        <RichTextEditor
                          v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.closingText"
                          class="mb-4" />

                        <v-divider class="my-6"></v-divider>

                        <!-- 日期選擇提醒事項 -->
                        <p class="text-subtitle-1 font-weight-bold mb-2">
                          <v-icon start size="small" color="warning">mdi-calendar-alert</v-icon>
                          日期選擇提醒事項
                        </p>
                        <p class="text-caption text-grey-darken-1 mb-2">
                          此內容將顯示在前台「步驟二：選擇預約日期」的日期選擇器上方，以醒目的提示框呈現。
                        </p>
                        <v-switch
                          v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.datePickerReminder.show"
                          label="顯示日期選擇提醒事項" color="warning" inset hide-details class="mb-2"></v-switch>
                        <RichTextEditor
                          v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.datePickerReminder.content"
                          class="mb-4"
                          :disabled="!projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.datePickerReminder.show" />

                        <v-divider class="my-6"></v-divider>

                        <div class="d-flex justify-space-between align-center mb-2">
                          <p class="text-subtitle-1 font-weight-bold">常見問答 (FAQ) 設定</p>
                          <v-btn color="primary" size="small" @click="addFaqItem" prepend-icon="mdi-plus">新增問答</v-btn>
                        </div>
                        <div
                          v-if="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.faq.length === 0"
                          class="text-center text-grey pa-4 border rounded">
                          點擊「新增問答」來建立 FAQ
                        </div>
                        <div v-else>
                          <v-sheet
                            v-for="(item, index) in projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.faq"
                            :key="index" border rounded class="pa-4 mb-4 faq-panel">
                            <div class="d-flex justify-space-between align-center mb-3">
                              <span class="font-weight-bold">問題 {{ index + 1 }}</span>
                              <v-btn icon="mdi-delete-outline" variant="text" color="error" size="small"
                                @click="removeFaqItem(index)"></v-btn>
                            </div>
                            <div class="d-flex justify-space-between align-center mb-1">
                              <label class="v-label text-caption">問題 (Q)</label>
                            </div>
                            <RichTextEditor v-model="item.q" class="mb-3"></RichTextEditor>

                            <div class="d-flex justify-space-between align-center mt-2 mb-1">
                              <label class="v-label text-caption">回答 (A)</label>
                            </div>
                            <RichTextEditor v-model="item.a" class="mt-1"></RichTextEditor>
                          </v-sheet>

                          <!-- 底部新增按鈕：問答多時免捲回頂端，可直接於下方繼續新增 -->
                          <div class="d-flex justify-center mt-2">
                            <v-btn color="primary" variant="flat" size="small" @click="addFaqItem"
                              prepend-icon="mdi-plus">新增問答</v-btn>
                          </div>
                        </div>



                        <p class="text-h6 font-weight-bold mb-2">附件管理 (公開預約頁)</p>
                        <v-alert type="info" variant="tonal" density="compact" border="start" class="mb-4">
                          下方「建案附件庫」為本建案所有預約項目<strong>共用</strong>。上傳後直接在清單中<strong>勾選</strong>要顯示於目前預約項目的附件。
                        </v-alert>

                        <!-- ====== 中樞：建案附件庫（共用） ====== -->
                        <v-sheet border rounded class="pa-4 mb-6">
                          <p class="text-subtitle-1 font-weight-bold mb-2">
                            <v-icon start size="small" color="indigo">mdi-folder-multiple-outline</v-icon>
                            建案附件庫（所有預約項目共用）
                          </p>

                          <v-file-input v-model="filesToUpload" label="選擇要上傳的附件 (圖片或 PDF)" multiple accept="image/*,.pdf"
                            variant="outlined" density="compact" prepend-icon="mdi-paperclip" chips show-size counter
                            class="mb-2"></v-file-input>

                          <v-btn color="indigo" variant="flat" @click="uploadAttachments"
                            :loading="isUploadingAttachments" :disabled="!filesToUpload || filesToUpload.length === 0"
                            prepend-icon="mdi-upload" class="mb-4">
                            上傳至附件庫
                          </v-btn>

                          <v-divider class="mb-3"></v-divider>

                          <!-- 整合版：附件庫清單 ＋ 目前預約項目顯示勾選，同一清單完成所有操作 -->
                          <v-switch
                            v-model="projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.showAttachments"
                            label="在此預約項目的公開預約頁顯示附件區塊" color="primary" inset
                            hint="啟用後，下方勾選的附件將顯示在此預約項目的頁面供客戶下載" persistent-hint
                            class="mb-4"></v-switch>

                          <p class="text-subtitle-2 font-weight-medium mb-2">附件庫檔案（勾選＝顯示於此預約項目）：</p>
                          <div
                            v-if="!projectSettings.attachmentLibrary || projectSettings.attachmentLibrary.length === 0"
                            class="text-center text-grey pa-4 border rounded border-dashed">
                            附件庫尚無任何檔案
                          </div>
                          <v-list v-else density="compact" class="border rounded pa-0">
                            <template v-for="(item, index) in projectSettings.attachmentLibrary"
                              :key="item.path || item.url || index">
                              <v-list-item>
                                <template v-slot:prepend>
                                  <v-checkbox-btn
                                    :model-value="isAttachmentSelected(item)"
                                    @update:model-value="(val) => toggleAttachmentSelection(item, val)"
                                    :disabled="!projectSettings.pageSettingsByItem[selectedBookingItemForSetting].intro.showAttachments"
                                    class="mr-1 flex-grow-0"></v-checkbox-btn>
                                  <v-icon color="red"
                                    v-if="item.name.toLowerCase().endsWith('.pdf')">mdi-file-pdf-box</v-icon>
                                  <v-icon color="grey-darken-1" v-else>mdi-image-outline</v-icon>
                                </template>
                                <v-list-item-title>
                                  <a :href="item.url" target="_blank" rel="noopener noreferrer"
                                    class="text-decoration-none text-primary">{{ item.name }}</a>
                                </v-list-item-title>
                                <template v-slot:append>
                                  <v-btn icon="mdi-delete-outline" variant="text" color="error" size="small"
                                    @click="deleteAttachment(index)" :loading="isDeletingAttachment === index"></v-btn>
                                </template>
                              </v-list-item>
                              <v-divider
                                v-if="index < projectSettings.attachmentLibrary.length - 1"></v-divider>
                            </template>
                          </v-list>
                        </v-sheet>

                      </div>
                    </div>

                  </v-window-item>

                  <!-- Tab 4: 驗屋報告上傳設定 -->
                  <v-window-item value="report-settings" transition="fade-transition"
                    reverse-transition="fade-transition">
                    <p class="text-h6 font-weight-bold mb-4">上傳頁面設定</p>

                    <v-switch v-model="projectSettings.showReportUploadButton" label="啟用上傳驗屋報告功能" color="primary" inset
                      hint="啟用後，客戶在預約頁面可以看到「上傳驗屋報告」的按鈕" persistent-hint class="mt-4"></v-switch>

                    <!-- 管理員專屬欄位區塊 -->
                    <v-sheet v-if="isAdmin" class="admin-only-section pa-4 mb-4 mt-6" border rounded>
                      <div class="d-flex align-center mb-4">
                        <v-icon color="amber-darken-2" class="mr-2">mdi-shield-crown-outline</v-icon>
                        <span class="text-subtitle-1 font-weight-bold">管理員專屬設定</span>
                        <v-chip size="x-small" color="amber-darken-2" variant="flat" class="ml-2 text-white">Admin
                          Only</v-chip>
                      </div>

                      <p class="text-subtitle-1 font-weight-bold mb-2">驗屋報告上傳網址</p>
                      <v-text-field v-model="projectSettings.reportSettings.uploadReminderEmail.uploadUrl"
                        variant="outlined" density="compact" class="mt-1" placeholder="輸入驗屋報告上傳網址"></v-text-field>

                      <p class="text-subtitle-1 font-weight-bold mt-4 mb-2">驗屋報告資料夾</p>
                      <v-text-field v-model="projectSettings.reportSettings.reportDataFolderUrl" variant="outlined"
                        density="compact" class="mt-1" placeholder="輸入驗屋報告雲端資料夾位置"></v-text-field>

                      <p class="text-subtitle-1 font-weight-bold mt-4 mb-2">LINE驗屋小助理Channel access token</p>
                      <v-text-field v-model="projectSettings.lineChannelAccessTokenSecretName" variant="outlined"
                        density="compact" class="mt-1" placeholder="輸入 Secret Manager 中的密鑰名稱"
                        hint="請輸入用於獲取 LINE Token 的 Secret Name (例如: FUYU141_LINE_TOKEN)" persistent-hint></v-text-field>

                      <p class="text-subtitle-1 font-weight-bold mt-4 mb-2">驗屋報告模板</p>
                      <v-text-field v-model="projectSettings.inspectionReportTemplateUrl" variant="outlined"
                        density="compact" class="mt-1" placeholder="輸入驗屋報告 Google Slides 模板的 URL"
                        hint="用於自動產製 PDF 報告的樣板 (需包含佔位符)" persistent-hint></v-text-field>
                    </v-sheet>

                    <v-divider class="my-6"></v-divider>

                    <p class="text-subtitle-1 font-weight-bold mb-2">上傳頁說明</p>
                    <RichTextEditor v-model="projectSettings.reportUploadIntro.body" class="mb-6" />

                    <v-divider class="my-6"></v-divider>

                    <p class="text-subtitle-1 font-weight-bold mb-2">資格驗證欄位文字</p>
                    <p class="text-body-2 text-medium-emphasis mb-3">
                      設定上傳頁步驟一「資格驗證」輸入框顯示的欄位名稱與提示文字。
                    </p>
                    <v-row>
                      <v-col cols="12" sm="6">
                        <v-text-field v-model="projectSettings.reportUploadIntro.idFieldLabel"
                          label="欄位名稱 (Label)" variant="outlined" density="compact"
                          placeholder="身分證或驗證碼" persistent-placeholder
                          hint="留空時顯示預設「身分證或驗證碼」" persistent-hint></v-text-field>
                      </v-col>
                      <v-col cols="12" sm="6">
                        <v-text-field v-model="projectSettings.reportUploadIntro.idFieldPlaceholder"
                          label="提示文字 (Placeholder)" variant="outlined" density="compact"
                          placeholder="例如：請輸入買方身分證字號" persistent-placeholder
                          hint="顯示在輸入框內的灰色提示文字，可留空" persistent-hint></v-text-field>
                      </v-col>
                    </v-row>

                    <v-divider class="my-6"></v-divider>

                    <div class="d-flex align-center mb-2">
                      <p class="text-subtitle-1 font-weight-bold">上傳須知提示框</p>
                      <v-btn size="small" variant="tonal" class="ml-4" @click="isAlertPreviewDialogVisible = true"
                        prepend-icon="mdi-eye-outline">預覽</v-btn>
                    </div>
                    <v-switch v-model="projectSettings.reportUploadIntro.alert.show" label="顯示提示框" color="primary"
                      inset></v-switch>
                    <v-text-field v-model="projectSettings.reportUploadIntro.alert.title" label="提示框標題"
                      variant="outlined" density="compact" class="mt-4"
                      :disabled="!projectSettings.reportUploadIntro.alert.show"></v-text-field>
                    <v-row class="mt-2">
                      <v-col cols="12" sm="6">
                        <v-select v-model="projectSettings.reportUploadIntro.alert.type"
                          :items="['info', 'success', 'warning', 'error']" label="提示框樣式 (Type)" variant="outlined"
                          density="compact" :disabled="!projectSettings.reportUploadIntro.alert.show"></v-select>
                      </v-col>
                      <v-col cols="12" sm="6">
                        <v-select v-model="projectSettings.reportUploadIntro.alert.color"
                          :items="['primary', 'info', 'success', 'warning', 'error', 'red', 'blue']"
                          label="提示框顏色 (Color)" variant="outlined" density="compact"
                          :disabled="!projectSettings.reportUploadIntro.alert.show"></v-select>
                      </v-col>
                    </v-row>
                    <label class="v-label text-caption mt-2">提示框內容</label>
                    <RichTextEditor v-model="projectSettings.reportUploadIntro.alert.text" class="mt-2 mb-6"
                      :disabled="!projectSettings.reportUploadIntro.alert.show" />

                    <v-divider class="my-8"></v-divider>

                    <p class="text-h6 font-weight-bold mb-4">自動化提醒設定</p>

                    <p class="text-subtitle-1 font-weight-bold mb-2">提醒上傳驗屋報告</p>

                    <p class="text-body-2 text-medium-emphasis mb-3">
                      請先選擇要發送提醒的「預約項目」，再勾選該項目下適用的「選擇方式」。未勾選任何選擇方式的預約項目視為不發送提醒。
                    </p>

                    <div v-if="activeBookingMenu.length === 0"
                      class="text-body-2 text-medium-emphasis mb-4 pa-3 bg-grey-lighten-4 rounded">
                      請先至『預約選單與人員』分頁建立預約項目及選擇方式
                    </div>

                    <v-card v-for="item in activeBookingMenu" :key="`reminder-${item.title}`" variant="outlined"
                      class="mb-3">
                      <v-card-text class="py-3">
                        <div class="d-flex align-center mb-2">
                          <v-icon size="small" class="mr-2" color="primary">mdi-calendar-check</v-icon>
                          <span class="text-subtitle-2 font-weight-bold">預約項目：{{ item.title }}</span>
                        </div>
                        <div
                          v-if="!item.methods || item.methods.filter(m => !m.deleted).length === 0"
                          class="text-body-2 text-medium-emphasis pl-6">
                          此預約項目尚未建立選擇方式
                        </div>
                        <div v-else class="d-flex flex-wrap pl-6">
                          <v-checkbox
                            v-for="method in item.methods.filter(m => !m.deleted)"
                            :key="`${item.title}-${method.title}`"
                            :label="method.title"
                            :value="method.title"
                            :model-value="getReminderMethodsForType(item.title)"
                            @update:model-value="val => setReminderMethodsForType(item.title, val)"
                            density="compact" hide-details class="mr-4"></v-checkbox>
                        </div>
                      </v-card-text>
                    </v-card>

                    <v-combobox v-model="projectSettings.reportSettings.uploadReminderDays"
                      :items="[7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]" label="驗屋完成後，間隔幾天後發送通知"
                      hint="可多選或手動輸入天數後按 Enter" persistent-hint multiple chips closable-chips variant="outlined"
                      density="compact"></v-combobox>

                    <p class="text-subtitle-1 font-weight-bold mt-6 mb-2">通知方式</p>
                    <div>
                      <v-checkbox v-model="projectSettings.reportSettings.uploadReminderMethods" label="Email"
                        value="EMAIL" density="compact" hide-details class="d-inline-block mr-4"></v-checkbox>
                      <v-checkbox v-model="projectSettings.reportSettings.uploadReminderMethods" label="LINE(功能尚未開放)"
                        value="LINE" density="compact" hide-details class="d-inline-block"></v-checkbox>
                    </div>



                    <p class="text-subtitle-1 font-weight-bold mt-6 mb-2">客戶未上傳報告 - 每日提醒排程</p>
                    <p class="text-body-2 text-medium-emphasis mb-4">
                      設定每日自動檢查並發送提醒的固定時間點。
                    </p>
                    <v-sheet border rounded class="pa-4">
                      <v-switch v-model="projectSettings.reportSettings.uploadReminderSchedule.enabled" label="啟用每日提醒排程"
                        color="primary" inset hide-details class="mb-2"></v-switch>
                      <v-text-field v-model="projectSettings.reportSettings.uploadReminderSchedule.time" label="每日提醒時間"
                        type="time" density="compact" variant="outlined" hide-details
                        :disabled="!projectSettings.reportSettings.uploadReminderSchedule.enabled"
                        style="max-width: 150px;"></v-text-field>
                    </v-sheet>

                    <v-btn @click="runManualTrigger" :loading="isTesting" color="error" variant="elevated" class="ma-4">
                      <v-icon start>mdi-send-clock-outline</v-icon>
                      手動提醒
                    </v-btn>

                    <v-divider class="my-6"></v-divider>

                    <div class="d-flex align-center justify-space-between mb-2">
                      <p class="text-subtitle-1 font-weight-bold mb-0">未上傳驗屋報告 EMAIL 通知格式</p>
                      <v-btn size="small" variant="tonal" color="primary" prepend-icon="mdi-eye-outline"
                        @click="isEmailPreviewDialogVisible = true">預覽 EMAIL</v-btn>
                    </div>
                    <p class="text-body-2 text-medium-emphasis mb-4">
                      若您需要協助設定請洽詢ANXI安熙系統管理員。
                    </p>
                    <div class="d-flex align-center">
                      <label class="v-label text-caption">主旨</label>
                      <v-btn size="x-small" variant="tonal" @click="applyTemplate('uploadReminderEmailSubject')"
                        class="ml-4">套用範本</v-btn>
                    </div>
                    <v-text-field v-model="projectSettings.reportSettings.uploadReminderEmail.subject"
                      variant="outlined" density="compact" class="mt-1"></v-text-field>

                    <div class="d-flex align-center mt-4">
                      <label class="v-label text-caption">內文</label>
                      <v-btn size="x-small" variant="tonal" @click="applyTemplate('uploadReminderEmailBody')"
                        class="ml-4">套用範本</v-btn>
                    </div>
                    <RichTextEditor v-model="projectSettings.reportSettings.uploadReminderEmail.body" class="mt-1"
                      :placeholders="emailPlaceholders" />

                    <div class="d-flex align-center mt-4">
                      <label class="v-label text-caption">提醒</label>
                      <v-btn size="x-small" variant="tonal" @click="applyTemplate('uploadReminderEmailReminder')"
                        class="ml-4">套用範本</v-btn>
                    </div>
                    <RichTextEditor v-model="projectSettings.reportSettings.uploadReminderEmail.reminder" class="mt-1"
                      :placeholders="emailPlaceholders" />





                    <!-- Email 預覽 Dialog -->
                    <v-dialog v-model="isEmailPreviewDialogVisible" max-width="700px">
                      <v-card>
                        <v-card-title class="bg-grey-darken-3 text-white d-flex align-center">
                          <v-icon start>mdi-email-outline</v-icon>
                          EMAIL 預覽
                          <v-spacer></v-spacer>
                          <v-btn icon variant="text" @click="isEmailPreviewDialogVisible = false">
                            <v-icon color="white">mdi-close</v-icon>
                          </v-btn>
                        </v-card-title>
                        <v-card-text class="pa-0">
                          <!-- 主旨預覽 -->
                          <div class="pa-4 bg-grey-lighten-4 border-b">
                            <div class="d-flex align-center mb-1">
                              <span class="text-caption text-grey-darken-1 mr-2">主旨：</span>
                              <span class="text-body-2 font-weight-bold">{{ emailPreviewSubject }}</span>
                            </div>
                            <div class="d-flex align-center">
                              <span class="text-caption text-grey-darken-1 mr-2">收件人：</span>
                              <span class="text-caption">wang@example.com</span>
                            </div>
                          </div>
                          <!-- 內文預覽 -->
                          <div class="email-preview-wrapper" v-html="emailPreviewHtml"></div>
                        </v-card-text>
                        <v-divider></v-divider>
                        <v-card-actions class="pa-3 bg-grey-lighten-4">
                          <v-alert type="info" variant="tonal" density="compact" class="flex-grow-1 mr-2"
                            style="font-size: 12px;">
                            <v-icon start size="small">mdi-information-outline</v-icon>
                            此為測試資料預覽，實際發送時將帶入用戶真實資料。
                          </v-alert>
                          <v-btn color="primary" variant="flat" @click="isEmailPreviewDialogVisible = false">關閉</v-btn>
                        </v-card-actions>
                      </v-card>
                    </v-dialog>

                    <v-divider class="my-8"></v-divider>

                    <p class="text-h6 font-weight-bold mb-4">排程設定</p>

                    <!-- 驗屋報告未下載通知 -->
                    <v-card variant="outlined" class="mb-4">
                      <v-card-title class="bg-grey-lighten-4 d-flex align-center">
                        <v-icon start color="green">mdi-bell-ring-outline</v-icon>
                        驗屋報告未下載通知
                      </v-card-title>
                      <v-card-text class="pa-4">
                        <v-alert type="info" variant="tonal" density="compact" class="mb-4" border="start">
                          設定系統每週固定檢查的時間點。當系統發現有報告未下載時，將會透過 LINE 觸發通知給有權限的人員。
                        </v-alert>

                        <v-sheet border rounded class="pa-4">
                          <div v-for="day in weekDays" :key="day.key" class="d-flex align-center my-2">
                            <v-checkbox
                              v-model="projectSettings.reportSettings.notDownloadedReminderSchedule[day.key].enabled"
                              :label="day.label" density="compact" hide-details class="flex-shrink-0"
                              style="width: 120px;"></v-checkbox>

                            <v-select
                              v-model="projectSettings.reportSettings.notDownloadedReminderSchedule[day.key].time"
                              :items="scheduleTimeOptions" density="compact" variant="outlined" hide-details
                              :disabled="!projectSettings.reportSettings.notDownloadedReminderSchedule[day.key].enabled"
                              style="max-width: 150px;"></v-select>
                          </div>
                        </v-sheet>
                      </v-card-text>
                      <v-divider></v-divider>
                      <v-card-actions class="pa-4 flex-wrap">
                        <v-btn @click="handleManualLineNotification" :loading="isLoadingRecipients" color="green"
                          variant="elevated" prepend-icon="mdi-send">
                          手動通知 (LINE)
                        </v-btn>
                        <v-btn v-if="isAdmin" @click="runAdminNotDownloadedTest" :loading="isTestingNotDownloaded"
                          color="teal-darken-1" variant="elevated" prepend-icon="mdi-message-alert-outline" class="ml-2">
                          超級管理員測試
                        </v-btn>
                      </v-card-actions>
                      <p v-if="isAdmin" class="text-caption text-medium-emphasis px-4 pb-3 mb-0">
                        「超級管理員測試」：立即執行一次未下載報告檢查，LINE 通知僅發送給超級管理員/系統管理員，不會發送給其他人員。
                      </p>
                    </v-card>

                    <!-- LINE 通知對象選擇 Dialog -->
                    <v-dialog v-model="isRecipientDialogOpen" max-width="650px" persistent>
                      <v-card>
                        <v-card-title class="bg-green-darken-1 text-white d-flex align-center">
                          <v-icon start>mdi-account-check-outline</v-icon>
                          選擇通知對象
                          <v-spacer></v-spacer>
                          <v-btn icon variant="text" @click="isRecipientDialogOpen = false"
                            :disabled="isSendingLineNotification">
                            <v-icon>mdi-close</v-icon>
                          </v-btn>
                        </v-card-title>

                        <v-card-text class="pa-4" style="max-height: 60vh; overflow-y: auto;">
                          <!-- 載入中 -->
                          <div v-if="isLoadingRecipients" class="text-center pa-8">
                            <v-progress-circular indeterminate color="green"></v-progress-circular>
                            <p class="mt-3 text-grey-darken-1">正在查詢通知對象...</p>
                          </div>

                          <!-- 無資料 -->
                          <div v-else-if="recipientList.length === 0" class="text-center pa-8 text-grey-darken-1">
                            <v-icon size="48" class="mb-2">mdi-account-off-outline</v-icon>
                            <p>找不到擁有「LINE通知驗屋報告未下載」權限的使用者。</p>
                            <p class="text-caption">請先至權限管理（userPermissions）為使用者新增此權限。</p>
                          </div>

                          <!-- 名單列表 -->
                          <div v-else>
                            <v-alert type="info" variant="tonal" density="compact" class="mb-3">
                              共 {{ recipientList.length }} 位擁有權限，其中 {{ validRecipientCount }} 位已綁定 LINE。
                              已勾選 <strong>{{ selectedLineIds.length }}</strong> 位將接收通知。
                            </v-alert>

                            <!-- 全選 / 取消全選 -->
                            <div class="d-flex align-center mb-2">
                              <v-checkbox :model-value="isAllValidSelected" @update:model-value="toggleSelectAll"
                                label="全選可通知對象" density="compact" hide-details color="green"></v-checkbox>
                            </div>

                            <v-divider class="mb-2"></v-divider>

                            <v-list density="compact" class="pa-0">
                              <v-list-item v-for="recipient in recipientList" :key="recipient.phone"
                                :class="{ 'bg-grey-lighten-4': !recipient.hasLineBinding }">
                                <template v-slot:prepend>
                                  <v-checkbox :model-value="selectedRecipients.includes(recipient.phone)"
                                    @update:model-value="val => {
                                      if (val) {
                                        selectedRecipients.push(recipient.phone);
                                      } else {
                                        const idx = selectedRecipients.indexOf(recipient.phone);
                                        if (idx > -1) selectedRecipients.splice(idx, 1);
                                      }
                                    }" :disabled="!recipient.hasLineBinding" density="compact" hide-details
                                    color="green"></v-checkbox>
                                </template>

                                <v-list-item-title class="d-flex align-center">
                                  <span class="font-weight-medium">{{ recipient.name }}</span>
                                  <v-chip v-if="recipient.hasLineBinding" size="x-small" color="green" variant="tonal"
                                    class="ml-2">
                                    <v-icon start size="12">mdi-check-circle</v-icon>
                                    LINE 已綁定
                                  </v-chip>
                                  <v-chip v-else size="x-small" color="grey" variant="tonal" class="ml-2">
                                    <v-icon start size="12">mdi-close-circle</v-icon>
                                    未綁定 LINE
                                  </v-chip>
                                </v-list-item-title>
                                <v-list-item-subtitle>{{ recipient.phone }}</v-list-item-subtitle>
                              </v-list-item>
                            </v-list>
                          </div>
                        </v-card-text>

                        <v-divider></v-divider>
                        <v-card-actions class="pa-4">
                          <v-btn variant="text" @click="isRecipientDialogOpen = false"
                            :disabled="isSendingLineNotification">取消</v-btn>
                          <v-spacer></v-spacer>
                          <v-btn color="green" variant="elevated" :loading="isSendingLineNotification"
                            :disabled="selectedLineIds.length === 0" prepend-icon="mdi-send"
                            @click="confirmSendLineNotification">
                            發送通知 ({{ selectedLineIds.length }} 人)
                          </v-btn>
                        </v-card-actions>
                      </v-card>
                    </v-dialog>


                  </v-window-item>

                  <!-- Tab 5: 客戶回傳功能 -->
                  <v-window-item value="customer-messages" transition="fade-transition"
                    reverse-transition="fade-transition">
                    <v-toolbar flat color="transparent" class="mb-4">
                      <v-toolbar-title class="text-h6 font-weight-bold">客戶回傳功能設定</v-toolbar-title>
                      <v-spacer></v-spacer>
                      <v-btn color="primary" @click="openCustomerMessageDialog()" prepend-icon="mdi-plus">新增功能</v-btn>
                    </v-toolbar>

                    <v-row>
                      <v-col v-for="(config, index) in projectSettings.customerMessageConfigs || []" :key="config.id"
                        cols="12" md="6" lg="4">
                        <v-card variant="outlined" class="h-100">
                          <v-card-title class="d-flex justify-space-between align-center">
                            <span>{{ config.functionName }}</span>
                            <v-chip size="small" :color="config.enableIdVerification ? 'green' : 'grey'">
                              {{ config.enableIdVerification ? '需驗證身分' : '免驗證' }}
                            </v-chip>
                          </v-card-title>
                          <v-card-subtitle class="mb-2">
                            按鈕文字: {{ config.buttonText }}
                          </v-card-subtitle>
                          <v-card-text>
                            <div class="d-flex flex-wrap gap-2 mb-2">
                              <v-chip size="x-small" v-if="config.enableBuildingSelect">棟別選單</v-chip>
                              <v-chip size="x-small" v-if="config.enableUnitSelect">戶別選單</v-chip>
                              <v-chip size="x-small" v-if="config.enableFileUpload">附件上傳</v-chip>
                            </div>
                            <div class="text-caption text-grey">
                              自訂欄位: {{ config.customFields ? config.customFields.length : 0 }} 個
                            </div>
                          </v-card-text>
                          <v-divider></v-divider>
                          <v-card-actions>
                            <v-spacer></v-spacer>
                            <v-btn color="primary" variant="text" size="small"
                              @click="openCustomerMessageDialog(config, index)">編輯</v-btn>
                            <v-btn color="error" variant="text" size="small"
                              @click="deleteCustomerMessageConfig(index)">刪除</v-btn>
                          </v-card-actions>
                        </v-card>
                      </v-col>
                      <v-col
                        v-if="(!projectSettings.customerMessageConfigs || projectSettings.customerMessageConfigs.length === 0)"
                        cols="12">
                        <div class="text-center text-grey pa-10 border rounded border-dashed">
                          尚未建立任何客戶回傳功能，請點擊右上角新增。
                        </div>
                      </v-col>
                    </v-row>

                    <!-- 客戶回傳功能編輯視窗（含即時預覽） -->
                    <CustomerMessageConfigDialog v-model="isCustomerMessageDialogOpen"
                      :config="editedCustomerMessageConfig" :is-new="editedCustomerMessageType === 'add'"
                      @save="onCustomerMessageDialogSave" />
                  </v-window-item>

                </v-window>
              </v-form>
            </div>

            <v-card-actions class="sticky-actions pa-4">
              <v-spacer></v-spacer>
              <v-btn color="primary" variant="elevated" @click="saveSettings" :loading="isSavingSettings" size="large">
                儲存設定
              </v-btn>
            </v-card-actions>
          </v-window-item>


          <v-window-item value="sheet-sync" class="settings-tab-content">
            <div v-if="isSettingsLoading" class="d-flex justify-center align-center flex-grow-1 pa-10">
              <v-progress-circular indeterminate color="primary"></v-progress-circular>
            </div>
            <div v-else class="settings-form-container pa-4">
              <v-row>
                <v-col cols="12" md="6">
                  <v-card variant="outlined" class="mb-4">
                    <v-card-title class="bg-grey-lighten-4">
                      <v-icon start color="primary">mdi-home-city</v-icon>
                      戶別資料同步 (Households)
                    </v-card-title>
                    <v-card-text class="pa-4">
                      <v-alert type="info" variant="tonal" class="mb-4" density="compact">
                        將 <code>households</code> 集合的資料同步至指定的 Google Sheet。
                        <br>包含欄位：System ID, Updated At, 棟別, 戶號, 買方資訊, 驗屋批次等。
                      </v-alert>
                      <div class="d-flex align-center mb-2">
                        <v-text-field v-model="projectSettings.googleSheetId" label="Google Sheet ID"
                          placeholder="1BxiMVs0XRA5nSLqo..." variant="outlined" density="compact" hide-details
                          class="flex-grow-1"></v-text-field>
                        <v-btn color="primary" variant="text" class="ml-2" :loading="isLoadingTabsHouseholds"
                          @click="fetchSheetTabs('households')" icon="mdi-refresh" title="取得工作表列表"></v-btn>
                      </div>

                      <v-combobox v-model="projectSettings.googleSheetTabName" :items="sheetTabsHouseholds"
                        label="工作表名稱 (Tab Name)" placeholder="請選擇或輸入工作表名稱" variant="outlined" density="compact"
                        class="mb-4"></v-combobox>

                      <v-btn block color="primary" variant="tonal" :loading="isSyncingHouseholds"
                        @click="handleManualSync('households')" prepend-icon="mdi-sync">
                        立即手動同步
                      </v-btn>
                    </v-card-text>
                  </v-card>
                </v-col>

                <v-col cols="12" md="6">
                  <v-card variant="outlined" class="mb-4">
                    <v-card-title class="bg-grey-lighten-4">
                      <v-icon start color="secondary">mdi-calendar-check</v-icon>
                      預約資料同步 (Appointments)
                    </v-card-title>
                    <v-card-text class="pa-4">
                      <v-alert type="info" variant="tonal" class="mb-4" density="compact">
                        將 <code>appointments</code> 集合的資料同步至指定的 Google Sheet。
                        <br>包含欄位：預約代碼, 狀態, 預約人, 時間, 檢驗方式等。
                      </v-alert>
                      <div class="d-flex align-center mb-2">
                        <v-text-field v-model="projectSettings.appointmentsSheetId" label="Google Sheet ID"
                          placeholder="1BxiMVs0XRA5nSLqo..." variant="outlined" density="compact" hide-details
                          class="flex-grow-1" hint="可與戶別資料使用同一個 Sheet ID，但建議區分不同 Tab" persistent-hint></v-text-field>
                        <v-btn color="secondary" variant="text" class="ml-2" :loading="isLoadingTabsAppointments"
                          @click="fetchSheetTabs('appointments')" icon="mdi-refresh" title="取得工作表列表"></v-btn>
                      </div>

                      <v-combobox v-model="projectSettings.appointmentsSheetTabName" :items="sheetTabsAppointments"
                        label="工作表名稱 (Tab Name)" placeholder="請選擇或輸入工作表名稱" variant="outlined" density="compact"
                        class="mb-4"></v-combobox>

                      <v-btn block color="secondary" variant="tonal" :loading="isSyncingAppointments"
                        @click="handleManualSync('appointments')" prepend-icon="mdi-sync">
                        立即手動同步
                      </v-btn>
                    </v-card-text>
                  </v-card>
                </v-col>
              </v-row>

              <v-divider class="my-4"></v-divider>

              <div class="d-flex justify-end">
                <v-btn color="success" variant="elevated" size="large" @click="saveSettings" :loading="isSavingSettings"
                  prepend-icon="mdi-content-save">
                  儲存同步設定
                </v-btn>
              </div>
            </div>
          </v-window-item>

          <!-- 驗屋系統設定（含子 Tabs） -->
          <v-window-item value="inspSystem" v-if="hasInspectionSystemPermission">
            <v-tabs v-model="inspSystemSubTab" color="teal" class="mb-2">
              <v-tab value="inspProjectSettings">棟戶別設定</v-tab>
              <v-tab value="inspCategoriesItems">分類與細項</v-tab>
              <v-tab value="pdfTemplate">報告模板設定</v-tab>
            </v-tabs>
            <v-window v-model="inspSystemSubTab" :touch="false">
              <v-window-item value="inspProjectSettings">
                <InspProjectSettings :project-id="projectId" />
              </v-window-item>
              <v-window-item value="inspCategoriesItems">
                <v-container fluid class="pa-4">
                  <inspCategoriesItems :project-id="projectId" />
                </v-container>
              </v-window-item>
              <v-window-item value="pdfTemplate">
                <PdfTemplateSettings :project-id="projectId" />
              </v-window-item>
            </v-window>
          </v-window-item>


          <v-window-item value="sheet-sync" class="settings-tab-content" v-if="isAdmin">
            <div v-if="isSettingsLoading" class="d-flex justify-center align-center flex-grow-1 pa-10">
              <v-progress-circular indeterminate color="primary"></v-progress-circular>
            </div>

            <div v-else class="settings-form-container pa-4">
              <v-row>
                <v-col cols="12" md="6">
                  <v-card variant="outlined" class="h-100">
                    <v-card-title class="d-flex align-center bg-grey-lighten-4">
                      <v-icon start color="primary">mdi-cog</v-icon>
                      連線設定
                    </v-card-title>
                    <v-card-text class="pt-4">
                      <p class="text-body-2 text-grey-darken-1 mb-4">
                        設定同步目標。系統將會把戶別資料同步到指定的 Google Sheet。
                      </p>

                      <v-text-field v-model="projectSettings.googleSheetId" label="Google Sheet ID" variant="outlined"
                        density="compact" class="mb-2" prepend-inner-icon="mdi-identifier" hint="網址列中 /d/ 後面的字串"
                        persistent-hint>
                        <template v-slot:append>
                          <v-btn color="info" variant="tonal" size="small" :loading="isFetchingSheets"
                            :disabled="!projectSettings.googleSheetId" @click="fetchSheetTabs">取得工作表</v-btn>
                        </template>
                      </v-text-field>

                      <v-select v-model="projectSettings.googleSheetTabName" :items="sheetTabs" label="選擇工作表 (Tab Name)"
                        variant="outlined" density="compact" prepend-inner-icon="mdi-table" hint="請選擇要同步的頁籤"
                        persistent-hint class="mt-4" :disabled="sheetTabs.length === 0"
                        no-data-text="請先輸入 ID 並點擊「取得工作表」"></v-select>

                      <v-alert type="warning" variant="tonal" class="mt-6" density="compact" border="start"
                        icon="mdi-account-key">
                        <div class="text-caption">
                          <strong>授權設定 (必要):</strong><br>
                          請務必將該 Google Sheet "編輯權限" 分享給系統帳號：<br>
                          <code class="d-block mt-1 pa-1 bg-grey-lighten-3 rounded user-select-all">{{ serviceAccountEmail ||
                            '點擊取得工作表以獲取 Email' }}</code>
                        </div>
                      </v-alert>

                      <!-- Sync Status / Result -->
                      <v-alert v-if="syncResult" :type="syncResult.status === 'success' ? 'success' : 'error'"
                        variant="tonal" class="mt-4" density="compact">
                        {{ syncResult.message }}
                      </v-alert>

                    </v-card-text>
                    <v-divider></v-divider>
                    <v-card-actions class="pa-4">
                      <v-spacer></v-spacer>
                      <v-btn color="primary" variant="elevated" @click="handleSyncHouseholds"
                        :loading="isSyncingHouseholds" prepend-icon="mdi-sync"
                        :disabled="!projectSettings.googleSheetId || !projectSettings.googleSheetTabName">
                        儲存設定並立即同步
                      </v-btn>
                    </v-card-actions>
                  </v-card>
                </v-col>

                <v-col cols="12" md="6">
                  <v-card variant="outlined" class="h-100">
                    <v-card-title class="d-flex align-center bg-grey-lighten-4">
                      <v-icon start color="success">mdi-sync</v-icon>
                      手動同步
                    </v-card-title>
                    <v-card-text class="pt-4">
                      <p class="text-body-2 text-grey-darken-1 mb-4">
                        選擇週次區間，將預約資料寫入 Google Sheet。
                      </p>

                      <div class="mb-2 font-weight-bold text-grey-darken-2">選擇日期範圍 (週一 ~ 週日)</div>
                      <VueDatePicker v-model="syncDateRange" range :enable-time-picker="false" format="yyyy/MM/dd"
                        auto-apply locale="zh-TW" :min-date="new Date('2023-01-01')" placeholder="點擊選擇日期"
                        :teleport="true" class="mb-2">
                      </VueDatePicker>

                      <div v-if="syncDateError" class="text-caption text-error mt-1">
                        <v-icon start size="x-small">mdi-alert-circle</v-icon>
                        {{ syncDateError }}
                      </div>

                      <v-alert v-if="isSyncRangeValid" type="warning" variant="tonal" class="mt-4" density="compact"
                        border="start">
                        <div class="text-caption font-weight-bold">注意：</div>
                        <div class="text-caption">
                          同步操作將會<strong>覆蓋</strong> Google Sheet 上該日期區間的舊資料 (備註欄位除外)。
                        </div>
                      </v-alert>
                    </v-card-text>
                    <v-divider></v-divider>
                    <v-card-actions class="pa-4">
                      <v-spacer></v-spacer>
                      <v-btn color="success" variant="flat" size="large" prepend-icon="mdi-cloud-upload"
                        @click="handleExecuteSync" :loading="isSyncing"
                        :disabled="!isSyncRangeValid || !projectSettings.googleSheetId">
                        開始同步
                      </v-btn>
                    </v-card-actions>
                  </v-card>
                </v-col>
              </v-row>
            </div>
          </v-window-item>

          <!-- 診斷工具 -->
          <v-window-item value="diagnostics" class="pa-4">
            <v-card>
              <v-card-title class="d-flex align-center">
                <v-icon start color="red-lighten-2">mdi-bug-check-outline</v-icon>
                重複 dateRules 診斷工具
              </v-card-title>
              <v-divider></v-divider>
              <v-card-text>
                <div class="mb-4">
                  <p class="text-body-2 text-grey-darken-1">
                    此工具將掃描所有 dateRules，列出在不同 projectId 或同一 projectId 中有重複日期的文件。
                  </p>
                </div>

                <div class="d-flex gap-2 mb-4">
                  <v-btn color="primary" prepend-icon="mdi-magnify" @click="scanDuplicateRules" :loading="isDiagnosticsLoading">
                    掃描重複規則
                  </v-btn>
                </div>

                <!-- 掃描結果 -->
                <div v-if="isDiagnosticsLoading" class="text-center pa-8">
                  <v-progress-circular indeterminate color="primary" size="50"></v-progress-circular>
                  <p class="mt-3 text-grey-darken-1">正在掃描...</p>
                </div>

                <div v-else-if="diagnosticsResults">
                  <v-alert v-if="diagnosticsResults.status === 'error'" type="error" variant="tonal" class="mb-4">
                    {{ diagnosticsResults.message }}
                  </v-alert>

                  <div v-else>
                    <v-alert type="info" variant="tonal" class="mb-4">
                      <strong>掃描結果：</strong>
                      共 {{ diagnosticsResults.totalRules }} 個規則，
                      <strong class="text-red">{{ diagnosticsResults.duplicateCount }} 個 (projectId, date) 組合有重複</strong>
                    </v-alert>

                    <div v-if="diagnosticsResults.duplicateCount === 0" class="text-center pa-8 text-green-darken-1">
                      <v-icon size="48" color="green">mdi-check-circle-outline</v-icon>
                      <p class="mt-2">沒有重複的規則，數據清潔✓</p>
                      <p class="text-caption text-grey-darken-1 mt-2">（不同 projectId 的相同日期不算重複）</p>
                    </div>

                    <div v-else>
                      <v-alert type="warning" variant="tonal" class="mb-4">
                        <v-icon start>mdi-information-outline</v-icon>
                        重複定義：同一 projectId 中，同一 date 有多個文件
                      </v-alert>

                      <div v-for="(rulesOfGroup, groupKey) in diagnosticsResults.duplicateGroups" :key="groupKey" class="mb-3">
                        <v-expansion-panels>
                          <v-expansion-panel>
                            <v-expansion-panel-title>
                              <div class="d-flex align-center gap-2 font-weight-bold text-red-darken-1">
                                <v-icon size="small">mdi-alert-circle-outline</v-icon>
                                <span>{{ rulesOfGroup[0].projectId }} / {{ rulesOfGroup[0].date }}</span>
                                <v-chip size="small" color="red" variant="flat" class="ml-2">
                                  {{ rulesOfGroup.length }} 個文件
                                </v-chip>
                              </div>
                            </v-expansion-panel-title>
                            <v-expansion-panel-text>
                              <v-table dense>
                                <thead>
                                  <tr>
                                    <th>規則 ID</th>
                                    <th>時段數</th>
                                    <th>共享模式</th>
                                    <th>建立時間</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  <tr v-for="rule in rulesOfGroup" :key="rule.id">
                                    <td>
                                      <code class="text-caption" style="word-break: break-all;">{{ rule.id }}</code>
                                    </td>
                                    <td>{{ rule.slotCount }}</td>
                                    <td>
                                      <v-chip size="x-small" :color="rule.isShared ? 'blue' : 'grey'">
                                        {{ rule.isShared ? '共享' : '獨立' }}
                                      </v-chip>
                                    </td>
                                    <td class="text-caption">
                                      {{ rule.createdAt ? new Date(rule.createdAt).toLocaleString('zh-TW') : '-' }}
                                    </td>
                                  </tr>
                                </tbody>
                              </v-table>
                            </v-expansion-panel-text>
                          </v-expansion-panel>
                        </v-expansion-panels>
                      </div>
                    </div>
                  </div>
                </div>
              </v-card-text>
            </v-card>
          </v-window-item>

        </v-window>

      </div>
    </v-card>

    <!-- 表格內聯編輯：批次日期區間單欄位修改 Dialog -->
    <v-dialog v-model="inlineEditDialogOpen" max-width="380px">
      <v-card>
        <v-card-title class="d-flex align-center bg-primary text-white py-2">
          <v-icon start>mdi-pencil-box-outline</v-icon>
          <span class="text-subtitle-1 font-weight-bold">{{ inlineEditDialogTitle }}</span>
        </v-card-title>
        <v-divider></v-divider>
        <template v-if="inlineEditNeedsTime">
          <v-tabs v-model="inlineEditState.pickerTab" grow color="primary">
            <v-tab :value="0"><v-icon start>mdi-calendar</v-icon>日期</v-tab>
            <v-tab :value="1"><v-icon start>mdi-clock-outline</v-icon>時間</v-tab>
          </v-tabs>
          <v-window v-model="inlineEditState.pickerTab" :touch="false">
            <v-window-item :value="0">
              <v-date-picker v-model="inlineEditState.tempDate" hide-header
                @update:model-value="inlineEditState.pickerTab = 1"></v-date-picker>
            </v-window-item>
            <v-window-item :value="1">
              <v-time-picker v-model="inlineEditState.tempTime" format="24hr"></v-time-picker>
            </v-window-item>
          </v-window>
        </template>
        <template v-else>
          <v-date-picker v-model="inlineEditState.tempDate" hide-header></v-date-picker>
        </template>
        <v-divider></v-divider>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn variant="text" :disabled="inlineEditState.isSaving"
            @click="inlineEditDialogOpen = false">取消</v-btn>
          <v-btn color="primary" variant="flat" :loading="inlineEditState.isSaving"
            @click="confirmInlineEdit">儲存</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isPreviewDialogVisible" max-width="1100px">
      <v-card v-if="batchToPreview">
        <v-card-title class="d-flex align-center primary-bg">
          <v-icon start>mdi-calendar-search</v-icon>
          <span>預覽批次設定與預約狀況</span>
          <v-spacer></v-spacer>
          <v-btn variant="text" icon="mdi-close" @click="isPreviewDialogVisible = false"></v-btn>
        </v-card-title>
        <v-card-subtitle class="pa-3 bg-grey-lighten-4 d-flex align-center flex-wrap ga-2">
          <span>
            <strong>{{ projectName }}</strong> / 「<strong>{{ batchToPreview.bookingType }}</strong>」批次 - <strong>{{
              batchToPreview.batchCode }}</strong>
          </span>
          <v-chip size="x-small" label variant="tonal"
            :color="(batchToPreview.quotaMode || 'shared') === 'isolated' ? 'orange' : 'blue'">
            <v-icon start size="x-small">
              {{ (batchToPreview.quotaMode || 'shared') === 'isolated' ? 'mdi-lock-outline' : 'mdi-link-variant' }}
            </v-icon>
            {{ (batchToPreview.quotaMode || 'shared') === 'isolated' ? '獨立名額' : '共用名額' }}
          </v-chip>
        </v-card-subtitle>
        <v-divider></v-divider>
        <v-card-text style="max-height: 70vh; overflow-y: auto;">
          <div v-if="isPreviewLoading" class="text-center pa-8">
            <v-progress-circular indeterminate color="primary"></v-progress-circular>
            <p class="mt-2 text-grey-darken-1">正在讀取規則與預約狀況...</p>
          </div>
          <div v-else>
            <div v-if="Object.keys(previewData).length === 0" class="text-center pa-8 text-grey-darken-1">
              <v-icon size="48">mdi-calendar-remove-outline</v-icon>
              <p class="mt-2">此批次未設定「可預約區間」。</p>
            </div>
            <template v-else>
              <!-- 總覽統計 -->
              <v-row dense class="mb-1">
                <v-col cols="4" sm="2">
                  <v-sheet rounded border class="pa-2 text-center">
                    <div class="text-h6 font-weight-bold">{{ previewSummary.dayCount }}</div>
                    <div class="text-caption text-grey-darken-1">開放天數</div>
                  </v-sheet>
                </v-col>
                <v-col cols="4" sm="2">
                  <v-sheet rounded border class="pa-2 text-center">
                    <div class="text-h6 font-weight-bold">{{ previewSummary.slotCount }}</div>
                    <div class="text-caption text-grey-darken-1">時段數</div>
                  </v-sheet>
                </v-col>
                <v-col cols="4" sm="2">
                  <v-sheet rounded border class="pa-2 text-center">
                    <div class="text-h6 font-weight-bold">{{ previewSummary.totalCapacity }}</div>
                    <div class="text-caption text-grey-darken-1">時段名額合計</div>
                  </v-sheet>
                </v-col>
                <v-col cols="4" sm="2">
                  <v-sheet rounded border class="pa-2 text-center">
                    <div class="text-h6 font-weight-bold text-deep-purple">{{ previewSummary.totalBooked }}</div>
                    <div class="text-caption text-grey-darken-1">已約</div>
                  </v-sheet>
                </v-col>
                <v-col cols="4" sm="2">
                  <v-sheet rounded border class="pa-2 text-center">
                    <div class="text-h6 font-weight-bold text-teal">{{ previewSummary.totalRemaining }}</div>
                    <div class="text-caption text-grey-darken-1">時段剩餘合計</div>
                  </v-sheet>
                </v-col>
                <v-col cols="4" sm="2">
                  <v-sheet rounded border class="pa-2 text-center">
                    <div class="text-h6 font-weight-bold" :class="previewSummary.fullSlots > 0 ? 'text-red' : ''">
                      {{ previewSummary.fullSlots }}
                    </div>
                    <div class="text-caption text-grey-darken-1">額滿時段</div>
                  </v-sheet>
                </v-col>
              </v-row>
              <v-alert density="compact" type="info" variant="tonal" class="mb-3 text-caption">
                {{ previewQuotaScope.label }}（僅計入狀態為「預約中」的預約）
              </v-alert>
              <v-sheet v-if="previewSubOptionTotalQuotas.length" rounded border class="pa-3 mb-3">
                <div class="text-subtitle-2 font-weight-bold mb-2">跨日期總上限（本批次設定）</div>
                <div class="d-flex flex-wrap ga-2">
                  <v-chip v-for="quota in previewSubOptionTotalQuotas" :key="JSON.stringify([quota.method, quota.subOption])"
                    color="deep-purple" variant="tonal" label size="small">
                    {{ quota.method }} / {{ quota.subOption }}：{{ quota.limit === null ? '不限' : `${quota.limit} 名` }}
                    <span v-if="quota.limit === 0" class="ml-1">（不開放）</span>
                  </v-chip>
                </div>
                <div class="text-caption text-grey-darken-1 mt-2">
                  此上限為所有日期、時段合計，與下方每時段名額同時適用；上方統計為時段名額加總。
                  <span v-if="previewQuotaScope.mode === 'shared'">共用範圍內其他批次的總上限仍同時適用，以較低上限為準。</span>
                </div>
              </v-sheet>

              <div class="preview-filter-bar pa-3 mb-3 rounded-lg">
                <v-row dense>
                  <v-col cols="12" sm="4">
                    <v-select v-model="previewDateFilter" :items="previewDateOptions" label="日期"
                      clearable variant="outlined" density="compact" hide-details />
                  </v-col>
                  <v-col cols="12" sm="5">
                    <v-autocomplete v-model="previewTargetFilter" :items="previewTargetOptions" label="搜尋方式／子項目"
                      clearable variant="outlined" density="compact" hide-details />
                  </v-col>
                  <v-col cols="12" sm="3">
                    <v-select v-model="previewStatusFilter" :items="previewStatusOptions" label="時段狀況"
                      variant="outlined" density="compact" hide-details />
                  </v-col>
                </v-row>
                <div class="d-flex align-center flex-wrap ga-2 mt-2">
                  <span class="text-caption text-grey-darken-1">顯示 {{ filteredPreviewDays.length }} 天・{{ filteredPreviewSlotCount }} 個時段</span>
                  <v-btn v-if="previewDateFilter || previewTargetFilter || previewStatusFilter !== 'all'"
                    size="x-small" variant="text" color="primary" @click="resetPreviewFilters">清除篩選</v-btn>
                  <v-spacer />
                  <v-btn size="x-small" variant="text" @click="previewExpandedDates = filteredPreviewDays.map(day => day.date)">全部展開</v-btn>
                  <v-btn size="x-small" variant="text" @click="previewExpandedDates = []">全部收合</v-btn>
                </div>
              </div>
              <div v-if="!filteredPreviewDays.length" class="text-center pa-6 text-grey-darken-1" role="status">
                沒有符合條件的時段
                <v-btn class="ml-2" variant="text" color="primary" @click="resetPreviewFilters">清除篩選</v-btn>
              </div>
              <v-expansion-panels v-else v-model="previewExpandedDates" multiple variant="accordion" class="preview-days">
                <v-expansion-panel v-for="day in filteredPreviewDays" :key="day.date" :value="day.date">
                  <v-expansion-panel-title>
                    <div class="d-flex align-center flex-wrap ga-2 pr-2">
                      <strong class="text-primary">{{ formatDateWithWeekday(day.date) }}</strong>
                      <span class="text-caption text-grey-darken-1">{{ day.slots.length }} 個時段</span>
                      <span class="text-caption">已約 {{ getDayStats(day.slots).booked }} / {{ getDayStats(day.slots).capacity }}</span>
                    </div>
                  </v-expansion-panel-title>
                  <v-expansion-panel-text>
                    <v-table density="compact" class="preview-slot-table">
                      <thead><tr><th scope="col">時段</th><th scope="col" title="此時段已約人數／總名額">已約 / 名額</th><th scope="col">時段剩餘</th><th scope="col" class="text-right">項目名額</th></tr></thead>
                      <tbody>
                        <template v-for="slot in day.slots" :key="slot.time">
                          <tr>
                            <td>
                              <strong>{{ slot.time }}</strong>
                              <div v-if="previewTargetFilter" class="text-caption text-grey-darken-1">{{ getPreviewTargetDisplay(slot) }}</div>
                            </td>
                            <td>{{ slot.booked }} / {{ slot.capacity }}</td>
                            <td><span :class="slot.remaining <= 0 ? 'text-red-darken-2' : 'text-teal-darken-2'">
                              {{ slot.capacity === 0 ? '未開放' : slot.remaining <= 0 ? '額滿' : `${slot.remaining} 名` }}
                            </span></td>
                            <td class="text-right">
                              <v-btn size="small" variant="text" color="primary"
                                :aria-label="`${day.date} ${slot.time} 項目名額詳情`"
                                :aria-expanded="previewExpandedSlots.includes(`${day.date}|${slot.time}`)"
                                :append-icon="previewExpandedSlots.includes(`${day.date}|${slot.time}`) ? 'mdi-chevron-up' : 'mdi-chevron-down'"
                                @click="togglePreviewSlot(day.date, slot.time)">詳情</v-btn>
                            </td>
                          </tr>
                          <tr v-if="previewExpandedSlots.includes(`${day.date}|${slot.time}`)">
                            <td colspan="4" class="preview-slot-details pa-3">
                              <div v-if="slot.maxCapacity" class="text-caption mb-2">時段總名額上限：{{ slot.maxCapacity }}</div>
                              <div v-for="method in previewBatchMethods" :key="method" class="mb-2">
                                <div class="text-body-2 font-weight-medium">{{ method }}
                                  <span class="text-caption text-grey-darken-1 ml-2">{{ slot.methods.includes(method) ? getMethodLimitDisplay(slot, method) : '未開放' }}</span>
                                </div>
                                <div v-if="slot.methods.includes(method)" class="d-flex flex-wrap ga-2 mt-1">
                                  <v-chip v-for="subOpt in previewMethodSubOptionsMap[method] || []" :key="subOpt"
                                    size="small" variant="tonal" :color="getSubOptionQuotaColor(slot, subOpt)" label>
                                    {{ getSubOptionQuotaDisplay(slot, subOpt) }}
                                  </v-chip>
                                </div>
                              </div>
                              <div v-if="!previewBatchMethods.length" class="text-caption">未指定方式</div>
                            </td>
                          </tr>
                        </template>
                      </tbody>
                    </v-table>
                  </v-expansion-panel-text>
                </v-expansion-panel>
              </v-expansion-panels>
            </template>
          </div>
        </v-card-text>
        <v-card-actions class="bg-grey-lighten-5 pa-3">
          <v-spacer></v-spacer>
          <v-btn color="primary" variant="tonal" @click="isPreviewDialogVisible = false">關閉</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isDeleteDialogVisible" max-width="500px" persistent>
      <v-card v-if="batchToDelete">
        <v-card-title class="text-h6 d-flex align-center bg-red-lighten-4">
          <v-icon start color="red-darken-2">mdi-alert-circle-outline</v-icon>
          確認刪除批次
        </v-card-title>
        <v-card-text class="pt-4">
          您確定要永久刪除「<strong>{{ batchToDelete.bookingType }}</strong>」批次「<strong>{{ batchToDelete.batchCode }}</strong>」嗎？
          <v-divider class="my-3"></v-divider>
          <div v-if="isDeleteDatesLoading" class="text-center pa-4">
            <v-progress-circular indeterminate color="grey"></v-progress-circular>
            <p class="text-caption mt-2">正在讀取相關日期...</p>
          </div>
          <div v-else>
            <p v-if="deleteBatchDates.length > 0" class="mb-2">
              此操作將一併移除此批次與以下 <strong>{{ deleteBatchDates.length }}</strong> 天預約規則的**關聯**：
            </p>
            <p v-else class="text-grey-darken-1">
              此批次目前沒有設定任何可預約日期。
            </p>
            <v-list v-if="deleteBatchDates.length > 0" dense class="border rounded"
              style="max-height: 200px; overflow-y: auto;">
              <v-list-item v-for="day in deleteBatchDates" :key="day">
                <v-list-item-title>
                  <span :class="{ 'weekend-highlight': isWeekend(day) }">
                    {{ formatDateWithWeekday(day) }}
                  </span>
                </v-list-item-title>
              </v-list-item>
            </v-list>
          </div>
          <p class="mt-4">此操作無法復原。</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="closeDeleteDialog">取消</v-btn>
          <v-btn color="error" variant="flat" :loading="isDeleting" @click="handleConfirmDelete">確定刪除</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isBatchDialogVisible" :max-width="batchSetupStep === 1 ? 460 : '95vw'" persistent>
      <!-- 新增批次第一步：先選預約項目、填批次代號，才能進入後續設定 -->
      <v-card v-if="batchSetupStep === 1">
        <v-card-title class="primary-bg d-flex align-center">
          <span class="text-h6">新增預約批次</span>
        </v-card-title>
        <v-card-text class="pt-5 pb-0">
          <v-form @submit.prevent="goBatchSetupStep2">
            <v-select v-model="editedBatch.bookingType" :items="bookingTypeOptions" label="預約項目"
              placeholder="請選擇" variant="outlined" class="mb-2"
              :error-messages="itemHasNoMethods(editedBatch.bookingType) ? ['此項目尚未建立預約方式'] : []"></v-select>
            <v-text-field v-if="editedBatch.bookingType === '其他'" v-model="customBookingType" label="自訂項目名稱"
              variant="outlined" class="mb-2"></v-text-field>
            <v-text-field v-model="editedBatch.batchCode" label="批次代號" placeholder="例：A1" variant="outlined"
              :error-messages="batchCodeDuplicateMessages"></v-text-field>
          </v-form>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="isBatchDialogVisible = false">取消</v-btn>
          <v-btn color="primary" variant="flat" append-icon="mdi-arrow-right" :disabled="!batchStartReady"
            @click="goBatchSetupStep2">下一步</v-btn>
        </v-card-actions>
      </v-card>

      <v-card v-else style="max-height: 95vh; display: flex; flex-direction: column;">
        <v-card-title class="primary-bg d-flex align-center flex-wrap ga-2" style="white-space: normal;">
          <span class="text-h6">{{ editedBatch.id ? '編輯' : '新增' }}預約批次</span>
          <v-chip variant="outlined" color="white" label>{{ currentBatchTypeLabel }} · {{ editedBatch.batchCode }}</v-chip>
          <v-btn v-if="!editedBatch.id" variant="text" color="white" size="small" prepend-icon="mdi-pencil-outline"
            @click="backToBatchSetupStep1">修改</v-btn>
          <v-spacer></v-spacer>
          <v-btn icon variant="text" color="white" size="small" @click="isBatchGuideVisible = true" title="操作說明">
            <v-icon>mdi-help-circle-outline</v-icon>
          </v-btn>
        </v-card-title>
        <v-card-text style="flex: 1; overflow-y: auto; overflow-x: hidden;">
          <v-form ref="batchForm">
            <v-row>
              <v-col cols="12">
                <div class="text-subtitle-1 font-weight-bold mb-2 d-flex align-center">
                  <v-icon start color="amber-darken-2">mdi-tune-variant</v-icon>
                  名額計算模式
                </div>
                <v-radio-group v-model="editedBatch.quotaMode" inline hide-details>
                  <v-radio value="shared">
                    <template v-slot:label>
                      <div>
                        <div class="d-flex align-center">
                          <v-icon size="small" color="blue" class="mr-1">mdi-link-variant</v-icon>
                          <span class="font-weight-bold">共用名額</span>
                          <v-chip size="x-small" color="blue" variant="tonal" class="ml-2">預設</v-chip>
                        </div>
                        <div class="text-caption text-grey-darken-1 mt-1">
                          同日期、同時段的其他批次若有人預約，此批次的剩餘名額也會減少。
                        </div>
                      </div>
                    </template>
                  </v-radio>
                  <v-radio value="isolated">
                    <template v-slot:label>
                      <div>
                        <div class="d-flex align-center">
                          <v-icon size="small" color="orange" class="mr-1">mdi-lock-outline</v-icon>
                          <span class="font-weight-bold">獨立名額</span>
                        </div>
                        <div class="text-caption text-grey-darken-1 mt-1">
                          此批次的名額獨立計算，其他批次的預約不影響此批次的剩餘名額。
                        </div>
                      </div>
                    </template>
                  </v-radio>
                </v-radio-group>
                <v-alert v-if="editedBatch.id && editedBatch.quotaMode !== (editedBatch._originalQuotaMode || 'shared')"
                  type="warning" variant="tonal" density="compact" class="mt-2 mb-0">
                  <v-icon start size="small">mdi-alert-outline</v-icon>
                  名額模式已變更，儲存後將立即生效。若此批次已有客戶預約，名額計算方式會隨之改變。
                </v-alert>

                <!-- 共用名額：選擇共用範圍（相同項目分批 = 免設定；跨項目 = 需設定群組） -->
                <v-sheet v-if="editedBatch.quotaMode === 'shared'" rounded="lg" border
                  class="mt-3 pa-4 bg-blue-grey-lighten-5">
                  <div class="d-flex flex-column flex-md-row ga-4">
                    <!-- 左：此批次要與誰共用名額（選項上下堆疊） -->
                    <div style="flex:0 0 300px; max-width:100%">
                      <div class="text-body-2 font-weight-medium mb-3 d-flex align-center">
                        <v-icon size="small" color="primary" class="mr-1">mdi-account-multiple-check-outline</v-icon>
                        此批次要與誰共用名額？
                      </div>

                      <v-item-group v-model="editedBatch.sharedScope" mandatory class="d-flex flex-column ga-3">
                        <v-item value="sameItem" v-slot="{ isSelected, toggle }">
                          <v-card flat rounded="lg" class="pa-3" style="cursor:pointer"
                            :color="isSelected ? 'primary' : undefined"
                            :variant="isSelected ? 'flat' : 'outlined'" @click="toggle">
                            <div class="d-flex align-center mb-1 font-weight-bold">
                              <v-icon size="small" class="mr-1">mdi-file-multiple-outline</v-icon>
                              「{{ currentBatchTypeLabel }}」的其他批次
                            </div>
                            <div class="text-caption"
                              :class="isSelected ? 'text-blue-grey-lighten-4' : 'text-medium-emphasis'">
                              同一項目分多個批次，系統自動共用，免設定。
                            </div>
                          </v-card>
                        </v-item>

                        <v-item value="crossItem" v-slot="{ isSelected, toggle }">
                          <v-card flat rounded="lg" class="pa-3" style="cursor:pointer"
                            :color="isSelected ? 'primary' : undefined"
                            :variant="isSelected ? 'flat' : 'outlined'" @click="toggle">
                            <div class="d-flex align-center mb-1 font-weight-bold">
                              <v-icon size="small" class="mr-1">mdi-set-merge</v-icon>
                              不同預約項目
                            </div>
                            <div class="text-caption"
                              :class="isSelected ? 'text-blue-grey-lighten-4' : 'text-medium-emphasis'">
                              例如初驗＋複驗共用名額，需設定群組。
                            </div>
                          </v-card>
                        </v-item>
                      </v-item-group>
                    </div>

                    <!-- 右：直接選共用項目（僅跨不同預約項目，與左側左右排列） -->
                    <div v-if="editedBatch.sharedScope === 'crossItem'" class="flex-1-1">
                      <div class="text-body-2 font-weight-medium mb-1">
                        本批次「{{ currentBatchTypeLabel }}」要和哪些項目共用名額？
                      </div>
                      <div class="text-caption text-medium-emphasis mb-3 d-flex align-center">
                        <v-icon size="x-small" class="mr-1">mdi-information-outline</v-icon>
                        此設定套用至整個建案
                      </div>

                      <div class="d-flex flex-wrap ga-2">
                        <v-chip color="primary" variant="flat" label size="small"
                          prepend-icon="mdi-lock">{{ currentBatchTypeLabel }}（本批次）</v-chip>
                      </div>

                      <v-chip-group v-if="sharedSelectableTypes.length > 0" v-model="sharedWithSelection" multiple
                        column class="mt-1">
                        <v-chip v-for="t in sharedSelectableTypes" :key="t" :value="t" filter
                          variant="outlined" size="small">{{ t }}</v-chip>
                      </v-chip-group>
                      <div v-else class="text-caption text-medium-emphasis mt-2">尚無其他可共用的預約項目</div>

                      <v-sheet rounded="lg" class="mt-3 pa-3 d-flex align-center"
                        :color="sharedHasSelection ? 'green-lighten-5' : 'amber-lighten-5'">
                        <v-icon size="small" class="mr-2"
                          :color="sharedHasSelection ? 'green-darken-2' : 'amber-darken-3'">
                          {{ sharedHasSelection ? 'mdi-check-circle-outline' : 'mdi-alert-circle-outline' }}
                        </v-icon>
                        <span v-if="sharedHasSelection" class="text-caption">
                          {{ sharedPreviewParts.join(' ＋ ') }} → 同一時段共用名額
                        </span>
                        <span v-else class="text-caption">請至少選一個要共用名額的項目</span>
                      </v-sheet>
                    </div>

                    <!-- 右：相同預約項目、同為共用名額的其他批次（僅檢視，一眼看到與誰共用） -->
                    <div v-else class="flex-1-1">
                      <div class="text-body-2 font-weight-medium mb-1">
                        與本批次「{{ currentBatchTypeLabel }}」共用名額的其他批次
                      </div>
                      <div class="text-caption text-medium-emphasis mb-3 d-flex align-center">
                        <v-icon size="x-small" class="mr-1">mdi-information-outline</v-icon>
                        同一預約項目、皆為「共用名額」的批次，會自動共用同一時段名額上限
                      </div>

                      <div v-if="sameTypeSharedBatches.length > 0" class="d-flex flex-column ga-2">
                        <v-sheet v-for="b in sameTypeSharedBatches" :key="b.id" rounded="lg" border
                          class="pa-3 bg-white d-flex align-center">
                          <v-icon size="small" color="blue" class="mr-2">mdi-link-variant</v-icon>
                          <div class="flex-1-1">
                            <div class="text-body-2 font-weight-medium">{{ b.batchCode || '（未命名批次）' }}</div>
                            <div v-if="b.bookingStart || b.bookingEnd"
                              class="text-caption text-medium-emphasis">
                              可預約 {{ b.bookingStart || '—' }} ~ {{ b.bookingEnd || '—' }}
                            </div>
                          </div>
                          <v-chip size="x-small" color="blue" variant="tonal" label>共用</v-chip>
                        </v-sheet>
                      </div>
                      <div v-else
                        class="text-center text-medium-emphasis text-caption pa-4 rounded-lg border-dashed border bg-white">
                        目前沒有其他「{{ currentBatchTypeLabel }}」的共用名額批次
                      </div>

                      <div v-if="sameTypeIsolatedCount > 0"
                        class="text-caption text-medium-emphasis mt-2 d-flex align-center">
                        <v-icon size="x-small" class="mr-1">mdi-lock-outline</v-icon>
                        另有 {{ sameTypeIsolatedCount }} 個「獨立名額」批次不與本批次共用
                      </div>
                    </div>
                  </div>
                </v-sheet>
              </v-col>
            </v-row>

            <v-divider class="my-2"></v-divider>
            <v-row>
              <v-col cols="12" sm="6" md="3">
                <v-menu v-model="menuAppStart" :close-on-content-click="false" location="bottom"
                  transition="scale-transition">
                  <template v-slot:activator="{ props }">
                    <v-text-field :model-value="formatDisplayDateTime(editedBatch.applicationStart)" label="預約開放時間"
                      prepend-inner-icon="mdi-calendar-clock" readonly v-bind="props" :rules="[v => !!v || '必填']"
                      variant="outlined">
                      <template v-slot:append-inner>
                        <v-btn v-if="editedBatch.id" icon="mdi-content-save-outline" size="small" variant="text"
                          color="success" density="comfortable" title="僅儲存此欄位（不影響下方設定方式）"
                          :loading="inlineSavingDialogField === 'applicationStart'"
                          @click.stop="saveDialogFieldInline('applicationStart')"></v-btn>
                      </template>
                    </v-text-field>
                  </template>
                  <v-card min-width="300">
                    <v-tabs v-model="activePickerTabStart" grow>
                      <v-tab><v-icon start>mdi-calendar</v-icon>日期</v-tab>
                      <v-tab><v-icon start>mdi-clock-outline</v-icon>時間</v-tab>
                    </v-tabs>
                    <v-window v-model="activePickerTabStart">
                      <v-window-item :value="0">
                        <v-date-picker v-model="tempDateStart" @update:model-value="activePickerTabStart = 1"
                          hide-header :max="editedBatch.applicationEnd"></v-date-picker>
                      </v-window-item>
                      <v-window-item :value="1">
                        <v-time-picker v-model="tempTimeStart" format="24hr"></v-time-picker>
                      </v-window-item>
                    </v-window>
                    <v-divider></v-divider>
                    <v-card-actions>
                      <v-spacer></v-spacer>
                      <v-btn variant="text" @click="menuAppStart = false">取消</v-btn>
                      <v-btn color="primary" @click="saveApplicationStart">確定</v-btn>
                    </v-card-actions>
                  </v-card>
                </v-menu>
              </v-col>
              <v-col cols="12" sm="6" md="3">
                <v-menu v-model="menuAppEnd" :close-on-content-click="false" location="bottom"
                  transition="scale-transition">
                  <template v-slot:activator="{ props }">
                    <v-text-field :model-value="formatDisplayDateTime(editedBatch.applicationEnd)" label="預約結束時間"
                      prepend-inner-icon="mdi-calendar-clock" readonly v-bind="props" :rules="[v => !!v || '必填']"
                      variant="outlined">
                      <template v-slot:append-inner>
                        <v-btn v-if="editedBatch.id" icon="mdi-content-save-outline" size="small" variant="text"
                          color="success" density="comfortable" title="僅儲存此欄位（不影響下方設定方式）"
                          :loading="inlineSavingDialogField === 'applicationEnd'"
                          @click.stop="saveDialogFieldInline('applicationEnd')"></v-btn>
                      </template>
                    </v-text-field>
                  </template>
                  <v-card min-width="300">
                    <v-tabs v-model="activePickerTabEnd" grow>
                      <v-tab><v-icon start>mdi-calendar</v-icon>日期</v-tab>
                      <v-tab><v-icon start>mdi-clock-outline</v-icon>時間</v-tab>
                    </v-tabs>
                    <v-window v-model="activePickerTabEnd">
                      <v-window-item :value="0">
                        <v-date-picker v-model="tempDateEnd" @update:model-value="activePickerTabEnd = 1" hide-header
                          :min="editedBatch.applicationStart"></v-date-picker>
                      </v-window-item>
                      <v-window-item :value="1">
                        <v-time-picker v-model="tempTimeEnd" format="24hr"></v-time-picker>
                      </v-window-item>
                    </v-window>
                    <v-divider></v-divider>
                    <v-card-actions>
                      <v-spacer></v-spacer>
                      <v-btn variant="text" @click="menuAppEnd = false">取消</v-btn>
                      <v-btn color="primary" @click="saveApplicationEnd">確定</v-btn>
                    </v-card-actions>
                  </v-card>
                </v-menu>
              </v-col>
              <v-col cols="12" sm="6" md="3">
                <v-menu v-model="menuBookingStart" :close-on-content-click="false" location="bottom"
                  transition="scale-transition">
                  <template v-slot:activator="{ props }">
                    <v-text-field v-model="editedBatch.bookingStart" label="可預約起始日" prepend-inner-icon="mdi-calendar"
                      readonly v-bind="props" :rules="[v => !!v || '必填']" variant="outlined">
                      <template v-slot:append-inner>
                        <v-btn v-if="editedBatch.id" icon="mdi-content-save-outline" size="small" variant="text"
                          color="success" density="comfortable" title="僅儲存此欄位（不影響下方設定方式）"
                          :loading="inlineSavingDialogField === 'bookingStart'"
                          @click.stop="saveDialogFieldInline('bookingStart')"></v-btn>
                      </template>
                    </v-text-field>
                  </template>
                  <v-date-picker v-model="tempBookingStartDate" @update:model-value="menuBookingStart = false"
                    title="選擇起始日" hide-header :max="editedBatch.bookingEnd"></v-date-picker>
                </v-menu>
              </v-col>
              <v-col cols="12" sm="6" md="3">
                <v-menu v-model="menuBookingEnd" :close-on-content-click="false" location="bottom"
                  transition="scale-transition">
                  <template v-slot:activator="{ props }">
                    <v-text-field v-model="editedBatch.bookingEnd" label="可預約結束日" prepend-inner-icon="mdi-calendar"
                      readonly v-bind="props" :rules="[v => !!v || '必填']" variant="outlined">
                      <template v-slot:append-inner>
                        <v-btn v-if="editedBatch.id" icon="mdi-content-save-outline" size="small" variant="text"
                          color="success" density="comfortable" title="僅儲存此欄位（不影響下方設定方式）"
                          :loading="inlineSavingDialogField === 'bookingEnd'"
                          @click.stop="saveDialogFieldInline('bookingEnd')"></v-btn>
                      </template>
                    </v-text-field>
                  </template>
                  <v-date-picker v-model="tempBookingEndDate" @update:model-value="menuBookingEnd = false" title="選擇結束日"
                    hide-header :min="editedBatch.bookingStart"></v-date-picker>
                </v-menu>
              </v-col>
            </v-row>
            <v-sheet v-if="availableBatchSubOptions.length" rounded="lg" border class="pa-4 mt-4">
              <div class="text-subtitle-1 font-weight-bold mb-2">子項目跨日期總名額上限</div>
              <div class="text-body-2 text-grey-darken-1 mb-3">
                所有日期、時段合計的上限；留空＝不限，0＝不開放。只計入「預約中」，取消後釋出名額。
                每個時段的上限請在下方另行設定，兩種上限會同時檢查。
                {{ editedBatch.quotaMode === 'isolated'
                  ? '獨立名額：只計算本批次。'
                  : '共用名額：合計相同預約項目及共用群組內各批次的預約；多個批次設有總上限時，以較低上限為準。' }}
              </div>
              <template v-for="(subOptions, method) in batchMethodSubOptionsMap" :key="method">
                <v-row v-if="subOptions.length" dense>
                  <v-col v-for="subOption in subOptions" :key="subOption" cols="12" sm="6" md="4">
                    <v-text-field :model-value="getSubOptionTotalLimit(method, subOption)"
                      @update:model-value="setSubOptionTotalLimit(method, subOption, $event)"
                      :label="`${method} / ${subOption}：總上限`" type="number" min="0" step="1"
                      placeholder="不限" clearable variant="outlined" density="compact"
                      :rules="[validSubOptionTotalLimit]" />
                  </v-col>
                </v-row>
              </template>
            </v-sheet>
          </v-form>
          <v-divider class="my-4"></v-divider>

          <!-- 設定方式切換 -->
          <div class="d-flex align-center flex-wrap ga-3 mb-3">
            <div class="text-subtitle-1 font-weight-bold d-flex align-center">
              <v-icon start color="deep-purple">mdi-swap-horizontal</v-icon>
              設定方式
            </div>
            <v-btn-toggle v-model="batchEditMode" mandatory color="primary" density="compact" variant="outlined">
              <v-btn value="byDate" size="small">
                <v-icon start size="small">mdi-calendar-edit</v-icon>依日期設定
              </v-btn>
              <v-btn value="byMethod" size="small">
                <v-icon start size="small">mdi-target</v-icon>依方式設定
              </v-btn>
            </v-btn-toggle>
            <span class="text-caption text-grey-darken-1">
              {{ batchEditMode === 'byDate'
                ? '先選日期 → 設定時段與方式名額'
                : '先選方式 → 批次套用到多個日期與時段' }}
            </span>
          </div>

          <div v-if="!editedBatch.bookingStart || !editedBatch.bookingEnd">
            <p class="text-center text-grey-darken-1 pa-4">請先設定可預約的起訖日期</p>
          </div>

          <!-- ═══════════ 模式一：依日期設定（原有介面） ═══════════ -->
          <v-row v-else-if="batchEditMode === 'byDate'">
            <!-- 左欄：日曆選擇器 -->
            <v-col cols="12" md="4">
              <v-date-picker v-model="selectedDaysForEditing" :min="editedBatch.bookingStart"
                :max="editedBatch.bookingEnd" show-adjacent-months hide-header color="primary" class="w-100"
                multiple></v-date-picker>
            </v-col>

            <!-- 中欄：新增時段 + 時段清單（可點擊） -->
            <v-col cols="12" md="3">
              <div v-if="selectedDaysForEditing.length === 0"
                class="d-flex align-center justify-center h-100 text-grey">
                <div><v-icon size="48">mdi-calendar-cursor</v-icon>
                  <p>請從左側日曆選擇一天或多天來設定</p>
                </div>
              </div>
              <div v-else>
                <div class="mb-4">
                  <!-- 單一日期顯示 -->
                  <h3 v-if="selectedDaysForEditing.length === 1" class="text-h6 mb-2 d-flex align-center ga-2">
                    <v-icon color="primary">mdi-calendar-check-outline</v-icon>
                    {{ formatDateWithWeekday(selectedDaysForEditing[0]) }}
                    <v-chip size="small"
                      :color="isDayConfigured(selectedDaysForEditing[0]) ? 'green' : 'grey'" variant="tonal">
                      {{ isDayConfigured(selectedDaysForEditing[0]) ? '已設定' : '未設定' }}
                    </v-chip>
                  </h3>
                  <!-- 多個日期顯示 -->
                  <div v-else>
                    <div class="text-subtitle-2 font-weight-bold mb-2 d-flex align-center ga-1">
                      <v-icon color="primary" size="small">mdi-calendar-multiple-check</v-icon>
                      正在設定 {{ selectedDaysForEditing.length }} 個日期
                    </div>
                    <div class="d-flex flex-wrap ga-2 pa-2 bg-primary-lighten-5 rounded">
                      <v-chip
                        v-for="(date, idx) in formatMultipleDatesAsChips(selectedDaysForEditing)"
                        :key="idx"
                        color="primary"
                        text-color="white"
                        size="small"
                        label>
                        {{ date }}
                      </v-chip>
                    </div>
                  </div>
                </div>
                <!-- 快速新增時段面板 -->
                <v-sheet border rounded class="pa-3 mb-3 bg-grey-lighten-5">
                  <div class="text-subtitle-2 font-weight-bold mb-2 d-flex align-center">
                    <v-icon start size="small" color="primary">mdi-plus-circle-outline</v-icon>
                    新增時段
                  </div>
                  <div class="d-flex flex-column ga-2 mb-2">
                    <v-combobox v-model="pendingNewSlots" :items="timeSlotPresets" :rules="[timeArrayRule]"
                      label="選擇或輸入任意時段" chips clearable multiple closable-chips hint="輸入後按 Enter 新增"
                      persistent-hint density="compact"></v-combobox>
                    <v-text-field v-model="pendingNewCapacity" type="number" label="預設名額" min="1"
                      variant="outlined" density="compact" hide-details placeholder="名額"
                      class="bg-white"></v-text-field>
                  </div>
                  <div class="mb-2">
                    <div class="text-caption text-grey-darken-1 mb-1">可預約方式：</div>
                    <div class="d-flex flex-wrap align-center">
                      <v-checkbox v-for="method in availableBatchMethods" :key="method"
                        v-model="pendingNewMethods" :value="method" :label="method"
                        density="compact" hide-details size="small"></v-checkbox>
                      <span v-if="availableBatchMethods.length === 0" class="text-caption text-grey">（請先儲存批次預約項目）</span>
                    </div>
                  </div>
                  <v-btn color="primary" variant="tonal" size="small" prepend-icon="mdi-plus" block
                    :disabled="!pendingNewSlots.length" @click="applyPendingSlots">新增</v-btn>
                </v-sheet>
                <v-divider class="my-3"></v-divider>
                <!-- 時段清單（緊湊，可點擊） -->
                <p class="text-subtitle-1 mb-2">已設定時段</p>
                <div style="max-height: 500px; overflow-y: auto;">
                  <div v-if="sortedCurrentDaySlots.length === 0" class="text-center text-grey pa-4 text-body-2">
                    尚無時段
                  </div>
                  <v-list v-else density="compact" nav class="pa-0">
                    <v-list-item
                      v-for="slot in sortedCurrentDaySlots"
                      :key="slot"
                      :value="slot"
                      :active="selectedSlotForDetail === slot"
                      active-color="primary"
                      @click="selectedSlotForDetail = slot"
                      rounded="lg"
                      class="mb-1"
                    >
                      <template v-slot:prepend>
                        <v-icon size="small">mdi-clock-outline</v-icon>
                      </template>
                      <v-list-item-title class="font-weight-bold">{{ slot }}</v-list-item-title>
                      <v-list-item-subtitle>名額 {{ getCapacityForSlot(slot) }}</v-list-item-subtitle>
                      <template v-slot:append>
                        <v-btn icon="mdi-delete-outline" size="x-small" color="error" variant="text"
                          density="compact" @click.stop="removeSlot(slot)"></v-btn>
                      </template>
                    </v-list-item>
                  </v-list>
                </div>
              </div>
            </v-col>

            <!-- 右欄：詳細設定側面板（點擊時段後顯示） -->
            <v-col cols="12" md="5">
              <v-scroll-x-transition>
                <div v-if="selectedSlotForDetail !== null">
                  <!-- 正在編輯標題 -->
                  <div class="text-subtitle-1 font-weight-bold mb-4 d-flex align-center pa-3 bg-primary-lighten-5 rounded-lg">
                    <v-icon start color="primary">mdi-pencil-outline</v-icon>
                    正在設定：{{ selectedSlotForDetail }}
                    <v-spacer></v-spacer>
                    <v-btn icon="mdi-close" size="small" variant="text" @click="selectedSlotForDetail = null"></v-btn>
                  </div>

                  <!-- 時段總名額設定 -->
                  <div class="mb-4">
                    <div class="text-caption font-weight-bold text-primary mb-2">時段總名額</div>
                    <v-text-field
                      :model-value="getCapacityForSlot(selectedSlotForDetail)"
                      @update:model-value="setCapacityForSlot(selectedSlotForDetail, $event)"
                      type="number" min="1" label="名額" class="bg-white"
                      variant="outlined" density="compact" hide-details placeholder="1">
                    </v-text-field>
                    <div class="text-caption text-grey mt-1">（所有預約方式共用此名額）</div>
                  </div>

                  <!-- 可預約方式 -->
                  <div class="mb-4">
                    <div class="text-caption font-weight-bold text-primary mb-2">可預約方式</div>
                    <div class="d-flex flex-wrap align-center ga-2">
                      <v-checkbox :model-value="getSelectAllState(selectedSlotForDetail).checked"
                        :indeterminate="getSelectAllState(selectedSlotForDetail).indeterminate" label="全選" density="compact"
                        hide-details class="font-weight-bold"
                        @update:model-value="handleSelectAll($event, selectedSlotForDetail)"></v-checkbox>
                      <v-divider vertical class="mx-2" style="height: 24px;"></v-divider>
                      <template v-if="availableBatchMethods.length > 0">
                        <v-checkbox v-for="method in availableBatchMethods" :key="method"
                          :model-value="isMethodSelectedForSlot(selectedSlotForDetail, method)"
                          @update:model-value="updateMethodsForSlot(selectedSlotForDetail, method, $event)" :label="method"
                          density="compact" hide-details></v-checkbox>
                      </template>
                    </div>
                  </div>

                  <!-- 各方式獨立名額設定 -->
                  <div v-if="availableBatchMethods.length > 0 && getSelectedMethodsForSlot(selectedSlotForDetail).length > 0" class="mt-4 pt-3 border-t-sm">
                    <div class="d-flex align-center flex-wrap ga-2 mb-3">
                      <div class="text-caption text-secondary font-weight-bold">各方式獨立名額</div>
                      <v-spacer></v-spacer>
                      <v-chip v-if="getMaxCapacityForSlot(selectedSlotForDetail) !== ''"
                        :color="isSlotOverMaxCapacity(selectedSlotForDetail) ? 'error' : 'success'"
                        variant="tonal" size="small" label>
                        <v-icon v-if="isSlotOverMaxCapacity(selectedSlotForDetail)" start size="small">mdi-alert</v-icon>
                        <v-icon v-else start size="small">mdi-account-group</v-icon>
                        {{ getAssignedCapacityForSlot(selectedSlotForDetail) }} / {{ getMaxCapacityForSlot(selectedSlotForDetail) }}
                      </v-chip>
                    </div>
                    <!-- 超出警告 -->
                    <v-alert v-if="isSlotOverMaxCapacity(selectedSlotForDetail)" type="error" variant="tonal" density="compact" class="mb-3">
                      各方式名額合計已超出時段總名額上限，請調整。
                    </v-alert>
                    <!-- 名額語義說明 -->
                    <div class="text-caption text-grey mb-2">
                      勾選「不限」或留空 = 不限（共用時段總名額）；輸入 0 = 不開放此選項
                    </div>
                    <!-- 清單式佈局 -->
                    <div>
                      <template v-for="method in getSelectedMethodsForSlot(selectedSlotForDetail)" :key="method">
                        <!-- 無子選項方式 -->
                        <div v-if="!batchMethodSubOptionsMap[method] || batchMethodSubOptionsMap[method].length === 0" class="mb-3">
                          <div class="d-flex align-center pa-2 bg-grey-lighten-4 rounded" style="gap: 8px;">
                            <v-icon size="small" color="primary" style="flex: 0 0 auto;">mdi-circle-small</v-icon>
                            <span class="text-subtitle-2 font-weight-bold" style="flex: 0 0 auto;">{{ method }}</span>
                            <v-text-field
                              :model-value="getMethodLimitForSlot(selectedSlotForDetail, method)"
                              @update:model-value="setMethodLimitForSlot(selectedSlotForDetail, method, $event)"
                              :disabled="getMethodLimitForSlot(selectedSlotForDetail, method) === ''"
                              type="number" min="0" class="bg-white"
                              variant="outlined" density="compact" hide-details placeholder="不限"
                              style="width: 100px; flex: 0 0 auto;">
                            </v-text-field>
                            <v-checkbox
                              :model-value="getMethodLimitForSlot(selectedSlotForDetail, method) === ''"
                              @update:model-value="(v) => setMethodLimitForSlot(selectedSlotForDetail, method, v ? '' : '1')"
                              label="不限" density="compact" hide-details
                              style="flex: 0 0 auto;"></v-checkbox>
                          </div>
                        </div>

                        <!-- 有子選項方式 -->
                        <div v-else class="mb-3">
                          <!-- 方式標題 -->
                          <div class="pa-2 bg-primary-lighten-5 rounded-t font-weight-bold d-flex align-center ga-1">
                            <v-icon size="small" color="primary">mdi-folder-outline</v-icon>
                            {{ method }}
                          </div>
                          <!-- 子選項清單 -->
                          <div class="border-s-md" style="border-color: rgb(var(--v-theme-primary)); padding-left: 16px; padding-top: 12px; padding-bottom: 12px;">
                            <div v-for="(subOpt, index) in batchMethodSubOptionsMap[method]" :key="subOpt" class="d-flex align-center mb-2" style="gap: 8px;">
                              <v-icon size="x-small" color="grey" style="flex: 0 0 auto;">mdi-circle-small</v-icon>
                              <span class="text-body-2 text-grey-darken-1" style="flex: 0 0 auto;">{{ subOpt }}</span>
                              <v-text-field
                                :model-value="getSubOptionCapacityForSlot(selectedSlotForDetail, subOpt)"
                                @update:model-value="setSubOptionCapacityForSlot(selectedSlotForDetail, subOpt, $event)"
                                :disabled="getSubOptionCapacityForSlot(selectedSlotForDetail, subOpt) === ''"
                                type="number" min="0" class="bg-white"
                                variant="outlined" density="compact" hide-details placeholder="不限"
                                style="width: 100px; flex: 0 0 auto;">
                              </v-text-field>
                              <v-checkbox
                                :model-value="getSubOptionCapacityForSlot(selectedSlotForDetail, subOpt) === ''"
                                @update:model-value="(v) => setSubOptionCapacityForSlot(selectedSlotForDetail, subOpt, v ? '' : '1')"
                                label="不限" density="compact" hide-details
                                style="flex: 0 0 auto;"></v-checkbox>
                            </div>
                          </div>
                        </div>
                      </template>
                    </div>
                  </div>
                </div>
                <div v-else class="d-flex align-center justify-center h-100 text-grey" style="min-height: 300px;">
                  <div class="text-center">
                    <v-icon size="48" class="mb-2">mdi-square-edit-outline</v-icon>
                    <p>請從左側清單選擇時段來編輯設定</p>
                  </div>
                </div>
              </v-scroll-x-transition>
            </v-col>
          </v-row>

          <!-- ═══════════ 模式二：依方式設定 ═══════════ -->
          <v-row v-else-if="batchEditMode === 'byMethod'">
            <!-- 左欄：方式 / 子項目選擇器（複選） -->
            <v-col cols="12" md="3">
              <div class="text-subtitle-2 font-weight-bold mb-2 d-flex align-center">
                <v-icon start size="small" color="deep-purple">mdi-target</v-icon>
                選擇方式 / 子項目
                <v-chip size="x-small" color="deep-purple" variant="tonal" class="ml-2">
                  已選 {{ methodModeTargetKeys.length }}
                </v-chip>
              </div>
              <div v-if="methodModeTargets.length === 0" class="text-caption text-grey pa-3 text-center">
                （請先儲存批次預約項目）
              </div>
              <template v-else>
                <div class="d-flex align-center ga-1 mb-1">
                  <v-btn size="x-small" variant="text" color="deep-purple"
                    prepend-icon="mdi-checkbox-multiple-marked-outline" @click="methodModeSelectAll">全選</v-btn>
                  <v-btn size="x-small" variant="text" color="grey"
                    prepend-icon="mdi-checkbox-multiple-blank-outline" @click="methodModeClearSelection">清空</v-btn>
                </div>
                <v-sheet border rounded class="pa-2" style="max-height: 520px; overflow-y: auto;">
                  <template v-for="method in availableBatchMethods" :key="method">
                    <!-- 方式無子項目：直接列出 -->
                    <template v-if="!batchMethodSubOptionsMap[method] || batchMethodSubOptionsMap[method].length === 0">
                      <v-checkbox v-model="methodModeTargetKeys" :value="`m:${method}`"
                        density="compact" hide-details class="mt-0">
                        <template v-slot:label>
                          <div class="d-flex align-center ga-1">
                            <v-icon size="small" color="primary">mdi-circle-small</v-icon>
                            <span class="font-weight-bold">{{ method }}</span>
                          </div>
                        </template>
                      </v-checkbox>
                    </template>
                    <!-- 方式有子項目：列出所有子項目（複選子項目；父方式不直接選） -->
                    <template v-else>
                      <div class="text-caption text-grey-darken-1 mt-2 mb-1 d-flex align-center ga-1">
                        <v-icon size="small" color="primary">mdi-folder-outline</v-icon>
                        {{ method }}
                      </div>
                      <div class="pl-4">
                        <v-checkbox v-for="subOpt in batchMethodSubOptionsMap[method]" :key="subOpt"
                          v-model="methodModeTargetKeys" :value="`s:${method}:${subOpt}`"
                          density="compact" hide-details class="mt-0">
                          <template v-slot:label>
                            <div class="d-flex align-center ga-1">
                              <v-icon size="x-small" color="grey">mdi-circle-small</v-icon>
                              <span class="text-body-2">{{ subOpt }}</span>
                            </div>
                          </template>
                        </v-checkbox>
                      </div>
                    </template>
                  </template>
                </v-sheet>
              </template>
            </v-col>

            <!-- 中欄：批次輸入 -->
            <v-col cols="12" md="4">
              <div v-if="!methodModeSelectedTargets.length" class="d-flex align-center justify-center h-100 text-grey" style="min-height: 300px;">
                <div class="text-center">
                  <v-icon size="48">mdi-target</v-icon>
                  <p>請從左側選擇至少一個方式或子項目</p>
                </div>
              </div>
              <div v-else>
                <!-- 目前選中顯示（可多項） -->
                <div class="mb-3 pa-3 bg-deep-purple-lighten-5 rounded">
                  <div class="text-subtitle-2 font-weight-bold d-flex align-center ga-1 mb-2">
                    <v-icon start color="deep-purple">mdi-pencil-outline</v-icon>
                    <span>已選 {{ methodModeSelectedTargets.length }} 項，將同步套用相同名額</span>
                  </div>
                  <div class="d-flex flex-wrap ga-1">
                    <v-chip v-for="t in methodModeSelectedTargets" :key="t.key"
                      color="deep-purple" variant="tonal" size="small" label closable
                      @click:close="toggleMethodModeTarget(t.key)">
                      <template v-if="t.type === 'subOption'">
                        <span class="text-caption">{{ t.parent }}</span>
                        <v-icon size="x-small" class="mx-1">mdi-chevron-right</v-icon>
                        <span class="font-weight-bold">{{ t.subOption }}</span>
                      </template>
                      <template v-else>
                        <span class="font-weight-bold">{{ t.method }}</span>
                      </template>
                    </v-chip>
                  </div>
                </div>

                <!-- 日期多選 -->
                <div class="text-caption font-weight-bold text-primary mb-1">1️⃣ 選擇日期（可多選）</div>
                <v-date-picker v-model="methodModeDates" :min="editedBatch.bookingStart"
                  :max="editedBatch.bookingEnd" show-adjacent-months hide-header color="deep-purple"
                  class="w-100 mb-2" multiple></v-date-picker>
                <div v-if="methodModeDates.length > 0" class="d-flex flex-wrap ga-1 mb-3 pa-2 bg-deep-purple-lighten-5 rounded">
                  <v-chip v-for="(d, idx) in formatMultipleDatesAsChips(methodModeDates)" :key="idx"
                    color="deep-purple" size="x-small" label>{{ d }}</v-chip>
                </div>

                <!-- 時段輸入 -->
                <div class="text-caption font-weight-bold text-primary mb-1">2️⃣ 選擇或輸入任意時段（可多個）</div>
                <v-combobox v-model="methodModeSlots" :items="timeSlotPresets" :rules="[timeArrayRule]"
                  label="時段" chips clearable multiple closable-chips hint="輸入後按 Enter 新增"
                  persistent-hint density="compact" class="mb-2"></v-combobox>

                <!-- 名額輸入 -->
                <div class="text-caption font-weight-bold text-primary mb-1">3️⃣ 設定名額</div>
                <v-row dense>
                  <v-col cols="12" sm="6">
                    <v-text-field v-model="methodModeCapacity" type="number" min="1"
                      :label="methodModeUnlimited ? '每時段該方式名額（無限制）' : '每時段該方式名額（必填）'"
                      variant="outlined" density="compact" hide-details
                      :placeholder="methodModeUnlimited ? '共用時段總名額' : '請輸入 1 以上'"
                      :disabled="methodModeUnlimited"></v-text-field>
                  </v-col>
                  <v-col cols="12" sm="6">
                    <v-text-field v-model="methodModeSlotTotalCapacity" type="number" min="0"
                      label="時段總名額（選填，僅新建時段生效）" variant="outlined" density="compact"
                      hide-details placeholder="留空採用方式名額"></v-text-field>
                  </v-col>
                </v-row>
                <v-checkbox v-model="methodModeUnlimited" density="compact" hide-details class="mt-1">
                  <template v-slot:label>
                    <div class="text-caption">
                      
                      設為<strong class="text-warning">「無限制」</strong>（共用時段總名額，不設獨立上限）
                    </div>
                  </template>
                </v-checkbox>
                <v-alert type="info" variant="tonal" density="compact" class="mt-2 mb-3">
                  <div class="text-caption">
                    套用時：<br>
                    • 一般名額：必填且需 &gt; 0；無限制則不寫入獨立上限，客戶預約時共用該時段總名額<br>
                    • 日期+時段已存在 → 合併該方式名額，<strong>不覆蓋</strong>原有時段總名額<br>
                    • 日期+時段不存在 → 以上方「時段總名額」建立新時段（未填則取方式名額或預設 1）
                  </div>
                </v-alert>

                <v-btn color="deep-purple" variant="flat" prepend-icon="mdi-check" block @click="applyByMethod"
                  :disabled="!methodModeSelectedTargets.length || !methodModeDates.length || !methodModeSlots.length || (!methodModeUnlimited && !(Number(methodModeCapacity) > 0))">
                  套用至所選日期 × 時段（{{ methodModeSelectedTargets.length }} 項）
                </v-btn>
              </div>
            </v-col>

            <!-- 右欄：覆蓋範圍預覽（合併所選項目） -->
            <v-col cols="12" md="5">
              <div v-if="!methodModeSelectedTargets.length" class="d-flex align-center justify-center h-100 text-grey" style="min-height: 300px;">
                <div class="text-center">
                  <v-icon size="48">mdi-view-list-outline</v-icon>
                  <p>選擇方式後，此處顯示您的設定</p>
                </div>
              </div>
              <div v-else>
                <div class="text-subtitle-2 font-weight-bold mb-2 d-flex align-center">
                  <v-icon start size="small" color="deep-purple">mdi-view-list-outline</v-icon>
                  目前設定
                  <v-chip size="x-small" color="deep-purple" variant="tonal" class="ml-2">
                    {{ methodModeCoverage.length }} 筆
                  </v-chip>
                  <v-spacer></v-spacer>
                  <v-btn v-if="methodModeCoverage.length > 0" size="x-small" color="error" variant="tonal"
                    prepend-icon="mdi-delete-sweep-outline" @click="clearAllMethodCoverage"
                    title="將目前清單中所有方式/子項目從對應時段移除">
                    全部刪除
                  </v-btn>
                </div>
                <div v-if="methodModeCoverage.length === 0" class="text-center text-grey pa-4 text-body-2">
                  所選項目尚未設定任何時段名額
                </div>
                <v-sheet v-else border rounded>
                  <v-list density="compact" class="pa-0">
                    <template v-for="(row, idx) in methodModeCoverage" :key="`${row.target.key}|${row.dateKey}|${row.slot}`">
                      <v-list-item>
                        <template v-slot:prepend>
                          <v-icon size="small" color="deep-purple">mdi-calendar-clock</v-icon>
                        </template>
                        <v-list-item-title class="font-weight-bold text-body-2 d-flex align-center flex-wrap ga-1">
                          <v-chip size="x-small" color="deep-purple" variant="outlined" label class="me-1">
                            <template v-if="row.target.type === 'subOption'">
                              {{ row.target.parent }} / {{ row.target.subOption }}
                            </template>
                            <template v-else>{{ row.target.method }}</template>
                          </v-chip>
                          <span :class="{ 'weekend-highlight': isWeekend(row.dateKey) }">
                            {{ formatDateWithWeekday(row.dateKey) }}
                          </span>
                          <span class="text-grey-darken-1 mx-1">·</span>
                          <span>{{ row.slot }}</span>
                          <v-chip v-if="!row.parentEnabled" size="x-small" color="orange-darken-2" variant="tonal" label
                            title="此 slot 尚未勾選父方式，子項目設定目前不會生效">
                            <v-icon start size="x-small">mdi-alert-outline</v-icon>
                            父方式未啟用
                          </v-chip>
                        </v-list-item-title>
                        <v-list-item-subtitle class="text-caption">
                          <span>{{ row.target.label }}每時段名額：</span>
                          <strong v-if="row.unlimited" class="text-warning">無限制</strong>
                          <strong v-else>{{ row.capacity }}</strong>
                          <span class="mx-1">|</span>
                          <span>時段總名額：{{ row.slotCapacity }}</span>
                        </v-list-item-subtitle>
                        <div v-if="row.target.type === 'subOption'" class="mt-1 mb-1">
                          <v-chip size="small" color="deep-purple" variant="tonal" label
                            title="本批次設定的跨日期總上限；共用範圍內其他批次的限制仍同時適用。">
                            跨日期總上限：{{ row.totalCapacity === '' ? '不限' : `${row.totalCapacity} 名` }}
                            <span v-if="row.totalCapacity === 0" class="ml-1">（不開放）</span>
                          </v-chip>
                        </div>
                        <template v-slot:append>
                          <v-btn icon="mdi-close-circle-outline" size="x-small" color="error" variant="text"
                            density="compact" @click="removeMethodFromSlotCoverage(row.dateKey, row.slot, row.target)"
                            title="從此時段移除"></v-btn>
                        </template>
                      </v-list-item>
                      <v-divider v-if="idx < methodModeCoverage.length - 1"></v-divider>
                    </template>
                  </v-list>
                </v-sheet>
              </div>
            </v-col>
          </v-row>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="isBatchDialogVisible = false">取消</v-btn>
          <v-btn color="success" variant="flat" @click="initiateSaveProcess" :loading="isSaving">儲存</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 批次設定操作說明 Dialog -->
    <v-dialog v-model="isBatchGuideVisible" max-width="700px">
      <v-card>
        <v-card-title class="bg-info text-white d-flex align-center">
          <v-icon start>mdi-help-circle-outline</v-icon>
          預約批次設定 — 操作說明
        </v-card-title>
        <v-card-text style="max-height: 70vh; overflow-y: auto;">
          <v-list>
            <!-- Section 1: 基本設定 -->
            <v-list-subheader class="text-subtitle-2 font-weight-bold mt-4 mb-2">
              <v-icon start size="small" color="primary">mdi-format-list-numbered</v-icon>
              基本設定
            </v-list-subheader>
            <v-list-item density="comfortable">
              <div class="text-body-2">
                <div class="font-weight-bold mb-1">預約項目</div>
                <div class="text-grey-darken-1">此批次屬於哪個項目（如：初驗、複驗、對保）。新增時第一步先選，儲存後不可修改。</div>
              </div>
            </v-list-item>
            <v-list-item density="comfortable">
              <div class="text-body-2">
                <div class="font-weight-bold mb-1">批次代號</div>
                <div class="text-grey-darken-1">唯一識別此批次，與預約項目一起在第一步填寫，儲存後不可修改。建議使用有意義的編碼（如：初驗20260401、複驗0331）。</div>
              </div>
            </v-list-item>

            <v-divider class="my-3"></v-divider>

            <!-- Section 2: 名額計算模式 -->
            <v-list-subheader class="text-subtitle-2 font-weight-bold mt-4 mb-2">
              <v-icon start size="small" color="primary">mdi-tune-variant</v-icon>
              名額計算模式
            </v-list-subheader>
            <v-list-item density="comfortable">
              <div class="text-body-2">
                <div class="font-weight-bold mb-1">共用名額（預設）</div>
                <div class="text-grey-darken-1">同日期、同時段被其他批次預約時，此批次的剩餘名額也會減少。適合多批次共用同一時段的場景。</div>
              </div>
            </v-list-item>
            <v-list-item density="comfortable">
              <div class="text-body-2">
                <div class="font-weight-bold mb-1">獨立名額</div>
                <div class="text-grey-darken-1">此批次的名額獨立計算，其他批次的預約不會影響此批次的剩餘名額。</div>
              </div>
            </v-list-item>

            <v-divider class="my-3"></v-divider>

            <!-- Section 3: 時間設定 -->
            <v-list-subheader class="text-subtitle-2 font-weight-bold mt-4 mb-2">
              <v-icon start size="small" color="primary">mdi-calendar-clock</v-icon>
              時間設定
            </v-list-subheader>
            <v-list-item density="comfortable">
              <div class="text-body-2">
                <div class="font-weight-bold mb-1">預約開放 / 結束時間</div>
                <div class="text-grey-darken-1">客戶何時可以開始送出預約申請，何時截止。不同批次可設定不同時間。</div>
              </div>
            </v-list-item>
            <v-list-item density="comfortable">
              <div class="text-body-2">
                <div class="font-weight-bold mb-1">可預約起始 / 結束日</div>
                <div class="text-grey-darken-1">客戶可以選擇預約的日期範圍。例如設定 04/01 ~ 04/30，客戶只能在這個範圍內選日期。</div>
              </div>
            </v-list-item>

            <v-divider class="my-3"></v-divider>

            <!-- Section 4: 日曆與時段設定 -->
            <v-list-subheader class="text-subtitle-2 font-weight-bold mt-4 mb-2">
              <v-icon start size="small" color="primary">mdi-calendar-plus</v-icon>
              日曆與時段設定
            </v-list-subheader>
            <v-list-item density="comfortable">
              <div class="text-body-2">
                <div class="font-weight-bold mb-1">📅 日期選擇</div>
                <div class="text-grey-darken-1">點選一天或多天。多選時，後續新增的時段會同時套用到所有選中的日期。</div>
              </div>
            </v-list-item>
            <v-list-item density="comfortable">
              <div class="text-body-2">
                <div class="font-weight-bold mb-1">⏰ 新增時段</div>
                <div class="text-grey-darken-1">輸入時段（如 09:00、14:00），選擇可預約方式，點「新增至已選日期」。時段支持多筆（例如：09:00、10:00、14:00）。</div>
              </div>
            </v-list-item>
            <v-list-item density="comfortable">
              <div class="text-body-2">
                <div class="font-weight-bold mb-1">🎯 各方式獨立名額</div>
                <div class="text-grey-darken-1">為每個預約方式設定名額上限，並可設定「時段總名額上限」。有填名額的方式為獨立計算，名額空白或0的方式共用剩餘名額。各方式合計不能超過時段總名額上限。</div>
              </div>
            </v-list-item>
            <v-list-item density="comfortable">
              <div class="text-body-2">
                <div class="font-weight-bold mb-1">📊 總計名額</div>
                <div class="text-grey-darken-1">自動加總所有方式 / 子選項的名額，無法手動編輯。後端配額檢查會以此為準。</div>
              </div>
            </v-list-item>

            <v-divider class="my-3"></v-divider>

            <!-- Section 5: 儲存 -->
            <v-list-subheader class="text-subtitle-2 font-weight-bold mt-4 mb-2">
              <v-icon start size="small" color="primary">mdi-content-save</v-icon>
              儲存
            </v-list-subheader>
            <v-list-item density="comfortable">
              <div class="text-body-2">
                <div class="font-weight-bold mb-1">點「儲存」完成設定</div>
                <div class="text-grey-darken-1">所有已選日期的時段設定會一次寫入。修改後可隨時重新編輯。</div>
              </div>
            </v-list-item>
          </v-list>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn variant="text" @click="isBatchGuideVisible = false">關閉</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- 預約項目尚未建立預約方式提醒 Dialog -->
    <v-dialog v-model="noMethodDialog.show" max-width="460px" persistent>
      <v-card>
        <v-card-title class="bg-warning text-white d-flex align-center">
          <v-icon start>mdi-alert-outline</v-icon>
          預約項目尚未建立預約方式
        </v-card-title>
        <v-card-text class="pt-4">
          <p class="text-body-2 mb-3">以下預約項目沒有預約方式，客戶將無法預約：</p>
          <v-list density="compact" class="pa-0">
            <v-list-item v-for="title in noMethodDialog.items" :key="title" class="px-0">
              <template #prepend>
                <v-icon color="warning">mdi-folder-alert-outline</v-icon>
              </template>
              <v-list-item-title class="font-weight-bold">{{ title }}</v-list-item-title>
              <template #append>
                <v-btn size="small" color="primary" variant="flat" prepend-icon="mdi-arrow-right"
                  @click="goCreateMethod(title)">前往建立</v-btn>
              </template>
            </v-list-item>
          </v-list>
          <div class="text-caption text-grey-darken-1 mt-3">
            路徑：預約系統狀態設定 › 預約選單與人員 › 新增選擇方式
          </div>
        </v-card-text>
        <v-card-actions class="bg-grey-lighten-5">
          <v-spacer></v-spacer>
          <v-btn variant="text" @click="noMethodDialog.show = false">稍後再說</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isConflictDialogVisible" max-width="800px" persistent>
      <v-card>
        <v-card-title class="text-h6 d-flex align-center primary-bg">
          <v-icon start>mdi-source-fork</v-icon>
          日期規則設定
        </v-card-title>
        <v-card-text style="max-height: 70vh; overflow-y: auto;">
          <div v-if="conflictData.conflictingDates.length > 0">
            <h3 class="text-subtitle-1 font-weight-bold mb-2 text-error d-flex align-center">
              <v-icon start>mdi-alert-circle-outline</v-icon>
              已有設定的日期
            </h3>
            <p class="text-body-2 mb-4">
              以下 {{ conflictData.conflictingDates.length }} 天已有設定日期，請選擇
              <strong>沿用</strong>、<strong>獨立</strong>或<strong>覆蓋</strong> ：
            </p>
            <v-sheet border rounded class="pa-4">
              <div v-for="(dateInfo, index) in conflictData.conflictingDates" :key="dateInfo.date">
                <p class="font-weight-bold">
                  <span :class="{ 'weekend-highlight': isWeekend(dateInfo.date) }">
                    {{ formatDateWithWeekday(dateInfo.date) }}
                  </span>
                </p>

                <p class="text-caption text-grey-darken-1 mb-2">
                  <span class="font-weight-bold">舊有時段名額：</span>
                  <v-chip v-for="(slotData, time) in dateInfo.existingRule.rule" :key="time" size="x-small" label
                    class="mr-1">
                    {{ extractBookingType(dateInfo.existingRule.sharedBy) }} {{ time }} ({{ slotData.capacity }}名)
                  </v-chip>
                </p>

                <p class="text-caption text-error mb-3">
                  <span class="font-weight-bold">本次時段名額：</span>
                  <span
                    v-if="!editedBatch.dailyRules[dateInfo.date] || Object.keys(editedBatch.dailyRules[dateInfo.date].slots).length === 0"
                    class="font-italic">
                    (清除所有時段)
                  </span>
                  <template v-else>
                    <v-chip v-for="(slotData, time) in editedBatch.dailyRules[dateInfo.date].slots" :key="time"
                      size="x-small" label class="mr-1" variant="tonal" color="error">
                      {{ editedBatch.bookingType === '其他' ? customBookingType : editedBatch.bookingType }} {{ time }}
                      ({{ slotData.capacity }}名)
                    </v-chip>
                  </template>
                </p>

                <v-radio-group v-model="dateResolutions[dateInfo.date].mode">
                  <v-radio value="link" class="mb-4">
                    <template v-slot:label>
                      <div>
                        <div class="font-weight-bold">沿用</div>
                        <div class="text-caption">本批次沿用其他舊有批次的時段名額。</div>
                      </div>
                    </template>
                  </v-radio>


                  <v-radio value="create_independent" class="mb-4">
                    <template v-slot:label>
                      <div>
                        <div class="font-weight-bold">獨立 (不影響其他預約)</div>
                        <div class="text-caption">不覆蓋原本也不沿用共用名額。<br />此預約項目的名額獨立存在，與其他預約項目互不影響。</div>
                      </div>
                    </template>
                  </v-radio>

                  <v-radio value="update_shared" class="text-error ">
                    <template v-slot:label>
                      <div>
                        <div class="font-weight-bold">覆蓋</div>
                        <div class="text-caption">本批次覆蓋其他舊有批次的時段名額。</div>
                      </div>
                    </template>
                  </v-radio>
                </v-radio-group>

                <v-divider v-if="index < conflictData.conflictingDates.length - 1" class="my-4"></v-divider>
              </div>
            </v-sheet>
          </div>
          <div v-if="conflictData.nonConflictingDates.length > 0" class="mt-6">
            <h3 class="text-subtitle-1 font-weight-bold mb-2">尚無設定的日期</h3>
            <p class="text-body-2">
              以下 {{ conflictData.nonConflictingDates.length }} 天將直接套用您本次設定的規則：
            </p>

            <div class="mb-3">
              <v-chip v-for="date in conflictData.nonConflictingDates" :key="date" label class="mr-2 mb-2">
                {{ formatDateWithWeekday(date) }}
              </v-chip>
            </div>

            <div v-if="conflictData.nonConflictingDates.length > 0">
              <p class="text-caption text-primary">
                <span class="font-weight-bold">本次時段名額：</span>
                <template v-if="editedBatch.dailyRules[conflictData.nonConflictingDates[0]]">
                  <v-chip v-for="(slotData, time) in editedBatch.dailyRules[conflictData.nonConflictingDates[0]].slots"
                    :key="time" size="x-small" label class="mr-1" variant="tonal" color="primary">
                    {{ editedBatch.bookingType === '其他' ? customBookingType : editedBatch.bookingType }} {{ time }} ({{
                      slotData.capacity }}名)
                  </v-chip>
                </template>
              </p>
            </div>
          </div>
        </v-card-text>
        <v-card-actions class="bg-grey-lighten-5 pa-3">
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="isConflictDialogVisible = false">取消</v-btn>
          <v-btn color="success" variant="flat" :loading="isSaving" @click="executeSave">確認並儲存</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isPreviewTemplateDialogVisible" max-width="800px" persistent>
      <v-card>
        <v-card-title class="d-flex align-center primary-bg">
          <v-icon start>mdi-file-find-outline</v-icon>
          <span>預覽範本內容：{{ templatePreviewTitle }}</span>
          <v-spacer></v-spacer>
          <v-btn variant="text" icon="mdi-close" @click="isPreviewTemplateDialogVisible = false"></v-btn>
        </v-card-title>

        <v-card-text class="pa-4">
          <p class="mb-4">以下是「{{ templatePreviewTitle }}」的範本內容，您確定要套用嗎？目前欄位中的內容將會被覆蓋。</p>
          <v-sheet border rounded class="pa-4 bg-grey-lighten-5" style="max-height: 50vh; overflow-y: auto;">
            <div v-html="templatePreviewContent"></div>
          </v-sheet>
        </v-card-text>

        <v-divider></v-divider>
        <v-card-actions class="pa-3">
          <v-spacer></v-spacer>
          <v-btn color="grey-darken-1" variant="text" @click="isPreviewTemplateDialogVisible = false">
            取消
          </v-btn>
          <v-btn color="primary" variant="flat" @click="handleConfirmApplyTemplate">
            確認套用
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <v-dialog v-model="isAlertPreviewDialogVisible" max-width="800px">
      <v-card>
        <v-card-title class="d-flex align-center primary-bg">
          <v-icon start>mdi-alert-box-outline</v-icon>
          <span>上傳須知提示框預覽</span>
          <v-spacer></v-spacer>
          <v-btn variant="text" icon="mdi-close" @click="isAlertPreviewDialogVisible = false"></v-btn>
        </v-card-title>
        <v-card-text class="pa-6">
          <p class="text-caption mb-4">以下是根據您目前設定所呈現的預覽效果：</p>
          <v-alert :model-value="true" :title="projectSettings.reportUploadIntro.alert.title"
            :color="projectSettings.reportUploadIntro.alert.color" :type="projectSettings.reportUploadIntro.alert.type"
            variant="tonal" border="start" prominent>
            <div v-html="projectSettings.reportUploadIntro.alert.text"></div>
          </v-alert>
        </v-card-text>
        <v-divider></v-divider>
        <v-card-actions class="pa-3">
          <v-spacer></v-spacer>
          <v-btn color="primary" variant="tonal" @click="isAlertPreviewDialogVisible = false">
            關閉
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>



    <!-- 授權流程測試：html2canvas 渲染用隱藏容器（與 AuthSigningPage 相同的 794px A4 寬度） -->
    <div ref="authTestRenderRef"
      style="position: absolute; left: -9999px; top: -9999px; width: 794px; background-color: white;"></div>

    <!-- QR Code 產生器 Dialog -->
    <QrCodeGenerator v-model="showQrDialog" :target-url="bookingPageUrl" />

    <!-- 批次名額提醒 -->
    <BatchQuotaAlertDialog v-model="quotaAlert.show" :mode="quotaAlert.mode" :batch-label="quotaAlert.label"
      :issues="quotaAlert.issues" @confirm="resolveQuotaAlert(true)" @edit="editFromQuotaAlert" />

    <!-- 名額測試（超級管理員） -->
    <BookingQuotaTestDialog v-if="isSuperAdmin" v-model="isQuotaTestOpen" :batch="quotaTestBatch"
      :batches="bookingBatches" :project-id="projectId" :project-name="projectName" />

    <v-snackbar v-model="snackbar.show" :color="snackbar.color" timeout="3000" location="top right">
      {{ snackbar.text }}
      <template v-slot:actions>
        <v-btn icon="mdi-close" variant="text" @click="snackbar.show = false"></v-btn>
      </template>
    </v-snackbar>
  </v-container>
</template>

<script setup>
import { ref, shallowRef, reactive, computed, onMounted, watch } from 'vue';
import RichTextEditor from '@/components/RichTextEditor.vue';
import DynamicFieldEditor from '@/components/DynamicFieldEditor.vue';
import CustomerMessageConfigDialog from '@/components/CustomerMessageConfigDialog.vue';
import QrCodeGenerator from '@/components/QrCodeGenerator.vue'; // QR Code 產生器
import BookingGuideButton from '@/components/BookingGuideButton.vue';
import BookingQuotaTestDialog from '@/components/BookingQuotaTestDialog.vue';
import BatchQuotaAlertDialog from '@/components/BatchQuotaAlertDialog.vue';
import { batchIssues, checkBatchQuota, countAssignedUnits } from '@/utils/batchQuotaHealth';
import InspProjectSettings from '@/views/admin/InspProjectSettings.vue';
import inspCategoriesItems from '@/views/admin/inspCategoriesItems.vue';
import PdfTemplateSettings from '@/components/PdfTemplateSettings.vue';
import FixedWidthScaler from '@/components/FixedWidthScaler.vue'; // 授權書預覽：固定輸出寬度等比縮放
import { applyAuthLogoSize, getAuthLogoHeightPx } from '@/utils/authLetterLogo'; // 授權書 LOGO 尺寸與首頁 LOGO 尺寸設定同步
import html2canvas from 'html2canvas'; // 授權流程測試：以目前範本實際渲染授權書圖檔
import draggable from 'vuedraggable'; // [New]
import { useRoute, useRouter } from 'vue-router';
import { useProjectStore } from '@/store/projectStore';
import { eachDayOfInterval, parseISO } from 'date-fns';
import VueDatePicker from '@vuepic/vue-datepicker';
import '@vuepic/vue-datepicker/dist/main.css';
import { useUserStore } from '@/store/user';
import { BOOKING_FIELD_LABEL_GROUPS, ensureFieldLabelsShape, getDefaultLabel } from '@/utils/bookingFieldLabels';

//  將所有來自 '@/api' 的引入合併成這一個
import {
  updateProjectSettings,
  updateBookingItemVisibility,
  subscribeBookingItemVisibility,
  fetchProjectConfig,
  checkDateConflicts,
  saveBatchWithRules,
  saveBookingBatch,
  fetchRulesForBatch,
  findDuplicateDateRules,
  fetchBookingBatches,
  deleteBookingBatch,
  manualTriggerSendReminders,
  testNotDownloadedReminderToAdmins,
  triggerNotDownloadedReportReminder,
  getNotificationRecipients,
  uploadAttachmentImage,
  deleteAttachmentImage,
  updateProjectSheetSettings, // 設定用
  listGoogleSheets,           // 列出 Sheet
  syncHouseholdsToSheet,      // 同步
  syncAppointmentsToSheet,    // 同步預約
  markNewBookingItemsUnopened,
  fetchActiveAppointmentsForPreview, // 批次預覽：讀取有效預約以計算已約/剩餘名額
  fetchAllHouseholds, // 批次名額提醒：統計指派到批次的戶數
  // 授權流程測試（驗屋授權書格式設定）
  fetchAllUnitsForBooking,
  initiateAuthSigningProcess,
  getAuthSigningSession,
  uploadAuthLetter,
  markAuthSessionComplete,
  cleanupTestAuthSessions,
  sendTestAuthLetter,
  getAuthTestRecipientCandidates
} from '@/api';


// --- START: ✓ 新增附件上傳邏輯 ---
const uploadAttachments = async () => {
  if (!filesToUpload.value || filesToUpload.value.length === 0) return;

  isUploadingAttachments.value = true;
  let uploadSuccessCount = 0;
  const errors = [];

  // 使用 Promise.all 並行上傳
  const uploadPromises = filesToUpload.value.map(async (file) => {
    try {
      const result = await uploadAttachmentImage(projectId.value, file); // ✓ 呼叫 API 上傳
      return result; // API 應返回 { name, url, path }
    } catch (error) {
      console.error(`檔案 ${file.name} 上傳失敗:`, error);
      errors.push(`${file.name}: ${error.message}`);
      return null; // 標記失敗
    }
  });

  const results = await Promise.all(uploadPromises);

  // 將成功上傳的結果加入「建案共用附件庫」(attachmentLibrary)
  if (!Array.isArray(projectSettings.value.attachmentLibrary)) {
    projectSettings.value.attachmentLibrary = []; // 確保陣列存在
  }
  results.forEach(result => {
    if (result) {
      projectSettings.value.attachmentLibrary.push(result);
      uploadSuccessCount++;
    }
  });

  // 清空已選擇的檔案
  filesToUpload.value = [];
  isUploadingAttachments.value = false;

  if (uploadSuccessCount > 0) {
    // 如果有成功上傳的檔案，觸發一次儲存設定
    showSnackbar(`成功上傳 ${uploadSuccessCount} 個附件，正在儲存...`, 'info');
    await saveSettings(); // ✓ 儲存更新後的 attachments 陣列
  }

  if (errors.length > 0) {
    showSnackbar(`有 ${errors.length} 個檔案上傳失敗:\n${errors.join('\n')}`, 'error');
  } else if (uploadSuccessCount > 0) {
    showSnackbar(`所有 ${uploadSuccessCount} 個附件已上傳並儲存！`, 'success');
  }
};
// --- END: ✓ 新增附件上傳邏輯 ---

// --- START: ✓ 修改附件刪除邏輯（改為從建案共用附件庫刪除） ---
// 正體中文註解：從「建案附件庫」刪除附件，並同步移除所有預約項目對此附件的勾選。
const deleteAttachment = async (index) => {
  const library = projectSettings.value.attachmentLibrary || [];
  const attachmentToDelete = library[index];
  if (!attachmentToDelete || !confirm(`您確定要從附件庫刪除「${attachmentToDelete.name}」嗎？\n刪除後，所有已勾選此附件的預約項目都將不再顯示。`)) {
    return;
  }

  // 正體中文註解：檢查附件物件中是否有 'path' 屬性，用以定位 Storage 上的檔案。
  if (!attachmentToDelete.path) {
    showSnackbar(`刪除失敗：附件資料缺少 'path' 屬性，無法定位檔案。`, 'error');
    console.error("刪除附件失敗：物件缺少 path 屬性", attachmentToDelete);
    return;
  }

  isDeletingAttachment.value = index; // 設置 loading 狀態

  try {
    // 1. 呼叫後端刪除 Storage 上的實體檔案
    await deleteAttachmentImage(attachmentToDelete.path);

    // 2. 從建案共用附件庫移除
    library.splice(index, 1);

    // 3. 同步從所有預約項目的勾選清單移除此附件
    const items = projectSettings.value.pageSettingsByItem || {};
    Object.values(items).forEach(ps => {
      const sel = ps?.intro?.selectedAttachmentPaths;
      if (Array.isArray(sel)) {
        const i = sel.indexOf(attachmentToDelete.path);
        if (i !== -1) sel.splice(i, 1);
      }
    });

    // 4. 儲存變更回 Firestore
    showSnackbar(`附件「${attachmentToDelete.name}」已刪除，正在儲存...`, 'info');
    await saveSettings();

    showSnackbar(`附件「${attachmentToDelete.name}」已成功刪除並儲存！`, 'success');

  } catch (error) {
    console.error(`刪除附件 ${attachmentToDelete.name} 失敗:`, error);
    showSnackbar(`刪除附件失敗: ${error.message}`, 'error');
  } finally {
    isDeletingAttachment.value = -1; // 清除 loading 狀態
  }
};

// --- 附件勾選邏輯：目前選取的預約項目，決定要顯示附件庫中的哪些檔案 ---
// 判斷某附件是否已被目前預約項目勾選
const isAttachmentSelected = (item) => {
  const intro = projectSettings.value.pageSettingsByItem?.[selectedBookingItemForSetting.value]?.intro;
  if (!intro || !Array.isArray(intro.selectedAttachmentPaths)) return false;
  return intro.selectedAttachmentPaths.includes(item.path);
};

// 切換某附件在目前預約項目的勾選狀態
const toggleAttachmentSelection = (item, val) => {
  const intro = projectSettings.value.pageSettingsByItem?.[selectedBookingItemForSetting.value]?.intro;
  if (!intro || !item?.path) return;
  if (!Array.isArray(intro.selectedAttachmentPaths)) intro.selectedAttachmentPaths = [];
  const idx = intro.selectedAttachmentPaths.indexOf(item.path);
  if (val && idx === -1) intro.selectedAttachmentPaths.push(item.path);
  else if (!val && idx !== -1) intro.selectedAttachmentPaths.splice(idx, 1);
};

// 附件庫向下相容遷移：
// 舊資料每個預約項目各自存 intro.attachments；新邏輯改為「建案共用附件庫 attachmentLibrary」+
// 「各項目勾選 intro.selectedAttachmentPaths」。此函式在載入設定後執行，將舊資料平滑升級。
function migrateAttachmentLibrary() {
  if (!Array.isArray(projectSettings.value.attachmentLibrary)) {
    projectSettings.value.attachmentLibrary = [];
  }
  const lib = projectSettings.value.attachmentLibrary;
  const libByPath = new Map(lib.filter(a => a && a.path).map(a => [a.path, a]));
  const items = projectSettings.value.pageSettingsByItem || {};
  Object.values(items).forEach(ps => {
    const intro = ps?.intro;
    if (!intro) return;
    const oldList = Array.isArray(intro.attachments) ? intro.attachments : [];
    // 將舊有的各項目附件併入共用附件庫（依 path 去重）
    oldList.forEach(a => {
      if (a && a.path && !libByPath.has(a.path)) {
        libByPath.set(a.path, a);
        lib.push(a);
      }
    });
    // 初始化勾選清單：若尚無 selectedAttachmentPaths，沿用舊有 attachments 的 path，
    // 確保升級後既有附件仍維持原本的顯示狀態。
    if (!Array.isArray(intro.selectedAttachmentPaths)) {
      intro.selectedAttachmentPaths = oldList.map(a => a && a.path).filter(Boolean);
    }
  });
}



import { v4 as uuidv4 } from 'uuid';


const isTesting = ref(false);
const isSendingLineNotification = ref(false);

// --- LINE 通知名單 Dialog 相關 ---
const isRecipientDialogOpen = ref(false);
const isLoadingRecipients = ref(false);
const recipientList = ref([]);
const selectedRecipients = ref([]);
const filesToUpload = ref([]); // ✓ 新增：綁定 v-file-input
const isUploadingAttachments = ref(false); // ✓ 新增：控制上傳按鈕 loading
const isDeletingAttachment = ref(-1); // ✓ 新增：控制刪除按鈕 loading (用索引區分)

// --- Sheet Sync States ---
const sheetTabsHouseholds = ref([]);
const sheetTabsAppointments = ref([]);
const serviceAccountEmail = ref('');
const isLoadingTabsHouseholds = ref(false);
const isLoadingTabsAppointments = ref(false);
const isSyncingHouseholds = ref(false);
const isSyncingAppointments = ref(false);
const syncResult = ref(null);

const fetchSheetTabs = async (type) => {
  let sheetId, targetTabsRef, loadingRef;

  if (type === 'households') {
    sheetId = projectSettings.value.googleSheetId;
    targetTabsRef = sheetTabsHouseholds;
    loadingRef = isLoadingTabsHouseholds;
  } else if (type === 'appointments') {
    sheetId = projectSettings.value.appointmentsSheetId;
    targetTabsRef = sheetTabsAppointments;
    loadingRef = isLoadingTabsAppointments;
  } else {
    return;
  }

  if (!sheetId) {
    showSnackbar('請先輸入 Google Sheet ID', 'warning');
    return;
  }

  loadingRef.value = true;
  syncResult.value = null;
  try {
    const res = await listGoogleSheets(sheetId);
    targetTabsRef.value = res.sheetNames || [];
    serviceAccountEmail.value = res.agentEmail || '';
    showSnackbar('成功讀取工作表列表', 'success');
  } catch (error) {
    showSnackbar(`讀取失敗: ${error.message}`, 'error');
  } finally {
    loadingRef.value = false;
  }
};

const handleManualSync = async (type) => {
  let sheetId, tabName, syncFunc, label, syncingRef;

  if (type === 'households') {
    sheetId = projectSettings.value.googleSheetId;
    tabName = projectSettings.value.googleSheetTabName;
    syncFunc = syncHouseholdsToSheet;
    label = '戶別資料';
    syncingRef = isSyncingHouseholds;
  } else if (type === 'appointments') {
    sheetId = projectSettings.value.appointmentsSheetId;
    tabName = projectSettings.value.appointmentsSheetTabName;
    syncFunc = syncAppointmentsToSheet;
    label = '預約資料';
    syncingRef = isSyncingAppointments;
  } else {
    return;
  }

  if (!sheetId || !tabName) {
    showSnackbar(`請先設定 ${label} 的 Sheet ID 與 Tab Name`, 'error');
    return;
  }

  // 1. Save Settings First
  await saveSettings();

  // 2. Trigger Sync
  if (!confirm(`確定要執行「${label}」全量同步嗎？這將會覆蓋 Sheet 上的現有資料。`)) return;

  syncingRef.value = true;
  syncResult.value = null;
  try {
    const res = await syncFunc({
      projectId: projectId.value,
      spreadsheetId: sheetId,
      sheetName: tabName
    });
    syncResult.value = { status: 'success', message: `${res.message} (共 ${res.count} 筆)` };
    showSnackbar(`${label} 同步成功！`, 'success');
  } catch (error) {
    syncResult.value = { status: 'error', message: error.message };
    showSnackbar(`${label} 同步失敗: ` + error.message, 'error');
  } finally {
    syncingRef.value = false;
  }
};

const scheduleTimeOptions = computed(() => {
  const options = [];
  for (let hour = 8; hour < 18; hour++) {
    const hourStr = hour.toString().padStart(2, '0');
    options.push(`${hourStr}:00`);
    options.push(`${hourStr}:30`);
  }
  options.push('18:00');
  return options;
});

const runManualTrigger = async () => {
  if (!confirm('您確定要手動觸發一次「未上傳報告提醒」任務嗎？')) {
    return;
  }
  isTesting.value = true;
  try {
    const result = await manualTriggerSendReminders();
    alert(`觸發成功：${result.message}`); // 顯示成功訊息
  } catch (error) {
    alert(`觸發失敗：${error.message}`);
  } finally {
    isTesting.value = false;
  }
};

// 超級管理員測試：驗屋報告未下載 LINE 通知（僅發送給超級管理員/系統管理員，不通知其他人員）
const isTestingNotDownloaded = ref(false);
const runAdminNotDownloadedTest = async () => {
  if (!confirm('確定要立即測試「驗屋報告未下載」LINE 通知嗎？\n\n系統會立刻執行一次未下載報告檢查，通知僅會發送給超級管理員/系統管理員，不會發送給其他人員。')) {
    return;
  }
  isTestingNotDownloaded.value = true;
  try {
    const result = await testNotDownloadedReminderToAdmins(projectId.value, userStore.user?.key);
    alert(`測試成功：${result.message}`);
  } catch (error) {
    alert(`測試失敗：${error.message}`);
  } finally {
    isTestingNotDownloaded.value = false;
  }
};



// --- Computed Properties ---
const projectName = computed(() => projectStore.idToNameMap[projectId.value] || '');


// --- Component State ---
const route = useRoute();
const router = useRouter();
const projectStore = useProjectStore();

// 2. 新增權限判斷 Computed
const isAdmin = computed(() => {
  const roles = userStore.currentUserRoles || [];
  return roles.includes('超級管理員') || roles.includes('系統管理員');
});

const isSuperAdmin = computed(() => (userStore.currentUserRoles || []).includes('超級管理員'));

// 名額測試（超級管理員）
const isQuotaTestOpen = ref(false);
const quotaTestBatch = ref(null);
function openQuotaTest(item) {
  quotaTestBatch.value = item;
  isQuotaTestOpen.value = true;
}

// 驗屋系統權限判斷
const hasInspectionSystemPermission = computed(() => {
  if (isAdmin.value) return true;
  return userStore.hasProjectPermission('驗屋系統', projectName.value);
});

// 驗屋系統設定子 Tab
const inspSystemSubTab = ref('inspProjectSettings');

// --- Google Sheet 同步相關狀態 ---
const syncDateRange = ref(null);
// const isSyncing = ref(false); // Removed in favor of specific sync states
const isSavingSheetSettings = ref(false);

// 日期範圍驗證 Computed
const isSyncRangeValid = computed(() => {
  if (!syncDateRange.value || syncDateRange.value.length !== 2) return false;
  const start = new Date(syncDateRange.value[0]);
  const end = new Date(syncDateRange.value[1]);
  // 檢查是否為週一到週日 (根據您的需求，也可放寬限制)
  return start.getDay() === 1 && end.getDay() === 0;
});

const syncDateError = computed(() => {
  if (!syncDateRange.value) return '';
  if (!isSyncRangeValid.value && syncDateRange.value.length === 2) {
    return '請選擇完整的週次 (週一 ~ 週日)';
  }
  return '';
});


const userStore = useUserStore(); // <--- 1. 初始化 UserStore
const projectId = ref(route.params.projectId);
const showQrDialog = ref(false);
const bookingPageUrl = computed(() => {
  return `${window.location.origin}/#/booking/${projectId.value}`;
});
const isLoading = ref(true);
const isSaving = ref(false);
const activeTab = ref('batches');
const settingsSubTab = ref('general');

// 使用說明「?」依目前分頁跳到對應章節
const GUIDE_SECTION_BY_SUBTAB = {
  general: 'open',
  'shared-page-settings': 'page',
  content: 'page',
  rules: 'menu',
  'report-settings': 'reports',
  'customer-messages': 'feedback',
};
const guideSection = computed(() => {
  if (activeTab.value === 'batches') return 'batches';
  if (activeTab.value === 'settings') return GUIDE_SECTION_BY_SUBTAB[settingsSubTab.value] || 'start';
  return 'start';
});
const snackbar = reactive({ show: false, text: '', color: 'success' });
const isBatchLoading = ref(false);
const showDeletedItems = ref(false); // 控制是否顯示已刪除的預約項目
const isBatchDialogVisible = ref(false);
const isBatchGuideVisible = ref(false);
const batchForm = ref(null);
const bookingBatches = ref([]);

// --- 批次名額提醒：沒有名額、約滿、日期已過、未指派戶別（客戶前台會看到「無可預約日期」）---
// 已截止的批次不檢查；規則／預約／戶別在載入批次後背景讀取
const quotaSource = shallowRef(null); // { projectId, appointments, households, rulesByBatch }
let quotaLoadToken = 0;
const quotaAlert = reactive({ show: false, mode: 'info', label: '', issues: [], batch: null });
let quotaAlertResolve = null;

const batchDisplayLabel = (batch) => `${batch.bookingType || ''}（${batch.batchCode ?? ''}）`;
const isBatchEnded = (batch) => getBatchStatus(batch).text.startsWith('已截止');
const taipeiToday = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });

// 客戶在前台可選的方式／子選項（與 BookingPage 相同來源）
const quotaMenuMethods = (bookingType) => {
  const menu = projectSettings.value.bookingMenu || [];
  if (!menu.length) {
    return (projectSettings.value.bookingMethodOptions || []).map(method => ({ method, subOptions: [] }));
  }
  const item = menu.find(i => i.title === bookingType && !i.deleted);
  return (item?.methods || []).filter(m => !m.deleted)
    .map(m => ({ method: m.title, subOptions: Array.isArray(m.subOptions) ? m.subOptions : [] }));
};

const computeBatchIssues = (batch, rules, { batches = bookingBatches.value, checkUnits = true } = {}) => {
  const source = quotaSource.value;
  const check = checkBatchQuota({
    batch,
    batches,
    groups: projectSettings.value.bookingCapacityGroups || [],
    menuMethods: quotaMenuMethods(batch.bookingType),
    rules,
    appointments: source?.appointments || [],
    today: taipeiToday(),
  });
  // 戶別讀不到（空清單）時不判斷指派，避免誤報
  const households = source?.households || [];
  const unitCount = checkUnits && households.length ? countAssignedUnits(households, batch) : null;
  return batchIssues(check, { unitCount });
};

const batchIssueMap = computed(() => {
  const map = {};
  const source = quotaSource.value;
  if (!source || source.projectId !== projectId.value) return map;
  for (const batch of bookingBatches.value) {
    const rules = source.rulesByBatch[batch.id];
    if (!rules || isBatchEnded(batch)) continue;
    const issues = computeBatchIssues(batch, rules);
    if (issues.length) map[batch.id] = issues;
  }
  return map;
});

const batchQuotaAlerts = computed(() => bookingBatches.value
  .filter(batch => batchIssueMap.value[batch.id])
  .map(batch => ({ batch, issues: batchIssueMap.value[batch.id] })));

async function loadBatchQuotaChecks() {
  const token = ++quotaLoadToken;
  const pid = projectId.value;
  const targets = bookingBatches.value.filter(b => b.id && !isBatchEnded(b));
  if (!pid || !targets.length) {
    quotaSource.value = null;
    return;
  }
  try {
    const [appointments, households, ...rulesList] = await Promise.all([
      fetchActiveAppointmentsForPreview(pid),
      fetchAllHouseholds(pid),
      ...targets.map(b => fetchRulesForBatch(b.id, { throwOnError: true })),
    ]);
    if (token !== quotaLoadToken) return;
    const rulesByBatch = {};
    targets.forEach((b, i) => { rulesByBatch[b.id] = rulesList[i]; });
    quotaSource.value = { projectId: pid, appointments, households, rulesByBatch };
  } catch (error) {
    // 讀取失敗就不顯示提醒，不影響批次管理
    console.warn('[批次名額提醒] 讀取失敗:', error);
    if (token === quotaLoadToken) quotaSource.value = null;
  }
}

// 手動開放前：重新讀這個批次的規則再檢查（已截止的批次平常不檢查）
async function checkBatchIssuesNow(batch) {
  const pid = projectId.value;
  const cached = quotaSource.value?.projectId === pid ? quotaSource.value : null;
  const [rules, appointments, households] = await Promise.all([
    fetchRulesForBatch(batch.id, { throwOnError: true }),
    cached ? cached.appointments : fetchActiveAppointmentsForPreview(pid),
    cached ? cached.households : fetchAllHouseholds(pid),
  ]);
  if (projectId.value !== pid) return [];
  quotaSource.value = {
    projectId: pid, appointments, households,
    rulesByBatch: { ...(cached?.rulesByBatch || {}), [batch.id]: rules },
  };
  return computeBatchIssues(batch, rules);
}

// 儲存前：以儲存後的結果檢查——只有勾選的日期會寫入，其餘日期維持原本的規則
// （指派戶別是儲存後的事，不在這裡提醒）
let editedBatchSavedRules = {}; // 開啟編輯視窗時讀到的規則
function editedBatchQuotaIssues() {
  const bookingType = currentBatchTypeRaw.value;
  if (!bookingType) return [];
  const rules = { ...editedBatchSavedRules };
  selectedDaysForEditing.value.forEach(day => {
    const dateKey = formatDate(day);
    if (editedBatch.value.dailyRules[dateKey]) rules[dateKey] = editedBatch.value.dailyRules[dateKey];
  });
  const batch = { ...editedBatch.value, bookingType, projectId: projectId.value };
  const batches = [...bookingBatches.value.filter(b => b.id !== batch.id), batch];
  return computeBatchIssues(batch, rules, { batches, checkUnits: false });
}

function resolveQuotaAlert(result) {
  const resolve = quotaAlertResolve;
  quotaAlertResolve = null;
  quotaAlert.show = false;
  if (resolve) resolve(result);
}
watch(() => quotaAlert.show, (show) => { if (!show) resolveQuotaAlert(false); });

function openQuotaAlertInfo(batch) {
  const issues = batchIssueMap.value[batch.id];
  if (!issues) return;
  Object.assign(quotaAlert, { mode: 'info', label: batchDisplayLabel(batch), issues, batch, show: true });
}

// 確認視窗：回傳是否仍要繼續
function confirmQuotaAlert(mode, label, issues) {
  resolveQuotaAlert(false);
  Object.assign(quotaAlert, { mode, label, issues, batch: null, show: true });
  return new Promise(resolve => { quotaAlertResolve = resolve; });
}

function editFromQuotaAlert() {
  const batch = bookingBatches.value.find(b => b.id === quotaAlert.batch?.id);
  quotaAlert.show = false;
  if (batch) openBatchDialog(batch);
}

// --- 預約項目未建立預約方式提醒 ---
const openBookingMenuPanel = ref(null); // 「預約選單與人員」目前展開的項目（以 title 為值）
const setOpenBookingMenuPanel = (v) => { openBookingMenuPanel.value = v; };
const noMethodDialog = reactive({ show: false, items: [] });
const noMethodListPrompted = ref(false); // 批次列表提醒：每次進入批次管理分頁只提醒一次

// 該預約項目是否存在於選單且沒有任何有效方式（不存在或「其他」則不提醒）
const itemHasNoMethods = (title) => {
  if (!title || title === '其他') return false;
  const item = (projectSettings.value.bookingMenu || []).find(i => i.title === title && !i.deleted);
  if (!item) return false;
  return (item.methods || []).filter(m => !m.deleted).length === 0;
};

// 顯示提醒；回傳是否有任何項目需要提醒
const showNoMethodDialog = (titles) => {
  const list = [...new Set((titles || []).filter(Boolean))].filter(itemHasNoMethods);
  if (list.length === 0) return false;
  noMethodDialog.items = list;
  noMethodDialog.show = true;
  return true;
};

// 進入批次管理分頁時：檢查所有既有批次所屬項目
const promptNoMethodForBatchList = () => {
  if (noMethodListPrompted.value || activeTab.value !== 'batches' || isLoading.value) return;
  noMethodListPrompted.value = true;
  showNoMethodDialog(bookingBatches.value.map(b => b.bookingType));
};

// 前往建立：切到「預約選單與人員」、展開該項目並直接開啟「新增選擇方式」
const goCreateMethod = async (title) => {
  noMethodDialog.show = false;
  isBatchDialogVisible.value = false;
  activeTab.value = 'settings';
  settingsSubTab.value = 'rules';
  openBookingMenuPanel.value = title;
  const idx = activeBookingMenu.value.findIndex(i => i.title === title);
  if (idx === -1) return;
  await nextTick();
  openEditMethodDialog(idx);
};

//  建立 computed 屬性，動態產生預約項目選項
const bookingTypeOptions = computed(() => {
  if (projectSettings.value.bookingMenu && projectSettings.value.bookingMenu.length > 0) {
    return projectSettings.value.bookingMenu.filter(item => !item.deleted).map(item => item.title);
  }
  // Fallback
  const types = Array.isArray(projectSettings.value.bookingTypes) ? projectSettings.value.bookingTypes : [];
  return [...types, '其他'];
});

// 篩選出未刪除的 bookingMenu 項目（用於 draggable 顯示）
const activeBookingMenu = computed({
  get: () => {
    if (!projectSettings.value.bookingMenu) return [];
    return projectSettings.value.bookingMenu.filter(item => !item.deleted);
  },
  set: (newVal) => {
    // draggable 排序時，合併回已刪除的項目
    const deletedItems = (projectSettings.value.bookingMenu || []).filter(item => item.deleted);
    projectSettings.value.bookingMenu = [...newVal, ...deletedItems];
  }
});

// 取得某個預約項目目前已勾選的選擇方式陣列（給提醒設定 UI 使用）
const getReminderMethodsForType = (bookingType) => {
  const conditions = projectSettings.value.reportSettings?.uploadReminderConditions || [];
  const condition = conditions.find(c => c.bookingType === bookingType);
  return condition ? (condition.methods || []) : [];
};

// 更新某個預約項目的選擇方式陣列；若清空則移除該項目的條目
const setReminderMethodsForType = (bookingType, methods) => {
  if (!projectSettings.value.reportSettings) return;
  if (!Array.isArray(projectSettings.value.reportSettings.uploadReminderConditions)) {
    projectSettings.value.reportSettings.uploadReminderConditions = [];
  }
  const conditions = projectSettings.value.reportSettings.uploadReminderConditions;
  const cleanMethods = Array.isArray(methods) ? methods.filter(m => !!m) : [];
  const idx = conditions.findIndex(c => c.bookingType === bookingType);
  if (cleanMethods.length === 0) {
    if (idx !== -1) conditions.splice(idx, 1);
  } else if (idx === -1) {
    conditions.push({ bookingType, methods: cleanMethods });
  } else {
    conditions[idx].methods = cleanMethods;
  }
};

// 已刪除的項目列表
const deletedBookingMenu = computed(() => {
  if (!projectSettings.value.bookingMenu) return [];
  return projectSettings.value.bookingMenu.filter(item => item.deleted);
});

// 該預約項目是否已對客戶隱藏（預約頁面設定的「客戶可見」開關，未設定時預設可見）
function isItemHiddenFromCustomer(title) {
  return projectSettings.value.pageSettingsByItem?.[title]?.visibleToCustomer === false;
}

// 切換預約項目「客戶可見」：立即寫入資料庫，不需按「儲存設定」
const itemVisibilitySavingTitle = ref('');
const itemVisibilitySaving = computed(() => !!itemVisibilitySavingTitle.value);
async function toggleItemVisibility(title, value) {
  if (!title || itemVisibilitySaving.value) return;
  ensurePageSettingsForItem(title);
  const newVal = value === true;
  const ps = projectSettings.value.pageSettingsByItem?.[title];
  const oldVal = ps ? ps.visibleToCustomer !== false : true;
  if (ps) ps.visibleToCustomer = newVal; // 先更新畫面

  itemVisibilitySavingTitle.value = title;
  try {
    const res = await updateBookingItemVisibility(projectId.value, title, newVal);
    if (res.status !== 'success') throw new Error(res.message);
    showSnackbar(newVal
      ? `「${title}」已設為客戶可見，立即生效`
      : `「${title}」已對客戶隱藏，立即生效`);
  } catch (err) {
    if (ps) ps.visibleToCustomer = oldVal; // 儲存失敗時還原
    showSnackbar(`儲存失敗: ${err.message || '未知錯誤'}`, 'error');
  } finally {
    itemVisibilitySavingTitle.value = '';
  }
}

// 批次手動開放／截止（bookingBatches.openOverride）：依時間＝未設定；切換後立即儲存
const BATCH_OPEN_MODE_OPTIONS = [
  { value: 'auto', label: '依時間' },
  { value: 'open', label: '開放' },
  { value: 'closed', label: '截止' },
];
const BATCH_OPEN_MODE_COLORS = { auto: 'primary', open: 'green', closed: 'red-darken-1' };
const batchOpenSavingId = ref('');
const batchOpenSavingMode = ref('');

function batchOpenMode(item) {
  return item.openOverride === 'open' || item.openOverride === 'closed' ? item.openOverride : 'auto';
}

async function setBatchOpenMode(item, mode) {
  if (!item?.id || !BATCH_OPEN_MODE_COLORS[mode] || mode === batchOpenMode(item) || batchOpenSavingId.value) return;
  const openOverride = mode === 'auto' ? null : mode;
  const label = `${item.bookingType}（${item.batchCode}）`;
  batchOpenSavingId.value = item.id;
  batchOpenSavingMode.value = mode;
  // 手動開放前：沒有名額或沒有戶別時先確認（檢查失敗不擋開放）
  if (mode === 'open') {
    let issues = [];
    try {
      issues = await checkBatchIssuesNow(item);
    } catch (error) {
      console.warn('[批次名額提醒] 開放前檢查失敗:', error);
    }
    if (issues.length) {
      batchOpenSavingId.value = '';
      batchOpenSavingMode.value = '';
      if (!(await confirmQuotaAlert('open', label, issues))) return;
      if (batchOpenSavingId.value) return;
      batchOpenSavingId.value = item.id;
      batchOpenSavingMode.value = mode;
    }
  }
  try {
    const res = await saveBookingBatch({ id: item.id, openOverride });
    if (res.status !== 'success') throw new Error(res.message);
    const idx = bookingBatches.value.findIndex(b => b.id === item.id);
    if (idx > -1) bookingBatches.value[idx] = { ...bookingBatches.value[idx], openOverride };
    if (editedBatch.value.id === item.id) editedBatch.value.openOverride = openOverride;
  } catch (err) {
    showSnackbar(`儲存失敗: ${err.message || '未知錯誤'}`, 'error');
    return;
  } finally {
    batchOpenSavingId.value = '';
    batchOpenSavingMode.value = '';
  }

  // 手動開放時，項目若對客戶隱藏就一併打開（與到時間自動開放一致）
  let visibilityNote = '';
  if (mode === 'open' && isItemHiddenFromCustomer(item.bookingType)) {
    ensurePageSettingsForItem(item.bookingType);
    const res = await updateBookingItemVisibility(projectId.value, item.bookingType, true);
    if (res.status === 'success') {
      projectSettings.value.pageSettingsByItem[item.bookingType].visibleToCustomer = true;
      visibilityNote = `，並開啟「${item.bookingType}」客戶可見`;
    } else {
      showSnackbar(`${label}已手動開放，但開啟客戶可見失敗: ${res.message || '未知錯誤'}`, 'error');
      return;
    }
  }
  const actionText = { auto: '改為依時間開放', open: '已手動開放', closed: '已手動截止' }[mode];
  showSnackbar(`${label}${actionText}${visibilityNote}，立即生效`);
}

// 只同步可見欄位，保留尚未儲存的頁面文字、附件與其他設定。
watch([projectId, isLoading], ([id, loading], _previous, onCleanup) => {
  if (!id || loading) return;
  const unsubscribe = subscribeBookingItemVisibility(id, settingsByItem => {
    const titles = new Set([
      ...Object.keys(projectSettings.value.pageSettingsByItem || {}),
      ...Object.keys(settingsByItem),
    ]);
    for (const title of titles) {
      ensurePageSettingsForItem(title);
      projectSettings.value.pageSettingsByItem[title].visibleToCustomer =
        settingsByItem[title]?.visibleToCustomer !== false;
    }
  }, error => {
    console.error('預約項目可見性同步失敗:', error);
    showSnackbar('對外顯示狀態同步失敗，請重新整理頁面確認最新狀態。', 'error');
  });
  onCleanup(unsubscribe);
});

// Derived Available Booking Types for Capacity Groups
const availableBookingTypes = computed(() => {
  return bookingTypeOptions.value.filter(type => type !== '其他');
});

// 目前編輯批次的預約項目顯示名稱（含「其他」自訂值）
const currentBatchTypeLabel = computed(() => {
  return editedBatch.value.bookingType === '其他'
    ? (customBookingType.value || '本批次')
    : (editedBatch.value.bookingType || '本批次');
});

// 目前編輯批次的預約項目（實際字串，含「其他」自訂值；用於群組換算）
const currentBatchTypeRaw = computed(() => {
  return editedBatch.value.bookingType === '其他'
    ? customBookingType.value
    : editedBatch.value.bookingType;
});

// 「跨不同預約項目」時，使用者勾選要與本批次共用名額的其他項目
const sharedWithSelection = ref([]);

// 可勾選的其他項目（排除本批次自己）
const sharedSelectableTypes = computed(() => {
  return availableBookingTypes.value.filter(t => t !== currentBatchTypeRaw.value);
});

// 即時預覽：本批次 ＋ 已選項目
const sharedPreviewParts = computed(() => {
  return [currentBatchTypeLabel.value, ...sharedWithSelection.value];
});
const sharedHasSelection = computed(() => sharedWithSelection.value.length >= 1);

// 「相同預約項目分批」檢視：列出同一 bookingType 的其他批次
const sameTypeOtherBatches = computed(() => {
  const ct = currentBatchTypeRaw.value;
  if (!ct) return [];
  return bookingBatches.value.filter(b =>
    b && b.bookingType === ct && b.id !== editedBatch.value.id
  );
});
// 其中同為「共用名額」者＝會與本批次自動共用同時段名額
const sameTypeSharedBatches = computed(() =>
  sameTypeOtherBatches.value.filter(b => (b.quotaMode || 'shared') === 'shared')
);
// 其中為「獨立名額」者＝不與本批次共用（僅提示數量）
const sameTypeIsolatedCount = computed(() =>
  sameTypeOtherBatches.value.filter(b => (b.quotaMode || 'shared') === 'isolated').length
);

// 開啟批次時：從專案層級群組推算本批次目前已與哪些項目共用（含本批次的第一個 ≥2 群組）
function deriveSharedSelection(currentType) {
  if (!currentType) return [];
  const groups = projectSettings.value.bookingCapacityGroups || [];
  const g = groups.find(x =>
    x && Array.isArray(x.types) && x.types.includes(currentType) && x.types.length >= 2
  );
  if (!g) return [];
  const known = new Set(availableBookingTypes.value);
  return g.types.filter(t => t !== currentType && known.has(t));
}

// 儲存時：把使用者的勾選換算回專案層級 bookingCapacityGroups（後端不變）
// - crossItem：S = 本批次 ∪ 已選；先把 S 內項目從既有群組剝離，再以 S 成為唯一權威群組
// - sameItem：把本批次項目從群組移除，讓後端回到「僅同 bookingType 跨批次共用」
function buildCapacityGroupsForSave() {
  const existing = Array.isArray(projectSettings.value.bookingCapacityGroups)
    ? JSON.parse(JSON.stringify(projectSettings.value.bookingCapacityGroups))
    : [];
  const currentType = currentBatchTypeRaw.value;
  if (!currentType || editedBatch.value.quotaMode !== 'shared') return existing;

  if (editedBatch.value.sharedScope === 'crossItem') {
    const S = Array.from(new Set([currentType, ...sharedWithSelection.value])).filter(Boolean);
    const cleaned = existing
      .map(g => ({ ...g, types: (g.types || []).filter(t => !S.includes(t)) }))
      .filter(g => Array.isArray(g.types) && g.types.length >= 2);
    cleaned.push({ types: S });
    return cleaned;
  }

  return existing
    .map(g => ({ ...g, types: (g.types || []).filter(t => t !== currentType) }))
    .filter(g => Array.isArray(g.types) && g.types.length >= 2);
}

const addCapacityGroup = () => {
  if (!projectSettings.value.bookingCapacityGroups) {
    projectSettings.value.bookingCapacityGroups = [];
  }
  projectSettings.value.bookingCapacityGroups.push({ types: [] });
};

const removeCapacityGroup = (index) => {
  if (projectSettings.value.bookingCapacityGroups && projectSettings.value.bookingCapacityGroups.length > index) {
    projectSettings.value.bookingCapacityGroups.splice(index, 1);
  }
};

// [New] Computed: Available methods for the selected batch booking type
const availableBatchMethods = computed(() => {
  const selectedType = editedBatch.value.bookingType;
  if (!selectedType || selectedType === '其他') return [];

  if (projectSettings.value.bookingMenu && projectSettings.value.bookingMenu.length > 0) {
    const item = projectSettings.value.bookingMenu.find(i => i.title === selectedType && !i.deleted);
    if (item && item.methods) {
      return item.methods.filter(m => !m.deleted).map(m => m.title);
    }
  }

  // Fallback
  return projectSettings.value.bookingMethodOptions || [];
});

// 計算各方式是否有子選項（用於 UI 判斷是否顯示方式名額輸入）
const batchMethodSubOptionsMap = computed(() => {
  const selectedType = editedBatch.value.bookingType;
  if (!selectedType || !projectSettings.value.bookingMenu?.length) return {};
  const item = projectSettings.value.bookingMenu.find(i => i.title === selectedType && !i.deleted);
  if (!item?.methods) return {};
  const map = {};
  item.methods.filter(m => !m.deleted).forEach(m => {
    map[m.title] = (m.subOptions && Array.isArray(m.subOptions)) ? m.subOptions : [];
  });
  return map;
});

// [New] Computed: Available sub-options for the selected batch methods
const availableBatchSubOptions = computed(() => {
  const selectedType = editedBatch.value.bookingType;
  if (!selectedType || selectedType === '其他') return [];
  if (projectSettings.value.bookingMenu && projectSettings.value.bookingMenu.length > 0) {
    const item = projectSettings.value.bookingMenu.find(i => i.title === selectedType && !i.deleted);
    if (item && item.methods) {
      let subOpts = [];
      item.methods.filter(m => !m.deleted).forEach(m => {
        if (m.subOptions && Array.isArray(m.subOptions)) {
          subOpts.push(...m.subOptions);
        }
      });
      return [...new Set(subOpts)];
    }
  }
  return [];
});

// [New] Computed: Available methods for the previewed batch
const previewBatchMethods = computed(() => {
  if (!batchToPreview.value) return [];
  const selectedType = batchToPreview.value.bookingType;
  if (!selectedType || selectedType === '其他') return [];

  if (projectSettings.value.bookingMenu && projectSettings.value.bookingMenu.length > 0) {
    const item = projectSettings.value.bookingMenu.find(i => i.title === selectedType && !i.deleted);
    if (item && item.methods) {
      return item.methods.filter(m => !m.deleted).map(m => m.title);
    }
  }

  // Fallback
  return projectSettings.value.bookingMethodOptions || [];
});

// [新增] 取得預覽批次的所有子項目
const previewBatchSubOptions = computed(() => {
  if (!batchToPreview.value) return [];
  const selectedType = batchToPreview.value.bookingType;
  if (!selectedType || selectedType === '其他') return [];

  if (projectSettings.value.bookingMenu && projectSettings.value.bookingMenu.length > 0) {
    const item = projectSettings.value.bookingMenu.find(i => i.title === selectedType && !i.deleted);
    if (item && item.methods) {
      const subOpts = [];
      item.methods.filter(m => !m.deleted).forEach(m => {
        if (m.subOptions && Array.isArray(m.subOptions)) {
          subOpts.push(...m.subOptions);
        }
      });
      return [...new Set(subOpts)]; // 去重
    }
  }

  return [];
});

// [新增] 排程時間選擇器的狀態
const menuPublishStart = ref(false);
const menuPublishEnd = ref(false);
const activePickerTabPubStart = ref(0);
const activePickerTabPubEnd = ref(0);
const tempPubStartDate = ref(new Date());
const tempPubStartTime = ref("00:00");
const tempPubEndDate = ref(new Date());
const tempPubEndTime = ref("23:59");


//  將 defaultSettings 從 const 常數改為 computed 屬性
const defaultSettings = computed(() => ({
  pageTitle: `${projectName.value} 線上預約系統`,
  titleColor: '#FFFFFF',
  themeColor: '#0D47A1',
  logoUrl: '',
  logoSize: 'medium', // 預約頁 LOGO 顯示尺寸: small(40px) / medium(56px) / large(80px) / xlarge(110px) / xxlarge(140px)
  checkDuplicate: "OFF",
  validateId: "OFF",
  bookingTypes: [],
  showReportUploadButton: false,
  showReportUploadButton: false,
  bookingMethodOptions: [],
  bookingMethodConfigs: {}, // [New]
  customerMessageConfigs: [], // [New] 客戶回傳功能設定
  inspectionStaff: [],
  inspectionReportTemplateUrl: '',
  isPublished: false,
  enableScheduledPublish: false, // [新增]
  publishStartTime: null,        // [新增]
  publishEndTime: null,          // [新增]
  lineChannelAccessTokenSecretName: '', // [新增] LINE Token Secret Name
  authLetterTemplate: '', // [新增] 授權書範本
  //  intro 物件中的 "富宇富御" 全部替換為 ${projectName.value}
  intro: {
    greeting: `<p>親愛的 <strong>${projectName.value}</strong> 貴賓您好：</p>`,
    body: `<p>歡迎使用「${projectName.value}」線上預約系統，請依下方步驟完成您的預約。</p>`,
    alert: {
      show: true,
      showConfirmation: false,
      color: 'error',
      type: 'info',
      title: '預約說明',
      text: `
          <p>親愛的客戶，感謝您承購「${projectName.value}」，本案已於2025/XX/XX取得使用執照，並於室內屋況完成後進行驗收。</p>
          <p>因驗屋時段分別，請盡早填妥以下資訊預約，以便為您事先安排服務人員，謝謝您的配合。</p>
          <ul class="pl-5 mt-4" style="list-style-type: none;">
            <li class="mb-2"><strong>⚠️</strong> 代驗公司因驗屋時間需求僅開放預約9:30或13:30。</li>
            <li class="mb-2"><strong>⚠️</strong> 若有代驗公司請於預約系統填寫代驗公司名稱。</li>
            <li class="mb-2"><strong>⚠️</strong> 代驗公司-自行檢測水電及弱電。</li>
            <li class="mb-2"><strong>⚠️</strong> 屋主自驗或設計師陪驗 - 水電及弱電驗屋流程將由建設公司提供專業測試流程。</li>
            <li class="mb-2"><strong>⚠️</strong> 產權人若無法親自驗屋,需填寫授權書屋主及受託人雙方均需簽名。</li>
            <li class="mb-2"><strong>⚠️</strong> 非屋主關係或驗屋人員謝絕參與。</li>
            <li class="mb-2"><strong>⚠️</strong> 針對陽台及浴室基於合理使用房屋之正常狀況，不同意進行淹水測試，驗屋方式請以房屋使用合理性為原則。</li>
            <li class="mb-2"><strong>⚠️</strong> 如有相關廠商(廚具、空調、衛浴等)/ 設計師丈量需求，請安排於初驗時一同前來，之後不另開放。</li>
          </ul>
          <p class="mt-6"><strong>有關買賣合約特記事項提醒 :</strong></p>
          <ol class="pl-5 mt-4">
            <li class="mb-3">石材為天然化石積壓而生，切割後表面易出現結晶體及放射狀紋或裂紋之天然色澤紋路，因季節變化或時間因素致使有受潮含水、自然裂紋變形等情況係自然現象，選擇天然石材為鋪面應有認知，如有上述情形，非賣方之故意，買方同意應以施工當時色澤紋為主；亦不得將上列情形視為瑕疵而作任何主張或請求。</li>
            <li class="mb-3">本案所使用之拋光石英磚及地壁磚建材因釉料及高溫窯燒，製程中因熱脹冷縮產生細微翹曲，無法達到每一片接合之平整性，及地壁磚微量之色差，另因石英磚地坪施作工法改良後，為因增加黏著點而使用鋸齒狀刮刀，致使產生水泥收縮後黏著微量不平均，以致在敲打時會有些微不同之聲音，（單片敲打不同之聲音不得超過三分之一以上），係屬無法抗拒之正常現象，如有上述情形，非賣方之故意，買方同意亦不得將上列情形視為瑕疵而作任何主張或請求。</li>
            <li class="mb-3">室內隔間採用輕質隔間牆，其與樑下或不同構造之建材相接處做退縮處理，以降低因建築物產生自然載量及層間變位等因素，而造成牆面不規則龜裂情形，係屬正常施工規範。</li>
          </ol>
        `
    },
    footer: '<p>如有任何疑問，請洽您的專屬服務人員或撥打以下電話：</p>',
    closingText: '<p>請於預約時段準時抵達，並至社區大廳櫃檯完成報到，感謝您的配合。</p>',
    datePickerReminder: {
      show: false,
      content: ''
    },
    contact: { name: "XX建設", phone: "" },
    attachments: [],
    faq: [
      { q: "整個驗屋流程大約需要多久？", a: "依據不同房型，完整的初驗流程預計需要 1.5 至 2.5 小時。" },
      { q: "驗屋時可以找親友或設計師陪同嗎？", a: "當然可以，歡迎您邀請親友或您的設計師一同前來，但請以兩人為限，以維持現場驗屋品質。" }
    ],
    attachments: [],
    selectedAttachmentPaths: [], // 新邏輯：此預約項目要顯示的附件（對應建案附件庫的 path）
    showAttachments: false,
  },
  reportUploadIntro: {
    body: '<p>請填寫以下資訊並上傳您的驗屋報告電子檔(PDF)。</p>',
    idFieldLabel: '身分證或驗證碼',
    idFieldPlaceholder: '',
    alert: {
      show: true,
      title: '上傳須知',
      text: '初驗報告及複驗報告每戶僅限上傳一份，若報告有修改需重新上傳，請洽服務電話：<a href="tel:03-6588882">03-658-8882</a>。如果您的檔案超過30MB，請先至 <a href="https://www.ilovepdf.com/zh-tw/compress_pdf" target="_blank">ilovepdf.com</a> 進行壓縮。',
      color: 'error',
      type: 'info',
    }
  },
  reportSettings: {
    uploadReminderDays: [7, 14],
    uploadReminderMethods: ['EMAIL'],
    uploadReminderInspectionMethods: [], // 舊結構（向下相容，不再由 UI 寫入）
    uploadReminderConditions: [], // 新結構：[{ bookingType: '初驗', methods: ['屋主自驗'] }, ...]
    uploadReminderSchedule: {
      enabled: false,
      time: '10:00'
    },


    uploadReminderEmail: {
      subject: `{projectName} {unitId} 未收到驗屋報告提醒`,
      body: `<p>親愛的 {bookerName} 貴賓您好，</p><p>您已於 {appointmentDate} 完成 {unitId} 驗屋，由於我們尚未收到您的驗屋報告，目前無法進行後續的修繕作業。</p><p>請您在收到本通知後的 7 日內，上傳您的驗屋報告。</p>`,
      reminder: `<p>1.驗屋報告請以 PDF 檔方式製作，並且檔案大小限制為 30MB 以內。<br>2.初驗報告與複驗報告每戶僅限上傳一份，如需更換內容，請洽客服協助處理。</p>`,
      uploadUrl: ''
    },
    reportDataFolderUrl: '',
    notDownloadedReminderSchedule: {
      monday: { enabled: false, time: '10:00' },
      tuesday: { enabled: false, time: '10:00' },
      wednesday: { enabled: false, time: '10:00' },
      thursday: { enabled: false, time: '10:00' },
      friday: { enabled: false, time: '10:00' },
      saturday: { enabled: false, time: '10:00' },
      sunday: { enabled: false, time: '10:00' },
    }
  }
}));

//範本預覽 Dialog 相關狀態
const isPreviewTemplateDialogVisible = ref(false);
const templatePreviewTitle = ref('');
const templatePreviewContent = ref('');
const currentTargetField = ref(null);

//  修改 projectSettings 的初始值，加上 .value
const projectSettings = ref({});


//  --- 新增：預約設定抽屜相關的狀態與邏輯 ---
const isSettingsLoading = ref(false);
const isSavingSettings = ref(false);

const customBookingType = ref('');
const searchQuery = ref('');

// Dialog states
const isDeleteDialogVisible = ref(false);
const isPreviewDialogVisible = ref(false);
const isConflictDialogVisible = ref(false);

// 診斷工具状態
const isDiagnosticsLoading = ref(false);
const diagnosticsResults = ref(null);
const isAlertPreviewDialogVisible = ref(false); // 新增預覽 Dialog 狀態
const isDynamicFieldsDialogVisible = ref(false); // [New]
const currentConfiguringMethod = ref(''); // [New]
const tempDynamicFields = ref([]); // [New]
const isSavingDynamicFields = ref(false); // [New]

// --- Booking Menu Management State ---
const isBookingItemDialogVisible = ref(false);
const editedBookingItemTitle = ref('');
const editedBookingItemIndex = ref(-1);

const isMethodDialogVisible = ref(false);
const editedMethodTitle = ref('');

// --- Auth Letter Template State ---
const authLetterEditMode = ref('form'); // 三模式切換：'form' | 'html' | 'preview'
// 授權書實際輸出寬度：AuthSigningPage.vue 以 html2canvas 在 width: 794px（A4 @96dpi）的隱藏容器渲染成 PNG，
// 後台表單編輯區與預覽區皆以此寬度排版再等比縮放，確保換行、比例與最終輸出完全一致
const AUTH_LETTER_OUTPUT_WIDTH = 794;
const authPreviewScale = ref(1);
const authEditorScale = ref(1);

// 表單編輯模式的欄位
const DEFAULT_AUTH_LETTER_FIELDS = {
  declaration: '茲因本人 (委託人) {委託人姓名} 不克親自辦理「{建案名稱}」建案之房屋驗交相關事宜，特委託{與委託人關係} {受託人姓名} 君代為全權處理。',
  scope: '受託人得代理委託人全權處理上述房地產之驗屋、點交相關作業，並有權簽署相關文件。此授權書效力等同委託人親自辦理。',
  closing: '{建案名稱} 專案團隊',
  // 區段標題
  subjectTitle: '授權標的',
  scopeTitle: '授權範圍',
  closingPrefix: '此致',
  dateLabel: '日期',
  // 委託人 (立書人) 區段
  principalTitle: '委託人 (立書人)',
  principalLabels: {
    name: '姓名',
    phone: '聯絡電話',
    idNumber: '身分證字號',
    address: '戶籍地址',
    signature: '簽名'
  },
  // 委託人資料列是否加入授權書（簽名列固定加入）
  principalFields: { name: true, phone: true, idNumber: true, address: true },
  // 受託人 區段
  trusteeTitle: '受託人',
  trusteeLabels: {
    name: '姓名',
    phone: '聯絡電話',
    idNumber: '身分證字號',
    relationship: '與委託人關係',
    address: '戶籍地址',
    signature: '簽名'
  },
  trusteeFields: { name: true, phone: true, idNumber: true, relationship: true, address: true }
};

// 委託人 / 受託人 可加入或移除的資料列定義（順序即輸出順序；簽名列另外固定輸出）
const PRINCIPAL_FIELD_DEFS = [
  { key: 'name', label: '姓名', variable: '{委託人姓名}', sample: '王大明' },
  { key: 'phone', label: '聯絡電話', variable: '{委託人電話}', sample: '0912-345-678' },
  { key: 'idNumber', label: '身分證字號', variable: '{委託人身分證字號}', sample: 'A123456789' },
  { key: 'address', label: '戶籍地址', variable: '{委託人戶籍地址}', sample: '台北市信義區市府路1號' },
];
const TRUSTEE_FIELD_DEFS = [
  { key: 'name', label: '姓名', variable: '{受託人姓名}', sample: '林小華' },
  { key: 'phone', label: '聯絡電話', variable: '{受託人電話}', sample: '0987-654-321' },
  { key: 'idNumber', label: '身分證字號', variable: '{受託人身分證字號}', sample: 'F223456789' },
  { key: 'relationship', label: '與委託人關係', variable: '{與委託人關係}', sample: '配偶' },
  { key: 'address', label: '戶籍地址', variable: '{受託人戶籍地址}', sample: '台北市中正區重慶南路一段122號' },
];

const authLetterFields = reactive(JSON.parse(JSON.stringify(DEFAULT_AUTH_LETTER_FIELDS)));

const toggleAuthLetterField = (group, key, enabled) => {
  if (!authLetterFields[group]) authLetterFields[group] = {};
  authLetterFields[group][key] = enabled;
};
const removedAuthFields = (group, defs) => defs.filter(d => authLetterFields[group]?.[d.key] === false);

// 可用變數清單（給點按插入使用）
const AUTH_LETTER_VARIABLES = [
  { v: '{建案名稱}', color: 'default' },
  { v: '{戶別}', color: 'default' },
  { v: '{委託人姓名}', color: 'default' },
  { v: '{委託人電話}', color: 'teal' },
  { v: '{委託人身分證字號}', color: 'default' },
  { v: '{委託人戶籍地址}', color: 'default' },
  { v: '{受託人姓名}', color: 'default' },
  { v: '{受託人電話}', color: 'teal' },
  { v: '{受託人身分證字號}', color: 'default' },
  { v: '{受託人戶籍地址}', color: 'default' },
  { v: '{與委託人關係}', color: 'orange' },
  { v: '{TODAY}', color: 'default' },
  { v: '{logoUrl}', color: 'primary' },
  { v: '{委託人簽名圖檔}', color: 'primary' },
  { v: '{受託人簽名圖檔}', color: 'primary' }
];

// 點按變數插入功能：追蹤目前游標所在的輸入元素與資料路徑
const activeAuthInputEl = ref(null);
const activeAuthFieldPath = ref(null);

const handleAuthFieldFocus = (path, event) => {
  activeAuthFieldPath.value = path;
  // 從 Vuetify wrapper 中取得真正的 input/textarea 元素
  const target = event?.target;
  if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
    activeAuthInputEl.value = target;
  }
};

const getAuthFieldValue = (path) => {
  // 特殊路徑：HTML 模式直接編輯整個範本
  if (path === 'authLetterTemplate') return projectSettings.value.authLetterTemplate || '';

  const parts = path.split('.');
  let obj = authLetterFields;
  for (let i = 0; i < parts.length - 1; i++) {
    if (obj == null) return '';
    obj = obj[parts[i]];
  }
  return (obj && obj[parts[parts.length - 1]]) || '';
};

const setAuthFieldValue = (path, value) => {
  if (path === 'authLetterTemplate') {
    projectSettings.value.authLetterTemplate = value;
    return;
  }

  const parts = path.split('.');
  let obj = authLetterFields;
  for (let i = 0; i < parts.length - 1; i++) {
    obj = obj[parts[i]];
  }
  obj[parts[parts.length - 1]] = value;
};

// 自動依內容調整 textarea 高度（WYSIWYG 編輯器使用）
const autoResizeTextarea = (event) => {
  const el = event?.target;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = el.scrollHeight + 'px';
};

// 預覽用的民國日期樣本（給 WYSIWYG 編輯器顯示）
const todayMinguoSample = computed(() => {
  const d = new Date();
  return `中華民國 ${d.getFullYear() - 1911} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
});

const insertAuthVariable = async (variable) => {
  const el = activeAuthInputEl.value;
  const path = activeAuthFieldPath.value;

  if (!el || !path) {
    // 沒有作用中欄位 → 嘗試複製到剪貼簿並提示
    try {
      await navigator.clipboard.writeText(variable);
      showSnackbar(`請先點擊欲插入的欄位。已複製 ${variable} 至剪貼簿，可貼上使用。`, 'info');
    } catch (e) {
      showSnackbar(`請先點擊欲插入的欄位，再點選變數。`, 'warning');
    }
    return;
  }

  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  const current = getAuthFieldValue(path);
  const newValue = current.slice(0, start) + variable + current.slice(end);
  setAuthFieldValue(path, newValue);

  await nextTick();
  el.focus();
  const newPos = start + variable.length;
  try { el.setSelectionRange(newPos, newPos); } catch (e) { /* 部分輸入類型不支援 */ }
};

const loadDefaultAuthLetterTemplate = () => {
  // 同時更新表單欄位（含區段標題、委託人/受託人標籤）
  const defaults = JSON.parse(JSON.stringify(DEFAULT_AUTH_LETTER_FIELDS));
  Object.assign(authLetterFields, defaults);
  authLetterFields.principalLabels = defaults.principalLabels;
  authLetterFields.trusteeLabels = defaults.trusteeLabels;
  authLetterFields.principalFields = defaults.principalFields;
  authLetterFields.trusteeFields = defaults.trusteeFields;
  // 產生完整 HTML 範本
  projectSettings.value.authLetterTemplate = generateAuthLetterHtml(authLetterFields);
  showSnackbar('已載入系統預設授權書範本', 'info');
};

// 從表單欄位產生完整 HTML 範本
// 開頭以 HTML 註解內嵌欄位 JSON（AUTH_FIELDS_MARK），重新載入時可精確還原所有欄位與加入/移除狀態；
// 註解不會出現在 html2canvas 輸出畫面
const AUTH_FIELDS_MARK = 'authLetterFields:';
function generateAuthLetterHtml(fields) {
  const pl = fields.principalLabels || {};
  const tl = fields.trusteeLabels || {};
  const pf = fields.principalFields || {};
  const tf = fields.trusteeFields || {};
  const rows = (defs, labels, enabled) => defs
    .filter(d => enabled[d.key] !== false)
    .map(d => `          <p style="margin: 5px 0;">${labels[d.key] || d.label}：${d.variable}</p>`)
    .join('\n');
  const meta = JSON.stringify(fields).replace(/>/g, '\\u003e'); // 避免內容含 "-->" 提前結束註解（JSON.parse 可正常還原）
  return `<!--${AUTH_FIELDS_MARK}${meta}-->
<div style="padding: 40px; font-family: 'Helvetica Neue', Arial, 'Heiti TC', 'Microsoft JhengHei', sans-serif; line-height: 1.8; color: #333; background-color: white;">
  <header style="text-align: center; margin-bottom: 40px;">
    <img src="{logoUrl}" alt="Logo" style="height: {logoHeight}px; width: auto; margin-bottom: 20px;">
    <h1 style="font-size: 28px; margin: 0; font-weight: bold;">驗屋授權書</h1>
  </header>
  <section>
    <p style="font-size: 16px;">${fields.declaration}</p>
    <h3 style="font-size: 20px; font-weight: bold; border-bottom: 2px solid #eee; padding-bottom: 8px; margin-top: 30px;">${fields.subjectTitle || '授權標的'}</h3>
    <p style="font-size: 16px;">建案：<strong>{建案名稱}</strong></p>
    <p style="font-size: 16px;">戶別：<strong>{戶別}</strong></p>
    <h3 style="font-size: 20px; font-weight: bold; border-bottom: 2px solid #eee; padding-bottom: 8px; margin-top: 30px;">${fields.scopeTitle || '授權範圍'}</h3>
    <p style="font-size: 16px;">${fields.scope}</p>
    <table style="width: 100%; margin-top: 40px; border-collapse: collapse; font-size: 16px;">
      <tr>
        <td style="width: 50%; padding: 15px; vertical-align: top; border: 1px solid #ddd;">
          <strong style="display: block; margin-bottom: 10px;">${fields.principalTitle || '委託人 (立書人)'}</strong>
${rows(PRINCIPAL_FIELD_DEFS, pl, pf)}
          <p style="margin: 5px 0;">${pl.signature || '簽名'}：</p>
          <img src="{委託人簽名圖檔}" style="max-width: 200px; height: auto; border-bottom: 1px solid #ccc; padding-bottom: 5px;">
        </td>
        <td style="width: 50%; padding: 15px; vertical-align: top; border: 1px solid #ddd;">
          <strong style="display: block; margin-bottom: 10px;">${fields.trusteeTitle || '受託人'}</strong>
${rows(TRUSTEE_FIELD_DEFS, tl, tf)}
          <p style="margin: 5px 0;">${tl.signature || '簽名'}：</p>
          <img src="{受託人簽名圖檔}" style="max-width: 200px; height: auto; border-bottom: 1px solid #ccc; padding-bottom: 5px;">
        </td>
      </tr>
    </table>
    <footer style="text-align: right; margin-top: 40px; font-size: 16px;">
      <p>${fields.closingPrefix || '此致'}</p>
      <p><strong>${fields.closing}</strong></p>
      <br>
      <p>${fields.dateLabel || '日期'}：{TODAY}</p>
    </footer>
  </section>
</div>`;
}

// 從表單欄位套用至 HTML 範本
const applyAuthLetterFieldsToTemplate = () => {
  projectSettings.value.authLetterTemplate = generateAuthLetterHtml(authLetterFields);
  showSnackbar('已將表單欄位內容套用至授權書範本 HTML', 'success');
};

// 從現有 HTML 範本中嘗試解析表單欄位（切換到表單模式時呼叫）
const parseAuthLetterFieldsFromTemplate = () => {
  const html = projectSettings.value.authLetterTemplate || '';
  if (!html) return;
  suppressAuthFieldSync = true;
  parseAuthLetterFieldsFromTemplateInner(html);
  // deep watch 於 pre-flush 執行；需在「欄位已變更」之後才呼叫 nextTick，才能確保回呼排在 flush 之後
  nextTick(() => { suppressAuthFieldSync = false; });
};

const parseAuthLetterFieldsFromTemplateInner = (html) => {

  // 新版範本：開頭註解內嵌完整欄位 JSON，直接還原（含標籤、標題、加入/移除狀態）
  const metaMatch = html.match(new RegExp('^\\s*<!--' + AUTH_FIELDS_MARK + '([\\s\\S]*?)-->'));
  if (metaMatch) {
    try {
      const parsed = JSON.parse(metaMatch[1]);
      const defaults = JSON.parse(JSON.stringify(DEFAULT_AUTH_LETTER_FIELDS));
      Object.assign(authLetterFields, defaults, parsed);
      authLetterFields.principalLabels = { ...defaults.principalLabels, ...(parsed.principalLabels || {}) };
      authLetterFields.trusteeLabels = { ...defaults.trusteeLabels, ...(parsed.trusteeLabels || {}) };
      authLetterFields.principalFields = { ...defaults.principalFields, ...(parsed.principalFields || {}) };
      authLetterFields.trusteeFields = { ...defaults.trusteeFields, ...(parsed.trusteeFields || {}) };
      return;
    } catch (e) {
      console.warn('[授權書] 範本內嵌欄位 JSON 解析失敗，改用舊版規則解析', e);
    }
  }

  // 舊版範本（無內嵌 JSON）：以正規表示式盡力提取主要欄位
  // 嘗試提取宣告文（第一個 <section> 中的 <p> 標籤內容）
  const declarationMatch = html.match(/<section>\s*<p[^>]*>([\s\S]*?)<\/p>/);
  if (declarationMatch) {
    authLetterFields.declaration = declarationMatch[1].replace(/<[^>]*>/g, '').trim();
  }

  // 嘗試提取授權範圍（「授權範圍」標題後的 <p>）
  const scopeMatch = html.match(/授權範圍<\/h3>\s*<p[^>]*>([\s\S]*?)<\/p>/);
  if (scopeMatch) {
    authLetterFields.scope = scopeMatch[1].replace(/<[^>]*>/g, '').trim();
  }

  // 嘗試提取結語（此致 後的 <strong>）
  const closingMatch = html.match(/此致<\/p>\s*<p><strong>([\s\S]*?)<\/strong><\/p>/);
  if (closingMatch) {
    authLetterFields.closing = closingMatch[1].replace(/<[^>]*>/g, '').trim();
  }
};

// 表單模式下任何欄位變更即時同步回 HTML 範本，避免「改了表單、按了儲存設定、卻沒生效」
// （舊流程需另外按「套用至範本」，容易漏按）。載入/解析範本時以 suppress 旗標避免反向覆寫既有範本。
let suppressAuthFieldSync = false;
watch(authLetterFields, () => {
  if (suppressAuthFieldSync) return;
  if (authLetterEditMode.value !== 'form') return;
  projectSettings.value.authLetterTemplate = generateAuthLetterHtml(authLetterFields);
}, { deep: true });

// 切換到表單模式時自動解析
const autoResizeAllAuthTextareas = () => {
  nextTick(() => {
    document.querySelectorAll('.auth-doc-textarea').forEach(el => {
      el.style.height = 'auto';
      el.style.height = el.scrollHeight + 'px';
    });
  });
};

watch(() => authLetterEditMode.value, (newMode) => {
  if (newMode === 'form') {
    parseAuthLetterFieldsFromTemplate();
    autoResizeAllAuthTextareas();
  }
});

// 程式化變更值時（如「還原預設」、初始化載入）自動撐開高度
watch([() => authLetterFields.declaration, () => authLetterFields.scope], () => {
  autoResizeAllAuthTextareas();
});

const authLetterPreviewHtml = computed(() => {
  if (!projectSettings.value.authLetterTemplate) return '<div class="text-center text-grey pa-4">尚未設定授權書範本，請點擊上方按鈕載入。</div>';

  const today = new Date();
  const yyyymmdd = `${today.getFullYear()}年${(today.getMonth() + 1).toString().padStart(2, '0')}月${today.getDate().toString().padStart(2, '0')}日`;

  // LOGO 高度依「LOGO 顯示尺寸」設定套用（與簽署頁實際輸出共用同一份對照）
  return applyAuthLogoSize(projectSettings.value.authLetterTemplate, projectSettings.value.logoSize)
    .replace(/{建案名稱}/g, projectName.value || '測試建案')
    .replace(/{戶別}/g, 'A1-1')
    .replace(/{委託人姓名}/g, '王大明')
    .replace(/{委託人電話}/g, '0912-345-678')
    .replace(/{委託人身分證字號}/g, 'A123456789')
    .replace(/{委託人戶籍地址}/g, '台北市信義區市府路1號')
    .replace(/{受託人姓名}/g, '林小華')
    .replace(/{受託人電話}/g, '0987-654-321')
    .replace(/{受託人身分證字號}/g, 'F223456789')
    .replace(/{受託人戶籍地址}/g, '台北市中正區重慶南路一段122號')
    .replace(/{與委託人關係}/g, '配偶')
    .replace(/{與受託人關係}/g, '配偶') // 向下相容更早期錯誤命名
    .replace(/{受託人關係}/g, '配偶') // 向下相容舊版變數名
    .replace(/{TODAY}/g, yyyymmdd)
    .replace(/{logoUrl}/g, projectSettings.value.logoUrl || '')
    .replace(/{委託人簽名圖檔}/g, 'https://dummyimage.com/200x80/cccccc/000000.png&text=Signature+1')
    .replace(/{受託人簽名圖檔}/g, 'https://dummyimage.com/200x80/cccccc/000000.png&text=Signature+2');
});

// ====== 授權流程測試：以目前範本實際產生授權書圖檔並寄出【系統測試】信件 ======
const AUTH_TEST_DEFAULT_SAMPLE = {
  委託人姓名: '王大明',
  委託人電話: '0912-345-678',
  委託人身分證: 'A123456789',
  委託人戶籍地: '台北市信義區市府路1號',
  受託人姓名: '林小華',
  受託人電話: '0987-654-321',
  受託人身分證: 'F223456789',
  受託人戶籍地: '台北市中正區重慶南路一段122號',
  受託人關係: '配偶',
};
const AUTH_TEST_RELATION_OPTIONS = ['配偶', '父母', '子女', '兄弟姊妹', '親戚', '朋友', '驗屋公司', '其他'];
const AUTH_TEST_FALLBACK_URL = 'https://anxismart.com/#/booking-test';

const authTest = reactive({
  emails: [],            // 測試收件人 Email 清單（可多位）
  candidates: [],        // 此建案具「驗屋預約管理-修改」權限的人員（含 Email）
  candidatesLoadedFor: null,
  loadingCandidates: false,
  unitId: null,
  units: [],
  unitsLoadedFor: null, // 已載入戶別清單的建案 ID（切換建案時重載）
  loadingUnits: false,
  sample: { ...AUTH_TEST_DEFAULT_SAMPLE },
  autoComplete: true,   // 完整流程是否由系統自動模擬受託人完成簽署
  sending: false,
  runningFlow: false,
  cleaning: false,
  steps: [],
  lastImage: '',
  lastFileName: '',
  driveFileIds: [],     // 完整流程上傳的測試圖檔 ID，供「清除測試資料」安全刪除（後端會再確認檔名含「系統測試」）
});
const authTestRenderRef = ref(null);

const AUTH_TEST_EMAIL_RE = /.+@.+\..+/;
// 已選收件人：去除空白與重複（不分大小寫）
const authTestEmailList = computed(() => {
  const seen = new Set();
  const out = [];
  for (const raw of authTest.emails || []) {
    const e = String(raw || '').trim();
    if (!e) continue;
    const k = e.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out;
});
const authTestInvalidEmails = computed(() => authTestEmailList.value.filter(e => !AUTH_TEST_EMAIL_RE.test(e)));
const isAuthTestEmailValid = computed(() => authTestEmailList.value.length > 0 && authTestInvalidEmails.value.length === 0);
// 寄信用：逗號分隔字串（nodemailer 支援多收件人）
const authTestEmailTo = computed(() => authTestEmailList.value.join(', '));
// 下拉選單項目：有 Email 的人員可選，沒有的顯示但停用
const authTestRecipientItems = computed(() => (authTest.candidates || []).map(c => ({
  title: c.hasEmail ? `${c.name}（${c.email}）` : `${c.name}（未設定 Email）`,
  value: c.hasEmail ? c.email : `__no_email__${c.userKey}`,
  name: c.name,
  email: c.email,
  hasEmail: c.hasEmail,
})));
const selectAllAuthTestRecipients = () => {
  const all = authTestRecipientItems.value.filter(i => i.hasEmail).map(i => i.value);
  const merged = [...(authTest.emails || []), ...all];
  const seen = new Set();
  authTest.emails = merged.filter(e => {
    const k = String(e || '').trim().toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};
// 防呆：若誤選到「未設定 Email」的停用項目，自動移除
watch(() => authTest.emails, (list) => {
  if (Array.isArray(list) && list.some(e => String(e).startsWith('__no_email__'))) {
    authTest.emails = list.filter(e => !String(e).startsWith('__no_email__'));
  }
});
const isAuthTestBusy = computed(() => authTest.sending || authTest.runningFlow || authTest.cleaning);
const canRunAuthTest = computed(() =>
  !!projectId.value && isAuthTestEmailValid.value && !!projectSettings.value.authLetterTemplate && !isSavingSettings.value
);

const authTestStatusColor = (st) => ({ pass: 'success', fail: 'error', skip: 'warning', running: 'primary', info: 'info' }[st] || 'grey');
const authTestStatusIcon = (st) => ({
  pass: 'mdi-check-circle',
  fail: 'mdi-close-circle',
  skip: 'mdi-minus-circle',
  info: 'mdi-information',
}[st] || 'mdi-circle-outline');

const resetAuthTestSample = () => {
  Object.assign(authTest.sample, AUTH_TEST_DEFAULT_SAMPLE);
};

// 進入「頁面LOGO及授權書設定」分頁時才載入戶別清單與預設收件信箱（避免每次進頁面都多打一次 API）
const loadAuthTestCandidates = async () => {
  if (!projectId.value || authTest.candidatesLoadedFor === projectId.value || authTest.loadingCandidates) return;
  authTest.loadingCandidates = true;
  try {
    const res = await getAuthTestRecipientCandidates({ projectId: projectId.value });
    authTest.candidates = Array.isArray(res?.candidates) ? res.candidates : [];
    authTest.candidatesLoadedFor = projectId.value;
  } catch (e) {
    console.warn('[授權流程測試] 載入收件人名單失敗:', e);
  } finally {
    authTest.loadingCandidates = false;
  }
};
const ensureAuthTestReady = async () => {
  // 預設收件人：登入者本人
  const myEmail = userStore.user?.email || '';
  if (!authTest.emails.length && AUTH_TEST_EMAIL_RE.test(myEmail)) authTest.emails = [myEmail];
  loadAuthTestCandidates();
  if (!projectId.value || authTest.unitsLoadedFor === projectId.value || authTest.loadingUnits) return;
  authTest.loadingUnits = true;
  try {
    const res = await fetchAllUnitsForBooking(projectName.value, projectId.value);
    const list = [];
    for (const units of Object.values(res?.data || {})) {
      if (!Array.isArray(units)) continue;
      for (const u of units) {
        const id = typeof u === 'string' ? u : u?.unit;
        if (id) list.push(id);
      }
    }
    authTest.units = list;
    authTest.unitsLoadedFor = projectId.value;
  } catch (e) {
    console.warn('[授權流程測試] 載入戶別清單失敗:', e);
  } finally {
    authTest.loadingUnits = false;
  }
};
watch([() => activeTab.value, () => settingsSubTab.value], ([tab, sub]) => {
  if (tab === 'settings' && sub === 'shared-page-settings' && isAdmin.value) ensureAuthTestReady();
}, { immediate: true });

// 產生範例簽名圖（透明底 PNG dataURL），供渲染授權書與發起簽署流程使用
function makeAuthTestSignature(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 400;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = 'italic 64px "Kaiti TC", "BiauKai", "DFKai-SB", "Noto Serif TC", "PMingLiU", cursive, serif';
  ctx.fillStyle = '#1a237e';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(-0.06);
  ctx.fillText(text || '簽名', 0, 0);
  ctx.restore();
  return canvas.toDataURL('image/png');
}

const authTestMinguoToday = () => {
  const d = new Date();
  return `中華民國 ${d.getFullYear() - 1911} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
};
const authTestYmd = () => {
  const d = new Date();
  return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
};

// 以目前編輯中的範本 + 範例資料，用 html2canvas 渲染出與受託人簽署後相同格式的 PNG
// 變數替換順序與 AuthSigningPage.vue 一致，確保測試結果即為正式輸出
async function renderAuthTestLetter({ delegatorSignature, trusteeSignature } = {}) {
  const el = authTestRenderRef.value;
  if (!el) throw new Error('找不到渲染容器，請重新整理頁面後再試。');
  const template = projectSettings.value.authLetterTemplate;
  if (!template) throw new Error('尚未設定授權書範本。');

  const s = authTest.sample;
  const unitId = authTest.unitId || 'A1-1';
  const relation = s.受託人關係 || '';
  const delegatorSig = delegatorSignature || makeAuthTestSignature(s.委託人姓名);
  const trusteeSig = trusteeSignature || makeAuthTestSignature(s.受託人姓名);

  const populatedHtml = applyAuthLogoSize(template, projectSettings.value.logoSize)
    .replace(/{logoUrl}/g, projectSettings.value.logoUrl || '')
    .replace(/{委託人姓名}/g, s.委託人姓名 || '')
    .replace(/{建案名稱}/g, projectName.value || projectId.value)
    .replace(/{戶別}/g, unitId)
    .replace(/{受託人姓名}/g, s.受託人姓名 || '')
    .replace(/{委託人簽名圖檔}/g, delegatorSig)
    .replace(/{委託人身分證字號}/g, s.委託人身分證 || '')
    .replace(/{委託人戶籍地址}/g, s.委託人戶籍地 || '')
    .replace(/{委託人電話}/g, s.委託人電話 || '')
    .replace(/{受託人簽名圖檔}/g, trusteeSig)
    .replace(/{受託人身分證字號}/g, s.受託人身分證 || '')
    .replace(/{受託人戶籍地址}/g, s.受託人戶籍地 || '')
    .replace(/{受託人電話}/g, s.受託人電話 || '')
    .replace(/{與委託人關係}/g, relation)
    .replace(/{與受託人關係}/g, relation) // 向下相容更早期錯誤命名
    .replace(/{受託人關係}/g, relation)   // 向下相容舊版變數名
    .replace(/{TODAY}/g, authTestMinguoToday());

  el.innerHTML = populatedHtml;
  // 等待圖片（LOGO／簽名）載入完成再截圖，避免 LOGO 缺漏
  await Promise.all(Array.from(el.querySelectorAll('img')).map(img => (
    img.complete ? Promise.resolve() : new Promise(resolve => { img.onload = resolve; img.onerror = resolve; })
  )));
  await new Promise(resolve => setTimeout(resolve, 100));

  try {
    const canvas = await html2canvas(el, { scale: 2, useCORS: true });
    const dataUrl = canvas.toDataURL('image/png');
    const fileName = `【系統測試】${unitId}驗屋授權書${authTestYmd()}.png`;
    authTest.lastImage = dataUrl;
    authTest.lastFileName = fileName;
    return { dataUrl, fileName, unitId, delegatorSig, trusteeSig, sizeKb: Math.round(dataUrl.length * 0.75 / 1024) };
  } finally {
    el.innerHTML = '';
  }
}

const pushAuthTestStep = (label) => {
  const st = reactive({ label, status: 'running', message: '' });
  authTest.steps.push(st);
  return st;
};

// 模式 A：立即產生圖檔並以附件寄到測試信箱（不建立簽署紀錄）
const sendTestAuthLetterNow = async () => {
  if (!canRunAuthTest.value || isAuthTestBusy.value) return;
  authTest.sending = true;
  authTest.steps = [];
  let st = pushAuthTestStep('以目前範本產生授權書圖檔');
  try {
    const r = await renderAuthTestLetter();
    st.status = 'pass';
    st.message = `${r.fileName}（約 ${r.sizeKb} KB）`;

    st = pushAuthTestStep(`寄出測試授權書至 ${authTestEmailTo.value}`);
    const res = await sendTestAuthLetter({
      projectId: projectId.value,
      toEmail: authTestEmailList.value,
      base64Data: r.dataUrl,
      fileName: r.fileName,
      unitId: r.unitId,
      sample: { ...authTest.sample },
    });
    if (res?.status !== 'success') throw new Error(res?.message || '寄送失敗。');
    st.status = 'pass';
    st.message = '已寄出';
    showSnackbar(`測試授權書已寄至 ${authTestEmailTo.value}`, 'success');
  } catch (e) {
    st.status = 'fail';
    st.message = e.message || String(e);
    showSnackbar(`寄出測試授權書失敗：${e.message}`, 'error');
  } finally {
    authTest.sending = false;
  }
};

// 模式 B：實際走一次授權簽署流程（isTest：信件僅寄測試信箱、不 CC、不寫入戶別正式資料）
const runAuthFlowTest = async () => {
  if (!canRunAuthTest.value || isAuthTestBusy.value) return;
  authTest.runningFlow = true;
  authTest.steps = [];
  const pid = projectId.value;
  const unitId = authTest.unitId || 'A1-1';
  const s = authTest.sample;
  let st = null;
  try {
    // 1. 委託人發起簽署邀請
    st = pushAuthTestStep('委託人發起簽署邀請並寄出【系統測試】邀請信');
    const delegatorSig = makeAuthTestSignature(s.委託人姓名);
    const initRes = await initiateAuthSigningProcess({
      projectId: pid,
      unitId,
      formData: {
        委託人姓名: s.委託人姓名 || '系統測試-委託人',
        委託人電話: s.委託人電話 || '',
        委託人身分證: s.委託人身分證 || '',
        委託人戶籍地: s.委託人戶籍地 || '',
        委託人Email: authTestEmailTo.value,
        受託人姓名: s.受託人姓名 || '系統測試-受託人',
        受託人Email: authTestEmailTo.value,
        受託人身分證: s.受託人身分證 || '',
        受託人戶籍地: s.受託人戶籍地 || '',
        受託人電話: s.受託人電話 || '',
        受託人關係: AUTH_TEST_RELATION_OPTIONS.includes(s.受託人關係) && s.受託人關係 !== '其他' ? s.受託人關係 : '其他',
        受託人關係其他: AUTH_TEST_RELATION_OPTIONS.includes(s.受託人關係) && s.受託人關係 !== '其他' ? '' : (s.受託人關係 || '系統測試'),
      },
      delegatorSignature: delegatorSig,
      isTest: true,
    });
    if (initRes?.status !== 'success' || !initRes.token) throw new Error(initRes?.message || '未取得測試簽署 Token。');
    const token = initRes.token;
    st.status = 'pass';
    st.message = `已寄至 ${authTestEmailTo.value}`;

    // 未勾選自動完成：保留 pending 狀態，讓使用者親自從信中連結完成受託人簽署
    if (!authTest.autoComplete) {
      st = pushAuthTestStep('等待受託人簽署');
      st.status = 'info';
      st.message = '請至信箱點擊邀請信連結完成受託人簽署';
      showSnackbar('測試邀請信已寄出，請至信箱完成受託人簽署。', 'info');
      return;
    }

    // 2. 模擬受託人開啟簽署頁
    st = pushAuthTestStep('模擬受託人開啟簽署頁（讀取簽署資料）');
    const sessionRes = await getAuthSigningSession({ token });
    if (sessionRes?.status !== 'success') throw new Error(sessionRes?.message || '讀取簽署資料失敗。');
    st.status = 'pass';
    st.message = '正常';

    // 3. 以目前範本渲染最終授權書（沿用發起時的委託人簽名，受託人以範例簽名模擬）
    st = pushAuthTestStep('模擬受託人簽署並以目前範本產生授權書圖檔');
    const r = await renderAuthTestLetter({ delegatorSignature: delegatorSig });
    st.status = 'pass';
    st.message = `${r.fileName}（約 ${r.sizeKb} KB）`;

    // 4. 上傳至戶別文件資料夾（需已設定 inspectionDocsUrl）；不可用時改以附件寄出，確保仍收得到實際圖檔
    let finalUrl = AUTH_TEST_FALLBACK_URL;
    st = pushAuthTestStep('上傳測試授權書圖檔至戶別文件資料夾');
    if (!authTest.unitId) {
      st.status = 'skip';
      st.message = '未選戶別，改以附件寄出';
    } else {
      const uploadRes = await uploadAuthLetter(r.dataUrl, r.fileName, pid, unitId);
      if (uploadRes?.status === 'success' && uploadRes.url) {
        finalUrl = uploadRes.url;
        if (uploadRes.id) authTest.driveFileIds.push(uploadRes.id);
        st.status = 'pass';
        st.message = `已上傳至 ${unitId} 文件資料夾`;
      } else {
        st.status = 'skip';
        st.message = `${uploadRes?.message || '戶別未設定文件資料夾'}，改以附件寄出`;
      }
    }
    if (finalUrl === AUTH_TEST_FALLBACK_URL) {
      const st2 = pushAuthTestStep(`以附件寄出測試授權書至 ${authTestEmailTo.value}`);
      const sendRes = await sendTestAuthLetter({
        projectId: pid, toEmail: authTestEmailList.value, base64Data: r.dataUrl, fileName: r.fileName, unitId, sample: { ...s },
      });
      if (sendRes?.status !== 'success') throw new Error(sendRes?.message || '附件寄送失敗。');
      st2.status = 'pass';
      st2.message = '已寄出';
    }

    // 5. 完成簽署（isTest：不寫入 households、完成信僅寄測試信箱、不 CC）
    st = pushAuthTestStep('完成簽署並寄出【系統測試】完成信');
    const completeRes = await markAuthSessionComplete({ token, finalUrl });
    if (completeRes?.status !== 'success') throw new Error(completeRes?.message || '完成簽署失敗。');
    st.status = 'pass';
    st.message = `已寄至 ${authTestEmailTo.value}`;

    showSnackbar(`完整授權流程測試通過，信件已寄至 ${authTestEmailTo.value}`, 'success');
  } catch (e) {
    if (st && st.status === 'running') {
      st.status = 'fail';
      st.message = e.message || String(e);
    }
    showSnackbar(`授權流程測試失敗：${e.message}`, 'error');
  } finally {
    authTest.runningFlow = false;
  }
};

// 清除本建案所有 isTest 標記的簽署紀錄與本次上傳的測試圖檔
const cleanupAuthTestData = async () => {
  if (!projectId.value || isAuthTestBusy.value) return;
  authTest.cleaning = true;
  try {
    const res = await cleanupTestAuthSessions(projectId.value, authTest.driveFileIds);
    if (res?.status !== 'success') throw new Error(res?.message || '清除失敗。');
    authTest.driveFileIds = [];
    const msg = `已刪除 ${res.data?.deletedSessions ?? 0} 筆測試簽署紀錄、${res.data?.deletedDriveFiles ?? 0} 個測試圖檔。`;
    const st = pushAuthTestStep('清除測試資料');
    st.status = 'pass';
    st.message = msg;
    showSnackbar(msg, 'success');
  } catch (e) {
    showSnackbar(`清除測試資料失敗：${e.message}`, 'error');
  } finally {
    authTest.cleaning = false;
  }
};

const downloadAuthTestImage = () => {
  if (!authTest.lastImage) return;
  const a = document.createElement('a');
  a.href = authTest.lastImage;
  a.download = authTest.lastFileName || '測試授權書.png';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
};

const editedMethodParentTitle = ref('');
const editedMethodIndex = ref(-1);
const editedMethodParentIndex = ref(-1);

// --- Booking Menu Methods ---

// 工具函式：從 activeBookingMenu 索引轉換為 bookingMenu 實際索引
const getRealBookingMenuIndex = (activeIndex) => {
  const item = activeBookingMenu.value[activeIndex];
  if (!item) return -1;
  return projectSettings.value.bookingMenu.findIndex(i => i.title === item.title && !i.deleted);
};

// 工具函式：從過濾後的 methods 索引轉換為 methods 陣列實際索引
const getRealMethodIndex = (realParentIndex, activeMethodIndex) => {
  const allMethods = projectSettings.value.bookingMenu[realParentIndex]?.methods || [];
  const activeMethods = allMethods.filter(m => !m.deleted);
  const method = activeMethods[activeMethodIndex];
  if (!method) return -1;
  return allMethods.findIndex(m => m.title === method.title && !m.deleted);
};

// 1. Booking Item (Parent)
const openEditBookingItemDialog = (item = null, index = -1) => {
  if (item) {
    editedBookingItemTitle.value = item.title;
    editedBookingItemIndex.value = index;
  } else {
    editedBookingItemTitle.value = '';
    editedBookingItemIndex.value = -1;
  }
  isBookingItemDialogVisible.value = true;
};

// 確保指定預約項目擁有 pageSettingsByItem 預設設定
// (新增項目後不需重新載入頁面，即可直接進入「預約頁面設定」看到欄位)
const ensurePageSettingsForItem = (title) => {
  if (!title) return;
  if (!projectSettings.value.pageSettingsByItem) {
    projectSettings.value.pageSettingsByItem = {};
  }
  if (!projectSettings.value.pageSettingsByItem[title]) {
    projectSettings.value.pageSettingsByItem[title] = {
      pageTitle: defaultSettings.value.pageTitle,
      visibleToCustomer: true,
      intro: JSON.parse(JSON.stringify(defaultSettings.value.intro)),
    };
  }
  // 補齊缺漏欄位 (向下相容)
  const ps = projectSettings.value.pageSettingsByItem[title];
  if (!ps.intro) ps.intro = JSON.parse(JSON.stringify(defaultSettings.value.intro));
  if (!ps.intro.alert) ps.intro.alert = JSON.parse(JSON.stringify(defaultSettings.value.intro.alert));
  if (!ps.intro.contact) ps.intro.contact = { ...defaultSettings.value.intro.contact };
  if (!ps.intro.datePickerReminder) ps.intro.datePickerReminder = { ...defaultSettings.value.intro.datePickerReminder };
  if (!Array.isArray(ps.intro.faq)) ps.intro.faq = [];
  if (!Array.isArray(ps.intro.attachments)) ps.intro.attachments = [];
  if (!Array.isArray(ps.intro.selectedAttachmentPaths)) ps.intro.selectedAttachmentPaths = [];
  if (ps.visibleToCustomer === undefined) ps.visibleToCustomer = true;
};

const saveBookingItem = async () => {
  if (!editedBookingItemTitle.value.trim()) return;

  if (!projectSettings.value.bookingMenu) {
    projectSettings.value.bookingMenu = [];
  }

  const newTitle = editedBookingItemTitle.value;

  if (editedBookingItemIndex.value === -1) {
    // Add new
    projectSettings.value.bookingMenu.push({
      title: newTitle,
      methods: [] // Start with empty methods
    });
    // 立即建立預設頁面設定，讓「預約頁面設定」分頁可直接選到並設定
    ensurePageSettingsForItem(newTitle);
  } else {
    // Edit existing - 將 activeBookingMenu 索引轉為實際索引
    const realIndex = getRealBookingMenuIndex(editedBookingItemIndex.value);
    if (realIndex !== -1) {
      const oldTitle = projectSettings.value.bookingMenu[realIndex].title;
      projectSettings.value.bookingMenu[realIndex].title = newTitle;
      // 改名時把 pageSettingsByItem 的設定跟著搬到新名稱，避免原設定遺失
      if (oldTitle !== newTitle && projectSettings.value.pageSettingsByItem?.[oldTitle]) {
        if (!projectSettings.value.pageSettingsByItem[newTitle]) {
          projectSettings.value.pageSettingsByItem[newTitle] = projectSettings.value.pageSettingsByItem[oldTitle];
        }
        delete projectSettings.value.pageSettingsByItem[oldTitle];
        if (selectedBookingItemForSetting.value === oldTitle) {
          selectedBookingItemForSetting.value = newTitle;
        }
      }
    }
  }

  isBookingItemDialogVisible.value = false;
  await saveSettings();
};

const deleteBookingItem = async (index) => {
  if (!confirm('確定要刪除此預約項目嗎？（項目將被標記為已刪除，可隨時復原）')) return;
  // 找到實際在 bookingMenu 中的索引（因為 draggable 使用的是 activeBookingMenu）
  const itemTitle = activeBookingMenu.value[index]?.title;
  const realIndex = projectSettings.value.bookingMenu.findIndex(item => item.title === itemTitle && !item.deleted);
  if (realIndex === -1) return;
  projectSettings.value.bookingMenu[realIndex].deleted = true;
  projectSettings.value.bookingMenu[realIndex].deletedAt = new Date().toISOString();
  await saveSettings();
  showSnackbar('項目已標記為刪除，可至「已刪除項目」中復原', 'info');
};

// 復原已刪除的預約項目
const restoreBookingItem = async (index) => {
  const deletedItems = deletedBookingMenu.value;
  const itemTitle = deletedItems[index]?.title;
  const realIndex = projectSettings.value.bookingMenu.findIndex(item => item.title === itemTitle && item.deleted);
  if (realIndex === -1) return;
  delete projectSettings.value.bookingMenu[realIndex].deleted;
  delete projectSettings.value.bookingMenu[realIndex].deletedAt;
  await saveSettings();
  showSnackbar('預約項目已成功復原！', 'success');
};

// 永久刪除預約項目
const permanentlyDeleteBookingItem = async (index) => {
  if (!confirm('⚠️ 確定要永久刪除此預約項目嗎？此操作無法復原！')) return;
  const deletedItems = deletedBookingMenu.value;
  const itemTitle = deletedItems[index]?.title;
  const realIndex = projectSettings.value.bookingMenu.findIndex(item => item.title === itemTitle && item.deleted);
  if (realIndex === -1) return;
  projectSettings.value.bookingMenu.splice(realIndex, 1);
  await saveSettings();
  showSnackbar('項目已永久刪除', 'warning');
};

const editedMethodTriggerAuth = ref(false); // [New]
const editedMethodAskPresence = ref(false); // [New]
const editedMethodSubOptions = ref([]); // 新增：用於子選單

// 2. Selection Method (Child)
const openEditMethodDialog = (parentIndex, method = null, methodIndex = -1) => {
  editedMethodParentIndex.value = parentIndex;
  const realParentIndex = getRealBookingMenuIndex(parentIndex);
  if (realParentIndex !== -1 && projectSettings.value.bookingMenu[realParentIndex]) {
    editedMethodParentTitle.value = projectSettings.value.bookingMenu[realParentIndex].title;
  }

  if (method) {
    editedMethodTitle.value = method.title;
    editedMethodTriggerAuth.value = method.triggerAuthFlow || false; // [New] Load existing
    editedMethodAskPresence.value = method.askOwnerPresence || false; // [New] Load existing
    editedMethodSubOptions.value = method.subOptions || []; // 新增
    editedMethodIndex.value = methodIndex;
  } else {
    editedMethodTitle.value = '';
    editedMethodTriggerAuth.value = false; // [New] Default false
    editedMethodAskPresence.value = false; // [New] Default false
    editedMethodSubOptions.value = []; // 新增
    editedMethodIndex.value = -1;
  }
  isMethodDialogVisible.value = true;
};

const saveMethod = async () => {
  if (!editedMethodTitle.value.trim()) return;

  const realParentIndex = getRealBookingMenuIndex(editedMethodParentIndex.value);
  if (realParentIndex === -1) return;
  const parentItem = projectSettings.value.bookingMenu[realParentIndex];
  if (!parentItem.methods) parentItem.methods = [];

  // 收集本次「新增」的 method / subOption，用於同步至所有 batch 標記為「未開放」
  const added = { methods: [], subOptions: [] };
  const newSubOptions = Array.isArray(editedMethodSubOptions.value) ? editedMethodSubOptions.value : [];

  if (editedMethodIndex.value === -1) {
    // Add new — 整個 method 及其子選項都是新的
    parentItem.methods.push({
      title: editedMethodTitle.value,
      customFields: [],
      triggerAuthFlow: editedMethodTriggerAuth.value,
      askOwnerPresence: editedMethodTriggerAuth.value ? editedMethodAskPresence.value : false,
      subOptions: newSubOptions // 新增
    });
    added.methods.push(editedMethodTitle.value);
    newSubOptions.forEach(s => {
      if (typeof s === 'string' && s.trim()) added.subOptions.push(s);
    });
  } else {
    // Edit - 將過濾後的 method 索引轉為實際索引
    const realMethodIndex = getRealMethodIndex(realParentIndex, editedMethodIndex.value);
    if (realMethodIndex !== -1) {
      const target = parentItem.methods[realMethodIndex];
      const oldSubOptions = Array.isArray(target.subOptions) ? target.subOptions : [];
      const oldSet = new Set(oldSubOptions);
      newSubOptions.forEach(s => {
        if (typeof s === 'string' && s.trim() && !oldSet.has(s)) added.subOptions.push(s);
      });
      target.title = editedMethodTitle.value;
      target.triggerAuthFlow = editedMethodTriggerAuth.value;
      target.askOwnerPresence = editedMethodTriggerAuth.value ? editedMethodAskPresence.value : false;
      target.subOptions = newSubOptions; // 新增
    }
  }

  isMethodDialogVisible.value = false;
  await saveSettings();

  // 同步：對所有現有 batch 的 dateRule 補入「未開放」標記（寫 0），避免被 fallback 為無限制
  if (added.methods.length > 0 || added.subOptions.length > 0) {
    try {
      isSavingSettings.value = true;
      const res = await markNewBookingItemsUnopened(projectId.value, added);
      if (res.status === 'success') {
        if (res.updatedRules > 0) {
          showSnackbar(`已將新項目同步至 ${res.updatedRules} 筆日規則並標記為「未開放」，請至批次設定中開放並設定名額`, 'info');
        }
      } else {
        showSnackbar(`同步至現有批次失敗：${res.message || '未知錯誤'}`, 'warning');
      }
    } catch (err) {
      showSnackbar(`同步至現有批次失敗：${err?.message || err}`, 'warning');
    } finally {
      isSavingSettings.value = false;
    }
    loadBatchQuotaChecks();
  }
};

const deleteMethod = async (parentIndex, methodIndex) => {
  if (!confirm('確定要刪除此選擇方式嗎？（可隨時復原）')) return;
  // parentIndex 是在 activeBookingMenu 中的索引，需轉換
  const parentTitle = activeBookingMenu.value[parentIndex]?.title;
  const realParentIndex = projectSettings.value.bookingMenu.findIndex(item => item.title === parentTitle && !item.deleted);
  if (realParentIndex === -1) return;
  // methodIndex 是在過濾後的 methods 中的索引，需轉換
  const activeMethods = (projectSettings.value.bookingMenu[realParentIndex].methods || []).filter(m => !m.deleted);
  const methodTitle = activeMethods[methodIndex]?.title;
  const realMethodIndex = projectSettings.value.bookingMenu[realParentIndex].methods.findIndex(m => m.title === methodTitle && !m.deleted);
  if (realMethodIndex === -1) return;
  projectSettings.value.bookingMenu[realParentIndex].methods[realMethodIndex].deleted = true;
  projectSettings.value.bookingMenu[realParentIndex].methods[realMethodIndex].deletedAt = new Date().toISOString();
  await saveSettings();
  showSnackbar('選擇方式已標記為刪除', 'info');
};

// 復原已刪除的選擇方式
const restoreMethod = async (parentIndex, methodIndex) => {
  // parentIndex 是在 activeBookingMenu 中的索引
  const parentTitle = activeBookingMenu.value[parentIndex]?.title;
  const realParentIndex = projectSettings.value.bookingMenu.findIndex(item => item.title === parentTitle && !item.deleted);
  if (realParentIndex === -1) return;
  const deletedMethods = (projectSettings.value.bookingMenu[realParentIndex].methods || []).filter(m => m.deleted);
  const methodTitle = deletedMethods[methodIndex]?.title;
  const realMethodIndex = projectSettings.value.bookingMenu[realParentIndex].methods.findIndex(m => m.title === methodTitle && m.deleted);
  if (realMethodIndex === -1) return;
  delete projectSettings.value.bookingMenu[realParentIndex].methods[realMethodIndex].deleted;
  delete projectSettings.value.bookingMenu[realParentIndex].methods[realMethodIndex].deletedAt;
  await saveSettings();
  showSnackbar('選擇方式已成功復原！', 'success');
};

// 永久刪除選擇方式
const permanentlyDeleteMethod = async (parentIndex, methodIndex) => {
  if (!confirm('⚠️ 確定要永久刪除此選擇方式嗎？此操作無法復原！')) return;
  const parentTitle = activeBookingMenu.value[parentIndex]?.title;
  const realParentIndex = projectSettings.value.bookingMenu.findIndex(item => item.title === parentTitle && !item.deleted);
  if (realParentIndex === -1) return;
  const deletedMethods = (projectSettings.value.bookingMenu[realParentIndex].methods || []).filter(m => m.deleted);
  const methodTitle = deletedMethods[methodIndex]?.title;
  const realMethodIndex = projectSettings.value.bookingMenu[realParentIndex].methods.findIndex(m => m.title === methodTitle && m.deleted);
  if (realMethodIndex === -1) return;
  projectSettings.value.bookingMenu[realParentIndex].methods.splice(realMethodIndex, 1);
  await saveSettings();
  showSnackbar('選擇方式已永久刪除', 'warning');
};

// 3. Dynamic Fields
const openDynamicFieldsDialog = (methodOrTitle, parentIndex = null, methodIndex = null) => {
  if (parentIndex !== null && methodIndex !== null) {
    // New Structure Access - 將 activeBookingMenu 索引轉為實際索引
    const realParentIndex = getRealBookingMenuIndex(parentIndex);
    if (realParentIndex === -1) return;
    const realMethodIndex = getRealMethodIndex(realParentIndex, methodIndex);
    if (realMethodIndex === -1) return;
    const method = projectSettings.value.bookingMenu[realParentIndex].methods[realMethodIndex];
    currentConfiguringMethod.value = method.title; // 顯示用
    // Deep copy with array check
    const fields = method.customFields;
    tempDynamicFields.value = Array.isArray(fields) ? JSON.parse(JSON.stringify(fields)) : [];

    // Store indices (儲存的是 activeBookingMenu 的索引，後續 save 時會轉換)
    editedMethodParentIndex.value = parentIndex;
    editedMethodIndex.value = methodIndex;
  } else {
    // Fallback or Legacy
    currentConfiguringMethod.value = typeof methodOrTitle === 'object' ? methodOrTitle.title : methodOrTitle;
    tempDynamicFields.value = [];
  }

  isDynamicFieldsDialogVisible.value = true;
};

const saveDynamicFieldsConfig = async () => {
  if (editedMethodParentIndex.value !== -1 && editedMethodIndex.value !== -1) {
    const realParentIndex = getRealBookingMenuIndex(editedMethodParentIndex.value);
    if (realParentIndex === -1) return;
    const realMethodIndex = getRealMethodIndex(realParentIndex, editedMethodIndex.value);
    if (realMethodIndex === -1) return;
    projectSettings.value.bookingMenu[realParentIndex]
      .methods[realMethodIndex].customFields = tempDynamicFields.value;
  }

  isDynamicFieldsDialogVisible.value = false;
  await saveSettings();
};


const batchToDelete = ref(null);
const batchToPreview = ref(null);
const previewData = ref({});
const previewDateFilter = ref(null);
const previewTargetFilter = ref(null);
const previewStatusFilter = ref('all');
const previewExpandedDates = ref([]);
const previewExpandedSlots = ref([]);
const previewStatusOptions = [
  { title: '全部時段', value: 'all' },
  { title: '已有預約', value: 'booked' },
  { title: '時段總名額已滿', value: 'full' },
];
const previewDateOptions = computed(() => Object.keys(previewData.value).sort()
  .filter(date => previewData.value[date].length)
  .map(date => ({ title: formatDateWithWeekday(date), value: date })));
const previewTargetOptions = computed(() => previewBatchMethods.value.flatMap(method => [
  { title: method, value: JSON.stringify([method]) },
  ...(previewMethodSubOptionsMap.value[method] || []).map(sub => ({
    title: `${method} / ${sub}`, value: JSON.stringify([method, sub]),
  })),
]));
const filteredPreviewDays = computed(() => {
  const target = previewTargetFilter.value ? JSON.parse(previewTargetFilter.value) : null;
  return Object.keys(previewData.value).sort()
    .filter(date => !previewDateFilter.value || previewDateFilter.value === date)
    .map(date => ({ date, slots: previewData.value[date].filter(slot => {
      if (previewStatusFilter.value === 'booked' && slot.booked <= 0) return false;
      if (previewStatusFilter.value === 'full' && !(slot.capacity > 0 && slot.remaining <= 0)) return false;
      if (target) {
        if (!slot.methods.includes(target[0])) return false;
        const limit = target.length > 1 ? slot.subOptionLimits?.[target[1]] : slot.methodLimits?.[target[0]];
        if (limit != null && limit !== '' && Number(limit) <= 0) return false;
      }
      return true;
    }) }))
    .filter(day => day.slots.length);
});
const filteredPreviewSlotCount = computed(() => filteredPreviewDays.value.reduce((sum, day) => sum + day.slots.length, 0));
watch([previewDateFilter, previewTargetFilter, previewStatusFilter], () => {
  previewExpandedDates.value = filteredPreviewDays.value.slice(0, 1).map(day => day.date);
  previewExpandedSlots.value = [];
});
function resetPreviewFilters() {
  previewDateFilter.value = null;
  previewTargetFilter.value = null;
  previewStatusFilter.value = 'all';
}
function togglePreviewSlot(date, time) {
  const key = `${date}|${time}`;
  previewExpandedSlots.value = previewExpandedSlots.value.includes(key)
    ? previewExpandedSlots.value.filter(value => value !== key)
    : [...previewExpandedSlots.value, key];
}
function getPreviewTargetDisplay(slot) {
  if (!previewTargetFilter.value) return '';
  const [method, sub] = JSON.parse(previewTargetFilter.value);
  return sub ? getSubOptionQuotaDisplay(slot, sub) : `${method}：${getMethodLimitDisplay(slot, method)}`;
}

const isPreviewLoading = ref(false);
const isDeleting = ref(false);

// 新增：定義 Email 範本可用的佔位符
const emailPlaceholders = [
  { value: '{projectName}', text: '建案名稱' },
  { value: '{unitId}', text: '戶別' },
  { value: '{bookerName}', text: '預約人姓名' },
  { value: '{appointmentDate}', text: '驗屋日期' },
];

// Email 預覽功能
const isEmailPreviewDialogVisible = ref(false);

const emailPreviewSubject = computed(() => {
  const template = projectSettings.value?.reportSettings?.uploadReminderEmail?.subject || '{projectName} {unitId} 未收到驗屋報告通知';
  return template
    .replace(/{projectName}/g, projectName.value || '測試建案')
    .replace(/{unitId}/g, 'A1-1')
    .replace(/{bookerName}/g, '王大明')
    .replace(/{appointmentDate}/g, '2026/03/15');
});

const emailPreviewHtml = computed(() => {
  const emailTemplate = projectSettings.value?.reportSettings?.uploadReminderEmail || {};
  const pName = projectName.value || '測試建案';

  let body = emailTemplate.body || '您已完成驗屋，但尚未收到您的驗屋報告。';
  body = body
    .replace(/{bookerName}/g, '王大明')
    .replace(/{appointmentDate}/g, '2026/03/15')
    .replace(/{unitId}/g, 'A1-1')
    .replace(/{projectName}/g, pName);

  let reminder = emailTemplate.reminder || '';
  reminder = reminder
    .replace(/{bookerName}/g, '王大明')
    .replace(/{appointmentDate}/g, '2026/03/15')
    .replace(/{unitId}/g, 'A1-1')
    .replace(/{projectName}/g, pName);

  const uploadUrl = emailTemplate.uploadUrl || '#';
  const uploadButtonHtml = `<p style="margin-top: 25px; padding-top: 20px; border-top: 1px solid #eeeeee; text-align: center;"><a href="${uploadUrl}" target="_blank" style="display: inline-block; padding: 10px 20px; background-color: #007bff; color: #ffffff; text-decoration: none; border-radius: 5px; font-weight: bold;">點此前往上傳報告</a></p>`;

  return `
    <div style="font-family: 'Helvetica Neue', Helvetica, Arial, 'PingFang TC', 'Microsoft JhengHei', sans-serif; background-color: #f4f4f7; padding: 20px;">
      <div style="max-width: 600px; margin: 20px auto; background-color: #ffffff; border-radius: 8px; border: 1px solid #e0e0e0; overflow: hidden;">
        <div style="background-color: #ab0300; color: #ffffff; padding: 20px; text-align: center;">
          <h2 style="margin: 0; font-size: 24px;">驗屋報告上傳提醒</h2>
        </div>
        <div style="padding: 24px; line-height: 1.6; color: #333333;">
          ${body}
          ${reminder ? `<div style="margin-top: 20px; padding: 15px; background-color: #f8f9fa; border-left: 4px solid #17a2b8;">${reminder}</div>` : ''}
          ${uploadButtonHtml}
        </div>
        <div style="background-color: #f4f4f7; padding: 16px; text-align: center; font-size: 12px; color: #777777;">
          <p style="margin: 0;">此為系統自動發送郵件，請勿直接回覆。</p>
          <p style="margin: 5px 0 0 0;">${pName} 驗屋報告系統</p>
          <p style="margin: 10px 0 0 0; font-size: 11px; color: #999999;">
            本服務由 <a href="https://anxismart.com/" target="_blank" style="color: #007bff; text-decoration: none; font-weight: bold;">anxismart安熙智慧建案管理系統</a> 提供技術支援
          </p>
        </div>
      </div>
    </div>`;
});


// 新增星期幾的設定
const weekDays = [
  { key: 'monday', label: '星期一' },
  { key: 'tuesday', label: '星期二' },
  { key: 'wednesday', label: '星期三' },
  { key: 'thursday', label: '星期四' },
  { key: 'friday', label: '星期五' },
  { key: 'saturday', label: '星期六' },
  { key: 'sunday', label: '星期日' },
];

// --- Customer Message Logic ---
const isCustomerMessageDialogOpen = ref(false);
const editedCustomerMessageType = ref(''); // 'add' or 'edit'
const editedCustomerMessageIndex = ref(-1);
const editedCustomerMessageConfig = ref({
  id: '',
  functionName: '',
  buttonText: '',
  dialogTitle: '',
  enableBuildingSelect: true,
  enableUnitSelect: true,
  enableIdVerification: false,
  enableFileUpload: false,
  customFields: []
});


const openCustomerMessageDialog = (config = null, index = -1) => {
  if (config) {
    editedCustomerMessageType.value = 'edit';
    editedCustomerMessageIndex.value = index;
    // Deep copy to check
    editedCustomerMessageConfig.value = JSON.parse(JSON.stringify(config));
  } else {
    editedCustomerMessageType.value = 'add';
    editedCustomerMessageIndex.value = -1;
    editedCustomerMessageConfig.value = {
      id: uuidv4(),
      functionName: '',
      buttonText: '回傳資訊',
      dialogTitle: '填寫資訊',
      enableBuildingSelect: true,
      enableUnitSelect: true,
      enableIdVerification: true,
      enableFileUpload: false,
      customFields: []
    };
  }
  isCustomerMessageDialogOpen.value = true;
};

// 編輯視窗按「儲存」：視窗只改自己的副本，這裡才寫回設定
const onCustomerMessageDialogSave = (config) => {
  editedCustomerMessageConfig.value = config;
  return saveCustomerMessageConfig();
};

const saveCustomerMessageConfig = async () => {
  // Basic validation
  if (!editedCustomerMessageConfig.value.functionName || !editedCustomerMessageConfig.value.buttonText) {
    showSnackbar('請填寫功能名稱與按鈕文字', 'error');
    return;
  }

  if (!projectSettings.value.customerMessageConfigs) {
    projectSettings.value.customerMessageConfigs = [];
  }

  if (editedCustomerMessageType.value === 'add') {
    projectSettings.value.customerMessageConfigs.push(editedCustomerMessageConfig.value);
  } else {
    projectSettings.value.customerMessageConfigs[editedCustomerMessageIndex.value] = editedCustomerMessageConfig.value;
  }

  isCustomerMessageDialogOpen.value = false;
  await saveSettings(); // Auto save to firestore
};

const deleteCustomerMessageConfig = async (index) => {
  if (!confirm('確定要刪除此功能設定嗎？')) return;

  projectSettings.value.customerMessageConfigs.splice(index, 1);
  await saveSettings();
};


// Conflict resolution state
const conflictData = ref({ conflictingDates: [], nonConflictingDates: [] });
const dateResolutions = reactive({});

// Delete dialog state
const deleteBatchDates = ref([]);
const isDeleteDatesLoading = ref(false);


// Date Time Picker states
const menuAppStart = ref(false);
const menuAppEnd = ref(false);
const menuBookingStart = ref(false);
const menuBookingEnd = ref(false);
const activePickerTabStart = ref(0);
const tempDateStart = ref(null);
const tempTimeStart = ref(null);
const activePickerTabEnd = ref(0);
const tempDateEnd = ref(null);
const tempTimeEnd = ref(null);

//  --- 新增：公開預約設定選項 ---
const defaultBookingTypes = ref(['初驗', '複驗']);
const defaultBookingMethods = ref(['屋主自驗', '設計師陪驗', '授權驗屋', '代驗公司']);



// Default batch object
const defaultBatch = {
  id: null,
  batchCode: '',
  bookingType: null,
  applicationStart: '',
  applicationEnd: '',
  bookingStart: '',
  bookingEnd: '',
  dailyRules: {},
  subOptionTotalLimits: [],
  quotaMode: 'shared', // 名額計算模式：'shared' 共用名額 | 'isolated' 獨立名額
  sharedScope: 'sameItem', // 共用範圍：'sameItem' 相同預約項目分批（免設定）| 'crossItem' 跨不同預約項目（需群組）
};
const editedBatch = ref({ ...defaultBatch });
const validSubOptionTotalLimit = value => value === '' || value == null ||
  (Number.isSafeInteger(Number(value)) && Number(value) >= 0) || '請輸入 0 以上的整數，或留空不限';
function getSubOptionTotalLimit(method, subOption) {
  return editedBatch.value.subOptionTotalLimits?.find(q => q.method === method && q.subOption === subOption)?.limit ?? '';
}
function setSubOptionTotalLimit(method, subOption, value) {
  const limits = (editedBatch.value.subOptionTotalLimits || []).filter(q => q.method !== method || q.subOption !== subOption);
  if (value !== '' && value != null) limits.push({ method, subOption, limit: Number(value) });
  editedBatch.value.subOptionTotalLimits = limits;
}

const selectedDaysForEditing = ref([]);
const isLoadingBatchData = ref(false); // 防止編輯載入時 watcher 清空已選日期
// 快速新增時段面板的暫存狀態
const pendingNewSlots = ref([]);
const pendingNewCapacity = ref(1);
const pendingNewMethods = ref([]);
// ✓ 時段詳細設定側面板：追蹤目前選中的時段（null = 未選中）
const selectedSlotForDetail = ref(null);

// ── 預約批次 Dialog：設定方式切換（依日期 / 依方式）──
const batchEditMode = ref('byDate'); // 'byDate' | 'byMethod'

// ── 表格內聯編輯：直接於批次清單修改日期區間 ──
// field 為 'applicationStart' | 'applicationEnd' | 'bookingStart' | 'bookingEnd'
const inlineEditDialogOpen = ref(false);
const inlineEditState = reactive({
  batchId: null,
  field: null,
  pickerTab: 0,
  tempDate: null,   // JS Date 物件
  tempTime: '',     // 'HH:mm'，僅 application* 使用
  isSaving: false,
});
const inlineSavingDialogField = ref(null); // 編輯 Dialog 內單欄位儲存中的欄位名稱

// 依方式設定：目前選中的方式/子項目 target keys（複選；格式：'m:方式' 或 's:方式:子項目'）
const methodModeTargetKeys = ref([]);
// 依方式設定：批次輸入狀態
const methodModeDates = ref([]);            // Array<Date>
const methodModeSlots = ref([]);            // Array<string> e.g. ['09:00', '10:00']
const methodModeCapacity = ref('');         // 該方式於每個時段的名額
const methodModeUnlimited = ref(false);     // 是否為「無限制」（共用時段總名額）
const methodModeSlotTotalCapacity = ref(''); // （選填）僅用於全新時段：時段總名額



const batchHeaders = [
  { title: '批次代號', key: 'batchCode' },
  { title: '預約項目', key: 'bookingType' },
  { title: '名額模式', key: 'quotaMode', sortable: true },
  { title: '預約開放區間', key: 'applicationWindow', sortable: false },
  { title: '可預約區間', key: 'bookingWindow', sortable: false },
  { title: '批次狀態', key: 'statusText', sortable: true },
  { title: '批次開放', key: 'openControl', sortable: false },
  { title: '操作', key: 'actions', sortable: false, align: 'end' },
];


const selectedBookingItemForSetting = ref('');

// 安全網：切換「預約頁面設定」的項目時，若該項目尚無 pageSettingsByItem 設定則即時補建
watch(selectedBookingItemForSetting, (title) => {
  if (title) ensurePageSettingsForItem(title);
});

const processedBookingBatches = computed(() => {
  return bookingBatches.value.map(item => ({
    ...item,
    statusText: getBatchStatus(item).text
  }));
});

// 用於過濾卡片列表
const filteredBatchesForCards = computed(() => {
  if (!searchQuery.value) {
    return processedBookingBatches.value;
  }
  const lowerQuery = searchQuery.value.toLowerCase().trim();
  return processedBookingBatches.value.filter(item =>
    Object.values(item).some(val =>
      String(val).toLowerCase().includes(lowerQuery)
    )
  );
});

const tempBookingStartDate = computed({
  get: () => editedBatch.value.bookingStart ? new Date(editedBatch.value.bookingStart) : null,
  set: (val) => { if (val) editedBatch.value.bookingStart = formatDate(val); }
});

const tempBookingEndDate = computed({
  get: () => editedBatch.value.bookingEnd ? new Date(editedBatch.value.bookingEnd) : null,
  set: (val) => { if (val) editedBatch.value.bookingEnd = formatDate(val); }
});

const capacityPresets = Array.from({ length: 9 }, (_, i) => i + 1);
const timeSlotPresets = Array.from({ length: 24 }, (_, i) => {
  const hour = i.toString().padStart(2, '0');
  return [`${hour}:00`, `${hour}:30`];
}).flat().slice(18, 35);

// --- Validation Rules ---
const timeArrayRule = (values) => {
  const pattern = /^([01]\d|2[0-3]):([0-5]\d)$/;
  return values.every(v => pattern.test(v)) || '格式錯誤，請移除不符合 HH:MM 格式的項目';
};

const batchUniquenessRule = (value) => {
  const currentCode = value;
  const currentType = editedBatch.value.bookingType === '其他'
    ? customBookingType.value
    : editedBatch.value.bookingType;

  if (!currentCode || !currentType) return true;

  const isDuplicate = bookingBatches.value.some(batch =>
    batch.id !== editedBatch.value.id &&
    batch.bookingType === currentType &&
    batch.batchCode === currentCode
  );

  return !isDuplicate || `⚠️「${currentType}」批次代號重複。`;
};



// --- Helper Functions ---
function formatDate(date) {
  if (!date) return '';
  const d = new Date(date);
  const year = d.getFullYear();
  const month = (d.getMonth() + 1).toString().padStart(2, '0');
  const day = d.getDate().toString().padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDateWithWeekday(dateInput) {
  if (!dateInput) return '';
  const date = new Date(dateInput);
  const weekday = new Intl.DateTimeFormat('zh-TW', { weekday: 'short' }).format(date);
  return `${formatDate(date)} (${weekday})`;
}

// ✓ 格式化多個選中日期，顯示具體日期列表
function formatMultipleDatesAsChips(dates) {
  if (!dates || dates.length === 0) return [];
  return dates.map(d => {
    const date = new Date(d);
    return `${date.getMonth() + 1}/${date.getDate()}`;
  });
}

// 在 script setup 區塊中找到這個函式並替換
function formatDisplayDateTime(dateTime) {
  if (!dateTime) return '';

  let d;
  // 檢查是否為物件且非 null
  if (typeof dateTime === 'object' && dateTime !== null) {
    // 優先檢查 _seconds (Cloud Function 格式)
    if (typeof dateTime._seconds === 'number') {
      d = new Date(dateTime._seconds * 1000);
    }
    // 檢查 seconds (標準格式)
    else if (typeof dateTime.seconds === 'number') {
      d = new Date(dateTime.seconds * 1000);
    }
    // 檢查是否為原生 Date 物件
    else if (dateTime instanceof Date) {
      d = dateTime;
    }
    // 其他物件嘗試直接轉
    else {
      d = new Date(dateTime);
    }
  } else {
    // 字串或其他
    d = new Date(dateTime);
  }

  // 驗證轉換後的日期是否有效
  if (isNaN(d.getTime())) {
    return '';
  }

  // 手動格式化為 'YYYY-MM-DD HH:mm'
  const pad = (num) => num.toString().padStart(2, '0');
  const year = d.getFullYear();
  const month = pad(d.getMonth() + 1);
  const day = pad(d.getDate());
  const hours = pad(d.getHours());
  const minutes = pad(d.getMinutes());

  return `${year}-${month}-${day} ${hours}:${minutes}`;
}

function isWeekend(dateInput) {
  if (!dateInput) return false;
  const day = new Date(dateInput).getDay();
  return day === 0 || day === 6;
}

function showSnackbar(text, color = 'success') {
  snackbar.text = text;
  snackbar.color = color;
  snackbar.show = true;
}

// --- 內聯編輯：批次日期區間單欄位儲存 ---
// 將 Firestore Timestamp / Date / 字串等多種來源統一轉為 JS Date
function _toJsDate(val) {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val === 'object') {
    if (typeof val._seconds === 'number') return new Date(val._seconds * 1000);
    if (typeof val.seconds === 'number') return new Date(val.seconds * 1000);
  }
  const d = new Date(val);
  return isNaN(d.getTime()) ? null : d;
}

const inlineEditFieldLabels = {
  applicationStart: '預約開放時間',
  applicationEnd: '預約結束時間',
  bookingStart: '可預約起始日',
  bookingEnd: '可預約結束日',
};

const inlineEditNeedsTime = computed(() => {
  return inlineEditState.field === 'applicationStart' || inlineEditState.field === 'applicationEnd';
});

const inlineEditDialogTitle = computed(() => {
  const label = inlineEditFieldLabels[inlineEditState.field] || '';
  return label ? `修改 ${label}` : '修改';
});

// 執行單欄位儲存（支援 Table 與 編輯 Dialog 兩處呼叫）
// fieldName: 'applicationStart' | 'applicationEnd' | 'bookingStart' | 'bookingEnd'
// value: applicationStart/End 為 JS Date；bookingStart/End 為 'YYYY-MM-DD' 字串
async function inlineSaveBatchField(batchId, fieldName, value) {
  if (!batchId) {
    showSnackbar('找不到批次 ID，無法儲存', 'error');
    return false;
  }
  const item = bookingBatches.value.find(b => b.id === batchId) || null;
  // 若使用者目前正在編輯該批次，則跨欄位驗證以 editedBatch 為準（已更新但未儲存的另一側值）
  const inEditingDialog = editedBatch.value && editedBatch.value.id === batchId;
  const sibling = (key) => {
    if (inEditingDialog && editedBatch.value[key] !== undefined && editedBatch.value[key] !== null && editedBatch.value[key] !== '') {
      return editedBatch.value[key];
    }
    return item ? item[key] : null;
  };

  // 跨欄位驗證（沿用編輯 Dialog 內的限制：開始 < 結束、可預約起始 ≤ 結束）
  if (fieldName === 'applicationStart') {
    const end = _toJsDate(sibling('applicationEnd'));
    if (end && value instanceof Date && value >= end) {
      showSnackbar('預約開放時間必須早於預約結束時間', 'error');
      return false;
    }
  } else if (fieldName === 'applicationEnd') {
    const start = _toJsDate(sibling('applicationStart'));
    if (start && value instanceof Date && value <= start) {
      showSnackbar('預約結束時間必須晚於預約開放時間', 'error');
      return false;
    }
  } else if (fieldName === 'bookingStart') {
    const end = sibling('bookingEnd');
    if (end && value && value > end) {
      showSnackbar('可預約起始日不可晚於結束日', 'error');
      return false;
    }
  } else if (fieldName === 'bookingEnd') {
    const start = sibling('bookingStart');
    if (start && value && value < start) {
      showSnackbar('可預約結束日不可早於起始日', 'error');
      return false;
    }
  }

  try {
    // 僅傳送 id 與單一欄位，saveBookingBatch 內部使用 setDoc(merge:true)，
    // 不會影響 dailyRules / batchRuleLinks / dateRules 等關聯文件。
    const res = await saveBookingBatch({ id: batchId, [fieldName]: value });
    if (res.status !== 'success') throw new Error(res.message);

    // 同步更新本地快取，避免重新撈取整批資料
    const idx = bookingBatches.value.findIndex(b => b.id === batchId);
    if (idx > -1) {
      bookingBatches.value[idx] = { ...bookingBatches.value[idx], [fieldName]: value };
    }
    // 如果使用者目前在編輯 Dialog 中（同一筆批次），同步 editedBatch
    if (editedBatch.value.id === batchId) {
      editedBatch.value[fieldName] = value;
    }
    showSnackbar(`${inlineEditFieldLabels[fieldName] || '欄位'} 已更新`);
    return true;
  } catch (err) {
    showSnackbar(`儲存失敗: ${err.message || '未知錯誤'}`, 'error');
    return false;
  }
}

// 從表格列開啟單欄位修改 Dialog
function openInlineEditDialog(item, field) {
  inlineEditState.batchId = item.id;
  inlineEditState.field = field;
  inlineEditState.pickerTab = 0;
  inlineEditState.isSaving = false;

  if (field === 'applicationStart' || field === 'applicationEnd') {
    let d = _toJsDate(item[field]);
    if (!d) {
      d = new Date();
      d.setMinutes(0, 0, 0);
    }
    inlineEditState.tempDate = d;
    const pad = n => n.toString().padStart(2, '0');
    inlineEditState.tempTime = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } else {
    // bookingStart / bookingEnd 為 'YYYY-MM-DD' 字串
    if (item[field]) {
      // 用 'YYYY-MM-DDT00:00:00' 解析以避免時區偏差
      inlineEditState.tempDate = new Date(`${item[field]}T00:00:00`);
    } else {
      inlineEditState.tempDate = new Date();
    }
    inlineEditState.tempTime = '';
  }
  inlineEditDialogOpen.value = true;
}

async function confirmInlineEdit() {
  if (!inlineEditState.tempDate) {
    showSnackbar('請選擇日期', 'error');
    return;
  }

  let valueToSave;
  if (inlineEditState.field === 'applicationStart' || inlineEditState.field === 'applicationEnd') {
    if (!inlineEditState.tempTime) {
      showSnackbar('請選擇時間', 'error');
      return;
    }
    const [hh, mm] = inlineEditState.tempTime.split(':').map(Number);
    const d = new Date(inlineEditState.tempDate);
    d.setHours(hh, mm, 0, 0);
    valueToSave = d;
  } else {
    valueToSave = formatDate(inlineEditState.tempDate);
  }

  inlineEditState.isSaving = true;
  const ok = await inlineSaveBatchField(
    inlineEditState.batchId,
    inlineEditState.field,
    valueToSave
  );
  inlineEditState.isSaving = false;
  if (ok) {
    inlineEditDialogOpen.value = false;
  }
}

// 從編輯 Dialog 直接儲存單一欄位（不需先選擇日曆日期）
async function saveDialogFieldInline(fieldName) {
  if (!editedBatch.value.id) {
    showSnackbar('新增批次請使用下方「儲存」按鈕一次完成', 'warning');
    return;
  }
  let value = editedBatch.value[fieldName];

  if (fieldName === 'applicationStart' || fieldName === 'applicationEnd') {
    // 編輯 Dialog 內，applicationStart/End 在 saveApplicationStart/End 後為 'YYYY-MM-DDTHH:mm' 字串，
    // 初始載入時為 Date 物件；統一轉為 Date。
    if (typeof value === 'string') {
      const d = new Date(value);
      if (isNaN(d.getTime())) {
        showSnackbar('時間格式錯誤，請重新選擇', 'error');
        return;
      }
      value = d;
    } else if (!(value instanceof Date)) {
      showSnackbar('請先選擇時間', 'error');
      return;
    }
  } else {
    // bookingStart / bookingEnd 為 'YYYY-MM-DD' 字串
    if (!value) {
      showSnackbar('請先選擇日期', 'error');
      return;
    }
  }

  inlineSavingDialogField.value = fieldName;
  await inlineSaveBatchField(editedBatch.value.id, fieldName, value);
  inlineSavingDialogField.value = null;
}



// --- Data Loading & Main Logic ---
async function loadDataForProject() {
  isLoading.value = true;
  await projectStore.fetchProjects();
  if (projectName.value) {
    // ✓ START: 將載入設定的邏輯提前
    // 使用 Promise.all 同時執行兩項載入任務，效率更高
    isBatchLoading.value = true;
    isSettingsLoading.value = true; // 也觸發設定的載入狀態
    try {
      const [batches, settings] = await Promise.all([
        fetchBookingBatches(projectId.value),
        fetchProjectConfig(projectId.value)
      ]);

      bookingBatches.value = batches;

      // 載入成功後，合併遠端設定與預設值
      if (settings) {
        projectSettings.value.enableScheduledPublish = settings.enableScheduledPublish || false;
        projectSettings.value.publishStartTime = settings.publishStartTime ? new Date(settings.publishStartTime) : null;
        projectSettings.value.publishEndTime = settings.publishEndTime ? new Date(settings.publishEndTime) : null;
        projectSettings.value.logoUrl = settings.logoUrl || '';
        projectSettings.value.logoSize = settings.logoSize || 'medium'; // LOGO 顯示尺寸 (小/中/大/特大/超大)
        projectSettings.value.pageTitle = settings.pageTitle || defaultSettings.value.pageTitle;
        projectSettings.value.titleColor = settings.titleColor || defaultSettings.value.titleColor;
        projectSettings.value.themeColor = settings.themeColor || defaultSettings.value.themeColor;
        projectSettings.value.isPublished = settings.isPublished || false;
        projectSettings.value.checkDuplicate = settings.checkDuplicate || "OFF";
        projectSettings.value.validateId = settings.validateId || "OFF";
        projectSettings.value.bookingTypes = settings.bookingTypes || [];
        projectSettings.value.showReportUploadButton = settings.showReportUploadButton || false;
        projectSettings.value.bookingMethodOptions = settings.bookingMethodOptions || [];
        projectSettings.value.bookingMethodConfigs = settings.bookingMethodConfigs || {}; // [New] Load configs
        projectSettings.value.inspectionStaff = settings.inspectionStaff || [];
        // 👇👇👇 [新增：讀取排程設定] 👇👇👇

        // 1. 讀取啟用開關
        projectSettings.value.enableScheduledPublish = settings.enableScheduledPublish || false;

        // 👇👇👇 [新增：讀取 Google Sheet 設定] 👇👇👇
        projectSettings.value.googleSheetId = settings.googleSheetId || '';
        projectSettings.value.googleSheetTabName = settings.googleSheetTabName || '';
        projectSettings.value.appointmentsSheetId = settings.appointmentsSheetId || ''; // [新增]
        projectSettings.value.appointmentsSheetTabName = settings.appointmentsSheetTabName || ''; // [新增]
        projectSettings.value.customerMessageConfigs = settings.customerMessageConfigs || []; // [新增] 客戶回傳功能
        projectSettings.value.authLetterTemplate = settings.authLetterTemplate || ''; // [新增] 授權書範本
        // 載入完範本後，從 HTML 反解析回表單欄位，避免初始進入表單模式時被預設值覆蓋
        if (projectSettings.value.authLetterTemplate) {
          parseAuthLetterFieldsFromTemplate();
          autoResizeAllAuthTextareas();
        }
        projectSettings.value.bookingCapacityGroups = settings.bookingCapacityGroups || []; // [新增] 名額共用群組

        // --- Field Labels (per-project, shared across all booking items) ---
        projectSettings.value.fieldLabels = ensureFieldLabelsShape(settings.fieldLabels);

        // --- 建案共用附件庫（中樞） ---
        projectSettings.value.attachmentLibrary = settings.attachmentLibrary || [];

        // --- Migration Logic for Page Settings By Item (NEW) ---
        projectSettings.value.pageSettingsByItem = settings.pageSettingsByItem || {};

        // 確保每個 BookingItem 都有對應的 pageSettings（向下相容遷移）
        const ensurePageSettingsForItems = () => {
          const menu = projectSettings.value.bookingMenu || [];
          menu.forEach(item => {
            if (!projectSettings.value.pageSettingsByItem[item.title]) {
              // 若 DB 中沒有此項目的設定，則用原有全域 intro/pageTitle 作為預設值
              projectSettings.value.pageSettingsByItem[item.title] = {
                pageTitle: settings.pageTitle || defaultSettings.value.pageTitle,
                intro: {
                  ...defaultSettings.value.intro,
                  ...(settings.intro || {}),
                  alert: { ...defaultSettings.value.intro.alert, ...(settings.intro?.alert || {}) },
                  contact: { ...defaultSettings.value.intro.contact, ...(settings.intro?.contact || {}) },
                  datePickerReminder: { ...defaultSettings.value.intro.datePickerReminder },
                  faq: settings.intro?.faq ? JSON.parse(JSON.stringify(settings.intro.faq)) : [],
                  attachments: settings.intro?.attachments ? JSON.parse(JSON.stringify(settings.intro.attachments)) : []
                }
              };
            } else {
              // 對已存在的項目，補齊新增的 datePickerReminder 欄位（向下相容）
              const existingIntro = projectSettings.value.pageSettingsByItem[item.title].intro;
              if (!existingIntro.datePickerReminder) {
                existingIntro.datePickerReminder = { ...defaultSettings.value.intro.datePickerReminder };
              }
            }
            // 補齊「客戶可見」欄位（向下相容：未設定時預設可見）
            if (projectSettings.value.pageSettingsByItem[item.title].visibleToCustomer === undefined) {
              projectSettings.value.pageSettingsByItem[item.title].visibleToCustomer = true;
            }
          });
          // 預設選取第一個項目
          if (menu.length > 0 && !selectedBookingItemForSetting.value) {
            selectedBookingItemForSetting.value = menu[0].title;
          }
        };

        // --- Migration Logic for Booking Menu (NEW) ---
        projectSettings.value.bookingMenu = settings.bookingMenu || [];

        if (projectSettings.value.bookingMenu.length === 0) {
          const legacyTypes = projectSettings.value.bookingTypes || [];
          const legacyMethods = projectSettings.value.bookingMethodOptions || [];

          if (legacyTypes.length > 0 && legacyMethods.length > 0) {
            console.log('Migrating legacy booking structure to Booking Menu...');
            projectSettings.value.bookingMenu = legacyTypes.map(type => ({
              title: type,
              methods: legacyMethods.map(m => {
                const title = typeof m === 'object' ? m.title : m;
                // Try to preserve existing custom fields configs if they match by name?
                // For now, simple migration. Detailed field migration might need more complex logic 
                // if we stored them keyed by method name globally.
                // Checking settings.bookingMethodConfigs if exists
                let existingFields = [];
                if (settings.bookingMethodConfigs && settings.bookingMethodConfigs[title]) {
                  existingFields = settings.bookingMethodConfigs[title];
                }

                return { title, customFields: existingFields };
              })
            }));
          }
        }
        // 👆👆👆 [新增結束] 👆👆👆

        // 呼叫 migration：確保每個 bookingMenu 項目都有 pageSettingsByItem
        ensurePageSettingsForItems();

        // 呼叫 migration：將舊版「各項目獨立附件」整併為「建案共用附件庫 + 各項目勾選」
        migrateAttachmentLibrary();

        // 2. 定義一個臨時的轉換函式 (處理 Firestore Timestamp / Seconds / String)
        const toDate = (val) => {
          if (!val) return null;

          // 情況 A: Firestore Timestamp 物件 (Client SDK)
          if (typeof val === 'object' && typeof val.toDate === 'function') {
            return val.toDate();
          }

          // 情況 B: 序列化後的物件 (標準 seconds)
          if (typeof val === 'object' && typeof val.seconds === 'number') {
            return new Date(val.seconds * 1000);
          }

          // 情況 C: Cloud Function 序列化物件 (_seconds) <--- 這是關鍵缺失
          if (typeof val === 'object' && typeof val._seconds === 'number') {
            return new Date(val._seconds * 1000);
          }

          // 情況 D: ISO 字串或 Date 物件
          const d = new Date(val);
          return isNaN(d.getTime()) ? null : d;
        };

        // 3. 轉換並賦值
        projectSettings.value.publishStartTime = toDate(settings.publishStartTime);
        projectSettings.value.publishEndTime = toDate(settings.publishEndTime);

        // 👆👆👆 [新增結束] 👆👆👆


        projectSettings.value.intro = {
          ...defaultSettings.value.intro,
          ...(settings.intro || {}),
          alert: { ...defaultSettings.value.intro.alert, ...(settings.intro?.alert || {}) },
          contact: { ...defaultSettings.value.intro.contact, ...(settings.intro?.contact || {}) }
        };
        projectSettings.value.reportUploadIntro = {
          ...defaultSettings.value.reportUploadIntro,
          ...(settings.reportUploadIntro || {}),
          alert: { ...defaultSettings.value.reportUploadIntro.alert, ...(settings.reportUploadIntro?.alert || {}) },
        };
        projectSettings.value.reportSettings = {
          ...defaultSettings.value.reportSettings,
          ...(settings.reportSettings || {}),

          uploadReminderSchedule: {
            ...defaultSettings.value.reportSettings.uploadReminderSchedule,
            ...(settings.reportSettings?.uploadReminderSchedule || {})
          },


          uploadReminderEmail: {
            ...defaultSettings.value.reportSettings.uploadReminderEmail,
            ...(settings.reportSettings?.uploadReminderEmail || {})
          },
          notDownloadedReminderSchedule: {
            ...defaultSettings.value.reportSettings.notDownloadedReminderSchedule,
            ...(settings.reportSettings?.notDownloadedReminderSchedule || {})
          }
        };
        // ✓ 新增：讀取驗屋報告模板 URL
        projectSettings.value.inspectionReportTemplateUrl = settings.inspectionReportTemplateUrl || '';
        // ✓ 新增：讀取 LINE Token Secret Name
        projectSettings.value.lineChannelAccessTokenSecretName = settings.lineChannelAccessTokenSecretName || '';
        // ... existing settings loading ...

      } else {
        // 如果從後端沒有讀取到任何設定，則使用預設值
        projectSettings.value = JSON.parse(JSON.stringify(defaultSettings.value));
        projectSettings.value.fieldLabels = ensureFieldLabelsShape();
      }

    } catch (error) {
      showSnackbar(`載入頁面資料失敗: ${error.message}`, 'error');
      // 載入失敗時也使用預設值，確保頁面可以基本運作
      projectSettings.value = JSON.parse(JSON.stringify(defaultSettings.value));
      projectSettings.value.fieldLabels = ensureFieldLabelsShape();
    } finally {
      isBatchLoading.value = false;
      isSettingsLoading.value = false; // 結束載入狀態
    }
    // ✓ END: 載入邏輯修改完成
  } else {
    showSnackbar(`錯誤：找不到建案 ID ${projectId.value}`, 'error');
  }
  isLoading.value = false;
  loadBatchQuotaChecks();
  noMethodListPrompted.value = false;
  promptNoMethodForBatchList();
}

// --- Dynamic Fields Logic ---


// --- Dialog Open/Close Functions ---
async function openBatchDialog(item = null) {
  isLoadingBatchData.value = true; // 防止 bookingStart/End watcher 清空 selectedDaysForEditing
  customBookingType.value = '';
  if (item) {
    // ✓ START: 處理從後端讀取的時間物件
    // 1. 深度複製一份從 props 傳來的 item 物件，避免直接修改
    const itemFromServer = JSON.parse(JSON.stringify(item));

    // 2. Firebase SDK v9 會自動將 Timestamp 轉為 JS Date 物件，
    //    但如果資料是舊的字串格式，我們手動將其轉換為 Date 物件以確保相容性
    if (itemFromServer.applicationStart && typeof itemFromServer.applicationStart === 'string') {
      itemFromServer.applicationStart = new Date(itemFromServer.applicationStart);
    }
    if (itemFromServer.applicationEnd && typeof itemFromServer.applicationEnd === 'string') {
      itemFromServer.applicationEnd = new Date(itemFromServer.applicationEnd);
    }

    const dailyRules = await fetchRulesForBatch(item.id);

    for (const date in dailyRules) {
      const slots = dailyRules[date].slots;
      for (const time in slots) {
        if (typeof slots[time] === 'number') {
          slots[time] = { capacity: slots[time], methods: [] };
        }
      }
    }
    editedBatchSavedRules = JSON.parse(JSON.stringify(dailyRules));
    // 3. 使用處理過後的 itemFromServer
    // 載入 quotaMode 並暫存原始值（用於偵測是否修改並顯示警告）
    // 共用範圍：優先用已存值；舊批次未存則依「該預約項目是否已在含 ≥2 項目的群組」推斷
    let resolvedSharedScope = itemFromServer.sharedScope;
    if (!resolvedSharedScope) {
      const groups = projectSettings.value.bookingCapacityGroups || [];
      const inCrossGroup = groups.some(g =>
        g && Array.isArray(g.types) && g.types.includes(itemFromServer.bookingType) && g.types.length >= 2
      );
      resolvedSharedScope = inCrossGroup ? 'crossItem' : 'sameItem';
    }

    editedBatch.value = {
      ...itemFromServer,
      subOptionTotalLimits: structuredClone(itemFromServer.subOptionTotalLimits || []),
      dailyRules,
      quotaMode: itemFromServer.quotaMode || 'shared',  // 向下相容：舊批次預設 shared
      _originalQuotaMode: itemFromServer.quotaMode || 'shared',
      sharedScope: resolvedSharedScope
    };

    if (!bookingTypeOptions.value.includes(item.bookingType)) {
      editedBatch.value.bookingType = '其他';
      customBookingType.value = item.bookingType;
    }
  } else {
    editedBatchSavedRules = {};
    editedBatch.value = { ...defaultBatch, dailyRules: {}, subOptionTotalLimits: [], quotaMode: 'shared' };
  }

  // 依目前批次推算「要與哪些項目共用名額」的勾選（僅 shared + crossItem）
  {
    const ct = editedBatch.value.bookingType === '其他'
      ? customBookingType.value
      : editedBatch.value.bookingType;
    sharedWithSelection.value =
      (editedBatch.value.quotaMode === 'shared' && editedBatch.value.sharedScope === 'crossItem')
        ? deriveSharedSelection(ct)
        : [];
  }

  // 預設不自動選取任何日期，讓使用者主動挑選要編輯 / 新增設定的日期
  // （日曆下方的「已設定時段」區塊仍可供使用者參考哪些日期已有設定）
  selectedDaysForEditing.value = [];
  pendingNewSlots.value = [];
  pendingNewMethods.value = [];
  pendingNewCapacity.value = 1;
  // 重置依方式設定模式狀態
  batchEditMode.value = 'byDate';
  methodModeTargetKeys.value = [];
  resetMethodModeInputs();
  // 新增批次：先停在第一步（選預約項目、填批次代號）；編輯既有批次直接進入設定
  batchSetupStep.value = item ? 2 : 1;
  batchTypeBeforeBack.value = null;
  isBatchDialogVisible.value = true;

  // 等 DOM 更新完畢後才解除 flag，避免 watcher 誤清空
  await nextTick();
  isLoadingBatchData.value = false;
}

// --- 新增批次兩步驟：第一步選預約項目＋批次代號 ---
const batchSetupStep = ref(2); // 1 = 選項目與代號；2 = 完整設定
const batchTypeBeforeBack = ref(null); // 從第二步按「修改」回第一步時的預約項目，用於判斷是否換了項目

const batchCodeDuplicateMessages = computed(() => {
  const result = batchUniquenessRule((editedBatch.value.batchCode || '').trim());
  return result === true ? [] : [result];
});

const batchStartReady = computed(() => {
  const type = editedBatch.value.bookingType;
  if (!type || itemHasNoMethods(type)) return false;
  if (type === '其他' && !(customBookingType.value || '').trim()) return false;
  if (!(editedBatch.value.batchCode || '').trim()) return false;
  return batchCodeDuplicateMessages.value.length === 0;
});

function goBatchSetupStep2() {
  if (!batchStartReady.value) return;
  editedBatch.value.batchCode = editedBatch.value.batchCode.trim();
  if (editedBatch.value.bookingType === '其他') customBookingType.value = customBookingType.value.trim();

  const newType = currentBatchTypeRaw.value;
  if (batchTypeBeforeBack.value !== null && batchTypeBeforeBack.value !== newType) {
    // 換了預約項目：已排的時段與方式屬於舊項目，需清除
    if (Object.keys(editedBatch.value.dailyRules || {}).length > 0
      && !confirm('變更預約項目會清除已設定的日期與時段，確定嗎？')) return;
    editedBatch.value.dailyRules = {};
    selectedDaysForEditing.value = [];
    selectedSlotForDetail.value = null;
    pendingNewMethods.value = [];
    methodModeTargetKeys.value = [];
    resetMethodModeInputs();
    sharedWithSelection.value = sharedWithSelection.value.filter(t => t !== newType);
  }
  batchTypeBeforeBack.value = null;
  batchSetupStep.value = 2;
}

function backToBatchSetupStep1() {
  batchTypeBeforeBack.value = currentBatchTypeRaw.value;
  batchSetupStep.value = 1;
}

async function openDeleteDialog(item) {
  batchToDelete.value = item;
  isDeleteDialogVisible.value = true;
  isDeleteDatesLoading.value = true;
  deleteBatchDates.value = [];

  try {
    //  [修改] 使用新的 API 函式
    const dailyRules = await fetchRulesForBatch(item.id);
    deleteBatchDates.value = Object.keys(dailyRules).sort();
  } catch (error) {
    showSnackbar(`讀取批次關聯日期失敗: ${error.message}`, 'error');
  } finally {
    isDeleteDatesLoading.value = false;
  }
}

function closeDeleteDialog() {
  batchToDelete.value = null;
  deleteBatchDates.value = [];
  isDeleteDialogVisible.value = false;
}

// 掃描重複的 dateRules
async function scanDuplicateRules() {
  isDiagnosticsLoading.value = true;
  try {
    const result = await findDuplicateDateRules();
    diagnosticsResults.value = result;
  } catch (error) {
    console.error('掃描失敗:', error);
    diagnosticsResults.value = {
      status: 'error',
      message: `掃描失敗: ${error.message}`
    };
  } finally {
    isDiagnosticsLoading.value = false;
  }
}

// [批次預覽] 名額計算範圍說明（與後端 saveBooking 邏輯一致）
const previewQuotaScope = computed(() => {
  if (!batchToPreview.value) return { mode: 'shared', types: [], label: '' };
  const item = batchToPreview.value;
  const mode = item.quotaMode || 'shared';
  if (mode === 'isolated') {
    return { mode, types: [], label: `獨立名額：僅計算本批次（${item.batchCode}）的預約` };
  }
  // shared：依專案層級 bookingCapacityGroups 找出共用名額的項目群組
  const groups = projectSettings.value.bookingCapacityGroups || [];
  let types = [item.bookingType];
  for (const group of groups) {
    if (group && Array.isArray(group.types) && group.types.includes(item.bookingType)) {
      types = group.types;
      break;
    }
  }
  const label = types.length > 1
    ? `共用名額：「${types.join('」+「')}」同時段合併計算`
    : `共用名額：計算「${item.bookingType}」全部批次的預約`;
  return { mode, types, label };
});

// [批次預覽] 方式 → 子項目對照（依預覽批次的預約項目，勿與編輯中的 editedBatch 混用）
const previewMethodSubOptionsMap = computed(() => {
  if (!batchToPreview.value) return {};
  const selectedType = batchToPreview.value.bookingType;
  if (!selectedType || !projectSettings.value.bookingMenu?.length) return {};
  const item = projectSettings.value.bookingMenu.find(i => i.title === selectedType && !i.deleted);
  if (!item?.methods) return {};
  const map = {};
  item.methods.filter(m => !m.deleted).forEach(m => {
    map[m.title] = (m.subOptions && Array.isArray(m.subOptions)) ? m.subOptions : [];
  });
  return map;
});

// 使用預覽批次的設定，避免顯示其他編輯中批次的未儲存名額。
const previewSubOptionTotalQuotas = computed(() => {
  const limits = batchToPreview.value?.subOptionTotalLimits || [];
  return Object.entries(previewMethodSubOptionsMap.value).flatMap(([method, subOptions]) =>
    subOptions.map(subOption => ({
      method,
      subOption,
      limit: limits.find(q => q.method === method && q.subOption === subOption)?.limit ?? null,
    }))
  );
});

// [批次預覽] 全批次總覽統計
const previewSummary = computed(() => {
  let totalCapacity = 0, totalBooked = 0, slotCount = 0, fullSlots = 0, dayCount = 0;
  for (const date in previewData.value) {
    const slots = previewData.value[date];
    if (slots.length > 0) dayCount++;
    slots.forEach(slot => {
      slotCount++;
      totalCapacity += slot.capacity || 0;
      totalBooked += slot.booked || 0;
      if ((slot.capacity || 0) > 0 && (slot.booked || 0) >= slot.capacity) fullSlots++;
    });
  }
  return {
    totalCapacity,
    totalBooked,
    totalRemaining: Math.max(totalCapacity - totalBooked, 0),
    slotCount,
    fullSlots,
    dayCount
  };
});

async function openPreviewDialog(item) {
  resetPreviewFilters();
  previewExpandedDates.value = [];
  previewExpandedSlots.value = [];
  previewData.value = {};
  batchToPreview.value = item;
  isPreviewDialogVisible.value = true;
  isPreviewLoading.value = true;
  try {
    // 並行讀取：批次規則 + 建案所有「預約中」的預約
    const [dailyRules, activeAppointments] = await Promise.all([
      fetchRulesForBatch(item.id),
      fetchActiveAppointmentsForPreview(projectId.value)
    ]);

    // Ensure data structure is consistent
    for (const date in dailyRules) {
      const slots = dailyRules[date].slots;
      for (const time in slots) {
        if (typeof slots[time] === 'number') {
          slots[time] = { capacity: slots[time], methods: [] };
        }
      }
    }

    // 依名額模式篩選出「會佔用本批次名額」的預約（與後端 saveBooking 檢查一致）
    const scope = previewQuotaScope.value;
    const relevantAppointments = activeAppointments.filter(appt => {
      if (scope.mode === 'isolated') {
        return appt.batchCode === item.batchCode;
      }
      return scope.types.includes(appt.bookingType);
    });

    // 建立 日期 → 時段 → 已約統計 對照表
    const bookedMap = {};
    relevantAppointments.forEach(appt => {
      if (!appt.date || !appt.timeSlot) return;
      if (!bookedMap[appt.date]) bookedMap[appt.date] = {};
      if (!bookedMap[appt.date][appt.timeSlot]) {
        bookedMap[appt.date][appt.timeSlot] = { total: 0, byMethod: {}, bySubOption: {} };
      }
      const entry = bookedMap[appt.date][appt.timeSlot];
      entry.total++;
      if (appt.method) entry.byMethod[appt.method] = (entry.byMethod[appt.method] || 0) + 1;
      if (appt.subOption) entry.bySubOption[appt.subOption] = (entry.bySubOption[appt.subOption] || 0) + 1;
    });

    const formattedData = {};
    if (item.bookingStart && item.bookingEnd) {
      const intervalDates = eachDayOfInterval({
        start: parseISO(item.bookingStart),
        end: parseISO(item.bookingEnd)
      });

      for (const dateObj of intervalDates) {
        const dateKey = formatDate(dateObj);
        const ruleForDay = dailyRules[dateKey];
        const slotsData = [];
        if (ruleForDay && ruleForDay.slots) {
          for (const time of Object.keys(ruleForDay.slots).sort()) {
            const slotInfo = ruleForDay.slots[time];
            const bookedInfo = bookedMap[dateKey]?.[time] || { total: 0, byMethod: {}, bySubOption: {} };
            const capacity = slotInfo.capacity || 0;
            slotsData.push({
              time: time,
              capacity: capacity,
              maxCapacity: slotInfo.maxCapacity || null,
              methods: slotInfo.methods || [],
              methodLimits: slotInfo.methodLimits || {},
              subOptionLimits: slotInfo.subOptionLimits || {},
              booked: bookedInfo.total,
              bookedByMethod: bookedInfo.byMethod,
              bookedBySubOption: bookedInfo.bySubOption,
              remaining: Math.max(capacity - bookedInfo.total, 0)
            });
          }
        }
        formattedData[dateKey] = slotsData;
      }
    }
    previewData.value = formattedData;
    previewExpandedDates.value = Object.keys(formattedData).filter(date => formattedData[date].length).slice(0, 1);
  } catch (error) {
    showSnackbar(`讀取預覽資料失敗: ${error.message}`, 'error');
  } finally {
    isPreviewLoading.value = false;
  }
}

// 取得方式的名額資訊：已約數 / 上限 / 是否額滿
// 上限規則：有子項目 → 子項目名額加總；否則用方式名額；皆無 → 無限制（額滿與否看時段總名額）
function getMethodQuotaInfo(slot, method) {
  const subOpts = previewMethodSubOptionsMap.value?.[method] || [];
  const booked = slot.bookedByMethod?.[method] || 0;
  let limit = null;

  if (subOpts.length > 0) {
    let total = 0;
    subOpts.forEach(subOpt => {
      total += Number(slot.subOptionLimits?.[subOpt]) || 0;
    });
    if (total > 0) limit = total;
  } else {
    const l = slot.methodLimits?.[method];
    if (l) limit = Number(l);
  }

  const full = limit !== null
    ? booked >= limit
    : (slot.capacity > 0 && slot.remaining <= 0);
  return { booked, limit, full };
}

// 取得方式的名額顯示文字
function getMethodLimitDisplay(slot, method) {
  const { booked, limit, full } = getMethodQuotaInfo(slot, method);
  if (full) return `已約 ${booked} 額滿`;
  if (limit !== null) return `已約 ${booked}/${limit}`;
  return `已約 ${booked}·無限制`;
}

// 方式是否額滿（供 chip 顏色判斷）
function isMethodFull(slot, method) {
  return slot.methods.includes(method) && getMethodQuotaInfo(slot, method).full;
}

// 子項目名額顯示文字：已約 / 上限
function getSubOptionQuotaDisplay(slot, subOpt) {
  const booked = slot.bookedBySubOption?.[subOpt] || 0;
  const limit = slot.subOptionLimits?.[subOpt];
  if (limit === undefined) return `${subOpt}：已約 ${booked}·無限制`;
  if (Number(limit) <= 0) return `${subOpt}：未開放`;
  const remaining = Number(limit) - booked;
  if (remaining <= 0) return `${subOpt}：已約 ${booked} 額滿`;
  return `${subOpt}：已約 ${booked}/${limit}·剩 ${remaining}`;
}

// 子項目 chip 顏色：未開放灰、額滿紅、其餘藍、無限制橘
function getSubOptionQuotaColor(slot, subOpt) {
  const limit = slot.subOptionLimits?.[subOpt];
  if (limit === undefined) return 'orange';
  if (Number(limit) <= 0) return 'grey';
  const booked = slot.bookedBySubOption?.[subOpt] || 0;
  const remaining = Number(limit) - booked;
  if (remaining <= 0) return 'red';
  return 'blue';
}

// 子項目是否額滿（額滿時 chip 改紅底白字）
function isSubOptionFull(slot, subOpt) {
  const limit = slot.subOptionLimits?.[subOpt];
  if (limit === undefined || Number(limit) <= 0) return false;
  return (slot.bookedBySubOption?.[subOpt] || 0) >= Number(limit);
}

// 時段剩餘名額的顏色：額滿紅、剩 1-2 名橘、其餘綠
function getSlotRemainingColor(slot) {
  if (slot.capacity <= 0) return 'grey';
  if (slot.remaining <= 0) return 'red';
  if (slot.remaining <= 2) return 'orange';
  return 'teal';
}

// 單日已約/名額統計（供預覽的日期標題列使用）
function getDayStats(dayData) {
  let capacity = 0, booked = 0;
  dayData.forEach(slot => {
    capacity += slot.capacity || 0;
    booked += slot.booked || 0;
  });
  return { capacity, booked, remaining: Math.max(capacity - booked, 0) };
}

// 驗證時段名額配置（名額必須 ≤ 時段總名額上限）
function validateSlotCapacities() {
  for (const dateKey in editedBatch.value.dailyRules) {
    const slots = editedBatch.value.dailyRules[dateKey].slots || {};
    for (const slotTime in slots) {
      const slotData = slots[slotTime];
      const capacity = slotData.capacity || 0;
      const maxCapacity = slotData.maxCapacity ? Number(slotData.maxCapacity) : null;

      // 如果設定了時段總名額上限，則名額必須 ≤ 上限
      if (maxCapacity !== null && capacity > maxCapacity) {
        showSnackbar(
          `時段 ${slotTime} 的名額(${capacity})不能超過時段總名額上限(${maxCapacity})，請調整。`,
          'error'
        );
        return false;
      }
    }
  }
  return true;
}

// --- Save & Delete Process ---
async function initiateSaveProcess() {
  const { valid } = await batchForm.value.validate();
  if (!valid) return;

  // 驗證名額配置
  if (!validateSlotCapacities()) {
    return;
  }

  // 共用名額且為「跨不同預約項目」時：必須至少勾選一個要共用名額的項目
  // （「相同預約項目分批」情境後端依 bookingType 自動共用，免設定）
  if (editedBatch.value.quotaMode === 'shared' && editedBatch.value.sharedScope === 'crossItem') {
    if (!Array.isArray(sharedWithSelection.value) || sharedWithSelection.value.length === 0) {
      showSnackbar(
        `已選「不同預約項目」共用：請至少選一個要與本批次「${currentBatchTypeLabel.value}」共用名額的預約項目後才能儲存。`,
        'error'
      );
      return;
    }
  }

  // 有方式／子選項沒有名額時先確認（還沒選日期時交給下面的日期檢查）
  if (selectedDaysForEditing.value.length > 0) {
    const issues = editedBatchQuotaIssues();
    if (issues.length) {
      const label = `${currentBatchTypeLabel.value}（${editedBatch.value.batchCode ?? ''}）`;
      if (!(await confirmQuotaAlert('save', label, issues))) return;
    }
  }

  isSaving.value = true;
  await checkConflictsAndShowDialog();
  isSaving.value = false;
}

//  在 BookingRuleManager.vue 中，用這個新版本取代舊的函式
async function checkConflictsAndShowDialog() {
  //  [關鍵修改] 直接使用 datepicker 中選定的日期作為要處理的列表
  const datesToCheck = selectedDaysForEditing.value.map(d => formatDate(d));

  if (datesToCheck.length === 0) {
    showSnackbar('您尚未在日曆中選擇任何要設定的日期', 'warning');
    isSaving.value = false;
    return;
  }

  const currentBatchId = editedBatch.value.id || null;
  const conflictResult = await checkDateConflicts(projectId.value, datesToCheck, currentBatchId);

  //  [修正] 將排序程式碼加回來
  conflictResult.conflictingDates.sort((a, b) => a.date.localeCompare(b.date));


  conflictData.value = conflictResult;
  Object.keys(dateResolutions).forEach(key => delete dateResolutions[key]);

  conflictResult.conflictingDates.forEach(d => {
    dateResolutions[d.date] = {
      mode: 'link',
      targetRuleId: d.existingRule.ruleId
    };
  });

  // 對於無衝突的日期，需要檢查是否屬於當前批次
  // 如果已屬於當前批次 → update_shared（更新現有規則）
  // 如果是新日期 → create_shared（創建新規則）

  // 只有在編輯現有批次時才進行檢查
  if (!editedBatch.value.id) {
    // 新增批次，所有非衝突日期都是新規則
    conflictResult.nonConflictingDates.forEach(date => {
      dateResolutions[date] = {
        mode: 'create_shared'
      };
    });
  } else {
    // 編輯現有批次，需要檢查哪些日期已屬於該批次
    // editedBatch.value.dailyRules 包含已加載的規則，其中有 ruleId
    const currentBatchRules = editedBatch.value.dailyRules || {};

    for (const date of conflictResult.nonConflictingDates) {
      const existingRule = currentBatchRules[date];
      if (existingRule && existingRule.ruleId) {
        // 日期已屬於當前批次，應更新現有規則
        dateResolutions[date] = {
          mode: 'update_shared',
          targetRuleId: existingRule.ruleId
        };
      } else {
        // 日期是新的，創建新規則
        dateResolutions[date] = {
          mode: 'create_shared'
        };
      }
    }
  }

  if (conflictData.value.conflictingDates.length > 0) {
    isConflictDialogVisible.value = true;
  } else {
    await executeSave();
  }
}

//  在 BookingRuleManager.vue 中，用這個新版本取代舊的函式
async function executeSave() {
  isSaving.value = true;

  //  [關鍵修改] 再次根據 selectedDaysForEditing 過濾，確保只提交勾選日期的資料
  const selectedDateKeys = selectedDaysForEditing.value.map(d => formatDate(d));

  const filteredDailyRules = {};
  const filteredResolutions = {};

  selectedDateKeys.forEach(dateKey => {
    // ✓【修復】不論 dailyRules 是否存在，都要包含在內（即使為空也要發送給後端處理）
    // 後端會根據 resolutions 決定如何處理
    if (editedBatch.value.dailyRules[dateKey]) {
      filteredDailyRules[dateKey] = editedBatch.value.dailyRules[dateKey];
    } else if (dateResolutions[dateKey]) {
      // ✓【新增】即使 dailyRules 不存在，也要為有 resolution 的日期創建空規則
      filteredDailyRules[dateKey] = { slots: {} };
    }
    if (dateResolutions[dateKey]) {
      filteredResolutions[dateKey] = dateResolutions[dateKey];
    }
  });

  // ✓【防呆第二層】保存前清理：移除所有名額為 0 的方式勾選
  const cleanedRules = {};
  for (const dateKey in filteredDailyRules) {
    const dayRules = JSON.parse(JSON.stringify(filteredDailyRules[dateKey]));
    const slots = dayRules.slots || {};

    for (const slotKey in slots) {
      const slotData = slots[slotKey];
      if (slotData.methods && slotData.methodLimits) {
        // 移除所有名額為 0 的方式
        slotData.methods = slotData.methods.filter(method => {
          const limit = slotData.methodLimits[method];
          if (limit === 0) {
            delete slotData.methodLimits[method];
            return false; // 移除此方式
          }
          return true;
        });
      }
    }
    cleanedRules[dateKey] = dayRules;
  }
  Object.assign(filteredDailyRules, cleanedRules);

  const dataToSave = JSON.parse(JSON.stringify(editedBatch.value));

  // 將 applicationStart/End 從字串 'YYYY-MM-DDTHH:mm' 轉換為 JS Date 物件
  if (dataToSave.applicationStart && typeof dataToSave.applicationStart === 'string') {
    dataToSave.applicationStart = new Date(dataToSave.applicationStart);
  }
  if (dataToSave.applicationEnd && typeof dataToSave.applicationEnd === 'string') {
    dataToSave.applicationEnd = new Date(dataToSave.applicationEnd);
  }

  const finalPayload = {
    batchData: {
      ...dataToSave, // 使用轉換過後的 dataToSave
      dailyRules: filteredDailyRules
    },
    resolutions: filteredResolutions
  };

  if (finalPayload.batchData.bookingType === '其他') {
    finalPayload.batchData.bookingType = customBookingType.value;
  }
  finalPayload.batchData.projectId = projectId.value;
  finalPayload.batchData.projectName = projectName.value;

  try {
    // Firebase SDK 會自動將 Date 物件轉換為 Timestamp 存入資料庫
    const res = await saveBatchWithRules(finalPayload);
    if (res.status !== 'success') throw new Error(res.message);

    // 共用名額：把使用者的勾選換算回專案層級 bookingCapacityGroups（後端不變，僅在內容真的有變時才寫入）
    if (editedBatch.value.quotaMode === 'shared') {
      const newGroups = buildCapacityGroupsForSave();
      const oldGroups = projectSettings.value.bookingCapacityGroups || [];
      if (JSON.stringify(newGroups) !== JSON.stringify(oldGroups)) {
        const capRes = await updateProjectSettings(projectId.value, {
          bookingCapacityGroups: newGroups
        });
        if (capRes.status !== 'success') {
          throw new Error(capRes.message || '名額共用設定儲存失敗');
        }
        projectSettings.value.bookingCapacityGroups = newGroups; // 同步記憶體，讓專案設定頁一致
      }
    }

    showSnackbar('儲存成功！');
    isConflictDialogVisible.value = false;
    isBatchDialogVisible.value = false;
    const savedBookingType = currentBatchTypeRaw.value;

    await loadDataForProject();
    // 批次儲存成功後，若所屬項目沒有預約方式則提醒（重新載入時若已跳出列表提醒則不覆蓋）
    if (!noMethodDialog.show) showNoMethodDialog([savedBookingType]);
  } catch (error) {
    showSnackbar(`儲存失敗: ${error.message || '未知錯誤'}`, 'error');
  } finally {
    isSaving.value = false;
  }
}

async function handleConfirmDelete() {
  if (!batchToDelete.value) return;
  isDeleting.value = true;
  try {
    const res = await deleteBookingBatch(batchToDelete.value.id);
    if (res.status !== 'success') throw new Error(res.message);

    const index = bookingBatches.value.findIndex(b => b.id === batchToDelete.value.id);
    if (index > -1) bookingBatches.value.splice(index, 1);

    showSnackbar('批次已成功刪除');
    closeDeleteDialog();
  } catch (error) {
    showSnackbar(`刪除失敗: ${error.message}`, 'error');
  } finally {
    isDeleting.value = false;
  }
}

// --- Daily Rule Editor Functions ---
const currentDaySlots = computed({
  get() {
    if (selectedDaysForEditing.value.length === 0) return [];
    const firstDateKey = formatDate(selectedDaysForEditing.value[0]);
    const slots = editedBatch.value.dailyRules[firstDateKey]?.slots || {};
    return Object.keys(slots);
  },
  set(newSlots) {
    if (selectedDaysForEditing.value.length === 0) return;

    selectedDaysForEditing.value.forEach(day => {
      const dateKey = formatDate(day);
      if (!editedBatch.value.dailyRules[dateKey]) {
        editedBatch.value.dailyRules[dateKey] = { slots: {} };
      }

      const oldSlotsData = editedBatch.value.dailyRules[dateKey].slots;
      const newSlotsData = {};

      newSlots.forEach(slot => {
        newSlotsData[slot] = oldSlotsData[slot] || { capacity: 1, methods: [] };
      });
      editedBatch.value.dailyRules[dateKey].slots = newSlotsData;
    });
  }
});

const sortedCurrentDaySlots = computed(() => [...currentDaySlots.value].sort());

function getCapacityForSlot(slot) {
  if (selectedDaysForEditing.value.length === 0) return 0;
  const firstDateKey = formatDate(selectedDaysForEditing.value[0]);
  return editedBatch.value.dailyRules[firstDateKey]?.slots?.[slot]?.capacity || 0;
}

function setCapacityForSlot(slot, capacity) {
  const cap = Number(capacity) || 0;

  // ✓【驗證】時段總名額不能小於所有方式名額的總和
  const assignedCapacity = getAssignedCapacityForSlot(slot);
  if (cap > 0 && cap < assignedCapacity) {
    showSnackbar(
      `時段總名額(${cap})不能小於所有方式名額的總和(${assignedCapacity})，請調整。`,
      'error'
    );
    return;
  }

  selectedDaysForEditing.value.forEach(day => {
    const slots = editedBatch.value.dailyRules[formatDate(day)]?.slots;
    if (slots && slots[slot]) slots[slot].capacity = cap;
  });
}

// 新增：自動計算並更新時段總名額（依據各方式/子選項名額加總）
function recalcCapacityForSlot(dateKey, slotTime) {
  const daySlot = editedBatch.value.dailyRules[dateKey]?.slots?.[slotTime];
  if (!daySlot) return;

  let total = 0;
  let hasAnyLimit = false;  // 追蹤是否至少有一個限額被填寫
  const methods = daySlot.methods || [];

  methods.forEach(method => {
    const subOpts = batchMethodSubOptionsMap.value[method] || [];
    if (subOpts.length > 0) {
      // 有子選項的方式：加總所有子選項名額
      subOpts.forEach(sub => {
        const subVal = Number(daySlot.subOptionLimits?.[sub]) || 0;
        if (subVal > 0) hasAnyLimit = true;
        total += subVal;
      });
    } else {
      // 無子選項的方式：直接加上方式名額
      const methodVal = Number(daySlot.methodLimits?.[method]) || 0;
      if (methodVal > 0) hasAnyLimit = true;
      total += methodVal;
    }
  });

  // 只有當至少有一個方式/子選項有填寫限額時，才更新總名額
  // 否則保持原有的全局 capacity，讓使用者手動設定
  if (hasAnyLimit) {
    daySlot.capacity = total;
  }
}

// 讀取時段總名額上限
function getMaxCapacityForSlot(slot) {
  if (selectedDaysForEditing.value.length === 0) return '';
  const firstDateKey = formatDate(selectedDaysForEditing.value[0]);
  const val = editedBatch.value.dailyRules[firstDateKey]?.slots?.[slot]?.maxCapacity;
  return (val === null || val === undefined) ? '' : val;
}

// 設定時段總名額上限
function setMaxCapacityForSlot(slot, value) {
  const valStr = String(value).trim();
  selectedDaysForEditing.value.forEach(day => {
    const dateKey = formatDate(day);
    const daySlot = editedBatch.value.dailyRules[dateKey]?.slots?.[slot];
    if (daySlot) {
      daySlot.maxCapacity = (valStr === '') ? null : (Number(valStr) || 0);
    }
  });
}

// 計算有填寫名額（非空白非0）的方式合計（不含共用的方式）
function getAssignedCapacityForSlot(slot) {
  if (selectedDaysForEditing.value.length === 0) return 0;
  const firstDateKey = formatDate(selectedDaysForEditing.value[0]);
  const daySlot = editedBatch.value.dailyRules[firstDateKey]?.slots?.[slot];
  if (!daySlot) return 0;
  let total = 0;
  const methods = daySlot.methods || [];
  methods.forEach(method => {
    const subOpts = batchMethodSubOptionsMap.value[method] || [];
    if (subOpts.length > 0) {
      subOpts.forEach(sub => {
        const v = Number(daySlot.subOptionLimits?.[sub]) || 0;
        total += v;
      });
    } else {
      const v = Number(daySlot.methodLimits?.[method]) || 0;
      total += v;
    }
  });
  return total;
}

// 是否超出總名額上限
function isSlotOverMaxCapacity(slot) {
  const max = getMaxCapacityForSlot(slot);
  if (max === '' || max === null) return false;
  return getAssignedCapacityForSlot(slot) > Number(max);
}

// 讀取特定時段特定方式的名額
function getMethodLimitForSlot(slot, method) {
  if (selectedDaysForEditing.value.length === 0) return '';
  const firstDateKey = formatDate(selectedDaysForEditing.value[0]);
  return editedBatch.value.dailyRules[firstDateKey]?.slots?.[slot]?.methodLimits?.[method] ?? '';
}

// 設定特定時段特定方式的名額
function setMethodLimitForSlot(slot, method, value) {
  const valStr = String(value).trim();
  const numValue = Number(valStr) || 0;

  selectedDaysForEditing.value.forEach(day => {
    const dateKey = formatDate(day);
    const daySlot = editedBatch.value.dailyRules[dateKey]?.slots?.[slot];
    if (daySlot) {
      if (!daySlot.methodLimits) daySlot.methodLimits = {};
      if (valStr === '') {
        delete daySlot.methodLimits[method];
      } else {
        daySlot.methodLimits[method] = numValue;
      }

      // ✓【防呆】如果該方式名額設為 0，自動取消勾選
      if (numValue === 0 && daySlot.methods?.includes(method)) {
        daySlot.methods = daySlot.methods.filter(m => m !== method);
        showSnackbar(`已自動取消「${method}」的勾選（名額為 0）`, 'info');
      }

      // 修改後自動重算該時段的總名額
      recalcCapacityForSlot(dateKey, slot);
    }
  });
}

// 新增：讀取特定時段的子選項名額
function getSubOptionCapacityForSlot(slot, subOption) {
  if (selectedDaysForEditing.value.length === 0) return '';
  const firstDateKey = formatDate(selectedDaysForEditing.value[0]);
  return editedBatch.value.dailyRules[firstDateKey]?.slots?.[slot]?.subOptionLimits?.[subOption] ?? '';
}

// 新增：設定特定時段的子選項名額
function setSubOptionCapacityForSlot(slot, subOption, capacity) {
  const capStr = String(capacity).trim();
  selectedDaysForEditing.value.forEach(day => {
    const dateKey = formatDate(day);
    const daySlot = editedBatch.value.dailyRules[dateKey]?.slots?.[slot];
    if (daySlot) {
      if (!daySlot.subOptionLimits) {
        daySlot.subOptionLimits = {};
      }
      if (capStr === '') {
        delete daySlot.subOptionLimits[subOption];
      } else {
        daySlot.subOptionLimits[subOption] = Number(capStr) || 0;
      }
      // 修改後自動重算該時段的總名額
      recalcCapacityForSlot(dateKey, slot);
    }
  });
}

// 快速新增時段：將 pendingNewSlots 套用到所有已選日期
// 說明：新增時段時不預設各方式的名額，讓使用者自行決定是否使用【各方式獨立名額】
// - 如果不輸入各方式名額 → 多個方式共用時段總名額
// - 如果輸入某些方式的名額 → 該時段的名額自動計算為各方式名額之和
function applyPendingSlots() {
  if (!pendingNewSlots.value.length || !selectedDaysForEditing.value.length) return;

  // 使用預設名額，如果未輸入則預設為 1
  const initialCapacity = Number(pendingNewCapacity.value) || 1;

  selectedDaysForEditing.value.forEach(day => {
    const dateKey = formatDate(day);
    if (!editedBatch.value.dailyRules[dateKey]) {
      editedBatch.value.dailyRules[dateKey] = { slots: {} };
    }
    const daySlots = { ...editedBatch.value.dailyRules[dateKey].slots };
    pendingNewSlots.value.forEach(slot => {
      if (!daySlots[slot]) {
        // 新增時段時，methodLimits 保持為空對象
        // 使用者可以選擇填寫各方式名額，或保持空白表示共用時段總名額
        daySlots[slot] = {
          capacity: initialCapacity,  // ✅ 使用預設名額，使用者在上方欄位輸入
          methods: [...pendingNewMethods.value],
          methodLimits: {}  // 空對象，表示尚未設定各方式獨立名額
        };
      }
    });
    editedBatch.value.dailyRules[dateKey].slots = daySlots;
  });
  editedBatch.value.dailyRules = { ...editedBatch.value.dailyRules };
  pendingNewSlots.value = [];
  pendingNewCapacity.value = '';  // ✅ 清空預設名額欄位
}

// 刪除單一時段（從所有已選日期中移除）
function removeSlot(slot) {
  selectedDaysForEditing.value.forEach(day => {
    const dateKey = formatDate(day);
    const dayRule = editedBatch.value.dailyRules[dateKey];
    if (dayRule?.slots?.[slot] !== undefined) {
      const newSlots = { ...dayRule.slots };
      delete newSlots[slot];
      dayRule.slots = newSlots;
    }
  });
  editedBatch.value.dailyRules = { ...editedBatch.value.dailyRules };
}

// ───────────────────── 依方式設定模式 ─────────────────────

// 方式/子項目扁平清單（用於 Radio 選擇）
const methodModeTargets = computed(() => {
  const methods = availableBatchMethods.value || [];
  const subMap = batchMethodSubOptionsMap.value || {};
  const targets = [];
  methods.forEach(method => {
    const subs = subMap[method] || [];
    if (subs.length === 0) {
      targets.push({
        type: 'method',
        method,
        subOption: null,
        label: method,
        key: `m:${method}`
      });
    } else {
      subs.forEach(sub => {
        targets.push({
          type: 'subOption',
          method,
          subOption: sub,
          label: sub,
          parent: method,
          key: `s:${method}:${sub}`
        });
      });
    }
  });
  return targets;
});

// 目前選中的 target 物件清單（依使用者勾選順序回傳，過濾掉不存在的 key）
const methodModeSelectedTargets = computed(() => {
  const map = new Map(methodModeTargets.value.map(t => [t.key, t]));
  return (methodModeTargetKeys.value || [])
    .map(k => map.get(k))
    .filter(Boolean);
});

function methodModeSelectAll() {
  methodModeTargetKeys.value = methodModeTargets.value.map(t => t.key);
}
function methodModeClearSelection() {
  methodModeTargetKeys.value = [];
}
function toggleMethodModeTarget(key) {
  const idx = methodModeTargetKeys.value.indexOf(key);
  if (idx === -1) methodModeTargetKeys.value = [...methodModeTargetKeys.value, key];
  else methodModeTargetKeys.value = methodModeTargetKeys.value.filter(k => k !== key);
}

// 所選方式/子項目目前已覆蓋的日期×時段清單（合併多個 target 的結果，每筆以 target 標示）
const methodModeCoverage = computed(() => {
  const targets = methodModeSelectedTargets.value;
  if (!targets.length) return [];
  const rows = [];
  const dailyRules = editedBatch.value.dailyRules || {};

  // 名額顯示規則（與預覽口徑一致）：
  // - undefined / null / '' → 無限制（共用時段總名額），仍列出
  // - 數值 > 0 → 顯示數字
  // - 數值 === 0 → 明確未設定，不列出
  const classifyCap = (raw) => {
    if (raw === undefined || raw === null || raw === '') {
      return { show: true, display: '無限制', unlimited: true };
    }
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) return { show: false };
    return { show: true, display: n, unlimited: false };
  };

  const dateKeys = Object.keys(dailyRules).sort();
  dateKeys.forEach(dateKey => {
    const slots = dailyRules[dateKey]?.slots || {};
    const slotKeys = Object.keys(slots).sort();
    slotKeys.forEach(slot => {
      const daySlot = slots[slot];
      if (!daySlot) return;
      targets.forEach(target => {
        const parentEnabled = Array.isArray(daySlot.methods) && daySlot.methods.includes(target.method);
        if (target.type === 'subOption') {
          const info = classifyCap(daySlot.subOptionLimits?.[target.subOption]);
          if (!info.show) return;
          rows.push({
            target,
            dateKey,
            slot,
            capacity: info.display,
            unlimited: info.unlimited,
            totalCapacity: getSubOptionTotalLimit(target.method, target.subOption),
            slotCapacity: daySlot.capacity || 0,
            parentEnabled
          });
        } else {
          if (!parentEnabled) return;
          const info = classifyCap(daySlot.methodLimits?.[target.method]);
          if (!info.show) return;
          rows.push({
            target,
            dateKey,
            slot,
            capacity: info.display,
            unlimited: info.unlimited,
            slotCapacity: daySlot.capacity || 0,
            parentEnabled: true
          });
        }
      });
    });
  });
  return rows;
});

// 套用：將所有選中的方式/子項目以相同名額寫入指定日期×時段（合併；不覆蓋既有 slot 的總名額）
function applyByMethod() {
  const targets = methodModeSelectedTargets.value;
  if (!targets.length) {
    showSnackbar('請先選擇至少一個方式或子項目', 'warning');
    return;
  }
  const dates = methodModeDates.value || [];
  const slots = (methodModeSlots.value || []).filter(s => /^([01]\d|2[0-3]):([0-5]\d)$/.test(s));
  if (dates.length === 0) {
    showSnackbar('請選擇至少一個日期', 'warning');
    return;
  }
  if (slots.length === 0) {
    showSnackbar('請輸入至少一個時段（格式 HH:MM）', 'warning');
    return;
  }

  const isUnlimited = methodModeUnlimited.value === true;
  const methodCapStr = String(methodModeCapacity.value).trim();
  const methodCap = methodCapStr === '' ? 0 : (Number(methodCapStr) || 0);
  if (!isUnlimited && methodCap <= 0) {
    showSnackbar('請輸入有效名額（需大於 0），或勾選「無限制」', 'warning');
    return;
  }
  const slotTotalStr = String(methodModeSlotTotalCapacity.value).trim();
  const slotTotalCap = slotTotalStr === '' ? null : (Number(slotTotalStr) || 0);

  // 依父方式分組：以便一次把「未被任何選中項目覆蓋的兄弟子項目」補 0
  // selectedSubsByParent[method] = Set<subOption>（此次套用涵蓋的子項目名稱）
  const selectedSubsByParent = {};
  // parentsWithoutSubSelection = 直接選中父方式（無子項目分支）的方式名稱
  const parentsWithoutSubSelection = new Set();
  targets.forEach(t => {
    if (t.type === 'subOption') {
      if (!selectedSubsByParent[t.method]) selectedSubsByParent[t.method] = new Set();
      selectedSubsByParent[t.method].add(t.subOption);
    } else {
      parentsWithoutSubSelection.add(t.method);
    }
  });

  let createdSlotCount = 0;
  let mergedSlotCount = 0;

  dates.forEach(d => {
    const dateKey = formatDate(d);
    if (!editedBatch.value.dailyRules[dateKey]) {
      editedBatch.value.dailyRules[dateKey] = { slots: {} };
    }
    const daySlots = editedBatch.value.dailyRules[dateKey].slots;

    slots.forEach(slot => {
      const isNew = !daySlots[slot];
      if (isNew) {
        const initialCap = (slotTotalCap !== null && slotTotalCap > 0)
          ? slotTotalCap
          : (methodCap > 0 ? methodCap : 1);
        daySlots[slot] = {
          capacity: initialCap,
          methods: [],
          methodLimits: {},
          subOptionLimits: {}
        };
        createdSlotCount++;
      } else {
        mergedSlotCount++;
      }

      const daySlot = daySlots[slot];
      if (!daySlot.methods) daySlot.methods = [];
      if (!daySlot.methodLimits) daySlot.methodLimits = {};
      if (!daySlot.subOptionLimits) daySlot.subOptionLimits = {};

      targets.forEach(target => {
        if (!daySlot.methods.includes(target.method)) {
          daySlot.methods.push(target.method);
        }
        if (target.type === 'subOption') {
          if (isUnlimited) {
            delete daySlot.subOptionLimits[target.subOption];
          } else {
            daySlot.subOptionLimits[target.subOption] = methodCap;
          }
        } else {
          if (isUnlimited) {
            delete daySlot.methodLimits[target.method];
          } else {
            daySlot.methodLimits[target.method] = methodCap;
          }
        }
      });

      // ✓【修復】同父方式下，未被勾選的兄弟子項目若尚未設定，補上明確的 0
      // 否則下游會把 undefined 解讀為「共用 / 無限」，導致使用者沒設定的子項目被誤當成可預約
      Object.entries(selectedSubsByParent).forEach(([parentMethod, selectedSet]) => {
        const siblingSubs = batchMethodSubOptionsMap.value[parentMethod] || [];
        siblingSubs.forEach(sib => {
          if (!selectedSet.has(sib) && daySlot.subOptionLimits[sib] === undefined) {
            daySlot.subOptionLimits[sib] = 0;
          }
        });
      });

      recalcCapacityForSlot(dateKey, slot);
    });
  });

  editedBatch.value.dailyRules = { ...editedBatch.value.dailyRules };

  // ✓【修復】將新套用的日期併入 selectedDaysForEditing，executeSave 會根據此陣列過濾 dailyRules
  const existingKeys = new Set(selectedDaysForEditing.value.map(d => formatDate(d)));
  const mergedDays = [...selectedDaysForEditing.value];
  dates.forEach(d => {
    const k = formatDate(d);
    if (!existingKeys.has(k)) {
      mergedDays.push(d);
      existingKeys.add(k);
    }
  });
  if (mergedDays.length !== selectedDaysForEditing.value.length) {
    selectedDaysForEditing.value = mergedDays;
  }

  showSnackbar(
    `已套用 ${targets.length} 個項目至 ${dates.length} 個日期 × ${slots.length} 個時段（新增 ${createdSlotCount}，合併 ${mergedSlotCount}）`,
    'success'
  );

  // 保留 targets 與日期選擇，僅清空時段與名額，方便連續設定
  methodModeSlots.value = [];
  methodModeCapacity.value = '';
  methodModeUnlimited.value = false;
  methodModeSlotTotalCapacity.value = '';
}

// 從單一日期×時段移除指定的方式/子項目（target 由呼叫端傳入，對應覆蓋列表中的該筆）
function removeMethodFromSlotCoverage(dateKey, slot, target) {
  if (!target) return;
  const daySlot = editedBatch.value.dailyRules[dateKey]?.slots?.[slot];
  if (!daySlot) return;

  if (target.type === 'subOption') {
    // ✓【修復】不能 delete — 原本就是 undefined（無限制）時 delete 是 no-op
    //   要明確寫入 0，表示「此子項目於該時段不可用」，classifyCap 才會把它過濾掉
    if (!daySlot.subOptionLimits) daySlot.subOptionLimits = {};
    daySlot.subOptionLimits[target.subOption] = 0;
  } else {
    if (Array.isArray(daySlot.methods)) {
      daySlot.methods = daySlot.methods.filter(m => m !== target.method);
    }
    if (daySlot.methodLimits) {
      delete daySlot.methodLimits[target.method];
    }
  }

  recalcCapacityForSlot(dateKey, slot);
  editedBatch.value.dailyRules = { ...editedBatch.value.dailyRules };

  // ✓【修復】將該日期併入 selectedDaysForEditing，否則儲存時會被過濾掉導致變更未寫入
  const existingKeys = new Set(selectedDaysForEditing.value.map(d => formatDate(d)));
  if (!existingKeys.has(dateKey)) {
    selectedDaysForEditing.value = [...selectedDaysForEditing.value, parseISO(dateKey)];
  }
}

// 將「目前設定」清單中所有筆從對應 slot 移除（依方式設定模式專用）
function clearAllMethodCoverage() {
  const rows = methodModeCoverage.value || [];
  if (rows.length === 0) return;

  const targetLabels = methodModeSelectedTargets.value
    .map(t => (t.type === 'subOption' ? `${t.parent} / ${t.subOption}` : t.method))
    .join('、');
  if (!confirm(`確定要清除目前已設定的 ${rows.length} 筆「${targetLabels}」覆蓋嗎？此動作將把這些方式/子項目從對應時段移除，僅在儲存批次後才生效。`)) return;

  // 取 snapshot，避免遍歷過程因 reactive 變動導致漏刪
  const snapshot = rows.map(r => ({ dateKey: r.dateKey, slot: r.slot, target: r.target }));
  snapshot.forEach(({ dateKey, slot, target }) => {
    removeMethodFromSlotCoverage(dateKey, slot, target);
  });
  showSnackbar(`已清除 ${snapshot.length} 筆覆蓋設定（仍需點選下方「儲存」才會寫入）`, 'info');
}

// 切換至依方式模式時，重置批次輸入狀態（保留 targetKey 以利連續操作）
function resetMethodModeInputs() {
  methodModeDates.value = [];
  methodModeSlots.value = [];
  methodModeCapacity.value = '';
  methodModeUnlimited.value = false;
  methodModeSlotTotalCapacity.value = '';
}

function isMethodSelectedForSlot(slot, method) {
  if (selectedDaysForEditing.value.length === 0) return false;
  const firstDateKey = formatDate(selectedDaysForEditing.value[0]);
  return editedBatch.value.dailyRules[firstDateKey]?.slots?.[slot]?.methods.includes(method) || false;
}

function getSelectedMethodsForSlot(slot) {
  if (selectedDaysForEditing.value.length === 0) return [];
  const firstDateKey = formatDate(selectedDaysForEditing.value[0]);
  return editedBatch.value.dailyRules[firstDateKey]?.slots?.[slot]?.methods || [];
}

function updateMethodsForSlot(slot, method, isSelected) {
  selectedDaysForEditing.value.forEach(day => {
    const dateKey = formatDate(day);
    const daySlot = editedBatch.value.dailyRules[dateKey]?.slots?.[slot];
    if (!daySlot || !daySlot.methods) return;

    const methods = daySlot.methods;
    const index = methods.indexOf(method);

    if (isSelected && index === -1) methods.push(method);
    else if (!isSelected && index > -1) methods.splice(index, 1);

    // 修改方式列表後自動重算該時段的總名額
    recalcCapacityForSlot(dateKey, slot);
  });
  editedBatch.value.dailyRules = { ...editedBatch.value.dailyRules };
}

const isDayConfigured = (day) => {
  const slots = editedBatch.value.dailyRules[formatDate(day)]?.slots;
  return slots && Object.keys(slots).length > 0;
}

function handleSelectAll(isChecked, slot) {
  selectedDaysForEditing.value.forEach(day => {
    const dateKey = formatDate(day);
    const daySlot = editedBatch.value.dailyRules[dateKey]?.slots?.[slot];
    //  將 allMethodOptions 改為 availableBatchMethods
    if (daySlot) {
      daySlot.methods = isChecked ? [...availableBatchMethods.value] : [];
      // 修改方式列表後自動重算該時段的總名額
      recalcCapacityForSlot(dateKey, slot);
    }
  });
  editedBatch.value.dailyRules = { ...editedBatch.value.dailyRules };
}

function getSelectAllState(slot) {
  if (selectedDaysForEditing.value.length === 0) return { checked: false, indeterminate: false };
  const firstDateKey = formatDate(selectedDaysForEditing.value[0]);
  const methodsArray = editedBatch.value.dailyRules[firstDateKey]?.slots?.[slot]?.methods;
  if (!methodsArray) return { checked: false, indeterminate: false };

  const selectedCount = methodsArray.length;
  //  將 allMethodOptions 改為 availableBatchMethods
  const totalCount = availableBatchMethods.value.length;

  return {
    checked: selectedCount === totalCount && totalCount > 0,
    indeterminate: selectedCount > 0 && selectedCount < totalCount,
  };
}

// --- DateTime Picker Functions ---
function saveApplicationStart() {
  if (tempDateStart.value && tempTimeStart.value) {
    editedBatch.value.applicationStart = `${formatDate(tempDateStart.value)}T${tempTimeStart.value}`;
  }
  menuAppStart.value = false;
}

function saveApplicationEnd() {
  if (tempDateEnd.value && tempTimeEnd.value) {
    editedBatch.value.applicationEnd = `${formatDate(tempDateEnd.value)}T${tempTimeEnd.value}`;
  }
  menuAppEnd.value = false;
}

function getBatchStatus(item) {
  // 手動開放／截止優先於預約開放區間
  if (item.openOverride === 'open') return { text: '開放中（手動）', color: 'green' };
  if (item.openOverride === 'closed') return { text: '已截止（手動）', color: 'red-darken-1' };
  if (!item.applicationStart || !item.applicationEnd) return { text: '時間未設定', color: 'grey-darken-2' };

  const now = new Date();

  // 使用與上面相同的轉換邏輯提取日期
  const parseBatchDate = (val) => {
    if (!val) return null;
    if (typeof val === 'object') {
      if (typeof val._seconds === 'number') return new Date(val._seconds * 1000);
      if (typeof val.seconds === 'number') return new Date(val.seconds * 1000);
    }
    const d = new Date(val);
    return isNaN(d.getTime()) ? null : d;
  };

  const start = parseBatchDate(item.applicationStart);
  const end = parseBatchDate(item.applicationEnd);

  // 驗證日期有效性
  if (!start || !end) {
    return { text: '時間格式錯誤', color: 'orange' };
  }

  if (now < start) return { text: '尚未開放', color: 'blue-grey' };
  if (now > end) return { text: '已截止', color: 'red-darken-1' };
  return { text: '開放中', color: 'green' };
}

//  [新增] 從 sharedBy 陣列中提取預約項目的函式
function extractBookingType(sharedByArray) {
  if (!sharedByArray || sharedByArray.length === 0) {
    return '';
  }
  // 假設格式為 "預約項目(批次代號)"，例如 "初驗(1)"
  const firstItem = sharedByArray[0];
  // 找到第一個 '(' 符號並取其前面的部分
  const separatorIndex = firstItem.indexOf('(');
  if (separatorIndex !== -1) {
    return firstItem.substring(0, separatorIndex);
  }
  return firstItem; // 如果沒有 '('，則返回整個字串
}



import { nextTick } from 'vue';

function addFaqItem() {
  const intro = projectSettings.value.pageSettingsByItem[selectedBookingItemForSetting.value].intro;
  if (!intro.faq) {
    intro.faq = [];
  }
  intro.faq.push({ q: '', a: '' });

  nextTick(() => {
    const panels = document.querySelectorAll('.faq-panel');
    if (panels.length > 0) {
      const lastPanel = panels[panels.length - 1];
      lastPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  });
}

function removeFaqItem(index) {
  projectSettings.value.pageSettingsByItem[selectedBookingItemForSetting.value].intro.faq.splice(index, 1);
}

// 清空所有自訂欄位標籤與 hint（沿用預設）
function resetAllFieldLabels() {
  projectSettings.value.fieldLabels = ensureFieldLabelsShape();
  showSnackbar('已清空所有自訂欄位標籤，記得按「儲存設定」', 'info');
}

// 計算某個欄位群組中已自訂（標籤或提示文字非空）的欄位數，供收合面板標題顯示
function customizedLabelCount(group) {
  const labels = projectSettings.value.fieldLabels || {};
  return group.fields.filter(f => {
    const fl = labels[f.key];
    return fl && ((fl.label && fl.label.trim()) || (fl.hint && fl.hint.trim()));
  }).length;
}


async function saveSettings() {
  if (!projectId.value) {
    showSnackbar("請先選擇一個建案！", 'error');
    return;
  }
  isSavingSettings.value = true;
  try {
    const result = await updateProjectSettings(projectId.value, projectSettings.value);
    if (result.status === 'success') {
      showSnackbar("設定儲存成功！", 'success');

    } else {
      throw new Error(result.message);
    }
  } catch (error) {
    showSnackbar(`儲存失敗: ${error.message}`, 'error');
  } finally {
    isSavingSettings.value = false;
  }
}


async function saveSheetSettings() {
  if (!projectId.value) return;

  isSavingSheetSettings.value = true;
  try {
    await updateProjectSheetSettings(
      projectId.value,
      projectSettings.value.googleSheetId,
      projectSettings.value.googleSheetTabName
    );
    showSnackbar("Google Sheet 設定已儲存", 'success');
  } catch (error) {
    showSnackbar(`儲存失敗: ${error.message}`, 'error');
  } finally {
    isSavingSheetSettings.value = false;
  }
}
// 👆👆👆 [新增結束] 👆👆👆

// 執行同步函式
async function handleExecuteSync() {
  if (!projectSettings.value.googleSheetId || !projectSettings.value.googleSheetTabName) {
    showSnackbar("請先完成上方設定並儲存", 'error');
    return;
  }
  if (!isSyncRangeValid.value) return;

  isSyncing.value = true;
  try {
    await syncToGoogleSheet(
      projectId.value,
      syncDateRange.value[0],
      syncDateRange.value[1]
    );
    showSnackbar("同步成功！", 'success');
  } catch (e) {
    showSnackbar(`同步失敗: ${e.message}`, 'error');
  } finally {
    isSyncing.value = false;
  }
}



// applyTemplate 函式，讓它打開預覽視窗
function applyTemplate(fieldName) {
  const sourceIntro = defaultSettings.value.intro;
  const sourceReportSettings = defaultSettings.value.reportSettings;
  currentTargetField.value = fieldName; // 記住要修改哪個欄位

  switch (fieldName) {
    case 'greeting':
      templatePreviewTitle.value = '招呼語';
      templatePreviewContent.value = sourceIntro.greeting;
      break;
    case 'body':
      templatePreviewTitle.value = '內文說明';
      templatePreviewContent.value = sourceIntro.body;
      break;
    case 'footer':
      templatePreviewTitle.value = '頁尾文字';
      templatePreviewContent.value = sourceIntro.footer;
      break;
    case 'closingText':
      templatePreviewTitle.value = '結束語';
      templatePreviewContent.value = sourceIntro.closingText;
      break;
    case 'alertText':
      templatePreviewTitle.value = '提示框內容';
      templatePreviewContent.value = sourceIntro.alert.text;
      break;
    case 'uploadReminderEmailSubject':
      templatePreviewTitle.value = '未上傳報告-主旨';
      templatePreviewContent.value = sourceReportSettings.uploadReminderEmail.subject;
      break;
    case 'uploadReminderEmailBody':
      templatePreviewTitle.value = '未上傳報告-內文';
      templatePreviewContent.value = sourceReportSettings.uploadReminderEmail.body;
      break;
    case 'uploadReminderEmailReminder':
      templatePreviewTitle.value = '未上傳報告-提醒';
      templatePreviewContent.value = sourceReportSettings.uploadReminderEmail.reminder;
      break;
    default:
      return; // 如果找不到對應的欄位，則不執行
  }
  isPreviewTemplateDialogVisible.value = true;
}

// 使用者在 Dialog 按下確認後，才真正執行的函式
function handleConfirmApplyTemplate() {
  const targetIntro = projectSettings.value.pageSettingsByItem[selectedBookingItemForSetting.value].intro;
  const targetReportSettings = projectSettings.value.reportSettings;

  switch (currentTargetField.value) {
    case 'greeting':
      targetIntro.greeting = templatePreviewContent.value;
      break;
    case 'body':
      targetIntro.body = templatePreviewContent.value;
      break;
    case 'footer':
      targetIntro.footer = templatePreviewContent.value;
      break;
    case 'closingText':
      targetIntro.closingText = templatePreviewContent.value;
      break;
    case 'alertText':
      targetIntro.alert.text = templatePreviewContent.value;
      break;
    case 'uploadReminderEmailSubject':
      targetReportSettings.uploadReminderEmail.subject = templatePreviewContent.value;
      break;
    case 'uploadReminderEmailBody':
      targetReportSettings.uploadReminderEmail.body = templatePreviewContent.value;
      break;
    case 'uploadReminderEmailReminder':
      targetReportSettings.uploadReminderEmail.reminder = templatePreviewContent.value;
      break;
  }

  // 關閉 Dialog 並清除暫存資料
  isPreviewTemplateDialogVisible.value = false;
  templatePreviewContent.value = '';
  currentTargetField.value = null;
}


//  新增處理圖片上傳的函式
function handleLogoUpload(event) {
  const file = event.target.files[0];
  if (!file) {
    return;
  }

  // 限制檔案類型為圖片
  if (!file.type.startsWith('image/')) {
    showSnackbar('請選擇圖片檔案 (jpg, png, gif, svg)', 'error');
    return;
  }

  // 限制檔案大小 (例如 1MB)
  if (file.size > 1 * 1024 * 1024) {
    showSnackbar('圖片檔案大小請勿超過 1MB', 'error');
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    // 將讀取的 Base64 字串存入 projectSettings
    projectSettings.value.logoUrl = e.target.result;
  };
  reader.readAsDataURL(file);
}

// 手動通知 - 步驟 1：查詢並展示通知對象名單
async function handleManualLineNotification() {
  isLoadingRecipients.value = true;
  isRecipientDialogOpen.value = true;
  recipientList.value = [];
  selectedRecipients.value = [];

  try {
    const result = await getNotificationRecipients({ projectId: projectId.value });
    recipientList.value = result.recipients || [];
    // 預設勾選：已綁定 LINE 的人員
    selectedRecipients.value = recipientList.value
      .filter(r => r.hasLineBinding)
      .map(r => r.phone);
  } catch (error) {
    showSnackbar(`查詢通知對象失敗：${error.message}`, 'error');
    isRecipientDialogOpen.value = false;
  } finally {
    isLoadingRecipients.value = false;
  }
}

// 計算勾選人員中有效的 LINE IDs
const selectedLineIds = computed(() => {
  return recipientList.value
    .filter(r => selectedRecipients.value.includes(r.phone) && r.hasLineBinding)
    .map(r => r.lineId);
});

// 通知名單中有 LINE 綁定的數量
const validRecipientCount = computed(() => {
  return recipientList.value.filter(r => r.hasLineBinding).length;
});

// 全選/取消全選（僅限有 LINE 綁定的）
const isAllValidSelected = computed(() => {
  const validPhones = recipientList.value.filter(r => r.hasLineBinding).map(r => r.phone);
  return validPhones.length > 0 && validPhones.every(p => selectedRecipients.value.includes(p));
});

function toggleSelectAll() {
  const validPhones = recipientList.value.filter(r => r.hasLineBinding).map(r => r.phone);
  if (isAllValidSelected.value) {
    // 取消全選
    selectedRecipients.value = selectedRecipients.value.filter(p => !validPhones.includes(p));
  } else {
    // 全選
    const currentSet = new Set(selectedRecipients.value);
    validPhones.forEach(p => currentSet.add(p));
    selectedRecipients.value = Array.from(currentSet);
  }
}

// 手動通知 - 步驟 2：確認並發送通知
async function confirmSendLineNotification() {
  const ids = selectedLineIds.value;
  if (ids.length === 0) {
    showSnackbar('請至少勾選一位有 LINE 綁定的通知對象。', 'warning');
    return;
  }

  if (!confirm(`確定要向 ${ids.length} 位人員發送 LINE 通知嗎？`)) {
    return;
  }

  isSendingLineNotification.value = true;
  try {
    const result = await triggerNotDownloadedReportReminder({
      projectId: projectId.value,
      selectedLineIds: ids,
    });
    showSnackbar(result.message, 'success');
    isRecipientDialogOpen.value = false;
  } catch (error) {
    showSnackbar(`發送失敗：${error.message}`, 'error');
  } finally {
    isSendingLineNotification.value = false;
  }
}

// [新增] 儲存時間的輔助函數 (與 Batch 的邏輯類似)
function savePublishStartTime() {
  if (tempPubStartDate.value && tempPubStartTime.value) {
    // 組合日期與時間
    const d = new Date(tempPubStartDate.value);
    const [hours, minutes] = tempPubStartTime.value.split(':');
    d.setHours(parseInt(hours), parseInt(minutes), 0, 0);
    projectSettings.value.publishStartTime = d;
  }
  menuPublishStart.value = false;
}

function savePublishEndTime() {
  if (tempPubEndDate.value && tempPubEndTime.value) {
    const d = new Date(tempPubEndDate.value);
    const [hours, minutes] = tempPubEndTime.value.split(':');
    d.setHours(parseInt(hours), parseInt(minutes), 0, 0);
    projectSettings.value.publishEndTime = d;
  }
  menuPublishEnd.value = false;
}


// [新增] Watcher: 當打開選單時，初始化暫存變數
watch(menuPublishStart, (val) => {
  if (val) {
    activePickerTabPubStart.value = 0;
    if (projectSettings.value.publishStartTime) {
      const d = new Date(projectSettings.value.publishStartTime);
      if (!isNaN(d.getTime())) {
        tempPubStartDate.value = d;
        tempPubStartTime.value = d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
      }
    }
  }
});
watch(menuPublishEnd, (val) => {
  if (val) {
    activePickerTabPubEnd.value = 0;
    if (projectSettings.value.publishEndTime) {
      const d = new Date(projectSettings.value.publishEndTime);
      if (!isNaN(d.getTime())) {
        tempPubEndDate.value = d;
        tempPubEndTime.value = d.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
      }
    }
  }
});

// --- Lifecycle & Watchers ---
onMounted(loadDataForProject);

// ✅ 新增：權限檢查 - 防止非管理員通過滑動切換進入受保護TAB
watch(activeTab, (newTab) => {
  const adminOnlyTabs = ['sheet-sync', 'diagnostics'];

  if (adminOnlyTabs.includes(newTab) && !isAdmin.value) {
    // 非管理員試圖進入管理員專用區域，強制重定向回預約批次
    activeTab.value = 'batches';
    return;
  }

  // 每次進入批次管理分頁，重新檢查既有批次所屬項目是否缺少預約方式
  if (newTab === 'batches') {
    noMethodListPrompted.value = false;
    promptNoMethodForBatchList();
  }
});

watch(() => [editedBatch.value.bookingStart, editedBatch.value.bookingEnd], () => {
  // 只在用戶手動更動日期時才清空，載入資料期間跳過
  if (!isLoadingBatchData.value) {
    selectedDaysForEditing.value = [];
  }
});

watch(() => editedBatch.value.bookingType, (type) => {
  if (batchForm.value) batchForm.value.validate();
  // 新增批次時選到沒有預約方式的項目，立即提醒
  if (isBatchDialogVisible.value && !editedBatch.value.id && !isLoadingBatchData.value) {
    showNoMethodDialog([type]);
  }
});

watch(customBookingType, () => {
  if (batchForm.value) batchForm.value.validate();
});

// ✓ 當選中日期變更時，清空詳細設定面板（防止顯示舊時段）
// ✓ 監視選中日期變化，自動複製已設定日期的時段到新日期
watch(selectedDaysForEditing, (newDates, oldDates) => {
  selectedSlotForDetail.value = null;

  // 檢測是否有新日期被添加
  if (newDates.length > (oldDates?.length || 0)) {
    // 找出哪些日期是新添加的
    const oldDateSet = new Set((oldDates || []).map(d => formatDate(d)));
    const newAddedDates = newDates.filter(d => !oldDateSet.has(formatDate(d)));

    if (newAddedDates.length > 0) {
      // ✓【自動複製】找到已有時段的日期，複製其配置到新日期
      const templateDate = newDates.find(d => {
        const dateKey = formatDate(d);
        return editedBatch.value.dailyRules[dateKey] &&
               Object.keys(editedBatch.value.dailyRules[dateKey].slots || {}).length > 0;
      });

      if (templateDate) {
        const templateDateKey = formatDate(templateDate);
        const templateSlots = editedBatch.value.dailyRules[templateDateKey]?.slots || {};

        if (Object.keys(templateSlots).length > 0) {
          // 為新日期複製時段配置
          // ✓【保護】若該日期已有自身 slots（例如依方式設定模式剛寫入），跳過複製避免覆蓋使用者資料
          const copiedDateKeys = [];
          newAddedDates.forEach(newDate => {
            const newDateKey = formatDate(newDate);
            const existing = editedBatch.value.dailyRules[newDateKey];
            if (existing && Object.keys(existing.slots || {}).length > 0) {
              return;
            }
            if (!existing) {
              editedBatch.value.dailyRules[newDateKey] = { slots: {} };
            }
            // 深複製時段配置
            editedBatch.value.dailyRules[newDateKey].slots = JSON.parse(
              JSON.stringify(templateSlots)
            );
            copiedDateKeys.push(newDateKey);
          });
          if (copiedDateKeys.length > 0) {
            editedBatch.value.dailyRules = { ...editedBatch.value.dailyRules };
            // ✓【提示用戶】顯示已自動複製時段
            showSnackbar(
              `✨ 已自動複製 ${templateDateKey} 的時段設定到 ${copiedDateKeys.join('、')}`,
              'success'
            );
          }
        }
      }
    }
  }
}, { deep: true });

watch(menuAppStart, (isOpen) => {
  if (isOpen) {
    activePickerTabStart.value = 0;
    const startValue = editedBatch.value.applicationStart;
    if (startValue) {
      // 無論 startValue 是 Date 物件還是字串，都建立一個新的 Date 物件
      const startDate = new Date(startValue);
      // 驗證日期是否有效
      if (!isNaN(startDate.getTime())) {
        tempDateStart.value = startDate;
        // 從 Date 物件中提取 'HH:mm' 格式的時間
        tempTimeStart.value = startDate.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
      }
    } else {
      // 如果沒有值，設定為預設值
      tempDateStart.value = new Date();
      tempTimeStart.value = '00:00';
    }
  }
});

watch(menuAppEnd, (isOpen) => {
  if (isOpen) {
    activePickerTabEnd.value = 0;
    const endValue = editedBatch.value.applicationEnd;
    if (endValue) {
      const endDate = new Date(endValue);
      if (!isNaN(endDate.getTime())) {
        tempDateEnd.value = endDate;
        tempTimeEnd.value = endDate.toLocaleTimeString('sv-SE', { hour: '2-digit', minute: '2-digit' });
      }
    } else {
      tempDateEnd.value = new Date();
      tempTimeEnd.value = '00:00';
    }
  }
});

</script>

<style scoped>
.preview-filter-bar {
  position: sticky;
  top: 0;
  z-index: 2;
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
}
.preview-days :deep(.v-expansion-panel-text__wrapper) { padding: 0 12px 12px; }
.preview-slot-table :deep(th), .preview-slot-table :deep(td) { white-space: nowrap; }
.preview-slot-table :deep(td .text-caption) { white-space: normal; max-width: 240px; }
.preview-slot-table :deep(.preview-slot-details) {
  white-space: normal;
  background: rgba(var(--v-theme-on-surface), 0.025);
}
@media (max-width: 600px) {
  .preview-filter-bar { position: static; }
  .preview-days :deep(.v-expansion-panel-title) { padding: 12px; }
  .preview-slot-table :deep(th), .preview-slot-table :deep(td) { padding: 4px; font-size: 12px; }
  .preview-slot-table :deep(table) { table-layout: fixed; width: 100%; }
  .preview-slot-table :deep(th) { white-space: normal; }
  .preview-slot-table :deep(.v-btn) { min-width: 0; padding: 0 4px; font-size: 12px; }
  .preview-slot-table :deep(td .text-caption) { max-width: 100px; }
}

/* LOGO 尺寸預覽：模擬 BookingPage 頂部呈現，尺寸定義需與 BookingPage.vue 的 .booking-page-logo--* 一致 */
.logo-preview-bar {
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: #f5f5f5;
  border: 1px dashed #ccc;
  border-radius: 8px;
  padding: 12px;
  min-height: 164px;
}

.logo-preview-img {
  width: auto;
  object-fit: contain;
  object-position: center;
}

.logo-preview-img--small {
  height: 40px;
  max-width: min(220px, 60vw);
}

.logo-preview-img--medium {
  height: 56px;
  max-width: min(300px, 75vw);
}

.logo-preview-img--large {
  height: 80px;
  max-width: min(400px, 90vw);
}

.logo-preview-img--xlarge {
  height: 110px;
  max-width: min(520px, 92vw);
}

.logo-preview-img--xxlarge {
  height: 140px;
  max-width: min(640px, 94vw);
}

.primary-bg {
  background-color: #1a73e8;
  color: white;
}

.weekend-highlight {
  color: red;
  font-weight: bold;
}

.settings-tab-content {
  display: flex;
  flex-direction: column;
  /* 計算高度：100vh - (頂部導覽列高度 + 卡片標題高度 + Tabs 高度) */
  /* 您可以根據實際情況微調 180px 這個值 */
  height: calc(100vh - 180px);
}

.settings-form-container {
  flex-grow: 1;
  overflow-y: auto;
  /* 讓表單內容可以滾動 */
}

.sticky-actions {
  position: sticky;
  bottom: 0;
  z-index: 1;
  background-color: white;
  /* 設定背景色以遮擋下方滾動的內容 */
  border-top: 1px solid #e0e0e0;
  /* 加上分隔線，視覺效果更好 */
  box-shadow: 0 -2px 5px rgba(0, 0, 0, 0.05);
  /* 加上陰影 */
}

/* 可以為新的驗屋設定頁籤增加特定樣式 */
.v-window-item[value="inspProjectSettings"] .v-container,
.v-window-item[value="inspCategoriesItems"] .v-container {
  padding-top: 16px;
}

/* 管理員專屬欄位區塊樣式 */
.admin-only-section {
  border-left: 4px solid #f9a825 !important;
  /* amber-darken-2 色條 */
  background-color: #fffde7 !important;
  /* 淡黃底色 */
}

/*
 * 修正 RichTextEditor Sticky Toolbar：
 * Vuetify 的 v-window-item 預設有 overflow: hidden，
 * 會截斷 position: sticky 的定位行為鏈。
 * 必須將捲動容器 (.settings-form-container) 到 sticky 元素之間
 * 所有中間層的 overflow 設為 visible。
 * 使用 :deep() 穿透 scoped 限制，作用於 Vuetify 子元件內部 DOM。
 */
.settings-form-container :deep(.v-window) {
  overflow: visible !important;
}

.settings-form-container :deep(.v-window__container) {
  overflow: visible !important;
}

.settings-form-container :deep(.v-window-item) {
  overflow: visible !important;
}

.cursor-pointer {
  cursor: pointer;
}

/* 授權流程測試：產生的圖檔預覽 */
.auth-test-result-img {
  display: block;
  max-width: 100%;
  margin: 0 auto;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
  background: #fff;
}
.auth-test-sample-panels :deep(.v-expansion-panel) {
  border: 1px solid rgba(0, 0, 0, 0.12);
  border-radius: 6px;
}

/* 授權書預覽/編輯舞台：灰底襯托「紙張」，內容由 FixedWidthScaler 固定 794px 排版後等比縮放 */
.auth-preview-stage {
  background: #eceff1;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  padding: 16px;
}

/* 預覽「紙張」：與 AuthSigningPage 的隱藏渲染容器相同 — 白底、無額外內距/邊框，
   並還原 v-card-text 覆寫的字距/字級，讓字元寬度與實際輸出一致 */
.auth-preview-paper {
  background: #ffffff;
  box-shadow: 0 1px 4px rgba(0, 0, 0, 0.15);
  font-size: 16px;
  letter-spacing: normal;
  line-height: 1.5; /* 同 .v-application 預設，與簽署頁隱藏容器的繼承值一致 */
  overflow: hidden;
}

/* ============================================================
 * WYSIWYG 文件樣式編輯器（驗屋授權書表單編輯模式）
 * 視覺上模擬最終預覽結果，所有可編輯欄位以無邊框內嵌方式呈現
 * ============================================================ */
.auth-letter-doc-editor {
  background: #ffffff;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  padding: 40px;
  letter-spacing: normal;
  font-family: 'Helvetica Neue', Arial, 'Heiti TC', 'Microsoft JhengHei', sans-serif;
  line-height: 1.8;
  color: #333;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
  position: relative;
}

.auth-doc-header {
  text-align: center;
  margin-bottom: 40px;
}

.auth-doc-logo {
  /* 高度由 LOGO 顯示尺寸設定決定（inline style），與生成範本、實際輸出一致 */
  width: auto;
  margin-bottom: 20px;
}

.auth-doc-logo-placeholder {
  display: inline-block;
  padding: 18px 30px;
  margin-bottom: 20px;
  border: 1px dashed #bdbdbd;
  color: #9e9e9e;
  font-size: 13px;
  border-radius: 4px;
}

.auth-doc-h1 {
  font-size: 28px;
  margin: 0;
  font-weight: bold;
}

.auth-doc-section {
  margin-top: 24px;
}

.auth-doc-h3 {
  font-size: 20px;
  font-weight: bold;
  border-bottom: 2px solid #eee;
  padding-bottom: 8px;
  margin: 30px 0 12px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.auth-doc-p {
  font-size: 16px;
  margin: 5px 0;
  line-height: 1.8;
}

.auth-doc-body {
  font-size: 16px;
  line-height: 1.8;
  width: 100%;
  display: block;
}

.auth-doc-table {
  width: 100%;
  margin-top: 40px;
  border-collapse: collapse;
  font-size: 16px;
}

.auth-doc-table td {
  width: 50%;
  padding: 15px;
  vertical-align: top;
  border: 1px solid #ddd;
}

.auth-doc-cell-title {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 10px;
  font-weight: bold;
}

.auth-doc-cell-title-input {
  font-weight: bold;
  font-size: 16px;
  flex: 1;
}

.auth-doc-label-input {
  display: inline-block;
  width: auto;
  min-width: 80px;
  font-size: 16px;
}

.auth-doc-h3-input {
  font-size: 20px;
  font-weight: bold;
  flex: 1;
}

.auth-doc-footer {
  text-align: right;
  margin-top: 40px;
  font-size: 16px;
}

.auth-doc-footer-input {
  font-size: 16px;
  text-align: right;
  display: inline-block;
  width: auto;
  min-width: 100px;
}

/* 委託人/受託人資料列：右側移除鈕，僅滑入時明顯 */
.auth-doc-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
}

.auth-doc-row-remove {
  margin-left: auto;
  opacity: 0.35;
}

.auth-doc-row:hover .auth-doc-row-remove {
  opacity: 1;
}

.auth-doc-removed {
  margin-top: 10px;
  padding: 6px 8px;
  border: 1px dashed #cfd8dc;
  border-radius: 4px;
  background: #fafafa;
}

.auth-doc-signature-box {
  display: inline-block;
  width: 200px;
  height: 60px;
  border: 1px dashed #bdbdbd;
  border-bottom: 1px solid #ccc;
  text-align: center;
  line-height: 60px;
  color: #9e9e9e;
  font-size: 12px;
  margin-top: 4px;
}

/* 可編輯輸入框：透明背景、虛線下底、聚焦變色 */
.auth-doc-input {
  background: transparent;
  border: none;
  border-bottom: 1px dashed #c7d2fe;
  outline: none;
  font-family: inherit;
  color: inherit;
  padding: 1px 4px;
  border-radius: 2px;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.auth-doc-input:hover {
  background-color: #fffbeb;
  border-bottom-color: #f59e0b;
}

.auth-doc-input:focus {
  background-color: #eff6ff;
  border-bottom: 2px solid #2563eb;
  padding-bottom: 0;
}

.auth-doc-textarea {
  resize: vertical;
  overflow: hidden;
  min-height: 60px;
}

/* 變數實際值（不可編輯，僅做預覽呈現） */
.auth-var-inline {
  display: inline-block;
  padding: 0 4px;
  background-color: #fef3c7;
  border-radius: 3px;
  color: #b45309;
  font-weight: 500;
}

/* 編輯欄位類型小標籤 */
.auth-edit-tag {
  display: inline-block;
  font-size: 10px;
  background-color: #e0e7ff;
  color: #3730a3;
  padding: 1px 6px;
  border-radius: 8px;
  font-weight: 500;
  vertical-align: middle;
  margin-right: 4px;
  user-select: none;
}
</style>
