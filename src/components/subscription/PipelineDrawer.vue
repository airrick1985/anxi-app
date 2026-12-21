<template>
  <v-navigation-drawer
    :model-value="modelValue"
    location="right"
    temporary
    :width="drawerWidth"
    class="pipeline-drawer"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <template v-if="sub && cycle">
      <div class="pd-header">
        <div class="d-flex align-center">
          <div class="flex-grow-1" style="min-width: 0;">
            <div class="text-subtitle-1 font-weight-bold text-truncate">{{ service ? sub.serviceName : sub.projectName }}</div>
            <div class="text-caption text-grey-darken-1">{{ service ? serviceSubtitle : sub.systemFunction }}</div>
          </div>
          <v-btn
            v-if="!service && sub.projectId"
            icon="mdi-chart-box-outline"
            variant="text"
            size="small"
            title="使用報表"
            :to="{ name: 'SubscriptionUsageReport', query: { projectId: sub.projectId, system: [].concat(sub.systemFunction || [])[0] } }"
          ></v-btn>
          <v-btn icon="mdi-pencil-outline" variant="text" size="small" :title="service ? '案件資料' : '訂閱資料'" @click="emit('edit', sub)"></v-btn>
          <v-btn icon="mdi-close" variant="text" size="small" @click="emit('update:modelValue', false)"></v-btn>
        </div>
        <div class="d-flex flex-wrap align-center ga-2 mt-1">
          <v-chip v-if="service" color="deep-purple" size="x-small" label variant="tonal">專案服務</v-chip>
          <v-chip v-else :color="sub.color" size="x-small" label>{{ sub.status }}</v-chip>
          <v-chip :color="stageMeta(currentSummary.stage).color" size="x-small" label variant="flat">{{ stageMeta(currentSummary.stage).label }}</v-chip>
          <span v-if="sub.startDate" class="text-caption text-grey-darken-1">{{ sub.startDate }} ～ {{ sub.endDate }}</span>
          <v-chip v-if="sub.nextFollowUpDate" size="x-small" color="orange" variant="tonal" label>
            <v-icon start size="12">mdi-bell-outline</v-icon>{{ sub.nextFollowUpDate }}
          </v-chip>
        </div>
      </div>

      <v-tabs v-model="tab" density="compact" color="primary" grow>
        <v-tab value="flow">流程</v-tab>
        <v-tab value="followup">跟進紀錄</v-tab>
      </v-tabs>
      <v-divider></v-divider>

      <v-window v-model="tab">
        <!-- ===== 流程 ===== -->
        <v-window-item value="flow">
          <div class="pa-4">
            <div v-if="!service" class="d-flex align-center flex-wrap ga-2 mb-3">
              <v-chip
                v-for="c in cycles"
                :key="c.id"
                :color="c.no === cycle.no ? 'primary' : undefined"
                :variant="c.no === cycle.no ? 'flat' : 'outlined'"
                size="small"
                @click="selectedNo = c.no"
              >第{{ c.no }}輪</v-chip>
              <v-spacer></v-spacer>
              <v-btn
                v-if="canStartNewCycle"
                size="small"
                variant="tonal"
                color="primary"
                prepend-icon="mdi-autorenew"
                :loading="saving"
                @click="startNewCycle"
              >開新一輪</v-btn>
            </div>

            <div v-if="cycle.lost" class="pd-lost">
              <v-icon size="18" class="me-2">mdi-close-circle-outline</v-icon>
              <div class="flex-grow-1" style="min-width: 0;">
                <div class="font-weight-bold">未成交 <span class="font-weight-regular">{{ cycle.lost.date }}</span></div>
                <div class="text-body-2">{{ cycle.lost.reason }}</div>
                <div v-if="cycle.lost.by" class="text-caption text-grey">{{ cycle.lost.byName || cycle.lost.by }} · {{ formatTime(cycle.lost.at) }}</div>
              </div>
              <v-btn size="small" variant="text" color="primary" prepend-icon="mdi-undo" :loading="saving" @click="restoreLost">復原</v-btn>
            </div>

            <!-- 輪次步驟 -->
            <div v-for="key in stepKeys" :key="key" class="pd-step" :class="`is-${cycleStepState(key)}`">
              <div class="pd-dot">
                <v-icon v-if="cycleStepState(key) === 'done'" size="18" color="white">mdi-check</v-icon>
                <v-icon v-else-if="cycleStepState(key) === 'skipped'" size="18" color="white">mdi-debug-step-over</v-icon>
                <span v-else>{{ stepKeys.indexOf(key) + 1 }}</span>
              </div>
              <div class="flex-grow-1" style="min-width: 0;">
                <div class="d-flex align-center flex-wrap ga-2">
                  <span class="font-weight-bold">{{ STEP_LABELS[key] }}</span>
                  <span v-if="cycle.steps[key].date" class="text-body-2">{{ cycle.steps[key].date }}</span>
                  <v-chip v-if="cycle.steps[key].status === 'skipped'" size="x-small" label>略過</v-chip>
                </div>
                <div v-for="(line, i) in stepLines(key, cycle.steps[key])" :key="i" class="text-body-2 text-grey-darken-2">{{ line }}</div>
                <div v-if="cycle.steps[key].by" class="text-caption text-grey">{{ cycle.steps[key].byName || cycle.steps[key].by }} · {{ formatTime(cycle.steps[key].at) }}</div>
                <AttachmentField
                  v-if="cycle.steps[key].attachments.length"
                  :model-value="cycle.steps[key].attachments"
                  :path-prefix="pathPrefix"
                  readonly
                  class="mt-1"
                />
              </div>
              <div class="d-flex align-start ga-1 flex-shrink-0">
                <v-btn
                  v-if="key === 'quote'"
                  size="small"
                  variant="tonal"
                  color="primary"
                  prepend-icon="mdi-file-document-edit-outline"
                  @click="openQuote"
                >{{ quoteTitle(cycle.quote) }}</v-btn>
                <v-btn
                  v-if="key === 'signed' && canMarkLost(cycle)"
                  size="small"
                  variant="text"
                  color="grey-darken-1"
                  @click="openLost"
                >未成交</v-btn>
                <v-btn
                  v-if="cycleStepState(key) === 'current'"
                  size="small"
                  color="primary"
                  variant="flat"
                  @click="openStep(key, 'complete')"
                >完成</v-btn>
                <v-menu>
                  <template v-slot:activator="{ props: menuProps }">
                    <v-btn v-bind="menuProps" icon="mdi-dots-vertical" size="small" variant="text"></v-btn>
                  </template>
                  <v-list density="compact">
                    <v-list-item v-if="cycleStepState(key) === 'current'" title="略過" prepend-icon="mdi-debug-step-over" @click="openStep(key, 'skip')"></v-list-item>
                    <v-list-item v-if="cycle.steps[key].status === 'skipped'" title="補登" prepend-icon="mdi-check-circle-outline" @click="openStep(key, 'backfill')"></v-list-item>
                    <v-list-item v-if="isClosed(cycle.steps[key])" title="編輯" prepend-icon="mdi-pencil-outline" @click="openStep(key, 'edit')"></v-list-item>
                    <v-list-item v-if="isClosed(cycle.steps[key]) && canUndo(cycle, key)" title="撤銷" prepend-icon="mdi-undo" @click="undo(key)"></v-list-item>
                    <v-list-item v-if="cycleStepState(key) === 'future'" :title="cycle.lost ? '已標記未成交' : '需先完成前一步'" disabled></v-list-item>
                  </v-list>
                </v-menu>
              </div>
            </div>

            <!-- 款項 -->
            <div class="d-flex align-center mt-5 mb-2">
              <span class="text-subtitle-2 font-weight-bold">款項</span>
              <span v-if="cycle.installments.length" class="text-caption text-grey ms-2">
                共 {{ cycle.installments.length }} 期 · {{ money(installmentTotal) }}
              </span>
              <v-spacer></v-spacer>
              <v-btn size="small" variant="text" color="primary" prepend-icon="mdi-plus" @click="openInstallment(null)">新增一期</v-btn>
            </div>
            <div v-if="cycle.installments.length === 0" class="text-center text-grey text-body-2 py-4 pd-empty">
              儲存報價單後依付款條件自動產生
            </div>

            <v-card v-for="inst in cycle.installments" :key="inst.id" variant="outlined" class="mb-3">
              <v-card-text class="pa-3">
                <div class="d-flex align-start">
                  <div class="d-flex align-center flex-wrap ga-2 flex-grow-1">
                    <span class="font-weight-bold">{{ inst.label }}</span>
                    <span class="text-body-2">{{ money(inst.amount) }}</span>
                    <v-spacer></v-spacer>
                    <span v-if="inst.dueDate" class="text-body-2">請款日 {{ inst.dueDate }}</span>
                    <span v-else class="text-caption text-grey">請款日待定</span>
                    <v-chip
                      v-if="timings[inst.id].kind === '請款日'"
                      :color="CHIP_COLORS[timings[inst.id].tone]"
                      size="x-small"
                      label
                    >{{ timings[inst.id].text }}</v-chip>
                  </div>
                  <v-menu>
                    <template v-slot:activator="{ props: menuProps }">
                      <v-btn v-bind="menuProps" icon="mdi-dots-vertical" size="x-small" variant="text"></v-btn>
                    </template>
                    <v-list density="compact">
                      <v-list-item title="編輯" prepend-icon="mdi-pencil-outline" @click="openInstallment(inst)"></v-list-item>
                      <v-list-item
                        title="刪除"
                        prepend-icon="mdi-delete-outline"
                        :disabled="installmentHasProgress(inst)"
                        @click="removeInstallment(inst)"
                      ></v-list-item>
                    </v-list>
                  </v-menu>
                </div>
                <div class="text-caption text-grey">{{ planText(inst) }}<span v-if="inst.note"> · {{ inst.note }}</span></div>

                <div class="d-flex flex-wrap ga-2 mt-2">
                  <v-menu v-for="key in INSTALLMENT_STEP_KEYS" :key="key">
                    <template v-slot:activator="{ props: menuProps }">
                      <v-btn
                        v-bind="menuProps"
                        size="small"
                        :variant="instStepState(inst, key) === 'current' ? 'outlined' : 'tonal'"
                        :color="STEP_BTN_COLORS[instStepState(inst, key)]"
                        :disabled="instStepState(inst, key) === 'future'"
                        class="pd-inst-step"
                      >
                        <v-icon v-if="instStepState(inst, key) === 'done'" start size="16">mdi-check</v-icon>
                        <v-icon v-else-if="instStepState(inst, key) === 'skipped'" start size="16">mdi-debug-step-over</v-icon>
                        {{ STEP_LABELS[key] }}
                        <span v-if="inst.steps[key].date" class="ms-1 text-caption">{{ inst.steps[key].date.slice(5) }}</span>
                      </v-btn>
                    </template>
                    <v-list density="compact">
                      <template v-if="instStepState(inst, key) === 'current'">
                        <v-list-item title="完成" prepend-icon="mdi-check" @click="openStep(key, 'complete', inst)"></v-list-item>
                        <v-list-item title="略過" prepend-icon="mdi-debug-step-over" @click="openStep(key, 'skip', inst)"></v-list-item>
                      </template>
                      <template v-else>
                        <v-list-item v-if="instStepState(inst, key) === 'skipped'" title="補登" prepend-icon="mdi-check-circle-outline" @click="openStep(key, 'backfill', inst)"></v-list-item>
                        <v-list-item title="編輯" prepend-icon="mdi-pencil-outline" @click="openStep(key, 'edit', inst)"></v-list-item>
                        <v-list-item v-if="canUndo(cycle, key, inst)" title="撤銷" prepend-icon="mdi-undo" @click="undo(key, inst)"></v-list-item>
                      </template>
                    </v-list>
                  </v-menu>
                </div>

                <div v-if="timings[inst.id].stage === 'cashed'" class="d-flex align-center ga-2 mt-2">
                  <span v-if="timings[inst.id].date" class="text-body-2">{{ timings[inst.id].kind }} {{ timings[inst.id].date }}</span>
                  <v-chip :color="CHIP_COLORS[timings[inst.id].tone]" size="x-small" label>{{ timings[inst.id].text }}</v-chip>
                </div>
                <div v-for="(line, i) in instLines(inst)" :key="i" class="text-caption text-grey-darken-2 mt-1">{{ line }}</div>
                <template v-for="key in INSTALLMENT_STEP_KEYS" :key="`att-${key}`">
                  <AttachmentField
                    v-if="inst.steps[key].attachments.length"
                    :model-value="inst.steps[key].attachments"
                    :path-prefix="pathPrefix"
                    readonly
                    class="mt-1"
                  />
                </template>
              </v-card-text>
            </v-card>
          </div>
        </v-window-item>

        <!-- ===== 跟進紀錄 ===== -->
        <v-window-item value="followup">
          <div class="pa-4">
            <FollowupTimeline
              :subscription="sub"
              :cycle-no="cycle.no"
              :user="user"
              :refresh-key="followupRefresh"
              @changed="emit('updated')"
            />
          </div>
        </v-window-item>
      </v-window>
    </template>

    <v-dialog v-model="lostDialog.open" max-width="440" persistent>
      <v-card title="未成交">
        <v-card-text>
          <v-row dense>
            <v-col cols="12">
              <div class="text-caption text-medium-emphasis mb-1">日期</div>
              <MacDateInput v-model="lostDialog.date" aria-label="未成交日期" />
            </v-col>
            <v-col cols="12">
              <v-textarea v-model="lostDialog.reason" label="原因*" rows="2" auto-grow variant="outlined" density="compact" hide-details autofocus></v-textarea>
            </v-col>
          </v-row>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn variant="text" :disabled="saving" @click="lostDialog.open = false">取消</v-btn>
          <v-btn color="grey-darken-2" variant="flat" :loading="saving" :disabled="!lostDialog.reason.trim() || !lostDialog.date" @click="saveLost">標記未成交</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <StepDialog
      v-model="stepDialog.open"
      :step-key="stepDialog.stepKey"
      :step="stepDialog.step"
      :mode="stepDialog.mode"
      :suffix="stepDialog.suffix"
      :expected-amount="stepDialog.expectedAmount"
      :path-prefix="`${pathPrefix}/${stepDialog.stepKey}`"
      :project-id="sub?.projectId || ''"
      :saving="saving"
      :require-project-id="stepDialog.stepKey === 'activated' && !sub?.projectId"
      :project-id-validator="(id) => projectIdValidator(id, sub)"
      @submit="onStepSubmit"
    />

    <QuoteEditorDialog
      v-if="sub && quoteEditor.quote"
      v-model="quoteEditor.open"
      :subscription="sub"
      :quote="quoteEditor.quote"
      :settings="settings"
      :copy-sources="copySources"
      :bill-to-history="billToHistory"
      :taken-nos="takenNos"
      :on-save="onSaveQuote"
      :on-attach-pdf="onAttachPdf"
      :on-save-template="onSaveTemplate"
    />

    <v-dialog v-model="instDialog.open" max-width="440" persistent>
      <v-card v-if="instDialog.inst" :title="instDialog.isNew ? '新增一期' : `編輯 ${instDialog.inst.label}`">
        <v-card-text>
          <v-row dense>
            <v-col cols="6"><v-text-field v-model="instDialog.inst.label" label="期別" variant="outlined" density="compact" hide-details></v-text-field></v-col>
            <v-col cols="6"><v-text-field v-model.number="instDialog.inst.amount" type="number" prefix="$" label="金額" variant="outlined" density="compact" hide-details></v-text-field></v-col>
            <v-col cols="12"><v-text-field v-model="instDialog.inst.dueDate" type="date" label="預計請款日" variant="outlined" density="compact" hide-details clearable></v-text-field></v-col>
            <v-col cols="12"><v-text-field v-model="instDialog.inst.note" label="備註" variant="outlined" density="compact" hide-details></v-text-field></v-col>
          </v-row>
        </v-card-text>
        <v-card-actions>
          <v-spacer></v-spacer>
          <v-btn variant="text" @click="instDialog.open = false">取消</v-btn>
          <v-btn color="primary" variant="flat" :loading="saving" @click="saveInstallment">儲存</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </v-navigation-drawer>
</template>

<script setup>
import { ref, computed, watch } from 'vue';
import { useDisplay } from 'vuetify';
import AttachmentField from './AttachmentField.vue';
import StepDialog from './StepDialog.vue';
import QuoteEditorDialog from './QuoteEditorDialog.vue';
import FollowupTimeline from './FollowupTimeline.vue';
import MacDateInput from '@/components/MacDateInput.vue';
import { newQuote, quoteTitle, kindOf } from './quoteDefaults';
import {
  saveSubscriptionFields,
  addSubscriptionFollowup,
  uploadSubscriptionFile,
  ensureSubscriptionProject,
  saveSubscriptionQuoteSettings,
  allocateQuoteSeq,
  reserveQuoteSeq,
  SERVICE_PROJECTS,
} from '@/api.js';
import {
  STAGES, STEP_LABELS, INSTALLMENT_STEP_KEYS, cycleStepKeys,
  isClosed, canOperate, canUndo, canMarkLost, cycleSummary, createCycle, createInstallment,
  quoteTotals, buildInstallments, hasInstallmentProgress, computeDueDate, resolveDueDates,
  subscriptionPeriodFromCycles, planText, installmentTiming,
  taiwanToday, quoteNoMonth, formatQuoteNo, parseQuoteNo,
} from '@/utils/subscriptionPipeline';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  subscription: { type: Object, default: null },   // 訂閱，或 kind: 'service' 的專案服務
  initialCycleNo: { type: Number, default: null },  // 開啟時選取的輪次（報價單紀錄點進來）
  firstAppointmentDate: { type: String, default: '' },
  settings: { type: Object, required: true },
  copySources: { type: Array, default: () => [] },
  billToHistory: { type: Array, default: () => [] },
  quoteNos: { type: Array, default: () => [] },     // 所有報價單的編號 [{ no, caseId, cycleId }]，檢查重複用
  user: { type: Object, default: () => ({}) },
  adminKey: { type: String, default: '' },
  projectIdValidator: { type: Function, default: () => '' },  // (id, sub) => 錯誤訊息
  assignProjectId: { type: Function, default: async () => {} }, // async (sub, id) 同名訂閱一起套用
});
const emit = defineEmits(['update:modelValue', 'updated', 'edit', 'settings-saved']);

const STEP_BTN_COLORS = { done: 'green', skipped: 'grey', current: 'primary', future: 'grey' };
// 款項日期提示：灰＝尚未到、橘＝該請款／今天、紅＝逾期
const CHIP_COLORS = { grey: 'blue-grey', orange: 'orange-darken-2', red: 'red' };

const { mobile, width } = useDisplay();
const drawerWidth = computed(() => (mobile.value ? width.value : Math.min(760, width.value)));

const tab = ref('flow');
const selectedNo = ref(null);
const saving = ref(false);
const followupRefresh = ref(0);

// 寫入後先套用本地結果，待父層重新載入 (subscription 換新物件) 再以後端資料為準
const localPatch = ref(null);
watch(() => props.subscription, () => { localPatch.value = null; });
const sub = computed(() => (props.subscription ? { ...props.subscription, ...(localPatch.value || {}) } : null));
const cycles = computed(() => sub.value?.cycles || []);
const cycle = computed(() => cycles.value.find(c => c.no === selectedNo.value) || cycles.value[cycles.value.length - 1] || null);
const service = computed(() => kindOf(sub.value) === 'service');
const coll = computed(() => (service.value ? SERVICE_PROJECTS : 'subscriptions'));
const stepKeys = computed(() => cycleStepKeys(cycle.value));
const serviceSubtitle = computed(() => [sub.value?.billTo?.name, sub.value?.projectName].filter(Boolean).join(' · '));
const ctx = computed(() => ({ firstAppointmentDate: props.firstAppointmentDate }));
const currentSummary = computed(() => cycleSummary(cycles.value[cycles.value.length - 1], ctx.value));
const pathPrefix = computed(() => `subscriptions/${sub.value?.projectId || 'misc'}/${sub.value?.id}/c${cycle.value?.no || 1}`);
// 各期目前對照的日期與天數（送件前看請款日、送件後看撥款日／票期）
const timings = computed(() => Object.fromEntries(
  (cycle.value?.installments || []).map(i => [i.id, installmentTiming(i, cycle.value, ctx.value)]),
));
const installmentTotal = computed(() => (cycle.value?.installments || []).reduce((s, i) => s + (Number(i.amount) || 0), 0));
const canStartNewCycle = computed(() => {
  const last = cycles.value[cycles.value.length - 1];
  return !!last && (isClosed(last.steps.activated) || !!last.lost);
});

watch(() => [props.modelValue, sub.value?.id], ([open]) => {
  if (!open) return;
  tab.value = 'flow';
  const wanted = cycles.value.find(c => c.no === props.initialCycleNo);
  selectedNo.value = wanted ? wanted.no : (cycles.value.length ? cycles.value[cycles.value.length - 1].no : null);
});

const clone = (v) => JSON.parse(JSON.stringify(v));

function stageMeta(key) {
  return STAGES.find(s => s.key === key) || STAGES[0];
}

function money(n) {
  return `$${(Number(n) || 0).toLocaleString()}`;
}

function formatTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', hour12: false }).replace(/:\d{2}$/, '');
}

function cycleStepState(key) {
  const step = cycle.value.steps[key];
  if (step.status === 'done') return 'done';
  if (step.status === 'skipped') return 'skipped';
  return canOperate(cycle.value, key) ? 'current' : 'future';
}

function instStepState(inst, key) {
  const step = inst.steps[key];
  if (step.status === 'done') return 'done';
  if (step.status === 'skipped') return 'skipped';
  return canOperate(cycle.value, key, inst) ? 'current' : 'future';
}

function installmentHasProgress(inst) {
  return INSTALLMENT_STEP_KEYS.some(k => isClosed(inst.steps[k]));
}

function stepLines(key, step) {
  const lines = [];
  if (key === 'quote' && cycle.value.quote) {
    const t = quoteTotals(cycle.value.quote);
    lines.push(`v${cycle.value.quote.version} · 總計 ${money(t.total)}${t.discounted ? ` · 優惠價 ${money(t.discounted)}` : ''}`);
  }
  if (key === 'activated' && step.startDate) {
    lines.push(`${step.startDate} ～ ${step.endDate} · ${step.userCount || 0} 人`);
  }
  if (step.status === 'skipped' && step.skipReason) lines.push(`略過原因：${step.skipReason}`);
  if (step.note) lines.push(step.note);
  return lines;
}

function instLines(inst) {
  const lines = [];
  const inv = inst.steps.invoice;
  if (inv.invoiceNo || (isClosed(inv) && inv.invoiceAmount)) {
    lines.push(`發票 ${inv.invoiceNo || ''}${inv.invoiceAmount ? ` · ${money(inv.invoiceAmount)}` : ''}`);
  }
  const cash = inst.steps.cashed;
  if (cash.method || cash.receivedAmount) {
    let text = cash.method || '';
    if (cash.chequeNo) text += ` #${cash.chequeNo}`;
    if (cash.chequeDueDate) text += ` 到期 ${cash.chequeDueDate}`;
    if (isClosed(cash) && cash.receivedAmount) {
      text += ` · 實收 ${money(cash.receivedAmount)}`;
      const diff = cash.receivedAmount - inst.amount;
      if (diff) text += `（差 ${diff > 0 ? '+' : ''}${diff.toLocaleString()}）`;
    }
    lines.push(text.trim());
  }
  INSTALLMENT_STEP_KEYS.forEach(k => {
    const s = inst.steps[k];
    if (s.status === 'skipped' && s.skipReason) lines.push(`${STEP_LABELS[k]}略過：${s.skipReason}`);
    if (s.note) lines.push(`${STEP_LABELS[k]}：${s.note}`);
  });
  return lines;
}

// --- 寫入 ---
async function persist(newCycles, extraFields = {}, logText = '') {
  saving.value = true;
  try {
    const resolved = clone(newCycles.map(c => resolveDueDates(c, ctx.value).cycle));
    await saveSubscriptionFields(sub.value.id, { cycles: resolved, ...extraFields }, props.adminKey, coll.value);
    localPatch.value = { ...(localPatch.value || {}), cycles: resolved, ...extraFields };
    if (logText) {
      await addSubscriptionFollowup(sub.value.id, {
        type: '系統',
        content: logText,
        cycleNo: cycle.value?.no || null,
        createdBy: props.user.key || '',
        createdByName: props.user.name || '',
      }, coll.value);
      followupRefresh.value += 1;
    }
    emit('updated');
  } finally {
    saving.value = false;
  }
}

function withCycle(cycleId, fn) {
  return cycles.value.map(c => (c.id === cycleId ? fn(clone(c)) : c));
}

// 回簽／啟用／交付日期變動：重算以該步驟為基準、尚無進度、未手動指定的預計請款日
function recomputeDueDates(c, baseKey, clear = false) {
  c.installments = c.installments.map(inst => {
    if (inst.base !== baseKey || inst.dueDateManual || INSTALLMENT_STEP_KEYS.some(k => isClosed(inst.steps[k]))) return inst;
    return { ...inst, dueDate: clear ? '' : computeDueDate(inst, c, ctx.value) };
  });
  return c;
}

// 系統啟用 → 訂閱期間與人數方案
function activationFields(newCycles, cycleId) {
  const period = subscriptionPeriodFromCycles(newCycles);
  const a = newCycles.find(c => c.id === cycleId).steps.activated;
  const tiers = (sub.value.userLimitTiers || []).filter(t => t.cycleId !== cycleId);
  if (a.status === 'done') {
    tiers.push({ count: Number(a.userCount) || 0, paymentAmount: 0, paymentDate: '', startDate: a.startDate, endDate: a.endDate, cycleId });
  }
  return { startDate: period.startDate, endDate: period.endDate, userLimitTiers: tiers };
}

// --- 步驟 ---
// 款項請款日可設為這些步驟完成後 N 天
const DUE_BASE_STEPS = ['signed', 'activated', 'delivered'];
// 專案服務只有一輪，不顯示輪次
const cycleSuffix = computed(() => (service.value ? '' : `第${cycle.value.no}輪`));
const stepDialog = ref({ open: false, stepKey: '', mode: 'complete', step: null, suffix: '', expectedAmount: 0, instId: null });

// mode：complete 完成、backfill 補登（略過 → 完成，不受其後步驟限制）、edit 編輯、skip 略過
function openStep(stepKey, mode, inst = null) {
  const step = clone(inst ? inst.steps[stepKey] : cycle.value.steps[stepKey]);
  const filling = mode === 'complete' || mode === 'backfill';
  if (stepKey === 'activated' && filling && !step.userCount) {
    const prev = cycles.value.filter(c => c.no < cycle.value.no && c.steps.activated.userCount).pop();
    step.userCount = prev?.steps.activated.userCount || 0;
  }
  if (stepKey === 'quote' && filling && !step.date && cycle.value.quote) {
    step.date = cycle.value.quote.date;
  }
  stepDialog.value = {
    open: true,
    stepKey,
    mode,
    step,
    suffix: inst ? inst.label : cycleSuffix.value,
    expectedAmount: inst ? Number(inst.amount) || 0 : 0,
    instId: inst ? inst.id : null,
  };
}

async function onStepSubmit({ step, action, projectId: enteredProjectId }) {
  const { stepKey, instId, suffix, mode } = stepDialog.value;
  const cycleId = cycle.value.id;
  const meta = { by: props.user.key || '', byName: props.user.name || '', at: new Date().toISOString() };
  const original = instId
    ? cycle.value.installments.find(i => i.id === instId).steps[stepKey]
    : cycle.value.steps[stepKey];

  let next;
  if (action === 'skip') next = { ...original, status: 'skipped', skipReason: step.skipReason.trim(), ...meta };
  else if (action === 'draft') next = { ...step, status: 'pending' };
  else if (action === 'complete') next = { ...step, status: 'done', skipReason: '', ...meta };
  else next = { ...step };

  const newCycles = withCycle(cycleId, (c) => {
    if (instId) {
      c.installments = c.installments.map(i => (i.id === instId ? { ...i, steps: { ...i.steps, [stepKey]: next } } : i));
    } else {
      c.steps[stepKey] = next;
      if (DUE_BASE_STEPS.includes(stepKey) && next.status === 'done') recomputeDueDates(c, stepKey);
    }
    return c;
  });

  let extra = {};
  // 建案 ID 未設定的新建案，於系統啟用時設定 (與啟用日同一次寫入，觸發超級管理員授權)
  const newProjectId = stepKey === 'activated' && next.status === 'done' && !sub.value.projectId ? enteredProjectId : '';
  const projectId = sub.value.projectId || newProjectId;
  if (stepKey === 'activated' && action !== 'draft') {
    extra = activationFields(newCycles, cycleId);
    if (newProjectId) extra.projectId = newProjectId;
  }

  const label = STEP_LABELS[stepKey];
  const backfilled = mode === 'backfill' && action === 'complete';
  const logText = backfilled ? `補登「${label}」${suffix}${original.skipReason ? `（原略過：${original.skipReason}）` : ''}`
    : action === 'complete' ? `完成「${label}」${suffix}`
    : action === 'skip' ? `略過「${label}」${suffix}：${next.skipReason}`
      : '';
  try {
    if (stepKey === 'activated' && next.status === 'done') {
      await ensureSubscriptionProject(projectId, sub.value.projectName, sub.value.projectIconUrl || '');
    }
    await persist(newCycles, extra, logText);
    if (newProjectId) await props.assignProjectId(sub.value, newProjectId);
    stepDialog.value.open = false;
  } catch (e) {
    alert('儲存失敗：' + e.message);
  }
}

async function undo(stepKey, inst = null) {
  const label = STEP_LABELS[stepKey];
  if (!confirm(`撤銷「${label}」？`)) return;
  const cycleId = cycle.value.id;
  const reset = (s) => ({ ...s, status: 'pending', skipReason: '' });
  const newCycles = withCycle(cycleId, (c) => {
    if (inst) {
      c.installments = c.installments.map(i => (i.id === inst.id ? { ...i, steps: { ...i.steps, [stepKey]: reset(i.steps[stepKey]) } } : i));
    } else {
      c.steps[stepKey] = reset(c.steps[stepKey]);
      if (DUE_BASE_STEPS.includes(stepKey)) recomputeDueDates(c, stepKey, true);
    }
    return c;
  });
  const extra = stepKey === 'activated' ? activationFields(newCycles, cycleId) : {};
  try {
    await persist(newCycles, extra, `撤銷「${label}」${inst ? inst.label : cycleSuffix.value}`);
  } catch (e) {
    alert('撤銷失敗：' + e.message);
  }
}

async function startNewCycle() {
  const no = cycles.value[cycles.value.length - 1].no + 1;
  if (!confirm(`開始第 ${no} 輪（續約）？`)) return;
  try {
    await persist([...cycles.value, createCycle(no)], {}, `開新一輪（第${no}輪）`);
    selectedNo.value = no;
  } catch (e) {
    alert('建立失敗：' + e.message);
  }
}

// --- 報價單 ---
const quoteEditor = ref({ open: false, quote: null, cycleId: null });

function openQuote() {
  const prev = cycles.value.filter(c => c.no < cycle.value.no && c.quote).pop();
  quoteEditor.value = {
    open: true,
    cycleId: cycle.value.id,
    quote: cycle.value.quote ? clone(cycle.value.quote) : newQuote(sub.value, props.settings, prev?.quote || null),
  };
}

function applyQuote(c, quote) {
  const finalAmount = quoteTotals(quote).finalAmount;
  const signature = JSON.stringify({ plan: quote.plan, finalAmount });
  c.quote = quote;
  // 款項尚無進度時，付款條件或金額變動 → 重新拆期
  if (!hasInstallmentProgress(c) && (c.planSignature !== signature || c.installments.length === 0)) {
    c.installments = buildInstallments(quote.plan, finalAmount);
    c.planSignature = signature;
  }
  return c;
}

// 其他報價單（不含編輯中的這張）已使用的編號
const takenNos = computed(() => props.quoteNos
  .filter(q => q.no && !(q.caseId === sub.value?.id && q.cycleId === quoteEditor.value.cycleId))
  .map(q => q.no));

// 編號留空時自動取號（Q-年月-流水號，年月取報價日期）；可手動改成任意文字，改版不換號
async function withQuoteNo(quote) {
  const no = (quote.no || '').trim();
  if (no) {
    if (takenNos.value.includes(no)) throw new Error(`編號 ${no} 已被其他報價單使用`);
    // 手動編號符合流水號格式時，把該月流水號往前推，之後自動取號才不會撞號
    const parsed = parseQuoteNo(no);
    if (parsed) await reserveQuoteSeq(parsed.month, parsed.seq);
    return { ...quote, no };
  }
  const month = quoteNoMonth(quote.date) || quoteNoMonth(taiwanToday());
  let auto;
  do {
    auto = formatQuoteNo(month, await allocateQuoteSeq(month));
  } while (takenNos.value.includes(auto));
  return { ...quote, no: auto };
}

async function onSaveQuote(draftQuote) {
  const cycleId = quoteEditor.value.cycleId;
  const before = cycles.value.find(c => c.id === cycleId)?.quote;
  const quote = await withQuoteNo(draftQuote);
  const newCycles = withCycle(cycleId, c => applyQuote(c, quote));
  const isNewVersion = !before || before.version !== quote.version;
  const renumbered = !!before?.no && before.no !== quote.no;
  const logText = isNewVersion ? `${quoteTitle(quote)} ${quote.no} v${quote.version}（${money(quoteTotals(quote).finalAmount)}）`
    : renumbered ? `${quoteTitle(quote)}編號 ${before.no} 改為 ${quote.no}` : '';
  // 「從舊案複製」帶入的報價內容，存成正式報價後清掉
  const extra = sub.value.quoteSeed ? { quoteSeed: null } : {};
  await persist(newCycles, { billTo: { ...quote.billTo }, ...extra }, logText);
  return quote;
}

async function onAttachPdf(blob, fileName, draftQuote) {
  const cycleId = quoteEditor.value.cycleId;
  const quote = { ...draftQuote, no: draftQuote.no || cycles.value.find(c => c.id === cycleId)?.quote?.no || '' };
  const path = `${pathPrefix.value}/quote/${Date.now()}_v${quote.version}.pdf`;
  const att = await uploadSubscriptionFile(blob, fileName, path, sub.value.projectId);
  const newCycles = withCycle(cycleId, (c) => {
    applyQuote(c, quote);
    c.steps.quote.attachments = [...c.steps.quote.attachments, att];
    return c;
  });
  await persist(newCycles);
}

async function onSaveTemplate(kind, name, value) {
  const next = clone(props.settings);
  const key = kind === 'notes' ? 'noteTemplates' : 'planTemplates';
  const entry = kind === 'notes' ? { name, content: value } : { name, plan: value };
  // 同名覆蓋時保留原本順序
  const list = [...(next[key] || [])];
  const i = list.findIndex(t => t.name === name);
  if (i >= 0) list.splice(i, 1, entry);
  else list.push(entry);
  next[key] = list;
  await saveSubscriptionQuoteSettings(next, props.adminKey);
  emit('settings-saved', next);
}

// --- 未成交 ---
const lostDialog = ref({ open: false, date: '', reason: '' });

function openLost() {
  lostDialog.value = { open: true, date: taiwanToday(), reason: '' };
}

async function saveLost() {
  const { date, reason } = lostDialog.value;
  const lost = { date, reason: reason.trim(), by: props.user.key || '', byName: props.user.name || '', at: new Date().toISOString() };
  const newCycles = withCycle(cycle.value.id, (c) => ({ ...c, lost }));
  try {
    await persist(newCycles, {}, `標記未成交${cycleSuffix.value}：${lost.reason}`);
    lostDialog.value.open = false;
  } catch (e) {
    alert('儲存失敗：' + e.message);
  }
}

async function restoreLost() {
  if (!confirm('復原為待回簽？')) return;
  const newCycles = withCycle(cycle.value.id, (c) => ({ ...c, lost: null }));
  try {
    await persist(newCycles, {}, `復原未成交${cycleSuffix.value}`);
  } catch (e) {
    alert('復原失敗：' + e.message);
  }
}

// --- 款項 ---
const instDialog = ref({ open: false, inst: null, isNew: false });

function openInstallment(inst) {
  if (inst) {
    instDialog.value = { open: true, inst: clone(inst), isNew: false };
  } else {
    const list = cycle.value.installments;
    const no = list.reduce((m, i) => Math.max(m, i.no), 0) + 1;
    instDialog.value = {
      open: true,
      isNew: true,
      inst: createInstallment(no - 1, { label: `第${no}期`, base: 'date' }),
    };
  }
}

async function saveInstallment() {
  const { inst, isNew } = instDialog.value;
  const original = isNew ? null : cycle.value.installments.find(i => i.id === inst.id);
  const edited = {
    ...inst,
    amount: Number(inst.amount) || 0,
    dueDate: inst.dueDate || '',
  };
  if (isNew) {
    edited.fixedDate = edited.dueDate;
  } else if (edited.dueDate !== original.dueDate) {
    edited.dueDateManual = !!edited.dueDate;
  }
  const newCycles = withCycle(cycle.value.id, (c) => {
    c.installments = isNew ? [...c.installments, edited] : c.installments.map(i => (i.id === edited.id ? edited : i));
    return c;
  });
  try {
    await persist(newCycles, {}, isNew ? `新增款項「${edited.label}」${money(edited.amount)}` : '');
    instDialog.value.open = false;
  } catch (e) {
    alert('儲存失敗：' + e.message);
  }
}

async function removeInstallment(inst) {
  if (!confirm(`刪除「${inst.label}」？`)) return;
  const newCycles = withCycle(cycle.value.id, (c) => {
    c.installments = c.installments.filter(i => i.id !== inst.id);
    return c;
  });
  try {
    await persist(newCycles, {}, `刪除款項「${inst.label}」`);
  } catch (e) {
    alert('刪除失敗：' + e.message);
  }
}
</script>

<style scoped>
.pd-header {
  padding: 12px 12px 10px 16px;
  background: #f5f7fa;
}
.pd-step {
  display: flex;
  gap: 12px;
  padding: 12px 0;
  border-bottom: 1px dashed #e0e0e0;
}
.pd-dot {
  width: 28px;
  height: 28px;
  border-radius: 50%;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 700;
  border: 2px solid #bdbdbd;
  color: #9e9e9e;
}
.pd-step.is-done .pd-dot {
  background: #43a047;
  border-color: #43a047;
}
.pd-step.is-skipped .pd-dot {
  background: #9e9e9e;
  border-color: #9e9e9e;
}
.pd-step.is-current .pd-dot {
  border-color: #004383;
  color: #004383;
}
.pd-step.is-future {
  opacity: 0.6;
}
.pd-lost {
  display: flex;
  align-items: flex-start;
  padding: 10px 12px;
  margin-bottom: 8px;
  border-radius: 8px;
  background: #f1f3f5;
  color: #495057;
}
.pd-empty {
  border: 2px dashed #e0e0e0;
  border-radius: 8px;
}
.pd-inst-step {
  text-transform: none;
  letter-spacing: 0;
}
@media (max-width: 959.98px) {
  /* 避開全站左上角漢堡鈕 */
  .pd-header {
    padding-left: 58px;
  }
}
</style>
