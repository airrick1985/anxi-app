<template>
  <section class="sales-filter-panel" :class="{ 'is-sheet': sheet }" aria-label="篩選戶別">
    <div class="filter-groups" role="group" aria-label="篩選分類">
      <button
        v-for="group in groups" :key="group.key" type="button"
        :aria-pressed="selected === group.key" @click="selected = group.key"
      >
        <v-icon v-if="!sheet" size="18">{{ group.icon }}</v-icon>
        {{ group.label }}
        <span v-if="group.count">{{ group.count }}</span>
      </button>
    </div>

    <!-- 內容區自己捲動，往下滑時不觸發外層底部面板的關閉手勢。 -->
    <div :key="selected" class="filter-body" @touchstart.stop>
      <div v-if="sheet && values.keyword" class="search-condition">
        <v-icon size="18">mdi-magnify</v-icon>
        <span>{{ values.keyword }}</span>
        <button type="button" aria-label="移除搜尋" @click="update({ keyword: '' })"><v-icon size="18">mdi-close</v-icon></button>
      </div>

      <div v-if="selected === 'unit' && !quote" class="status-row" role="group" aria-label="銷控狀態">
        <div class="status-label">銷控狀態 <small>可複選</small></div>
        <div class="status-choices">
          <button
            type="button" class="all-statuses" role="checkbox"
            :aria-checked="statusSelection.all || (statusSelection.count ? 'mixed' : false)"
            @click="update({ statuses: statusSelection.next })"
          >
            <v-icon size="17">{{ statusSelection.all ? 'mdi-checkbox-marked' : statusSelection.count ? 'mdi-minus-box' : 'mdi-checkbox-blank-outline' }}</v-icon>
            {{ statusSelection.all ? '取消全選' : '全選' }}
          </button>
          <button
            v-for="status in options.statuses" :key="status" type="button"
            :aria-pressed="values.statuses.includes(status)" @click="toggleStatus(status)"
          >
            <v-icon v-if="values.statuses.includes(status)" size="16">mdi-check</v-icon>
            <span v-else class="dot" :style="{ backgroundColor: statusColors.get(status) }"></span>
            {{ status === '(無)' ? '無狀態' : status }}
          </button>
        </div>
      </div>

      <div class="fields" :class="[selected, { quote }]">
        <template v-for="field in currentFields" :key="field.key">
          <SalesFilterSelect
            v-if="field.type === 'multi'"
            :field="field" :items="options[field.key]" :model-value="values[field.key]"
            @update:model-value="value => update({ [field.key]: value })"
          />

          <label v-else-if="field.type === 'toggle'" class="custom-quote">
            <input type="checkbox" :checked="values[field.key]" @change="update({ [field.key]: $event.target.checked })">
            只看{{ field.label }}
          </label>

          <v-text-field
            v-else-if="field.type === 'text'"
            :label="field.label" :model-value="values[field.key]" clearable hide-details
            color="primary" variant="outlined" rounded="lg" density="compact"
            @update:model-value="value => update({ [field.key]: value || '' }, true)"
          />

          <div v-else class="range" :class="{ invalid: field.reversed }" role="group" :aria-label="field.label">
            <div class="range-label">
              {{ field.label }}
              <small v-if="field.unit">{{ field.unit }}</small>
              <button v-if="field.text" type="button" :aria-label="'清除' + field.label" @click="update(emptyFilter(field))">
                <v-icon size="17">mdi-close-circle-outline</v-icon>
              </button>
            </div>
            <div class="bounds">
              <template v-for="(bound, i) in field.bounds" :key="bound.key">
                <span v-if="i" aria-hidden="true">至</span>
                <input
                  :value="values[bound.key]" :type="field.type"
                  :inputmode="field.unit ? 'decimal' : undefined"
                  :step="field.unit ? 'any' : undefined"
                  :aria-label="field.label + bound.label" :placeholder="bound.label"
                  :aria-invalid="field.reversed"
                  @input="update({ [bound.key]: $event.target.value }, field.type === 'number')"
                >
              </template>
            </div>
            <div v-if="field.reversed" role="alert">{{ field.unit ? '最低值不能大於最高值' : '開始日期不能晚於結束日期' }}</div>
          </div>
        </template>
      </div>
    </div>

    <div class="filter-actions">
      <span v-if="!sheet" role="status" class="match-total" :class="{ empty: !matched }">
        <template v-if="pending">篩選中…</template>
        <template v-else-if="matched">符合 <strong>{{ matched }}</strong> / {{ total }} 戶</template>
        <template v-else>無符合戶別</template>
      </span>
      <button type="button" class="reset" :disabled="!active.length && !pending" @click="emit('clear')">清除全部</button>
      <button type="button" class="done" @click="emit('close')">
        <template v-if="sheet">
          <span aria-live="polite">{{ pending ? '查看結果' : matched ? '查看 ' + matched + ' 戶' : '無符合戶別' }}</span>
        </template>
        <template v-else>收合 <v-icon size="18">mdi-chevron-up</v-icon></template>
      </button>
    </div>
  </section>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import SalesFilterSelect from './SalesFilterSelect.vue';
import { emptyFilter, filterRange, filterSelection } from '@/utils/salesFilters';

const props = defineProps({
  sheet: Boolean,
  values: { type: Object, required: true },
  fields: { type: Array, required: true },
  active: { type: Array, required: true },
  options: { type: Object, required: true },
  statusColors: { type: Map, required: true },
  pending: Boolean,
  matched: { type: Number, required: true },
  total: { type: Number, required: true },
});
const emit = defineEmits(['update', 'clear', 'close']);
const update = (patch, defer = false) => emit('update', patch, defer);
const selected = ref('unit');
const statusSelection = computed(() => filterSelection(props.values.statuses, props.options.statuses));
const quote = computed(() => !props.fields.some(f => f.key === 'statuses'));
const groups = computed(() => [
  { key: 'unit', label: quote.value ? '戶別' : '戶別狀態', icon: 'mdi-office-building-outline' },
  { key: 'price', label: '坪數價格', icon: 'mdi-cash-multiple' },
  ...(quote.value ? [] : [{ key: 'people', label: '人員日期', icon: 'mdi-account-clock-outline' }]),
].map(group => ({ ...group, count: props.active.filter(f => f.group === group.key).length })));
watch(quote, () => { selected.value = 'unit'; });

const currentFields = computed(() => props.fields
  .filter(f => f.group === selected.value && f.key !== 'statuses')
  .map(field => {
    if (!['number', 'date'].includes(field.type)) return field;
    const bounds = field.type === 'date'
      ? [{ key: field.key + 'Start', label: '開始' }, { key: field.key + 'End', label: '結束' }]
      : [{ key: field.key + 'Min', label: '最低' }, { key: field.key + 'Max', label: '最高' }];
    return { ...field, ...filterRange(field, props.values), bounds };
  }));

function toggleStatus(status) {
  const current = props.values.statuses;
  update({ statuses: current.includes(status) ? current.filter(s => s !== status) : [...current, status] });
}
</script>

<style scoped>
.sales-filter-panel {
  --accent: rgb(var(--v-theme-primary));
  --tint: rgba(var(--v-theme-primary), .08);
  --line: #d5dfea;
  --secondary: #586d86;
  display: grid;
  grid-template-columns: 1fr auto;
  grid-template-rows: auto minmax(0, 1fr);
  min-height: 0;
  background: white;
  border-radius: 14px;
  border: 1px solid var(--line);
  box-shadow: 0 2px 5px #17365809;
  color: #233b56;
  font-size: 14px;
}
button, .filter-groups, .filter-actions, .status-row, .status-choices, .custom-quote, .range-label, .search-condition {
  display: flex;
  align-items: center;
  gap: 6px;
}
button {
  justify-content: center;
  font-weight: 600;
  border-radius: 8px;
  min-height: 34px;
  padding: 0 12px;
}
button:focus-visible, .bounds input:focus {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}
button:disabled { opacity: .45; cursor: default; }
@media (hover: hover) {
  button:not(:disabled):hover { background: var(--tint); color: var(--accent); }
}
.filter-groups, .filter-actions { padding: 9px 16px; }
.filter-groups button { color: var(--secondary); }
.filter-groups button[aria-pressed="true"] { color: var(--accent); background: var(--tint); }
.filter-groups span {
  font-size: 12px;
  padding: 0 5px;
  border-radius: 6px;
  color: white;
  background: var(--accent);
}
.filter-actions { grid-area: 1 / 2; }
.match-total { color: var(--secondary); font-variant-numeric: tabular-nums; }
.match-total strong { font-size: 17px; color: var(--accent); }
.match-total.empty, .invalid [role="alert"] { color: #b0431f; }
.reset { color: var(--secondary); }
.done { color: var(--accent); background: var(--tint); }
.filter-body {
  grid-column: 1 / -1;
  overflow-y: auto;
  overscroll-behavior: contain;
  padding: 16px;
  border-top: 1px solid #e7ecf3;
  container-type: inline-size;
}
.status-row { gap: 16px; margin-bottom: 16px; }
.status-label { font-weight: 600; flex: none; }
small { font-size: 12px; font-weight: 400; color: var(--secondary); }
.status-choices { flex-wrap: wrap; gap: 8px; }
.status-choices button {
  border: 1px solid var(--line);
  border-radius: 20px;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.status-choices .all-statuses { color: var(--accent); border-style: dashed; }
.status-choices button[aria-pressed="true"] {
  background: var(--tint);
  border-color: var(--accent);
  color: var(--accent);
  font-weight: 700;
}
.dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #b4c2d3;
  box-shadow: inset 0 0 0 1px #0001;
}
.fields {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 14px;
}
.fields.unit:not(.quote) { grid-template-columns: repeat(3, minmax(0, 1fr)) auto; }
.fields.people { grid-template-columns: repeat(2, minmax(0, 1fr)); padding-top: 4px; }
.fields.price:not(.quote) { grid-template-columns: repeat(4, minmax(0, 1fr)); }
.fields :deep(.v-field__outline) { color: #8698ae; }
.fields :deep(.v-field--focused .v-field__outline) { color: var(--accent); }
.fields :deep(.v-autocomplete__selection), .fields :deep(.v-select__selection) { min-width: 0; max-width: 90%; }
.search-condition span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.custom-quote { cursor: pointer; min-height: 40px; gap: 9px; }
.custom-quote input { width: 18px; height: 18px; accent-color: var(--accent); }
.range-label { height: 28px; font-weight: 600; margin-bottom: 4px; }
.range-label button { min-height: 28px; width: 32px; margin-left: auto; color: var(--secondary); }
.bounds {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
  gap: 8px;
  align-items: center;
}
.bounds span { color: var(--secondary); font-size: 13px; }
.bounds input {
  border: 1px solid #b7c4d2;
  border-radius: 8px;
  height: 40px;
  min-width: 0;
  width: 100%;
  padding: 0 10px;
  font-size: 15px;
  color: inherit;
  background: white;
  appearance: none;
}
.bounds input::-webkit-inner-spin-button { appearance: none; }
.bounds input::placeholder { color: #718196; }
.invalid input { border-color: #b0431f; }
.invalid [role="alert"] { font-size: 13px; margin-top: 4px; }
.search-condition { background: var(--tint); padding-left: 12px; border-radius: 8px; margin-bottom: 12px; }
.search-condition button { margin-left: auto; }
.sales-filter-panel.is-sheet {
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: auto minmax(0, 1fr) auto;
  border: none;
  box-shadow: none;
  flex: 0 1 340px;
  margin: 0 -16px;
}
.is-sheet .filter-groups { gap: 4px; padding: 0 12px 10px; }
.is-sheet .filter-groups button { flex: 1; min-height: 44px; padding: 0; gap: 3px; }
.is-sheet .filter-actions { grid-area: auto; border-top: 1px solid #e7ecf3; padding: 12px 16px 0; gap: 12px; }
.is-sheet .filter-actions button { min-height: 46px; border-radius: 11px; font-size: 16px; }
.is-sheet .done { flex: 1; background: var(--accent); color: white; }
.is-sheet .status-choices button, .is-sheet .custom-quote { min-height: 44px; }
.is-sheet .bounds input, .is-sheet :deep(.v-field input) { font-size: 16px; }
.is-sheet .bounds input { height: 46px; }
.is-sheet :deep(.v-field) { --v-input-control-height: 48px; }
.is-sheet .range-label button { min-height: 36px; width: 40px; }
@container (max-width: 910px) {
  .fields.price:not(.quote), .fields.unit:not(.quote) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@container (max-width: 650px) {
  .fields.people, .fields.price, .fields.price:not(.quote) { grid-template-columns: minmax(0, 1fr); }
  .fields.unit, .fields.unit:not(.quote) { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .tags, .custom-quote { grid-column: 1 / -1; }
  .status-row { flex-direction: column; align-items: stretch; gap: 10px; margin-bottom: 20px; }
  .fields { gap: 16px 10px; }
  .bounds input[type="date"] { padding: 0 4px; }
}
/* 切換分類時維持頁籤位置，矮螢幕則由外層面板限制高度。 */
@media (max-width: 700px) {
  .sales-filter-panel.is-sheet { flex-basis: 510px; }
  .sales-filter-panel.is-sheet:has(.quote) { flex-basis: 410px; }
}
@media (max-width: 360px) {
  .filter-groups button { font-size: 13px; }
  .fields.unit, .fields.unit:not(.quote) { grid-template-columns: minmax(0, 1fr); }
}
</style>
