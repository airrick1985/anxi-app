<template>
 <template v-if="!dataOnly">
  <v-dialog :model-value="show" @update:model-value="$emit('update:show', $event)"
    :fullscreen="isMobile" :max-width="isMobile ? '100%' : '1550px'" scrollable
    transition="dialog-bottom-transition">
    <v-card class="d-flex flex-column" :style="{ height: isMobile ? '100dvh' : '95vh' }">
      <v-card-title class="pa-4">
        <v-row align="center" no-gutters>
          <v-col>
            <span class="text-h5">
              <v-icon start>mdi-file-document-edit-outline</v-icon>
              合約製作設定 - {{ unitCtx.unitId }}
            </span>
          </v-col>
          <v-col cols="auto" class="text-right">
            <v-btn v-if="isMobile" icon="mdi-printer-outline" variant="text" title="合約套印"
              @click="contractPrintDialog = true" />
            <v-btn v-else variant="tonal" color="primary" prepend-icon="mdi-printer-outline" class="mr-2"
              @click="contractPrintDialog = true">合約套印</v-btn>
            <v-btn v-if="isMobile" icon="mdi-file-cog-outline" variant="text" title="合約製作範本"
              @click="templateEditorDialog = true" />
            <v-btn v-else variant="tonal" color="secondary" prepend-icon="mdi-file-cog-outline" class="mr-2"
              @click="templateEditorDialog = true">合約製作範本</v-btn>
            <v-btn icon="mdi-close" variant="text" @click="$emit('update:show', false)" />
          </v-col>
        </v-row>
      </v-card-title>
      <v-divider />

      <v-tabs v-if="isMobile" v-model="mobileTab" grow color="secondary" density="compact">
        <v-tab value="edit"><v-icon start size="small">mdi-pencil-ruler</v-icon>資料編輯</v-tab>
        <v-tab value="preview"><v-icon start size="small">mdi-eye-outline</v-icon>預覽</v-tab>
      </v-tabs>
      <v-divider v-if="isMobile" />

      <v-card-text style="overflow-y: auto; flex-grow: 1;" :class="isMobile ? 'pa-2 bg-grey-lighten-4' : 'pa-4 bg-grey-lighten-4'">
        <!-- 載入中 / 未設定 -->
        <div v-if="loading" class="d-flex justify-center pa-8">
          <v-progress-circular indeterminate color="primary" />
        </div>
        <v-alert v-else-if="!config" type="info" variant="tonal" class="ma-4">
          本建案尚未設定「合約製作範本」。
          <div class="mt-3">
            <v-btn color="primary" variant="flat" prepend-icon="mdi-file-cog-outline"
              @click="templateEditorDialog = true">開啟合約製作範本</v-btn>
          </div>
        </v-alert>

        <v-row v-else :no-gutters="isMobile">
          <!-- ================= 左欄：編輯 ================= -->
          <v-col cols="12" lg="5" v-show="!isMobile || mobileTab === 'edit'" :class="isMobile ? '' : 'pr-3'">
           <!-- 桌機雙欄：各輸入區塊下移到與右側對應預覽頁同高（見 alignEditorCards） -->
           <div ref="editorStackRef" class="editor-stack">

            <!-- 頁面清單 -->
            <v-card elevation="2" class="mb-4" data-align-head>
              <v-card-item class="editor-header cursor-pointer" @click="pagesExpanded = !pagesExpanded">
                <v-card-title class="text-subtitle-1">
                  <v-icon start size="small">mdi-file-multiple-outline</v-icon>
                  匯出頁面（勾選與排序）
                </v-card-title>
                <template #append>
                  <v-chip v-if="!pagesExpanded" size="small" variant="tonal" class="mr-1">
                    {{ exportablePages.length }} / {{ localPages.length }} 頁
                  </v-chip>
                  <v-icon>{{ pagesExpanded ? 'mdi-chevron-up' : 'mdi-chevron-down' }}</v-icon>
                </template>
              </v-card-item>
              <v-expand-transition>
                <div v-show="pagesExpanded">
                  <v-divider />
                  <v-card-text class="pa-2">
                    <draggable v-model="localPages" item-key="id" handle=".drag-handle">
                      <template #item="{ element: page, index: idx }">
                        <div class="d-flex align-center page-row px-2">
                          <v-icon class="drag-handle cursor-move mr-1 text-grey" size="small">mdi-drag</v-icon>
                          <v-checkbox-btn v-model="page.enabled" density="compact" class="flex-grow-0"
                            :disabled="pageDisabled(page)" />
                          <v-icon size="small" class="mr-1">{{ pageTypeIcon(page.type) }}</v-icon>
                          <span class="text-body-2 mr-1">{{ page.title }}</span>
                          <v-chip size="x-small" variant="tonal" class="mr-1">
                            {{ page.paper?.size }}{{ page.paper?.orientation === 'landscape' ? '橫' : '直' }}
                          </v-chip>
                          <v-chip v-if="(page.repeatCount || 1) > 1" size="x-small" variant="tonal" color="deep-orange">
                            ×{{ page.repeatCount }} 份
                          </v-chip>
                          <v-chip v-if="(page.pageCopies || 1) > 1" size="x-small" variant="tonal" color="indigo" class="ml-1">
                            {{ page.pageCopies }} 頁
                          </v-chip>
                          <v-tooltip v-if="pageDisabled(page)" location="top" :text="pageDisabledReason(page)">
                            <template #activator="{ props: tp }">
                              <v-icon v-bind="tp" size="small" color="warning" class="ml-1">mdi-alert-outline</v-icon>
                            </template>
                          </v-tooltip>
                          <v-spacer />
                          <v-btn icon size="x-small" variant="text" :disabled="idx === 0" @click="movePage(idx, -1)">
                            <v-icon>mdi-arrow-up</v-icon>
                          </v-btn>
                          <v-btn icon size="x-small" variant="text" :disabled="idx === localPages.length - 1" @click="movePage(idx, 1)">
                            <v-icon>mdi-arrow-down</v-icon>
                          </v-btn>
                        </div>
                      </template>
                    </draggable>
                  </v-card-text>
                </div>
              </v-expand-transition>
            </v-card>

            <!-- 期款方式 -->
            <v-card elevation="2" class="mb-4" v-if="needsInstallment"
              data-align-key="installment" :style="cardAlignStyle('installment')">
              <v-card-item class="editor-header">
                <v-card-title class="text-subtitle-1">
                  <v-icon start size="small">mdi-format-list-numbered</v-icon>
                  期款方式（拆款表 / 付款明細表）
                </v-card-title>
                <template #append>
                  <v-switch :model-value="manualMode" label="完全手動" color="warning" density="compact"
                    hide-details inset :disabled="!editRows.length && !manualMode"
                    @update:model-value="toggleManualMode" />
                </template>
              </v-card-item>
              <v-divider />
              <v-card-text>
                <v-skeleton-loader v-if="templatesLoading" type="list-item-two-line@2" />
                <template v-else>
                  <div v-if="isPackageContract" class="d-flex align-center mb-3 ga-2 flex-wrap">
                    <v-chip size="small" color="deep-purple" variant="tonal">配套合約（{{ unitCtx.contractType }}）</v-chip>
                    <v-chip size="small" color="primary" variant="tonal">配套房屋總價 {{ formatNumber(mainBase) }} 萬</v-chip>
                    <v-chip size="small" color="indigo" variant="tonal">配套價格 {{ formatNumber(decorationBase) }} 萬</v-chip>
                    <v-chip size="small" variant="tonal">成交總價 {{ formatNumber(unitCtx.totalPrice) }} 萬</v-chip>
                  </div>
                  <v-alert v-if="isPackageContract && mainBase <= 0" type="error" variant="tonal" density="compact" class="mb-3">
                    戶別「配套房屋總價」未填寫，無法以配套基準計算，請先至戶別資料補齊。
                  </v-alert>
                  <v-alert v-if="packageMissingDecorationPages" type="warning" variant="tonal" density="compact" class="mb-3">
                    本戶為配套合約，但建案合約範本尚未加入「裝修工程會辦單」（配套價格的拆款表）／「裝修付款明細表」頁面，
                    本次僅會產出配套房屋總價的簽約會辦單。請至「銷控設定 → 合約製作範本 → 頁面組合 → 新增頁面」加入。
                  </v-alert>
                  <v-row dense>
                    <v-col cols="12" sm="5">
                      <v-select v-model="categoryModel" :items="categoryOptions" label="期款類別"
                        variant="outlined" density="compact" hide-details :disabled="manualMode" />
                    </v-col>
                    <v-col cols="12" sm="7">
                      <v-select v-model="templateIdModel" :items="templateOptions"
                        item-title="templateName" item-value="id" label="期款範本"
                        variant="outlined" density="compact" hide-details :disabled="manualMode">
                        <template v-slot:item="{ props: itemProps, item }">
                          <v-list-item v-bind="itemProps" :subtitle="item.raw.subtitle" />
                        </template>
                      </v-select>
                    </v-col>
                  </v-row>
                  <div class="d-flex align-center mt-2">
                    <v-chip v-if="retainedSource" size="small" color="warning" variant="tonal">原範本已停用，沿用已存期款</v-chip>
                    <v-chip v-else-if="isAutoSelected" size="small" color="success" variant="tonal">
                      <v-icon start size="x-small">mdi-auto-fix</v-icon>自動判斷
                    </v-chip>
                    <v-chip v-else size="small" color="orange" variant="tonal">
                      <v-icon start size="x-small">mdi-hand-back-right-outline</v-icon>手動指定
                    </v-chip>
                    <v-btn v-if="(!isAutoSelected || manualCategory) && !manualMode && (!retainedSource || autoTemplate)" size="x-small" variant="text" color="primary" class="ml-2"
                      @click="resetToAuto">還原自動判斷</v-btn>
                  </div>
                  <v-alert v-if="!activeTemplate && !retainedSource" type="info" variant="tonal" density="compact" class="mt-3">
                    無適用期款範本（{{ autoConditionText }}），請至「期款方式範本設定」建立，或手動指定範本。
                  </v-alert>

                  <!-- 期款比例/金額微調 -->
                  <template v-if="editRows.length">
                    <v-divider class="my-3" />
                    <div class="edit-rows-scroll">
                    <v-table density="compact" class="edit-rows-table">
                      <thead>
                        <tr>
                          <th style="width:90px">比例(%)</th>
                          <th>期別名稱</th>
                          <th style="width:92px" class="text-right">金額(萬)</th>
                          <th style="width:92px" class="text-right">房屋款(萬)</th>
                          <th style="width:92px" class="text-right">土地款(萬)</th>
                          <th style="width:32px"></th>
                        </tr>
                      </thead>
                      <tbody>
                        <template v-for="row in editRows" :key="row.key">
                          <tr>
                            <td :rowspan="row.type === 'group' ? row.children.length + 1 : 1">
                              <v-text-field v-model.number="row.percent" type="number" density="compact"
                                variant="outlined" hide-details
                                @change="recalcAmountFromPercent(row)" />
                            </td>
                            <td class="font-weight-bold">{{ row.name }}</td>
                            <td class="text-right">
                              <template v-if="row.type === 'group'">
                                <span class="font-weight-bold">{{ formatNumber(groupAmount(row)) }}</span>
                              </template>
                              <v-text-field v-else v-model.number="row.amount" type="text" inputmode="decimal" density="compact"
                                variant="outlined" hide-details class="amount-input"
                                @change="recalcPercentFromAmount(row)" />
                            </td>
                            <template v-if="row.type === 'group'">
                              <td class="text-right"><span class="font-weight-bold">{{ formatNumber(groupSplit(row).house) }}</span></td>
                              <td class="text-right"><span class="font-weight-bold">{{ formatNumber(groupSplit(row).land) }}</span></td>
                              <td></td>
                            </template>
                            <template v-else>
                              <td class="text-right">
                                <v-text-field :model-value="splitFor(row).houseAmount" type="text" inputmode="decimal"
                                  density="compact" variant="outlined" hide-details class="amount-input"
                                  :class="splitClass(row)"
                                  @change="setLeafHouseAmount(row, $event)" />
                              </td>
                              <td class="text-right">
                                <v-text-field :model-value="splitFor(row).landAmount" type="text" inputmode="decimal"
                                  density="compact" variant="outlined" hide-details class="amount-input"
                                  :class="splitClass(row)"
                                  @change="setLeafLandAmount(row, $event)" />
                              </td>
                              <td class="text-center">
                                <v-btn v-if="!manualMode && splitFor(row).manualSplit" icon="mdi-restore" size="x-small" variant="text"
                                  color="warning" title="回復公式拆分" @click="resetLeafSplit(row)" />
                              </td>
                            </template>
                          </tr>
                          <template v-if="row.type === 'group'">
                            <tr v-for="child in row.children" :key="child.key">
                              <td class="pl-6 text-body-2">
                                <span v-if="child.seq !== null" class="mr-1">{{ child.seq }}.</span>{{ child.name }}
                              </td>
                              <td class="text-right">
                                <v-text-field v-model.number="child.amount" type="text" inputmode="decimal" density="compact"
                                  variant="outlined" hide-details class="amount-input"
                                  @change="recalcPercentFromAmount(row)" />
                              </td>
                              <td class="text-right">
                                <v-text-field :model-value="splitFor(child).houseAmount" type="text" inputmode="decimal"
                                  density="compact" variant="outlined" hide-details class="amount-input"
                                  :class="splitClass(child)"
                                  @change="setLeafHouseAmount(child, $event)" />
                              </td>
                              <td class="text-right">
                                <v-text-field :model-value="splitFor(child).landAmount" type="text" inputmode="decimal"
                                  density="compact" variant="outlined" hide-details class="amount-input"
                                  :class="splitClass(child)"
                                  @change="setLeafLandAmount(child, $event)" />
                              </td>
                              <td class="text-center">
                                <v-btn v-if="!manualMode && splitFor(child).manualSplit" icon="mdi-restore" size="x-small" variant="text"
                                  color="warning" title="回復公式拆分" @click="resetLeafSplit(child)" />
                              </td>
                            </tr>
                          </template>
                        </template>
                      </tbody>
                      <tfoot>
                        <tr class="split-total-row">
                          <td></td>
                          <td class="font-weight-bold">合計</td>
                          <td class="text-right font-weight-bold">{{ formatNumber(amountSum) }}</td>
                          <td class="text-right font-weight-bold">{{ formatNumber(splitModel.houseSum) }}</td>
                          <td class="text-right font-weight-bold" :class="splitModel.landOk ? 'text-success' : 'text-error'">
                            {{ formatNumber(splitModel.landSum) }}
                          </td>
                          <td></td>
                        </tr>
                      </tfoot>
                    </v-table>
                    </div>
                    <div v-if="!manualMode" class="text-caption text-medium-emphasis mt-1">
                      房屋款／土地款預設依「期款拆分規則」自動計算；直接輸入即可個別調整（另一方自動補足該期金額），清空欄位或按
                      <v-icon size="x-small">mdi-restore</v-icon> 回復公式計算。手動指定的土地款在該期金額變動時維持不動，差額由房屋款吸收。
                    </div>

                    <div class="d-flex flex-wrap align-center ga-2 mt-2">
                      <v-chip size="small" :color="percentExact ? 'success' : percentOk ? 'warning' : 'error'" variant="tonal">
                        比例合計 {{ percentSumText }}%
                        <v-btn v-if="!manualMode && percentOk && !percentExact" size="x-small" variant="text" class="ml-1"
                          @click="applyCorrection">補正</v-btn>
                      </v-chip>
                      <v-chip size="small" :color="amountOk ? 'success' : 'error'" variant="tonal">
                        金額合計 {{ formatNumber(amountSum) }} / {{ formatNumber(mainBase) }} 萬
                      </v-chip>
                      <v-chip size="small" :color="splitModel.landOk ? 'success' : 'error'" variant="tonal">
                        土地款合計 {{ formatNumber(splitModel.landSum) }} / {{ formatNumber(splitModel.landTarget) }} 萬
                      </v-chip>
                      <v-chip v-if="!manualMode && splitModel.hasManualSplit" size="small" color="warning" variant="tonal">
                        <v-icon start size="x-small">mdi-hand-back-right-outline</v-icon>房/土手動調整
                        <v-btn size="x-small" variant="text" class="ml-1" @click="resetAllSplits">全部回復公式</v-btn>
                      </v-chip>
                    </div>
                    <!-- 期款金額／比例檢核：不符時無法下載 -->
                    <v-alert v-if="!amountOk || !percentOk" type="warning" variant="tonal" density="compact" class="mt-3"
                      icon="mdi-alert-outline">
                      <div class="font-weight-bold">期款方式數字異常，已停用下載。</div>
                      <div v-if="!amountOk">
                        各期金額合計 {{ formatNumber(amountSum) }} 萬 ≠ {{ mainBaseLabel }} {{ formatNumber(mainBase) }} 萬
                        （{{ amountSum > mainBase ? '多' : '少' }} {{ formatNumber(Math.abs(mainBase - amountSum)) }} 萬），{{ manualMode ? '請調整各期金額。' : '請調整各期金額或一鍵補正。' }}
                      </div>
                      <div v-if="!percentOk">
                        各期比例合計 {{ percentSumText }}% ≠ 100%，{{ manualMode ? '請調整比例。' : '請調整比例或一鍵補正。' }}
                      </div>
                      <div v-if="!manualMode" class="d-flex flex-wrap align-center ga-2 mt-2">
                        <v-select v-model="correctionTargetKey" :items="correctionOptions"
                          item-title="label" item-value="key" density="compact" variant="outlined" hide-details
                          label="差額歸入" style="max-width: 220px;" />
                        <v-btn size="small" color="warning" variant="tonal" @click="applyCorrection">
                          一鍵補正差額
                        </v-btn>
                      </div>
                    </v-alert>

                    <!-- 房/土拆分檢核 -->
                    <v-alert v-if="!splitModel.landOk" type="warning" variant="tonal" density="compact" class="mt-3">
                      各期土地款合計 {{ formatNumber(splitModel.landSum) }} 萬 ≠ 土地價款 {{ formatNumber(splitModel.landTarget) }} 萬
                      （差 {{ formatNumber(splitModel.landDiff) }} 萬）。<template v-if="manualMode">請調整各期土地款。</template>
                      <template v-else>可直接在上表調整各期土地款、一鍵補正，或至「合約製作範本 → 期款拆分規則」調整公式並確認戶別房/土比例。</template>
                      <div v-if="!manualMode" class="d-flex flex-wrap align-center ga-2 mt-2">
                        <v-select v-model="landCorrectionTargetKey" :items="landCorrectionOptions"
                          item-title="label" item-value="key" density="compact" variant="outlined" hide-details
                          label="土地差額歸入" style="max-width: 260px;" />
                        <v-btn size="small" color="warning" variant="tonal" @click="applyLandCorrection">
                          一鍵補正土地差額
                        </v-btn>
                      </div>
                    </v-alert>
                    <v-alert v-if="splitModel.mismatchRows.length" type="warning" variant="tonal" density="compact" class="mt-3">
                      房屋款＋土地款 ≠ 該期金額：{{ splitMismatchText }}
                    </v-alert>
                  </template>
                </template>
              </v-card-text>
            </v-card>

            <!-- 裝修期款（配套戶） -->
            <v-card elevation="2" class="mb-4" v-if="needsDecoration"
              data-align-key="decoration" :style="cardAlignStyle('decoration')">
              <v-card-item class="editor-header">
                <v-card-title class="text-subtitle-1">
                  <v-icon start size="small">mdi-hammer-wrench</v-icon>
                  裝修期款（裝修工程會辦單 / 裝修付款明細表）
                </v-card-title>
              </v-card-item>
              <v-divider />
              <v-card-text>
                <v-skeleton-loader v-if="templatesLoading" type="list-item-two-line@2" />
                <template v-else>
                  <div class="d-flex align-center mb-2 ga-2 flex-wrap">
                    <v-chip size="small" color="indigo" variant="tonal">
                      配套價格 {{ formatNumber(decorationBase) }} 萬
                    </v-chip>
                    <span class="text-caption text-grey">= 成交總價 − 配套房屋總價</span>
                  </div>
                  <v-alert v-if="decorationBase <= 0" type="error" variant="tonal" density="compact" class="mb-3">
                    配套價格無效（請確認戶別「配套房屋總價」與成交總價已正確填寫），裝修頁無法匯出。
                  </v-alert>
                  <v-select v-model="decoTemplateIdModel" :items="decoTemplateOptions"
                    item-title="templateName" item-value="id" label="裝修期款範本（配套期款）"
                    variant="outlined" density="compact" hide-details :disabled="manualMode">
                    <template v-slot:item="{ props: itemProps, item }">
                      <v-list-item v-bind="itemProps" :subtitle="item.raw.subtitle" />
                    </template>
                  </v-select>
                  <div class="d-flex align-center mt-2">
                    <v-chip v-if="decoRetainedSource" size="small" color="warning" variant="tonal">原範本已停用，沿用已存裝修期款</v-chip>
                    <v-chip v-else-if="decoIsAutoSelected" size="small" color="success" variant="tonal">
                      <v-icon start size="x-small">mdi-auto-fix</v-icon>自動判斷
                    </v-chip>
                    <v-chip v-else size="small" color="orange" variant="tonal">
                      <v-icon start size="x-small">mdi-hand-back-right-outline</v-icon>手動指定
                    </v-chip>
                    <v-btn v-if="!decoIsAutoSelected && !manualMode && (!decoRetainedSource || decoAutoTemplate)" size="x-small" variant="text" color="primary" class="ml-2"
                      @click="decoResetToAuto">還原自動判斷</v-btn>
                  </div>
                  <v-alert v-if="!decoActiveTemplate && !decoRetainedSource" type="info" variant="tonal" density="compact" class="mt-3">
                    無適用裝修期款範本（{{ decoAutoConditionText }}），請至「期款方式範本設定」建立「配套期款」範本，或手動指定。
                  </v-alert>

                  <!-- 裝修期款金額微調 -->
                  <template v-if="decoEditRows.length">
                    <v-divider class="my-3" />
                    <v-table density="compact" class="edit-rows-table">
                      <thead>
                        <tr>
                          <th style="width:90px">比例(%)</th>
                          <th>期別名稱</th>
                          <th style="width:92px" class="text-right">金額(萬)</th>
                        </tr>
                      </thead>
                      <tbody>
                        <template v-for="row in decoEditRows" :key="row.key">
                          <tr>
                            <td :rowspan="row.type === 'group' ? row.children.length + 1 : 1">
                              <v-text-field v-model.number="row.percent" type="number" density="compact"
                                variant="outlined" hide-details
                                @change="decoRecalcAmountFromPercent(row)" />
                            </td>
                            <td class="font-weight-bold">{{ row.name }}</td>
                            <td class="text-right">
                              <template v-if="row.type === 'group'">
                                <span class="font-weight-bold">{{ formatNumber(groupAmount(row)) }}</span>
                              </template>
                              <v-text-field v-else v-model.number="row.amount" type="text" inputmode="decimal" density="compact"
                                variant="outlined" hide-details class="amount-input"
                                @change="decoRecalcPercentFromAmount(row)" />
                            </td>
                          </tr>
                          <template v-if="row.type === 'group'">
                            <tr v-for="child in row.children" :key="child.key">
                              <td class="pl-6 text-body-2">
                                <span v-if="child.seq !== null" class="mr-1">{{ child.seq }}.</span>{{ child.name }}
                              </td>
                              <td class="text-right">
                                <v-text-field v-model.number="child.amount" type="text" inputmode="decimal" density="compact"
                                  variant="outlined" hide-details class="amount-input"
                                  @change="decoRecalcPercentFromAmount(row)" />
                              </td>
                            </tr>
                          </template>
                        </template>
                      </tbody>
                    </v-table>

                    <div class="d-flex flex-wrap align-center ga-2 mt-2">
                      <v-chip size="small" :color="decoAmountOk ? 'success' : 'error'" variant="tonal">
                        金額合計 {{ formatNumber(decoAmountSum) }} / {{ formatNumber(decorationBase) }} 萬
                      </v-chip>
                    </div>
                    <!-- 裝修期款金額檢核：不符時無法下載 -->
                    <v-alert v-if="!decoAmountOk" type="warning" variant="tonal" density="compact" class="mt-3"
                      icon="mdi-alert-outline">
                      <div class="font-weight-bold">裝修期款數字異常，已停用下載。</div>
                      <div>
                        各期金額合計 {{ formatNumber(decoAmountSum) }} 萬 ≠ 配套價格 {{ formatNumber(decorationBase) }} 萬
                        （{{ decoAmountSum > decorationBase ? '多' : '少' }} {{ formatNumber(Math.abs(decorationBase - decoAmountSum)) }} 萬），{{ manualMode ? '請調整各期金額。' : '請調整各期金額或一鍵補正。' }}
                      </div>
                      <div v-if="!manualMode" class="d-flex flex-wrap align-center ga-2 mt-2">
                        <v-select v-model="decoCorrectionTargetKey" :items="decoCorrectionOptions"
                          item-title="label" item-value="key" density="compact" variant="outlined" hide-details
                          label="差額歸入" style="max-width: 220px;" />
                        <v-btn size="small" color="warning" variant="tonal" @click="applyDecoCorrection">
                          一鍵補正差額
                        </v-btn>
                      </div>
                    </v-alert>
                  </template>

                  <v-text-field v-if="decorationBreakdownPage" v-model="state.decorationRemark"
                    label="裝修工程會辦單備註" density="compact" variant="outlined" hide-details class="mt-3" />
                </template>
              </v-card-text>
            </v-card>

            <!-- 拆款表欄位 -->
            <v-card elevation="2" class="mb-4" v-if="breakdownPage"
              data-align-key="breakdownFields" :style="cardAlignStyle('breakdownFields')">
              <v-card-item class="editor-header">
                <v-card-title class="text-subtitle-1">
                  <v-icon start size="small">mdi-file-table-outline</v-icon>
                  拆款表欄位
                </v-card-title>
              </v-card-item>
              <v-divider />
              <v-card-text>
                <v-row dense>
                  <v-col cols="12" sm="6">
                    <v-text-field v-model="state.signDate" type="date" label="簽約日期"
                      density="compact" variant="outlined" hide-details clearable />
                  </v-col>
                </v-row>

                <template v-if="(breakdownPage.options?.freeFields || []).length">
                  <div class="text-subtitle-2 mt-3 mb-1">自由輸入欄位</div>
                  <v-row dense>
                    <v-col v-for="f in breakdownPage.options.freeFields" :key="f.key" cols="6" sm="3">
                      <v-text-field v-model="state.freeFieldValues[f.key]"
                        :type="f.type === 'number' ? 'number' : 'text'" :label="f.label"
                        density="compact" variant="outlined" hide-details />
                    </v-col>
                  </v-row>
                </template>

                <template v-if="manualSignFields.length">
                  <div class="text-subtitle-2 mt-3 mb-1">簽核欄</div>
                  <v-row dense>
                    <v-col v-for="f in manualSignFields" :key="f.label" cols="6" sm="3">
                      <v-text-field v-model="state.signFieldValues[f.label]" :label="f.label"
                        density="compact" variant="outlined" hide-details />
                    </v-col>
                    <v-col cols="6" sm="3" class="d-flex align-center">
                      <span class="text-caption text-grey">銷售人員：{{ unitCtx.salespersonText }}（系統帶入）</span>
                    </v-col>
                  </v-row>
                </template>

                <v-textarea v-model="state.breakdownRemark" label="備註" density="compact"
                  variant="outlined" hide-details class="mt-3" rows="2" auto-grow />

                <!-- 磋商條款 -->
                <template v-if="clauseLibrary.length">
                  <div class="text-subtitle-2 mt-3 mb-1">磋商條款（勾選套用）</div>
                  <v-expansion-panels variant="accordion" density="compact">
                    <v-expansion-panel v-for="c in clauseLibrary" :key="c.id">
                      <v-expansion-panel-title class="py-1">
                        <v-checkbox-btn :model-value="state.selectedClauseIds.includes(c.id)"
                          density="compact" class="flex-grow-0 mr-1" @click.stop="toggleClause(c.id)" />
                        <span class="text-body-2">{{ c.title || '(未命名條款)' }}</span>
                        <v-chip v-if="c.condition" size="x-small" variant="tonal" class="ml-2">{{ c.condition }}</v-chip>
                      </v-expansion-panel-title>
                      <v-expansion-panel-text>
                        <v-textarea :model-value="clauseContent(c)" rows="4" auto-grow density="compact"
                          variant="outlined" hide-details label="本戶套用內容（可微調，不回寫條款庫）"
                          @update:model-value="state.clauseOverrides[c.id] = $event" />
                      </v-expansion-panel-text>
                    </v-expansion-panel>
                  </v-expansion-panels>
                </template>
                <v-alert v-else type="info" variant="tonal" density="compact" class="mt-3">
                  尚未建立磋商條款庫（合約製作範本設定）。
                </v-alert>
              </v-card-text>
            </v-card>

            <!-- 繳款銀行 / QR -->
            <v-card elevation="2" class="mb-4" v-if="bankPages.length"
              data-align-key="bank" :style="cardAlignStyle('bank')">
              <v-card-item class="editor-header">
                <v-card-title class="text-subtitle-1">
                  <v-icon start size="small">mdi-bank-outline</v-icon>
                  繳款銀行頁
                </v-card-title>
              </v-card-item>
              <v-divider />
              <v-card-text>
                <v-text-field v-model="state.qrUrl" label="客戶資料卡 QR 網址（每戶輸入）"
                  density="compact" variant="outlined" hide-details clearable
                  prepend-inner-icon="mdi-qrcode" />
                <div class="d-flex align-center mt-2 ga-3 flex-wrap">
                  <v-btn size="small" variant="tonal" color="secondary" prepend-icon="mdi-form-select"
                    @click="customFormsDialog = true">自訂表單管理</v-btn>
                  <span class="text-caption text-grey">可直接開啟自訂表單複製連結網址，不需離開合約製作設定</span>
                </div>
                <div v-if="state.qrUrl" class="mt-2 d-flex align-center ga-3">
                  <qrcode-vue :value="state.qrUrl" :size="72" level="M" />
                  <span class="text-caption text-grey">QR 即時預覽</span>
                </div>
              </v-card-text>
            </v-card>

            <!-- 合約加註 -->
            <v-card elevation="2" class="mb-4" v-if="notesPage"
              data-align-key="notes" :style="cardAlignStyle('notes')">
              <v-card-item class="editor-header">
                <v-card-title class="text-subtitle-1">
                  <v-icon start size="small">mdi-note-text-outline</v-icon>
                  合約加註（預設同步拆款表勾選，可獨立增刪改）
                </v-card-title>
              </v-card-item>
              <v-divider />
              <v-card-text>
                <div class="d-flex align-center mb-2 ga-2">
                  <v-chip v-if="notesDiverged" size="small" color="warning" variant="tonal">與拆款表勾選不同步</v-chip>
                  <v-btn size="small" variant="tonal" prepend-icon="mdi-sync" @click="syncNotesFromClauses(true)">
                    重新同步拆款表條款
                  </v-btn>
                  <v-btn size="small" variant="tonal" prepend-icon="mdi-plus" @click="addNote">新增加註</v-btn>
                </div>
                <v-card v-for="(n, nIdx) in state.contractNotes" :key="n.id" variant="outlined" class="mb-2 pa-2">
                  <div class="d-flex align-center ga-2 mb-1">
                    <v-text-field v-model.number="n.fontSize" type="number" label="字級(pt)" density="compact"
                      variant="outlined" hide-details style="max-width: 110px;" />
                    <v-spacer />
                    <v-btn icon size="x-small" variant="text" color="error" @click="state.contractNotes.splice(nIdx, 1)">
                      <v-icon>mdi-delete-outline</v-icon>
                    </v-btn>
                  </div>
                  <v-textarea v-model="n.content" rows="3" auto-grow density="compact" variant="outlined" hide-details />
                </v-card>
              </v-card-text>
            </v-card>

            <!-- 合約附圖 -->
            <v-card elevation="2" class="mb-4" v-if="attachmentsPage"
              data-align-key="attachments" :style="cardAlignStyle('attachments')">
              <v-card-item class="editor-header">
                <v-card-title class="text-subtitle-1">
                  <v-icon start size="small">mdi-floor-plan</v-icon>
                  合約附圖
                </v-card-title>
              </v-card-item>
              <v-divider />
              <v-card-text>
                <v-alert v-if="!attachmentSourceUrl" type="warning" variant="tonal" density="compact">
                  目前無合約圖檔可匯出（戶別「合約分戶圖位置」未設定），此頁將不會匯出。
                </v-alert>
                <template v-else>
                  <div class="text-caption mb-2">
                    來源：<a :href="attachmentSourceUrl" target="_blank">{{ attachmentSourceUrl }}</a>
                  </div>
                  <v-btn size="small" variant="tonal" prepend-icon="mdi-refresh" :loading="attachmentsLoading"
                    @click="loadAttachmentFiles">載入檔案清單</v-btn>
                  <v-list v-if="attachmentFiles.length" density="compact" class="mt-2">
                    <v-list-item v-for="f in attachmentFiles" :key="f.id" class="px-1">
                      <template #prepend>
                        <v-checkbox-btn :model-value="isAttachmentSelected(f.id)" density="compact"
                          @update:model-value="toggleAttachment(f, $event)" />
                      </template>
                      <v-list-item-title class="text-body-2">{{ f.name }}</v-list-item-title>
                      <template #append>
                        <v-text-field v-if="isAttachmentSelected(f.id) && isPdfFile(f)"
                          :model-value="attachmentPageRange(f.id)" placeholder="頁碼 如 1-3"
                          density="compact" variant="outlined" hide-details style="width: 120px;"
                          @update:model-value="setAttachmentPageRange(f.id, $event)" />
                      </template>
                    </v-list-item>
                  </v-list>
                  <div v-else-if="attachmentsLoaded" class="text-caption text-grey mt-2">
                    資料夾內無 PDF / 圖片檔。
                  </div>
                </template>
              </v-card-text>
            </v-card>

            <!-- 圖面（範本上傳的圖，逐張勾選；每個圖面頁一張卡） -->
            <v-card v-for="dp in drawingCards" :key="dp.page.id" elevation="2" class="mb-4"
              :data-align-key="`drawings:${dp.page.id}`" :style="cardAlignStyle(`drawings:${dp.page.id}`)">
              <v-card-item class="editor-header">
                <v-card-title class="text-subtitle-1">
                  <v-icon start size="small">mdi-image-multiple-outline</v-icon>
                  {{ dp.page.title }}
                </v-card-title>
                <template #append>
                  <v-chip size="small" variant="tonal" class="mr-1">{{ dp.selectedCount }} / {{ dp.items.length }}</v-chip>
                  <v-btn size="small" variant="text" @click="setAllDrawings(dp.page, true)">全選</v-btn>
                  <v-btn size="small" variant="text" @click="setAllDrawings(dp.page, false)">全不選</v-btn>
                </template>
              </v-card-item>
              <v-divider />
              <v-card-text class="pa-2">
                <div class="drawing-grid">
                  <div v-for="(it, itIdx) in dp.items" :key="it.id" class="drawing-item"
                    :class="{ 'drawing-item--on': it.selected }">
                    <div class="drawing-frame">
                      <button type="button" class="drawing-thumb" :aria-pressed="it.selected"
                        @click="setDrawing(dp.page, it.id, { selected: !it.selected })">
                        <img :src="it.previewUrl" :alt="it.name" :style="drawingThumbStyle(it)" loading="lazy" />
                        <v-icon class="drawing-check" size="20" :color="it.selected ? 'primary' : 'grey-lighten-1'">
                          {{ it.selected ? 'mdi-checkbox-marked' : 'mdi-checkbox-blank-outline' }}
                        </v-icon>
                        <span v-if="it.kind === 'pdf'" class="drawing-badge">PDF</span>
                      </button>
                      <v-btn class="drawing-view" icon size="x-small" color="white" variant="elevated" title="檢視"
                        @click="openDrawingViewer(dp.items, itIdx)">
                        <v-icon size="18">mdi-magnify-plus-outline</v-icon>
                      </v-btn>
                    </div>
                    <div class="drawing-name">{{ it.name }}</div>
                    <v-text-field v-if="it.kind === 'pdf' && it.selected" :model-value="it.pageRange || ''"
                      placeholder="頁碼 如 1-3" density="compact" variant="outlined" hide-details class="mt-1"
                      :error="it.pageRangeInvalid"
                      @update:model-value="setDrawing(dp.page, it.id, { pageRange: ($event || '').trim() || null })" />
                  </div>
                </div>
              </v-card-text>
            </v-card>
           </div>
          </v-col>

          <!-- ================= 右欄：預覽 ================= -->
          <v-col cols="12" lg="7" v-show="!isMobile || mobileTab === 'preview'">
            <div ref="previewWrapperRef" class="preview-wrapper">
              <template v-for="pv in previewPages" :key="pv.renderKey">
                <template v-for="pc in (pv.page.pageCopies || 1)" :key="`${pv.renderKey}_p${pc}`">
                  <div class="preview-sheet" :data-pv-key="pc === 1 ? pv.renderKey : null"
                    :style="[paperStyle(pv), sheetZoomStyle(pv), sheetFontStyle(pv.page)]">
                    <template v-if="pv.page.type === 'contractAttachments'">
                      <AttachmentsPreview :data="pv.data" :style="attInnerStyle(pv)"
                        @rotate="rotateAttachment" />
                    </template>
                    <template v-else-if="pv.page.type === 'contractDrawings'">
                      <AttachmentsPreview :data="pv.data" :style="attInnerStyle(pv)" empty-text="尚未勾選圖面"
                        @rotate="(id, dir) => rotateDrawing(pv.page, id, dir)" />
                    </template>
                    <template v-else>
                      <template v-for="copy in (pv.page.repeatCount || 1)" :key="copy">
                        <div :class="{ 'repeat-block': (pv.page.repeatCount || 1) > 1 }">
                          <BreakdownPreview v-if="pv.page.type === 'breakdown'" :data="pv.data" />
                          <PaymentDetailPreview v-else-if="pv.page.type === 'paymentDetail'" :data="pv.data" />
                          <BankAccountsPreview v-else-if="pv.page.type === 'bankAccounts'" :data="pv.data" />
                          <ContractNotesPreview v-else-if="pv.page.type === 'contractNotes'" :data="pv.data" />
                          <DecorationBreakdownPreview v-else-if="pv.page.type === 'decorationBreakdown'" :data="pv.data" />
                          <DecorationPaymentDetailPreview v-else-if="pv.page.type === 'decorationPaymentDetail'" :data="pv.data" />
                          <ContractNumberTablePreview v-else-if="pv.page.type === 'contractNumberTable' || pv.page.type === 'contractNumberTableCombined'" :data="pv.data" />
                        </div>
                      </template>
                    </template>
                    <div class="sheet-label">
                      {{ pv.page.title }}<template v-if="pv.data.total > 1">（{{ pv.page.type === 'contractAttachments' ? '附圖 ' : '' }}{{ pv.data.index }}/{{ pv.data.total }}）</template>
                      <template v-if="(pv.page.pageCopies || 1) > 1">（{{ pc }}/{{ pv.page.pageCopies }}）</template>
                    </div>
                    <button v-if="pc === 1 && !pv.data.empty" type="button" class="sheet-print"
                      :style="sheetUnzoomStyle(pv)" :disabled="!canDownload || !!printingKey"
                      :title="`列印「${pv.page.title}」`" @click="printPreviewPage(pv)">
                      <v-progress-circular v-if="printingKey === pv.renderKey" indeterminate size="12" width="2" />
                      <v-icon v-else size="14">mdi-printer</v-icon>
                      <span>列印</span>
                    </button>
                  </div>
                </template>
              </template>
              <v-alert v-if="!previewPages.length" type="info" variant="tonal" class="ma-4">
                沒有已啟用的頁面可預覽。
              </v-alert>
            </div>
          </v-col>
        </v-row>
      </v-card-text>

      <v-divider />
      <!-- 無法下載的原因總覽：負數欄位（預覽已標紅）/ 期款合計不符 / 資料缺漏，任一存在即停用下載 -->
      <v-alert v-if="downloadBlockers.length" type="error" variant="tonal" density="compact"
        class="ma-3 mb-0 negatives-alert" icon="mdi-alert-octagon">
        <div class="font-weight-bold">數字異常，已停用下載。請先修正以下項目後再匯出：</div>
        <ul class="blockers-list">
          <li v-for="(b, i) in downloadBlockers" :key="i">{{ b }}</li>
        </ul>
        <div v-if="breakdownNegatives.length" class="negatives-chips mt-1">
          <v-chip v-for="f in breakdownNegatives" :key="f.label" size="small" color="error" variant="flat"
            class="mr-1 mb-1">
            {{ f.label }}：{{ f.value.toLocaleString('en-US', { maximumFractionDigits: 2 }) }}
          </v-chip>
        </div>
      </v-alert>
      <v-card-actions class="pa-3 flex-wrap">
        <v-btn color="secondary" variant="tonal" prepend-icon="mdi-content-save" :loading="saving"
          :disabled="!config" @click="saveDocData()">儲存</v-btn>
        <v-btn variant="tonal" color="blue-grey" prepend-icon="mdi-history" :loading="historyLoading"
          @click="historyDialog = true">
          歷史檔案<template v-if="historyFiles.length">（{{ historyFiles.length }}）</template>
        </v-btn>
        <v-spacer />
        <v-btn color="primary" variant="flat" prepend-icon="mdi-printer" :loading="printingKey === 'all'"
          :disabled="!canDownload || (!!printingKey && printingKey !== 'all')"
          @click="printDocument('all')">列印全部</v-btn>
        <v-btn color="error" variant="flat" prepend-icon="mdi-file-pdf-box" :loading="downloading.pdf"
          :disabled="!canDownload" @click="openPageExportDialog('pdf')">下載 PDF</v-btn>
        <v-btn color="success" variant="flat" prepend-icon="mdi-file-excel" :loading="downloading.excel"
          :disabled="!canDownload" @click="openPageExportDialog('excel')">下載 EXCEL</v-btn>
        <v-btn variant="text" @click="$emit('update:show', false)">關閉</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <!-- 下載 PDF / EXCEL：先勾選需要的頁面（預設全選）再合併下載 -->
  <v-dialog v-model="pageExportDialog" max-width="440px" scrollable>
    <v-card>
      <v-card-title class="pa-3 d-flex align-center">
        <v-icon start size="small" :color="pageExportFormat === 'pdf' ? 'error' : 'success'">
          {{ pageExportFormat === 'pdf' ? 'mdi-file-pdf-box' : 'mdi-file-excel' }}
        </v-icon>
        <span class="text-subtitle-1 font-weight-bold">下載 {{ pageExportFormat === 'pdf' ? 'PDF' : 'EXCEL' }}</span>
        <v-spacer />
        <v-btn size="small" variant="text" color="primary" @click="toggleAllExportPages">
          {{ pageExportSelection.length === pageExportCandidates.length ? '清除全部' : '全選' }}
        </v-btn>
      </v-card-title>
      <v-divider />
      <v-card-text class="pa-1" style="max-height: 55vh;">
        <v-list density="compact">
          <v-list-item v-for="p in pageExportCandidates" :key="p.id" class="px-2"
            @click="togglePageExport(p.id)">
            <template #prepend>
              <v-checkbox-btn :model-value="pageExportSelection.includes(p.id)" density="compact"
                @click.stop @update:model-value="togglePageExport(p.id, $event)" />
            </template>
            <v-list-item-title class="text-body-2">{{ p.title }}</v-list-item-title>
          </v-list-item>
        </v-list>
      </v-card-text>
      <v-divider />
      <v-card-actions class="pa-3">
        <v-btn variant="text" @click="pageExportDialog = false">取消</v-btn>
        <v-spacer />
        <v-btn :color="pageExportFormat === 'pdf' ? 'error' : 'success'" variant="flat"
          :prepend-icon="pageExportFormat === 'pdf' ? 'mdi-file-pdf-box' : 'mdi-file-excel'"
          :loading="downloading[pageExportFormat]" :disabled="!pageExportSelection.length"
          @click="exportSelectedPages">
          下載{{ pageExportSelection.length < pageExportCandidates.length ? `（${pageExportSelection.length} 頁）` : '' }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <!-- 歷史檔案：該戶別已產製的合約文件（免重複產製） -->
  <v-dialog v-model="historyDialog" max-width="720px" scrollable>
    <v-card>
      <v-card-title class="pa-3 d-flex align-center bg-blue-grey-lighten-5">
        <v-icon start color="blue-grey">mdi-history</v-icon>
        <span class="text-subtitle-1 font-weight-bold">歷史檔案 - {{ unitCtx.unitId }}</span>
        <v-spacer />
        <v-btn icon="mdi-refresh" variant="text" size="small" :loading="historyLoading" @click="loadHistoryFiles" />
        <v-btn icon="mdi-close" variant="text" size="small" @click="historyDialog = false" />
      </v-card-title>
      <v-divider />
      <v-card-text class="pa-0" style="max-height: 60vh;">
        <v-alert v-if="!historyLoading && !historyFiles.length" type="info" variant="tonal" class="ma-4">
          此戶別尚無已產製的檔案。按「下載 PDF / EXCEL」產製後會自動保存於此，下次可直接取用。
        </v-alert>
        <v-list v-else density="comfortable" lines="two">
          <v-list-item v-for="f in historyFiles" :key="f.path">
            <template #prepend>
              <v-icon :color="isHistoryPdf(f) ? 'red-darken-1' : 'green-darken-2'" size="large">
                {{ isHistoryPdf(f) ? 'mdi-file-pdf-box' : 'mdi-file-excel' }}
              </v-icon>
            </template>
            <v-list-item-title class="text-body-2 font-weight-bold" style="white-space: normal;">
              {{ f.fileName }}
            </v-list-item-title>
            <v-list-item-subtitle class="text-caption">
              {{ formatFileTime(f.updated) }}｜{{ formatFileSize(f.size) }}
            </v-list-item-subtitle>
            <template #append>
              <div class="d-flex align-center ga-1">
                <v-btn v-if="isHistoryPdf(f)" icon="mdi-eye" variant="text" size="small" color="primary"
                  title="檢視" @click="openPdfViewer(f)" />
                <v-btn icon="mdi-download" variant="text" size="small" color="blue-grey"
                  title="下載" @click="downloadHistoryFile(f)" />
                <v-btn icon="mdi-trash-can-outline" variant="text" size="small" color="error"
                  title="刪除" @click="historyDeleteTarget = f" />
              </div>
            </template>
          </v-list-item>
        </v-list>
      </v-card-text>
      <v-divider />
      <v-card-text class="pa-3 text-caption text-grey">
        產製新檔案時，同名檔案（同日期、同頁面組合）會自動覆蓋為最新版。
      </v-card-text>
    </v-card>
  </v-dialog>

  <!-- 歷史檔案：刪除確認 -->
  <v-dialog :model-value="!!historyDeleteTarget" max-width="420px" @update:model-value="historyDeleteTarget = null">
    <v-card v-if="historyDeleteTarget">
      <v-card-title class="text-subtitle-1 font-weight-bold">確認刪除檔案？</v-card-title>
      <v-card-text class="text-body-2">
        「{{ historyDeleteTarget.fileName }}」刪除後無法復原。
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" @click="historyDeleteTarget = null">取消</v-btn>
        <v-btn color="error" variant="flat" :loading="historyDeleting" @click="confirmDeleteHistoryFile">刪除</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <!-- 歷史檔案：PDF 檢視器（縮放/旋轉） -->
  <v-dialog v-model="pdfViewer.show" :fullscreen="isMobile" max-width="1000px" scrollable>
    <v-card class="d-flex flex-column" :style="{ height: isMobile ? '100dvh' : '90vh' }">
      <v-card-title class="pa-2 d-flex align-center bg-grey-darken-3">
        <span class="text-body-2 text-white text-truncate me-2" style="max-width: 45%;">{{ pdfViewer.fileName }}</span>
        <v-spacer />
        <v-btn icon="mdi-magnify-minus-outline" variant="text" size="small" color="white"
          :disabled="pdfViewer.zoom <= 50" @click="pdfViewer.zoom -= 25" title="縮小" />
        <span class="text-caption text-white mx-1" style="min-width: 42px; text-align: center;">{{ pdfViewer.zoom }}%</span>
        <v-btn icon="mdi-magnify-plus-outline" variant="text" size="small" color="white"
          :disabled="pdfViewer.zoom >= 300" @click="pdfViewer.zoom += 25" title="放大" />
        <v-btn icon="mdi-rotate-right" variant="text" size="small" color="white" @click="rotatePdf" title="旋轉 90°" />
        <v-btn icon="mdi-download" variant="text" size="small" color="white"
          @click="downloadHistoryFile({ url: pdfViewer.url, fileName: pdfViewer.fileName })" title="下載" />
        <v-btn icon="mdi-close" variant="text" size="small" color="white" @click="pdfViewer.show = false" />
      </v-card-title>
      <v-card-text class="pa-2 bg-grey-lighten-2" style="overflow: auto; flex-grow: 1;">
        <div class="d-flex justify-center">
          <v-progress-circular v-if="pdfViewer.loading" indeterminate color="primary" class="my-8" />
        </div>
        <div :style="{ width: `${pdfViewer.zoom}%`, margin: '0 auto' }">
          <VuePdfEmbed v-if="pdfViewer.show && pdfViewer.url" :source="pdfViewer.url" :rotation="pdfViewer.rotation"
            class="elevation-3 bg-white" @loaded="pdfViewer.loading = false"
            @loading-failed="pdfViewer.loading = false; toast.error('PDF 載入失敗，請改用下載')" />
        </div>
      </v-card-text>
    </v-card>
  </v-dialog>

  <!-- 合約製作範本（不離開合約製作設定即可調整；儲存後關閉即重新套用） -->
  <v-dialog :model-value="templateEditorDialog" @update:model-value="!$event && closeTemplateEditor()"
    :fullscreen="isMobile" max-width="1400px" scrollable>
    <v-card class="d-flex flex-column" :style="{ height: isMobile ? '100dvh' : '92vh' }">
      <v-card-title class="pa-3 d-flex align-center">
        <v-icon start>mdi-file-cog-outline</v-icon>
        合約製作範本 - {{ projectName }}
        <v-spacer />
        <v-btn icon="mdi-close" variant="text" @click="closeTemplateEditor" />
      </v-card-title>
      <v-divider />
      <v-card-text style="overflow-y: auto; flex-grow: 1;" class="pa-2">
        <ContractDocConfigEditor v-if="templateEditorDialog" ref="templateEditorRef" embedded
          :project-id="projectId" :initial-trial-unit-id="householdDocId" @saved="templateSaved = true" />
      </v-card-text>
    </v-card>
  </v-dialog>

  <!-- 圖面檢視 -->
  <AttachmentViewer v-model="drawingViewer.show" :items="drawingViewer.items" :start-index="drawingViewer.index" />

  <!-- 自訂表單管理（不離開合約製作設定即可取用表單連結） -->
  <v-dialog v-model="customFormsDialog" :fullscreen="isMobile" max-width="1250px" scrollable>
    <v-card class="d-flex flex-column" :style="{ height: isMobile ? '100dvh' : '90vh' }">
      <v-card-title class="pa-3 d-flex align-center">
        <v-icon start>mdi-form-select</v-icon>
        自訂表單管理 - {{ projectName }}
        <v-spacer />
        <v-btn icon="mdi-close" variant="text" @click="customFormsDialog = false" />
      </v-card-title>
      <v-divider />
      <v-card-text style="overflow-y: auto; flex-grow: 1;" class="pa-3">
        <CustomFormManager v-if="customFormsDialog" :project-id="projectId" :project-name="projectName" />
      </v-card-text>
    </v-card>
  </v-dialog>

  <!-- 合約套印：以本戶資料（含本視窗算好的價款與期款）套印建設公司空白合約 -->
  <ContractPrintDialog v-if="contractPrintDialog" v-model:show="contractPrintDialog" :project-id="projectId"
    :unit-data="unitData" :price-model="priceModel" :split-model="splitModel"
    :all-parkings="allData?.['車位'] || []" />
 </template>
</template>

<script setup>
import { ref, computed, watch, reactive, defineAsyncComponent, nextTick, onBeforeUnmount } from 'vue';
import { useDisplay } from 'vuetify';
import { useToast } from 'vue-toastification';
import draggable from 'vuedraggable';
import QrcodeVue from 'qrcode.vue';
import QRCode from 'qrcode';
import { saveAs } from 'file-saver';
import { formatInTimeZone } from 'date-fns-tz';
import { useProjectStore } from '@/store/projectStore';
import {
  fetchContractDocConfig, fetchPaymentTermTemplates, updateContractDocData, fetchContractDocData,
  generateContractDocument, driveProxyList,
  listContractDocFiles, deleteContractDocFile, warmupContractDocument,
} from '@/api.js';
import { runNewCalculationEngine, recalcGroupChildren } from '@/utils/paymentCalculation';
import { buildRowsFromTemplate } from '@/utils/paymentPlanEstimate';
import { buildUnitDocContext, resolveBankSets } from '@/utils/unitDocContext';
import {
  isTemplateMatched,
  preferredPaymentCategory,
  resolveSavedContractTemplateId,
  selectAutoPaymentTemplate,
  selectCategoryTemplate,
  formatTemplateBuyerType,
  compareBuyerSpecificity,
} from '@/utils/paymentTemplateMatch';
import { getUnitDealParkings } from '@/utils/salesStatusGroups';
import { normalizeReferralFees, normalizeGifts } from '@/utils/unitFeeGifts';
import { PAGE_TYPE_MAP, isPackageOnlyPageType, isFilePageType } from '@/utils/contractDocDefaults';
import {
  buildPriceModel, buildSplitModel, normalizeLandOverride, defaultSelectedClauseIds,
  buildBreakdownPageData, buildPaymentDetailPageData,
  buildBankAccountsPageData, buildContractNotesPageData,
  buildDecorationBreakdownPageData, buildDecorationPaymentDetailPageData,
  buildContractNumberTablePageData, buildContractNumberTableCombinedPageData,
  mergePagesWithOverrides, pagesToOverrides,
  collectBreakdownNegatives, collectDecorationBreakdownNegatives,
} from '@/utils/contractDocModel';
import BreakdownPreview from './BreakdownPreview.vue';
import PaymentDetailPreview from './PaymentDetailPreview.vue';
import BankAccountsPreview from './BankAccountsPreview.vue';
import ContractNotesPreview from './ContractNotesPreview.vue';
import AttachmentViewer from '@/components/subscription/AttachmentViewer.vue';
import AttachmentsPreview from './AttachmentsPreview.vue';
import { resolveDrawingItems, patchDrawingOverride, pruneDrawingOverrides, toDrawingViewerItems } from '@/utils/contractDrawings';
import DecorationBreakdownPreview from './DecorationBreakdownPreview.vue';
import DecorationPaymentDetailPreview from './DecorationPaymentDetailPreview.vue';
import ContractNumberTablePreview from './ContractNumberTablePreview.vue';

// 合約製作範本編輯器（於 Dialog 內開啟；lazy 載入）
const ContractDocConfigEditor = defineAsyncComponent(() => import('@/components/ContractDocConfigEditor.vue'));
// 自訂表單管理（於 Dialog 內開啟，取用表單連結；lazy 載入避免拖慢開啟）
const CustomFormManager = defineAsyncComponent(() => import('@/components/CustomFormManager.vue'));
// 合約套印（含 pdf-lib／pdfjs，開啟時才載入）
const ContractPrintDialog = defineAsyncComponent(() => import('@/components/contractPrint/ContractPrintDialog.vue'));
const contractPrintDialog = ref(false);
// PDF 預覽（歷史檔案檢視；lazy 載入）
const VuePdfEmbed = defineAsyncComponent(() => import('vue-pdf-embed'));

const props = defineProps({
  show: Boolean,
  projectId: { type: String, required: true },
  projectName: { type: String, required: true },
  unitData: { type: Object, default: () => null },
  allData: { type: Object, default: () => ({}) },
  dataOnly: Boolean,   // 不顯示視窗，只以 models 事件回報本戶的價款與期款拆分（銷控「功能」的合約套印用）
});
const emit = defineEmits(['update:show', 'models']);

const { mobile: isMobile, width: windowWidth, lgAndUp } = useDisplay();
const toast = useToast();
const projectStore = useProjectStore();

const mobileTab = ref('edit');
const loading = ref(true);
const saving = ref(false);
const config = ref(null);
const customFormsDialog = ref(false);

/* ---------- 歷史檔案狀態（宣告須在開窗 watch 之前，函式本體在檔案後段） ---------- */
const historyDialog = ref(false);
const historyFiles = ref([]);
const historyLoading = ref(false);
const historyDeleteTarget = ref(null);   // 待確認刪除的檔案
const historyDeleting = ref(false);
// PDF 檢視器（縮放/旋轉）
const pdfViewer = reactive({ show: false, url: '', fileName: '', rotation: 0, zoom: 100, loading: false });

/* ---------- 戶別 context ---------- */
// 配套合約方式清單（建案設定；未設定時 undefined → isSpecialContractType 硬編碼 fallback）
const packageTypes = computed(() => {
  const list = projectStore.getProjectById(props.projectId)?.packageContractTypes;
  return Array.isArray(list) ? list : undefined;
});

const unitCtx = computed(() => buildUnitDocContext(props.unitData, {
  personnelList: props.allData?.['銷售人員'] || [],
  allParkings: props.allData?.['車位'] || [],
  packageTypes: packageTypes.value,
  project: projectStore.getProjectById(props.projectId),
}));

const isPackageContract = computed(() => unitCtx.value.isPackageContract === true);

const householdDocId = computed(() =>
  props.unitData?.id || `${props.projectId}_${unitCtx.value.unitId}`);

/* ---------- 本戶填寫狀態 ---------- */
const state = reactive({
  signDate: '',              // yyyy-MM-dd（空 = 用戶別簽約日期）
  freeFieldValues: {},
  signFieldValues: {},
  selectedClauseIds: [],
  clauseOverrides: {},       // { clauseId: 本戶內容微調 }
  contractNotes: [],         // [{ id, content, fontSize }]
  notesEdited: false,        // 使用者是否編輯過合約加註（未編輯則自動跟隨拆款表勾選）
  breakdownRemark: '',
  decorationRemark: '',      // 裝修工程會辦單備註（配套戶）
  qrUrl: '',
  attachmentSelection: [],   // [{ fileId, fileName, pageRange }]
  drawingOverrides: {},      // 圖面：{ pageId: { imageId: { selected?, rotation?, pageRange? } } }，只存與範本不同的
});

/* ---------- 頁面（config + 本戶 overrides） ---------- */
const localPages = ref([]);
const pagesExpanded = ref(false);   // 匯出頁面清單較少調整，預設收合

function pageTypeIcon(type) { return PAGE_TYPE_MAP[type]?.icon || 'mdi-file-outline'; }

function movePage(idx, dir) {
  const target = idx + dir;
  if (target < 0 || target >= localPages.value.length) return;
  const arr = localPages.value;
  [arr[idx], arr[target]] = [arr[target], arr[idx]];
  localPages.value = [...arr];
}

const breakdownPage = computed(() => localPages.value.find(p => p.type === 'breakdown' && p.enabled) || null);
const bankPages = computed(() => localPages.value.filter(p => p.type === 'bankAccounts' && p.enabled));
const notesPage = computed(() => localPages.value.find(p => p.type === 'contractNotes' && p.enabled) || null);
const attachmentsPage = computed(() => localPages.value.find(p => p.type === 'contractAttachments') || null);
// 付款明細表「配套款版」以裝修期款計算，不需要一般期款
const isPackagePaymentDetail = (p) => p.type === 'paymentDetail' && p.options?.mode === 'package';

// 合約數字對照表（兩版本）的貸款金額取自期款房/土拆分，故同樣需要期款
const needsInstallment = computed(() =>
  localPages.value.some(p => p.enabled &&
    (p.type === 'breakdown' || p.type === 'contractNumberTable' || p.type === 'contractNumberTableCombined'
      || (p.type === 'paymentDetail' && !isPackagePaymentDetail(p)))));

// 裝修頁（僅配套戶啟用；非配套戶由 pageDisabled 鎖定）
const decorationBreakdownPage = computed(() =>
  localPages.value.find(p => p.type === 'decorationBreakdown' && p.enabled) || null);

// 配套戶但範本尚未加入裝修頁 → 提醒補範本設定
const packageMissingDecorationPages = computed(() => isPackageContract.value &&
  !localPages.value.some(p => p.type === 'decorationBreakdown' || p.type === 'decorationPaymentDetail'));
const needsDecoration = computed(() => isPackageContract.value &&
  localPages.value.some(p => p.enabled &&
    (p.type === 'decorationBreakdown' || p.type === 'decorationPaymentDetail' || isPackagePaymentDetail(p))));

const manualSignFields = computed(() =>
  (breakdownPage.value?.options?.signFields || []).filter(f => f.source !== 'salesperson'));

/* ---------- 磋商條款 ---------- */
const clauseLibrary = computed(() => config.value?.clauseLibrary || []);

function toggleClause(id) {
  const i = state.selectedClauseIds.indexOf(id);
  if (i >= 0) state.selectedClauseIds.splice(i, 1);
  else state.selectedClauseIds.push(id);
}

function clauseContent(c) {
  return state.clauseOverrides[c.id] ?? c.content;
}

// 拆款表用：套用微調後的條款庫
const effectiveClauseLibrary = computed(() =>
  clauseLibrary.value.map(c => ({ ...c, content: clauseContent(c) })));

/* ---------- 合約加註（預設同步拆款表勾選） ---------- */
function notesFromClauses() {
  const fontSize = Number(notesPage.value?.options?.defaultFontSize) || 10;
  return effectiveClauseLibrary.value
    .filter(c => state.selectedClauseIds.includes(c.id))
    .map(c => ({ id: `clause_${c.id}`, content: c.content, fontSize }));
}

function syncNotesFromClauses(confirmFirst = false) {
  if (confirmFirst && state.notesEdited && state.contractNotes.length) {
    if (!window.confirm('重新同步將以拆款表勾選的條款覆蓋目前的合約加註內容，確認？')) return;
  }
  state.contractNotes = notesFromClauses();
  state.notesEdited = false;
}

function addNote() {
  const fontSize = Number(notesPage.value?.options?.defaultFontSize) || 10;
  state.contractNotes.push({ id: `manual_${Date.now().toString(36)}`, content: '', fontSize });
  state.notesEdited = true;
}

const notesDiverged = computed(() => {
  if (!state.notesEdited) return false;
  const synced = notesFromClauses().map(n => n.content).join('\n---\n');
  const current = state.contractNotes.map(n => n.content).join('\n---\n');
  return synced !== current;
});

// 未手動編輯過時，拆款表勾選變更自動跟隨
watch(() => [state.selectedClauseIds.slice(), state.clauseOverrides], () => {
  if (!state.notesEdited) state.contractNotes = notesFromClauses();
}, { deep: true });

// 使用者直接改加註內容 → 標記已編輯
watch(() => state.contractNotes.map(n => `${n.content}|${n.fontSize}`).join('¶'), (nv, ov) => {
  if (ov === undefined) return;
  const synced = notesFromClauses().map(n => `${n.content}|${Number(notesPage.value?.options?.defaultFontSize) || 10}`).join('¶');
  if (nv !== synced && nv !== '') state.notesEdited = true;
});

/* ---------- 期款範本（自動 + 手動） ---------- */
const templates = ref([]);
const templatesLoading = ref(false);
const manualCategory = ref(null);
const manualTemplateId = ref(null);
// 停用只影響選用。保留已存明細與來源 id，直到使用者改選或還原自動判斷。
let disabledTemplateIds = new Set();
const retainedSource = ref(null);
const decoRetainedSource = ref(null);

function retainedRowsSource(rows, rowsId, manualId) {
  const id = rowsId || manualId;
  if (!Array.isArray(rows) || !rows.length || !disabledTemplateIds.has(id)) return null;
  return { id, manualId: manualId === id ? id : null };
}

// 期款基準：配套合約（毛胚等）改用「配套房屋總價」，與付款表配套兩頁模式一致
// （拆款表頁首總價、價款公式區的 total 皆同一口徑：ctx.contractTotalPrice）
const mainBase = computed(() => Math.round(Number(unitCtx.value.contractTotalPrice) || 0));
// 期款基準名稱：配套戶為配套房屋總價、一般戶為成交總價（警示文案用）
const mainBaseLabel = computed(() => (isPackageContract.value ? '配套房屋總價' : '成交總價'));

// 裝修頁基準：配套價格 = 成交總價 − 配套房屋總價
const decorationBase = computed(() =>
  isPackageContract.value ? Math.round(Number(unitCtx.value.packagePrice) || 0) : 0);

async function loadTemplates() {
  templatesLoading.value = true;
  try {
    const result = await fetchPaymentTermTemplates(props.projectId);
    templates.value = result.status === 'success' ? (result.data || []) : [];
    disabledTemplateIds = new Set(result.disabledTemplateIds);
    if (result.status !== 'success') toast.error(`載入期款範本失敗: ${result.message}`);
  } finally {
    templatesLoading.value = false;
  }
}

const autoConditionText = computed(() => {
  const c = unitCtx.value;
  const buyerType = c.isFirstTimeBuyer ? '首購' : '非首購';
  const category = manualCategory.value || preferredPaymentCategory(c.usePreferredPayment);
  return `${category}／${c.propertyType || '住家'}／${buyerType}／基準 ${formatNumber(mainBase.value)} 萬`;
});

// 存檔時自動選到的範本：還符合條件就繼續用，已存合約的期款才不會因為有別的範本也符合而被換掉
const savedAutoTemplateId = ref(null);

function templateCondition(totalPrice) {
  const c = unitCtx.value;
  return { propertyType: c.propertyType || '住家', totalPrice, buyerType: c.isFirstTimeBuyer ? '首購' : '非首購' };
}

// 規則與付款表相同（paymentTemplateMatch）：上下限沒填視為不限
const autoTemplate = computed(() => {
  const c = unitCtx.value;
  const cond = templateCondition(mainBase.value);
  if (manualCategory.value) return selectCategoryTemplate(templates.value, manualCategory.value, cond);
  const saved = templates.value.find(t => t.id === savedAutoTemplateId.value);
  if (saved && saved.paymentCategory === preferredPaymentCategory(c.usePreferredPayment) && isTemplateMatched(saved, cond)) return saved;
  return selectAutoPaymentTemplate(templates.value, c.usePreferredPayment, cond);
});

const activeTemplate = computed(() => {
  if (retainedSource.value) return null;
  if (manualTemplateId.value) return templates.value.find(t => t.id === manualTemplateId.value) || null;
  return autoTemplate.value;
});

const isAutoSelected = computed(() => !manualTemplateId.value && !retainedSource.value);
const rowsSourceId = computed(() => retainedSource.value?.id || activeTemplate.value?.id || null);

const categoryOptions = computed(() => {
  const set = new Set();
  templates.value.forEach(t => {
    if (t.paymentCategory && t.paymentCategory !== '配套期款') set.add(t.paymentCategory);
  });
  return Array.from(set);
});

const categoryModel = computed({
  get: () => manualCategory.value || activeTemplate.value?.paymentCategory || null,
  set: (value) => {
    manualCategory.value = value;
    manualTemplateId.value = null;
    if (autoTemplate.value) retainedSource.value = null;
  },
});

function templateSubtitle(t) {
  const range = (t.minPrice || t.maxPrice)
    ? `${t.minPrice ? `${t.minPrice}萬` : '0'}~${t.maxPrice ? `${t.maxPrice}萬` : '無上限'}`
    : '不限總價';
  return `${t.propertyType || '住家'}｜${formatTemplateBuyerType(t)}｜${range}`;
}

const templateOptions = computed(() => {
  const category = categoryModel.value;
  if (!category) return [];
  return templates.value
    .filter(t => t.paymentCategory === category)
    .sort(compareBuyerSpecificity)
    .map(t => ({ id: t.id, templateName: t.templateName, subtitle: templateSubtitle(t) }));
});

const templateIdModel = computed({
  get: () => manualTemplateId.value || activeTemplate.value?.id || null,
  set: (value) => {
    retainedSource.value = null;
    manualTemplateId.value = value;
  },
});

function resetToAuto() {
  savedAutoTemplateId.value = null;
  retainedSource.value = null;
  manualCategory.value = null;
  manualTemplateId.value = null;
}

/* ---------- 期款編輯列 ---------- */
const editRows = ref([]);
// 完全手動：比例／金額／房屋款／土地款各自輸入、互不連動（期款與裝修期款共用），隨戶別合約資料儲存
const manualMode = ref(false);
const correctionTargetKey = ref(null);
let restoringRows = false;   // 還原已存列時避免 rebuild 蓋掉
let rowsTemplateId = null;   // 目前 editRows 所依據的範本 id（rebuild/還原時記錄）

function rebuildRows() {
  if (restoringRows) return;
  editRows.value = buildRowsFromTemplate(activeTemplate.value, mainBase.value);
  correctionTargetKey.value = editRows.value.length ? editRows.value[editRows.value.length - 1].key : null;
  rowsTemplateId = activeTemplate.value?.id || null;
}

// watcher 為非同步（pre-flush），若在 restoreDocData 還原已存列之後才觸發，會把還原結果蓋掉；
// 因此只在「範本 id 真正改變」時重建（範本清單重新載入、同 id 不同物件時不重建）
watch(rowsSourceId, (id) => {
  if (manualMode.value || id === rowsTemplateId) return;
  rebuildRows();
});

/* ---------- 裝修期款（配套戶：配套期款範本，基準 = 配套價格） ---------- */
const decoManualTemplateId = ref(null);
const decoEditRows = ref([]);
const decoCorrectionTargetKey = ref(null);
let restoringDecoRows = false;
let decoRowsTemplateId = null;

const decoTemplates = computed(() => templates.value.filter(t => t.paymentCategory === '配套期款'));

const decoSavedAutoTemplateId = ref(null);
const decoAutoTemplate = computed(() => {
  const list = decoTemplates.value;
  if (!list.length) return null;
  // 範本適用區間以「配套總價」比對（同付款表配套頁邏輯 PaymentSchedulePreviewDialog:777）
  const cond = templateCondition(mainBase.value);
  // 保留舊存檔曾採用的第一筆配套範本。新合約只自動套用符合條件的範本。
  const saved = list.find(t => t.id === decoSavedAutoTemplateId.value);
  if (saved && (isTemplateMatched(saved, cond) || saved === list[0])) return saved;
  return selectCategoryTemplate(list, '配套期款', cond);
});

const decoActiveTemplate = computed(() => {
  if (decoRetainedSource.value) return null;
  if (decoManualTemplateId.value) return decoTemplates.value.find(t => t.id === decoManualTemplateId.value) || null;
  return decoAutoTemplate.value;
});

const decoIsAutoSelected = computed(() => !decoManualTemplateId.value && !decoRetainedSource.value);
const decoRowsSourceId = computed(() => decoRetainedSource.value?.id || decoActiveTemplate.value?.id || null);

const decoTemplateOptions = computed(() =>
  [...decoTemplates.value].sort(compareBuyerSpecificity).map(t => ({ id: t.id, templateName: t.templateName, subtitle: templateSubtitle(t) })));

const decoTemplateIdModel = computed({
  get: () => decoManualTemplateId.value || decoActiveTemplate.value?.id || null,
  set: (value) => {
    decoRetainedSource.value = null;
    decoManualTemplateId.value = value;
  },
});

const decoAutoConditionText = computed(() => {
  const c = unitCtx.value;
  const buyerType = c.isFirstTimeBuyer ? '首購' : '非首購';
  return `配套期款／${c.propertyType || '住家'}／${buyerType}／基準 ${formatNumber(mainBase.value)} 萬`;
});

function decoResetToAuto() {
  decoSavedAutoTemplateId.value = null;
  decoRetainedSource.value = null;
  decoManualTemplateId.value = null;
}

function rebuildDecoRows() {
  if (restoringDecoRows) return;
  // 配套期款範本的公式參照「配套金額」變數（同付款表配套頁 PaymentSchedulePreviewDialog:856）
  decoEditRows.value = buildRowsFromTemplate(decoActiveTemplate.value, decorationBase.value, '配套金額');
  decoCorrectionTargetKey.value = decoEditRows.value.length ? decoEditRows.value[decoEditRows.value.length - 1].key : null;
  decoRowsTemplateId = decoActiveTemplate.value?.id || null;
}

watch(decoRowsSourceId, (id) => {
  if (manualMode.value || id === decoRowsTemplateId) return;   // 同上：避免非同步 watcher 蓋掉已還原的列
  rebuildDecoRows();
});

function decoRecalcAmountFromPercent(row) {
  if (manualMode.value) return;
  const base = decorationBase.value;
  const percent = Number(row.percent) || 0;
  const target = Math.round(percent / 100 * base);
  if (row.type === 'group') {
    const children = row.children || [];
    if (!children.length) return;
    const currentSum = groupAmount(row);
    let allocated = 0;
    children.forEach((child, idx) => {
      if (idx === children.length - 1) {
        child.amount = target - allocated;
      } else {
        const weight = currentSum > 0 ? (Math.round(Number(child.amount)) || 0) / currentSum : 1 / children.length;
        const val = Math.round(target * weight);
        child.amount = val;
        allocated += val;
      }
    });
  } else {
    row.amount = target;
  }
}

function decoRecalcPercentFromAmount(row) {
  if (manualMode.value) return;
  const base = decorationBase.value;
  const sum = row.type === 'group' ? groupAmount(row) : (Math.round(Number(row.amount)) || 0);
  row.percent = base > 0 ? Math.round(sum / base * 10000) / 100 : 0;
}

// 配套頁僅驗證金額合計（同付款表配套模式，不檢查比例）
const decoAmountSum = computed(() => rowsAmountSum(decoEditRows.value));
const decoAmountOk = computed(() => decoAmountSum.value === decorationBase.value);

const decoCorrectionOptions = computed(() => decoEditRows.value.map(r => ({ key: r.key, label: r.name })));

function applyDecoCorrection() {
  const row = decoEditRows.value.find(r => r.key === decoCorrectionTargetKey.value);
  if (!row) return;
  const diff = decorationBase.value - decoAmountSum.value;
  if (!correctRowDiff(row, decoEditRows.value, decoActiveTemplate.value, decorationBase.value, '配套金額', diff)) return;
  decoRecalcPercentFromAmount(row);
}

/* ---------- 雙向連動 / 驗證（單頁版，同付款表邏輯） ---------- */
function groupAmount(row) {
  return (row.children || []).reduce((s, c) => s + (Math.round(Number(c.amount)) || 0), 0);
}

function rowsAmountSum(rows) {
  return rows.reduce((s, r) => s + (r.type === 'group' ? groupAmount(r) : (Math.round(Number(r.amount)) || 0)), 0);
}

// 依權重分配總額（最大餘數法）：各期先取無條件捨去的比例金額，剩餘的萬依小數大小逐一補上
// （同小數時比例大者優先、再由後往前）；total ≥ 0 時不會出現負數。權重全為 0 時平均分配。
function distributeByWeight(children, total, weights) {
  const w = weights.map(v => Math.max(Number(v) || 0, 0));
  const ws = w.some(v => v > 0) ? w : w.map(() => 1);
  const wsum = ws.reduce((s, v) => s + v, 0);
  const exact = ws.map(v => total * v / wsum);
  const amounts = exact.map(Math.floor);
  const left = total - amounts.reduce((s, v) => s + v, 0);
  const order = exact.map((_, i) => i)
    .sort((a, b) => (exact[b] - amounts[b]) - (exact[a] - amounts[a]) || ws[b] - ws[a] || b - a);
  for (let n = 0; n < left; n++) amounts[order[n % order.length]] += 1;
  children.forEach((c, i) => { c.amount = amounts[i]; });
}

// 差額歸入母項：母項總額 = 目前合計 + 差額，子項依範本公式重算（尾數落點依範本），其他期別不動。
// 公式重算後仍有差額（範本餘額項不在此母項）或出現負數時，改依範本各子項比例分配母項總額。
// 回傳 false = 母項總額會小於 0，無法補正。
function correctGroupByTemplate(row, rows, template, base, baseVariable, diff) {
  const children = row.children || [];
  const target = groupAmount(row) + diff;
  if (!children.length || target < 0) return false;
  const fixed = {};
  rows.forEach(r => {
    if (r === row) return;
    if (r.type === 'group') {
      fixed[r.key] = groupAmount(r);
      (r.children || []).forEach(c => { fixed[c.key] = Math.round(Number(c.amount)) || 0; });
    } else {
      fixed[r.key] = Math.round(Number(r.amount)) || 0;
    }
  });
  const values = recalcGroupChildren(template?.items, row.key, target, fixed, base, baseVariable);
  const byFormula = children.map(c => values[c.key]);
  if (byFormula.every(v => Number.isFinite(v) && v >= 0) && byFormula.reduce((s, v) => s + v, 0) === target) {
    children.forEach((c, i) => { c.amount = byFormula[i]; });
    return true;
  }
  // 範本比例：以範本原始計算結果為權重；找不到範本時用目前金額
  const templateValues = {};
  Object.values(template?.items ? runNewCalculationEngine(template.items, base, baseVariable) : {})
    .forEach(r => { templateValues[r.id] = r.value; });
  distributeByWeight(children, target,
    children.map(c => templateValues[c.key] ?? (Math.round(Number(c.amount)) || 0)));
  return true;
}

// 差額歸入單一期別或母項；任一期會出現負數時不補正並提示
function correctRowDiff(row, rows, template, base, baseVariable, diff) {
  if (row.type === 'group') {
    if (correctGroupByTemplate(row, rows, template, base, baseVariable, diff)) return true;
  } else {
    const next = (Math.round(Number(row.amount)) || 0) + diff;
    if (next >= 0) { row.amount = next; return true; }
  }
  toast.warning(`差額歸入「${row.name}」會出現負數，請改選其他期別。`);
  return false;
}

function recalcAmountFromPercent(row) {
  if (manualMode.value) return;
  const base = mainBase.value;
  const percent = Number(row.percent) || 0;
  const target = Math.round(percent / 100 * base);
  if (row.type === 'group') {
    const children = row.children || [];
    if (!children.length) return;
    const currentSum = groupAmount(row);
    let allocated = 0;
    children.forEach((child, idx) => {
      if (idx === children.length - 1) {
        child.amount = target - allocated;
      } else {
        const weight = currentSum > 0 ? (Math.round(Number(child.amount)) || 0) / currentSum : 1 / children.length;
        const val = Math.round(target * weight);
        child.amount = val;
        allocated += val;
      }
    });
  } else {
    row.amount = target;
  }
}

function recalcPercentFromAmount(row) {
  if (manualMode.value) return;
  const base = mainBase.value;
  const sum = row.type === 'group' ? groupAmount(row) : (Math.round(Number(row.amount)) || 0);
  row.percent = base > 0 ? Math.round(sum / base * 10000) / 100 : 0;
}

const percentSum = computed(() => editRows.value.reduce((s, r) => s + (Number(r.percent) || 0), 0));
const percentSumText = computed(() => (Math.round(percentSum.value * 100) / 100).toString());
const percentExact = computed(() => Math.abs(percentSum.value - 100) <= 0.01);
const amountSum = computed(() => rowsAmountSum(editRows.value));
const amountOk = computed(() => amountSum.value === mainBase.value);
// 比例僅供顯示：金額合計正確時，手動調整造成的些微比例誤差（±1% 內）不擋下載
const PERCENT_TOLERANCE = 1;
const percentOk = computed(() => percentExact.value
  || (amountOk.value && Math.abs(percentSum.value - 100) <= PERCENT_TOLERANCE));

const correctionOptions = computed(() => editRows.value.map(r => ({ key: r.key, label: r.name })));

function applyCorrection() {
  const row = editRows.value.find(r => r.key === correctionTargetKey.value);
  if (!row) return;
  const diff = mainBase.value - amountSum.value;
  if (!correctRowDiff(row, editRows.value, activeTemplate.value, mainBase.value, '總價', diff)) return;
  recalcPercentFromAmount(row);
  const pDiff = Math.round((100 - percentSum.value) * 100) / 100;
  if (Math.abs(pDiff) > 0.01 && Number(row.percent) + pDiff >= 0) {
    row.percent = Math.round((Number(row.percent) + pDiff) * 100) / 100;
  }
}

/* ---------- 價款 / 拆分模型 ---------- */
const priceModel = computed(() => buildPriceModel(
  props.unitData || {},
  projectStore.getProjectById(props.projectId)?.priceFormulaSettings || null,
  config.value,
  { packageTypes: packageTypes.value },
));

const splitModel = computed(() => buildSplitModel(editRows.value, config.value, priceModel.value.fullContext,
  { manual: manualMode.value }));
const splitMismatchText = computed(() => splitModel.value.mismatchRows
  .map(r => (r.groupName ? `${r.groupName}－${r.name}` : r.name)).join('、'));

/* ---------- 期款房/土個別手動調整 ----------
 * 覆寫值存於葉列 row.landOverride（單期列或群組子項），隨 manualRows 一併儲存；
 * null = 依建案「期款拆分規則」公式計算。房屋款輸入亦換算成土地款覆寫（單一真值來源）。 */
const EMPTY_SPLIT = { houseAmount: 0, landAmount: 0, manualSplit: false };
const splitByKey = computed(() => {
  const map = {};
  for (const r of splitModel.value.rows) if (r.key != null) map[r.key] = r;
  return map;
});
function splitFor(leaf) {
  return splitByKey.value[leaf.key] || EMPTY_SPLIT;
}
function splitClass(leaf) {
  const s = splitFor(leaf);
  return { 'split-manual': !manualMode.value && s.manualSplit, 'split-error': !!s.splitMismatch };
}
function groupSplit(row) {
  return (row.children || []).reduce((acc, c) => {
    const s = splitFor(c);
    acc.house = Math.round((acc.house + (Number(s.houseAmount) || 0)) * 100) / 100;
    acc.land = Math.round((acc.land + (Number(s.landAmount) || 0)) * 100) / 100;
    return acc;
  }, { house: 0, land: 0 });
}
function readInputNumber(evt) {
  const raw = evt && evt.target ? evt.target.value : evt;
  if (raw === '' || raw === null || raw === undefined) return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}
function setLeafLandAmount(leaf, evt) {
  const land = normalizeLandOverride(readInputNumber(evt));
  leaf.landOverride = manualMode.value ? (land ?? 0) : land;
}
function setLeafHouseAmount(leaf, evt) {
  const house = readInputNumber(evt);
  if (manualMode.value) { leaf.houseOverride = normalizeLandOverride(house) ?? 0; return; }
  if (house === null) { leaf.landOverride = null; return; }
  const amount = Math.round(Number(leaf.amount)) || 0;
  leaf.landOverride = normalizeLandOverride(amount - house);
}
function resetLeafSplit(leaf) {
  leaf.landOverride = null;
}
function resetAllSplits() {
  editRows.value.forEach(r => {
    if (r.type === 'group') (r.children || []).forEach(c => { c.landOverride = null; });
    else r.landOverride = null;
  });
}

// 土地差額一鍵補正：差額歸入指定葉列（預設銀行貸款期，其次最後一期）
const landCorrectionTargetKey = ref(null);
const leafOptions = computed(() => {
  const list = [];
  editRows.value.forEach(r => {
    if (r.type === 'group') (r.children || []).forEach(c => list.push({ key: c.key, label: r.name + '－' + c.name, name: c.name }));
    else list.push({ key: r.key, label: r.name, name: r.name });
  });
  return list;
});
const landCorrectionOptions = computed(() => leafOptions.value.map(o => ({ key: o.key, label: o.label })));
watch(leafOptions, (opts) => {
  if (opts.some(o => o.key === landCorrectionTargetKey.value)) return;
  const loan = opts.find(o => String(o.name).includes('銀行貸款')) || opts.find(o => String(o.name).includes('貸款'));
  landCorrectionTargetKey.value = (loan || opts[opts.length - 1])?.key ?? null;
}, { immediate: true });
function findLeafByKey(key) {
  for (const r of editRows.value) {
    if (r.type === 'group') {
      const c = (r.children || []).find(x => x.key === key);
      if (c) return c;
    } else if (r.key === key) return r;
  }
  return null;
}
function applyLandCorrection() {
  const leaf = findLeafByKey(landCorrectionTargetKey.value);
  if (!leaf) return;
  const current = Number(splitFor(leaf).landAmount) || 0;
  const land = normalizeLandOverride(current + splitModel.value.landDiff);
  // 土地款不可為負、也不可超過該期金額（房屋款會變負）
  if (land < 0 || land > (Math.round(Number(leaf.amount)) || 0)) {
    toast.warning(`土地差額歸入「${leaf.name}」會出現負數，請改選其他期別。`);
    return;
  }
  leaf.landOverride = land;
}

/* ---------- 完全手動切換 ---------- */
function toggleManualMode(on) {
  if (on) {
    // 以目前的房屋款／土地款（含公式拆分結果）為起始值
    const byKey = splitByKey.value;
    const snapshot = leaf => {
      const s = byKey[leaf.key] || EMPTY_SPLIT;
      leaf.landOverride = normalizeLandOverride(s.landAmount) ?? 0;
      leaf.houseOverride = normalizeLandOverride(s.houseAmount) ?? 0;
    };
    editRows.value.forEach(r => {
      if (r.type === 'group') (r.children || []).forEach(snapshot);
      else snapshot(r);
    });
    manualMode.value = true;
    return;
  }
  if (!window.confirm('切回自動將捨棄手動輸入的期款數字，依範本重新計算，確認？')) return;
  manualMode.value = false;
  retainedSource.value = null;
  decoRetainedSource.value = null;
  rebuildRows();
  rebuildDecoRows();
}

/* ---------- 合約附圖 ---------- */
// 附圖預設方向：合約分戶圖多為橫式掃描，預設順時針轉 90°（用戶可於預覽逐檔調整）
const DEFAULT_ATTACHMENT_ROTATION = 90;
const attachmentsLoading = ref(false);
const attachmentsLoaded = ref(false);
const attachmentFiles = ref([]);

const attachmentSourceUrl = computed(() => {
  const field = attachmentsPage.value?.options?.sourceField || 'contractDrawingFolderUrl';
  return (props.unitData?.[field] || '').trim();
});

function isPdfFile(f) {
  return (f.mimeType || '').includes('pdf') || /\.pdf$/i.test(f.name || '');
}

function isImageFile(f) {
  return (f.mimeType || '').startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(f.name || '');
}

function extractDriveFileId(url) {
  const m1 = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (m1) return m1[1];
  const m2 = url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m2) return m2[1];
  return null;
}

function extractDriveFolderId(url) {
  const m = url.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : null;
}

async function loadAttachmentFiles() {
  const url = attachmentSourceUrl.value;
  if (!url) return;
  attachmentsLoading.value = true;
  try {
    // 連結可能是 /folders/、/d/、open?id= 等格式；ID 是資料夾或檔案交由後端判別（resolveId）
    const driveId = extractDriveFolderId(url) || extractDriveFileId(url);
    if (driveId) {
      const result = await driveProxyList({ folderId: driveId, resolveId: true });
      const files = (result?.files || result?.data?.files || [])
        .filter(f => !f.isFolder)
        .filter(f => isPdfFile(f) || isImageFile(f));
      attachmentFiles.value = files.map(f => ({
        id: f.id, name: f.name, mimeType: f.mimeType || '', thumbnail: f.thumbnail || null,
      }));
      if (!files.length) {
        toast.warning('合約附圖來源沒有可用的 PDF/圖檔');
      }
    } else {
      toast.warning('無法解析合約附圖連結（非 Google Drive 資料夾/檔案連結）');
      attachmentFiles.value = [];
    }
    attachmentsLoaded.value = true;
    // 清掉已不存在的勾選（例如先前誤存的資料夾 ID、或已被移除的檔案）
    const validIds = new Set(attachmentFiles.value.map(f => f.id));
    state.attachmentSelection = state.attachmentSelection.filter(a => validIds.has(a.fileId));
    // 沒有既存勾選時，預設全選
    if (!state.attachmentSelection.length && attachmentFiles.value.length) {
      state.attachmentSelection = attachmentFiles.value.map(f =>
        ({ fileId: f.id, fileName: f.name, pageRange: null, rotation: DEFAULT_ATTACHMENT_ROTATION }));
    }
  } catch (e) {
    console.error('載入合約附圖清單失敗:', e);
    toast.error(`載入合約附圖清單失敗：${e.message}`);
  } finally {
    attachmentsLoading.value = false;
  }
}

function isAttachmentSelected(fileId) {
  return state.attachmentSelection.some(a => a.fileId === fileId);
}
function toggleAttachment(f, on) {
  const i = state.attachmentSelection.findIndex(a => a.fileId === f.id);
  if (on && i < 0) state.attachmentSelection.push({ fileId: f.id, fileName: f.name, pageRange: null, rotation: DEFAULT_ATTACHMENT_ROTATION });
  if (!on && i >= 0) state.attachmentSelection.splice(i, 1);
}
function attachmentPageRange(fileId) {
  return state.attachmentSelection.find(a => a.fileId === fileId)?.pageRange || '';
}
function setAttachmentPageRange(fileId, val) {
  const a = state.attachmentSelection.find(x => x.fileId === fileId);
  if (a) a.pageRange = (val || '').trim() || null;
}
// 預覽旋轉附圖（dir: 1 順時針 / -1 逆時針）；匯出 PDF 依此方向嵌入
function rotateAttachment(fileId, dir = 1) {
  const a = state.attachmentSelection.find(x => x.fileId === fileId);
  if (!a) return;
  a.rotation = ((((Number(a.rotation) || 0) + dir * 90) % 360) + 360) % 360;
}

/* ---------- 圖面（範本上傳的圖；每戶逐張勾選，預設照範本） ---------- */
function drawingItems(page) {
  return resolveDrawingItems(page, state.drawingOverrides[page.id]);
}
// 左欄卡片：已啟用且範本有圖的圖面頁
const drawingCards = computed(() => localPages.value
  .filter(p => p.type === 'contractDrawings' && p.enabled && !pageDisabled(p))
  .map((p) => {
    const items = drawingItems(p);
    return { page: p, items, selectedCount: items.filter(i => i.selected).length };
  }));

function setDrawing(page, imageId, patch) {
  const next = patchDrawingOverride(page, state.drawingOverrides[page.id], imageId, patch);
  if (Object.keys(next).length) state.drawingOverrides[page.id] = next;
  else delete state.drawingOverrides[page.id];
}
function setAllDrawings(page, on) {
  drawingItems(page).forEach(it => setDrawing(page, it.id, { selected: on }));
}
function rotateDrawing(page, imageId, dir = 1) {
  const it = drawingItems(page).find(x => x.id === imageId);
  if (it) setDrawing(page, imageId, { rotation: (((it.rotation + dir * 90) % 360) + 360) % 360 });
}
const drawingViewer = reactive({ show: false, items: [], index: 0 });
function openDrawingViewer(items, index) {
  drawingViewer.items = toDrawingViewerItems(items);
  drawingViewer.index = index;
  drawingViewer.show = true;
}
function drawingThumbStyle(it) {
  return it.rotation ? { transform: `rotate(${it.rotation}deg)` } : null;
}

// 配套款銀行組僅配套合約戶別適用（一般戶即使帳戶欄位有值也不匯出）
function applicableBankSets() {
  return (config.value?.bankSets || [])
    .filter(s => s.source !== 'unit-package' || isPackageContract.value);
}

// 該帳戶頁解析後無任何可顯示的銀行組（如：僅勾配套款組但本戶非配套合約 / 戶別帳戶欄位空白）
function bankPageEmpty(page) {
  const all = resolveBankSets(applicableBankSets(), props.unitData || {});
  const ids = page.options?.bankSetIds || [];
  const sets = ids.length ? all.filter(s => ids.includes(s.id)) : all;
  return sets.length === 0;
}

// 帳戶頁停用是否因「僅剩配套款組被排除」（提示文案用）
function bankPageOnlyPackage(page) {
  const ids = page.options?.bankSetIds || [];
  const chosen = ids.length
    ? (config.value?.bankSets || []).filter(s => ids.includes(s.id))
    : (config.value?.bankSets || []);
  return chosen.length > 0 && chosen.every(s => s.source === 'unit-package') && !isPackageContract.value;
}

function pageDisabled(page) {
  if (page.type === 'contractAttachments' && !attachmentSourceUrl.value) return true;
  if (page.type === 'contractDrawings' && !(page.options?.images || []).length) return true;
  if (isPackageOnlyPageType(page.type) && !isPackageContract.value) return true;
  if (isPackagePaymentDetail(page) && !isPackageContract.value) return true;
  if (page.type === 'bankAccounts' && config.value && bankPageEmpty(page)) return true;
  return false;
}

function pageDisabledReason(page) {
  if (page.type === 'contractAttachments' && !attachmentSourceUrl.value) return '無合約圖檔可匯出';
  if (page.type === 'contractDrawings' && !(page.options?.images || []).length) return '範本尚未上傳圖面';
  if (isPackageOnlyPageType(page.type) && !isPackageContract.value) return '本頁僅適用配套合約戶別（如：毛胚合約）';
  if (isPackagePaymentDetail(page) && !isPackageContract.value) return '本頁（配套款版）僅適用配套合約戶別（如：毛胚合約）';
  if (page.type === 'bankAccounts' && config.value && bankPageEmpty(page)) {
    return bankPageOnlyPackage(page)
      ? '本頁銀行組僅含配套款，僅適用配套合約戶別（如：毛胚合約）'
      : '無可顯示的繳款帳戶資料';
  }
  return '';
}

/* ---------- 簽約日期 ---------- */
const signDateText = computed(() => {
  if (state.signDate) {
    const d = new Date(`${state.signDate}T00:00:00`);
    if (!isNaN(d.getTime())) return formatInTimeZone(d, 'Asia/Taipei', 'yyyy年M月d日');
  }
  if (unitCtx.value.contractDate) {
    return formatInTimeZone(unitCtx.value.contractDate, 'Asia/Taipei', 'yyyy年M月d日');
  }
  return '';
});

/* ---------- 預覽 ---------- */
// 96dpi 紙張像素
const PAPER_PX = { A4: [794, 1123], A3: [1123, 1587], B4: [972, 1375], Letter: [816, 1056] };

function pageDims(page) {
  const [w, h] = PAPER_PX[page.paper?.size] || PAPER_PX.A4;
  const landscape = page.paper?.orientation === 'landscape';
  return { w: landscape ? h : w, h: landscape ? w : h };
}

// 預覽紙張尺寸：附圖旋轉 90°／270° 時紙張跟著轉（寬高互換），與匯出 PDF 以頁面 /Rotate 轉向一致
function previewDims(pv) {
  let dims = pageDims(pv.page);
  const file = pv.data?.file;
  // 圖面：紙張方向跟著圖（與匯出一致），不看頁面的方向設定
  if (pv.page.type === 'contractDrawings' && file?.width && file?.height) {
    const [short, long] = [Math.min(dims.w, dims.h), Math.max(dims.w, dims.h)];
    dims = file.width > file.height ? { w: long, h: short } : { w: short, h: long };
  }
  const rotation = Number(pv.data?.file?.rotation) || 0;
  const quarter = isFilePageType(pv.page.type) && ((rotation % 180) + 180) % 180 === 90;
  return quarter ? { w: dims.h, h: dims.w } : dims;
}

function paperStyle(pv) {
  const { w, h } = previewDims(pv);
  return {
    width: `${w}px`,
    minHeight: `${h}px`,
  };
}

// 逐頁縮放：依該頁紙張寬度計算（橫向頁不會爆版）
function sheetZoomStyle(pv) {
  const { w } = previewDims(pv);
  const available = isMobile.value
    ? Math.max(300, (windowWidth.value || 375) - 24)
    : 800;   // 桌機右欄可視寬度概估
  return { zoom: Math.min(1, available / w) };
}

// 附圖滿版預覽的內容高度（紙張高 - 上下 padding）；
// 同時輸出內容寬高 CSS 變數，供旋轉 90/270 時圖片寬高互換的縮放限制
function attInnerStyle(pv) {
  const { w, h } = previewDims(pv);
  const stageH = h - 56 - 24;   // 再扣預覽底部檔名列高度
  return {
    height: `${h - 56}px`,
    '--att-stage-w': `${w - 64}px`,
    '--att-stage-h': `${stageH}px`,
  };
}

// 頁面字體 → 預覽 CSS 變數（各 Preview 元件以 var(--doc-font, 預設) 套用）
const DOC_FONT_STACKS = {
  ming: "'Noto Serif TC', 'PMingLiU', 'MingLiU', serif",
  hei: "'Noto Sans TC', 'Microsoft JhengHei', sans-serif",
  kai: "'DFKai-SB', '標楷體', 'BiauKai', 'TW-Kai', 'KaiTi', serif",
};
function sheetFontStyle(page) {
  const stack = DOC_FONT_STACKS[page.font];
  return stack ? { '--doc-font': stack } : {};
}

const builderState = computed(() => ({
  projectName: props.projectName,
  signDateText: signDateText.value,
  freeFieldValues: state.freeFieldValues,
  signFieldValues: state.signFieldValues,
  selectedClauseIds: state.selectedClauseIds,
  clauseLibrary: effectiveClauseLibrary.value,
  configPriceFormulas: config.value?.priceFormulas || [],
  breakdownRemark: state.breakdownRemark,
  decorationRemark: state.decorationRemark,
  contractNotes: state.contractNotes,
  qrUrl: state.qrUrl,
}));

function buildPageData(page) {
  const ctx = unitCtx.value;
  if (page.type === 'breakdown') {
    return buildBreakdownPageData(page, ctx, priceModel.value, splitModel.value, editRows.value, builderState.value);
  }
  if (page.type === 'paymentDetail') {
    return buildPaymentDetailPageData(page, ctx, splitModel.value, editRows.value, builderState.value, decoEditRows.value);
  }
  if (page.type === 'bankAccounts') {
    return buildBankAccountsPageData(page, ctx, config.value, builderState.value, props.unitData);
  }
  if (page.type === 'contractNotes') {
    return buildContractNotesPageData(page, builderState.value);
  }
  if (page.type === 'decorationBreakdown') {
    return buildDecorationBreakdownPageData(page, ctx, decoEditRows.value, builderState.value);
  }
  if (page.type === 'decorationPaymentDetail') {
    return buildDecorationPaymentDetailPageData(page, ctx, decoEditRows.value, builderState.value);
  }
  if (page.type === 'contractNumberTable') {
    return buildContractNumberTablePageData(page, ctx, priceModel.value, splitModel.value, props.unitData);
  }
  if (page.type === 'contractNumberTableCombined') {
    return buildContractNumberTableCombinedPageData(page, ctx, priceModel.value, splitModel.value, props.unitData);
  }
  if (page.type === 'contractAttachments') {
    return {
      sourceUrl: attachmentSourceUrl.value,
      files: attachmentFiles.value,
      selection: state.attachmentSelection,
    };
  }
  if (page.type === 'contractDrawings') {
    return {
      selection: drawingItems(page).filter(it => it.selected).map(it => ({
        fileId: it.id, fileName: it.name, path: it.path, kind: it.kind,
        // 頁碼在檔案裡一頁都沒有時整份帶入，不讓勾選的圖從合約裡消失
        pageRange: it.pageRangeInvalid ? null : it.pageRange, rotation: it.rotation,
      })),
    };
  }
  return {};
}

/** Drive 縮圖放大（=s220 → =s1200），供附圖滿版預覽 */
function largeThumb(url) {
  if (!url) return null;
  return url.replace(/=s\d+(-c)?$/, '=s1200');
}

const previewPages = computed(() => {
  if (!config.value) return [];
  const out = [];
  localPages.value
    .filter(p => p.enabled && !pageDisabled(p))
    .forEach((p, idx) => {
      if (p.type === 'contractAttachments') {
        // 合約附圖：每個勾選檔案獨立一張紙、滿版呈現
        const sel = state.attachmentSelection;
        if (!sel.length) {
          out.push({ page: p, data: { empty: true }, renderKey: `${p.id}_${idx}_empty` });
        } else {
          sel.forEach((a, i) => {
            const f = attachmentFiles.value.find(x => x.id === a.fileId);
            out.push({
              page: p,
              data: {
                file: {
                  fileId: a.fileId,
                  name: a.fileName || f?.name || '',
                  pageRange: a.pageRange || null,
                  rotation: Number(a.rotation) || 0,
                  mimeType: f?.mimeType || '',
                  thumbnail: largeThumb(f?.thumbnail),
                },
                index: i + 1,
                total: sel.length,
              },
              renderKey: `${p.id}_${idx}_att${a.fileId}`,
            });
          });
        }
      } else if (p.type === 'contractDrawings') {
        // 圖面：每張勾選的圖獨立一張紙
        const sel = drawingItems(p).filter(it => it.selected);
        if (!sel.length) {
          out.push({ page: p, data: { empty: true }, renderKey: `${p.id}_${idx}_empty` });
        } else {
          sel.forEach((it, i) => {
            out.push({
              page: p,
              data: {
                file: {
                  fileId: it.id,
                  name: it.name,
                  pageRange: it.pageRangeInvalid ? null : it.pageRange,
                  rotation: it.rotation,
                  mimeType: it.kind === 'pdf' ? 'application/pdf' : 'image/jpeg',
                  thumbnail: it.previewUrl || null,
                  width: it.width,
                  height: it.height,
                },
                index: i + 1,
                total: sel.length,
              },
              renderKey: `${p.id}_${idx}_dw${it.id}`,
            });
          });
        }
      } else {
        out.push({ page: p, data: buildPageData(p), renderKey: `${p.id}_${idx}` });
      }
    });
  return out;
});

const exportablePages = computed(() => localPages.value.filter(p => p.enabled && !pageDisabled(p)));

/* ---------- 左欄輸入區塊對齊右側預覽頁（桌機雙欄） ----------
 * 每個區塊下移到與對應預覽頁頂端同高；依預覽頁順序排列（flex order），
 * 上一個區塊比對應頁長時不重疊、順延。手機／窄螢幕（單欄）不套用。 */
const editorStackRef = ref(null);
const previewWrapperRef = ref(null);
const cardAlign = ref({});   // key → { order, mt }
const ALIGN_GAP = 16;        // 與卡片 mb-4 相同
const ALIGN_TARGETS = {
  installment: p => ['breakdown', 'contractNumberTable', 'contractNumberTableCombined'].includes(p.type)
    || (p.type === 'paymentDetail' && !isPackagePaymentDetail(p)),
  decoration: p => p.type === 'decorationBreakdown' || p.type === 'decorationPaymentDetail' || isPackagePaymentDetail(p),
  breakdownFields: p => p.type === 'breakdown',
  bank: p => p.type === 'bankAccounts',
  notes: p => p.type === 'contractNotes',
  attachments: p => p.type === 'contractAttachments',
};

function cardAlignStyle(key) {
  const a = cardAlign.value[key];
  return a ? { order: a.order, marginTop: `${a.mt}px` } : null;
}

function alignEditorCards() {
  const stack = editorStackRef.value;
  const wrapper = previewWrapperRef.value;
  if (!stack || !wrapper || isMobile.value || !lgAndUp.value) {
    if (Object.keys(cardAlign.value).length) cardAlign.value = {};
    return;
  }
  const stackTop = stack.getBoundingClientRect().top;
  const sheetTops = new Map();
  wrapper.querySelectorAll('[data-pv-key]').forEach(el => {
    sheetTops.set(el.dataset.pvKey, el.getBoundingClientRect().top - stackTop);
  });
  // 有對應頁者依頁面位置排序；沒有對應頁（例如該頁無資料不預覽）者緊接在原本的前一個區塊之後
  let prevSortKey = -Infinity;
  const cards = [...stack.querySelectorAll(':scope > [data-align-key]')].map((el, idx) => {
    const key = el.dataset.alignKey;
    const match = key.startsWith('drawings:') ? (p => p.id === key.slice(9)) : ALIGN_TARGETS[key];
    const pv = previewPages.value.find(x => match?.(x.page));
    const top = pv ? sheetTops.get(pv.renderKey) : undefined;
    const target = Number.isFinite(top) ? top : null;
    prevSortKey = target ?? prevSortKey;
    return { key, el, idx, target, sortKey: prevSortKey };
  });
  cards.sort((a, b) => (a.sortKey - b.sortKey) || (a.idx - b.idx));
  const head = stack.querySelector(':scope > [data-align-head]');
  let y = head ? head.getBoundingClientRect().bottom - stackTop + ALIGN_GAP : 0;
  const next = {};
  cards.forEach((c, i) => {
    const mt = c.target == null ? 0 : Math.max(0, Math.round(c.target - y));
    next[c.key] = { order: i + 1, mt };
    y += mt + c.el.getBoundingClientRect().height + ALIGN_GAP;
  });
  if (JSON.stringify(next) !== JSON.stringify(cardAlign.value)) cardAlign.value = next;
}

let alignRaf = 0;
function scheduleAlign() {
  if (alignRaf) return;
  alignRaf = requestAnimationFrame(() => { alignRaf = 0; alignEditorCards(); });
}
// 左欄（卡片展開／內容變動）或右側預覽（頁面增減、附圖旋轉改變紙張高度）尺寸變動時重新對齊
let alignObserver = null;
watch([editorStackRef, previewWrapperRef], ([stack, wrapper]) => {
  alignObserver?.disconnect();
  if (!stack || !wrapper || typeof ResizeObserver === 'undefined') return;
  alignObserver = alignObserver || new ResizeObserver(scheduleAlign);
  alignObserver.observe(stack);
  alignObserver.observe(wrapper);
  scheduleAlign();
}, { flush: 'post' });
watch([previewPages, lgAndUp, isMobile], () => nextTick(scheduleAlign));
onBeforeUnmount(() => {
  alignObserver?.disconnect();
  if (alignRaf) cancelAnimationFrame(alignRaf);
  clearPrintFrame();
});

/* ---------- 驗證（可否下載） ---------- */
// 會辦單負數欄位檢查：面積/價款/付款明細不得為負（溢差價除外）；有異常時預覽標紅並禁止下載
// 簽約會辦單與裝修工程會辦單（配套戶）一併檢查，異常欄位合併列出
const breakdownNegatives = computed(() => {
  const found = [];
  const seen = new Set();
  previewPages.value.forEach(e => {
    const type = e.page?.type;
    if (type !== 'breakdown' && type !== 'decorationBreakdown') return;
    if (seen.has(type)) return;   // 同類型多份（重複份數）只檢查一次
    seen.add(type);
    found.push(...(type === 'breakdown'
      ? collectBreakdownNegatives(e.data)
      : collectDecorationBreakdownNegatives(e.data)));
  });
  return found;
});
const breakdownNegativeText = computed(() =>
  breakdownNegatives.value
    .map(f => `${f.label}（${f.value.toLocaleString('en-US', { maximumFractionDigits: 2 })}）`)
    .join('、'));

// 無法下載的原因清單（使用者可讀文字）：底部警示、下載攔截提示共用；空陣列 = 可下載
const downloadBlockers = computed(() => {
  const list = [];
  if (!config.value) return list;
  if (!exportablePages.value.length) list.push('沒有可匯出的頁面');
  if (breakdownNegatives.value.length) {
    list.push(`會辦單出現負數欄位（${breakdownNegatives.value.length} 項，請修正戶別資料：成交價 / 配套價格 / 車位 / 面積 / 房土比 / 期款金額）`);
  }
  if (needsInstallment.value) {
    if (mainBase.value <= 0) list.push('期款方式：總價基準為 0，無法計算期款');
    else if (!editRows.value.length) list.push('期款方式：尚未套用任何範本');
    else {
      if (!amountOk.value) {
        list.push(`期款方式：各期金額合計 ${formatNumber(amountSum.value)} 萬 ≠ ${mainBaseLabel.value} ${formatNumber(mainBase.value)} 萬（差 ${formatNumber(Math.abs(mainBase.value - amountSum.value))} 萬）`);
      }
      if (!percentOk.value) list.push(`期款方式：各期比例合計 ${percentSumText.value}% ≠ 100%`);
      if (!splitModel.value.landOk) {
        list.push(`期款方式：各期土地款合計 ${formatNumber(splitModel.value.landSum)} 萬 ≠ 土地價款 ${formatNumber(splitModel.value.landTarget)} 萬`);
      }
      if (splitModel.value.mismatchRows.length) {
        list.push(`期款方式：${splitMismatchText.value} 房屋款＋土地款 ≠ 該期金額`);
      }
    }
  }
  if (needsDecoration.value) {
    if (decorationBase.value <= 0) list.push('裝修期款：配套價格為 0，無法計算裝修期款');
    else if (!decoEditRows.value.length) list.push('裝修期款：尚未套用任何範本');
    else if (!decoAmountOk.value) {
      list.push(`裝修期款：各期金額合計 ${formatNumber(decoAmountSum.value)} 萬 ≠ 配套價格 ${formatNumber(decorationBase.value)} 萬（差 ${formatNumber(Math.abs(decorationBase.value - decoAmountSum.value))} 萬）`);
    }
  }
  return list;
});

const canDownload = computed(() => !!config.value && downloadBlockers.value.length === 0);

/* ---------- 開啟時載入 ---------- */
watch(() => props.show, (val) => { if (val) loadAll(); }, { immediate: true });

async function loadAll() {
  loading.value = true;
  mobileTab.value = 'edit';
  attachmentFiles.value = [];
  attachmentsLoaded.value = false;
  historyFiles.value = [];
  if (!props.dataOnly) loadHistoryFiles(); // 不阻塞開啟：載入該戶別歷史檔案，同時兼預熱產製函式（消除下載時的冷啟動）
  try {
    projectStore.setCurrentProject(props.projectId);
    // 同時抓該戶最新的 contractDocData：父層 unitData 是開啟戶別時的快照，
    // 若在同一次開啟中儲存後再重開，快照不會更新，故以 Firestore 最新值為準
    const [cfg, , freshDocData] = await Promise.all([
      fetchContractDocConfig(props.projectId),
      loadTemplates(),
      fetchContractDocData(householdDocId.value).catch(e => {
        console.warn("讀取戶別合約製作資料失敗，改用父層快照:", e);
        return undefined;
      }),
    ]);
    config.value = cfg;
    if (cfg) restoreDocData(cfg, freshDocData);
    // 有合約附圖頁且戶別有連結時，自動載入檔案清單（不阻塞開啟）
    if (!props.dataOnly && cfg && attachmentsPage.value && attachmentSourceUrl.value) {
      loadAttachmentFiles();
    }
  } catch (e) {
    console.error('載入合約製作設定失敗:', e);
    toast.error(`載入合約製作設定失敗：${e.message}`);
    config.value = null;
  } finally {
    loading.value = false;
  }
}

// 只取計算結果：載入中 ready 為 false；flush post＝等期款列依範本重建後才回報
if (props.dataOnly) {
  watch([loading, priceModel, splitModel], () => emit('models', {
    unitId: unitCtx.value.unitId, ready: !loading.value, priceModel: priceModel.value, splitModel: splitModel.value,
  }), { immediate: true, flush: 'post' });
}

/* ---------- 合約製作範本（內嵌編輯） ---------- */
const templateEditorDialog = ref(false);
const templateEditorRef = ref(null);
const templateSaved = ref(false);

async function closeTemplateEditor() {
  if (templateEditorRef.value?.hasUnsavedChanges?.()
    && !window.confirm('合約製作範本有未儲存的變更，確定關閉？')) return;
  templateEditorDialog.value = false;
  if (!templateSaved.value) return;
  templateSaved.value = false;
  await reloadConfigKeepEdits();
}

// 範本儲存後重新載入：保留本戶目前（含未儲存）的編輯內容，套用到新範本
async function reloadConfigKeepEdits() {
  if (!config.value) return loadAll();
  const snapshot = buildDocDataPayload();
  loading.value = true;
  try {
    const cfg = await fetchContractDocConfig(props.projectId);
    config.value = cfg;
    if (cfg) restoreDocData(cfg, snapshot);
    if (cfg && attachmentsPage.value && attachmentSourceUrl.value && !attachmentsLoaded.value) {
      loadAttachmentFiles();
    }
    toast.success('已套用最新合約製作範本');
  } catch (e) {
    console.error('重新載入合約製作範本失敗:', e);
    toast.error(`重新載入合約製作範本失敗：${e.message}`);
  } finally {
    loading.value = false;
  }
}

// 會辦單自由欄位自動帶入：贈品＝品項、介紹費＝介紹費合計（萬）、溢差價＝成交總價 − 合計底價（萬）；存檔已有值者不覆蓋
function autoFreeFieldValue(f) {
  const key = String(f?.key || '');
  const label = String(f?.label || '');
  const u = props.unitData || {};
  if (key === 'gift' || label.includes('贈品')) {
    return normalizeGifts(u.gifts).map(g => g.item).filter(Boolean).join('、');
  }
  if (key === 'referralFee' || label.includes('介紹費')) {
    const total = normalizeReferralFees(u.referralFees).reduce((s, r) => s + r.amount, 0);
    return total > 0 ? total / 10000 : '';
  }
  if (key === 'priceDiff' || label.includes('溢差')) {
    if (!(Number(u.price_transaction_house) > 0)) return '';
    const parkFloor = getUnitDealParkings(u.unitId, props.allData?.['車位'] || [], u.salesStatus_backend)
      .reduce((s, p) => s + (Number(p.price_floor) || 0), 0);
    const floorTotal = (Number(u.price_floor_house_total) || 0) + parkFloor;
    return Math.round((unitCtx.value.totalPrice - floorTotal) * 10000) / 10000;
  }
  return '';
}

function restoreDocData(cfg, freshDocData) {
  // freshDocData === undefined 代表讀取失敗 → 退回父層快照；null 代表該戶尚無資料
  const saved = (freshDocData !== undefined ? freshDocData : props.unitData?.contractDocData) || {};

  // 頁面（config + overrides）
  localPages.value = mergePagesWithOverrides(cfg.pages || [], saved.pageOverrides || {});

  // 拆款表欄位預設值
  const bd = (cfg.pages || []).find(p => p.type === 'breakdown');
  const freeDefaults = {};
  (bd?.options?.freeFields || []).forEach(f => {
    const auto = autoFreeFieldValue(f);
    freeDefaults[f.key] = auto !== '' ? auto : (f.default ?? '');
  });
  const signDefaults = {};
  (bd?.options?.signFields || []).filter(f => f.source !== 'salesperson')
    .forEach(f => { signDefaults[f.label] = f.default ?? ''; });

  state.signDate = saved.signDate || '';
  state.freeFieldValues = { ...freeDefaults, ...(saved.freeFieldValues || {}) };
  state.signFieldValues = { ...signDefaults, ...(saved.signFieldValues || {}) };
  state.clauseOverrides = { ...(saved.clauseOverrides || {}) };
  state.breakdownRemark = saved.breakdownRemark || '';
  state.decorationRemark = saved.decorationRemark || '';
  state.qrUrl = saved.qrUrl || '';
  // 舊存檔沒有 rotation 欄位 → 補預設 90°；明確存 0（用戶轉回原方向）則保留
  state.attachmentSelection = Array.isArray(saved.attachmentSelection)
    ? saved.attachmentSelection.map(a =>
      ({ ...a, rotation: a.rotation == null ? DEFAULT_ATTACHMENT_ROTATION : a.rotation }))
    : [];

  state.drawingOverrides = JSON.parse(JSON.stringify(saved.drawingOverrides || {}));

  // 磋商條款：有存檔用存檔，否則依條件自動預選
  state.selectedClauseIds = Array.isArray(saved.selectedClauseIds)
    ? saved.selectedClauseIds.filter(id => (cfg.clauseLibrary || []).some(c => c.id === id))
    : defaultSelectedClauseIds(cfg.clauseLibrary || [], unitCtx.value);

  // 合約加註
  if (Array.isArray(saved.contractNotes) && saved.contractNotes.length) {
    state.contractNotes = saved.contractNotes.map(n => ({ ...n }));
    state.notesEdited = saved.notesEdited !== false;
  } else {
    state.notesEdited = false;
    state.contractNotes = notesFromClauses();
  }

  // 期款範本手動覆蓋 + 手動調整列
  resetToAuto();
  savedAutoTemplateId.value = saved.manualRowsTemplateId || null;
  manualTemplateId.value = resolveSavedContractTemplateId(saved, templates.value, unitCtx.value.usePreferredPayment);
  retainedSource.value = retainedRowsSource(saved.manualRows, saved.manualRowsTemplateId, saved.paymentTemplateId);
  manualMode.value = saved.installmentManualMode === true
    && Array.isArray(saved.manualRows) && saved.manualRows.length > 0;
  rebuildRows();
  if (manualMode.value || retainedSource.value) {
    // 完全手動或原範本已停用：原樣還原（由下載檢核把關）
    restoringRows = true;
    editRows.value = saved.manualRows.map(r => ({ ...r, children: (r.children || []).map(c => ({ ...c })) }));
    rowsTemplateId = rowsSourceId.value;
    correctionTargetKey.value = editRows.value.at(-1)?.key ?? null;
    restoringRows = false;
    const savedBase = Number(saved.manualRowsBase ?? rowsAmountSum(saved.manualRows));
    if (savedBase !== mainBase.value) {
      toast.info(`期款總價基準已變更（${formatNumber(savedBase)} → ${formatNumber(mainBase.value)} 萬），請確認已存期款。`);
    }
  } else if (Array.isArray(saved.manualRows) && saved.manualRows.length
    && saved.manualRowsTemplateId === (activeTemplate.value?.id || null)) {
    // 結構相符才還原（名稱逐一比對）
    const currentNames = JSON.stringify(editRows.value.map(r => [r.name, (r.children || []).map(c => c.name)]));
    const savedNames = JSON.stringify(saved.manualRows.map(r => [r.name, (r.children || []).map(c => c.name)]));
    // 總價基準相符才還原：舊存檔無 manualRowsBase 時以各期合計推定
    // （如配套戶改用配套房屋總價前，以成交總價存下的期款）
    const savedBase = Number(saved.manualRowsBase ?? rowsAmountSum(saved.manualRows));
    if (currentNames === savedNames && savedBase !== mainBase.value) {
      toast.info(`期款總價基準已變更（${formatNumber(savedBase)} → ${formatNumber(mainBase.value)} 萬），已重新以範本計算。`);
    } else if (currentNames === savedNames) {
      restoringRows = true;
      editRows.value = saved.manualRows.map(r => ({ ...r, children: (r.children || []).map(c => ({ ...c })) }));
      correctionTargetKey.value = editRows.value.length ? editRows.value[editRows.value.length - 1].key : null;
      rowsTemplateId = activeTemplate.value?.id || null;
      restoringRows = false;
    } else {
      toast.info('期款範本結構已變更，已重新以範本計算（先前手動調整未套用）。');
    }
  }

  // 裝修期款範本手動覆蓋 + 手動調整列（配套戶）
  decoResetToAuto();
  decoSavedAutoTemplateId.value = saved.decorationManualRowsTemplateId || null;
  decoRetainedSource.value = retainedRowsSource(
    saved.decorationManualRows, saved.decorationManualRowsTemplateId, saved.decorationTemplateId,
  );
  if (saved.decorationTemplateId && decoTemplates.value.some(t => t.id === saved.decorationTemplateId)) {
    decoManualTemplateId.value = saved.decorationTemplateId;
  }
  rebuildDecoRows();
  if ((manualMode.value || decoRetainedSource.value) && Array.isArray(saved.decorationManualRows) && saved.decorationManualRows.length) {
    restoringDecoRows = true;
    decoEditRows.value = saved.decorationManualRows.map(r => ({ ...r, children: (r.children || []).map(c => ({ ...c })) }));
    decoRowsTemplateId = decoRowsSourceId.value;
    decoCorrectionTargetKey.value = decoEditRows.value.at(-1)?.key ?? null;
    restoringDecoRows = false;
  } else if (Array.isArray(saved.decorationManualRows) && saved.decorationManualRows.length
    && saved.decorationManualRowsTemplateId === (decoActiveTemplate.value?.id || null)) {
    const currentNames = JSON.stringify(decoEditRows.value.map(r => [r.name, (r.children || []).map(c => c.name)]));
    const savedNames = JSON.stringify(saved.decorationManualRows.map(r => [r.name, (r.children || []).map(c => c.name)]));
    const savedBase = Number(saved.decorationManualRowsBase ?? rowsAmountSum(saved.decorationManualRows));
    if (currentNames === savedNames && savedBase !== decorationBase.value) {
      if (isPackageContract.value) {
        toast.info(`配套價格已變更（${formatNumber(savedBase)} → ${formatNumber(decorationBase.value)} 萬），裝修期款已重新以範本計算。`);
      }
    } else if (currentNames === savedNames) {
      restoringDecoRows = true;
      decoEditRows.value = saved.decorationManualRows.map(r => ({ ...r, children: (r.children || []).map(c => ({ ...c })) }));
      decoCorrectionTargetKey.value = decoEditRows.value.length ? decoEditRows.value[decoEditRows.value.length - 1].key : null;
      decoRowsTemplateId = decoActiveTemplate.value?.id || null;
      restoringDecoRows = false;
    } else if (isPackageContract.value) {
      toast.info('裝修期款範本結構已變更，已重新以範本計算（先前手動調整未套用）。');
    }
  }
}

/* ---------- 儲存 ---------- */
function buildDocDataPayload() {
  return {
    signDate: state.signDate || null,
    freeFieldValues: { ...state.freeFieldValues },
    signFieldValues: { ...state.signFieldValues },
    selectedClauseIds: [...state.selectedClauseIds],
    clauseOverrides: { ...state.clauseOverrides },
    contractNotes: state.contractNotes.map(n => ({ ...n })),
    notesEdited: state.notesEdited,
    breakdownRemark: state.breakdownRemark || '',
    decorationRemark: state.decorationRemark || '',
    qrUrl: state.qrUrl || '',
    installmentManualMode: manualMode.value,
    paymentTemplateId: retainedSource.value?.manualId || manualTemplateId.value || null,
    manualRowsTemplateId: rowsSourceId.value,
    manualRowsBase: mainBase.value,
    manualRows: editRows.value.map(r => ({ ...r, children: (r.children || []).map(c => ({ ...c })) })),
    decorationTemplateId: decoRetainedSource.value?.manualId || decoManualTemplateId.value || null,
    decorationManualRowsTemplateId: decoRowsSourceId.value,
    decorationManualRowsBase: decorationBase.value,
    decorationManualRows: decoEditRows.value.map(r => ({ ...r, children: (r.children || []).map(c => ({ ...c })) })),
    pageOverrides: pagesToOverrides(localPages.value, config.value?.pages || []),
    attachmentSelection: state.attachmentSelection.map(a => ({ ...a })),
    drawingOverrides: pruneDrawingOverrides(state.drawingOverrides, config.value?.pages || []),
  };
}

async function saveDocData(silent = false) {
  saving.value = true;
  try {
    await updateContractDocData(householdDocId.value, buildDocDataPayload());
    if (!silent) toast.success('合約製作資料已儲存');
    return true;
  } catch (e) {
    console.error('儲存合約製作資料失敗:', e);
    toast.error(`儲存失敗：${e.message}`);
    return false;
  } finally {
    saving.value = false;
  }
}

/* ---------- 下載 ---------- */
const downloading = reactive({ pdf: false, excel: false });

/* ---------- 下載前選頁：PDF / EXCEL 皆先勾選頁面（預設全選）再合併下載 ---------- */
const pageExportDialog = ref(false);
const pageExportFormat = ref('pdf');
const pageExportSelection = ref([]);

// 該格式可下載的頁面（EXCEL 不含合約附圖／圖面頁，直接不列出）
const pageExportCandidates = computed(() => formatPages(pageExportFormat.value));

function formatPages(format) {
  return exportablePages.value.filter(p => !(format === 'excel' && isFilePageType(p.type)));
}

function openPageExportDialog(format) {
  pageExportFormat.value = format;
  pageExportSelection.value = formatPages(format).map(p => p.id);
  if (!pageExportSelection.value.length) {
    toast.warning(format === 'excel' ? '沒有可下載的頁面（EXCEL 不含附圖／圖面頁）' : '沒有可下載的頁面');
    return;
  }
  pageExportDialog.value = true;
}

function togglePageExport(id, val) {
  const has = pageExportSelection.value.includes(id);
  const next = val !== undefined ? val : !has;
  if (next && !has) pageExportSelection.value.push(id);
  else if (!next && has) pageExportSelection.value = pageExportSelection.value.filter(x => x !== id);
}

function toggleAllExportPages() {
  pageExportSelection.value = pageExportSelection.value.length === pageExportCandidates.value.length
    ? []
    : pageExportCandidates.value.map(p => p.id);
}

async function exportSelectedPages() {
  const format = pageExportFormat.value;
  const ids = pageExportCandidates.value.map(p => p.id).filter(id => pageExportSelection.value.includes(id));
  if (!ids.length) return;
  pageExportDialog.value = false;
  await download(format, ids);
}

function base64ToBlob(base64, mimeType) {
  const byteChars = atob(base64);
  const byteNumbers = new Array(byteChars.length);
  for (let i = 0; i < byteChars.length; i++) byteNumbers[i] = byteChars.charCodeAt(i);
  return new Blob([new Uint8Array(byteNumbers)], { type: mimeType });
}

/**
 * 產製合約文件（下載與列印共用）：回傳 { blob, fileName }；失敗或無可產製頁面時回傳 null（已提示）。
 * @param {string[]|null} onlyPageIds 只產製這些頁面（null＝該格式全部頁）
 * @param {{ attachmentFileId?: string }} [opts] 只含合約附圖中的這個檔案（列印單張附圖）
 */
async function produceDocument(format, onlyPageIds = null, { attachmentFileId = null } = {}) {
  // 數字異常／資料缺漏：明確提醒並拒絕產製（按鈕已 disabled，此為雙重保險）
  if (downloadBlockers.value.length) {
    const detail = breakdownNegatives.value.length ? `；負數欄位：${breakdownNegativeText.value}` : '';
    toast.error(`無法匯出，請先修正：${downloadBlockers.value.join('；')}${detail}`);
    return null;
  }
  if (!canDownload.value) return null;
  await saveDocData(true);

  // 附圖頁要匯出但清單尚未載入時，先載入並預設全選（避免靜默漏掉附圖）
  const includesAttachments = exportablePages.value
    .some(p => p.type === 'contractAttachments' && (!onlyPageIds || onlyPageIds.includes(p.id)));
  if (format === 'pdf' && includesAttachments && attachmentSourceUrl.value && !attachmentsLoaded.value) {
    await loadAttachmentFiles();
  }
  if (format === 'pdf' && includesAttachments && !state.attachmentSelection.length) {
    toast.warning('合約附圖尚未勾選任何檔案，本次匯出將不含附圖');
  }

  let qrDataUrl = null;
  if (state.qrUrl) {
    qrDataUrl = await QRCode.toDataURL(state.qrUrl, { width: 300, margin: 1, errorCorrectionLevel: 'M' });
  }

  const pageData = (p) => {
    if (p.type === 'bankAccounts') return { ...buildPageData(p), qrDataUrl };
    const data = buildPageData(p);
    if (isFilePageType(p.type) && attachmentFileId) {
      return { ...data, selection: data.selection.filter(a => a.fileId === attachmentFileId) };
    }
    return data;
  };
  const candidatePages = formatPages(format);
  const pagesPayload = candidatePages
    .filter(p => !onlyPageIds || onlyPageIds.includes(p.id))
    // 圖面頁一張都沒勾：這次不出這頁
    .filter(p => p.type !== 'contractDrawings' || drawingItems(p).some(it => it.selected))
    .map(p => ({
      id: p.id,
      type: p.type,
      title: p.title,
      paper: { size: p.paper?.size || 'A4', orientation: p.paper?.orientation || 'portrait' },
      repeatCount: p.repeatCount || 1,
      pageCopies: p.pageCopies || 1,
      font: p.font || null,
      data: pageData(p),
    }));

  if (!pagesPayload.length) {
    toast.warning('沒有可匯出的頁面（EXCEL 不含附圖／圖面頁；圖面需至少勾選一張）。');
    return null;
  }

  // 選頁檔名：單頁附頁名、多頁串接頁名（過長改「自選N頁」）；勾滿該格式全部頁視同完整匯出不附頁名
  let pageTitle = null;
  if (onlyPageIds && pagesPayload.length < candidatePages.length) {
    const titles = pagesPayload.map(p => p.title).filter(Boolean);
    const joined = titles.join('+');
    pageTitle = titles.length <= 1 ? (titles[0] || null)
      : (joined.length <= 30 ? joined : `自選${titles.length}頁`);
  }

  const payload = {
    projectId: props.projectId,
    format,
    fileNameParts: {
      projectName: props.projectName,
      unitId: unitCtx.value.unitId,
      salesperson: unitCtx.value.salespersonText,
      pageTitle,
    },
    pages: pagesPayload,
  };

  const result = await generateContractDocument(payload);
  if (result.status !== 'success' || !(result.url || result.base64)) {
    throw new Error(result.message || '後端發生未知錯誤');
  }
  if (Array.isArray(result.warnings) && result.warnings.length) {
    toast.warning(`部分圖檔無法載入：${result.warnings.join("、")}`);
  }
  if (result.url) {
    // Storage 下載連結（新版後端）：抓取檔案，並刷新歷史檔案列表
    const resp = await fetch(result.url);
    if (!resp.ok) throw new Error(`下載檔案失敗（HTTP ${resp.status}）`);
    loadHistoryFiles();
    return { blob: await resp.blob(), fileName: result.fileName };
  }
  return { blob: base64ToBlob(result.base64, result.mimeType), fileName: result.fileName };
}

async function download(format, onlyPageIds = null) {
  downloading[format] = true;
  try {
    const doc = await produceDocument(format, onlyPageIds);
    if (!doc) return;
    saveAs(doc.blob, doc.fileName);
    toast.success(`合約製作 ${format === 'pdf' ? 'PDF' : 'EXCEL'} 已下載`);
  } catch (e) {
    console.error('下載合約製作文件失敗:', e);
    toast.error(`下載失敗：${e.message}`);
  } finally {
    downloading[format] = false;
  }
}

/* ---------- 列印：產製與下載相同的 PDF 後直接開啟列印視窗 ---------- */
const printingKey = ref('');   // 'all' 或預覽頁 renderKey；列印產製中停用其他列印按鈕
let printFrame = null;
let printUrl = '';

function clearPrintFrame() {
  printFrame?.remove();
  printFrame = null;
  if (printUrl) URL.revokeObjectURL(printUrl);
  printUrl = '';
}

// Safari／行動裝置無法從隱藏 iframe 列印 PDF：改在新分頁開啟 PDF，由使用者列印
const printInNewTab = () => isMobile.value
  || /^((?!chrome|chromium|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);

/**
 * @param {string} key 'all' 或預覽頁 renderKey（按鈕載入狀態用）
 * @param {string[]|null} onlyPageIds
 * @param {{ attachmentFileId?: string }} [opts]
 */
async function printDocument(key, onlyPageIds = null, opts = {}) {
  if (printingKey.value) return;
  // 新分頁須在點擊當下開啟，等產製完成再導向 PDF（避免被擋彈出視窗）
  const tab = printInNewTab() ? window.open('', '_blank') : null;
  printingKey.value = key;
  try {
    const doc = await produceDocument('pdf', onlyPageIds, opts);
    if (!doc) { tab?.close(); return; }
    clearPrintFrame();
    printUrl = URL.createObjectURL(new Blob([doc.blob], { type: 'application/pdf' }));
    if (tab) {
      tab.location.href = printUrl;
      return;
    }
    const frame = document.createElement('iframe');
    frame.setAttribute('data-print-frame', '');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
    frame.onload = () => {
      setTimeout(() => {
        try {
          frame.contentWindow.focus();
          frame.contentWindow.print();
        } catch (e) {
          console.warn('列印視窗開啟失敗，改在新分頁開啟:', e);
          window.open(printUrl, '_blank');
        }
      }, 150);
    };
    frame.src = printUrl;
    document.body.appendChild(frame);
    printFrame = frame;
  } catch (e) {
    tab?.close();
    console.error('列印合約製作文件失敗:', e);
    toast.error(`列印失敗：${e.message}`);
  } finally {
    printingKey.value = '';
  }
}

// 預覽頁的列印：該頁（重複頁數照範本設定）；合約附圖／圖面只印這一張圖檔
function printPreviewPage(pv) {
  const fileId = isFilePageType(pv.page.type) ? pv.data?.file?.fileId : null;
  printDocument(pv.renderKey, [pv.page.id], fileId ? { attachmentFileId: fileId } : {});
}

// 預覽列印按鈕抵銷紙張縮放，維持一般按鈕大小
function sheetUnzoomStyle(pv) {
  const z = sheetZoomStyle(pv).zoom || 1;
  return z < 1 ? { zoom: 1 / z } : null;
}

/* ---------- 歷史檔案（Storage 已產製的合約文件；狀態宣告於檔案前段） ---------- */
async function loadHistoryFiles() {
  const unitId = unitCtx.value?.unitId;
  if (!unitId) { warmupContractDocument(); return; }   // 無戶別時仍預熱產製函式
  historyLoading.value = true;
  try {
    const res = await listContractDocFiles(props.projectId, unitId);
    historyFiles.value = res?.files || [];
  } catch (e) {
    console.warn('載入合約歷史檔案失敗:', e.message);
  } finally {
    historyLoading.value = false;
  }
}

function isHistoryPdf(f) {
  return (f.contentType || '').includes('pdf') || /\.pdf$/i.test(f.fileName || '');
}

function formatFileSize(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function formatFileTime(iso) {
  if (!iso) return '';
  try { return formatInTimeZone(new Date(iso), 'Asia/Taipei', 'yyyy/MM/dd HH:mm'); }
  catch { return ''; }
}

function openPdfViewer(file) {
  pdfViewer.url = file.url;
  pdfViewer.fileName = file.fileName;
  pdfViewer.rotation = 0;
  pdfViewer.zoom = 100;
  pdfViewer.loading = true;
  pdfViewer.show = true;
}

function rotatePdf() {
  pdfViewer.rotation = (pdfViewer.rotation + 90) % 360;
}

async function downloadHistoryFile(file) {
  try {
    const resp = await fetch(file.url);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    saveAs(await resp.blob(), file.fileName);
  } catch (e) {
    toast.error(`下載失敗：${e.message}`);
  }
}

async function confirmDeleteHistoryFile() {
  const file = historyDeleteTarget.value;
  if (!file) return;
  historyDeleting.value = true;
  try {
    await deleteContractDocFile(props.projectId, unitCtx.value.unitId, file.path);
    historyFiles.value = historyFiles.value.filter(f => f.path !== file.path);
    toast.success(`已刪除「${file.fileName}」`);
    historyDeleteTarget.value = null;
  } catch (e) {
    toast.error(`刪除失敗：${e.message}`);
  } finally {
    historyDeleting.value = false;
  }
}

/* ---------- 顯示工具 ---------- */
function formatNumber(value) {
  const num = Number(value) || 0;
  return num.toLocaleString('en-US', { maximumFractionDigits: 2 });
}
</script>

<style scoped>
/* 圖面勾選 */
.drawing-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(104px, 1fr));
  gap: 8px;
}
.drawing-item {
  border: 1px solid #e3e3e8;
  border-radius: 10px;
  padding: 6px;
  background: #fff;
}
.drawing-item--on {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.05);
}
.drawing-frame { position: relative; }
.drawing-view {
  position: absolute;
  right: 4px;
  bottom: 4px;
}
.drawing-thumb {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 1 / 1;
  padding: 0;
  border: 0;
  border-radius: 7px;
  background: #f4f4f6;
  overflow: hidden;
  cursor: pointer;
}
.drawing-thumb img {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}
.drawing-item:not(.drawing-item--on) .drawing-thumb img { opacity: 0.55; }
.drawing-check {
  position: absolute;
  left: 4px;
  top: 4px;
  background: #fff;
  border-radius: 4px;
}
.drawing-badge {
  position: absolute;
  right: 4px;
  top: 4px;
  padding: 0 5px;
  border-radius: 5px;
  background: rgba(198, 40, 40, 0.92);
  color: #fff;
  font-size: 10px;
  line-height: 1.6;
}
.drawing-name {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.35;
  text-align: center;
  word-break: break-all;
}
.editor-header {
  background-color: #f5f5f5;
  border-bottom: 1px solid #e0e0e0;
}
.page-row {
  border-bottom: 1px dashed #eee;
  min-height: 40px;
}
.cursor-move { cursor: move; }
.edit-rows-table :deep(td) { padding: 2px 6px !important; }
.edit-rows-scroll { overflow-x: auto; }
.edit-rows-table { min-width: 560px; }
.amount-input { max-width: 92px; margin-left: auto; }
.amount-input :deep(input) { text-align: right; padding-inline: 6px; }
.split-manual :deep(.v-field) { background: rgba(255, 193, 7, 0.14); }
.split-manual :deep(.v-field__outline) { color: rgb(var(--v-theme-warning)); }
.split-error :deep(.v-field) { background: rgba(var(--v-theme-error), 0.08); }
.split-error :deep(.v-field__outline) { color: rgb(var(--v-theme-error)); }
.split-total-row td { border-top: 1px solid rgba(0, 0, 0, 0.18); background: rgba(0, 0, 0, 0.02); }
.editor-stack {
  display: flex;
  flex-direction: column;
}
.preview-wrapper {
  overflow-x: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
  /* 上方留白：sheet-label 突出紙張上緣 10px，避免第一頁標籤被捲動容器截斷 */
  padding-top: 14px;
  padding-bottom: 24px;
}
.preview-sheet {
  position: relative;
  background: #fff;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);
  padding: 28px 32px;
  font-family: 'Noto Serif TC', 'Times New Roman', serif;
  flex-shrink: 0;
}
/* 無法下載警示：v-alert 預設 flex: 1 1（基準高度 0），在 scrollable dialog 的直向 flex 版面中
   左欄內容一長就被壓到只剩內距；改為依內容高度且不可壓縮，項目太多時警示內部自行捲動 */
.blockers-list { margin: 4px 0 0; padding-left: 18px; }
.blockers-list li { margin: 2px 0; }
.negatives-alert {
  flex: 0 0 auto;
  max-height: min(240px, 35vh);
  overflow-y: auto;
  white-space: normal;
  word-break: break-word;
}
.negatives-chips { display: flex; flex-wrap: wrap; }
.repeat-block {
  border-bottom: 1px dashed #999;
  padding-bottom: 12px;
  margin-bottom: 12px;
}
.repeat-block:last-child { border-bottom: none; margin-bottom: 0; }
.sheet-print {
  position: absolute;
  top: -12px;
  right: 8px;
  z-index: 3;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 24px;
  padding: 0 10px;
  border-radius: 12px;
  border: 1px solid rgba(0, 0, 0, 0.12);
  background: #fff;
  color: #1d1d1f;
  font-family: -apple-system, BlinkMacSystemFont, 'Noto Sans TC', sans-serif;
  font-size: 12px;
  line-height: 1;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.18);
  cursor: pointer;
}
.sheet-print:hover:not(:disabled) { background: #f2f2f7; }
.sheet-print:disabled { color: #aeaeb2; cursor: default; }
.sheet-label {
  position: absolute;
  top: -10px;
  left: 8px;
  background: #616161;
  color: #fff;
  font-size: 11px;
  border-radius: 4px;
  padding: 1px 8px;
  /* 長標題防溢位：不超過紙張寬度（右側保留列印按鈕），超過以… 收尾 */
  max-width: calc(100% - 110px);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
