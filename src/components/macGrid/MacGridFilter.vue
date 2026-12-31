<template>
  <div class="mgf" @keydown.enter="onEnter">
    <template v-if="col.filterKind === 'set'">
      <input ref="firstInput" v-model="search" class="mac-form-input mgf-search" placeholder="搜尋…" autocomplete="off" aria-label="搜尋">
      <div class="mgf-list">
        <label v-if="shown.length" class="mgf-item">
          <input type="checkbox" class="mac-check" :checked="allChecked" :indeterminate.prop="!allChecked && someChecked" @change="toggleAll">
          <span>{{ search ? '全選搜尋結果' : '全選' }}</span>
        </label>
        <label v-for="o in shown" :key="String(o.key)" class="mgf-item" :class="{ 'is-blank': o.key === null }">
          <input type="checkbox" class="mac-check" :checked="isChecked(o.key)" @change="toggle(o.key)">
          <span>{{ o.label }}</span>
        </label>
        <div v-if="!shown.length" class="mgf-empty">沒有相符項目</div>
      </div>
      <div class="mgf-foot">
        <button v-if="search && shown.length" type="button" class="mac-btn mac-btn--sm" @click="onlyShown">只選搜尋結果</button>
        <span class="mgf-spacer"></span>
        <button type="button" class="mac-btn mac-btn--sm" :disabled="!model" @click="reset">重設</button>
      </div>
    </template>

    <template v-else>
      <div v-for="(f, i) in visibleForms" :key="i" class="mgf-cond">
        <div v-if="i === 1" class="mac-form-seg mgf-op">
          <button type="button" class="mac-form-seg-btn" :class="{ 'is-active': operator === 'AND' }" @click="setOperator('AND')">且</button>
          <button type="button" class="mac-form-seg-btn" :class="{ 'is-active': operator === 'OR' }" @click="setOperator('OR')">或</button>
        </div>
        <select v-model="f.type" class="mac-form-input mac-form-select" aria-label="條件" @change="apply">
          <option v-for="t in CONDITION_TYPES[col.filterKind]" :key="t.value" :value="t.value">{{ t.title }}</option>
        </select>
        <template v-if="!needsNoInput(f.type)">
          <template v-if="col.filterKind === 'date'">
            <MacDateInput v-model="f.from" class="mgf-date" :aria-label="`${col.label} 日期`" @update:model-value="apply" />
            <MacDateInput v-if="f.type === 'inRange'" v-model="f.to" class="mgf-date" :aria-label="`${col.label} 結束日期`" @update:model-value="apply" />
          </template>
          <template v-else>
            <input :ref="i === 0 ? setFirst : undefined" v-model="f.from" class="mac-form-input" :inputmode="col.filterKind === 'number' ? 'decimal' : undefined" autocomplete="off" aria-label="條件內容" @input="applySoon">
            <input v-if="f.type === 'inRange'" v-model="f.to" class="mac-form-input" inputmode="decimal" autocomplete="off" aria-label="條件內容（到）" @input="applySoon">
          </template>
        </template>
      </div>
      <div class="mgf-foot">
        <span class="mgf-spacer"></span>
        <button type="button" class="mac-btn mac-btn--sm" :disabled="!model" @click="reset">重設</button>
      </div>
    </template>
  </div>
</template>

<script setup>
/** 一欄的篩選內容（表頭浮層與右側面板共用）；調整後立即套用 */
import { computed, inject, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import MacDateInput from '@/components/MacDateInput.vue';
import { CONDITION_TYPES, conditionForm, joinConditions, makeCondition, needsNoInput } from './gridFilter';

const props = defineProps({
  col: { type: Object, required: true },
  autofocus: { type: Boolean, default: false },
});
const emit = defineEmits(['close']);
const grid = inject('macGrid');

const model = computed(() => grid.filterModel.value[props.col.colId] || null);
const setModel = (m) => { lastSent = m; grid.setColumnFilter(props.col.colId, m); };
let lastSent;

const firstInput = ref(null);
const setFirst = (el) => { firstInput.value = el; };
onMounted(() => { if (props.autofocus) firstInput.value?.focus({ preventScroll: true }); });

// ───── 勾選值 ─────
const search = ref('');
const isSet = computed(() => props.col.filterKind === 'set');
const options = computed(() => (isSet.value ? grid.filterOptions(props.col) : [])); // 其他欄篩選後還看得到的值
const allKeys = computed(() => (isSet.value ? grid.filterKeys(props.col) : [])); // 全部資料的值
const shown = computed(() => {
  const q = search.value.trim().toLowerCase();
  return q ? options.value.filter(o => o.label.toLowerCase().includes(q)) : options.value;
});
const checked = computed(() => new Set(model.value ? model.value.values : allKeys.value));
const isChecked = (key) => checked.value.has(key);
const allChecked = computed(() => shown.value.length > 0 && shown.value.every(o => isChecked(o.key)));
const someChecked = computed(() => shown.value.some(o => isChecked(o.key)));

const applySet = (keys) => {
  const values = [...keys];
  setModel(allKeys.value.every(k => keys.has(k)) ? null : { filterType: 'set', values });
};
const toggle = (key) => {
  const next = new Set(checked.value);
  if (!next.delete(key)) next.add(key);
  applySet(next);
};
const toggleAll = () => {
  const next = new Set(checked.value);
  const on = !allChecked.value;
  shown.value.forEach(o => (on ? next.add(o.key) : next.delete(o.key)));
  applySet(next);
};
const onlyShown = () => applySet(new Set(shown.value.map(o => o.key)));

// ───── 條件 ─────
const forms = reactive([{ type: '', from: '', to: '' }, { type: '', from: '', to: '' }]);
const operator = ref('AND');
const load = (m) => {
  const list = m?.conditions || (m ? [m] : []);
  forms.forEach((f, i) => Object.assign(f, conditionForm(props.col.filterKind, list[i])));
  operator.value = m?.operator || 'AND';
};
if (!isSet.value) load(model.value);
// 外面改了條件（表頭輸入、清除篩選）才重載，自己送出的不動輸入框
watch(model, (m) => { if (!isSet.value && m !== lastSent) load(m); });

const conditions = computed(() => forms.map(f => makeCondition(props.col.filterKind, f)));
const visibleForms = computed(() => (conditions.value[0] ? forms : forms.slice(0, 1)));
let timer = null;
const apply = () => {
  clearTimeout(timer);
  timer = null;
  const list = conditions.value[0] ? conditions.value : [];
  setModel(joinConditions(props.col.filterKind, list, operator.value));
};
const applySoon = () => {
  clearTimeout(timer);
  timer = setTimeout(apply, 250);
};
const setOperator = (op) => { operator.value = op; apply(); };

const reset = () => {
  clearTimeout(timer);
  timer = null;
  search.value = '';
  setModel(null);
  if (!isSet.value) load(null);
};
// Enter：勾選清單有搜尋文字時只留搜尋結果；條件立即套用
const onEnter = (e) => {
  if (e.isComposing || e.keyCode === 229 || !(e.target instanceof HTMLInputElement) || e.target.type === 'checkbox') return;
  e.preventDefault();
  if (isSet.value) {
    if (search.value && shown.value.length) onlyShown();
  } else apply();
  emit('close', true);
};
onBeforeUnmount(() => { if (timer) apply(); });
</script>

<style scoped>
.mgf { display: flex; flex-direction: column; gap: 8px; width: 232px; padding: 10px; box-sizing: border-box; }
.mgf-search { flex: none; width: 100%; }
.mgf-list { max-height: 252px; margin: 0 -4px; overflow-y: auto; overscroll-behavior: contain; }
.mgf-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 5px 6px;
  border-radius: 6px;
  line-height: 1.4;
  cursor: pointer;
}
.mgf-item:hover { background: #f2f2f5; }
.mgf-item .mac-check { flex: none; margin-top: 1px; }
.mgf-item span { min-width: 0; overflow-wrap: anywhere; }
.mgf-item.is-blank span { color: #6e6e73; }
.mgf-empty { padding: 14px 6px; color: #8e8e93; text-align: center; }
.mgf-cond { display: flex; flex-direction: column; gap: 6px; }
.mgf-cond .mac-form-input { flex: none; width: 100%; box-sizing: border-box; }
.mgf-cond :deep(.mgf-date), .mgf-date { max-width: none; }
.mgf-op { align-self: flex-start; }
.mgf-foot { display: flex; align-items: center; gap: 6px; }
.mgf-spacer { flex: 1; }
@media (pointer: coarse) {
  .mgf { width: min(300px, calc(100vw - 16px)); }
  .mgf .mac-form-input { height: 36px; font-size: 16px; }
  .mgf-item { padding: 9px 6px; }
}
</style>
