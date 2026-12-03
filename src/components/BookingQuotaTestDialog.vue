<template>
  <v-dialog :model-value="modelValue" max-width="1080px" persistent scrollable :fullscreen="xs"
    content-class="mac-dialog-fit" @update:model-value="v => !v && close()">
    <v-card class="mac-sheet">
      <div class="mac-sheet-head">
        <v-icon size="18">mdi-test-tube</v-icon>
        <span class="qt-title">名額測試 · {{ batch?.bookingType }} 批次 {{ batch?.batchCode }}</span>
        <span class="mac-tag" :class="batch?.quotaMode === 'isolated' ? 'mac-tag--orange' : 'mac-tag--blue'">
          {{ batch?.quotaMode === 'isolated' ? '獨立名額' : '共用名額' }}
        </span>
        <button type="button" class="mac-sheet-close" title="關閉" :disabled="running" @click="close">
          <v-icon size="18">mdi-close</v-icon>
        </button>
      </div>

      <v-card-text class="qt-body">
        <div v-if="preparing" class="qt-center"><v-progress-circular indeterminate size="28" width="3" color="primary" /></div>
        <template v-else>
          <div class="qt-bar">
            <span class="mac-sheet-note">測試戶別 {{ testUnits.length ? `${testUnits.length} 戶輪流` : '—' }}</span>
            <template v-if="summary.total">
              <span class="mac-tag mac-tag--green">通過 {{ summary.pass }}</span>
              <span v-if="summary.fail" class="mac-tag mac-tag--red">失敗 {{ summary.fail }}</span>
              <span v-if="summary.error" class="mac-tag mac-tag--orange">錯誤 {{ summary.error }}</span>
              <span v-if="summary.skip" class="mac-tag">略過 {{ summary.skip }}</span>
            </template>
            <span class="qt-spacer" />
            <span v-if="running" class="mac-sheet-note">{{ phaseLabel }} {{ summary.done }}／{{ summary.total }}</span>
            <span v-else-if="elapsed" class="mac-sheet-note">用時 {{ elapsed }}</span>
            <div v-if="summary.total" class="mac-form-seg">
              <button type="button" class="mac-form-seg-btn" :class="{ 'is-active': filter === 'all' }" @click="filter = 'all'">全部</button>
              <button type="button" class="mac-form-seg-btn" :class="{ 'is-active': filter === 'issues' }" @click="filter = 'issues'">未通過</button>
            </div>
          </div>
          <v-progress-linear v-if="running" :model-value="progress" color="primary" height="3" rounded class="mb-3" />

          <div v-if="isOpenNow && !summary.total" class="mac-callout mac-callout--warning mb-3">
            <v-icon size="16">mdi-alert-outline</v-icon>
            <span>此批次開放預約中，測試期間時段會暫時額滿</span>
          </div>
          <div v-if="setupError || runError" class="mac-callout mac-callout--error mb-3">
            <v-icon size="16">mdi-alert-circle-outline</v-icon>
            <span>{{ setupError || runError }}</span>
          </div>
          <div v-if="!summary.total && !setupError && !slotCount" class="mac-sheet-note">此批次沒有設定時段</div>

          <template v-if="shownSlotCases.length">
            <div class="mac-sheet-label qt-section">各時段額滿後送出</div>
            <v-table class="mac-table qt-table" density="compact">
              <thead>
                <tr>
                  <th>日期</th><th>時段</th><th>結果</th><th>子選項</th><th>名額設定</th><th class="qt-num">可約</th>
                  <th class="qt-num">前台</th><th class="qt-num">成功</th><th>額滿後</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(c, i) in shownSlotCases" :key="c.key" :class="rowClass(c)">
                  <td>{{ i === 0 || shownSlotCases[i - 1].date !== c.date ? c.date : '' }}</td>
                  <td>{{ c.time }}</td>
                  <td class="qt-result"><ResultCell :item="c" /></td>
                  <td>{{ optionLabel(c) }}</td>
                  <td>{{ ruleLabel(c) }}</td>
                  <td class="qt-num">{{ c.expected }}</td>
                  <td class="qt-num">{{ remainingLabel(c.displayed) }}</td>
                  <td class="qt-num">{{ isDone(c) ? c.accepted : '' }}</td>
                  <td>{{ c.displayAfter === undefined ? '' : (isFullValue(c.displayAfter) ? '已額滿' : `尚餘 ${c.displayAfter}`) }}</td>
                </tr>
              </tbody>
            </v-table>
          </template>

          <template v-if="shownTotalCases.length">
            <div class="mac-sheet-label qt-section">跨日期總名額</div>
            <v-table class="mac-table qt-table" density="compact">
              <thead>
                <tr><th>子選項</th><th>結果</th><th class="qt-num">總名額</th><th class="qt-num">已約</th><th class="qt-num">可約</th><th class="qt-num">成功</th></tr>
              </thead>
              <tbody>
                <tr v-for="t in shownTotalCases" :key="t.key" :class="rowClass(t)">
                  <td>{{ optionLabel(t) }}</td>
                  <td class="qt-result"><ResultCell :item="t" /></td>
                  <td class="qt-num">{{ t.limit ?? '—' }}</td>
                  <td class="qt-num">{{ t.used }}</td>
                  <td class="qt-num">{{ t.expected }}</td>
                  <td class="qt-num">{{ isDone(t) && t.status !== 'skip' ? t.accepted : '' }}</td>
                </tr>
              </tbody>
            </v-table>
          </template>

          <template v-if="shownRaceCases.length">
            <div class="mac-sheet-label qt-section">同時搶最後一個名額</div>
            <v-table class="mac-table qt-table" density="compact">
              <thead>
                <tr><th>日期</th><th>時段</th><th>結果</th><th>子選項</th><th>名額依據</th><th class="qt-num">同時送出</th><th class="qt-num">成功</th></tr>
              </thead>
              <tbody>
                <tr v-for="r in shownRaceCases" :key="r.key" :class="rowClass(r)">
                  <td>{{ r.date }}</td>
                  <td>{{ r.time }}</td>
                  <td class="qt-result"><ResultCell :item="r" /></td>
                  <td>{{ optionLabel(r) }}</td>
                  <td>{{ BASIS_LABEL[r.basis] }}名額</td>
                  <td class="qt-num">{{ r.size }}</td>
                  <td class="qt-num">{{ isDone(r) && r.status !== 'skip' ? r.accepted : '' }}</td>
                </tr>
              </tbody>
            </v-table>
          </template>
        </template>
      </v-card-text>

      <div class="mac-sheet-foot">
        <button type="button" class="mac-btn" :disabled="running || preparing || cleaning" @click="cleanupNow">
          <v-icon size="15">mdi-broom</v-icon>{{ cleaning ? '清除中…' : '清除測試預約' }}
        </button>
        <span class="mac-spacer" />
        <button v-if="running" type="button" class="mac-btn mac-btn--danger" :disabled="stopRequested" @click="stopRequested = true">
          <v-icon size="15">mdi-stop</v-icon>{{ stopRequested ? '停止中…' : '停止' }}
        </button>
        <button v-else type="button" class="mac-btn mac-btn--primary" :disabled="!canStart" @click="start">
          <v-icon size="15">mdi-play</v-icon>{{ summary.total ? '重新測試' : '開始測試' }}
        </button>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, defineComponent, h, reactive, ref, watch } from 'vue';
import { useDisplay } from 'vuetify';
import { VProgressCircular } from 'vuetify/components';
import {
  cleanupTestBookings, fetchActiveAppointmentsForPreview, fetchAllUnitsForBooking, fetchProjectConfig,
  fetchRulesForBatch, getBookingSlots, initiateBookingConfirmation, quotaTestLock, saveBooking,
} from '@/api';
import { BASIS_LABEL, runQuotaTest, summarize } from '@/utils/bookingQuotaTest.js';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  batch: { type: Object, default: null },
  batches: { type: Array, default: () => [] },
  projectId: { type: String, required: true },
  projectName: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue']);
const { xs } = useDisplay();

const STATUS = {
  pass: { label: '通過', cls: 'mac-tag--green' },
  fail: { label: '失敗', cls: 'mac-tag--red' },
  error: { label: '錯誤', cls: 'mac-tag--orange' },
  skip: { label: '略過', cls: '' },
};
const ResultCell = defineComponent({
  props: { item: { type: Object, required: true } },
  setup(p) {
    return () => {
      const it = p.item;
      if (it.status === 'running') return h(VProgressCircular, { indeterminate: true, size: 14, width: 2, color: 'primary' });
      const s = STATUS[it.status];
      if (!s) return null;
      const title = it.status === 'pass' && it.rejectMessage ? `被擋：${it.rejectMessage}` : undefined;
      return h('div', [
        h('span', { class: ['mac-tag', s.cls], title }, s.label),
        ...(it.reasons || []).map(r => h('div', { class: 'qt-reason' }, r)),
      ]);
    };
  },
});

const preparing = ref(false);
const running = ref(false);
const cleaning = ref(false);
const stopRequested = ref(false);
const setupError = ref('');
const runError = ref('');
const filter = ref('all');
const elapsed = ref('');
const config = ref(null);
const rules = ref({});
// 每筆測試預約輪流用不同戶別：後端預約單 ID 含戶別與送出秒數，同戶同一秒送兩筆會互相覆蓋
const testUnits = ref([]);
const report = reactive({ phase: '', slotCases: [], totalCases: [], raceCases: [] });

const summary = computed(() => summarize(report));
const progress = computed(() => (summary.value.total ? (summary.value.done / summary.value.total) * 100 : 0));
const phaseLabel = computed(() => ({ prepare: '準備中', slots: '各時段', total: '總名額', race: '同時送出' }[report.phase] || ''));
const slotCount = computed(() => Object.values(rules.value).reduce((n, r) => n + Object.keys(r?.slots || {}).length, 0));

const menuMethods = computed(() => {
  const item = (config.value?.bookingMenu || []).find(m => m.title === props.batch?.bookingType && !m.deleted);
  return (item?.methods || []).filter(m => !m.deleted && m.title).map(m => ({
    method: m.title,
    subOptions: (m.subOptions || []).map(s => (typeof s === 'string' ? s : s?.title)).filter(Boolean),
  }));
});

const toDate = v => (v?.toDate ? v.toDate() : v?.seconds ? new Date(v.seconds * 1000) : v ? new Date(v) : null);
const isOpenNow = computed(() => {
  if (!props.batch || config.value?.isPublished === false) return false;
  const now = new Date();
  const s = toDate(props.batch.applicationStart);
  const e = toDate(props.batch.applicationEnd);
  return !!(s && e && s <= now && now <= e);
});

const canStart = computed(() => !preparing.value && !cleaning.value && !setupError.value && testUnits.value.length > 0 && slotCount.value > 0 && menuMethods.value.length > 0);

const isIssue = x => ['fail', 'error'].includes(x.status);
const shownSlotCases = computed(() => (filter.value === 'issues' ? report.slotCases.filter(isIssue) : report.slotCases));
const shownTotalCases = computed(() => (filter.value === 'issues' ? report.totalCases.filter(isIssue) : report.totalCases));
const shownRaceCases = computed(() => (filter.value === 'issues' ? report.raceCases.filter(isIssue) : report.raceCases));

const isDone = x => !['pending', 'running'].includes(x.status);
const isFullValue = v => v === 0 || v === null;
const optionLabel = x => (x.subOption ? `${x.method}／${x.subOption}` : x.method);
const remainingLabel = v => (v === null || v === undefined ? '未列出' : v === 0 ? '額滿' : v);
const ruleLabel = c => {
  const parts = [c.limit === 0 ? `${BASIS_LABEL[c.basis]}不開放` : `${BASIS_LABEL[c.basis]} ${c.limit}`];
  if (c.used) parts.push(`已約 ${c.used}`);
  if (c.maxCapacity) parts.push(`上限 ${c.maxCapacity}`);
  return parts.join(' · ');
};
const rowClass = x => ({ 'qt-row--fail': isIssue(x) });

function resetReport() {
  Object.assign(report, { phase: '', slotCases: [], totalCases: [], raceCases: [] });
  runError.value = '';
  elapsed.value = '';
  filter.value = 'all';
}

async function prepare() {
  resetReport();
  setupError.value = '';
  config.value = null;
  rules.value = {};
  testUnits.value = [];
  if (!props.batch) return;
  preparing.value = true;
  try {
    const [cfg, batchRules, units] = await Promise.all([
      fetchProjectConfig(props.projectId),
      fetchRulesForBatch(props.batch.id),
      fetchAllUnitsForBooking(props.projectName, props.projectId),
    ]);
    if (!cfg) throw new Error('讀取建案設定失敗');
    config.value = cfg;
    rules.value = batchRules || {};
    testUnits.value = [...new Set(Object.values(units?.data || {}).flat()
      .map(u => (typeof u === 'string' ? u : u?.unit)).filter(Boolean))];
    if (!testUnits.value.length) throw new Error('此建案沒有戶別，無法建立測試預約');
    if (!menuMethods.value.length) throw new Error(`預約選單找不到「${props.batch.bookingType}」的方式`);
  } catch (e) {
    setupError.value = e.message || String(e);
  } finally {
    preparing.value = false;
  }
}

const errorText = e => String(e?.message || e || '').replace(/^QUOTA_TEST_BUSY:\s*/, '');
const newRunId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// runId：同一建案一次只能跑一個名額測試，清除也只能清自己這次的
function buildApi(runId) {
  const pid = props.projectId;
  const { bookingType, batchCode } = props.batch;
  const units = testUnits.value;
  let next = 0;
  return {
    async slots({ method, subOption }) {
      const res = await getBookingSlots(props.projectName, units[0], bookingType, method, pid, subOption || '', pid, batchCode);
      if (res.status !== 'success') throw new Error(res.message || '讀取時段失敗');
      return res.data?.timeSlotsByDate || {};
    },
    appointments: () => fetchActiveAppointmentsForPreview(pid),
    async token() {
      const unitId = units[next++ % units.length];
      const r = await initiateBookingConfirmation({ projectId: pid, unitId, bookingType });
      if (r?.status !== 'success' || !r.token) throw new Error(r?.message || '取得確認憑證失敗');
      return { token: r.token, unitId };
    },
    async save(c, { token, unitId }) {
      const r = await saveBooking({
        projectId: pid,
        devBypass: pid,
        bookingData: {
          projectName: props.projectName, unitId, address: '', name: '名額測試', phone: '0900000000', email: '',
          idNumber: pid, bookingType, bookingDate: c.date, bookingTimeSlot: c.time, bookingMethod: c.method,
          subOption: c.subOption || '', companyName: '', confirmationToken: token,
          isTest: true, quotaTest: true, testBatchCode: batchCode,
        },
      });
      if (r.status === 'success') return { ok: true };
      return { ok: false, quota: /SLOT_FULL/.test(r.message || ''), message: r.message };
    },
    async cleanup() {
      const r = await cleanupTestBookings(pid, runId);
      if (r?.status !== 'success') throw new Error(r?.message || '清除測試預約失敗');
    },
    async heartbeat() {
      const r = await quotaTestLock(pid, runId, 'renew');
      if (r?.status !== 'success') throw new Error(r?.message || '無法取得測試執行權');
    },
    release: () => quotaTestLock(pid, runId, 'release'),
  };
}

async function start() {
  if (!canStart.value) return;
  resetReport();
  running.value = true;
  stopRequested.value = false;
  const t0 = Date.now();
  const api = buildApi(newRunId());
  try {
    await runQuotaTest({
      batch: props.batch,
      batches: props.batches.length ? props.batches : [props.batch],
      groups: config.value?.bookingCapacityGroups || [],
      rules: rules.value,
      menuMethods: menuMethods.value,
      api,
      report,
      shouldStop: () => stopRequested.value,
    });
  } catch (e) {
    const busy = /QUOTA_TEST_BUSY/.test(e?.message || '');
    runError.value = busy ? errorText(e) : `測試中斷：${errorText(e)}`;
    for (const list of [report.slotCases, report.totalCases, report.raceCases]) {
      list.forEach(x => { if (!isDone(x)) x.status = 'skip'; });
    }
    if (!busy) {
      try { await api.cleanup(); } catch (cleanupErr) {
        runError.value += '；清除測試預約失敗，請按「清除測試預約」';
      }
    }
  } finally {
    await api.release().catch(() => {});
    const sec = Math.round((Date.now() - t0) / 1000);
    elapsed.value = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
    running.value = false;
    stopRequested.value = false;
  }
}

async function cleanupNow() {
  cleaning.value = true;
  try {
    await buildApi(newRunId()).cleanup();
    runError.value = '';
  } catch (e) {
    runError.value = errorText(e);
  } finally {
    cleaning.value = false;
  }
}

function close() {
  if (running.value) return;
  emit('update:modelValue', false);
}

watch(() => [props.modelValue, props.batch?.id], ([open]) => { if (open) prepare(); }, { immediate: true });
</script>

<style scoped>
.qt-title { min-width: 0; overflow-wrap: anywhere; }
.qt-body { padding: 14px 16px !important; }
.qt-center { display: flex; justify-content: center; padding: 40px 0; }
.qt-bar { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
.qt-spacer { flex: 1 1 auto; }
.qt-section { margin-top: 14px; }
.qt-table { border: 1px solid rgba(0, 0, 0, 0.08); border-radius: 8px; overflow: hidden; }
.qt-table :deep(th), .qt-table :deep(td) { white-space: nowrap; }
.qt-table :deep(td.qt-result) { white-space: normal; min-width: 180px; padding-top: 6px !important; padding-bottom: 6px !important; }
.qt-table :deep(.qt-num) { text-align: right; }
.qt-table :deep(.qt-reason) { margin-top: 3px; font-size: 12px; line-height: 1.4; color: #b3261b; }
.qt-table :deep(tr.qt-row--fail > td) { background: rgba(214, 45, 32, 0.05); }
</style>
