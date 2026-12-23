<template>
  <v-dialog :model-value="show" @update:model-value="close" :fullscreen="isMobile"
    :max-width="isMobile ? '100%' : (isEditing ? '1360px' : '80vw')" :transition="isMobile ? 'dialog-bottom-transition' : 'dialog-transition'">
    <v-card class="d-flex flex-column" style="height: 100%; overflow: hidden;">

      <v-overlay :model-value="isSaving" class="align-center justify-center unit-saving-overlay" persistent
        :opacity="1" :no-click-animation="true">
        <section class="unit-saving-card" role="status" aria-live="polite" aria-atomic="true">
          <div v-if="unitData?.unitId" class="unit-saving-card__unit">
            <span>戶別</span><strong>{{ unitData.unitId }}</strong>
          </div>
          <div class="unit-saving-card__icon" aria-hidden="true">
            <span class="unit-saving-card__orbit"></span>
            <svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6"
              stroke-linecap="round" stroke-linejoin="round">
              <path d="M7 5h15l5 5v17H5V5h2Z" />
              <path d="M10 5v9h12V5M10 27v-9h12v9M18 8v3" />
            </svg>
          </div>
          <h2 class="unit-saving-card__title">{{ savingText }}</h2>
          <p class="unit-saving-card__description">正在處理本次作業，請稍候。</p>
          <div class="unit-saving-card__activity" aria-hidden="true"><i></i><i></i><i></i></div>
          <p class="unit-saving-card__hint">
            <v-icon size="14" aria-hidden="true">mdi-lock-outline</v-icon>
            <span>處理期間，請保持此視窗開啟</span>
          </p>
        </section>
      </v-overlay>

      <div class="header-section">
        <v-card-title class="d-flex justify-space-between align-center text-h5">
          <!-- ✅ 標題列：戶別 + 文字標籤 chip（沿用標籤底色／文字色，尺寸比照戶別文字）；有邊框特效時戶別套用同一光環樣式 -->
          <div class="header-unit-block">
            <span class="header-unit-title">
              <span class="header-unit-id" :class="headerEffectClass" :style="headerEffectStyle">
                {{ unitData ? unitData.unitId : '詳細資訊' }}
              </span>
              <template v-if="qf('unitTags')">
                <span
                  v-for="(tag, i) in viewUnitTags"
                  :key="i"
                  class="header-unit-tag"
                  :style="{ backgroundColor: tag.bgColor, color: tag.textColor }"
                >{{ tag.text }}</span>
              </template>
              <span v-if="isEditing && focusedEditSection" class="text-body-2 font-weight-regular ml-2">編輯{{ focusedEditSectionTitle }}</span>
            </span>
            <!-- 門牌：成屋後才有，無門牌不顯示 -->
            <div v-if="unitData?.doorplate && qf('doorplate')" class="header-unit-doorplate">
              <v-icon size="15">mdi-map-marker-outline</v-icon>{{ unitData.doorplate }}
            </div>
          </div>
          <div>
            <v-btn v-if="viewMode === 'sales' && !isEditing" color="white" variant="text" @click="startEditing">
              <v-icon left>mdi-pencil</v-icon>
              修改銷控
            </v-btn>
            <v-btn v-if="isEditing" variant="text" @click="cancelEditing">取消編輯</v-btn>
            <v-btn icon="mdi-close" variant="text" @click="close"></v-btn>
          </div>
        </v-card-title>
        <v-divider></v-divider>
        <!-- 繳款紀錄／上傳文件原本堆在詳細資訊最底下要長捲動才看得到，改為獨立分頁並顯示筆數 -->
        <v-tabs v-if="viewMode === 'sales'" v-model="tab" color="primary" grow :disabled="isEditing" class="unit-tabs">
          <v-tab value="info"><v-icon size="18" class="mr-1 unit-tab-icon">mdi-home-outline</v-icon>詳細資訊</v-tab>
          <v-tab value="payments">
            <v-icon size="18" class="mr-1 unit-tab-icon">mdi-receipt-text-outline</v-icon>繳款紀錄
            <v-badge v-if="viewPaymentSummary.paidCount" :content="viewPaymentSummary.paidCount" color="teal" inline class="ml-1 unit-tab-badge" />
          </v-tab>
          <v-tab value="documents">
            <v-icon size="18" class="mr-1 unit-tab-icon">mdi-file-upload-outline</v-icon>上傳文件
            <v-badge v-if="viewUnitDocuments.length" :content="viewUnitDocuments.length" color="indigo" inline class="ml-1 unit-tab-badge" />
          </v-tab>
          <v-tab value="cancelled">
            <v-icon size="18" class="mr-1 unit-tab-icon">mdi-account-cancel-outline</v-icon>退戶紀錄
            <v-badge v-if="unitCancelledCount" :content="unitCancelledCount" color="error" inline class="ml-1 unit-tab-badge" />
          </v-tab>
          <v-tab v-if="canUseSalesAi" value="aiAssistant"><v-icon size="18" class="mr-1 unit-tab-icon">mdi-robot-outline</v-icon>AI助理</v-tab>
        </v-tabs>
        <v-divider></v-divider>
      </div>

      <v-card-text class="main-content">
        <!-- Vuetify Touch 指令僅在 mounted 綁定、無 updated hook，:touch 動態值不會生效，須靜態停用 -->
        <v-window v-model="tab" :touch="false"
          :class="{ 'edit-window-visible': isEditing && !isMobile }">
          <v-window-item value="info">
            <template v-if="isEditing">
              <div class="edit-shell" :class="{ 'edit-shell--desktop': !isMobile }">

              <!-- 單區塊編輯（從檢視模式的區塊「編輯」進入）：只顯示該區塊，其餘欄位維持原值一併儲存 -->
              <div v-if="focusedEditSection" class="edit-focus-bar">
                <v-icon size="16" class="mr-1">mdi-pencil-box-outline</v-icon>
                <span class="edit-focus-bar__text">只編輯「{{ focusedEditSectionTitle }}」，其他欄位不受影響</span>
                <v-btn size="x-small" variant="text" color="primary" @click="focusedEditSection = null">切換完整修改銷控</v-btn>
              </div>

              <!-- 📱 [手機版] 分區快速切換：預設「全部」堆疊；點選分區只顯示該區塊，只改單一欄位免長捲動 -->
              <div v-if="isMobile && !focusedEditSection" class="edit-mobile-nav">
                <button
                  type="button"
                  class="edit-mobile-chip"
                  :class="{ 'edit-mobile-chip--active': activeMobileEditSection === 'all' }"
                  @click="activeMobileEditSection = 'all'"
                >全部</button>
                <button
                  v-for="sec in editSections"
                  :key="sec.key"
                  type="button"
                  class="edit-mobile-chip"
                  :class="{ 'edit-mobile-chip--active': activeMobileEditSection === sec.key }"
                  @click="activeMobileEditSection = sec.key"
                >
                  <v-icon size="15">{{ sec.icon }}</v-icon>{{ sec.title }}
                  <v-icon v-if="sec.alert" size="13" color="error">mdi-alert-circle</v-icon>
                </button>
              </div>

              <!-- 🖥️ [電腦版] 左側項目導覽：點選切換右側內容，一次只看一個區塊，免長捲動 -->
              <nav v-if="!isMobile && !focusedEditSection" class="edit-nav">
                <button v-for="sec in editSections" :key="sec.key" type="button"
                  class="edit-nav-item" :class="{ 'edit-nav-item--active': activeEditSection === sec.key }"
                  @click="activeEditSection = sec.key">
                  <v-icon size="20" :color="activeEditSection === sec.key ? sec.color : 'grey-darken-1'">{{ sec.icon }}</v-icon>
                  <span class="edit-nav-text">
                    <span class="edit-nav-title">{{ sec.title }}</span>
                    <span class="edit-nav-summary">{{ sec.summary }}</span>
                  </span>
                  <v-icon v-if="sec.alert" size="16" color="error" class="edit-nav-alert">mdi-alert-circle</v-icon>
                </button>
              </nav>

              <div class="edit-panes">

              <!-- 面積資訊 (唯讀展示) -->
              <v-card v-show="isEditSectionVisible('area')" variant="outlined" class="mb-4 pa-3 bg-grey-lighten-5" style="border-color: #ddd;">
                <div class="d-flex align-center mb-2">
                  <v-icon color="teal" class="mr-2">mdi-floor-plan</v-icon>
                  <span class="text-subtitle-1 font-weight-bold text-teal">面積資訊</span>
                </div>
                <v-row dense>
                  <v-col cols="6" sm="4" md="2">
                    <div class="text-caption text-grey-darken-1">房屋總面積</div>
                    <div class="text-body-2 font-weight-bold">{{ formatNumber(editingData.area_house_ping, 2) }} 坪</div>
                    <div class="text-caption text-grey">{{ formatNumber(editingData.area_house_sqm, 2) }} m²</div>
                  </v-col>
                  <v-col cols="6" sm="4" md="2">
                    <div class="text-caption text-grey-darken-1">公設比</div>
                    <div class="text-body-2 font-weight-bold">{{ formatPercentage(editingData.common_area_ratio) }}
                    </div>
                  </v-col>
                  <v-col cols="6" sm="4" md="2">
                    <div class="text-caption text-grey-darken-1">主建物</div>
                    <div class="text-body-2 font-weight-bold">{{ formatNumber(editingData.area_main_ping, 2) }} 坪</div>
                  </v-col>
                  <v-col cols="6" sm="4" md="2">
                    <div class="text-caption text-grey-darken-1">附屬建物</div>
                    <div class="text-body-2 font-weight-bold">{{ formatNumber(editingData.area_ancillary_ping, 2) }} 坪
                    </div>
                  </v-col>
                  <v-col cols="6" sm="4" md="2">
                    <div class="text-caption text-grey-darken-1">共用部分</div>
                    <div class="text-body-2 font-weight-bold">{{ formatNumber(editingData.area_common_ping, 2) }} 坪
                    </div>
                  </v-col>
                  <v-col v-if="editingData.area_terrace_ping > 0" cols="6" sm="4" md="2">
                    <div class="text-caption text-grey-darken-1">露臺</div>
                    <div class="text-body-2 font-weight-bold">{{ formatNumber(editingData.area_terrace_ping, 2) }} 坪
                    </div>
                  </v-col>
                </v-row>
              </v-card>

              <v-card v-show="isEditSectionVisible('area')" variant="outlined" class="mb-4 pa-3 bg-grey-lighten-5" style="border-color: #ddd;">
                <div class="d-flex align-center mb-2">
                  <v-icon color="brown" class="mr-2">mdi-map-marker-multiple</v-icon>
                  <span class="text-subtitle-1 font-weight-bold" style="color: #795548;">土地標的清冊</span>
                </div>
                <LandParcelsPanel
                  v-model="editingData.landParcels"
                  :editable="true"
                />
              </v-card>

              <v-card v-show="isEditSectionVisible('price')" variant="outlined" class="mb-4 pa-3 bg-grey-lighten-5" style="border-color: #ddd;">
                <div class="d-flex align-center justify-space-between mb-2">
                  <div class="d-flex align-center">
                    <v-icon color="primary" class="mr-2">mdi-cash-multiple</v-icon>
                    <span class="text-subtitle-1 font-weight-bold text-primary">價格設定</span>
                  </div>
                  <v-btn v-if="!isPriceEditable" size="small" variant="outlined" color="primary" @click="isPriceEditable = true">
                    <v-icon left size="small">mdi-pencil</v-icon> 修改價格
                  </v-btn>
                </div>
                <!-- 💰 表價：房屋表價＋露臺表價為輸入，房屋總表價一律由系統計算（見 utils/priceDerive.js） -->
                <v-row>
                  <v-col cols="12" md="3">
                    <v-text-field v-model="editingData.price_list_house_only" label="房屋表價" suffix="萬" type="number"
                      variant="outlined" :bg-color="!isPriceEditable ? '#f5f5f5' : 'white'" class="input-price-list"
                      :readonly="!isPriceEditable"
                      :rules="[val => val >= 0 || '金額不可小於 0']"
                      :hint="`單價: ${editingListHouseOnlyUnitPrice} 萬/坪`" persistent-hint></v-text-field>
                  </v-col>

                  <v-col cols="12" md="3" v-if="editingData.area_terrace_ping > 0">
                    <v-text-field v-model="editingData.price_list_terrace" label="露臺表價" suffix="萬" type="number"
                      variant="outlined" :bg-color="!isPriceEditable ? '#f5f5f5' : 'white'" class="input-price-list"
                      :readonly="!isPriceEditable"
                      :rules="[val => val >= 0 || '金額不可小於 0']"
                      :hint="`露臺 ${formatNumber(editingData.area_terrace_ping, 2)} 坪 · 單價: ${editingListTerraceUnitPrice} 萬/坪`"
                      persistent-hint></v-text-field>
                  </v-col>

                  <v-col cols="12" md="3">
                    <v-text-field :model-value="editingListTotalDisplay" label="房屋總表價" suffix="萬"
                      variant="outlined" bg-color="#eef3fb" class="input-price-list input-price-derived" readonly
                      :hint="editingData.area_terrace_ping > 0
                        ? `自動計算：房屋表價 ＋ 露臺表價 · 單價 ${editingListUnitPrice} 萬/坪`
                        : `自動計算：同房屋表價 · 單價 ${editingListUnitPrice} 萬/坪`"
                      persistent-hint>
                      <template #append-inner>
                        <v-icon size="18" color="grey-darken-1">mdi-calculator-variant-outline</v-icon>
                      </template>
                    </v-text-field>
                  </v-col>

                  <v-col cols="12" md="3" v-if="viewMode === 'sales'">
                    <v-text-field v-model="editingData.price_floor_house_only" label="房屋底價" suffix="萬" type="number"
                      variant="outlined" :bg-color="!isPriceEditable ? '#f5f5f5' : 'white'" class="input-price-floor"
                      :readonly="!isPriceEditable"
                      :hint="`單價: ${editingFloorHouseOnlyUnitPrice} 萬/坪`" persistent-hint></v-text-field>
                  </v-col>

                  <v-col cols="12" md="3" v-if="viewMode === 'sales' && editingData.area_terrace_ping > 0">
                    <v-text-field v-model="editingData.price_floor_terrace" label="露臺底價" suffix="萬" type="number"
                      variant="outlined" :bg-color="!isPriceEditable ? '#f5f5f5' : 'white'" class="input-price-floor"
                      :readonly="!isPriceEditable"
                      :hint="`露臺 ${formatNumber(editingData.area_terrace_ping, 2)} 坪 · 單價: ${editingFloorTerraceUnitPrice} 萬/坪`"
                      persistent-hint></v-text-field>
                  </v-col>

                  <v-col cols="12" md="3" v-if="viewMode === 'sales'">
                    <v-text-field :model-value="editingFloorTotalDisplay" label="房屋總底價" suffix="萬"
                      variant="outlined" bg-color="#fbf0ee" class="input-price-floor input-price-derived" readonly
                      :hint="editingData.area_terrace_ping > 0
                        ? `自動計算：房屋底價 ＋ 露臺底價 · 單價 ${editingFloorUnitPrice} 萬/坪`
                        : `自動計算：同房屋底價 · 單價 ${editingFloorUnitPrice} 萬/坪`"
                      persistent-hint>
                      <template #append-inner>
                        <v-icon size="18" color="grey-darken-1">mdi-calculator-variant-outline</v-icon>
                      </template>
                    </v-text-field>
                  </v-col>

                  <!-- 配套房屋總價：合約上的房屋總價，配套價格＝成交總價 − 此值 -->
                  <v-col cols="12" md="3" v-if="viewMode === 'sales'">
                    <v-text-field v-model="editingData.price_package_deal" label="配套房屋總價" suffix="萬" type="number"
                      variant="outlined" :bg-color="!isPriceEditable ? '#f5f5f5' : 'white'"
                      class="input-price-package" :readonly="!isPriceEditable"
                      :rules="[val => !val || val >= 0 || '金額不可小於 0']"
                      :hint="editingPackagePriceHint" persistent-hint>
                      <template #append-inner>
                        <v-tooltip location="top" max-width="300" open-on-click>
                          <template #activator="{ props: tipProps }">
                            <v-icon v-bind="tipProps" size="18" color="grey-darken-1"
                              style="cursor: help;">mdi-information-outline</v-icon>
                          </template>
                          <span>配套價格：為避開高價住宅門檻（例如 4,000 萬以上）時使用。<br />
                            此處填合約上的「配套房屋總價」，配套價格＝成交總價 − 配套房屋總價，合約製作與付款表會自動採用。</span>
                        </v-tooltip>
                      </template>
                    </v-text-field>
                  </v-col>

                  <v-col cols="12" md="3" v-if="viewMode === 'sales'" class="d-flex align-center">
                    <v-switch v-model="editingData.isPreferredPayment" label="優付" color="primary" hide-details
                      density="compact" class="ml-2" inset></v-switch>
                  </v-col>
                </v-row>
                <v-row>
                  <v-col cols="12">
                    <v-textarea v-model="editingData.priceRemarks" label="備註" rows="2" auto-grow
                      variant="outlined" :bg-color="!isPriceEditable ? '#f5f5f5' : 'white'"
                      :readonly="!isPriceEditable" density="compact"
                      hint="輔助說明價格資訊（例如：含家具、特殊條件等）" persistent-hint></v-textarea>

                    <!-- 備註圖片：上傳區（僅編輯狀態顯示）+ 縮圖列 -->
                    <div class="mt-2" v-file-drop="isPriceEditable">
                      <input ref="priceRemarkFileInputRef" type="file" multiple
                        accept="image/jpeg,image/png,image/webp" style="display:none"
                        @change="handlePriceRemarkFileSelect" />
                      <div v-if="isPriceEditable" class="d-flex align-center flex-wrap mb-2">
                        <v-btn size="small" variant="outlined" color="primary" prepend-icon="mdi-image-plus"
                          :disabled="priceRemarkTotalCount >= 5" @click="triggerPriceRemarkFilePicker">
                          新增圖片 ({{ priceRemarkTotalCount }}/5)
                        </v-btn>
                        <span class="text-caption text-grey ml-2">支援 JPG / PNG / WEBP，單張最大 5MB</span>
                      </div>
                      <div v-if="priceRemarkCombinedImages.length > 0" class="d-flex flex-wrap" style="gap:8px;">
                        <div v-for="img in priceRemarkCombinedImages" :key="img.previewId"
                          class="price-remark-thumb">
                          <v-img :src="img.previewUrl" width="80" height="80" cover class="rounded"
                            style="cursor: zoom-in;" @click="openPriceRemarkFullscreen(img.previewUrl)"></v-img>
                          <v-btn v-if="isPriceEditable" icon="mdi-close" size="x-small" color="error"
                            class="price-remark-thumb-remove" @click.stop="removePriceRemarkImage(img)"></v-btn>
                          <v-chip v-if="img.type === 'pending'" size="x-small" color="warning"
                            class="price-remark-thumb-pending" variant="flat">待上傳</v-chip>
                        </div>
                      </div>
                    </div>
                  </v-col>
                </v-row>
              </v-card>

              <!-- 房土比設定（兩比例加總必須=100） -->
              <v-card v-show="isEditSectionVisible('ratio')" variant="outlined" class="mb-4 pa-3 bg-grey-lighten-5" style="border-color: #ddd;">
                <div class="d-flex align-center mb-2">
                  <v-icon color="deep-orange" class="mr-2">mdi-chart-donut</v-icon>
                  <span class="text-subtitle-1 font-weight-bold" style="color: #e65100;">房土比</span>
                  <v-spacer />
                  <v-chip v-if="editingRatioSum > 0 && Math.abs(editingRatioSum - 100) > 0.001"
                    size="small" color="error" variant="tonal">
                    加總 {{ editingRatioSum }}% ≠ 100%，無法儲存
                  </v-chip>
                  <v-chip v-else-if="editingRatioSum === 100"
                    size="small" color="success" variant="tonal" prepend-icon="mdi-check-circle">
                    加總 100%
                  </v-chip>
                </div>
                <v-row dense>
                  <v-col cols="12" md="3">
                    <v-text-field
                      v-model="editingData.housePriceRatio"
                      label="房屋價款比例"
                      suffix="%"
                      type="number"
                      min="0" max="100" step="0.01"
                      variant="outlined" density="compact"
                      hide-details="auto" />
                  </v-col>
                  <v-col cols="12" md="3">
                    <v-text-field
                      v-model="editingData.landPriceRatio"
                      label="土地價款比例"
                      suffix="%"
                      type="number"
                      min="0" max="100" step="0.01"
                      variant="outlined" density="compact"
                      hide-details="auto" />
                  </v-col>
                  <v-col cols="12" md="6" class="d-flex align-center">
                    <div class="text-caption text-grey-darken-1">
                      依建案公式即時計算：
                      <span class="ml-2">房屋價款 <strong>{{ formatNumber(priceCalcResult.housePrice, priceCalcDecimals.house) }}</strong> 萬</span>
                      <span class="ml-2">土地價款 <strong>{{ formatNumber(priceCalcResult.landPrice, priceCalcDecimals.land) }}</strong> 萬</span>
                    </div>
                  </v-col>
                </v-row>
              </v-card>

              <div v-show="isSalesFormVisible">
                <SalesInfoForm v-if="editingData" v-model="editingData" :statusOptions="statusOptions"
                  :personnelOptions="personnelOptions" :allSalesImages="allProjectImages"
                  :allParkingData="allData['車位'] || []" :projectName="projectName" :project-id="projectId"
                  :view-mode="props.viewMode" @request-open-slide="$emit('request-open-slide')"
                  @parking-updated="handleParkingUpdate" :contractTypeOptions="props.contractTypes"
                  :firstPurchaseOptions="firstPurchaseOptions" :planOptions="props.planOptions"
                  :tag-suggestions="tagSuggestions"
                  :remark-notes="viewRemarkNotes" :remark-legacy-remarks="viewLegacyRemarks"
                  :remark-persist-handler="persistRemarkNotes" :remark-storage-prefix="remarkNotesStoragePrefix"
                  :visible-sections="salesFormVisibleSections" />
              </div>

              <v-card v-if="editingData" v-show="isEditSectionVisible('payments')" variant="outlined" class="mt-4 mb-4 pa-3 bg-grey-lighten-5" style="border-color: #ddd;">
                <div class="d-flex align-center mb-2">
                  <v-icon color="teal" class="mr-2">mdi-cash-multiple</v-icon>
                  <span class="text-subtitle-1 font-weight-bold" style="color: #00796B;">戶別繳款紀錄</span>
                </div>
                <PaymentRecordsPanel
                  v-model="editingData.paymentRecords"
                  :editable="true"
                  :total-price-wan="editingDealTotalWan"
                  :unit-id="editingData.unitId || ''"
                  :drive-folder-url="editingData.driveFolderUrl || ''"
                  :project-id="projectId"
                  :unit-data="editingData"
                />
              </v-card>

              </div><!-- /edit-panes -->
              </div><!-- /edit-shell -->
            </template>

            <template v-else>
              <div v-if="unitData" class="pa-2">
                <v-row>
                  <v-col cols="12" md="4">
                    <!-- 戶別圖片：銷控模式可就地新增／更換／移除／拖曳排序（即時寫入，不必進修改銷控） -->
                    <UnitImageGallery v-if="qf('images') && projectId && unitData.unitId"
                      :names="viewSalesImages" v-model:index="currentImageIndex"
                      :project-id="projectId" :unit-id="String(unitData.unitId)"
                      :library="allProjectImages" :households="allData['戶別'] || []"
                      :editable="viewMode === 'sales'"
                      @update:names="onSalesImagesSaved"
                      @open-fullscreen="openFullscreenViewer" />
                    <div v-else class="info-section d-flex align-center justify-center text-grey-darken-1"
                      style="height: 100%; min-height: 250px;">
                      <span><v-icon class="mr-2">mdi-image-multiple-outline</v-icon>不提供戶別圖片</span>
                    </div>
                  </v-col>

                  <v-col cols="12" md="4">
                    <div class="info-section">
                      <div class="section-title"> {{ unitData.unitId }} 面積資訊</div>
                      <div class="total-area-card">
                        <div class="area-summary-item">
                          <div>
                            <div class="total-area-title">房屋總面積</div>
                            <div class="total-area-value">{{ qf('areaTotal') ? `${formatNumber(unitData.area_house_ping, 2)} 坪` : '—' }}</div>
                            <div class="total-area-subtitle">{{ qf('areaTotal') ? `${formatNumber(unitData.area_house_sqm, 2)} m²` : '\u00a0' }}</div>
                          </div>
                        </div>
                        <v-divider vertical class="mx-4"></v-divider>
                        <div class="area-summary-item">
                          <div>
                            <div class="total-area-title">公設比</div>
                            <div class="total-area-value">{{ qf('areaDetail') ? formatPercentage(unitData.common_area_ratio) : '—' }}</div>
                            <div class="total-area-subtitle">&nbsp;</div>
                          </div>
                        </div>
                      </div>
                      <div v-if="qf('areaDetail') || qf('areaTerrace')" class="area-details mt-3">
                        <div class="area-group">
                          <div class="area-group-title"> <v-icon size="small" class="mr-1">mdi-home</v-icon>建物面積明細</div>
                          <div class="area-item-header"><span>項目</span><span>坪數</span><span>m²</span></div>
                          <div v-if="qf('areaDetail')" class="area-item"><span>主建物 (室內)</span><span class="area-ping-value">{{
                            formatNumber(unitData.area_main_ping, 2) }}</span><span>{{
                                formatNumber(unitData.area_main_sqm, 2) }}</span></div>
                          <div v-if="qf('areaDetail')" class="area-item"><span>附屬建物 (陽台)</span><span class="area-ping-value">{{
                            formatNumber(unitData.area_ancillary_ping, 2) }}</span><span>{{
                                formatNumber(unitData.area_ancillary_sqm, 2) }}</span></div>
                          <div v-if="qf('areaDetail')" class="area-item"><span>共用部分 (公設)</span><span class="area-ping-value">{{
                            formatNumber(unitData.area_common_ping, 2) }}</span><span>{{
                                formatNumber(unitData.area_common_sqm, 2) }}</span></div>
                          <div v-if="qf('areaTerrace')" class="area-item"><span>露臺 (不計坪)</span><span class="area-ping-value">{{
                            formatNumber(unitData.area_terrace_ping, 2) }}</span></div>
                        </div>
                      </div>
                      <div v-if="qf('landShare')" class="area-details mt-2">
                        <div class="area-group">
                          <div class="area-group-title">
                            <v-icon size="small" class="mr-1">mdi-earth</v-icon>
                            土地持分資訊
                          </div>
                          <div class="area-item-header">
                            <span>項目</span>
                            <span>坪數</span>
                            <span>m²</span>
                          </div>
                          <div class="area-item">
                            <span>土地持分面積</span>
                            <span class="area-ping-value">{{ formatNumber(unitData.land_share_ping, 2) }}</span>
                            <span>{{ formatNumber(unitData.land_share_sqm, 2) }}</span>
                          </div>
                        </div>
                        <LandParcelsPanel
                          :key="panelOpenKey"
                          class="mt-2"
                          :model-value="unitData.landParcels || []"
                          :editable="false"
                        />
                      </div>
                    </div>
                  </v-col>

                  <v-col cols="12" md="4">
                    <div class="info-section">
                      <div class="section-title d-flex justify-space-between align-center">
                        <!-- 🔐 手機版隱藏解鎖：連點戶別 8 次切換已售報價顯示 -->
                        <span><span class="tap-unlock-target" @click="tapUnlockPriceQuote">{{ unitData.unitId }}</span> 價格資訊</span>
                        <span class="d-inline-flex align-center ga-1">
                          <!-- ✅ 銷控「議價開關」關閉 → 紅色不可議價 chip（報價單設定同步顯示） -->
                          <v-chip v-if="unitData.allowNegotiation === false" color="error" size="small" label variant="flat"
                            class="font-weight-bold">
                            <v-icon start icon="mdi-cash-lock" size="small"></v-icon>
                            不可議價
                          </v-chip>
                          <v-chip v-if="qf('preferredPayment') && unitData.isPreferredPayment" color="primary" size="small" label
                            class="font-weight-bold">
                            <v-icon start icon="mdi-check-circle" size="small"></v-icon>
                            優付
                          </v-chip>
                        </span>
                      </div>

                      <v-row dense>
                        <v-col cols="12">
                          <div class="price-block mb-2">
                            <div class="price-block-title d-flex align-center">
                              <span>房價</span>
                              <v-menu v-if="qf('priceRemarks') && (unitData.priceRemarks || (unitData.priceRemarkImages && unitData.priceRemarkImages.length > 0))"
                                location="bottom start" :close-on-content-click="false" max-width="400">
                                <template v-slot:activator="{ props: activatorProps }">
                                  <v-btn v-bind="activatorProps" icon="mdi-note-text-outline" size="x-small"
                                    variant="text" color="primary" class="ml-1"></v-btn>
                                </template>
                                <v-card max-width="400">
                                  <v-card-text v-if="unitData.priceRemarks" class="text-body-2"
                                    style="white-space: pre-wrap;">{{ unitData.priceRemarks }}</v-card-text>
                                  <div v-if="unitData.priceRemarkImages && unitData.priceRemarkImages.length > 0"
                                    class="d-flex flex-wrap pa-3"
                                    :class="{ 'pt-0': unitData.priceRemarks }" style="gap:8px;">
                                    <v-img v-for="img in unitData.priceRemarkImages" :key="img.path || img.url"
                                      :src="img.url" width="80" height="80" cover class="rounded"
                                      style="cursor: zoom-in;"
                                      @click="openPriceRemarkFullscreen(img.url)"></v-img>
                                  </div>
                                </v-card>
                              </v-menu>
                            </div>
                            <template v-if="isQuotePriceRestricted">
                              <div v-if="!showHiddenPriceQuote" class="price-block-value text-grey">
                                {{ unitData.salesStatus_quote === '已售' ? '已售不提供報價' : '面議' }}
                              </div>
                              <div v-else class="price-block-value text-red-darken-2">
                                {{ formatNumber(unitData.price_list_house_total) }} <span
                                  class="price-block-currency">萬</span>
                              </div>
                              <div v-if="!showHiddenPriceQuote || !qf('unitPrice')" class="price-block-unit">&nbsp;</div>
                              <div v-else class="price-block-unit">({{ calculatedUnitPrice }} 萬/坪)</div>
                            </template>
                            <template v-else>
                              <div class="price-block-value text-red-darken-2">
                                {{ formatNumber(unitData.price_list_house_total) }} <span
                                  class="price-block-currency">萬</span>
                              </div>
                              <div v-if="qf('unitPrice')" class="price-block-unit">({{ calculatedUnitPrice }} 萬/坪)</div>
                              <div v-else class="price-block-unit">&nbsp;</div>
                            </template>

                            <!-- ✅ [新增] 表價拆分明細：與底價側一致的呈現 -->
                            <div v-if="canShowListSplit" class="price-split">
                              <div class="price-split-hint">含露臺，明細如下</div>
                              <div class="price-split-row">
                                <div class="price-split-part">
                                  <div class="price-split-label">房屋表價</div>
                                  <div class="price-split-value">
                                    {{ formatNumber(unitData.price_list_house_only) }} <span
                                      class="price-split-currency">萬</span>
                                  </div>
                                  <div class="price-split-unit">{{ calculatedListHouseOnlyUnitPrice }} 萬/坪</div>
                                </div>
                                <div class="price-split-plus">＋</div>
                                <div class="price-split-part">
                                  <div class="price-split-label">
                                    露臺
                                    <span class="price-split-area">{{ formatNumber(unitData.area_terrace_ping, 2)
                                      }} 坪</span>
                                  </div>
                                  <div class="price-split-value">
                                    {{ formatNumber(unitData.price_list_terrace) }} <span
                                      class="price-split-currency">萬</span>
                                  </div>
                                  <div class="price-split-unit">{{ calculatedListTerraceUnitPrice }} 萬/坪</div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </v-col>
                        <!-- ✅ [優化] 底價整合區塊：總底價為主，有露臺時於下方併入房屋/露臺拆分明細 -->
                        <v-col v-if="viewMode === 'sales'" cols="12">
                          <div class="price-block mb-2">
                            <div class="price-block-title">房屋底價</div>
                            <div class="price-block-value text-grey-darken-2">
                              {{ formatNumber(unitData.price_floor_house_total) }} <span
                                class="price-block-currency">萬</span>
                            </div>
                            <div class="price-block-unit">({{ calculatedBaseUnitPrice }} 萬/坪)</div>

                            <div v-if="unitData.area_terrace_ping > 0" class="price-split">
                              <div class="price-split-hint">含露臺，明細如下</div>
                              <div class="price-split-row">
                                <div class="price-split-part">
                                  <div class="price-split-label">房屋底價</div>
                                  <div class="price-split-value">
                                    {{ formatNumber(unitData.price_floor_house_only) }} <span
                                      class="price-split-currency">萬</span>
                                  </div>
                                  <div class="price-split-unit">{{ calculatedFloorHouseOnlyUnitPrice }} 萬/坪</div>
                                </div>
                                <div class="price-split-plus">＋</div>
                                <div class="price-split-part">
                                  <div class="price-split-label">
                                    露臺
                                    <span class="price-split-area">{{ formatNumber(unitData.area_terrace_ping, 2)
                                      }} 坪</span>
                                  </div>
                                  <div class="price-split-value">
                                    {{ formatNumber(unitData.price_floor_terrace) }} <span
                                      class="price-split-currency">萬</span>
                                  </div>
                                  <div class="price-split-unit">{{ calculatedFloorTerraceUnitPrice }} 萬/坪</div>
                                </div>
                              </div>
                            </div>
                          </div>
                        </v-col>
                        <v-col v-if="viewMode === 'sales' && unitData.price_transaction_house" cols="12">
                          <div class="price-block">
                            <div class="price-block-title">房屋成交價</div>
                            <div class="price-block-value text-green-darken-2">
                              {{ formatNumber(unitData.price_transaction_house) }} <span
                                class="price-block-currency">萬</span>
                            </div>
                            <div class="price-block-unit">({{ calculatedTransactionUnitPrice }} 萬/坪)</div>
                          </div>
                        </v-col>
                      </v-row>
                    </div>
                  </v-col>
                </v-row>

                <!-- ✅ 說明（unitAnnotation）：全寬醒目便條，緊接在圖片／面積／價格之下。
                     銷控模式可新增／編輯／刪除（富文本，檢視模式即時寫入，不必進修改銷控）；報價模式唯讀，無內容則不顯示 -->
                <div v-if="viewMode === 'sales' || viewAnnotation" class="unit-annotation" :class="{ 'unit-annotation--empty': !viewAnnotation }">
                  <div class="unit-annotation__head">
                    <span class="unit-annotation__title">
                      <v-icon size="20" class="mr-1">mdi-note-text-outline</v-icon>{{ unitData.unitId }} 說明
                    </span>
                    <span class="unit-annotation__right">
                      <template v-if="viewMode === 'sales'">
                        <v-btn size="x-small" variant="tonal" color="amber-darken-4" prepend-icon="mdi-pencil"
                          class="section-edit-btn" @click="openAnnotationEditor">{{ viewAnnotation ? '編輯' : '新增說明' }}</v-btn>
                        <v-btn v-if="viewAnnotation" size="x-small" variant="text" color="error" icon="mdi-delete-outline"
                          class="section-edit-btn unit-annotation__delete" title="刪除說明" :loading="annotationDialog.saving"
                          @click="deleteAnnotation"></v-btn>
                      </template>
                    </span>
                  </div>
                  <div v-if="viewAnnotation" class="unit-annotation__body" v-html="viewAnnotation.safeHtml"></div>
                  <div v-else class="unit-annotation__empty">尚無說明。點「新增說明」補充此戶需特別留意的事項（可用粗體、顏色、清單、連結）。</div>
                </div>

                <div v-if="viewMode === 'sales'">
                  <v-divider class="my-4"></v-divider>
                  <v-row>
                    <v-col cols="12" md="4">
                      <div class="info-section">
                        <div class="section-title section-title--flex">
                          <span>{{ unitData.unitId }} 成交總覽</span>
                          <v-btn v-if="viewMode === 'sales'" size="x-small" variant="tonal" color="green-darken-2"
                            prepend-icon="mdi-pencil" class="section-edit-btn" title="只編輯成交資訊"
                            @click="openSectionEditDialog('deal')">編輯</v-btn>
                        </div>
                        <!-- 面積基準：單價一律以房屋總面積計算，露臺不計坪 -->
                        <div class="deal-area-strip">
                          <span class="deal-area-item">
                            <span class="deal-area-label">房屋總面積</span>
                            <strong>{{ formatNumber(unitData.area_house_ping, 2) }}</strong> 坪
                            <span class="deal-area-sqm">({{ formatNumber(unitData.area_house_sqm, 2) }} m²)</span>
                          </span>
                          <span v-if="unitData.area_terrace_ping > 0" class="deal-area-item">
                            <span class="deal-area-label">露臺</span>
                            <strong>{{ formatNumber(unitData.area_terrace_ping, 2) }}</strong> 坪
                            <span class="deal-area-sqm">(不計坪)</span>
                          </span>
                        </div>

                        <!-- 價格總表：成交／底價／溢差 三列，總價與單價（萬/坪）同列對照；單價算式以小字印在各單價下方 -->
                        <div class="deal-ledger">
                          <div class="deal-ledger-head">
                            <span class="dl-label"></span>
                            <span class="dl-total">總價<small>萬</small></span>
                            <span class="dl-unit">
                              單價<small>萬/坪</small>
                            </span>
                          </div>

                          <div class="deal-ledger-row deal">
                            <span class="dl-label">成交</span>
                            <span class="dl-total">{{ formatNumber(grandTotalTransactionPrice) }}</span>
                            <span class="dl-unit">{{ dealUnitPrice === null ? '—' : formatNumber(dealUnitPrice, 2) }}</span>
                          </div>
                          <!-- 小字左：總價組成；小字右：單價算式（帶實際數字），兩者各自對齊上方欄位，避免用戶拿房屋成交價除面積而對不上 -->
                          <div class="deal-ledger-sub">
                            <span class="dls-total">房屋 {{ formatNumber(houseTransactionPrice) }} ＋ 車位 {{ formatNumber(parkingTotalTransactionPrice) }}</span>
                            <span v-if="dealUnitFormula" class="dls-unit">{{ dealUnitFormula }}</span>
                          </div>
                          <!-- 特殊合約（毛胚/配套）：配套拆分附註 -->
                          <div v-if="isSpecialContract" class="deal-ledger-sub package">
                            配套房屋總價 {{ formatNumber(packageHouseTotal) }} ＋ 配套價格 {{ formatNumber(packagePrice) }}
                          </div>

                          <div class="deal-ledger-row floor">
                            <span class="dl-label">底價</span>
                            <span class="dl-total">{{ formatNumber(totalFloorPrice) }}</span>
                            <span class="dl-unit">{{ floorUnitPrice === null ? '—' : formatNumber(floorUnitPrice, 2) }}</span>
                          </div>
                          <div class="deal-ledger-sub">
                            <span class="dls-total">
                              <template v-if="showFloorTerraceSplit">房屋(不含露臺) {{ formatNumber(houseOnlyFloorPrice) }} ＋ 露臺 {{
                                formatNumber(terraceFloorPrice) }} ＋ 車位 {{ formatNumber(parkingTotalFloorPrice) }}</template>
                              <template v-else>房屋 {{ formatNumber(houseFloorPrice) }} ＋ 車位 {{ formatNumber(parkingTotalFloorPrice) }}</template>
                            </span>
                            <span v-if="floorUnitFormula" class="dls-unit">{{ floorUnitFormula }}</span>
                          </div>

                          <div class="deal-ledger-row premium" :class="pricePremium >= 0 ? 'text-success' : 'text-error'">
                            <span class="dl-label">溢差</span>
                            <span class="dl-total">{{ pricePremiumText }}</span>
                            <span class="dl-unit">{{ premiumUnitPriceText }}</span>
                          </div>
                          <!-- 淨溢差：扣除勾選「併入淨溢差價」的介紹費／贈品（元 → 萬） -->
                          <template v-if="viewMode === 'sales' && netPremiumDeductWan > 0">
                            <div class="deal-ledger-row premium" :class="netPricePremium >= 0 ? 'text-success' : 'text-error'">
                              <span class="dl-label">淨溢差</span>
                              <span class="dl-total">{{ signedWan(netPricePremium) }}</span>
                              <span class="dl-unit"></span>
                            </div>
                            <div class="deal-ledger-sub">
                              <span class="dls-total">溢差 {{ pricePremiumText }} − 介紹費／贈品 {{ formatNumber(netPremiumDeductWan, 2) }}</span>
                            </div>
                          </template>

                          <!-- 實價登錄單價（客戶端口徑：車位以成交價扣除、不扣露臺） -->
                          <div v-if="registeredUnitPrice !== null" class="deal-ledger-row registered">
                            <span class="dl-label">實登單價 <span class="dl-tag">客戶端</span></span>
                            <span class="dl-unit">{{ formatNumber(registeredUnitPrice, 2) }}</span>
                          </div>
                          <div v-if="registeredUnitPrice !== null && registeredUnitFormula" class="deal-ledger-sub registered">
                            <span class="dls-unit">{{ registeredUnitFormula }}</span>
                          </div>
                        </div>
                        <!-- 車位明細：檢視模式可直接點開「選擇車位」介面修改，確認後立即寫入（免進修改銷控） -->
                        <div v-if="assignedParkingLots.length || canQuickPickParking" class="parking-deal-block">
                          <div class="parking-deal-summary"
                            :class="{ 'parking-deal-summary--clickable': canQuickPickParking }"
                            :title="canQuickPickParking ? '點擊開啟選擇車位介面' : ''"
                            @click="canQuickPickParking && openQuickParkingPicker()">
                            <span class="parking-deal-title">車位明細
                              <span class="parking-deal-count">{{ assignedParkingLots.length }} 個</span>
                            </span>
                            <v-btn v-if="canQuickPickParking" size="x-small" variant="tonal" color="primary"
                              prepend-icon="mdi-car-cog" :loading="isQuickParkingSaving"
                              @click.stop="openQuickParkingPicker">選擇車位</v-btn>
                          </div>
                          <div v-if="!assignedParkingLots.length" class="parking-deal-empty" @click="openQuickParkingPicker">
                            <v-icon size="16" class="mr-1">mdi-car-off</v-icon>尚未選擇車位，點此選擇
                          </div>
                          <div v-else class="parking-deal-table">
                            <div class="parking-deal-row head">
                              <span class="pd-id">車位</span>
                              <span class="pd-num">底價</span>
                              <span class="pd-num">成交</span>
                            </div>
                            <div v-for="(parking, index) in assignedParkingLots" :key="index" class="parking-deal-row">
                              <span class="pd-id">
                                <strong>{{ parking['車位編號'] }}</strong>
                                <small v-if="parking['車位尺寸']" class="pd-size">{{ parking['車位尺寸'] }}</small>
                              </span>
                              <span class="pd-num">{{ formatNumber(parking['車位底價']) }}</span>
                              <span class="pd-num pd-deal">{{ formatNumber(parking['車位成交價']) }}</span>
                            </div>
                            <div v-if="assignedParkingLots.length > 1" class="parking-deal-row foot">
                              <span class="pd-id">合計</span>
                              <span class="pd-num">{{ formatNumber(parkingTotalFloorPrice) }}</span>
                              <span class="pd-num pd-deal">{{ formatNumber(parkingTotalTransactionPrice) }}</span>
                            </div>
                          </div>
                        </div>
                        <!-- 🚗 加購或保留車位：綁定本戶但後台狀態非小訂／補足／簽約的車位，不計入成交／底價
                             版面比照上方車位明細，僅以琥珀色（逾期紅色）區隔；狀態 chip 與「編輯」可直接改車位 -->
                        <div v-if="flaggedParkings.length || canQuickPickParking" class="parking-deal-block parking-hold-block"
                          :class="{ 'parking-hold-block--overdue': flaggedParkingHasOverdue }">
                          <div class="parking-deal-summary"
                            :class="{ 'parking-deal-summary--clickable': canQuickPickParking }"
                            :title="canQuickPickParking ? '點擊開啟選擇加購或保留車位介面' : ''"
                            @click="canQuickPickParking && openHoldParkingPicker()">
                            <span class="parking-deal-title">加購或保留車位
                              <span class="parking-deal-count">{{ flaggedParkings.length }} 個</span>
                            </span>
                            <v-btn v-if="canQuickPickParking" size="x-small" variant="tonal" color="warning"
                              prepend-icon="mdi-car-clock" :loading="isHoldParkingSaving"
                              @click.stop="openHoldParkingPicker">選擇車位</v-btn>
                          </div>
                          <div v-if="!flaggedParkings.length" class="parking-deal-empty parking-hold-empty" @click="openHoldParkingPicker">
                            <v-icon size="16" class="mr-1">mdi-car-clock</v-icon>尚無加購或保留車位，點此選擇
                          </div>
                          <div v-else class="parking-deal-table">
                            <div class="parking-deal-row head">
                              <span class="pd-id">車位</span>
                              <span class="pd-num">底價</span>
                              <span class="pd-num">成交</span>
                              <span class="pd-act"></span>
                            </div>
                            <div v-for="entry in flaggedParkings" :key="entry.key" class="parking-deal-row"
                              :class="{ 'parking-hold-row--overdue': entry.overdue }">
                              <span class="pd-id">
                                <strong>{{ entry.spotId }}</strong>
                                <small v-if="entry.size" class="pd-size">{{ entry.size }}</small>
                                <v-chip size="x-small" variant="flat" :color="entry.tierMeta.color" class="text-white pd-hold-chip">{{ entry.status }}</v-chip>
                                <small v-if="entry.detailText" class="pd-hold-detail">{{ entry.detailText }}</small>
                              </span>
                              <span class="pd-num">{{ formatNumber(entry.floorPrice) }}</span>
                              <span class="pd-num pd-deal">{{ formatNumber(entry.dealPrice) }}</span>
                              <span class="pd-act">
                                <v-btn icon="mdi-pencil" size="x-small" variant="text" color="primary" title="編輯車位"
                                  @click="openParkingSpotEditor(entry.raw)"></v-btn>
                                <v-btn v-if="canQuickPickParking" icon="mdi-close-circle-outline" size="x-small" variant="text" color="error"
                                  title="釋出此車位（解除與本戶的綁定）" :disabled="isHoldParkingSaving"
                                  @click="askReleaseHeldParking(entry)"></v-btn>
                              </span>
                            </div>
                            <div v-if="flaggedParkings.length > 1" class="parking-deal-row foot">
                              <span class="pd-id">合計</span>
                              <span class="pd-num">{{ formatNumber(flaggedParkingFloorTotal) }}</span>
                              <span class="pd-num pd-deal">{{ formatNumber(flaggedParkingDealTotal) }}</span>
                              <span class="pd-act"></span>
                            </div>
                          </div>
                        </div>
                        <!-- 房土比：較少使用，降為區塊底部的次要列；展開才顯示依公式計算的房屋／土地價款 -->
                        <div class="deal-ratio">
                          <div class="deal-ratio-toggle" @click="showRatioBreakdown = !showRatioBreakdown">
                            <v-icon size="14">{{ showRatioBreakdown ? 'mdi-chevron-down' : 'mdi-chevron-right' }}</v-icon>
                            <span>房土比</span>
                            <v-chip v-if="ratioSum > 0 && Math.abs(ratioSum - 100) > 0.001"
                              size="x-small" color="error" variant="tonal" class="ml-1">
                              加總 {{ ratioSum }}% ≠ 100%
                            </v-chip>
                            <span class="deal-ratio-value">
                              房 <strong>{{ priceCalcSource?.housePriceRatio ?? 0 }}%</strong>
                              / 土 <strong>{{ priceCalcSource?.landPriceRatio ?? 0 }}%</strong>
                            </span>
                          </div>
                          <div v-if="showRatioBreakdown" class="deal-ratio-detail">
                            <template v-if="priceCalcResult.error">
                              <span class="text-error">{{ priceCalcResult.error }}</span>
                            </template>
                            <template v-else>
                              <span>房屋價款 <strong>{{ formatNumber(priceCalcResult.housePrice, priceCalcDecimals.house) }}</strong> 萬</span>
                              <span>土地價款 <strong>{{ formatNumber(priceCalcResult.landPrice, priceCalcDecimals.land) }}</strong> 萬</span>
                            </template>
                          </div>
                        </div>
                      </div>
                    </v-col>
                    <v-col cols="12" md="4">
                      <div class="info-section">
                        <div class="section-title section-title--flex">
                          <span>{{ unitData.unitId }} 銷售資訊</span>
                          <span class="section-title-right">
                            <span v-if="unitData.propertyType" class="section-title-tag">{{ unitData.propertyType }}</span>
                            <v-btn v-if="viewMode === 'sales'" size="x-small" variant="tonal" color="primary"
                              prepend-icon="mdi-pencil" class="section-edit-btn" title="只編輯銷售資訊"
                              @click="openSectionEditDialog('sales')">編輯</v-btn>
                          </span>
                        </div>

                        <!-- 銷控狀態：沿用建案設定的狀態色，與銷控表格一致 -->
                        <div class="sales-status-hero" :style="salesStatusHeroStyle">
                          <div class="sales-status-hero-label">
                            <v-icon size="16">mdi-flag-outline</v-icon>銷控狀態
                          </div>
                          <div class="sales-status-hero-value">{{ unitData.salesStatus_backend || '尚未設定' }}</div>
                        </div>

                        <!-- 銷售進度：小訂 → 補足 → 簽約 -->
                        <div class="sales-timeline">
                          <div v-for="(step, i) in salesTimelineSteps" :key="step.key" class="sales-timeline-step"
                            :class="{ done: step.done, current: step.current }">
                            <div class="sales-timeline-node">
                              <span class="sales-timeline-dot">
                                <v-icon v-if="step.done" size="12" color="#fff">mdi-check</v-icon>
                                <span v-else>{{ i + 1 }}</span>
                              </span>
                              <span v-if="i < salesTimelineSteps.length - 1" class="sales-timeline-line"></span>
                            </div>
                            <div class="sales-timeline-name">{{ step.label }}</div>
                            <div class="sales-timeline-date">{{ step.date }}</div>
                          </div>
                        </div>

                        <div class="info-dl">
                          <div class="info-dl-row">
                            <div class="info-dl-label"><v-icon size="16">mdi-account-tie-outline</v-icon>銷售人員</div>
                            <div class="info-dl-value">
                              <template v-if="viewSalespersons.length">
                                <span v-for="p in viewSalespersons" :key="p" class="info-person-chip">
                                  <v-icon size="14">mdi-account</v-icon>{{ p }}
                                </span>
                              </template>
                              <span v-else class="info-dl-empty">—</span>
                              <v-chip v-if="unitData?.noCommission === true" size="x-small" color="error" variant="tonal" class="ml-1">不可請佣</v-chip>
                            </div>
                          </div>
                          <div class="info-dl-row">
                            <div class="info-dl-label"><v-icon size="16">mdi-file-sign</v-icon>合約方式</div>
                            <div class="info-dl-value" :class="{ 'info-dl-empty': !unitData.contractType }">
                              {{ unitData.contractType || '—' }}
                            </div>
                          </div>
                          <div class="info-dl-row">
                            <div class="info-dl-label"><v-icon size="16">mdi-home-plus-outline</v-icon>是否首購</div>
                            <div class="info-dl-value">
                              <span v-if="unitData.isFirstTimeBuyer === true" class="info-bool yes">
                                <v-icon size="14">mdi-check-circle</v-icon>是
                              </span>
                              <span v-else-if="unitData.isFirstTimeBuyer === false" class="info-bool no">
                                <v-icon size="14">mdi-minus-circle-outline</v-icon>否
                              </span>
                              <span v-else class="info-dl-empty">—</span>
                            </div>
                          </div>
                          <div class="info-dl-row">
                            <div class="info-dl-label"><v-icon size="16">mdi-barcode</v-icon>申報書序號</div>
                            <div class="info-dl-value mono" :class="{ 'info-dl-empty': !unitData.reportNo }">
                              {{ unitData.reportNo || '—' }}
                            </div>
                          </div>
                          <div class="info-dl-row">
                            <div class="info-dl-label"><v-icon size="16">mdi-tag-multiple-outline</v-icon>文字標籤</div>
                            <div class="info-dl-value">
                              <div v-if="viewUnitTags.length > 0" class="d-flex flex-wrap ga-1">
                                <v-chip
                                  v-for="(tag, i) in viewUnitTags"
                                  :key="i"
                                  size="x-small"
                                  label
                                  class="font-weight-bold"
                                  :style="{ backgroundColor: tag.bgColor, color: tag.textColor }"
                                >{{ tag.text }}</v-chip>
                              </div>
                              <span v-else class="info-dl-empty">—</span>
                            </div>
                          </div>
                        </div>

                        <!-- 介紹費／贈品：檢視模式即可 CRUD，附件存戶別 Drive 資料夾；報價模式不顯示 -->
                        <template v-if="viewMode === 'sales'">
                          <v-divider class="my-2"></v-divider>
                          <UnitFeeGiftPanel
                            :referral-fees="viewReferralFees"
                            :gifts="viewGifts"
                            :unit-documents="viewUnitDocuments"
                            :project-id="projectId"
                            :unit-id="unitData.unitId"
                            :drive-folder-url="unitData.driveFolderUrl || ''"
                            :legacy-referrer="{ name: unitData.referrerName || '', phone: unitData.referrerPhone || '' }"
                            :operator="feeGiftOperator"
                            :persist-handler="persistFeeGifts"
                            :upload-handler="handleUploadUnitDocument"
                          />
                        </template>

                        <!-- ✅ 備註（留言式）：檢視模式即可 CRUD，不必進「修改銷控」 -->
                        <v-divider class="my-2"></v-divider>
                        <RemarkNotesPanel
                          :key="panelOpenKey"
                          :notes="viewRemarkNotes"
                          :legacy-remarks="viewLegacyRemarks"
                          :persist-handler="persistRemarkNotes"
                          :storage-path-prefix="remarkNotesStoragePrefix"
                        />
                      </div>
                    </v-col>
                    <v-col cols="12" md="4">
                      <div class="info-section">
                        <div class="section-title section-title--flex">
                          <span>{{ unitData.unitId }} 買方資訊</span>
                          <span class="section-title-right">
                            <span v-if="viewCoBuyers.length" class="section-title-tag indigo">
                              <v-icon size="13">mdi-account-multiple-outline</v-icon>共同買方 {{ viewCoBuyers.length }}
                            </span>
                            <v-btn v-if="viewMode === 'sales'" size="x-small" variant="tonal" color="indigo"
                              prepend-icon="mdi-pencil" class="section-edit-btn" title="只編輯買方資訊"
                              @click="openSectionEditDialog('buyer')">編輯</v-btn>
                          </span>
                        </div>

                        <!-- ✅ 檢視模式即可操作：從客資卡導入買方（免進修改銷控）／開啟該戶客戶資料卡的匯出文件 -->
                        <div v-if="viewMode === 'sales'" class="buyer-actions">
                          <v-btn
                            size="small"
                            variant="tonal"
                            color="indigo"
                            rounded="lg"
                            prepend-icon="mdi-card-account-details-outline"
                            class="buyer-actions__btn"
                            @click="isBuyerImportOpen = true"
                          >客資卡導入</v-btn>
                          <v-btn
                            size="small"
                            variant="tonal"
                            color="primary"
                            rounded="lg"
                            prepend-icon="mdi-file-export-outline"
                            class="buyer-actions__btn"
                            @click="isCustomerCardDialogOpen = true"
                          >客戶資料卡</v-btn>
                        </div>

                        <!-- 官方 LINE 綁定狀態（本案有設定官方帳號才會顯示） -->
                        <UnitLineBinding
                          v-if="viewMode === 'sales' && projectId && unitData.unitId"
                          :project-id="projectId"
                          :unit-id="String(unitData.unitId)"
                          :buyer-key="lineBindingBuyerKey"
                          @review="isBuyerImportOpen = true"
                        />

                        <!-- 尚無買方：空狀態，避免整欄都是「-」 -->
                        <div v-if="!hasBuyerInfo" class="buyer-empty">
                          <v-icon size="32" color="#b0bec5">mdi-account-off-outline</v-icon>
                          <div class="buyer-empty-title">尚未填寫買方資料</div>
                          <div class="buyer-empty-hint">
                            {{ viewMode === 'sales' ? '可按「客資卡導入」直接帶入，或進入「修改銷控」→ 買方資訊建立' : '進入「修改銷控」→ 買方資訊即可建立' }}
                          </div>
                        </div>

                        <template v-else>
                          <!-- 主買方：姓名＋可直接撥打（EMAIL 在下方欄位，可直接寄信） -->
                          <div class="buyer-hero">
                            <div class="buyer-avatar">{{ buyerInitial }}</div>
                            <div class="buyer-hero-main">
                              <div class="buyer-name" :class="{ 'info-dl-empty': !unitData.buyerName }">
                                {{ unitData.buyerName || '未填姓名' }}
                              </div>
                              <div class="buyer-contact">
                                <a v-if="unitData.buyerPhone" :href="`tel:${unitData.buyerPhone}`" class="buyer-contact-link">
                                  <v-icon size="15">mdi-phone-outline</v-icon>{{ unitData.buyerPhone }}
                                </a>
                                <span v-else class="buyer-contact-link muted">
                                  <v-icon size="15">mdi-phone-outline</v-icon>未填電話
                                </span>
                              </div>
                            </div>
                          </div>

                          <div class="info-dl">
                            <div class="info-dl-row">
                              <div class="info-dl-label"><v-icon size="16">mdi-email-outline</v-icon>買方EMAIL</div>
                              <div class="info-dl-value">
                                <a v-if="unitData.buyerEmail" :href="`mailto:${unitData.buyerEmail}`" class="info-dl-link">{{ unitData.buyerEmail }}</a>
                                <span v-else class="info-dl-empty">—</span>
                              </div>
                            </div>
                            <div class="info-dl-row">
                              <div class="info-dl-label"><v-icon size="16">mdi-card-account-details-outline</v-icon>身分證號</div>
                              <div class="info-dl-value mono" :class="{ 'info-dl-empty': !unitData.buyerIdNumber }">
                                {{ unitData.buyerIdNumber || '—' }}
                              </div>
                            </div>
                            <div class="info-dl-row">
                              <div class="info-dl-label"><v-icon size="16">mdi-cake-variant-outline</v-icon>出生年月日</div>
                              <div class="info-dl-value">
                                <template v-if="unitData.buyerDateOfBirth">
                                  <span class="mono">{{ formatDate(unitData.buyerDateOfBirth) }}</span>
                                  <span class="info-dl-sub">{{ formatROCDate(unitData.buyerDateOfBirth) }}</span>
                                </template>
                                <span v-else class="info-dl-empty">—</span>
                              </div>
                            </div>
                            <div class="info-dl-row">
                              <div class="info-dl-label"><v-icon size="16">mdi-mailbox-outline</v-icon>通訊地址</div>
                              <div class="info-dl-value addr" :class="{ 'info-dl-empty': buyerMailingAddress === '-' }">
                                {{ buyerMailingAddress === '-' ? '—' : buyerMailingAddress }}
                              </div>
                            </div>
                            <div class="info-dl-row">
                              <div class="info-dl-label"><v-icon size="16">mdi-home-city-outline</v-icon>戶籍地址</div>
                              <div class="info-dl-value addr" :class="{ 'info-dl-empty': buyerPermanentAddress === '-' }">
                                <template v-if="buyerPermanentAddress === '-'">—</template>
                                <template v-else>
                                  {{ buyerPermanentAddress }}
                                  <span v-if="isPermanentSameAsMailing" class="info-dl-sub">同通訊地址</span>
                                </template>
                              </div>
                            </div>
                          </div>
                        </template>

                        <!-- ✅ 共同買方（coBuyers）唯讀摘要：改為卡片、逐欄呈現 -->
                        <template v-if="viewCoBuyers.length">
                          <div class="cobuyer-title">
                            <v-icon size="16" class="mr-1">mdi-account-multiple-outline</v-icon>
                            共同買方
                            <span class="cobuyer-title-count">{{ viewCoBuyers.length }} 位</span>
                          </div>
                          <div v-for="(cb, i) in viewCoBuyers" :key="i" class="cobuyer-card">
                            <div class="cobuyer-head">
                              <span class="cobuyer-index">{{ i + 1 }}</span>
                              <span class="cobuyer-name" :class="{ 'info-dl-empty': !cb.name }">{{ cb.name || '未填姓名' }}</span>
                            </div>
                            <div class="cobuyer-rows">
                              <a v-if="cb.phone" :href="`tel:${cb.phone}`" class="cobuyer-row link">
                                <v-icon size="14">mdi-phone-outline</v-icon><span>{{ cb.phone }}</span>
                              </a>
                              <div v-if="cb.idNumber" class="cobuyer-row">
                                <v-icon size="14">mdi-card-account-details-outline</v-icon><span class="mono">{{ cb.idNumber }}</span>
                              </div>
                              <a v-if="cb.email" :href="`mailto:${cb.email}`" class="cobuyer-row link">
                                <v-icon size="14">mdi-email-outline</v-icon><span>{{ cb.email }}</span>
                              </a>
                              <div v-if="cb.dateOfBirth" class="cobuyer-row">
                                <v-icon size="14">mdi-cake-variant-outline</v-icon><span>{{ formatROCDate(cb.dateOfBirth) }}</span>
                              </div>
                              <div v-if="coBuyerAddress(cb)" class="cobuyer-row">
                                <v-icon size="14">mdi-mailbox-outline</v-icon><span>{{ coBuyerAddress(cb) }}</span>
                              </div>
                              <div v-if="!cb.phone && !cb.idNumber && !cb.email && !cb.dateOfBirth && !coBuyerAddress(cb)"
                                class="cobuyer-row info-dl-empty">
                                <v-icon size="14">mdi-information-outline</v-icon><span>僅填寫姓名</span>
                              </div>
                            </div>
                          </div>
                        </template>
                      </div>
                    </v-col>
                  </v-row>

                  <!-- 繳款紀錄／上傳文件已移至獨立分頁；這裡保留快速入口與摘要，一眼看到筆數並可直接切換 -->
                  <div v-if="viewMode === 'sales'" class="unit-quick-links mt-2">
                    <button type="button" class="unit-quick-link unit-quick-link--payments" @click="tab = 'payments'">
                      <v-icon size="20" color="teal-darken-1">mdi-receipt-text-outline</v-icon>
                      <span class="unit-quick-link__body">
                        <span class="unit-quick-link__title">繳款紀錄</span>
                        <span class="unit-quick-link__meta">{{ viewPaymentMeta }}</span>
                      </span>
                      <v-icon size="18" color="grey">mdi-chevron-right</v-icon>
                    </button>
                    <button type="button" class="unit-quick-link unit-quick-link--documents" @click="tab = 'documents'">
                      <v-icon size="20" color="indigo">mdi-file-upload-outline</v-icon>
                      <span class="unit-quick-link__body">
                        <span class="unit-quick-link__title">上傳文件</span>
                        <span class="unit-quick-link__meta">{{ viewUnitDocuments.length ? `${viewUnitDocuments.length} 份文件` : '尚無文件，點此上傳' }}</span>
                      </span>
                      <v-icon size="18" color="grey">mdi-chevron-right</v-icon>
                    </button>
                  </div>

                  <!-- ✅ 檢視模式：從客戶資料卡導入買方（套用即直寫 Firestore，不必進修改銷控） -->
                  <CustomerCardImportDialog
                    v-if="isBuyerImportOpen"
                    v-model:show="isBuyerImportOpen"
                    :project-id="projectId"
                    :unit-id="unitData.unitId || ''"
                    :current-data="unitData"
                    :existing-co-buyers="viewCoBuyers"
                    @apply="handleViewBuyerImportApply"
                  />

                  <!-- ✅ 檢視模式：該戶別客戶資料卡 → 直接進入匯出文件畫面 -->
                  <UnitCustomerCardDialog
                    v-if="isCustomerCardDialogOpen"
                    v-model:show="isCustomerCardDialogOpen"
                    :project-id="projectId"
                    :project-name="projectName"
                    :unit-id="unitData.unitId || ''"
                  />
                </div>
              </div>
              <div v-else class="text-center pa-5">
                <p>沒有可顯示的資料。</p>
              </div>
            </template>
          </v-window-item>

          <!-- 繳款紀錄分頁（檢視模式：免進編輯模式即可新增/編輯/刪除，即時儲存）；點開才建立 -->
          <v-window-item value="payments">
            <div v-if="unitData" class="pa-2 unit-subtab">
              <PaymentRecordsPanel
                :key="panelOpenKey"
                :model-value="viewPaymentRecords"
                :editable="false"
                :default-expanded="true"
                :allow-quick-add="true"
                :quick-add-handler="handleQuickAddPaymentRecord"
                :quick-update-handler="handleQuickUpdatePaymentRecord"
                :quick-delete-handler="handleQuickDeletePaymentRecord"
                :total-price-wan="grandTotalTransactionPrice"
                :unit-id="unitData.unitId || ''"
                :drive-folder-url="unitData.driveFolderUrl || ''"
                :project-id="projectId"
                :unit-data="unitData"
                :contract-doc-open="contractDocDialog"
                @open-contract-doc="openContractDoc"
                @plans-saved="emit('data-updated')"
              />
            </div>
          </v-window-item>

          <!-- 上傳文件分頁（即時儲存至戶別 Drive 資料夾，SPEC_UnitDocumentUpload.md） -->
          <v-window-item value="documents">
            <div v-if="unitData" class="pa-2 unit-subtab">
              <UnitDocumentsPanel
                :key="panelOpenKey"
                ref="unitDocumentsPanelRef"
                :model-value="viewUnitDocuments"
                :project-id="projectId"
                :unit-id="unitData.unitId || ''"
                :drive-folder-url="unitData.driveFolderUrl || ''"
                :upload-handler="handleUploadUnitDocument"
                :rename-handler="handleRenameUnitDocument"
                :delete-handler="handleDeleteUnitDocument"
              />
            </div>
          </v-window-item>

          <!-- 退戶紀錄分頁：本戶歷次退戶回顧；點開才建立，分頁筆數 badge 由 loadCancelledCount 另外取得 -->
          <v-window-item value="cancelled">
            <div class="pa-2 unit-subtab">
              <UnitCancelledHistoryPanel
                :key="panelOpenKey"
                :show="show && viewMode === 'sales'"
                :project-id="projectId"
                :unit-id="unitData?.unitId || ''"
                @count="unitCancelledCount = $event"
                @restored="onUnitCancelledRestored"
                @price-updated="emit('data-updated')"
              />
            </div>
          </v-window-item>

          <v-window-item value="aiAssistant">
            <!-- ✅ 銷控 AI 智能助理：共用對話元件，帶入目前戶別作為上下文（docs/銷控AI智能助理-spec.md §2 #17） -->
            <div class="unit-ai-chat">
              <SalesAiChat v-if="tab === 'aiAssistant' && canUseSalesAi" :project-id="projectId" :project-name="projectName" :unit-id="unitData?.unitId || null" @notify="onAiNotify" />
            </div>
          </v-window-item>

        </v-window>
      </v-card-text>

      <div class="footer-section custom-footer">

        <v-divider></v-divider>

        <v-card-actions>

          <template v-if="!isMobile">
            <template v-if="isEditing">
              <v-spacer></v-spacer>
              <v-btn color="grey-darken-1" variant="text" @click="cancelEditing">取消</v-btn>
              <v-btn color="success" variant="flat" @click="saveChanges" :loading="isSaving" size="large">儲存變更</v-btn>
            </template>
            <template v-else>
              <!-- ✅ [整合] 次要功能收進下拉選單（文件／管理），底部列只保留主要操作，清爽好辨識 -->
              <v-menu v-for="group in unitToolGroups" :key="group.title" location="top" offset="6">
                <template v-slot:activator="{ props: menuProps }">
                  <v-btn v-bind="menuProps" variant="tonal" color="grey-darken-3" class="unit-tool-menu-btn"
                    :prepend-icon="group.icon" append-icon="mdi-chevron-down">
                    {{ group.menuLabel }}
                  </v-btn>
                </template>
                <v-list density="comfortable" class="unit-tool-menu-list">
                  <v-list-subheader>{{ group.title }}</v-list-subheader>
                  <v-list-item v-for="tool in group.tools" :key="tool.label" :prepend-icon="tool.icon"
                    :title="tool.label" :subtitle="tool.hint || undefined" :disabled="tool.disabled"
                    :base-color="tool.color || undefined" @click="tool.action()" />
                </v-list>
              </v-menu>
              <v-spacer></v-spacer>
              <v-btn color="success" variant="flat" @click="handleAddToQuote" :disabled="!canAddToQuote">
                <v-icon left>mdi-home-plus-outline</v-icon>
                {{ addToQuoteButtonText }}
              </v-btn>
              <v-btn v-if="viewMode === 'sales'" color="secondary" variant="tonal" @click="openPaymentSettings">
                <v-icon left>mdi-cash-register</v-icon>
                付款表設定
              </v-btn>
              <v-btn v-if="viewMode === 'sales'" color="deep-purple" variant="tonal" @click="openContractDoc">
                <v-icon left>mdi-file-document-edit-outline</v-icon>
                合約製作設定
              </v-btn>
              <v-btn color="primary" variant="text" @click="close">關閉</v-btn>
            </template>
          </template>

          <template v-if="isMobile">
            <div class="d-flex justify-space-around w-100 mobile-actions-container">

              <template v-if="isEditing">
                <v-btn stacked variant="text" @click="cancelEditing" class="flex-grow-1">
                  <v-icon>mdi-cancel</v-icon>
                  <span class="text-caption">取消</span>
                </v-btn>
                <v-btn stacked variant="text" color="success" @click="saveChanges" :loading="isSaving"
                  class="flex-grow-1">
                  <v-icon>mdi-check-circle-outline</v-icon>
                  <span class="text-caption">儲存</span>
                </v-btn>
              </template>
              <template v-else>
                <!-- 主要操作：加入報價 -->
                <v-btn stacked variant="text" color="success" class="flex-grow-1" @click="handleAddToQuote"
                  :disabled="!canAddToQuote">
                  <v-icon>mdi-plus-box-outline</v-icon>
                  <span class="text-caption">{{ addToQuoteButtonText }}</span>
                </v-btn>
                <!-- 主要操作：付款表設定 -->
                <v-btn v-if="viewMode === 'sales'" stacked variant="text" class="flex-grow-1"
                  @click="openPaymentSettings">
                  <v-icon>mdi-cash-register</v-icon>
                  <span class="text-caption">付款表</span>
                </v-btn>
                <!-- 主要操作：合約製作設定 -->
                <v-btn v-if="viewMode === 'sales'" stacked variant="text" class="flex-grow-1"
                  @click="openContractDoc">
                  <v-icon>mdi-file-document-edit-outline</v-icon>
                  <span class="text-caption">合約製作</span>
                </v-btn>
                <!-- 📱 [改版] 更多操作：改為底部功能面板（比照銷控系統樣式，遮罩可擋點擊穿透） -->
                <v-btn v-if="unitToolGroups.length > 0" stacked variant="text" class="flex-grow-1"
                  @click="isUnitToolsSheetOpen = true">
                  <v-icon>mdi-apps</v-icon>
                  <span class="text-caption">功能</span>
                </v-btn>
                <!-- 關閉 -->
                <v-btn stacked variant="text" class="flex-grow-1" @click="close">
                  <v-icon>mdi-close</v-icon>
                  <span class="text-caption">關閉</span>
                </v-btn>
              </template>
            </div>
          </template>

        </v-card-actions>
      </div>
    </v-card>
  </v-dialog>

  <!-- 📱 [新增] 戶別資訊「更多功能」底部面板：分群圖示磚，比照銷控系統底部面板樣式（可下滑或按 X 關閉） -->
  <MobileBottomSheet v-model="isUnitToolsSheetOpen" icon="mdi-apps" :title="`${unitData?.unitId || ''} 更多功能`">
      <div v-for="group in unitToolGroups" :key="group.title" class="mobile-sheet-section">
        <div class="mobile-sheet-label">{{ group.title }}</div>
        <div class="mobile-tool-grid">
          <button
            v-for="tool in group.tools"
            :key="tool.label"
            type="button"
            class="mobile-tool"
            :class="{ 'mobile-tool--disabled': tool.disabled, [`text-${tool.color}`]: !!tool.color }"
            @click="runUnitToolAction(tool.action)"
          >
            <span class="mobile-tool-icon"><v-icon size="22">{{ tool.icon }}</v-icon></span>
            <span class="mobile-tool-label">{{ tool.label }}</span>
          </button>
        </div>
      </div>
  </MobileBottomSheet>

  <CancelPurchaseDialog :show="showCancelDialog" @update:show="showCancelDialog = $event" title="確認辦理退戶"
    :message="cancelDialogMessage" confirm-text="確認退戶" confirm-color="error" :loading="isSaving"
    :project-id="projectId" :unit-id="unitData?.unitId || ''"
    @confirm="handleConfirmCancelPurchase" @cancel="showCancelDialog = false" />

  <RealPriceReportExportDialog
    v-if="showRealPriceReportDialog"
    :show="showRealPriceReportDialog"
    :project-id="projectId"
    :project-name="projectName"
    :unit-data="enrichedUnitData || unitData"
    :price-formulas="priceFormulas"
    @update:show="showRealPriceReportDialog = $event" />

  <ConfirmationDialog :show="showPriceChangeDialog" @update:show="showPriceChangeDialog = $event" title="確認變更價格"
    message="您已修改房屋表價或房屋底價，是否確定要變更並儲存？" confirm-text="確定儲存" confirm-color="primary" :loading="isSaving"
    @confirm="executeSaveChanges" @cancel="showPriceChangeDialog = false" />

  <SalesStatusNotifyDialog
    :show="notifyDialog.show" @update:show="notifyDialog.show = $event"
    :project-id="notifyDialog.projectId" :project-name="notifyDialog.projectName"
    :unit-id="notifyDialog.unitId"
    :old-status="notifyDialog.oldStatus" :new-status="notifyDialog.newStatus"
    :trigger-type="notifyDialog.triggerType" :operator-name="notifyDialog.operatorName"
    :recipients="notifyDialog.recipients"
    @finished="onNotifyFinished" />

  <!-- 🚗 編輯車位資訊：沿用車位銷控管理／車位圖的共用編輯元件與更新邏輯 -->
  <ParkingSpotEditDialog v-model="showParkingSpotEditor"
    :parking="editingParkingSpot" :tier-overrides="parkingTierOverrides" @saved="handleParkingSpotSaved" />
  <!-- 成交總覽「車位明細」直接開啟選擇車位介面（檢視模式；確認後立即寫入車位與戶別文件） -->
  <ParkingEditModal v-if="quickParkingPickerMounted" v-model:show="isQuickParkingPickerOpen"
    :allParkingData="allData['車位'] || []" :initialSelectedParking="quickParkingInitial"
    mode="sales" :unit-id="unitData?.unitId || ''" :project-id="projectId" :sales-control-view-mode="props.viewMode"
    @confirm="handleQuickParkingConfirm" @request-open-slide="$emit('request-open-slide')" />
  <!-- 🚗 成交總覽「加購或保留車位」→ 保留模式選車位（每個車位可指定後台狀態；確認後立即寫入車位文件） -->
  <ParkingEditModal v-if="holdParkingPickerMounted" v-model:show="isHoldParkingPickerOpen"
    :allParkingData="allData['車位'] || []" :initialSelectedParking="holdParkingInitial"
    :project-id="projectId" :unit-id="unitData?.unitId || ''" mode="sales" hold-mode
    :hold-status-options="holdStatusOptions" :hold-default-status="holdDefaultStatus"
    :tier-overrides="parkingTierOverrides" :hold-default-reserved-by="unitData?.buyerName || ''"
    @confirm="handleHoldParkingConfirm" @request-open-slide="$emit('request-open-slide')" />
  <ConfirmationDialog :show="releaseHoldDialog.show" @update:show="releaseHoldDialog.show = $event" title="釋出車位"
    :message="releaseHoldDialog.message" confirm-text="確定釋出" confirm-color="error" :loading="isHoldParkingSaving"
    @confirm="confirmReleaseHeldParking" @cancel="releaseHoldDialog.show = false" />

  <!-- 區塊編輯對話框：戶別資訊留在原地，只彈出該區塊的編輯表單（標題列可拖曳；儲存走同一套整份寫入流程） -->
  <v-dialog v-if="sectionEditDialog.show" :model-value="true" @update:model-value="v => { if (!v) cancelSectionEdit(); }"
    :max-width="isMobile ? '100%' : '1000px'" :fullscreen="isMobile" scrollable persistent no-click-animation>
    <v-card class="section-edit-dialog">
      <v-card-title v-dialog-drag class="section-edit-dialog__title d-flex align-center">
        <v-icon size="18" class="mr-2 section-edit-dialog__grip">mdi-drag-horizontal-variant</v-icon>
        <span class="font-weight-bold">{{ unitData?.unitId }} 編輯{{ sectionEditTitle }}</span>
        <span class="text-caption ml-2 section-edit-dialog__hint">其他欄位不受影響{{ isMobile ? '' : '，按住標題可拖曳' }}</span>
        <v-spacer />
        <v-btn icon="mdi-close" variant="text" size="small" @click="cancelSectionEdit" />
      </v-card-title>
      <v-card-text class="pt-3 section-edit-dialog__body">
        <SalesInfoForm v-if="editingData" v-model="editingData" :statusOptions="statusOptions"
          :personnelOptions="personnelOptions" :allSalesImages="allProjectImages"
          :allParkingData="allData['車位'] || []" :projectName="projectName" :project-id="projectId"
          :view-mode="props.viewMode" @request-open-slide="$emit('request-open-slide')"
          @parking-updated="handleParkingUpdate" :contractTypeOptions="props.contractTypes"
          :firstPurchaseOptions="firstPurchaseOptions" :planOptions="props.planOptions"
          :tag-suggestions="tagSuggestions"
          :remark-notes="viewRemarkNotes" :remark-legacy-remarks="viewLegacyRemarks"
          :remark-persist-handler="persistRemarkNotes" :remark-storage-prefix="remarkNotesStoragePrefix"
          :visible-sections="[sectionEditDialog.section]" />
      </v-card-text>
      <v-divider />
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" color="grey-darken-1" @click="cancelSectionEdit">取消</v-btn>
        <v-btn color="success" variant="flat" :loading="isSaving" @click="saveChanges">儲存變更</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <!-- ✅ 說明編輯（富文本 TipTap）：銷控模式專用；儲存即寫入 salesHouseholds.unitAnnotation -->
  <v-dialog v-model="annotationDialog.show" max-width="760px" :fullscreen="isMobile" persistent scrollable>
    <v-card class="d-flex flex-column">
      <v-card-title class="unit-annotation-dialog__title d-flex align-center">
        <v-icon class="mr-2">mdi-note-edit-outline</v-icon>{{ unitData ? unitData.unitId : '' }} 說明
        <v-spacer />
        <v-btn icon="mdi-close" variant="text" size="small" :disabled="annotationDialog.saving" @click="closeAnnotationEditor" />
      </v-card-title>
      <v-card-text class="pt-4 unit-annotation-dialog__body">
        <RichTextEditor v-if="annotationDialog.show" v-model="annotationDialog.html" :disabled="annotationDialog.saving" />
        <div class="text-caption text-grey mt-2">說明會顯示在戶別資訊最上方；報價系統可看到但不可修改。清空內容後儲存等同刪除。</div>
      </v-card-text>
      <v-divider />
      <v-card-actions>
        <v-btn v-if="viewAnnotation" variant="text" color="error" prepend-icon="mdi-delete-outline"
          :disabled="annotationDialog.saving" @click="deleteAnnotation">刪除說明</v-btn>
        <v-spacer />
        <v-btn variant="text" color="grey-darken-1" :disabled="annotationDialog.saving" @click="closeAnnotationEditor">取消</v-btn>
        <v-btn color="success" variant="flat" :loading="annotationDialog.saving" @click="saveAnnotation">儲存</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <PaymentSettings v-if="paymentSettingsDialog" :show="paymentSettingsDialog"
    @update:show="paymentSettingsDialog = $event" :unit-data="enrichedUnitData" :project-name="projectName"
    :project-id="projectId" :all-data="allData" :contract-types="props.contractTypes"
    @request-open-slide="$emit('request-open-slide')" @parking-updated="handleParkingUpdate" />

  <ContractDocDialog v-if="contractDocDialog" :show="contractDocDialog"
    @update:show="contractDocDialog = $event" :unit-data="enrichedUnitData" :project-name="projectName"
    :project-id="projectId" :all-data="allData" />

  <UnitImageFullscreenViewer v-model="fullscreenViewerDialog" v-model:index="currentImageIndex"
    :images="householdImages" :unit-data="unitData" :unit-price-text="calculatedUnitPrice"
    @panorama="openPanoramaViewer" />

  <!-- 全景圖：點圖直接進全景瀏覽；切到一般圖片或按「平面檢視」回全螢幕檢視 -->
  <PanoramaDialog v-model="panoramaDialog" v-model:index="currentImageIndex" :images="householdImages"
    @flat="openFlatViewer" />

  <!-- ✅ [新增] 備註圖片：全螢幕預覽 -->
  <v-dialog v-model="isFullscreenImageOpen" fullscreen hide-overlay transition="dialog-bottom-transition">
    <v-card class="price-remark-fullscreen-card" @click="isFullscreenImageOpen = false">
      <v-btn icon="mdi-close" size="large" color="white" variant="text"
        class="price-remark-fullscreen-close" @click.stop="isFullscreenImageOpen = false"></v-btn>
      <img v-if="fullscreenImageUrl" :src="fullscreenImageUrl" class="price-remark-fullscreen-img"
        @click.stop="isFullscreenImageOpen = false" />
    </v-card>
  </v-dialog>

</template>

<script setup>
import UnitImageFullscreenViewer from './UnitImageFullscreenViewer.vue';
import PanoramaDialog from './panorama/PanoramaDialog.vue';
import { panoramaTypeOf } from '@/utils/panorama';
import UnitImageGallery from './salesImages/UnitImageGallery.vue';
import { ref, reactive, watch, computed, defineProps, defineEmits, onUnmounted, onMounted, nextTick, defineAsyncComponent } from 'vue';
import { useDisplay } from 'vuetify';
import { useUserStore } from '@/store/user';
import { IMAGE_PROXY_BASE_URL, updateSalesData, cancelPurchase, updateParkingLot, paymentProofApi, unitDocumentApi, getCancelledPurchasesCached, scheduledUpdateApi } from '@/api';
import SalesInfoForm from './SalesInfoForm.vue';
import { normalizeSalespersons, formatSalespersons } from '@/utils/salespersonUtils';
import { getUnitTags, collectTagSuggestions, getContrastTextColor } from '@/utils/unitTags';
import { unitEffectLabel, unitEffectClass, unitEffectStyle } from '@/utils/unitEffects';
import { useStatusColorStore } from '@/store/statusColorStore';
import SalesAiChat from './salesAi/SalesAiChat.vue';
import LandParcelsPanel from './LandParcelsPanel.vue';
import PaymentRecordsPanel from './PaymentRecordsPanel.vue';
import { formatMonthDay, isPlannedRecord, isValidYmd, summarizePaymentRecords } from '@/utils/paymentRecordStatus';
import { paymentProofFileToBase64 } from '@/utils/paymentRecordActions';
import { paymentRowKind } from './payment/paymentEditRow';
import { dealTotalWan, resolveOwnedParkingSpots } from '@/utils/unitDealTotal';
import { resolveCancelledParkings } from '@/utils/cancelledParking';
import { parkingLineText, parkingStateLabel } from '@/utils/cancelledPurchaseUtils';
import UnitDocumentsPanel from './UnitDocumentsPanel.vue';
import RemarkNotesPanel from './RemarkNotesPanel.vue';
import UnitFeeGiftPanel from './UnitFeeGiftPanel.vue';
import { referrerSyncFields, netPriceDiff, netPremiumDeductYuan } from '@/utils/unitFeeGifts';
import UnitCancelledHistoryPanel from '@/components/UnitCancelledHistoryPanel.vue';
import { db } from '@/firebase';
import { doc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { buildRemarksSummary } from '@/utils/remarkNotes';
import { normalizeUnitAnnotation, sanitizeAnnotationHtml, isAnnotationHtmlEmpty } from '@/utils/unitAnnotation';
// ✅ [效能] 加註說明富文本編輯器（TipTap）只在開啟編輯時載入
const RichTextEditor = defineAsyncComponent(() => import('@/components/RichTextEditor.vue'));
import { computeHouseLandPrices, buildDefaultFormulas, isSpecialContractType } from '@/composables/usePriceFormula';
import { deriveTotalPrice, applyDerivedPrices } from '@/utils/priceDerive';
import { useQuoteStore } from '@/store/quoteStore';
import { getEffectiveQuoteFields } from '@/utils/quoteFieldVisibility';
import { toQuoteUnitData } from '@/utils/quoteUnitData';
import PaymentSettings from '@/views/PaymentSettings.vue';
// ✅ [效能] 合約製作彈窗（約 220KB）改為非同步載入；模板以 v-if 於開啟時建立，故安全
const ContractDocDialog = defineAsyncComponent(() => import('@/components/contractDoc/ContractDocDialog.vue'));
// ✅ 買方資訊區塊（檢視模式）：客資卡導入／客戶資料卡匯出文件，首次開啟才載入
const CustomerCardImportDialog = defineAsyncComponent(() => import('@/components/CustomerCardImportDialog.vue'));
const UnitCustomerCardDialog = defineAsyncComponent(() => import('@/components/UnitCustomerCardDialog.vue'));
const UnitLineBinding = defineAsyncComponent(() => import('@/components/customerLine/UnitLineBinding.vue'));
const ParkingEditModal = defineAsyncComponent(() => import('@/components/ParkingEditModal.vue'));
// 🚗 加購或保留車位 → 編輯車位（元件很小且 modelValue watcher 非 immediate，同步載入避免首開時漏帶資料）
import ParkingSpotEditDialog from '@/components/ParkingSpotEditDialog.vue';
import { classifyCommitment, COMMITMENT_TIERS, buildCommitmentOverrides, isPreparatoryParkingStatus, isDealParking } from '@/utils/salesStatusGroups';
import { buildHeldEntry, todayKey, toDateKey, addDaysKey, DEFAULT_RESERVATION_DAYS } from '@/composables/useParkingRatio';
import MobileBottomSheet from '@/components/MobileBottomSheet.vue';
import { vDialogDrag } from '@/composables/useDialogDrag';
import ConfirmationDialog from './ConfirmationDialog.vue';
import CancelPurchaseDialog from './CancelPurchaseDialog.vue';
import SalesStatusNotifyDialog from './SalesStatusNotifyDialog.vue';
import RealPriceReportExportDialog from './RealPriceReport/ExportDialog.vue';
import { useToast, POSITION } from 'vue-toastification';
import { useTapUnlock } from '@/composables/useTapUnlock';
// ✅ [效能] xlsx 只在匯出銷售資料時需要 → 動態載入，不隨戶別詳情 Modal 一起下載
const loadXLSX = () => import('xlsx');
import { storage } from '@/firebase';
import { ref as storageRef, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';

const userStore = useUserStore();
const showCancelDialog = ref(false);
const showPriceChangeDialog = ref(false); // ✅ [新增] 控制價格變更提醒框
const showRealPriceReportDialog = ref(false);

function openRealPriceReportDialog() {
  if (!props.unitData) {
    toast.error('無戶別資料可匯出');
    return;
  }
  if (!props.unitData.building) {
    toast.error('此戶別缺少棟別資訊，無法匯出實價登錄 JSON');
    return;
  }
  showRealPriceReportDialog.value = true;
}
const isPriceEditable = ref(false); // ✅ [新增] 控制價格欄位是否可編輯
// 🖥️ [新增] 電腦版「修改銷控」左側項目導覽：目前選取的區塊（手機版維持全部堆疊顯示）
const activeEditSection = ref('sales');
// 單區塊編輯：從檢視模式的「成交總覽／銷售資訊／買方資訊」直接進入，只顯示該區塊（null = 完整修改銷控）
// Why: 改一個欄位不必進整個修改銷控再找區塊；儲存仍走同一套整份寫入流程，其他欄位維持原值
const focusedEditSection = ref(null);
const focusedEditSectionTitle = computed(() => {
  const sec = (editSections.value || []).find(x => x.key === focusedEditSection.value);
  return sec ? sec.title : '';
});
// 📱 [新增] 手機版「修改銷控」分區快速切換：預設「全部」維持堆疊，點選分區只顯示該區塊，只改單一欄位免長捲動
const activeMobileEditSection = ref('all');

// 📱 [新增] 戶別資訊「更多功能」底部面板（取代原 v-menu，比照銷控系統底部面板樣式）
const isUnitToolsSheetOpen = ref(false);
const unitToolGroups = computed(() => {
  if (props.viewMode !== 'sales') return [];
  const d = props.unitData || {};
  const docs = [];
  if (d.driveFolderUrl) {
    docs.push({ icon: 'mdi-folder-google-drive', label: `${d.unitId} 資料夾`, action: () => window.open(d.driveFolderUrl, '_blank') });
  }
  if (d.contractDrawingFolderUrl) {
    docs.push({ icon: 'mdi-floor-plan', label: '合約分戶圖', action: () => window.open(d.contractDrawingFolderUrl, '_blank') });
  }
  // ✅ [上傳文件] 需先設定戶別資料夾位置；桌面選單直接停用並顯示提示，手機面板點擊時提示
  docs.push({
    icon: 'mdi-cloud-upload-outline', label: '上傳文件',
    disabled: !d.driveFolderUrl,
    hint: d.driveFolderUrl ? '' : '請先於修改銷控設定「戶別資料夾位置」',
    action: () => {
      if (!d.driveFolderUrl) { toast.warning('請先於修改銷控設定「戶別資料夾位置」'); return; }
      openDocumentsUpload();
    },
  });
  docs.push({ icon: 'mdi-microsoft-excel', label: '下載本戶資料', action: downloadExcel });
  const manage = [
    { icon: 'mdi-file-document-arrow-right-outline', label: '實價登錄', action: openRealPriceReportDialog },
  ];
  if (isSold.value) {
    manage.push({ icon: 'mdi-account-cancel-outline', label: '辦理退戶', color: 'error', action: openCancelPurchaseDialog });
  }
  return [
    { title: '文件與下載', menuLabel: '文件', icon: 'mdi-folder-outline', tools: docs },
    { title: '管理', menuLabel: '管理', icon: 'mdi-cog-outline', tools: manage },
  ];
});
// 面板關閉後再執行動作：等 overlay 移除，避免關閉瞬間點擊穿透誤觸下層內容
function runUnitToolAction(action) {
  isUnitToolsSheetOpen.value = false;
  setTimeout(() => action(), 150);
}

// ✅ [新增] 備註圖片：上傳/刪除狀態（延遲到儲存才動 Storage）
const PRICE_REMARK_MAX_IMAGES = 5;
const PRICE_REMARK_MAX_SIZE_MB = 5;
const PRICE_REMARK_ACCEPT_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const priceRemarkPendingFiles = ref([]); // 待上傳的本地檔案：{ previewId, file, previewUrl }
const priceRemarkPendingDeletions = ref([]); // 待刪除的已存在圖片：[{ url, path, ... }]
const priceRemarkFileInputRef = ref(null);
const isFullscreenImageOpen = ref(false);
const fullscreenImageUrl = ref('');

const savingText = ref('正在儲存變更');
const toast = useToast(); // ✅ [打勾] 2. 實例化 toast

// 1. [新增] 定義暫存變數
const tempParkingSelection = ref(null);      // 用於「付款表設定」暫存
const editingParkingSelection = ref(null);   // 用於「修改銷控」暫存；車位寫入成功或取消編輯才清除
// 車位寫入失敗重試用：已動過的車位。資料未刷新、戶別狀態已變或重新選車位時，仍能解除這些車位
const parkingCommitTouchedIds = new Set();
// 車位寫入失敗時先記住狀態變更通知：重試時後端已比對不出變更，重試成功才開通知對話框
let pendingStatusNotification = null;

function resetParkingCommitDraft() {
  editingParkingSelection.value = null;
  parkingCommitTouchedIds.clear();
  pendingStatusNotification = null;
}

// 🔐 [隱藏功能] 連續按 8 次 'a' 鍵來顯示已售不提供報價
const keySequence = ref('');
const showHiddenPriceQuote = ref(false);
// ✅ [報價顯示] 報價系統可見欄位（專案預設 + 本戶覆寫）；銷控模式一律可見
const quoteFields = computed(() => getEffectiveQuoteFields(props.unitData, props.project));
const qf = (key) => props.viewMode !== 'quote' || quoteFields.value[key] !== false;
// 報價模式下價格受限（已售或本戶隱藏總價）；8 連點解鎖可一併顯示
const isQuotePriceRestricted = computed(() =>
  props.viewMode === 'quote' && (props.unitData?.salesStatus_quote === '已售' || !qf('priceTotal'))
);

// 🔐 [隱藏功能] 手機版無鍵盤：連續點按「價格資訊的戶別」8 次，效果同連按 8 次 'a'
const { tap: tapUnlockPriceQuote } = useTapUnlock(() => {
  showHiddenPriceQuote.value = !showHiddenPriceQuote.value;
});
const handleKeyPress = (e) => {
  if (!props.show) return; // 視窗關閉時仍保留掛載，不處理按鍵
  if (e.key?.toLowerCase() === 'a') {
    keySequence.value += 'a';
    if (keySequence.value.length > 8) {
      keySequence.value = keySequence.value.slice(-8);
    }
    if (keySequence.value.length === 8 && keySequence.value === 'aaaaaaaa') {
      showHiddenPriceQuote.value = !showHiddenPriceQuote.value;
      keySequence.value = '';
    }
  } else {
    keySequence.value = '';
  }
};



// ── 🖥️ [新增] 電腦版「修改銷控」左側項目導覽 ──
// 左邊點項目、右邊只顯示對應內容；手機版不變（全部區塊由上而下堆疊）
// 編輯中的成交總價：改價或改車位即時反映，不依賴可能過時的 price_transaction_total
const editingDealTotalWan = computed(() => dealTotalWan(
  editingData.value,
  resolveOwnedParkingSpots(editingData.value, props.allData?.['車位']),
));
const SALES_FORM_SECTION_KEYS = ['sales', 'deal', 'buyer', 'system'];
const editSections = computed(() => {
  const d = editingData.value || {};
  const persons = Array.isArray(d.salesperson) ? d.salesperson.filter(Boolean).join('、') : (d.salesperson || '');
  const statusText = d.salesStatus_backend || '尚未設定狀態';
  const ratioH = Number(d.housePriceRatio) || 0;
  const ratioL = Number(d.landPriceRatio) || 0;
  const parcelCount = Array.isArray(d.landParcels) ? d.landParcels.length : 0;
  const paymentRows = Array.isArray(d.paymentRecords) ? d.paymentRecords : [];
  const paidRowCount = paymentRows.filter(r => paymentRowKind(r) === 'paid').length;
  const plannedRowCount = paymentRows.length - paidRowCount;
  const planCount = Array.isArray(d.availablePlans) ? d.availablePlans.length : 0;
  const imageCount = Array.isArray(d.salesImages) ? d.salesImages.length : 0;
  const tagCount = Array.isArray(d.unitTags) ? d.unitTags.length : 0;
  const effectName = unitEffectLabel(d.unitEffect); // ✅ 網格邊框特效範本名稱（無則空字串）
  return [
    {
      key: 'sales', title: '銷售資訊', icon: 'mdi-information-outline', color: 'primary',
      summary: persons ? `${statusText} · ${persons}` : statusText,
    },
    {
      key: 'deal', title: '成交資訊', icon: 'mdi-currency-usd', color: 'green-darken-2',
      summary: `成交總價 ${formatNumber(editingDealTotalWan.value)} 萬`,
    },
    {
      key: 'buyer', title: '買方資訊', icon: 'mdi-account-details', color: 'indigo',
      summary: d.buyerName ? d.buyerName : '尚未填寫買方',
    },
    {
      key: 'price', title: '價格設定', icon: 'mdi-cash-multiple', color: 'primary',
      summary: `表價 ${formatNumber(Number(d.price_list_house_total) || 0)} 萬`,
    },
    {
      key: 'ratio', title: '房土比', icon: 'mdi-chart-donut', color: 'deep-orange',
      summary: (ratioH + ratioL) > 0 ? `房 ${ratioH}% / 地 ${ratioL}%` : '尚未設定',
      // 加總 ≠ 100 會擋儲存，導覽列直接標紅提醒（該區塊可能沒被打開）
      alert: editingRatioSum.value !== 0 && Math.abs(editingRatioSum.value - 100) > 0.001,
    },
    {
      key: 'area', title: '面積與土地', icon: 'mdi-floor-plan', color: 'teal',
      summary: `${formatNumber(Number(d.area_house_ping) || 0, 2)} 坪 · 地號 ${parcelCount} 筆`,
    },
    {
      key: 'payments', title: '戶別繳款紀錄', icon: 'mdi-receipt-text-outline', color: 'teal-darken-2',
      summary: [
        paidRowCount > 0 ? `已繳 ${paidRowCount} 筆` : '',
        plannedRowCount > 0 ? `預計 ${plannedRowCount} 筆` : '',
      ].filter(Boolean).join('・') || '尚無紀錄',
    },
    {
      key: 'system', title: '系統設定', icon: 'mdi-cog-outline', color: 'blue-grey-darken-1',
      summary: (planCount + imageCount + tagCount) > 0 || effectName || d.allowNegotiation === false
        ? `${d.allowNegotiation === false ? '不可議價 · ' : ''}方案 ${planCount} · 圖片 ${imageCount} · 標籤 ${tagCount}${effectName ? ` · 特效 ${effectName}` : ''}`
        : '議價開關 · 可選方案 · 戶別圖片 · 文字標籤 · 邊框特效',
    },
  ];
});
// 📱 手機版：預設「全部」堆疊顯示，選了分區則只顯示該區塊；電腦版只顯示左側選取項目
function isEditSectionVisible(key) {
  if (isMobile.value) {
    return activeMobileEditSection.value === 'all' || activeMobileEditSection.value === key;
  }
  return activeEditSection.value === key;
}
const isSalesFormVisible = computed(() => {
  if (isMobile.value) {
    return activeMobileEditSection.value === 'all' || SALES_FORM_SECTION_KEYS.includes(activeMobileEditSection.value);
  }
  return SALES_FORM_SECTION_KEYS.includes(activeEditSection.value);
});
// 傳給 SalesInfoForm：null = 全部區塊（手機版「全部」），否則只顯示選取的那一欄
const salesFormVisibleSections = computed(() => {
  if (isMobile.value) {
    return activeMobileEditSection.value === 'all' ? null : [activeMobileEditSection.value];
  }
  return [activeEditSection.value];
});

// ✅ [新增] 編輯模式即時提示 - 配套價格（＝成交總價 − 配套房屋總價，與合約製作／付款表同口徑）
const editingPackagePriceHint = computed(() => {
  const total = editingDealTotalWan.value;
  const packageDeal = Number(editingData.value?.price_package_deal) || 0;
  if (!packageDeal) return '避開高價住宅門檻時填寫，未填則不啟用配套拆分';
  return `配套價格: ${formatNumber(total - packageDeal, 2)} 萬（成交總價 ${formatNumber(total, 2)} − 配套房屋總價）`;
});

// 💰 編輯模式：房屋總表價／總底價一律由明細衍生（房屋＋露臺），輸入框唯讀顯示這兩個值
const editingListTotal = computed(() =>
  deriveTotalPrice(editingData.value?.price_list_house_only, editingData.value?.price_list_terrace));
const editingFloorTotal = computed(() =>
  deriveTotalPrice(editingData.value?.price_floor_house_only, editingData.value?.price_floor_terrace));
const editingListTotalDisplay = computed(() =>
  editingListTotal.value === null ? '' : formatNumber(editingListTotal.value, 2));
const editingFloorTotalDisplay = computed(() =>
  editingFloorTotal.value === null ? '' : formatNumber(editingFloorTotal.value, 2));

// ✅ [新增] 編輯模式即時計算 - 表價單價（採衍生後的總表價）
const editingListUnitPrice = computed(() => {
  if (!editingData.value) return '0.00';
  const price = Number(editingListTotal.value) || 0;
  const area = Number(editingData.value.area_house_ping) || 0;
  return area > 0 ? (price / area).toFixed(2) : '0.00';
});

// ✅ 編輯模式即時計算 - 房屋(不含露臺)表價單價
const editingListHouseOnlyUnitPrice = computed(() => {
  if (!editingData.value) return '0.00';
  const price = Number(editingData.value.price_list_house_only) || 0;
  const area = Number(editingData.value.area_house_ping) || 0;
  return area > 0 ? (price / area).toFixed(2) : '0.00';
});

// ✅ 編輯模式即時計算 - 露臺表價單價
const editingListTerraceUnitPrice = computed(() => {
  if (!editingData.value) return '0.00';
  const price = Number(editingData.value.price_list_terrace) || 0;
  const area = Number(editingData.value.area_terrace_ping) || 0;
  return area > 0 ? (price / area).toFixed(2) : '0.00';
});

// ✅ [新增] 編輯模式即時計算 - 底價單價
const editingFloorUnitPrice = computed(() => {
  if (!editingData.value) return '0.00';
  const price = Number(editingFloorTotal.value) || 0;
  const area = Number(editingData.value.area_house_ping) || 0;
  return area > 0 ? (price / area).toFixed(2) : '0.00';
});

// ✅ 編輯模式即時計算 - 房屋(不含露臺)底價單價
const editingFloorHouseOnlyUnitPrice = computed(() => {
  if (!editingData.value) return '0.00';
  const price = Number(editingData.value.price_floor_house_only) || 0;
  const area = Number(editingData.value.area_house_ping) || 0;
  return area > 0 ? (price / area).toFixed(2) : '0.00';
});

// ✅ 編輯模式即時計算 - 露臺底價單價
const editingFloorTerraceUnitPrice = computed(() => {
  if (!editingData.value) return '0.00';
  const price = Number(editingData.value.price_floor_terrace) || 0;
  const area = Number(editingData.value.area_terrace_ping) || 0;
  return area > 0 ? (price / area).toFixed(2) : '0.00';
});


const isSold = computed(() => {
  return props.unitData && props.unitData.salesStatus_backend;
});

const cancelDialogMessage = computed(() => {
  if (!props.unitData) return '您確定要辦理退戶嗎？';

  const unitId = `【${props.unitData.unitId}】`;
  const buyerName = props.unitData.buyerName || '—';
  const salesperson = formatSalespersons(props.unitData.salesperson, '、', '—');
  // 與退戶紀錄同一份清單：不能只看「持有車位」快照，快照可能空白
  const parkings = resolveCancelledParkings({
    ...props.unitData,
    parkingData: (props.allData?.['車位'] || []).filter(p => p.buyerUnitId === props.unitData.unitId),
  });
  const parkingInfo = parkings.length > 0
    ? parkings.map((p) => {
      const state = parkingStateLabel(p);
      return `${parkingLineText(p)}${state ? `（${state}）` : ''}`;
    }).join('、')
    : '無';

  return `您確定要為 ${unitId} 辦理退戶嗎？<br><br>` +
    `<strong>客戶資訊：</strong><br>` +
    `客戶姓名：${buyerName}<br>` +
    `銷售人員：${salesperson}<br>` +
    `持有車位：${parkingInfo}<br><br>` +
    `系統會先將完整資料備份至「退戶資料」集合，再清除銷售與客戶資料並釋出車位。`;
});

function openCancelPurchaseDialog() {
  showCancelDialog.value = true;
}

// 銷控狀態通知對話框狀態
const notifyDialog = ref({
  show: false,
  projectId: '',
  projectName: '',
  unitId: '',
  oldStatus: null,
  newStatus: null,
  triggerType: 'update',
  operatorName: '',
  recipients: [],
  pendingAfterFinish: null, // 'data-updated-close' | null
});

// ✅ AI 助理執行草案後，沿用狀態通知對話框
function onAiNotify(result) {
  const n = result?.notification;
  if (!n?.statusChanged) return;
  openNotifyDialog(n, n.triggerType || 'update', 'data-updated');
}

function openNotifyDialog(notification, triggerType, afterFinish) {
  notifyDialog.value = {
    show: true,
    projectId: props.projectId,
    projectName: props.projectName,
    unitId: props.unitData?.unitId || '',
    oldStatus: notification.oldStatus || null,
    newStatus: notification.newStatus || null,
    triggerType,
    operatorName: userStore.user?.name || '',
    recipients: notification.eligibleRecipients || [],
    pendingAfterFinish: afterFinish || null,
  };
}

function onNotifyFinished(payload) {
  const action = notifyDialog.value.pendingAfterFinish;
  notifyDialog.value.show = false;
  if (action === 'data-updated-close') {
    emit('data-updated');
    close();
  } else if (action === 'data-updated') {
    emit('data-updated');
  }
  if (payload?.action === 'sent' && payload?.result) {
    const { sent = 0, failed = 0 } = payload.result;
    if (sent > 0 && failed === 0) toast.success(`已發送 ${sent} 筆通知`);
    else if (sent > 0 && failed > 0) toast.warning(`發送 ${sent} 筆、失敗 ${failed} 筆`);
    else if (failed > 0) toast.error(`通知全部失敗（${failed} 筆），請查 notificationLogs`);
  }
}

async function handleConfirmCancelPurchase(data) {
  if (!props.unitData || !userStore.user) {
    alert('缺少必要資訊，無法執行退戶。');
    return;
  }

  // 解構 data 物件，提取 reasons 和 date
  const selectedReasons = data?.reasons || [];
  const cancellationDate = data?.date;

  if (!cancellationDate) {
    alert('請選擇退戶日期');
    return;
  }

  isSaving.value = true;
  savingText.value = '正在辦理退戶';
  showCancelDialog.value = false;
  try {
    console.log('🔍 [UnitDetailModal] 準備執行退戶:', {
      projectName: props.projectName,
      projectId: props.projectId,
      unitId: props.unitData.unitId,
      operatorName: userStore.user.name,
      cancelReasons: selectedReasons,
      cancellationDate: cancellationDate
    });

    const result = await cancelPurchase(
      props.projectName,
      props.projectId,
      props.unitData.unitId,
      userStore.user.name,
      selectedReasons,
      cancellationDate
    );
    if (result.status !== 'success') {
      throw new Error(result.message);
    }

    // 補上成交期間錯過的調價（退戶已完成；補調價失敗不影響退戶，可到退戶記錄再補）
    if (data?.catchUp?.steps?.length && result.cancellationId) {
      savingText.value = '正在補上調價';
      const caught = await scheduledUpdateApi({
        action: 'catchUpApply',
        projectId: props.projectId,
        userKey: userStore.user?.key || '',
        cancelledDocId: result.cancellationId,
        steps: data.catchUp.steps,
        expect: data.catchUp.expect,
      });
      if (caught?.status === 'success') toast.success('已補上調價');
      else toast.error(`補調價未完成：${caught?.message || '請到退戶記錄再補'}`);
    }

    // 退戶成功 → 若有候選通知人員，開啟通知對話框
    const notif = result.notification;
    if (notif?.statusChanged && (notif.eligibleRecipients?.length > 0)) {
      toast.success('退戶成功');
      openNotifyDialog(notif, 'cancel', 'data-updated-close');
    } else {
      toast.success(notif?.statusChanged ? '退戶成功（無可通知人員）' : '退戶成功');
      emit('data-updated');
      close();
    }
  } catch (error) {
    console.error('退戶失敗:', error);
    alert(`退戶失敗: ${error.message}`);
  } finally {
    isSaving.value = false;
    savingText.value = '正在儲存變更';
  }
}

const { mobile: isMobile } = useDisplay();
const quoteStore = useQuoteStore();

const props = defineProps({
  show: { type: Boolean, required: true },
  unitData: { type: Object, default: () => null },
  viewMode: { type: String, default: 'sales' },
  allData: { type: Object, default: () => ({}) },
  projectName: { type: String, required: true },
  contractTypes: { type: Array, default: () => [] },
  projectId: { type: String, required: true }, // ✅ 修正：新增這一行
  priceFormulas: { type: Object, default: () => null }, // 房土比計算公式（建案層級）
  project: { type: Object, default: () => null }, // ✅ [報價顯示] projects/{id} 文件（含 quoteFieldDefaults）
  planOptions: { type: Array, default: () => [] }, // ✅ [新增] 建案方案清單（可選方案編輯用）
  // ✅ [快速選單] 開啟時的初始分頁（info / aiAssistant）與是否直接進入「修改銷控」（僅銷控模式生效）
  initialTab: { type: String, default: 'info' },
  initialEditing: { type: Boolean, default: false },
  // ✅ [上傳文件] 由快速選單進入時自動彈出上傳對話框（SPEC_UnitDocumentUpload.md）
  autoOpenDocumentsUpload: { type: Boolean, default: false },
});

const emit = defineEmits(['update:show', 'data-updated', 'request-open-slide']);
// ✅ 銷控 AI 智能助理：分頁僅在銷控模式且具「銷控系統」建案權限（超管／系管恆可）時顯示
const canUseSalesAi = computed(() => {
  if (props.viewMode !== 'sales') return false;
  const roles = userStore.user?.roles || [];
  if (roles.includes('超級管理員') || roles.includes('系統管理員')) return true;
  return userStore.hasProjectPermission('銷控系統', props.projectName);
});





const currentImageIndex = ref(0);
const fullscreenViewerDialog = ref(false);
const panoramaDialog = ref(false);
const allProjectImages = computed(() => props.allData['銷控圖片'] || []);

// 本戶圖片名稱（檢視模式就地增刪改後立即反映；父層即時監聽更新時同步）
const viewSalesImages = ref([]);
watch(() => props.unitData?.salesImages, (val) => {
  viewSalesImages.value = Array.isArray(val) ? val.slice() : [];
}, { immediate: true });
function onSalesImagesSaved(names) {
  viewSalesImages.value = names.slice();
  // 同步父層傳入的物件快照，修改銷控整包儲存時才不會寫回舊值
  if (props.unitData) Object.assign(props.unitData, { salesImages: names.slice() });
}

const householdImages = computed(() => {
  const imageMap = new Map(allProjectImages.value.map(img => [img.imageName, img]));
  return viewSalesImages.value.map(name => imageMap.get(name)).filter(img => img?.downloadURL);
});

const currentImage = computed(() => {
  if (householdImages.value.length === 0) return null;
  return householdImages.value[currentImageIndex.value];
});



const tab = ref('info');
// 退戶紀錄分頁筆數（由 UnitCancelledHistoryPanel 載入後回報）
const unitCancelledCount = ref(0);
// 於退戶紀錄分頁復原退戶：銷售資料已回寫本戶，比照辦理退戶後關閉並刷新
function onUnitCancelledRestored() {
  emit('data-updated');
  close();
}
const isEditing = ref(false);
// 單區塊編輯：離開編輯模式時清除（必須放在 isEditing 宣告之後，否則 setup 期間 TDZ 錯誤導致視窗打不開）
watch(isEditing, (v) => { if (!v) focusedEditSection.value = null; });

// 區塊編輯對話框：從檢視模式的「成交總覽／銷售資訊／買方資訊」的「編輯」開啟
// Why: 使用者要改單一區塊時，戶別資訊留在原地，另開一個可拖曳的小對話框；
//      資料複本與儲存流程與「修改銷控」完全共用（editingData → saveChanges），只是不切換整個畫面
const sectionEditDialog = ref({ show: false, section: null });
const sectionEditTitle = computed(() => (editSections.value || []).find(x => x.key === sectionEditDialog.value.section)?.title || '');
function openSectionEditDialog(section) {
  if (props.viewMode !== 'sales' || isEditing.value) return;
  prepareEditingData();
  sectionEditDialog.value = { show: true, section };
}
function cancelSectionEdit() {
  if (!sectionEditDialog.value.show) return;
  sectionEditDialog.value = { show: false, section: null };
  clearPaymentRecordsPendingState();
  clearPriceRemarkLocalState();
  editingData.value = null;
  resetParkingCommitDraft();
}
const isSaving = ref(false);
const editingData = ref(null);
const paymentSettingsDialog = ref(false);
const contractDocDialog = ref(false);

const calculatedUnitPrice = computed(() => {
  const price = props.unitData?.price_list_house_total;
  const area = props.unitData?.area_house_ping;
  if (price && area > 0) {
    return formatNumber(price / area, 2);
  }
  return 'N/A';
});

// ✅ [新增] 表價拆分明細顯示條件：需有露臺；報價模式的已售戶在未解鎖前不揭露價格
const canShowListSplit = computed(() => {
  if (!(Number(props.unitData?.area_terrace_ping) > 0)) return false;
  if (!qf('priceSplit')) return false;
  const isHiddenQuote = isQuotePriceRestricted.value && !showHiddenPriceQuote.value;
  return !isHiddenQuote;
});

// ✅ [新增] 表價拆分單價：房屋(不含露臺) / 露臺，與底價側對稱
const calculatedListHouseOnlyUnitPrice = computed(() => {
  const price = props.unitData?.price_list_house_only;
  const area = props.unitData?.area_house_ping;
  if (price && area > 0) {
    return formatNumber(price / area, 2);
  }
  return 'N/A';
});

const calculatedListTerraceUnitPrice = computed(() => {
  const price = props.unitData?.price_list_terrace;
  const area = props.unitData?.area_terrace_ping;
  if (price && area > 0) {
    return formatNumber(price / area, 2);
  }
  return 'N/A';
});

const calculatedBaseUnitPrice = computed(() => {
  const price = props.unitData?.price_floor_house_total;
  const area = props.unitData?.area_house_ping;
  if (price && area > 0) {
    return formatNumber(price / area, 2);
  }
  return 'N/A';
});

const calculatedFloorHouseOnlyUnitPrice = computed(() => {
  const price = props.unitData?.price_floor_house_only;
  const area = props.unitData?.area_house_ping;
  if (price && area > 0) {
    return formatNumber(price / area, 2);
  }
  return 'N/A';
});

const calculatedFloorTerraceUnitPrice = computed(() => {
  const price = props.unitData?.price_floor_terrace;
  const area = props.unitData?.area_terrace_ping;
  if (price && area > 0) {
    return formatNumber(price / area, 2);
  }
  return 'N/A';
});

const calculatedTransactionUnitPrice = computed(() => {
  const price = props.unitData?.price_transaction_house;
  const area = props.unitData?.area_house_ping;
  if (price && area > 0) {
    return formatNumber(price / area, 2);
  }
  return 'N/A';
});



// 2. [優化] 修改 enrichedUnitData，確保編輯模式下 UI 優先讀取暫存資料
const enrichedUnitData = computed(() => {
  if (!props.unitData) return null;

  // 如果正在編輯，直接返回 editingData (它包含了 handleParkingUpdate 更新後的持有車位)
  if (isEditing.value && editingData.value) {
    return JSON.parse(JSON.stringify(editingData.value));
  }

  const enriched = JSON.parse(JSON.stringify(props.unitData));

  // 處理「付款表設定」暫存模式 (非編輯狀態)
  if (!isEditing.value && tempParkingSelection.value) {
    enriched['持有車位'] = tempParkingSelection.value.map(p => ({
      ...p,
      '車位編號': p.spotId,
      '車位尺寸': p.size || '標準',
      '車位成交價': p.price_transaction,
      '車位底價': p.price_floor || p['底價'] || p['車位底價'] || 0,
    }));
    return enriched;
  }

  // 預設模式：讀取資料庫原始關聯
  const allParkingLotsForProject = props.allData?.['車位'] || [];
  const currentUnitId = props.unitData.unitId;

  // 準備購買（保留等）的車位不算本戶成交車位，不進車位明細與成交／底價合計（另列於「加購或保留車位」）
  // 車位狀態與戶別相同（戶別保留／現場銷控時選的車位）仍屬本戶車位
  const assignedParkings = allParkingLotsForProject
    .filter(parkingLot => isDealParking(parkingLot, currentUnitId, props.unitData.salesStatus_backend))
    .map(parkingLot => ({
      ...parkingLot,
      '車位編號': parkingLot.spotId || parkingLot['車位編號'],
      '車位尺寸': parkingLot.size || parkingLot['車位尺寸'] || '標準',
      // ✅ [修復] 確保原始資料也能正確對到底價
      '車位底價': parkingLot.price_floor || parkingLot['底價'] || parkingLot['車位底價'] || 0,
      '車位成交價': parkingLot.price_transaction !== undefined && parkingLot.price_transaction !== null
        ? parkingLot.price_transaction
        : (parkingLot.price_list || parkingLot['表價'] || 0),
    }));

  enriched['持有車位'] = assignedParkings;
  return enriched;
});

const assignedParkingLots = computed(() => enrichedUnitData.value?.['持有車位'] || []);

// =================================================================
// 🚗 加購或保留車位：綁定本戶但後台狀態不在正式銷售流程（小訂／補足／簽約）的車位
// Why: 客戶常先保留／預定車位但尚未確定，戶別資訊若看不到，容易重複介紹或忘記追蹤。
//      層級判斷沿用 salesStatusGroups（可由銷控設定的 commitmentTier 覆蓋）。
// =================================================================
const parkingTierOverrides = computed(() => buildCommitmentOverrides(props.allData?.['參數'] || []));
// 綁定本戶、狀態為準備購買且與戶別狀態不同（相同者屬車位明細）
const isHeldParkingOfUnit = (p, unitId) => !!p && p.buyerUnitId === unitId
  && isPreparatoryParkingStatus(p.status_backend) && !isDealParking(p, unitId, props.unitData?.salesStatus_backend);

const flaggedParkings = computed(() => {
  const unitId = props.unitData?.unitId;
  if (!unitId) return [];
  const today = todayKey();
  return (props.allData?.['車位'] || [])
    .filter(p => isHeldParkingOfUnit(p, unitId))
    .map((p) => {
      const tier = classifyCommitment(p.status_backend, parkingTierOverrides.value);
      const entry = buildHeldEntry(p, tier, today);
      // 第二行只放最需要知道的：保留人、到期／逾期、保留備註
      const detailParts = [];
      if (entry.reservedBy) detailParts.push(`保留人 ${entry.reservedBy}`);
      if (entry.reservedUntil) detailParts.push(entry.overdue ? `已逾期 ${entry.daysOverdue} 天` : `${entry.reservedUntil} 到期`);
      if (entry.reservedNote) detailParts.push(entry.reservedNote);
      const dealPrice = p.price_transaction !== undefined && p.price_transaction !== null
        ? p.price_transaction
        : (p.price_list || p['表價'] || 0);
      return {
        ...entry,
        key: entry.id || entry.spotId,
        raw: p,
        tierMeta: COMMITMENT_TIERS[tier] || COMMITMENT_TIERS.available,
        detailText: detailParts.join('・'),
        size: p.size || p['車位尺寸'] || '',
        floorPrice: Number(p.price_floor || p['底價'] || p['車位底價'] || 0),
        dealPrice: Number(dealPrice) || 0,
      };
    })
    .sort((a, b) =>
      (a.tierMeta.order - b.tierMeta.order) ||
      String(a.spotId).localeCompare(String(b.spotId), 'zh-Hant', { numeric: true })
    );
});
const flaggedParkingHasOverdue = computed(() => flaggedParkings.value.some(e => e.overdue));
const flaggedParkingFloorTotal = computed(() => flaggedParkings.value.reduce((s, e) => s + e.floorPrice, 0));
const flaggedParkingDealTotal = computed(() => flaggedParkings.value.reduce((s, e) => s + e.dealPrice, 0));

// 編輯車位對話框
const showParkingSpotEditor = ref(false);
const editingParkingSpot = ref(null);

// 成交總覽「車位明細」→ 直接開選擇車位介面（檢視模式），確認後立即寫入資料庫
// Why: 改車位不必進「修改銷控」再按儲存；金額欄位仍由車位資料即時算出
const isQuickParkingPickerOpen = ref(false);
const quickParkingPickerMounted = ref(false);
const quickParkingInitial = ref([]);
const isQuickParkingSaving = ref(false);
const canQuickPickParking = computed(() =>
  props.viewMode === 'sales' && !isEditing.value && !!props.unitData?.unitId
);
function openQuickParkingPicker() {
  if (!canQuickPickParking.value) return;
  const unitId = props.unitData.unitId;
  // 帶入目前的成交車位（準備購買／保留車位不在此清單，維持原綁定）
  quickParkingInitial.value = (props.allData?.['車位'] || [])
    .filter(p => isDealParking(p, unitId, props.unitData.salesStatus_backend))
    .map(p => ({ ...p }));
  quickParkingPickerMounted.value = true;
  isQuickParkingPickerOpen.value = true;
}
async function handleQuickParkingConfirm(parkingList) {
  if (isQuickParkingSaving.value) return;
  const unitId = props.unitData?.unitId;
  if (!unitId) return;
  const list = Array.isArray(parkingList) ? parkingList : [];
  isQuickParkingSaving.value = true;
  try {
    // 車位文件：解除舊綁定、建立新綁定（買方／狀態／銷售人員取自目前戶別資料）
    await commitParkingChanges(unitId, list);
    // 戶別文件：同步持有車位（Sheet 同步、通知文字等會讀此欄位）；局部 updateDoc 避免清空其他欄位
    const docId = `${props.projectId}_${unitId}`;
    await updateDoc(doc(db, 'salesHouseholds', docId), {
      '持有車位': list.map(p => ({
        ...p,
        '車位編號': p.spotId || p['車位編號'],
        '車位成交價': p.price_transaction ?? p['車位成交價'] ?? null,
        '車位底價': p.price_floor || p['底價'] || p['車位底價'] || 0,
        '車位尺寸': p.size || p['車位尺寸'] || '標準',
      })),
      updatedAt: serverTimestamp(),
    });
    const names = list.map(p => p.spotId || p['車位編號']).filter(Boolean).join('、');
    toast.success(names ? `已更新車位：${names}` : '已清除本戶車位');
  } catch (e) {
    console.error('🚗 快速更新車位失敗:', e);
    toast.error(`車位更新失敗：${e.message}`);
  } finally {
    isQuickParkingSaving.value = false;
  }
}
function openParkingSpotEditor(parking) {
  if (!parking) return;
  // 車位明細列是加工過的複本，改回抓 allData 內的原始物件，儲存後就地合併才能同步畫面
  const id = parking.id || parking.docId;
  const raw = id ? (props.allData?.['車位'] || []).find(p => p && (p.id === id || p.docId === id)) : null;
  editingParkingSpot.value = raw || parking;
  showParkingSpotEditor.value = true;
}
function handleParkingSpotSaved(updated) {
  const target = editingParkingSpot.value;
  if (!target || !updated) return;
  // 即時反映：Firestore 監聽器稍後也會覆蓋為最新資料
  const { docId, id, ...fields } = updated;
  Object.assign(target, fields);
}

// =================================================================
// 🚗 成交總覽「加購或保留車位」→ 直接新增／移除／改狀態（檢視模式，免進修改銷控）
// Why: 原本只能逐筆改車位資料，要新增保留車位得繞去車位銷控；這裡比照「車位明細」提供選擇車位介面。
//      這類車位只綁 buyerUnitId＋後台狀態，不寫入戶別「持有車位」（那是成交車位專用，供 Sheet／通知）。
// =================================================================
const isHoldParkingPickerOpen = ref(false);
const holdParkingPickerMounted = ref(false);
const holdParkingInitial = ref([]);
const isHoldParkingSaving = ref(false);
// 可指定的後台狀態：建案銷控狀態參數中「非小訂／補足／簽約」者，補上常用預設值；已釋出類不列
// 與戶別相同的狀態不列：同狀態的車位屬本戶車位明細，選了會跑到上方
const holdStatusOptions = computed(() => {
  const unitStatus = String(props.unitData?.salesStatus_backend || '').trim();
  const fromParams = (props.allData?.['參數'] || [])
    .map(p => String(p?.statusName || '').trim())
    .filter(name => name && isPreparatoryParkingStatus(name) && classifyCommitment(name, parkingTierOverrides.value) !== 'released');
  return Array.from(new Set([...fromParams, '保留', '主管保留', '已售'])).filter(name => name !== unitStatus);
});
const holdDefaultStatus = computed(() => (holdStatusOptions.value.includes('保留') ? '保留' : holdStatusOptions.value[0] || '保留'));
// 目前綁定本戶的準備購買車位（原始物件）
const currentHeldRawParkings = () => {
  const unitId = props.unitData?.unitId;
  if (!unitId) return [];
  return (props.allData?.['車位'] || []).filter(p => isHeldParkingOfUnit(p, unitId));
};
function openHoldParkingPicker() {
  if (!canQuickPickParking.value) return;
  // 帶入目前的加購／保留車位；reservedAt 為 Timestamp 不進深拷貝，寫回時再從原始物件取
  holdParkingInitial.value = currentHeldRawParkings().map(p => ({
    spotId: p.spotId || p['車位編號'],
    '車位編號': p.spotId || p['車位編號'],
    size: p.size || p['車位尺寸'] || '標準',
    type: p.type || null,
    price_list: p.price_list ?? null,
    price_floor: p.price_floor ?? null,
    price_transaction: p.price_transaction ?? p.price_list ?? null,
    status_backend: p.status_backend || holdDefaultStatus.value,
    remarks: p.remarks || null,
    // 保留資訊：到期日統一 YYYY-MM-DD 供 type="date" 欄位編輯
    reservedBy: p.reservedBy || null,
    reservedUntil: toDateKey(p.reservedUntil) || null,
    reservedNote: p.reservedNote || null,
  }));
  holdParkingPickerMounted.value = true;
  isHoldParkingPickerOpen.value = true;
}
// 解除綁定的欄位（與 commitParkingChanges 一致，另清掉保留資訊）
const RELEASE_PARKING_FIELDS = {
  buyerUnitId: null, buyerName: null, price_transaction: null, status: null, status_backend: null,
  salesperson: [], salespersonUserKey: [], remarks: null,
  reservedBy: null, reservedUntil: null, reservedNote: null, reservedAt: null,
};
async function handleHoldParkingConfirm(parkingList) {
  if (isHoldParkingSaving.value) return;
  const unitId = props.unitData?.unitId;
  if (!unitId) return;
  const list = Array.isArray(parkingList) ? parkingList : [];
  const allParkingData = props.allData?.['車位'] || [];
  const src = props.unitData || {};
  isHoldParkingSaving.value = true;
  try {
    const keepIds = new Set(list.map(p => p.spotId || p['車位編號']));
    // 1. 被移出清單的車位 → 釋出
    for (const p of currentHeldRawParkings()) {
      if (p.id && !keepIds.has(p.spotId)) {
        await updateParkingLot(p.id, { ...RELEASE_PARKING_FIELDS, updatedAt: new Date() });
      }
    }
    // 2. 清單內的車位 → 綁定本戶＋指定後台狀態（保留層級補保留人／到期日，其餘清空保留資訊）
    for (const item of list) {
      const spotId = item.spotId || item['車位編號'];
      const existing = allParkingData.find(p => p && p.spotId === spotId);
      if (!existing?.id) continue;
      const statusBackend = item.status_backend || holdDefaultStatus.value;
      if (!isPreparatoryParkingStatus(statusBackend)) {
        throw new Error(`「${statusBackend}」屬正式成交狀態，請改用上方「車位明細」選擇車位`);
      }
      if (statusBackend === String(src.salesStatus_backend || '').trim()) {
        throw new Error(`「${statusBackend}」與戶別狀態相同，屬本戶車位，請改用上方「車位明細」選擇車位`);
      }
      const isHeld = classifyCommitment(statusBackend, parkingTierOverrides.value) === 'held';
      const wasHeldByUnit = existing.buyerUnitId === unitId && classifyCommitment(existing.status_backend, parkingTierOverrides.value) === 'held';
      const payload = {
        buyerUnitId: unitId,
        buyerName: src.buyerName || null,
        price_transaction: item.price_transaction ?? null,
        status: statusBackend === '來賓車位' ? '來賓車位' : '已售',
        status_backend: statusBackend,
        salesperson: normalizeSalespersons(src.salesperson),
        salespersonUserKey: normalizeSalespersons(src.salespersonUserKey),
        remarks: item.remarks ?? existing.remarks ?? null,
        updatedAt: new Date(),
      };
      if (isHeld) {
        // 保留資訊以選車介面填寫為準；未填時保留人預設買方、到期日預設今天＋N 天
        payload.reservedBy = item.reservedBy || src.buyerName || null;
        payload.reservedUntil = toDateKey(item.reservedUntil) || addDaysKey(DEFAULT_RESERVATION_DAYS);
        payload.reservedNote = item.reservedNote || null;
        // 首次進入保留才記錄起算時間，原本就是本戶保留者不覆蓋（已保留天數以此計算）
        payload.reservedAt = (wasHeldByUnit && existing.reservedAt) ? existing.reservedAt : new Date();
      } else {
        payload.reservedBy = null;
        payload.reservedUntil = null;
        payload.reservedNote = null;
        payload.reservedAt = null;
      }
      await updateParkingLot(existing.id, payload);
    }
    const names = list.map(p => p.spotId || p['車位編號']).filter(Boolean).join('、');
    toast.success(names ? `已更新加購或保留車位：${names}` : '已釋出本戶所有加購或保留車位');
  } catch (e) {
    console.error('🚗 更新加購或保留車位失敗:', e);
    toast.error(`車位更新失敗：${e.message}`);
  } finally {
    isHoldParkingSaving.value = false;
  }
}
// 單筆釋出：先確認再解除綁定
const releaseHoldDialog = ref({ show: false, message: '', entry: null });
function askReleaseHeldParking(entry) {
  if (!entry?.raw) return;
  releaseHoldDialog.value = {
    show: true,
    entry,
    message: `確定要釋出車位 <strong>${entry.spotId}</strong>（${entry.status}）嗎？<br>釋出後將解除與 ${props.unitData?.unitId || '本戶'} 的綁定並清除保留資訊。`,
  };
}
async function confirmReleaseHeldParking() {
  const entry = releaseHoldDialog.value.entry;
  const targetId = entry?.raw?.id || entry?.raw?.docId;
  if (!targetId) { releaseHoldDialog.value.show = false; return; }
  isHoldParkingSaving.value = true;
  try {
    await updateParkingLot(targetId, { ...RELEASE_PARKING_FIELDS, updatedAt: new Date() });
    // 即時反映：Firestore 監聽器稍後也會覆蓋
    Object.assign(entry.raw, RELEASE_PARKING_FIELDS);
    toast.success(`已釋出車位 ${entry.spotId}`);
    releaseHoldDialog.value.show = false;
  } catch (e) {
    console.error('🚗 釋出車位失敗:', e);
    toast.error(`釋出失敗：${e.message}`);
  } finally {
    isHoldParkingSaving.value = false;
  }
}

const houseTransactionPrice = computed(() => Number(props.unitData?.price_transaction_house) || 0);

// 房土比明細（房屋/土地價款）預設收合，使用者點擊展開
const showRatioBreakdown = ref(false);

// 合約方式為「毛胚/配套」等特殊類型時，顯示配套拆分附註
// SPECIAL_CONTRACT_TYPES 統一由 usePriceFormula.js 維護（房土比計算也會引用）
const isSpecialContract = computed(() => isSpecialContractType(props.unitData?.contractType));
const packageHouseTotal = computed(() => Number(props.unitData?.price_package_deal) || 0);
const packagePrice = computed(() => {
  const total = grandTotalTransactionPrice.value || Number(props.unitData?.price_transaction_total) || 0;
  return total - packageHouseTotal.value;
});

// ── 房土比 & 計算結果（依建案公式即時計算，不寫回 Firestore） ──
// 編輯中以 editingData 為依據（讓使用者改比例可立即看到結果），否則以 enrichedUnitData
const priceCalcSource = computed(() => {
  if (isEditing.value && editingData.value) return editingData.value;
  return enrichedUnitData.value || props.unitData;
});
const priceCalcResult = computed(() => {
  if (!priceCalcSource.value) return { housePrice: 0, landPrice: 0, error: '' };
  return computeHouseLandPrices(priceCalcSource.value, props.priceFormulas);
});
// 依公式進位設定取得小數位數，用於顯示時的 formatNumber
const priceCalcDecimals = computed(() => {
  const fallback = buildDefaultFormulas();
  const h = props.priceFormulas?.housePriceFormula?.rounding?.decimals
    ?? fallback.housePriceFormula.rounding.decimals;
  const l = props.priceFormulas?.landPriceFormula?.rounding?.decimals
    ?? fallback.landPriceFormula.rounding.decimals;
  return { house: Number(h) || 0, land: Number(l) || 0 };
});
const ratioSum = computed(() => {
  const h = Number(priceCalcSource.value?.housePriceRatio) || 0;
  const l = Number(priceCalcSource.value?.landPriceRatio) || 0;
  return Math.round((h + l) * 100) / 100;  // 避免 0.1+0.2 浮點誤差
});
// 編輯中 editingData 的加總（供驗證 / 標籤顯示）
const editingRatioSum = computed(() => {
  if (!isEditing.value || !editingData.value) return 0;
  const h = Number(editingData.value.housePriceRatio) || 0;
  const l = Number(editingData.value.landPriceRatio) || 0;
  return Math.round((h + l) * 100) / 100;
});
const parkingTotalTransactionPrice = computed(() => {
  if (!assignedParkingLots.value || assignedParkingLots.value.length === 0) return 0;
  return assignedParkingLots.value.reduce((total, parking) => total + (Number(parking['車位成交價']) || 0), 0);
});
const grandTotalTransactionPrice = computed(() => houseTransactionPrice.value + parkingTotalTransactionPrice.value);

const houseFloorPrice = computed(() => Number(props.unitData?.price_floor_house_total) || 0);
const parkingTotalFloorPrice = computed(() => {
  if (!assignedParkingLots.value || assignedParkingLots.value.length === 0) return 0;
  return assignedParkingLots.value.reduce((total, parking) => total + (Number(parking['車位底價']) || 0), 0);
});
const totalFloorPrice = computed(() => houseFloorPrice.value + parkingTotalFloorPrice.value);
// ✅ 合計底價拆分：有露臺時將房屋底價拆為「房屋(不含露臺)＋露臺」，凸顯單價基準為房屋總面積
const houseOnlyFloorPrice = computed(() => Number(props.unitData?.price_floor_house_only) || 0);
const terraceFloorPrice = computed(() => Number(props.unitData?.price_floor_terrace) || 0);
const showFloorTerraceSplit = computed(() =>
  Number(props.unitData?.area_terrace_ping) > 0
  && (houseOnlyFloorPrice.value > 0 || terraceFloorPrice.value > 0)
);
const pricePremium = computed(() => {
  if (grandTotalTransactionPrice.value > 0 && totalFloorPrice.value > 0) {
    return grandTotalTransactionPrice.value - totalFloorPrice.value;
  }
  return 0;
});
// 溢差總價帶正負號（與溢差單價一致），一眼看出高於或低於底價
function signedWan(v, digits = 0) {
  const text = formatNumber(Math.abs(v), digits);
  if (v > 0) return `+${text}`;
  if (v < 0) return `-${text}`;
  return text;
}
const pricePremiumText = computed(() => signedWan(pricePremium.value));
// 淨溢差（萬）：扣除勾選併入淨溢差價的介紹費／贈品
const netPremiumDeductWan = computed(() =>
  netPremiumDeductYuan({ referralFees: viewReferralFees.value, gifts: viewGifts.value }) / 10000
);
const netPricePremium = computed(() =>
  netPriceDiff(pricePremium.value, { referralFees: viewReferralFees.value, gifts: viewGifts.value }) ?? 0
);

// ── 單價分析（萬/坪）：除以房屋總面積，四捨五入至小數 2 位 ──
// 內部單價：車位以「底價」扣除，有露臺時再扣露臺底價（成交/底價兩側同基準，溢差價才不失真）
// 實登單價（客戶端）：車位以「成交價」扣除，不扣露臺
const houseAreaPing = computed(() => Number(props.unitData?.area_house_ping) || 0);
const roundTo2 = (n) => Math.round(n * 100) / 100;
const dealUnitPrice = computed(() => {
  if (!houseAreaPing.value || grandTotalTransactionPrice.value <= 0) return null;
  return roundTo2((grandTotalTransactionPrice.value - parkingTotalFloorPrice.value - terraceFloorPrice.value) / houseAreaPing.value);
});
const floorUnitPrice = computed(() => {
  if (!houseAreaPing.value || totalFloorPrice.value <= 0) return null;
  return roundTo2((totalFloorPrice.value - parkingTotalFloorPrice.value - terraceFloorPrice.value) / houseAreaPing.value);
});
const registeredUnitPrice = computed(() => {
  if (!houseAreaPing.value || grandTotalTransactionPrice.value <= 0) return null;
  return roundTo2((grandTotalTransactionPrice.value - parkingTotalTransactionPrice.value) / houseAreaPing.value);
});
const premiumUnitPrice = computed(() => {
  if (dealUnitPrice.value === null || floorUnitPrice.value === null) return null;
  return roundTo2(pricePremium.value / houseAreaPing.value);
});
const premiumUnitPriceText = computed(() => {
  if (premiumUnitPrice.value === null) return '—';
  const text = formatNumber(Math.abs(premiumUnitPrice.value), 2);
  if (premiumUnitPrice.value > 0) return `+${text}`;
  if (premiumUnitPrice.value < 0) return `-${text}`;
  return text;
});
// 單價算式（帶實際數字）：成交總價扣的是「車位底價」而非小字裡的車位成交價，
// 直接把 (總價 −車位N −露臺N) ÷ 面積 印在單價下方，用戶可自行驗算、不會拿房屋成交價去除面積而對不上
const buildUnitPriceFormula = (total, deductions) => {
  if (!houseAreaPing.value || total <= 0) return '';
  const minus = deductions.filter(d => d.value > 0).map(d => ` −${d.label}${formatNumber(d.value)}`).join('');
  const base = minus ? `(${formatNumber(total)}${minus})` : formatNumber(total);
  return `${base} ÷ ${formatNumber(houseAreaPing.value, 2)}`;
};
const dealUnitFormula = computed(() => buildUnitPriceFormula(grandTotalTransactionPrice.value, [
  { label: '車位', value: parkingTotalFloorPrice.value },
  { label: '露臺', value: terraceFloorPrice.value },
]));
const floorUnitFormula = computed(() => buildUnitPriceFormula(totalFloorPrice.value, [
  { label: '車位', value: parkingTotalFloorPrice.value },
  { label: '露臺', value: terraceFloorPrice.value },
]));
const registeredUnitFormula = computed(() => buildUnitPriceFormula(grandTotalTransactionPrice.value, [
  { label: '車位', value: parkingTotalTransactionPrice.value },
]));

const statusOptions = computed(() => (props.allData['參數'] || []).map(p => p.statusName));

// ✅ [新增] 文字標籤：檢視模式顯示 + 編輯時的常用標籤建議（由全建案戶別推導）
const viewUnitTags = computed(() => getUnitTags(props.unitData));
// ✅ 標題列戶別套用網格邊框特效（報價模式受「文字標籤」顯示設定一併控制，與 quoteFieldVisibility 的 unitTags → unitEffect 對應一致）
const headerEffectClass = computed(() => (qf('unitTags') ? unitEffectClass(props.unitData?.unitEffect) : []));
const headerEffectStyle = computed(() => (qf('unitTags') ? unitEffectStyle(props.unitData?.unitEffect) : {}));

// ── 檢視模式「銷售資訊 / 買方資訊」改版：狀態色、進度、買方摘要 ──
const statusColorStore = useStatusColorStore();

/** 銷控狀態色沿用建案設定（與銷控表格一致）；store 顏色可能含 alpha（#RRGGBBAA），取前 7 碼 */
const salesStatusHeroStyle = computed(() => {
  const status = props.unitData?.salesStatus_backend || '';
  const map = statusColorStore.colors?.backend || {};
  let hex = (status && map[status]) || map.default || '#F5F5F5';
  if (typeof hex === 'string' && hex.length === 9) hex = hex.slice(0, 7);
  const isDefault = !status || !map[status];
  return {
    '--status-color': isDefault ? '#ECEFF1' : hex,
    '--status-text': isDefault ? '#607D8B' : getContrastTextColor(hex),
  };
});

/** 銷售進度：小訂 → 補足 → 簽約；done = 已填日期，current = 下一個待辦 */
const salesTimelineSteps = computed(() => {
  const d = props.unitData || {};
  const defs = [
    { key: 'deposit', label: '小訂', raw: d.payment_deposit_date },
    { key: 'complete', label: '補足', raw: d.payment_complete_date },
    { key: 'contract', label: '簽約', raw: d.payment_contract_date },
  ];
  const steps = defs.map(s => ({ key: s.key, label: s.label, done: !!s.raw, date: s.raw ? formatDate(s.raw) : '未填', current: false }));
  const firstPending = steps.findIndex(s => !s.done);
  if (firstPending >= 0) steps[firstPending].current = true;
  return steps;
});

const viewSalespersons = computed(() => normalizeSalespersons(props.unitData?.salesperson));
const viewCoBuyers = computed(() => (Array.isArray(props.unitData?.coBuyers) ? props.unitData.coBuyers.filter(Boolean) : []));
const buyerMailingAddress = computed(() => formatAddress(props.unitData, 'Mailing'));
const buyerPermanentAddress = computed(() => formatAddress(props.unitData, 'Permanent'));
const isPermanentSameAsMailing = computed(() =>
  buyerMailingAddress.value !== '-' && buyerMailingAddress.value === buyerPermanentAddress.value);
const hasBuyerInfo = computed(() => {
  const d = props.unitData || {};
  return !!(d.buyerName || d.buyerPhone || d.buyerEmail || d.buyerIdNumber || d.buyerDateOfBirth
    || buyerMailingAddress.value !== '-' || buyerPermanentAddress.value !== '-');
});
/** 頭像字：中文取姓（第一字）、英文取首字母 */
const buyerInitial = computed(() => {
  const name = String(props.unitData?.buyerName || '').trim();
  if (!name) return '?';
  return /^[A-Za-z]/.test(name) ? name[0].toUpperCase() : name[0];
});
function coBuyerAddress(cb) {
  if (!cb) return '';
  return `${cb.mailingAddressCity || ''}${cb.mailingAddressDistrict || ''}${cb.mailingAddressDetail || ''}`;
}
const tagSuggestions = computed(() => collectTagSuggestions(props.allData['戶別'] || []));

const personnelOptions = computed(() => {
  const list = props.allData['銷售人員'] || [];

  // 複製並排序
  return [...list].sort((a, b) => {
    // 確保 order 為數字，若無 order 則給予極大值排在最後
    const orderA = (a.order !== undefined && a.order !== null) ? Number(a.order) : 999999;
    const orderB = (b.order !== undefined && b.order !== null) ? Number(b.order) : 999999;

    // 升序排列
    if (orderA !== orderB) {
      return orderA - orderB;
    }
    // 若 order 相同，則依姓名排序
    return (a.name || '').localeCompare(b.name || '', 'zh-Hant');
  });
});

const contractTypeOptionsFromDB = computed(() => {
  if (props.projectSettings && Array.isArray(props.projectSettings.contractTypes)) {
    return props.projectSettings.contractTypes;
  }
  return [];
});

const buyerInfoOptions = computed(() => {
  const options = {};
  const buyerInfoSheet = props.allData['買方其他資訊'] || [];
  if (buyerInfoSheet.length > 0) {
    const headers = Object.keys(buyerInfoSheet[0]);
    headers.forEach(key => {
      options[key] = [...new Set(buyerInfoSheet.map(row => row[key]).filter(Boolean))];
    });
  }
  return options;
});


function openPaymentSettings() {
  paymentSettingsDialog.value = true;
}

function openContractDoc() {
  contractDocDialog.value = true;
}

// ✅ [新增] 備註圖片：合併已存在圖片 + 待上傳圖片，給編輯模式預覽用
const priceRemarkCombinedImages = computed(() => {
  const existing = (editingData.value?.priceRemarkImages || []).map(img => ({
    type: 'existing',
    previewId: img.path || img.url,
    previewUrl: img.url,
    raw: img,
  }));
  const pending = priceRemarkPendingFiles.value.map(item => ({
    type: 'pending',
    previewId: item.previewId,
    previewUrl: item.previewUrl,
    raw: item,
  }));
  return [...existing, ...pending];
});

const priceRemarkTotalCount = computed(() => priceRemarkCombinedImages.value.length);

function triggerPriceRemarkFilePicker() {
  if (priceRemarkFileInputRef.value) {
    priceRemarkFileInputRef.value.value = ''; // 允許重複選同一檔案
    priceRemarkFileInputRef.value.click();
  }
}

function handlePriceRemarkFileSelect(event) {
  const files = Array.from(event.target.files || []);
  if (files.length === 0) return;

  const remainingQuota = PRICE_REMARK_MAX_IMAGES - priceRemarkTotalCount.value;
  if (remainingQuota <= 0) {
    toast.error(`圖片數量已達上限 ${PRICE_REMARK_MAX_IMAGES} 張`);
    return;
  }

  const accepted = [];
  for (const file of files) {
    if (accepted.length >= remainingQuota) {
      toast.warning(`超過上限，僅保留前 ${remainingQuota} 張`);
      break;
    }
    if (!PRICE_REMARK_ACCEPT_TYPES.includes(file.type)) {
      toast.error(`不支援的格式：${file.name}（僅支援 JPG / PNG / WEBP）`);
      continue;
    }
    if (file.size > PRICE_REMARK_MAX_SIZE_MB * 1024 * 1024) {
      toast.error(`檔案過大：${file.name}（單張不可超過 ${PRICE_REMARK_MAX_SIZE_MB}MB）`);
      continue;
    }
    accepted.push({
      previewId: `pending_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      file,
      previewUrl: URL.createObjectURL(file),
    });
  }

  if (accepted.length > 0) {
    priceRemarkPendingFiles.value.push(...accepted);
  }
}

function removePriceRemarkImage(item) {
  if (item.type === 'pending') {
    const idx = priceRemarkPendingFiles.value.findIndex(p => p.previewId === item.previewId);
    if (idx !== -1) {
      try { URL.revokeObjectURL(priceRemarkPendingFiles.value[idx].previewUrl); } catch (e) { /* noop */ }
      priceRemarkPendingFiles.value.splice(idx, 1);
    }
  } else if (item.type === 'existing') {
    const list = editingData.value?.priceRemarkImages || [];
    const idx = list.findIndex(img => (img.path || img.url) === item.previewId);
    if (idx !== -1) {
      const removed = list[idx];
      list.splice(idx, 1);
      // 標記為待刪除（按「儲存變更」才真正刪除 Storage）
      if (removed?.path) priceRemarkPendingDeletions.value.push(removed);
    }
  }
}

function openPriceRemarkFullscreen(url) {
  if (!url) return;
  fullscreenImageUrl.value = url;
  isFullscreenImageOpen.value = true;
}

function clearPriceRemarkLocalState() {
  for (const item of priceRemarkPendingFiles.value) {
    try { URL.revokeObjectURL(item.previewUrl); } catch (e) { /* noop */ }
  }
  priceRemarkPendingFiles.value = [];
  priceRemarkPendingDeletions.value = [];
}

async function uploadPriceRemarkPendingImages() {
  if (priceRemarkPendingFiles.value.length === 0) return [];
  const uploaded = [];
  for (const item of priceRemarkPendingFiles.value) {
    const safeName = item.file.name.replace(/[^\w.\-]/g, '_');
    const path = `unitDetails/${props.projectId}/${props.unitData.unitId}/priceRemarks/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safeName}`;
    const fileRef = storageRef(storage, path);
    const snapshot = await uploadBytes(fileRef, item.file);
    const url = await getDownloadURL(snapshot.ref);
    uploaded.push({ url, path, name: item.file.name, size: item.file.size, type: item.file.type });
  }
  return uploaded;
}

async function deletePriceRemarkMarkedImages() {
  for (const img of priceRemarkPendingDeletions.value) {
    if (!img?.path) continue;
    try {
      await deleteObject(storageRef(storage, img.path));
    } catch (e) {
      // 容錯：物件可能不存在，記錄但不阻斷儲存流程
      console.warn('刪除備註圖片失敗:', img.path, e);
    }
  }
}

function startEditing(sectionArg = null) {
  const section = typeof sectionArg === 'string' ? sectionArg : null;
  tab.value = 'info'; // 修改銷控的表單在詳細資訊分頁，從其他分頁進入時要切回來
  activeEditSection.value = section || 'sales'; // 🖥️ 左側項目導覽回到第一項
  activeMobileEditSection.value = section || 'all'; // 📱 手機版分區切換回到「全部」
  focusedEditSection.value = section;
  prepareEditingData();
  isEditing.value = true;
}

// 建立編輯用的資料複本（「修改銷控」與區塊編輯對話框共用）
function prepareEditingData() {
  isPriceEditable.value = false; // ✅ 每次進入編輯模式時，重置為預設不可編輯狀態
  editingData.value = JSON.parse(JSON.stringify(props.unitData || {}));
  if (!editingData.value) {
    editingData.value = {};
  }
  // 土地標的清冊：舊資料無此欄位時預設為空陣列，確保 v-model 綁定可運作
  if (!Array.isArray(editingData.value.landParcels)) {
    editingData.value.landParcels = [];
  }
  // ✅ [新增] 文字標籤：舊資料無此欄位時預設為空陣列
  if (!Array.isArray(editingData.value.unitTags)) {
    editingData.value.unitTags = [];
  }
  // ✅ [新增] 備註圖片陣列初始化 + 重置 pending 狀態
  if (!Array.isArray(editingData.value.priceRemarkImages)) {
    editingData.value.priceRemarkImages = [];
  }
  clearPriceRemarkLocalState();

  // ✅ [上傳文件] 同樣以檢視模式本地列表為準，避免整包儲存時把剛上傳的文件覆蓋掉
  editingData.value.unitDocuments = JSON.parse(JSON.stringify(viewUnitDocuments.value || []));
  // ✅ [戶別繳款紀錄] 以檢視模式本地列表為準（可能含剛快速新增、父層尚未重新載入的紀錄）+ 快照原始欄位
  editingData.value.paymentRecords = JSON.parse(JSON.stringify(viewPaymentRecords.value || []));
  resetPaymentRecordsBaseline(editingData.value.paymentRecords);

  // ✅ START: 新增 - 將 Timestamp 欄位轉換為 JavaScript Date 物件
  if (props.unitData) {
    // 輔助函式：將 Timestamp 物件轉換為 Date 物件
    const timestampToDate = (ts) => {
      if (ts && typeof ts.toDate === 'function') {
        return ts.toDate();
      }
      // 如果它已經是 Date 物件或可識別的字串/數字，則保持原樣（雖然 JSON.stringify 已處理大部分）
      return ts;
    };

    editingData.value.payment_deposit_date = timestampToDate(props.unitData.payment_deposit_date);
    editingData.value.payment_complete_date = timestampToDate(props.unitData.payment_complete_date);
    editingData.value.payment_contract_date = timestampToDate(props.unitData.payment_contract_date);

    // ✅ [新增] 初始化優付欄位，若原資料無此欄位預設為 false
    editingData.value.isPreferredPayment = props.unitData.isPreferredPayment || false;

    // ✅ [新增] 初始化是否首購欄位，僅在明確為 false 時才設為 false，其餘（含 null/undefined）預設為 true
    editingData.value.isFirstTimeBuyer = props.unitData.isFirstTimeBuyer === false ? false : true;
  }
  // ✅ END: 新增

  // 持有車位一律以車位資料為準（與成交總覽同源）；戶別文件存的「持有車位」是上次儲存的快照，
  // 車位在別處被釋出／改綁後會過時，不可沿用（儲存時會以此清單更正快照）
  const existingParkings = enrichedUnitData.value ? enrichedUnitData.value['持有車位'] : [];
  editingData.value['持有車位'] = JSON.parse(JSON.stringify(existingParkings || []));
}

function cancelEditing() {
  isEditing.value = false;
  resetParkingCommitDraft();
  // ✅ [戶別繳款紀錄] 取消編輯時釋放本地預覽 URL，不動 Drive
  clearPaymentRecordsPendingState();
  editingData.value = null;
  // ✅ [新增] 取消編輯時釋放預覽 URL、丟棄 pending 變動，不影響 Storage
  clearPriceRemarkLocalState();
}

// 🔒 [編輯畫面鎖定] 修改銷控時擋下「滑動返回上一頁」與「重新整理/關閉分頁」，避免誤觸整個退出編輯
// 手機瀏覽器的邊緣滑動返回等同 history back：先塞一筆守衛紀錄，被返回吃掉時立刻補回並提示
let isEditGuardActive = false;

function handleEditPopstate() {
  if (!isEditing.value) return;
  history.pushState({ unitEditGuard: true }, '');
  toast.warning('編輯銷控中，畫面已鎖定；請先儲存或取消編輯', { position: POSITION.TOP_CENTER, timeout: 2500 });
}

function handleEditBeforeUnload(e) {
  e.preventDefault();
  e.returnValue = ''; // 觸發瀏覽器原生「確定要離開嗎」提示
}

function teardownEditScreenLock() {
  if (!isEditGuardActive) return;
  isEditGuardActive = false;
  window.removeEventListener('popstate', handleEditPopstate);
  window.removeEventListener('beforeunload', handleEditBeforeUnload);
  // 消化守衛用的多餘 history 紀錄，讓之後的「上一頁」行為恢復正常
  if (history.state && history.state.unitEditGuard) {
    history.back();
  }
}

watch(isEditing, (editing) => {
  if (editing) {
    if (isEditGuardActive) return;
    isEditGuardActive = true;
    history.pushState({ unitEditGuard: true }, '');
    window.addEventListener('popstate', handleEditPopstate);
    window.addEventListener('beforeunload', handleEditBeforeUnload);
  } else {
    teardownEditScreenLock();
  }
});

// ✅ [戶別繳款紀錄] 目前已儲存的欄位快照（id → {date, amount, note, updatedAt, fileId, planned}），供同步 Drive 檔名、偵測他人修改與判斷轉已繳
let paymentRecordsSnapshot = new Map();
let paymentRecordsBaseline = '[]';

function resetPaymentRecordsBaseline(list) {
  paymentRecordsSnapshot = new Map(
    (list || [])
      .filter(r => r && r.id)
      .map(r => [r.id, {
        date: r.date,
        amount: r.amount,
        period: r.period,
        note: r.note,
        updatedAt: r.updatedAt || '',
        fileId: (r.file && r.file.fileId) || null,
        planned: isPlannedRecord(r),
      }])
  );
  paymentRecordsBaseline = paymentRecordsFingerprint(list);
}

function paymentRecordsFingerprint(list) {
  return JSON.stringify((list || []).map(r => Object.fromEntries(
    Object.entries(r || {}).filter(([key]) => !key.startsWith('_'))
  )));
}

// ✅ [戶別繳款紀錄] 檢視模式本地列表：快速新增後即時反映，不必等父層重新載入
const viewPaymentRecords = ref([]);
watch(() => props.unitData, (val) => {
  viewPaymentRecords.value = Array.isArray(val?.paymentRecords)
    ? JSON.parse(JSON.stringify(val.paymentRecords))
    : [];
}, { immediate: true });

// ✅ [上傳文件] 檢視模式本地列表：上傳／改名／刪除後即時反映，不必等父層重新載入（SPEC_UnitDocumentUpload.md）
const viewUnitDocuments = ref([]);
const viewPaymentSummary = computed(() => summarizePaymentRecords(viewPaymentRecords.value));
// 詳細資訊分頁的繳款快速入口摘要（紀錄金額為元 → 萬）
const viewPaymentMeta = computed(() => {
  const { paidCount, paidYuan, next } = viewPaymentSummary.value;
  const parts = [];
  if (paidCount > 0) parts.push(`${paidCount} 筆・已繳 ${formatNumber(Math.round(paidYuan / 10000 * 100) / 100, 0)} 萬`);
  if (next) parts.push(`下次 ${formatMonthDay(next.record.expectedDate)}`);
  return parts.join('・') || '尚無紀錄，點此新增';
});
watch(() => props.unitData, (val) => {
  viewUnitDocuments.value = Array.isArray(val?.unitDocuments)
    ? JSON.parse(JSON.stringify(val.unitDocuments))
    : [];
}, { immediate: true });
const unitDocumentsPanelRef = ref(null);

function openDocumentsUpload() {
  if (isEditing.value) return;
  tab.value = 'documents'; // 上傳文件已是獨立分頁，先切過去再開上傳
  // 分頁點開才建立（剛開啟視窗時也可能尚未掛載）→ 稍候重試直到面板就緒
  let tries = 0;
  const tryOpen = () => {
    const panel = unitDocumentsPanelRef.value;
    if (panel && typeof panel.openUpload === 'function') panel.openUpload();
    else if (++tries < 20) setTimeout(tryOpen, 50);
  };
  nextTick(tryOpen);
}

function currentUploaderInfo() {
  const u = userStore.user || {};
  return { userKey: u.key || '', name: u.name || '' };
}
const feeGiftOperator = computed(() => currentUploaderInfo());

/** [上傳文件] Storage 暫存檔轉存至戶別 Drive 資料夾並寫入紀錄（由面板在 Storage 上傳完成後呼叫） */
async function handleUploadUnitDocument(payload) {
  const res = await unitDocumentApi({
    action: 'commit',
    projectId: props.projectId,
    unitId: props.unitData.unitId,
    ...payload,
    uploadedBy: currentUploaderInfo(),
  });
  if (res.status !== 'success' || !res.record) {
    throw new Error(res.message || '轉存至 Google Drive 失敗，請稍後再試');
  }
  viewUnitDocuments.value = [...viewUnitDocuments.value, res.record];
  if (props.unitData) props.unitData.unitDocuments = viewUnitDocuments.value.slice();
  emit('data-updated');
  return res.record;
}

/** [上傳文件] 改種類／名稱，後端同步 Drive 檔名 */
async function handleRenameUnitDocument({ docId, fileName, docType, docTypeLabel }) {
  const res = await unitDocumentApi({
    action: 'rename',
    projectId: props.projectId,
    unitId: props.unitData.unitId,
    docId, fileName, docType, docTypeLabel,
  });
  if (res.status !== 'success' || !res.record) {
    toast.error(res.message || '更新文件失敗，請稍後再試');
    throw new Error(res.message || '更新文件失敗');
  }
  viewUnitDocuments.value = viewUnitDocuments.value.map(d => (d.id === docId ? res.record : d));
  if (props.unitData) props.unitData.unitDocuments = viewUnitDocuments.value.slice();
  if (res.renameWarning) toast.warning('Drive 檔名同步失敗，文件紀錄仍已更新');
  else toast.success('文件已更新');
  emit('data-updated');
  return res.record;
}

/** [上傳文件] 刪除紀錄；勾選時將 Drive 檔案移至垃圾桶，否則保留 */
async function handleDeleteUnitDocument({ docId, trashDriveFile }) {
  const res = await unitDocumentApi({
    action: 'delete',
    projectId: props.projectId,
    unitId: props.unitData.unitId,
    docId,
    trashDriveFile: !!trashDriveFile,
  });
  if (res.status !== 'success') {
    toast.error(res.message || '刪除文件失敗，請稍後再試');
    throw new Error(res.message || '刪除文件失敗');
  }
  viewUnitDocuments.value = viewUnitDocuments.value.filter(d => d.id !== docId);
  if (props.unitData) props.unitData.unitDocuments = viewUnitDocuments.value.slice();
  if (res.trashWarning) toast.warning('紀錄已刪除，但 Drive 檔案移至垃圾桶失敗');
  else toast.success(trashDriveFile ? '文件已刪除並移至 Drive 垃圾桶' : '文件紀錄已刪除（Drive 檔案保留）');
  emit('data-updated');
}

// 介紹費／贈品：檢視模式本地列表，直寫 Firestore 後即時反映
const viewReferralFees = ref([]);
const viewGifts = ref([]);
watch(() => props.unitData, (val) => {
  viewReferralFees.value = Array.isArray(val?.referralFees) ? JSON.parse(JSON.stringify(val.referralFees)) : [];
  viewGifts.value = Array.isArray(val?.gifts) ? JSON.parse(JSON.stringify(val.gifts)) : [];
}, { immediate: true });

/** 介紹費／贈品持久化（局部 updateDoc）；介紹費異動時同步「介紹人姓名／電話」 */
async function persistFeeGifts(changes) {
  const updates = {};
  if (Array.isArray(changes.referralFees)) {
    updates.referralFees = changes.referralFees;
    Object.assign(updates, referrerSyncFields(changes.referralFees));
  }
  if (Array.isArray(changes.gifts)) updates.gifts = changes.gifts;
  const docId = `${props.projectId}_${props.unitData.unitId}`;
  await updateDoc(doc(db, 'salesHouseholds', docId), { ...updates, updatedAt: serverTimestamp() });
  if (updates.referralFees) viewReferralFees.value = updates.referralFees.slice();
  if (updates.gifts) viewGifts.value = updates.gifts.slice();
  // 同步父層傳入的物件快照，修改銷控整包儲存時才不會寫回舊值（store 即時監聽亦會更新）
  if (props.unitData) Object.assign(props.unitData, updates);
  emit('data-updated');
}

// ✅ [備註留言] 檢視模式本地列表：直寫 Firestore 後即時反映（不必進修改銷控）
const viewRemarkNotes = ref([]);
const viewLegacyRemarks = ref('');
watch(() => props.unitData, (val) => {
  viewRemarkNotes.value = Array.isArray(val?.remarkNotes) ? val.remarkNotes.slice() : [];
  viewLegacyRemarks.value = typeof val?.remarks === 'string' ? val.remarks : '';
}, { immediate: true });

const remarkNotesStoragePrefix = computed(() =>
  `unitDetails/${props.projectId}/${props.unitData?.unitId || 'unknown'}/remarkNotes`
);

// ✅ [買方資訊] 檢視模式的客資卡導入／客戶資料卡對話框開關
const isBuyerImportOpen = ref(false);
const isCustomerCardDialogOpen = ref(false);
// 買方資料有變動時，官方 LINE 區塊重新比對客資卡差異
const lineBindingBuyerKey = computed(() => JSON.stringify(
  ['buyerName', 'buyerPhone', 'buyerIdNumber', 'buyerEmail', 'buyerDateOfBirth', 'buyerMailingAddressCity', 'buyerMailingAddressDistrict', 'buyerMailingAddressDetail']
    .map(key => props.unitData?.[key] ?? null)
));

/**
 * [買方資訊] 檢視模式套用客資卡導入結果：
 * 免進「修改銷控」，只更新買方相關欄位直寫 salesHouseholds（局部 updateDoc，避免 updateSalesData 把未帶欄位清空）
 */
async function handleViewBuyerImportApply({ primaryValues, coBuyers }) {
  if (!props.unitData?.unitId) return;
  const updates = {};
  ['buyerName', 'buyerPhone', 'buyerIdNumber', 'buyerEmail', 'buyerDateOfBirth'].forEach(key => {
    if (primaryValues[key] !== undefined) updates[key] = primaryValues[key];
  });
  if (primaryValues.mailingAddress) {
    const { city, district, detail } = primaryValues.mailingAddress;
    if (city) {
      updates.buyerMailingAddressCity = city;
      updates.buyerMailingAddressDistrict = district || '';
    } else if (district) {
      updates.buyerMailingAddressDistrict = district;
    }
    updates.buyerMailingAddressDetail = detail || '';
  }
  // 共同買方：同一筆客資卡（sourceSubmissionId）重複導入 → 更新既有紀錄，不重複新增
  if (Array.isArray(coBuyers) && coBuyers.length > 0) {
    const existing = Array.isArray(props.unitData.coBuyers) ? props.unitData.coBuyers.map(cb => ({ ...cb })) : [];
    coBuyers.forEach(cb => {
      const idx = existing.findIndex(e => e.sourceSubmissionId && e.sourceSubmissionId === cb.sourceSubmissionId);
      if (idx >= 0) existing.splice(idx, 1, cb);
      else existing.push(cb);
    });
    updates.coBuyers = existing;
  }
  if (Object.keys(updates).length === 0) {
    toast.info('沒有需要更新的買方資料');
    return;
  }
  try {
    const docId = `${props.projectId}_${props.unitData.unitId}`;
    await updateDoc(doc(db, 'salesHouseholds', docId), { ...updates, updatedAt: serverTimestamp() });
    // 同步父層傳入的物件快照，畫面立即反映（store 即時監聽亦會更新）
    Object.assign(props.unitData, updates);
    toast.success('買方資料已從客戶資料卡導入');
    emit('data-updated');
  } catch (err) {
    console.error('客資卡導入寫入失敗:', err);
    toast.error('導入失敗：' + (err?.message || '請稍後再試'));
  }
}

/** [備註留言] 持久化：直寫 salesHouseholds，並回填 remarks 字串維持向下相容 */
async function persistRemarkNotes(newNotes) {
  const docId = `${props.projectId}_${props.unitData.unitId}`;
  const summary = buildRemarksSummary(newNotes);
  await updateDoc(doc(db, 'salesHouseholds', docId), {
    remarkNotes: newNotes,
    remarks: summary,
    updatedAt: serverTimestamp(),
  });
  viewRemarkNotes.value = newNotes.slice();
  viewLegacyRemarks.value = summary;
  // 同步父層傳入的物件快照，避免重開 Modal 或列表殘留舊值（store 即時監聽亦會更新）
  if (props.unitData) {
    props.unitData.remarkNotes = newNotes;
    props.unitData.remarks = summary;
  }
}

// ── ✅ 加註說明（檢視模式即時 CRUD；報價模式唯讀） ──
// Why: 需特別留意的事項（例如客戶特殊需求、交屋注意）要一開戶別資訊就看到，
//      且不必進入修改銷控；資料直接寫 Firestore，父層即時監聽會同步，這裡另存本地覆寫供立即刷新。
const annotationOverride = ref(undefined); // undefined = 以 props 為準
watch(() => props.unitData, () => { annotationOverride.value = undefined; });
const viewAnnotation = computed(() => {
  const a = annotationOverride.value !== undefined
    ? annotationOverride.value
    : normalizeUnitAnnotation(props.unitData?.unitAnnotation);
  return a ? { ...a, safeHtml: sanitizeAnnotationHtml(a.html) } : null;
});
const annotationDialog = reactive({ show: false, html: '', saving: false });

function openAnnotationEditor() {
  if (props.viewMode !== 'sales') return;
  annotationDialog.html = viewAnnotation.value?.html || '';
  annotationDialog.show = true;
}
function closeAnnotationEditor() {
  if (annotationDialog.saving) return;
  annotationDialog.show = false;
}
async function persistUnitAnnotation(value) {
  const docId = `${props.projectId}_${props.unitData.unitId}`;
  await updateDoc(doc(db, 'salesHouseholds', docId), {
    unitAnnotation: value,
    updatedAt: serverTimestamp(),
  });
  annotationOverride.value = value ? normalizeUnitAnnotation(value) : null;
  if (props.unitData) props.unitData.unitAnnotation = value;
}
async function saveAnnotation() {
  if (props.viewMode !== 'sales' || !props.unitData) return;
  const html = annotationDialog.html || '';
  annotationDialog.saving = true;
  try {
    if (isAnnotationHtmlEmpty(html)) {
      await persistUnitAnnotation(null);
      toast.success('已清除說明');
    } else {
      await persistUnitAnnotation({
        html,
        updatedAt: new Date().toISOString(),
        updatedBy: userStore.user?.name || '',
      });
      toast.success('說明已儲存');
    }
    annotationDialog.show = false;
  } catch (err) {
    console.error('儲存加註說明失敗:', err);
    toast.error(`儲存失敗：${err.message || err}`);
  } finally {
    annotationDialog.saving = false;
  }
}
async function deleteAnnotation() {
  if (props.viewMode !== 'sales' || !props.unitData || !viewAnnotation.value) return;
  if (!window.confirm(`確定刪除 ${props.unitData.unitId} 的說明？`)) return;
  annotationDialog.saving = true;
  try {
    await persistUnitAnnotation(null);
    annotationDialog.show = false;
    toast.success('已刪除說明');
  } catch (err) {
    console.error('刪除加註說明失敗:', err);
    toast.error(`刪除失敗：${err.message || err}`);
  } finally {
    annotationDialog.saving = false;
  }
}

/**
 * [戶別繳款紀錄] 快速新增（檢視模式，不經修改銷控）：
 * 有圖檔則後端一併上傳並命名，寫入成功後即時更新本地列表。
 */
async function handleQuickAddPaymentRecord({ date, amount, note, file, silent, ...planFields }) {
  let base64 = null;
  if (file) {
    base64 = await paymentProofFileToBase64(file);
  }
  const res = await paymentProofApi({
    action: 'addRecord',
    projectId: props.projectId,
    unitId: props.unitData.unitId,
    base64,
    date,
    amount,
    note,
    ...planFields, // planFields 只含面板實際帶的預計欄位：callable 會把 undefined 編碼成 null，後端視為清除
    paidBy: userStore.user?.name || ''
  });
  if (res.status !== 'success' || !res.record) {
    throw new Error(res.message || '請稍後再試');
  }
  viewPaymentRecords.value = [...viewPaymentRecords.value, res.record];
  if (silent) return; // 連續寫入由面板統一提示與刷新（plans-saved）
  toast.success('繳款紀錄已新增');
  emit('data-updated');
}

/**
 * [戶別繳款紀錄] 快速編輯（檢視模式，不經修改銷控）：
 * 可換圖（舊圖保留於 Drive）或移除憑證；無換圖時內容異動由後端自動同步 Drive 檔名。
 */
async function handleQuickUpdatePaymentRecord({ recordId, date, amount, note, file, removeFile, silent, ...planFields }) {
  let base64 = null;
  if (file) {
    base64 = await paymentProofFileToBase64(file);
  }
  const res = await paymentProofApi({
    action: 'updateRecord',
    projectId: props.projectId,
    unitId: props.unitData.unitId,
    recordId,
    base64,
    removeFile: !!removeFile,
    date,
    amount,
    note,
    ...planFields,
    paidBy: userStore.user?.name || ''
  });
  if (res.status !== 'success' || !res.record) {
    throw new Error(res.message || '請稍後再試');
  }
  viewPaymentRecords.value = viewPaymentRecords.value.map(r => (r.id === recordId ? res.record : r));
  if (res.renameWarning) {
    toast.warning('憑證 Drive 檔名同步失敗，紀錄內容仍已更新');
  }
  if (res.trashWarning) {
    toast.warning('憑證已移除，但 Drive 檔案移至垃圾桶失敗');
  }
  if (silent) return; // 連續寫入由面板統一提示與刷新（plans-saved）
  toast.success('繳款紀錄已更新');
  emit('data-updated');
}

/** [戶別繳款紀錄] 快速刪除（檢視模式）：紀錄刪除後 Drive 憑證一併移至垃圾桶。 */
async function handleQuickDeletePaymentRecord({ recordId }) {
  const res = await paymentProofApi({
    action: 'deleteRecord',
    projectId: props.projectId,
    unitId: props.unitData.unitId,
    recordId
  });
  if (res.status !== 'success') {
    throw new Error(res.message || '請稍後再試');
  }
  viewPaymentRecords.value = viewPaymentRecords.value.filter(r => r.id !== recordId);
  if (res.trashWarning) {
    toast.warning('紀錄已刪除，但 Drive 憑證檔案移至垃圾桶失敗');
  }
  toast.success('繳款紀錄已刪除');
  emit('data-updated');
}

/**
 * [戶別繳款紀錄] 修改銷控儲存成功後：進入編輯時有憑證，儲存時紀錄已刪除或憑證已清空（改回預計）→ 憑證移至垃圾桶（失敗僅警告）。
 * 更換憑證維持原規則，舊檔保留於 Drive。
 */
async function trashRemovedPaymentProofs(savedRecords, previousSnapshot) {
  const savedById = new Map((savedRecords || []).filter(r => r && r.id).map(r => [r.id, r]));
  const toTrash = [...previousSnapshot.entries()]
    .filter(([id, snap]) => snap.fileId && (!savedById.has(id) || !savedById.get(id).file))
    .map(([, snap]) => snap.fileId);
  if (toTrash.length === 0) return;
  savingText.value = '正在清理已刪除的繳款憑證';
  let failed = 0;
  for (const fileId of toTrash) {
    const res = await paymentProofApi({
      action: 'trashFile',
      projectId: props.projectId,
      unitId: props.unitData.unitId,
      fileId
    });
    if (res.status !== 'success' || res.trashWarning) failed += 1;
  }
  if (failed > 0) {
    toast.warning(`有 ${failed} 個已刪除紀錄的 Drive 憑證未能移至垃圾桶`);
  }
}

function clearPaymentRecordsPendingState() {
  const list = editingData.value?.paymentRecords;
  if (!Array.isArray(list)) return;
  list.forEach(r => {
    if (r && r._pendingPreviewUrl) {
      try { URL.revokeObjectURL(r._pendingPreviewUrl); } catch (e) { /* noop */ }
    }
  });
}

/**
 * [戶別繳款紀錄] 修改銷控會整包覆寫繳款紀錄：儲存前重讀，他人已改過就中止，避免把對方的變更（如標記已繳）蓋回去。
 */
async function assertPaymentRecordsNotChangedByOthers() {
  const snap = await getDoc(doc(db, 'salesHouseholds', `${props.projectId}_${props.unitData.unitId}`));
  const current = (Array.isArray(snap.data()?.paymentRecords) ? snap.data().paymentRecords : []).filter(r => r && r.id);
  const changedByOthers = current.length !== paymentRecordsSnapshot.size
    || current.some((r) => {
      const baseline = paymentRecordsSnapshot.get(r.id);
      return !baseline || baseline.updatedAt !== (r.updatedAt || '');
    });
  if (changedByOthers) {
    throw new Error('繳款紀錄已被其他人修改，請重新載入後再編輯。');
  }
}

/**
 * [戶別繳款紀錄] 儲存前處理：驗證 → 既有圖檔改名同步（失敗僅警告）→ 上傳待上傳憑證（失敗中止）→ 清理內部欄位。
 * 已上傳成功的憑證資訊會即時寫回紀錄，儲存失敗重試時不會重複上傳。
 * 預計紀錄不動 Drive，實繳內容固定為空。
 */
async function preparePaymentRecordsForSave() {
  const list = editingData.value?.paymentRecords;
  if (!Array.isArray(list) || list.length === 0) return;

  const isPlannedRow = r => paymentRowKind(r) === 'planned';

  // 1. 驗證：預計紀錄要有預計日；已繳紀錄要有繳款日與正整數金額（元）
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    const labelText = r.period || r.note;
    const label = labelText ? `「${labelText}」` : `第 ${i + 1} 筆`;
    const expected = r.expectedAmount;
    if (expected !== null && expected !== undefined && expected !== ''
      && (!Number.isInteger(Number(expected)) || Number(expected) <= 0)) {
      throw new Error(`繳款紀錄${label}預計金額必須為大於 0 的整數（元）。`);
    }
    if (isPlannedRow(r)) {
      if (!isValidYmd(r.expectedDate) && !(Number(r.expectedAmount) > 0)) {
        throw new Error(`預計繳款${label}的預計日和預計金額至少要填一個。`);
      }
      continue;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(r.date || ''))) {
      throw new Error(`繳款紀錄${label}未選擇繳款日。`);
    }
    const amountNum = Number(r.amount);
    if (!Number.isInteger(amountNum) || amountNum <= 0) {
      throw new Error(`繳款紀錄${label}金額必須為大於 0 的整數（元）。`);
    }
  }

  const unitId = props.unitData.unitId;

  // 2. 既有圖檔且日期/金額/備註有異動 → 同步 Drive 檔名（失敗僅警告，不中斷儲存）
  for (const r of list) {
    if (isPlannedRow(r)) continue;
    if (!r.file || !r.file.fileId || r._pendingFile) continue;
    const snap = paymentRecordsSnapshot.get(r.id);
    if (!snap) continue;
    const changed = snap.date !== r.date
      || Number(snap.amount) !== Number(r.amount)
      || (snap.note || '') !== (r.note || '')
      || (snap.period || '') !== (r.period || '');
    if (!changed) continue;
    const res = await paymentProofApi({
      action: 'rename',
      projectId: props.projectId,
      unitId,
      fileId: r.file.fileId,
      date: r.date,
      amount: Number(r.amount),
      period: r.period || '',
      note: r.note || ''
    });
    if (res.status === 'success' && res.file) {
      r.file = { ...r.file, fileName: res.file.fileName, webViewLink: res.file.webViewLink || r.file.webViewLink };
    } else {
      toast.warning(`繳款憑證「${r.file.fileName}」檔名同步失敗，資料仍會照常儲存。`);
    }
  }

  // 3. 上傳待上傳憑證（預計紀錄不可附憑證）
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!r._pendingFile || isPlannedRow(r)) continue;
    savingText.value = `正在上傳繳款憑證（第 ${i + 1} 筆）`;
    const base64 = await paymentProofFileToBase64(r._pendingFile);
    const res = await paymentProofApi({
      action: 'upload',
      projectId: props.projectId,
      unitId,
      base64,
      date: r.date,
      amount: Number(r.amount),
      period: r.period || '',
      note: r.note || ''
    });
    if (res.status !== 'success' || !res.file) {
      throw new Error(`繳款 #${i + 1} 憑證上傳失敗：${res.message || '請稍後再試'}`);
    }
    r.file = res.file;
    if (r._pendingPreviewUrl) {
      try { URL.revokeObjectURL(r._pendingPreviewUrl); } catch (e) { /* noop */ }
    }
    delete r._pendingFile;
    delete r._pendingPreviewUrl;
  }

  // 4. 正規化狀態；防禦性清理：確保 File 物件、本地預覽 URL 與編輯用標記不會進入 Firestore payload
  const nowIso = new Date().toISOString();
  const operator = userStore.user?.name || '';
  const toExpectedAmount = v => (v === '' || v === null || v === undefined ? null : Number(v));
  editingData.value.paymentRecords = list.map((r) => {
    const planned = isPlannedRow(r);
    const { _kind, _markedPaid, _pendingFile, _pendingPreviewUrl, ...rest } = r;
    const before = paymentRecordsSnapshot.get(r.id);
    if (planned) {
      if (_pendingPreviewUrl) {
        try { URL.revokeObjectURL(_pendingPreviewUrl); } catch (e) { /* noop */ }
      }
      return {
        ...rest,
        // 沒有預計日的預計繳款靠來源標記判定
        planSource: rest.planSource || 'manual',
        expectedDate: isValidYmd(rest.expectedDate) ? rest.expectedDate : null,
        date: '',
        amount: null,
        file: null,
        expectedAmount: toExpectedAmount(rest.expectedAmount),
        ...(before && !before.planned ? { paidAt: null, paidBy: null } : {}),
      };
    }
    const paid = { ...rest, amount: Number(rest.amount) };
    if ('expectedAmount' in rest) paid.expectedAmount = toExpectedAmount(rest.expectedAmount);
    if (rest.expectedDate === '') paid.expectedDate = null;
    // 只有這次編輯標記已繳，或編輯前是預計、現在轉已繳的紀錄才記錄操作時間與操作人；一般修改已繳不動
    if ((_markedPaid || before?.planned) && !rest.paidAt) {
      paid.paidAt = nowIso;
      paid.paidBy = operator;
    }
    return paid;
  });
}

// 5. [修改] saveChanges：儲存成功後才執行車位寫入
async function saveChanges() {
  if (!editingData.value) return;

  // 房土比驗證：兩比例加總必須=100（允許 0/0 代表未設定）
  const h = Number(editingData.value.housePriceRatio) || 0;
  const l = Number(editingData.value.landPriceRatio) || 0;
  const sum = Math.round((h + l) * 100) / 100;
  if (sum !== 0 && Math.abs(sum - 100) > 0.001) {
    if (sectionEditDialog.value.show) {
      toast.error(`房土比加總 ${sum}% 不等於 100%，無法儲存。請先用「修改銷控」→「房土比」修正。`);
      return;
    }
    activeEditSection.value = 'ratio'; // 🖥️ 直接把使用者帶到出問題的區塊
    activeMobileEditSection.value = 'ratio';
    focusedEditSection.value = null; // 單區塊編輯時放開導覽，否則看不到房土比區塊
    toast.error(`房土比加總 ${sum}% 不等於 100%，無法儲存。請調整「房屋價款比例」或「土地價款比例」。`);
    return;
  }

  // ✅ 檢查價格是否被變更（總額為衍生值，取衍生後的結果比較）
  const originalPriceList = Number(props.unitData?.price_list_house_total) || 0;
  const newPriceList = Number(editingListTotal.value) || 0;
  const originalPriceFloor = Number(props.unitData?.price_floor_house_total) || 0;
  const newPriceFloor = Number(editingFloorTotal.value) || 0;

  if (originalPriceList !== newPriceList || originalPriceFloor !== newPriceFloor) {
    showPriceChangeDialog.value = true; // 打開確認彈窗
    return;
  }

  // 若沒變更，直接儲存
  await executeSaveChanges();
}

function withoutPaymentRecords(data) {
  const { paymentRecords, ...rest } = data;
  return rest;
}

async function executeSaveChanges() {
  showPriceChangeDialog.value = false; // 關閉彈窗
  isSaving.value = true;
  savingText.value = '正在儲存變更';
  try {
    // ✅ [新增] 先上傳備註待上傳圖片，將 URL 合併到 priceRemarkImages
    if (priceRemarkPendingFiles.value.length > 0) {
      savingText.value = '正在上傳備註圖片';
      const uploaded = await uploadPriceRemarkPendingImages();
      if (!Array.isArray(editingData.value.priceRemarkImages)) {
        editingData.value.priceRemarkImages = [];
      }
      editingData.value.priceRemarkImages.push(...uploaded);
      // 釋放 ObjectURL（即使後續流程失敗，URL 也應釋放）
      for (const item of priceRemarkPendingFiles.value) {
        try { URL.revokeObjectURL(item.previewUrl); } catch (e) { /* noop */ }
      }
      priceRemarkPendingFiles.value = [];
      savingText.value = '正在儲存變更';
    }

    // ✅ [戶別繳款紀錄] 沒變更就不送，避免以舊快照覆蓋；有變更：確認無他人修改 → 驗證 → Drive 檔名同步 → 上傳憑證（失敗會 throw 中止儲存）
    const paymentRecordsChanged = paymentRecordsFingerprint(editingData.value.paymentRecords) !== paymentRecordsBaseline;
    if (paymentRecordsChanged) {
      await assertPaymentRecordsNotChangedByOthers(); // 先擋一次，避免白傳檔案
      await preparePaymentRecordsForSave();
      await assertPaymentRecordsNotChangedByOthers(); // 上傳憑證需要時間，寫入前再確認
    }
    savingText.value = '正在儲存變更';

    const data = editingData.value;

    // 💰 房屋總表價／總底價一律由明細衍生，露臺單價(表價)同步重算（見 utils/priceDerive.js）
    applyDerivedPrices(data, props.unitData || {});

    // ✅ [備註留言] 備註改由檢視模式即時 CRUD 維護，編輯表單不再送出，
    // 避免以進入編輯時的舊快照覆蓋期間新增的留言（merge: true 會保留既有值）
    delete data.remarks;
    delete data.remarkNotes;
    // ✅ [加註說明] 同備註：由檢視模式即時維護，編輯表單不送出
    delete data.unitAnnotation;

    const payload = {
      projectName: props.projectName,
      projectId: props.projectId,
      unitId: props.unitData.unitId,
      data: paymentRecordsChanged ? data : withoutPaymentRecords(data)
    };

    const result = await updateSalesData(payload);
    if (result.status !== 'success') throw new Error(result.message);
    if (result.notification?.statusChanged) pendingStatusNotification = result.notification;

    // ✅ [戶別繳款紀錄] 儲存成功後同步檢視模式本地列表，並將已刪除紀錄的 Drive 憑證移至垃圾桶
    // 比對基準立即更新：後續車位寫入失敗再按儲存時，才不會把自己剛存的內容誤判成他人修改
    if (paymentRecordsChanged) {
      const previousSnapshot = paymentRecordsSnapshot;
      resetPaymentRecordsBaseline(data.paymentRecords);
      viewPaymentRecords.value = JSON.parse(JSON.stringify(data.paymentRecords || []));
      await trashRemovedPaymentProofs(data.paymentRecords, previousSnapshot);
    }

    // ✅ [新增] Firestore 寫入成功後，才從 Storage 真正刪除已標記的舊備註圖片
    if (priceRemarkPendingDeletions.value.length > 0) {
      await deletePriceRemarkMarkedImages();
      priceRemarkPendingDeletions.value = [];
    }

    // ✅ [關鍵] 戶別資料儲存成功後，才寫入暫存的車位變動；失敗時保留暫存，再按一次儲存可重試
    try {
      if (editingParkingSelection.value) {
        console.log('🚗 正在執行延遲的車位資料庫更新...');
        await commitParkingChanges(props.unitData.unitId, editingParkingSelection.value, parkingCommitTouchedIds);
        editingParkingSelection.value = null;
        parkingCommitTouchedIds.clear();
      } else {
        // 車位未變動，仍需同步戶別欄位（後台狀態/銷售人員/買方姓名）至持有車位
        await syncOwnedParkingFields(props.unitData.unitId);
      }
    } catch (parkingError) {
      throw new Error(`車位寫入失敗，戶別資料已儲存，請再按一次儲存重試：${parkingError.message}`);
    }

    // 銷控狀態若有變動且有候選通知人員 → 開啟通知對話框，由其關閉時收尾；否則直接收尾
    const notif = pendingStatusNotification || result.notification;
    pendingStatusNotification = null;
    // 區塊編輯對話框：儲存後只關對話框，戶別資訊留在原地（資料由 data-updated 重新載入）
    const fromSectionDialog = sectionEditDialog.value.show;
    if (fromSectionDialog) cancelSectionEdit();
    if (notif?.statusChanged && (notif.eligibleRecipients?.length > 0)) {
      toast.success('儲存成功');
      openNotifyDialog(notif, 'update', fromSectionDialog ? 'data-updated' : 'data-updated-close');
    } else {
      if (notif?.statusChanged) toast.info('儲存成功（無可通知人員）');
      else toast.success('儲存成功');
      emit('data-updated');
      if (!fromSectionDialog) close();
    }
  } catch (error) {
    console.error('儲存失敗:', error);
    alert(`儲存失敗: ${error.message}`);
  } finally {
    isSaving.value = false;
  }
}

// 取得目前單位的銷控狀態
const currentSalesStatus = computed(() => {
  if (!props.unitData) return '';
  // 直接返回 backend 的銷控狀態，不設置預設值
  return props.unitData.salesStatus_backend || '';
});

// 檢查單位是否可以加入報價
const canAddToQuote = computed(() => {
  if (!props.unitData) return false;

  // 在報價模式下檢查銷售狀態／本戶隱藏總價 (🔐 隱藏功能：解鎖後可加報價)
  if (isQuotePriceRestricted.value && !showHiddenPriceQuote.value) {
    return false;
  }

  // 檢查必要的價格資訊
  const hasValidPrice = props.unitData.price_list_house_total > 0;

  return hasValidPrice;
});

// 動態計算加入報價按鈕的文字
const addToQuoteButtonText = computed(() => {
  if (!props.unitData) return '加入報價';

  // 在銷控模式下，只有當有狀態時才顯示
  if (props.viewMode === 'sales' && currentSalesStatus.value) {
    return `加入報價 (${currentSalesStatus.value})`;
  }

  return '加入報價';
});

// 處理加入報價
function handleAddToQuote() {
  if (!props.unitData) {
    toast.error('無法加入報價：缺少單位資料', {
      position: POSITION.BOTTOM_CENTER
    });
    return;
  }

  if (!canAddToQuote.value) {
    if (props.viewMode === 'quote' && props.unitData.salesStatus_quote === '已售') {
      toast.error('報價模式下無法加入已售出的單位', {
        position: POSITION.BOTTOM_CENTER
      });
    } else if (props.viewMode === 'quote' && !qf('priceTotal')) {
      toast.error('此戶別不提供報價', {
        position: POSITION.BOTTOM_CENTER
      });
    } else {
      toast.error('此單位目前無法加入報價', {
        position: POSITION.BOTTOM_CENTER
      });
    }
    return;
  }

  // 確保必要資料的完整性
  console.log('Adding unit with area:', props.unitData.area_house_ping);
  // 白名單投影（底價／買方不進報價單）；報價模式再套用「報價顯示」設定
  // 🔐 已解鎖時不套可見性（與已售解鎖後可報價一致）
  const applyVisibility = props.viewMode === 'quote' && !showHiddenPriceQuote.value;
  const unitData = toQuoteUnitData(props.unitData, applyVisibility ? props.project : undefined);

  // ✅ [打勾] 3. 捕捉 addItem 的回傳值
  const success = quoteStore.addItem(unitData);

  // ✅ [打勾] 4. 根據回傳值顯示 toast
  if (success) {
    toast.success(`戶別 ${unitData.戶別} 成功加入報價`, {
      position: POSITION.BOTTOM_CENTER
    });
  }
}

const firstPlan = computed(() => hasFloorplans.value ? props.unitData.floorplans[0] : null);
const proxiedFirstImageUrl = computed(() => {
  if (firstPlan.value && firstPlan.value.type === 'image' && firstPlan.value.url) {
    return `${IMAGE_PROXY_BASE_URL}/api/image-proxy?url=${encodeURIComponent(firstPlan.value.url)}`;
  }
  return '';
});

const shouldHidePrice = computed(() => isQuotePriceRestricted.value);

// 全螢幕檢視（縮放 / 丈量）在 UnitImageFullscreenViewer，高頻更新不會重繪整個戶別資訊
const openFullscreenViewer = () => {
  if (!currentImage.value) return;
  if (panoramaTypeOf(currentImage.value)) openPanoramaViewer();
  else fullscreenViewerDialog.value = true;
};
const openPanoramaViewer = () => {
  fullscreenViewerDialog.value = false;
  panoramaDialog.value = true;
};
const openFlatViewer = () => {
  panoramaDialog.value = false;
  fullscreenViewerDialog.value = true;
};

// 視窗由父層第一次開啟後保留掛載、換戶別只更新資料（效能）；
// 因此每次開啟都要把狀態還原成「剛建立」的樣子，行為與過去每次重建一致
// 檢視模式的子面板（備註草稿、展開狀態、快速新增表單…）每次開啟重新建立，不沿用上一戶的輸入
const panelOpenSeq = ref(0);
const panelOpenKey = computed(() => `${props.unitData?.unitId || ''}-${panelOpenSeq.value}`);
function resetForOpen() {
  panelOpenSeq.value++;
  if (isEditing.value) cancelEditing();
  if (sectionEditDialog.value.show) cancelSectionEdit();
  tab.value = 'info';
  tempParkingSelection.value = null;
  resetParkingCommitDraft(); // 重置編輯暫存
  currentImageIndex.value = 0;
  isPriceEditable.value = false;
  activeEditSection.value = 'sales';
  activeMobileEditSection.value = 'all';
  keySequence.value = '';
  showHiddenPriceQuote.value = false;
  // 上次留著沒關的附屬視窗 / 面板
  isUnitToolsSheetOpen.value = false;
  showCancelDialog.value = false;
  showPriceChangeDialog.value = false;
  showRealPriceReportDialog.value = false;
  isFullscreenImageOpen.value = false;
  fullscreenViewerDialog.value = false;
  panoramaDialog.value = false;
  paymentSettingsDialog.value = false;
  contractDocDialog.value = false;
  showParkingSpotEditor.value = false;
  isQuickParkingPickerOpen.value = false;
  isHoldParkingPickerOpen.value = false;
  releaseHoldDialog.value.show = false;
  showRatioBreakdown.value = false;
  isBuyerImportOpen.value = false;
  isCustomerCardDialogOpen.value = false;
  annotationDialog.show = false;
}

// 依父層指定的初始狀態開啟：切到指定分頁、直接進入修改銷控或自動彈出上傳文件
function applyInitialOpenState() {
  if (props.viewMode !== 'sales') return;
  if (props.initialTab && props.initialTab !== 'info') tab.value = props.initialTab;
  if (props.initialEditing) nextTick(() => startEditing());
  else if (props.autoOpenDocumentsUpload) nextTick(() => openDocumentsUpload());
}

// 退戶紀錄分頁 badge：分頁點開才建立，筆數在這裡另外取得（同建案共用快取，不必每戶重抓）
let cancelledCountSeq = 0;
async function loadCancelledCount() {
  const seq = ++cancelledCountSeq;
  unitCancelledCount.value = 0;
  const unitId = props.unitData?.unitId;
  if (props.viewMode !== 'sales' || !props.projectId || !unitId) return;
  const result = await getCancelledPurchasesCached(props.projectId, false, true);
  if (seq !== cancelledCountSeq || result?.status !== 'success') return;
  unitCancelledCount.value = (result.data || []).filter(i => i.unitId === unitId).length;
}

watch(() => props.show, (newVal) => {
  if (newVal) {
    if (props.projectId) statusColorStore.fetchColors(props.projectId);
    resetForOpen();
    applyInitialOpenState();
    loadCancelledCount();
  } else {
    fullscreenViewerDialog.value = false;
    panoramaDialog.value = false;
  }
});

function close() {
  if (isEditing.value) cancelEditing();
  if (sectionEditDialog.value.show) cancelSectionEdit();
  emit('update:show', false);
}

function formatNumber(value, frac = 0) {
  if (value === null || value === undefined || String(value).trim() === '') return frac > 0 ? (0).toFixed(frac) : '0';
  const num = Number(value);
  if (isNaN(num)) return 'N/A';
  return num.toLocaleString('en-US', { minimumFractionDigits: frac, maximumFractionDigits: frac });
}

function formatPercentage(value) {
  const num = parseFloat(value);
  if (isNaN(num)) return 'N/A';
  return `${(num * 100).toFixed(2)}%`;
}

function formatBoolean(value) {
  if (value === true) return '是';
  if (value === false) return '否';
  return '-';
}

function formatDate(dateInput) {
  if (!dateInput) return '-';

  // 1. 處理新格式：ROC 物件 { year, month, day }
  if (typeof dateInput === 'object' && 'year' in dateInput && 'month' in dateInput) {
    const ceYear = Number(dateInput.year) + 1911;
    const month = String(dateInput.month).padStart(2, '0');
    const day = String(dateInput.day).padStart(2, '0');
    return `${ceYear}/${month}/${day}`;
  }

  let date;

  // 2. 處理 Firestore Timestamp (原本的物件)
  if (typeof dateInput.toDate === 'function') {
    date = dateInput.toDate();
  }
  // 3. [新增] 處理 Firestore Timestamp 序列化後的物件 (JSON.stringify 後的結果)
  else if (typeof dateInput === 'object' && 'seconds' in dateInput) {
    date = new Date(dateInput.seconds * 1000);
  }
  // 4. 處理 JS Date 或 timestamps
  else {
    date = new Date(dateInput);
  }

  if (isNaN(date.getTime())) return '無效日期';
  return date.toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

function formatAddress(data, type) {
  if (!data) return '-';
  const city = data[`buyer${type}AddressCity`] || '';
  const district = data[`buyer${type}AddressDistrict`] || '';
  const detail = data[`buyer${type}AddressDetail`] || '';
  const fullAddress = `${city}${district}${detail}`;
  return fullAddress || '-';
}

// 3. [重構] handleParkingUpdate：現在只做前端暫存，不再執行資料庫寫入
async function handleParkingUpdate(parkingUpdateData) {
  const { unitId, parkingList } = parkingUpdateData;

  // 情境 A：來自「付款表設定」（修改銷控與區塊編輯對話框都不算）
  if (!isEditing.value && !sectionEditDialog.value.show) {
    console.log('🧪 [前端模式] 僅更新付款表暫存');
    tempParkingSelection.value = parkingList;
    return;
  }

  // 情境 B：來自「修改銷控」編輯中
  console.log('🧪 [編輯暫存] 記錄車位變動，待儲存變更時才寫入資料庫');

  // 編輯暫存模式
  editingData.value['持有車位'] = parkingList.map(p => ({
    ...p,
    '車位編號': p.spotId || p['車位編號'],
    '車位成交價': p.price_transaction || p['車位成交價'],
    // ✅ [修復] 確保暫存時也對應到正確的底價鍵名
    '車位底價': p.price_floor || p['底價'] || p['車位底價'] || 0,
    '車位尺寸': p.size || p['車位尺寸'] || '標準'
  }));

  // 記錄這份清單供儲存按鈕使用
  editingParkingSelection.value = parkingList;
}

// ✅ [新增] 車位未變動時，同步戶別關鍵欄位至所有持有車位
async function syncOwnedParkingFields(unitId) {
  const data = editingData.value;
  if (!data) return;

  const allParkingData = props.allData?.['車位'] || [];
  // 準備購買（保留等）的車位狀態由車位端自行維護，不跟著戶別欄位同步；以儲存前的戶別狀態判斷本戶車位
  const ownedParkings = allParkingData.filter(p => isDealParking(p, unitId, props.unitData?.salesStatus_backend));

  if (ownedParkings.length === 0) return;

  console.log(`🚗 同步戶別欄位至 ${ownedParkings.length} 個持有車位...`);
  for (const parking of ownedParkings) {
    if (parking.id) {
      await updateParkingLot(parking.id, {
        status_backend: data.salesStatus_backend || null,
        salesperson: normalizeSalespersons(data.salesperson),
        salespersonUserKey: normalizeSalespersons(data.salespersonUserKey),
        buyerName: data.buyerName || null,
        updatedAt: new Date()
      });
    }
  }
}

// 4. [新增] 專門處理資料庫寫入的輔助函式
// touchedIds：修改銷控重試用。寫入都是覆蓋值，重跑不會重複綁定；上次動過的車位這次也納入解除，但已綁給其他戶的不動
async function commitParkingChanges(unitId, parkingList, touchedIds = null) {
  const allParkingData = props.allData?.['車位'] || [];
  // 編輯中用暫存資料；檢視模式（車位明細快速修改）用目前戶別資料
  const src = editingData.value || props.unitData || {};

  // 🔄 步驟1：清除舊關聯（準備購買的車位不在編輯清單內，保持原綁定不動；以儲存前的戶別狀態判斷）
  const currentOwnedParkings = allParkingData.filter(p => isDealParking(p, unitId, props.unitData?.salesStatus_backend)
    || (touchedIds?.has(p.id) && (!p.buyerUnitId || p.buyerUnitId === unitId)));
  currentOwnedParkings.forEach(p => { if (p.id) touchedIds?.add(p.id); });
  for (const parking of currentOwnedParkings) {
    if (parking.id) {
      await updateParkingLot(parking.id, {
        buyerUnitId: null,
        buyerName: null,
        price_transaction: null,
        status: null,
        status_backend: null,
        salesperson: [],
        salespersonUserKey: [],
        remarks: null,
        updatedAt: new Date()
      });
    }
  }

  // 🔄 步驟2：設定新關聯
  for (const newParking of parkingList) {
    const existingParking = allParkingData.find(p => p.spotId === newParking.spotId);
    if (existingParking && existingParking.id) {
      await updateParkingLot(existingParking.id, {
        buyerUnitId: unitId,
        buyerName: src.buyerName || null,
        price_transaction: newParking.price_transaction || null,
        status: '已售',
        status_backend: src.salesStatus_backend || null,
        salesperson: normalizeSalespersons(src.salesperson),
        salespersonUserKey: normalizeSalespersons(src.salespersonUserKey),
        remarks: newParking.remarks || null,
        updatedAt: new Date()
      });
      touchedIds?.add(existingParking.id);
    }
  }
}


// ✅ [打勾] 新增：格式化民國日期函數
function formatROCDate(dateInput) {
  if (!dateInput) return '-';

  // 1. 處理新格式：ROC 物件 { year, month, day }
  if (typeof dateInput === 'object' && 'year' in dateInput && 'month' in dateInput) {
    return `民國 ${dateInput.year} 年 ${dateInput.month} 月 ${dateInput.day} 日`;
  }

  let date;
  // 處理 Firestore Timestamp 或原生 Date 物件
  if (typeof dateInput.toDate === 'function') {
    date = dateInput.toDate();
  } else if (typeof dateInput === 'object' && 'seconds' in dateInput) {
    // [新增] 處理序列化後的 Timestamp
    date = new Date(dateInput.seconds * 1000);
  } else {
    date = new Date(dateInput);
  }

  if (isNaN(date.getTime())) return '無效日期';

  const rocYear = date.getFullYear() - 1911;
  const month = date.getMonth() + 1;
  const day = date.getDate();

  return `民國 ${rocYear} 年 ${month} 月 ${day} 日`;
}

// ✅ [新增] 下載 Excel 功能
const downloadExcel = async () => {
  const sourceData = enrichedUnitData.value || props.unitData;
  if (!sourceData) {
    toast.error('無資料可下載');
    return;
  }

  const mainData = {
    '建案名稱': props.projectName || '',
    '戶別': sourceData.unitId || '',

    // 面積資訊
    '房屋總面積(坪)': formatNumber(sourceData.area_house_ping, 2),
    '房屋總面積(m²)': formatNumber(sourceData.area_house_sqm, 2),
    '公設比': formatPercentage(sourceData.common_area_ratio),
    '主建物(坪)': formatNumber(sourceData.area_main_ping, 2),
    '主建物(m²)': formatNumber(sourceData.area_main_sqm, 2),
    '附屬建物(坪)': formatNumber(sourceData.area_ancillary_ping, 2),
    '附屬建物(m²)': formatNumber(sourceData.area_ancillary_sqm, 2),
    '共用部分(坪)': formatNumber(sourceData.area_common_ping, 2),
    '共用部分(m²)': formatNumber(sourceData.area_common_sqm, 2),
    '露臺(坪)': formatNumber(sourceData.area_terrace_ping, 2),
    '土地持分(坪)': formatNumber(sourceData.land_share_ping, 2),
    '土地持分(m²)': formatNumber(sourceData.land_share_sqm, 2),

    '合約方式': sourceData.contractType || '',
    '是否首購': formatBoolean(sourceData.isFirstTimeBuyer),
    '房屋成交價(萬)': formatNumber(sourceData.price_transaction_house),
    '房屋單價(萬/坪)': formatNumber(calculatedTransactionUnitPrice.value, 2),
    '房屋底價(萬)': formatNumber(sourceData.price_floor_house_total),
    '房屋底價單價(萬/坪)': formatNumber(calculatedBaseUnitPrice.value, 2),
    '車位總成交價(萬)': formatNumber(parkingTotalTransactionPrice.value),
    '車位總底價(萬)': formatNumber(parkingTotalFloorPrice.value),
    '成交總價(萬)': formatNumber(grandTotalTransactionPrice.value),
    '總底價(萬)': formatNumber(totalFloorPrice.value),
    '溢差價(萬)': formatNumber(pricePremium.value),
    '淨溢差價(萬)': formatNumber(netPricePremium.value, 2),
    '銷控後台狀態': sourceData.salesStatus_backend || '',
    '銷售人員': formatSalespersons(sourceData.salesperson, ',', ''),
    '銷售人員userKey': formatSalespersons(sourceData.salespersonUserKey, ',', ''),
    '小訂日期': formatDate(sourceData.payment_deposit_date),

    '補足日期': formatDate(sourceData.payment_complete_date) || formatDate(sourceData.payment_top_up_date), // 嘗試多種可能命名

    '簽約日期': formatDate(sourceData.payment_contract_date),

    '買方姓名': sourceData.buyerName || '',
    '身分證字號': sourceData.buyerIdNumber || '',
    '聯絡電話': sourceData.buyerPhone || '',
    'EMAIL': sourceData.buyerEmail || '',
    '通訊地址': formatAddress(sourceData, 'Mailing'),
    '戶籍地址': formatAddress(sourceData, 'Permanent'),
    '出生年月日 (西元)': formatDate(sourceData.buyerDateOfBirth),
    '出生年月日 (民國)': formatROCDate(sourceData.buyerDateOfBirth),
    '備註': sourceData.remarks || ''
  };

  const parkingItems = assignedParkingLots.value || [];
  const rowCount = Math.max(1, parkingItems.length);
  const data = [];

  // 定義欄位順序
  const headers = [
    '建案名稱', '戶別',
    '車位編號', '車位尺寸', '車位底價(萬)', '車位成交價(萬)',
    '房屋總面積(坪)', '房屋總面積(m²)', '公設比',
    '主建物(坪)', '主建物(m²)', '附屬建物(坪)', '附屬建物(m²)', '共用部分(坪)', '共用部分(m²)', '露臺(坪)', '土地持分(坪)', '土地持分(m²)',

    '合約方式', '是否首購',
    '房屋成交價(萬)', '房屋單價(萬/坪)', '房屋底價(萬)', '房屋底價單價(萬/坪)',
    '車位總成交價(萬)', '車位總底價(萬)', '成交總價(萬)', '總底價(萬)', '溢差價(萬)', '淨溢差價(萬)',
    '銷控後台狀態', '銷售人員',
    '小訂日期', '補足日期', '簽約日期',
    '買方姓名', '身分證字號', '聯絡電話', 'EMAIL',
    '通訊地址', '戶籍地址', '出生年月日 (西元)', '出生年月日 (民國)', '備註'

  ];

  for (let i = 0; i < rowCount; i++) {
    const row = {};

    // 第一行填入主要資料，之後的行留空
    if (i === 0) {
      Object.assign(row, mainData);
    } else {
      // 填入空字串
      Object.keys(mainData).forEach(key => row[key] = '');
    }

    // 填入車位資料
    if (i < parkingItems.length) {
      const p = parkingItems[i];
      row['車位編號'] = p['車位編號'];
      row['車位尺寸'] = p['車位尺寸'] || '標準';
      row['車位底價(萬)'] = formatNumber(p['車位底價']);
      row['車位成交價(萬)'] = formatNumber(p['車位成交價']);
    } else {
      row['車位編號'] = '';
      row['車位尺寸'] = '';
      row['車位底價(萬)'] = '';
      row['車位成交價(萬)'] = '';
    }

    data.push(row);
  }

  const XLSX = await loadXLSX();
  const ws = XLSX.utils.json_to_sheet(data, { header: headers });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "HouseholdData");

  const fileName = `${props.projectName || '建案'}_${sourceData.unitId}_${sourceData.buyerName || 'Export'}_銷售資料.xlsx`;
  XLSX.writeFile(wb, fileName);
};

// 🔐 [隱藏功能] 事件監聽器設定
onMounted(() => {
  document.addEventListener('keydown', handleKeyPress);
  // ✅ [快速選單] 第一次開啟：掛載當下 show 已為 true，props.show 的 watcher 不會觸發，故在此處理；
  // 之後的開啟由 show watcher 處理
  if (props.show) {
    applyInitialOpenState();
    loadCancelledCount();
  }
});

onUnmounted(() => {
  document.removeEventListener('keydown', handleKeyPress);
  teardownEditScreenLock(); // 🔒 元件卸載時解除編輯畫面鎖定，避免監聽器殘留
});
</script>

<style scoped>
.unit-ai-chat { height: min(70vh, 640px); display: flex; flex-direction: column; }

/* 🔐 手機版隱藏解鎖點按目標：不顯示任何可點擊暗示，並防止連點選取文字 */
.tap-unlock-target {
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;
  cursor: default;
}

.header-section {
  flex-shrink: 0;
  position: relative;
  z-index: 2;
  background-color: white;
  box-shadow: 0 2px 4px -1px rgba(0, 0, 0, 0.2);
}

.header-section .v-card-title {
  background-color: #1a3a6e;
  color: white;
  /* 標籤 chip 可換行、特效光環不被裁切（Vuetify 預設 nowrap + overflow hidden） */
  white-space: normal;
  overflow: visible;
}

/* ✅ 標題列：戶別 + 文字標籤 chip */
.header-unit-block {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.header-unit-doorplate {
  display: flex;
  align-items: flex-start;
  gap: 4px;
  font-size: 0.875rem;
  font-weight: 400;
  line-height: 1.4;
  letter-spacing: 0.2px;
  opacity: 0.9;
  word-break: break-all;
}
.header-unit-doorplate .v-icon {
  margin-top: 2px;
}
.header-unit-title {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.header-unit-id {
  display: inline-block;
  line-height: 1.25;
  border-radius: 6px;
}
/* 有邊框特效時，戶別留出內距讓光環包住文字（光環畫在 ::before，見 styles/unitEffects.css） */
.header-unit-id.unit-fx {
  padding: 0 10px;
  margin: 2px 4px;
}
/* 標籤 chip：字級／行高承襲標題（text-h5），尺寸與戶別文字一致 */
.header-unit-tag {
  display: inline-block;
  max-width: 12em;
  font-size: inherit;
  line-height: 1.25;
  font-weight: 700;
  letter-spacing: 0.2px;
  padding: 0 0.55em;
  border-radius: 999px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  border: 1px solid rgba(255, 255, 255, 0.85);
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.15);
  box-sizing: border-box;
  vertical-align: middle;
}

.main-content {
  flex-grow: 1;
  overflow-y: auto;
  position: relative;
  /* 🔒 阻止捲動串連到瀏覽器（下拉重新整理、左右滑動導覽），避免誤觸退出編輯 */
  overscroll-behavior: contain;
}

.footer-section {
  flex-shrink: 0;
}

/* ── 🖥️ [電腦版] 修改銷控：左邊項目 / 右邊內容 ── */
/* v-window 預設 overflow:hidden 會讓左側導覽的 sticky 失效；編輯中不會切換分頁，可安全放行 */
.edit-window-visible,
.edit-window-visible :deep(.v-window__container),
.edit-window-visible :deep(.v-window-item) {
  overflow: visible;
}

.edit-shell--desktop {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}

.edit-nav {
  flex: 0 0 224px;
  width: 224px;
  position: sticky;
  top: 0;
  align-self: flex-start;
  max-height: calc(100vh - 230px);
  overflow-y: auto;
  padding: 2px 8px 2px 0;
  border-right: 1px solid #e0e0e0;
  background-color: #fff;
  z-index: 1;
}

.edit-nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  text-align: left;
  padding: 10px 12px;
  margin-bottom: 4px;
  border: 1px solid transparent;
  border-radius: 8px;
  background-color: transparent;
  cursor: pointer;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.edit-nav-item:hover {
  background-color: #f1f5f9;
}

.edit-nav-item--active {
  background-color: #e8f1ff;
  border-color: #bbd6f7;
}

.edit-nav-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.edit-nav-title {
  font-size: 0.95rem;
  font-weight: 600;
  color: #37474f;
  line-height: 1.3;
}

.edit-nav-item--active .edit-nav-title {
  color: #1a3a6e;
}

.edit-nav-summary {
  font-size: 0.75rem;
  color: #90a4ae;
  line-height: 1.4;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.edit-nav-alert {
  margin-left: auto;
  flex-shrink: 0;
}

.edit-panes {
  flex: 1 1 auto;
  min-width: 0;
}

/* 📱 [新增] 手機版「修改銷控」分區快速切換列：黏在編輯區頂端、水平捲動 */
.edit-mobile-nav {
  position: sticky;
  top: 0;
  z-index: 5;
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding: 8px 2px;
  margin: -8px -2px 8px;
  background: #ffffff;
  border-bottom: 1px solid #eceff1;
  -webkit-overflow-scrolling: touch;
  scrollbar-width: none;
}
.edit-mobile-nav::-webkit-scrollbar {
  display: none;
}
.edit-mobile-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  padding: 6px 12px;
  border: 1px solid #cfd8e3;
  border-radius: 999px;
  background: #ffffff;
  color: #44546a;
  font-size: .82rem;
  font-weight: 600;
  line-height: 1.2;
  cursor: pointer;
  font-family: inherit;
}
.edit-mobile-chip--active {
  background: #1a3a6e;
  border-color: #1a3a6e;
  color: #ffffff;
}
.edit-mobile-chip--active .v-icon {
  color: #ffffff;
}

/* 📱 [新增] 底部功能面板（比照銷控系統樣式）：外殼樣式在 MobileBottomSheet.vue，此處僅 slot 內容 */
.mobile-sheet-section {
  margin-bottom: 14px;
}
.mobile-sheet-label {
  font-size: .78rem;
  font-weight: 600;
  color: #8493a8;
  margin-bottom: 6px;
}
/* ✅ [整合] 桌面版底部「文件／管理」下拉選單 */
.unit-tool-menu-btn {
  text-transform: none;
  letter-spacing: 0;
}

.unit-tool-menu-list {
  min-width: 220px;
}

.mobile-tool-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
}
.mobile-tool {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  background: #f7f9fc;
  border: 1px solid #e6ebf2;
  border-radius: 12px;
  padding: 12px 4px;
  min-height: 74px;
  cursor: pointer;
  color: #44546a;
  font: inherit;
}
.mobile-tool--disabled {
  opacity: 0.45;
}

.mobile-tool:active {
  background: #e8eef7;
  border-color: #c9d7ec;
}
.mobile-tool-icon {
  color: #1a3a6e;
}
.mobile-tool-label {
  font-size: .72rem;
  line-height: 1.25;
  text-align: center;
}

.info-section {
  padding: 8px;
  border: 1px solid #e0e0e0;
  border-radius: 8px;
  height: 100%;
}

.top-info-row .info-section {
  height: 100%;
}

.section-title {
  font-size: 1.1rem;
  font-weight: 600;
  color: #1a3a6e;
  margin-bottom: 12px;
  padding-bottom: 8px;
  border-bottom: 2px solid #1a3a6e;
}

/* ── ✅ 加註說明：琥珀色便條風格，全寬置於圖片／面積／價格之下 ── */
.unit-annotation {
  margin: 14px 0 4px;
  padding: 10px 14px 12px;
  border-radius: 10px;
  border: 1px solid #f3d47c;
  border-left: 6px solid #f9a825;
  background: linear-gradient(180deg, #fffbe6 0%, #fff6cc 100%);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
}
.unit-annotation--empty {
  background: #fffdf4;
  border-style: dashed;
  border-left-style: solid;
  border-left-color: #f3d47c;
  box-shadow: none;
}
.unit-annotation__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}
.unit-annotation__title {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 1.05rem;
  font-weight: 700;
  color: #7a5c00;
}
.unit-annotation__right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.unit-annotation__delete {
  width: 22px !important;
}
.unit-annotation__body {
  font-size: 0.95rem;
  line-height: 1.65;
  color: #3e3a2a;
  word-break: break-word;
  overflow-wrap: anywhere;
}
.unit-annotation__body :deep(p) { margin: 0 0 4px; }
.unit-annotation__body :deep(p:last-child) { margin-bottom: 0; }
.unit-annotation__body :deep(ul),
.unit-annotation__body :deep(ol) { padding-left: 1.4em; margin: 2px 0 4px; }
.unit-annotation__body :deep(a) { color: #1565c0; text-decoration: underline; }
.unit-annotation__body :deep(h1),
.unit-annotation__body :deep(h2),
.unit-annotation__body :deep(h3) { font-size: 1.05rem; margin: 4px 0; }
.unit-annotation__empty {
  font-size: 0.85rem;
  color: #a08c4a;
}
.unit-annotation-dialog__title {
  background: #1e3a5f;
  color: #fff;
}
.unit-annotation-dialog__body {
  max-height: 70vh;
}

/* ── 檢視模式：銷售資訊 / 買方資訊 改版 ── */
.section-title--flex {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
/* 詳細資訊分頁：繳款紀錄／上傳文件快速入口 */
.unit-quick-links {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}
@media (max-width: 600px) {
  .unit-quick-links { grid-template-columns: 1fr; }
}
.unit-quick-link {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid #e0e0e0;
  background: #fafafa;
  text-align: left;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}
.unit-quick-link:hover { background: #f1f5f9; border-color: #b0bec5; }
.unit-quick-link--payments:hover { border-color: #26a69a; }
.unit-quick-link--documents:hover { border-color: #5c6bc0; }
.unit-quick-link__body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; }
.unit-quick-link__title { font-size: 0.9rem; font-weight: 600; color: #263238; }
.unit-quick-link__meta { font-size: 0.78rem; color: #78909c; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.unit-subtab { min-height: 240px; }
@media (max-width: 600px) {
  .unit-tabs .unit-tab-icon { display: none; }
  .unit-tabs :deep(.v-tab) { min-width: 0; padding: 0 6px; font-size: 0.82rem; }
}
/* 區塊編輯對話框 */
.section-edit-dialog__title {
  background: #1e3a5f;
  color: #fff;
  cursor: move;
}
.section-edit-dialog__grip { opacity: 0.7; }
.section-edit-dialog__hint { opacity: 0.8; font-weight: 400; }
.section-edit-dialog__body { background: #f5f7fa; }
.dialog-drag--dragging { opacity: 0.96; }
.section-title-right {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
/* 檢視模式區塊標題的「編輯」入口：不進完整修改銷控，直接編輯該區塊 */
.section-edit-btn {
  text-transform: none;
  letter-spacing: 0;
  font-size: 0.72rem;
  height: 22px !important;
}
/* 單區塊編輯提示列 */
.edit-focus-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  margin-bottom: 12px;
  border-radius: 8px;
  background: #e3f2fd;
  color: #1565c0;
  font-size: 0.85rem;
}
.edit-focus-bar__text {
  flex: 1 1 auto;
  min-width: 0;
}

.section-title-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-size: 0.72rem;
  font-weight: 600;
  line-height: 1.6;
  padding: 1px 8px;
  border-radius: 10px;
  background-color: #e8eef8;
  color: #1a3a6e;
  white-space: nowrap;
}

.section-title-tag.indigo {
  background-color: #e8eaf6;
  color: #3949ab;
}

/* 銷控狀態：底色沿用建案狀態色（CSS 變數由 salesStatusHeroStyle 提供） */
.sales-status-hero {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border-radius: 8px;
  background-color: var(--status-color, #eceff1);
  color: var(--status-text, #37474f);
  border: 1px solid rgba(0, 0, 0, 0.08);
  margin-bottom: 10px;
}

.sales-status-hero-label {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.82rem;
  font-weight: 600;
  opacity: 0.8;
  white-space: nowrap;
}

.sales-status-hero-value {
  font-size: 1.35rem;
  font-weight: 800;
  letter-spacing: 1px;
  line-height: 1.2;
}

/* 銷售進度：小訂 → 補足 → 簽約 */
.sales-timeline {
  display: flex;
  padding: 10px 4px 6px;
  margin-bottom: 8px;
  background-color: #f5f7fa;
  border: 1px solid #e0e4ea;
  border-radius: 8px;
}

.sales-timeline-step {
  flex: 1 1 0;
  min-width: 0;
  text-align: center;
}

.sales-timeline-node {
  position: relative;
  display: flex;
  justify-content: center;
  margin-bottom: 4px;
}

.sales-timeline-dot {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  background-color: #fff;
  border: 2px solid #cfd8dc;
  color: #90a4ae;
  font-size: 0.72rem;
  font-weight: 700;
}

.sales-timeline-line {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 100%;
  height: 2px;
  background-color: #cfd8dc;
  transform: translateY(-50%);
}

.sales-timeline-step.done .sales-timeline-dot {
  background-color: #2e7d32;
  border-color: #2e7d32;
}

.sales-timeline-step.done .sales-timeline-line {
  background-color: #2e7d32;
}

.sales-timeline-step.current .sales-timeline-dot {
  border-color: #1a3a6e;
  color: #1a3a6e;
  box-shadow: 0 0 0 3px rgba(26, 58, 110, 0.15);
}

.sales-timeline-name {
  font-size: 0.8rem;
  font-weight: 600;
  color: #90a4ae;
}

.sales-timeline-step.done .sales-timeline-name,
.sales-timeline-step.current .sales-timeline-name {
  color: #37474f;
}

.sales-timeline-date {
  font-size: 0.78rem;
  color: #b0bec5;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.sales-timeline-step.done .sales-timeline-date {
  color: #2e7d32;
  font-weight: 600;
}

/* 標籤左、數值右的資訊列表 */
.info-dl {
  display: flex;
  flex-direction: column;
}

.info-dl-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 8px 4px;
  border-bottom: 1px dashed #e6e9ee;
}

.info-dl-row:last-child {
  border-bottom: none;
}

.info-dl-label {
  flex: 0 0 96px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.82rem;
  color: #78909c;
  white-space: nowrap;
  padding-top: 1px;
}

.info-dl-label .v-icon {
  color: #b0bec5;
}

.info-dl-value {
  flex: 1 1 auto;
  min-width: 0;
  font-size: 0.95rem;
  font-weight: 600;
  color: #263238;
  line-height: 1.45;
  overflow-wrap: anywhere;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}

.info-dl-value.addr {
  font-weight: 500;
  font-size: 0.9rem;
}

.info-dl-value .mono,
.info-dl-value.mono {
  font-family: 'SFMono-Regular', Consolas, 'Roboto Mono', monospace;
  letter-spacing: 0.5px;
  font-variant-numeric: tabular-nums;
}

.info-dl-sub {
  font-size: 0.75rem;
  font-weight: 400;
  color: #90a4ae;
}

.info-dl-link {
  min-width: 0;
  color: #1565c0;
  font-weight: 500;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.info-dl-link:hover {
  text-decoration: underline;
}

.info-dl-empty {
  color: #b0bec5 !important;
  font-weight: 400 !important;
}

.info-person-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 10px 2px 6px;
  border-radius: 12px;
  background-color: #e8eef8;
  color: #1a3a6e;
  font-size: 0.85rem;
  font-weight: 600;
}

.info-person-chip .v-icon {
  color: #5c7cae;
}

.info-bool {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 8px 1px 5px;
  border-radius: 10px;
  font-size: 0.82rem;
  font-weight: 600;
}

.info-bool.yes {
  background-color: #e8f5e9;
  color: #2e7d32;
}

.info-bool.no {
  background-color: #f1f3f4;
  color: #78909c;
}

/* 買方：主買方名片 */
.buyer-hero {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  margin-bottom: 8px;
  background: linear-gradient(135deg, #eef2fb 0%, #f7f9fd 100%);
  border: 1px solid #dfe6f2;
  border-radius: 10px;
}

.buyer-avatar {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  background-color: #3949ab;
  color: #fff;
  font-size: 1.2rem;
  font-weight: 700;
}

.buyer-hero-main {
  flex: 1 1 auto;
  min-width: 0;
}

.buyer-name {
  font-size: 1.2rem;
  font-weight: 700;
  color: #1a237e;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.buyer-contact {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin-top: 4px;
}

.buyer-contact-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 0.88rem;
  font-weight: 500;
  color: #1565c0;
  text-decoration: none;
  overflow-wrap: anywhere;
}

.buyer-contact-link:hover {
  text-decoration: underline;
}

.buyer-contact-link.muted {
  color: #b0bec5;
  font-weight: 400;
}

.buyer-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 28px 12px;
  border: 1px dashed #cfd8dc;
  border-radius: 10px;
  background-color: #fafbfc;
  text-align: center;
}

.buyer-empty-title {
  font-size: 0.95rem;
  font-weight: 600;
  color: #78909c;
}

.buyer-empty-hint {
  font-size: 0.78rem;
  color: #b0bec5;
}

/* ✅ 買方資訊動作列：客資卡導入／客戶資料卡（檢視模式） */
.buyer-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 2px 0 12px;
}
.buyer-actions__btn {
  flex: 1 1 auto;
  font-weight: 700;
  letter-spacing: 0.02em;
}

/* 共同買方卡片 */
.cobuyer-title {
  display: flex;
  align-items: center;
  margin: 12px 0 6px;
  padding-top: 10px;
  border-top: 1px solid #e0e0e0;
  font-size: 0.88rem;
  font-weight: 700;
  color: #3949ab;
}

.cobuyer-title-count {
  margin-left: 6px;
  font-size: 0.72rem;
  font-weight: 600;
  padding: 0 7px;
  border-radius: 10px;
  background-color: #e8eaf6;
  color: #3949ab;
}

.cobuyer-card {
  padding: 8px 10px;
  border: 1px solid #e3e6ef;
  border-left: 3px solid #7986cb;
  border-radius: 8px;
  background-color: #fafbfe;
}

.cobuyer-card+.cobuyer-card {
  margin-top: 6px;
}

.cobuyer-head {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 4px;
}

.cobuyer-index {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background-color: #3949ab;
  color: #fff;
  font-size: 0.72rem;
  font-weight: 700;
}

.cobuyer-name {
  font-size: 1rem;
  font-weight: 700;
  color: #263238;
}

.cobuyer-rows {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-left: 2px;
}

.cobuyer-row {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 0.86rem;
  color: #455a64;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.cobuyer-row .v-icon {
  flex: 0 0 auto;
  margin-top: 2px;
  color: #90a4ae;
}

.cobuyer-row.link {
  color: #1565c0;
  text-decoration: none;
}

.cobuyer-row.link:hover {
  text-decoration: underline;
}

/* 手機：資訊列標籤縮窄、狀態列字級微調 */
@media (max-width: 599px) {
  .info-dl-label {
    flex-basis: 84px;
  }

  .sales-status-hero-value {
    font-size: 1.2rem;
  }

  .sales-timeline-date {
    font-size: 0.72rem;
  }
}

:deep(.v-list-item-title) {
  font-size: 0.9rem;
}

:deep(.v-list-item--density-compact .v-list-item-title) {
  font-size: 0.85rem;
}

:deep(.v-list-item-subtitle) {
  line-height: normal;
  -webkit-line-clamp: unset !important;
  line-clamp: unset !important;
}

.preview-area-full {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 16px;
  box-sizing: border-box;
  background-color: #eceff1;
}

.preview-content {
  max-width: 100%;
  max-height: 75vh;
  object-fit: contain;
  display: block;
  border: none;
}

.unit-saving-overlay :deep(.v-overlay__scrim) {
  background: rgba(63, 76, 100, 0.24);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

.unit-saving-overlay :deep(.v-overlay__content) {
  max-width: calc(100vw - 32px);
}

.unit-saving-card {
  box-sizing: border-box;
  width: 345px;
  max-width: 100%;
  max-height: calc(100dvh - 32px);
  overflow-y: auto;
  padding: 29px 24px 22px;
  border: 1px solid rgba(255, 255, 255, 0.88);
  border-radius: 24px;
  background: linear-gradient(140deg, rgba(255, 255, 255, 0.92), rgba(245, 246, 251, 0.84));
  backdrop-filter: blur(26px) saturate(140%);
  -webkit-backdrop-filter: blur(26px) saturate(140%);
  box-shadow: 0 24px 48px rgba(44, 57, 83, 0.18), inset 0 1px 0 #fff;
  color: #243249;
  text-align: center;
}

.unit-saving-card__unit {
  display: inline-flex;
  align-items: baseline;
  justify-content: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  max-width: 100%;
  padding: 5px 12px;
  border: 1px solid rgba(255, 255, 255, 0.65);
  border-radius: 20px;
  background: rgba(255, 255, 255, 0.4);
  color: #68768b;
  font-size: 12px;
  overflow-wrap: anywhere;
}

.unit-saving-card__unit strong {
  color: #4b5a6f;
  font-weight: 600;
}

.unit-saving-card__icon {
  position: relative;
  display: grid;
  place-items: center;
  width: 62px;
  height: 62px;
  margin: 27px auto;
  border-radius: 20px;
  background: linear-gradient(155deg, #68b2ff, #0877f3);
  box-shadow: 0 9px 19px rgba(22, 130, 251, 0.2), inset 0 1px 1px rgba(255, 255, 255, 0.65);
  color: #fff;
}

.unit-saving-card__icon svg {
  width: 30px;
  height: 30px;
}

.unit-saving-card__orbit {
  position: absolute;
  inset: -7px;
  border: 1.5px solid rgba(59, 131, 204, 0.1);
  border-top-color: #5396e5;
  border-radius: 25px;
  animation: unit-saving-orbit 2.4s linear infinite;
}

.unit-saving-card__title {
  margin: 0 0 10px;
  font-size: 21px;
  font-weight: 600;
  line-height: 1.5;
  letter-spacing: 0.3px;
  overflow-wrap: anywhere;
}

.unit-saving-card__description {
  margin: 0;
  color: #66758a;
  font-size: 13px;
  line-height: 1.8;
}

.unit-saving-card__activity {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 6px;
  height: 8px;
  margin-top: 23px;
}

.unit-saving-card__activity i {
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: #4589e3;
  animation: unit-saving-pulse 1.4s ease-in-out infinite;
}

.unit-saving-card__activity i:nth-child(2) { animation-delay: 0.2s; }
.unit-saving-card__activity i:nth-child(3) { animation-delay: 0.4s; }

.unit-saving-card__hint {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  margin: 22px 0 0;
  padding-top: 16px;
  border-top: 1px solid rgba(174, 188, 210, 0.25);
  color: #68768b;
  font-size: 11px;
  line-height: 1.6;
}

@keyframes unit-saving-orbit {
  to { transform: rotate(360deg); }
}

@keyframes unit-saving-pulse {
  0%, 80%, 100% { opacity: 0.3; transform: translateY(0); }
  40% { opacity: 1; transform: translateY(-3px); }
}

@media (prefers-reduced-motion: reduce) {
  .unit-saving-card__orbit,
  .unit-saving-card__activity i {
    animation: none;
  }
}

.total-area-card {
  display: flex;
  align-items: center;
  background-color: #F5F5F5;
  padding: 12px 16px;
  border-radius: 8px;
}

.area-summary-item {
  display: flex;
  align-items: center;
  flex: 1;
}

.total-area-title {
  font-size: 0.9rem;
  color: #555;
}

.total-area-value {
  font-size: 1.5rem;
  font-weight: 700;
  color: #1A237E;
  line-height: 1.2;
}

.total-area-subtitle {
  font-size: 0.8rem;
  color: #777;
}

.area-details {
  font-size: 0.9rem;
}

.area-group {
  border: 1px solid #ECEFF1;
  border-radius: 6px;
  padding: 8px;
  height: 100%;
}

.area-group-title {
  font-weight: 600;
  color: #37474F;
  margin-bottom: 8px;
}

.area-item-header {
  display: grid;
  grid-template-columns: 2fr 1fr 1fr;
  font-weight: 500;
  color: #78909C;
  padding: 2px 4px;
  border-bottom: 1px solid #CFD8DC;
  font-size: 0.8rem;
}

.area-item-header span:not(:first-child),
.area-item span:not(:first-child) {
  text-align: right;
}

.area-item {
  display: grid;
  grid-template-columns: 2fr 1fr 1fr;
  padding: 4px;
  border-bottom: 1px solid #f0f0f0;
}

.area-item:last-child {
  border-bottom: none;
}

.area-ping-value {
  font-weight: 600 !important;
  font-size: 1.2em;
  color: #1A237E;
}

.sizing-tool-btn {
  position: absolute;
  bottom: 24px;
  right: 24px;
  z-index: 1;
}

/* 成交總覽：面積基準（房屋總面積／露臺） */
.deal-area-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  padding: 8px 12px;
  margin-bottom: 8px;
  background-color: #f5f7fa;
  border: 1px solid #e0e4ea;
  border-radius: 8px;
  font-size: 0.85rem;
  color: #37474f;
  font-variant-numeric: tabular-nums;
}

.deal-area-strip strong {
  font-size: 1.05rem;
  color: #1a3a6e;
}

.deal-area-label {
  color: #607d8b;
  margin-right: 2px;
}

.deal-area-sqm {
  color: #90a4ae;
  font-size: 0.78rem;
}

/* 成交總覽：價格總表（成交／底價／溢差 × 總價／單價） */
.deal-ledger {
  border: 1px solid #e0e4ea;
  border-radius: 8px;
  overflow: hidden;
  font-variant-numeric: tabular-nums;
}

.deal-ledger-head,
.deal-ledger-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 0 12px;
}

.deal-ledger-head {
  align-items: center;
  padding: 4px 12px;
  background-color: #f5f7fa;
  border-bottom: 1px solid #e0e4ea;
  font-size: 0.72rem;
  font-weight: 600;
  color: #78909c;
}

/* 表頭：不沿用數值列的大字級，兩欄標題同一基線、不折行 */
.deal-ledger-head .dl-total,
.deal-ledger-head .dl-unit {
  display: inline-flex;
  justify-content: flex-end;
  align-items: center;
  gap: 2px;
  font-size: inherit;
  font-weight: inherit;
  line-height: 1.6;
  color: inherit;
  white-space: nowrap;
}

.deal-ledger-head small {
  font-size: 0.66rem;
  font-weight: 400;
}

.dl-label {
  flex: 0 0 auto;
  min-width: 36px;
  font-size: 0.9rem;
  font-weight: 600;
  color: #455a64;
  white-space: nowrap;
}

.dl-total {
  flex: 1 1 auto;
  min-width: 0;
  text-align: right;
  font-size: 1.5rem;
  font-weight: 700;
  line-height: 1.2;
  color: #37474f;
}

.dl-unit {
  flex: 0 0 auto;
  min-width: 84px;
  text-align: right;
  white-space: nowrap;
  font-size: 1.05rem;
  font-weight: 600;
  color: #37474f;
}

.deal-ledger-row {
  padding-top: 8px;
}

.deal-ledger-row.deal .dl-total,
.deal-ledger-row.deal .dl-unit {
  color: #2E7D32;
}

.deal-ledger-row.floor .dl-total,
.deal-ledger-row.floor .dl-unit {
  color: #c62828;
}

.deal-ledger-row.premium {
  margin-top: 4px;
  padding: 6px 12px 8px;
  border-top: 1px dashed #e0e4ea;
}

.deal-ledger-row.premium .dl-total {
  font-size: 1.15rem;
}

.deal-ledger-row.premium .dl-total,
.deal-ledger-row.premium .dl-unit {
  color: inherit;
}

/* 小字列：左＝總價組成（對齊總價欄）、右＝單價算式（對齊單價欄）；放不下時算式自動換到下一行靠右 */
.deal-ledger-sub {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 2px 12px;
  padding: 0 12px 8px;
  text-align: right;
  font-size: 0.75rem;
  line-height: 1.4;
  color: #90a4ae;
  font-variant-numeric: tabular-nums;
}

.deal-ledger-sub .dls-total {
  flex: 1 1 auto;
  min-width: 0;
}

.deal-ledger-sub .dls-unit {
  flex: 0 0 auto;
  white-space: nowrap;
  font-size: 0.72rem;
  color: #78909c;
}

.deal-ledger-sub.package {
  color: #8d6e00;
}

.deal-ledger-sub.registered {
  background-color: #f3f8fe;
  padding-top: 0;
  padding-bottom: 6px;
}

.deal-ledger-row.registered + .deal-ledger-sub.registered {
  margin-top: -2px;
}

/* 實登單價：客戶端口徑，以淡藍底與上方內部數字區隔 */
.deal-ledger-row.registered {
  align-items: center;
  padding: 6px 12px;
  background-color: #f3f8fe;
  border-top: 1px solid #e0e4ea;
}

.deal-ledger-row.registered .dl-label {
  flex: 1 1 auto;
  font-size: 0.82rem;
  font-weight: 500;
  color: #546e7a;
}

.deal-ledger-row.registered .dl-unit {
  color: #1565c0;
}

.dl-tag {
  display: inline-block;
  font-size: 0.66rem;
  font-weight: 600;
  line-height: 1.5;
  padding: 0 5px;
  border-radius: 8px;
  background-color: #e3f2fd;
  color: #1565c0;
  vertical-align: middle;
}

/* 成交總覽：車位明細（整合原「持有車位」） */
/* 🚗 加購或保留車位：沿用車位明細版面，改琥珀色系（逾期改紅色系）區隔實際購買車位 */
.parking-hold-block .parking-deal-title {
  color: #8d6e00;
}

.parking-hold-block .parking-deal-count {
  color: #8d6e00;
  background-color: #ffe9a8;
}

.parking-hold-block .parking-deal-table {
  border-color: #ffd54f;
  background: #fffdf3;
}

.parking-hold-block .parking-deal-row.head {
  background-color: #fff3c4;
  color: #8d6e00;
}

.parking-hold-block .parking-deal-row.head .pd-num {
  color: #8d6e00;
}

.parking-hold-block .parking-deal-row + .parking-deal-row {
  border-top-color: #ffecb3;
}

.parking-hold-block .parking-deal-row.foot {
  background-color: #fff8e1;
  border-top-color: #ffd54f;
}

.parking-hold-block .parking-deal-row .pd-id strong {
  color: #7a4f01;
}

.parking-hold-block .parking-deal-row .pd-num {
  color: #8d6e00;
}

.parking-hold-block .parking-deal-row .pd-num.pd-deal {
  color: #ef6c00;
}

.parking-hold-block .parking-deal-row .pd-act {
  flex: 0 0 56px;
  text-align: right;
  white-space: nowrap;
}

.parking-hold-block .parking-deal-summary--clickable:hover {
  background: rgba(249, 168, 37, 0.1);
}

.parking-hold-block .parking-hold-empty {
  border-color: #ffd54f;
  color: #8d6e00;
}
.parking-hold-block .parking-hold-empty:hover {
  background: rgba(249, 168, 37, 0.1);
  border-color: #f9a825;
  color: #8d6e00;
}

.parking-hold-block .pd-hold-chip {
  margin-left: 6px;
  vertical-align: middle;
}

.parking-hold-block .pd-hold-detail {
  display: block;
  font-size: 0.75rem;
  color: #6d5a2e;
  line-height: 1.3;
}

/* 逾期：整塊轉紅 */
.parking-hold-block--overdue .parking-deal-title,
.parking-hold-block--overdue .parking-deal-count {
  color: #c62828;
}

.parking-hold-block--overdue .parking-deal-count {
  background-color: #ffcdd2;
}

.parking-hold-block--overdue .parking-deal-table {
  border-color: #ef9a9a;
  background: #fff8f8;
}

.parking-hold-block--overdue .parking-deal-row.head {
  background-color: #ffebee;
  color: #c62828;
}

.parking-hold-block .parking-deal-row.parking-hold-row--overdue .pd-id strong,
.parking-hold-block .parking-deal-row.parking-hold-row--overdue .pd-hold-detail {
  color: #c62828;
}

.parking-deal-block {
  margin-top: 10px;
}

.parking-deal-summary {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 4px;
}

.parking-deal-summary--clickable {
  cursor: pointer;
  border-radius: 6px;
  margin-left: -4px;
  margin-right: -4px;
  padding: 2px 4px;
}
.parking-deal-summary--clickable:hover {
  background: rgba(25, 118, 210, 0.06);
}
.parking-deal-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 10px;
  border: 1px dashed #b0bec5;
  border-radius: 8px;
  color: #607d8b;
  font-size: 0.85rem;
  cursor: pointer;
}
.parking-deal-empty:hover {
  background: rgba(25, 118, 210, 0.06);
  border-color: #1976d2;
  color: #1976d2;
}
.parking-deal-title {
  font-size: 1rem;
  color: rgba(0, 0, 0, 0.87);
}

.parking-deal-count {
  font-size: 0.75rem;
  color: #78909c;
  background-color: #eceff1;
  border-radius: 10px;
  padding: 1px 8px;
  margin-left: 4px;
  vertical-align: middle;
}

.parking-deal-table {
  margin-top: 4px;
  border: 1px solid #eceff1;
  border-radius: 6px;
  overflow: hidden;
}

.parking-deal-row {
  display: flex;
  align-items: center;
  padding: 6px 10px;
  font-size: 0.9rem;
}

.parking-deal-row+.parking-deal-row {
  border-top: 1px solid #f5f5f5;
}

.parking-deal-row.head {
  background-color: #f5f7fa;
  font-size: 0.75rem;
  font-weight: 600;
  color: #78909c;
  padding-top: 4px;
  padding-bottom: 4px;
}

.parking-deal-row.foot {
  background-color: #fafafa;
  font-weight: 600;
  border-top: 1px solid #eceff1;
}

.parking-deal-row .pd-id {
  flex: 1 1 auto;
  min-width: 0;
}

.parking-deal-row .pd-id strong {
  color: #1a3a6e;
}

.parking-deal-row .pd-size {
  color: #90a4ae;
  font-size: 0.75rem;
  margin-left: 6px;
}

.parking-deal-row .pd-num {
  flex: 0 0 72px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: #546e7a;
}

.parking-deal-row .pd-num.pd-deal {
  color: #2E7D32;
  font-weight: 600;
}

.parking-deal-row.head .pd-num {
  color: #78909c;
  font-weight: 600;
}

/* 手機：車位編號與尺寸改上下排列，數字欄縮窄 */
@media (max-width: 599px) {
  .parking-deal-row .pd-size {
    display: block;
    margin-left: 0;
    line-height: 1.2;
  }

  .parking-deal-row .pd-num {
    flex-basis: 64px;
  }
}

/* 成交總覽：房土比（次要資訊，收在區塊底部的小字列） */
.deal-ratio {
  margin-top: 10px;
  padding-top: 6px;
  border-top: 1px dashed #e0e4ea;
  font-size: 0.78rem;
  color: #90a4ae;
}

.deal-ratio-toggle {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  cursor: pointer;
  user-select: none;
}

.deal-ratio-toggle:hover {
  color: #607d8b;
}

.deal-ratio-value {
  margin-left: auto;
  color: #78909c;
  font-variant-numeric: tabular-nums;
}

.deal-ratio-detail {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin-top: 4px;
  font-variant-numeric: tabular-nums;
}

.deal-ratio-detail strong {
  color: #546e7a;
}

.image-viewer-container {
  border: 1px solid #e0e0e0;
  border-radius: 8px;
  overflow: hidden;
}

.main-image-wrapper {
  background-color: #212121;
  position: relative;
}

.main-image {
  width: 100%;
  height: 45vh;
  min-height: 300px;
}

.thumbnail-strip {
  background-color: #f5f5f5;
  padding: 8px;
}

.thumbnail-image {
  width: 90px;
  margin: 0 4px;
  border: 2px solid transparent;
  border-radius: 4px;
  cursor: pointer;
  transition: border-color 0.2s ease-in-out;
}

.thumbnail-image:hover {
  border-color: #90caf9;
}

.thumbnail-active {
  border-color: #1976D2;
}

.fullscreen-image-container {
  display: flex;
  justify-content: center;
  align-items: center;
  width: 100%;
  height: 100%;
  padding: 16px;
  box-sizing: border-box;
}

.fullscreen-image {
  width: 100%;
  max-width: 100%;
  height: 100%;
  max-height: 100%;
  object-fit: contain;
}

.close-btn {
  position: absolute;
  top: 16px;
  right: 16px;
  background-color: rgba(0, 0, 0, 0.4) !important;
  color: white !important;
  z-index: 10;
}

.carousel-viewer-container {
  border: 1px solid #e0e0e0;
  border-radius: 8px;
  overflow: hidden;
  background-color: #f5f5f5;
}

.main-carousel-image {
  height: 40vh;
  min-height: 250px;
  background-color: #e8eaed; /* 淺灰白：讓白底圖片與背景有區隔 */
}

.small-thumbnails-strip {
  display: flex;
  overflow-x: auto;
  padding: 8px;
  gap: 8px;
}

.small-thumbnails-strip::-webkit-scrollbar {
  height: 6px;
}

.small-thumbnails-strip::-webkit-scrollbar-thumb {
  background-color: #ccc;
  border-radius: 3px;
}

.small-thumbnail-wrapper {
  width: 80px;
  height: 45px;
  flex-shrink: 0;
  border: 2px solid transparent;
  border-radius: 4px;
  cursor: pointer;
  transition: border-color 0.2s ease-in-out;
  overflow: hidden;
}

.small-thumbnail-wrapper:hover {
  border-color: #90caf9;
}

.thumbnail-active {
  border-color: #1976D2;
}

.image-nav-btn {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  background-color: rgba(0, 0, 0, 0.4) !important;
  color: white !important;
}

.image-nav-btn.prev {
  left: 16px;
}

.image-nav-btn.next {
  right: 16px;
}

.price-block {
  padding: 12px;
  text-align: center;
  border: 1px solid #eee;
  border-radius: 8px;
  height: 100%;
}

.price-block-title {
  font-size: 0.9rem;
  color: #555;
  font-weight: 500;
  margin-bottom: 4px;
}

/* ✅ [新增] 備註圖片：全螢幕預覽容器 */
.price-remark-fullscreen-card {
  width: 100vw;
  height: 100vh;
  background: rgba(0, 0, 0, 0.92) !important;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
  cursor: zoom-out;
}
.price-remark-fullscreen-img {
  max-width: 95vw;
  max-height: 95vh;
  object-fit: contain;
  display: block;
}
.price-remark-fullscreen-close {
  position: absolute !important;
  top: 16px;
  right: 16px;
  z-index: 10;
}

/* ✅ [新增] 備註圖片縮圖 */
.price-remark-thumb {
  position: relative;
  width: 80px;
  height: 80px;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  overflow: hidden;
}
.price-remark-thumb-remove {
  position: absolute !important;
  top: -6px;
  right: -6px;
  z-index: 2;
}
.price-remark-thumb-pending {
  position: absolute !important;
  bottom: 2px;
  left: 2px;
  font-size: 10px !important;
  height: 16px !important;
  padding: 0 4px !important;
}

.price-block-value {
  font-size: 2rem;
  font-weight: 700;
  line-height: 1.2;
}

.price-block-currency {
  font-size: 1rem;
  font-weight: 500;
  margin-left: 4px;
}

.price-block-unit {
  font-size: 0.9rem;
  color: #757575;
}

/* ✅ [新增] 底價拆分明細（僅有露臺的戶別顯示）：次要層級，與主數字明顯區隔 */
.price-split {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px dashed #ddd;
}

.price-split-hint {
  font-size: 0.75rem;
  color: #9e9e9e;
  margin-bottom: 6px;
}

.price-split-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.price-split-part {
  flex: 1;
  min-width: 0;
}

.price-split-label {
  font-size: 0.75rem;
  color: #757575;
  line-height: 1.3;
}

.price-split-area {
  display: block;
  font-size: 0.7rem;
  color: #9e9e9e;
}

.price-split-value {
  font-size: 1.05rem;
  font-weight: 600;
  color: #424242;
  line-height: 1.3;
}

.price-split-currency {
  font-size: 0.75rem;
  font-weight: 500;
  margin-left: 2px;
}

.price-split-unit {
  font-size: 0.72rem;
  color: #9e9e9e;
}

.price-split-plus {
  flex: 0 0 auto;
  font-size: 0.9rem;
  color: #bdbdbd;
}

.custom-footer {
  padding-top: 5px;
  padding-bottom: 5px;
  min-height: 30px;
  display: flex;
  flex-direction: column;
  justify-content: center;
}

/* [新增] 編輯模式價格輸入框顏色微調 */
.input-price-floor :deep(input) {
  color: grey !important;
  /* 灰色 (底價) */
  font-weight: bold;
}

.input-price-list :deep(input) {
  color: red !important;
  /* 紅色 (表價) */
  font-weight: bold;
}

/* 💰 自動計算欄位（房屋總表價／總底價）：不可輸入，視覺上與可編輯欄位區隔 */
.input-price-derived :deep(input) {
  cursor: default;
}

.input-price-derived :deep(.v-field__outline) {
  --v-field-border-opacity: 0.12;
}

</style>
