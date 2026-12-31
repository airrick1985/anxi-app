<template>
  <div
    class="mg-hcell"
    :class="[...col.headerClasses, { 'is-right': col.right, 'is-custom': !!col.def.headerComponent, 'no-menu': !menu, 'is-filtered': !!model }]"
    role="columnheader"
    :data-col="col.colId"
    :aria-sort="sort ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'"
    :style="{ left: `${cell.x}px`, width: `${cell.w}px` }"
  >
    <div class="mg-hlabel" :title="col.def.headerTooltip || undefined" @pointerdown="emit('drag', $event)" @click="onLabelClick">
      <component :is="col.def.headerComponent" v-if="col.def.headerComponent" :params="headerParams" />
      <template v-else>
        <span class="mg-htext">{{ col.headText }}</span>
        <span v-if="sort" class="mg-hsort">
          <v-icon size="14">{{ sort.dir === 'asc' ? 'mdi-arrow-up' : 'mdi-arrow-down' }}</v-icon><b v-if="sort.order">{{ sort.order }}</b>
        </span>
      </template>
      <button v-if="menu" type="button" class="mg-hmenu" tabindex="-1" :aria-label="`${col.label}：選單`" @pointerdown.stop @click.stop="emit('menu', rectOf($event))">
        <v-icon size="16">mdi-dots-vertical</v-icon>
      </button>
    </div>

    <div class="mg-hfilter">
      <template v-if="col.filterKind">
        <button v-if="col.filterKind === 'set' || complex" type="button" class="mg-finput is-button" :aria-label="`${col.label}：篩選`" @click="openFilter">{{ summary }}</button>
        <input
          v-else
          class="mg-finput"
          :class="{ 'is-invalid': invalid }"
          :value="text"
          :inputmode="col.filterKind === 'text' ? undefined : 'decimal'"
          autocomplete="off"
          :aria-label="`${col.label}：篩選`"
          @input="onInput"
          @blur="onBlur"
          @keydown.enter="onFilterEnter"
        >
        <button type="button" class="mg-fbtn" :class="{ 'is-on': !!model }" tabindex="-1" :aria-label="`${col.label}：篩選條件`" @click="openFilter">
          <v-icon size="15">{{ model ? 'mdi-filter' : 'mdi-filter-variant' }}</v-icon>
        </button>
      </template>
    </div>

    <div class="mg-hresize" @pointerdown.stop.prevent="emit('resize', $event)" @dblclick.stop="emit('autosize')" @click.stop></div>
  </div>
</template>

<script setup>
/** MacGrid 一欄的表頭：欄名（排序、拖曳、選單、拉寬）＋下方篩選列 */
import { computed, inject, onBeforeUnmount, ref, watch } from 'vue';
import { formatDateSlash, parseDateInput } from '@/utils/dateInput';
import { conditionForm, defaultConditionType, makeCondition, needsNoInput } from './gridFilter';

const props = defineProps({
  cell: { type: Object, required: true },
  sort: { type: Object, default: null }, // { dir, order }
  model: { type: Object, default: null },
  menu: { type: Boolean, default: true }, // 顯示選單鈕
});
const emit = defineEmits(['sort', 'menu', 'filter', 'drag', 'resize', 'autosize']);
const grid = inject('macGrid');

const col = computed(() => props.cell.col);
const headerParams = computed(() => ({ displayName: col.value.headText, column: col.value, api: grid.api, context: grid.env.context }));

const rectOf = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
};
const onLabelClick = (e) => {
  if (!col.value.def.headerComponent && col.value.def.sortable !== false) emit('sort', e);
};
const openFilter = (e) => emit('filter', rectOf(e));

// ───── 篩選列 ─────
const summary = computed(() => (props.model ? grid.describeFilter(col.value.colId) : ''));
// 兩個條件、介於、空白等不能用一個輸入框表示的，改顯示文字，點擊開浮層
const complex = computed(() => !!props.model && (!!props.model.conditions || props.model.type === 'inRange' || needsNoInput(props.model.type)));

const textOf = (m) => {
  const { from } = conditionForm(col.value.filterKind, m);
  return col.value.filterKind === 'date' ? formatDateSlash(from) : from;
};
const text = ref('');
const invalid = ref(false);
let sent;
watch(() => props.model, (m) => {
  if (m && m === sent) return;
  text.value = m && !complex.value && m.filterType !== 'set' ? textOf(m) : '';
  invalid.value = false;
}, { immediate: true });

let timer = null;
const apply = () => {
  clearTimeout(timer);
  timer = null;
  const kind = col.value.filterKind;
  const raw = text.value.trim();
  if (raw === '') {
    invalid.value = false;
    sent = null;
    if (props.model) grid.setColumnFilter(col.value.colId, null);
    return;
  }
  const from = kind === 'date' ? parseDateInput(raw) : raw;
  const cond = from === undefined ? null : makeCondition(kind, { type: props.model?.type || defaultConditionType(kind), from });
  invalid.value = !cond;
  if (!cond) return;
  sent = cond;
  grid.setColumnFilter(col.value.colId, cond);
};
const onInput = (e) => {
  text.value = e.target.value;
  if (e.isComposing) return;
  clearTimeout(timer);
  timer = setTimeout(apply, 300);
};
const onBlur = () => { if (timer) apply(); };
const onFilterEnter = (e) => { if (!e.isComposing && e.keyCode !== 229) apply(); };
onBeforeUnmount(() => { if (timer) apply(); });
</script>
