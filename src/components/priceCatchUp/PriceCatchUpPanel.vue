<template>
  <!-- 退戶補調價：列出成交期間錯過的調價，逐項勾選並即時顯示調整前後與價差（辦理退戶、退戶記錄共用） -->
  <div class="pcu">
    <div v-for="step in viewSteps" :key="step.id" class="pcu-step">
      <div class="pcu-step-head">
        <input
          v-if="step.selectable"
          type="checkbox"
          class="mac-check"
          :checked="step.allPicked"
          :indeterminate.prop="step.somePicked && !step.allPicked"
          :aria-label="`${step.title} 全部`"
          @change="toggleStep(step, $event.target.checked)"
        >
        <span class="pcu-step-title">{{ step.title }}</span>
        <span v-if="!step.manual" class="pcu-step-sub">{{ step.summary }}</span>
        <button v-if="step.manual" type="button" class="mac-icon-btn pcu-step-remove" aria-label="移除" @click="removeManual(step.id)">
          <v-icon size="16">mdi-close</v-icon>
        </button>
      </div>

      <div v-if="step.manual" class="pcu-manual">
        <select v-model="step.form.house.mode" class="mac-form-input mac-form-select pcu-manual-mode" aria-label="調整方式">
          <option v-for="m in MANUAL_HOUSE_MODES" :key="m" :value="m">{{ MODE_LABEL[m] }}</option>
        </select>
        <label v-for="kind in PRICE_KINDS" :key="kind" class="pcu-field">
          <span>房屋{{ KIND_LABEL[kind] }}</span>
          <span class="mac-form-input mac-form-unit pcu-num">
            <input v-model="step.form.house[kind]" type="number" step="any" inputmode="decimal" :aria-label="`房屋${KIND_LABEL[kind]}`">
            <span>{{ HOUSE_MODE_UNIT[step.form.house.mode] }}</span>
          </span>
        </label>
        <template v-if="spots.length">
          <label v-for="kind in PRICE_KINDS" :key="`p-${kind}`" class="pcu-field">
            <span>車位{{ KIND_LABEL[kind] }}</span>
            <span class="mac-form-input mac-form-unit pcu-num">
              <input v-model="step.form.parking[kind]" type="number" step="any" inputmode="decimal" :aria-label="`車位${KIND_LABEL[kind]}`">
              <span>萬</span>
            </span>
          </label>
        </template>
      </div>

      <table v-if="step.items.length" class="pcu-table">
        <thead>
          <tr>
            <th class="pcu-col-check"></th>
            <th>項目</th>
            <th class="num">調整前</th>
            <th class="num">調整後</th>
            <th class="num">價差</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in step.items" :key="item.key" :class="{ 'is-off': !item.picked }">
            <td class="pcu-col-check">
              <input
                v-if="!item.skip"
                type="checkbox"
                class="mac-check"
                :checked="item.picked"
                :aria-label="itemLabel(item)"
                @change="toggleItem(step.id, item.key, $event.target.checked)"
              >
            </td>
            <td class="pcu-item">{{ itemLabel(item) }}</td>
            <template v-if="item.skip">
              <td colspan="3" class="pcu-skip">{{ item.skip }}</td>
            </template>
            <template v-else>
              <td class="num">{{ fmt(item.from) }}</td>
              <td class="num pcu-to">{{ fmt(item.to) }}</td>
              <td class="num pcu-delta" :class="{ 'is-minus': item.to < item.from }">{{ fmtSigned(item.to - item.from) }}</td>
            </template>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="pcu-actions">
      <button type="button" class="mac-link-btn" @click="addManual">＋新增調整</button>
      <span v-if="noSaleDate && steps.length" class="mac-tag mac-tag--orange">無成交日期</span>
    </div>

    <div v-if="result.totals.length" class="pcu-total">
    <table class="pcu-table pcu-table--total">
      <thead>
        <tr>
          <th>合計</th>
          <th class="num">原價</th>
          <th class="num">補後</th>
          <th class="num">價差</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="t in result.totals" :key="t.key">
          <td class="pcu-item">{{ itemLabel(t) }}</td>
          <td class="num">{{ fmt(t.from) }}</td>
          <td class="num pcu-to">{{ fmt(t.to) }}</td>
          <td class="num pcu-delta" :class="{ 'is-minus': t.delta < 0 }">{{ fmtSigned(t.delta) }}</td>
        </tr>
      </tbody>
    </table>
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { PRICE_KINDS, KIND_LABEL } from '@/utils/scheduledPricePlan';
import {
  MANUAL_HOUSE_MODES, HOUSE_MODE_UNIT, itemLabel, applyCatchUpSteps, normalizeManualStep,
} from '@/utils/priceCatchUp';

const props = defineProps({
  unit: { type: Object, required: true },
  spots: { type: Array, default: () => [] },
  // 後端列出的錯過調價：[{ id, jobId, at, summary, config, done }]
  steps: { type: Array, default: () => [] },
  // 沒有成交日期：無法確定成交期間，預設不勾
  noSaleDate: { type: Boolean, default: false },
});
// 送出內容：{ steps, expect, count }；沒有任何要補的項目時 steps 為空陣列
const emit = defineEmits(['update:modelValue']);

const MODE_LABEL = { perPing: '每坪', perUnit: '每戶', percent: '百分比' };
const EMPTY_CONFIG = { house: { mode: 'perPing', list: null, floor: null } };

const off = reactive({}); // 步驟 id → 取消的項目 key
const manuals = ref([]); // [{ id, form: { house: { mode, list, floor }, parking: { list, floor } } }]
let manualSeq = 0;

const offOf = (id) => off[id] || [];

const calcSteps = computed(() => [
  ...props.steps.map(s => ({ ...s, off: offOf(s.id) })),
  ...manuals.value.map(m => ({ id: m.id, config: normalizeManualStep(m.form) || EMPTY_CONFIG, off: offOf(m.id) })),
]);
const result = computed(() => applyCatchUpSteps(props.unit, props.spots, calcSteps.value));

const pad2 = (n) => String(n).padStart(2, '0');
function fmtTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
const fmt = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('zh-TW', { maximumFractionDigits: 2 }));
function fmtSigned(n) {
  const v = Math.round(n * 100) / 100;
  return `${v > 0 ? '+' : ''}${v.toLocaleString('zh-TW', { maximumFractionDigits: 2 })}`;
}

const viewSteps = computed(() => result.value.steps.map((r, i) => {
  const source = i < props.steps.length ? props.steps[i] : null;
  const manual = source ? null : manuals.value[i - props.steps.length];
  const pickable = r.items.filter(it => !it.skip);
  return {
    id: r.id,
    manual: !!manual,
    form: manual ? manual.form : null,
    title: manual ? '手動調整' : fmtTime(source.at),
    summary: source ? source.summary : '',
    items: r.items,
    selectable: pickable.length > 0,
    allPicked: pickable.length > 0 && pickable.every(it => it.picked),
    somePicked: pickable.some(it => it.picked),
  };
}));

function toggleItem(stepId, key, picked) {
  const list = offOf(stepId).filter(k => k !== key);
  off[stepId] = picked ? list : [...list, key];
}

function toggleStep(step, picked) {
  off[step.id] = picked ? [] : step.items.filter(it => !it.skip).map(it => it.key);
}

function addManual() {
  manualSeq += 1;
  manuals.value.push({
    id: `manual-${manualSeq}`,
    form: { house: { mode: 'perPing', list: '', floor: '' }, parking: { list: '', floor: '' } },
  });
}

function removeManual(id) {
  manuals.value = manuals.value.filter(m => m.id !== id);
  delete off[id];
}

// 沒有成交日期時無法確定哪些調價發生在成交期間，預設全部不勾
watch(() => props.steps, (steps) => {
  Object.keys(off).forEach(k => { if (!manuals.value.some(m => m.id === k)) delete off[k]; });
  if (!props.noSaleDate) return;
  const all = applyCatchUpSteps(props.unit, props.spots, steps);
  all.steps.forEach(s => { off[s.id] = s.items.filter(it => !it.skip).map(it => it.key); });
}, { immediate: true });

watch(result, (r) => {
  const steps = [];
  r.steps.forEach((s, i) => {
    if (!s.items.some(it => it.picked)) return;
    const stepOff = s.items.filter(it => !it.picked && !it.skip).map(it => it.key);
    if (i < props.steps.length) steps.push({ jobId: props.steps[i].jobId, off: stepOff });
    else steps.push({ manual: normalizeManualStep(manuals.value[i - props.steps.length].form), off: stepOff });
  });
  emit('update:modelValue', {
    steps,
    expect: Object.fromEntries(r.totals.map(t => [t.key, t.to])),
    count: r.totals.length,
  });
}, { immediate: true });
</script>

<style scoped>
.pcu { display: flex; flex-direction: column; gap: 10px; font-size: 13px; color: #1d1d1f; }
.pcu-step {
  background: #fff;
  border-radius: 10px;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08), 0 0.5px 1.5px rgba(0, 0, 0, 0.05);
  overflow: hidden;
}
.pcu-step-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 10px;
  min-height: 40px;
  padding: 7px 12px;
  background: #f6f6f8;
}
.pcu-step-title { font-weight: 600; white-space: nowrap; font-variant-numeric: tabular-nums; }
.pcu-step-sub { flex: 1 1 160px; min-width: 0; color: #6e6e73; overflow-wrap: anywhere; }
.pcu-step-remove { margin-left: auto; }

.pcu-manual {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 10px 12px;
  border-top: 1px solid #ececf0;
}
.pcu-manual-mode { flex: 0 0 auto; width: 96px; }
.pcu-field { display: inline-flex; align-items: center; gap: 6px; white-space: nowrap; color: #6e6e73; }
.pcu-num { flex: 0 0 auto; width: 112px; }
.pcu-num input { width: 100%; text-align: right; }

.pcu-table { width: 100%; border-collapse: collapse; }
.pcu-table th {
  padding: 6px 10px;
  border-top: 1px solid #ececf0;
  color: #6e6e73;
  font-size: 11.5px;
  font-weight: 600;
  text-align: left;
  white-space: nowrap;
}
.pcu-table td { padding: 6px 10px; border-top: 1px solid #f0f0f3; vertical-align: middle; }
.pcu-table .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pcu-col-check { width: 34px; padding-right: 0 !important; }
.pcu-item { font-weight: 500; overflow-wrap: anywhere; }
.pcu-to { font-weight: 600; }
.pcu-delta { color: #1f7a36; font-weight: 600; }
.pcu-delta.is-minus { color: #d70015; }
.pcu-skip { color: #9a5b00; text-align: right; }
.pcu-table tr.is-off td:not(.pcu-col-check) { color: #aeaeb2; }
.pcu-table tr.is-off .pcu-delta { color: #aeaeb2; }

.pcu-actions { display: flex; align-items: center; gap: 10px; min-height: 24px; }

.pcu-total {
  background: #fff;
  border-radius: 10px;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08), 0 0.5px 1.5px rgba(0, 0, 0, 0.05);
  overflow: hidden;
}
.pcu-table--total th { border-top: 0; background: #f6f6f8; }

@media (max-width: 600px) {
  .pcu-table th, .pcu-table td { padding: 6px 7px; }
  .pcu-field { flex: 1 1 100%; justify-content: space-between; }
  .pcu-num { width: 140px; }
  .pcu-manual-mode { width: 100%; }
}
</style>
