<template>
  <span class="fe">
    <span v-if="!open" class="fe__value">
      <button v-if="editable" type="button" class="fe__button" :class="{ 'is-empty': isEmpty, 'is-changed': changed }" :aria-label="`修改${field.label}：${display}`" @click="start">
        {{ display }}<v-icon icon="mdi-pencil-outline" size="11" />
      </button>
      <span v-else class="fe__static" :class="{ 'is-changed': changed }">{{ display }}</span>
    </span>
    <span v-else ref="editor" class="fe__editor" @keydown.enter="onEnter" @keydown.esc.stop="close">
      <select v-if="field.type === 'select'" class="fe__input" :value="selectIndex" :aria-label="field.label" @change="pickOption" @blur="close">
        <option value="-1">（空白）</option>
        <option v-for="(o, i) in options" :key="i" :value="i">{{ o.title }}</option>
      </select>
      <select v-else-if="field.type === 'boolean'" class="fe__input" :value="field.after === true ? '1' : field.after === false ? '0' : ''" :aria-label="field.label" @change="set($event.target.value === '' ? null : $event.target.value === '1'); close()" @blur="close">
        <option value="">（空白）</option><option value="1">是</option><option value="0">否</option>
      </select>
      <span v-else-if="field.type === 'multiselect'" class="fe__checks">
        <label v-for="(o, i) in options" :key="i"><input type="checkbox" :checked="(field.after || []).includes(o.value)" @change="toggle(o.value, $event.target.checked)">{{ o.title }}</label>
      </span>
      <textarea v-else-if="field.type === 'textarea'" class="fe__input fe__textarea" :value="field.after ?? ''" :aria-label="field.label" rows="3" @input="set($event.target.value)" @blur="close" />
      <MacDateInput v-else-if="field.type === 'date'" :model-value="field.after || ''" :aria-label="field.label" @update:model-value="set($event)" />
      <template v-else-if="field.type === 'datetime'">
        <MacDateInput :model-value="datePart" :aria-label="field.label" @update:model-value="setDateTime($event, timePart)" />
        <input class="fe__input fe__time" type="time" :value="timePart" :aria-label="`${field.label}時間`" @input="setDateTime(datePart, $event.target.value)">
      </template>
      <input v-else class="fe__input" :class="{ 'fe__input--num': field.type === 'number' }" type="text" :inputmode="field.type === 'number' ? 'decimal' : undefined" :value="draft" :aria-label="field.label" @input="onInput" @blur="close">
      <button v-if="needsDone" type="button" class="mac-btn" @click="close">完成</button>
    </span>
    <span v-if="!open && field.unit && !isEmpty && typeof field.after !== 'number'" class="fe__unit">{{ field.unit }}</span>
  </span>
</template>

<script setup>
// 預覽卡上的值：點一下依欄位型別就地修改
import { computed, nextTick, ref } from 'vue';
import MacDateInput from '@/components/MacDateInput.vue';
import { displayValue, sameValue } from '../registry';

const props = defineProps({
  field: { type: Object, required: true },
  editable: { type: Boolean, default: false },
});
const open = ref(false);
const draft = ref('');
const editor = ref(null);

const display = computed(() => displayValue(props.field, props.field.after));
const isEmpty = computed(() => display.value === '—');
const changed = computed(() => !sameValue(props.field.before, props.field.after));
const options = computed(() => (props.field.options || []).map(o => (typeof o === 'object' ? o : { title: String(o), value: o })));
const selectIndex = computed(() => options.value.findIndex(o => o.value === props.field.after));
const needsDone = computed(() => ['multiselect', 'date', 'datetime'].includes(props.field.type));
const datePart = computed(() => String(props.field.after || '').slice(0, 10));
const timePart = computed(() => String(props.field.after || '').slice(11, 16));

// 卡片上的值直接寫回預覽資料（store 的 rows），確認時整批送出
const set = value => { props.field.after = value; };
const setDateTime = (date, time) => set(date ? `${date} ${time || '00:00'}` : '');
const pickOption = e => { const i = Number(e.target.value); set(i < 0 ? null : options.value[i].value); close(); };
const toggle = (value, on) => set(on ? [...(props.field.after || []), value] : (props.field.after || []).filter(v => v !== value));
function onInput(e) {
  draft.value = e.target.value;
  if (props.field.type !== 'number') return set(draft.value);
  const text = draft.value.replace(/[,，\s]/g, '');
  if (text === '') set(null);
  else if (Number.isFinite(Number(text))) set(Number(text));
}
async function start() {
  draft.value = props.field.after ?? '';
  open.value = true;
  await nextTick();
  editor.value?.querySelector('input, select, textarea')?.focus();
}
function close() { open.value = false; }
function onEnter(e) {
  if (e.isComposing || e.keyCode === 229) return;
  if (props.field.type === 'textarea' && e.shiftKey) return;
  e.preventDefault();
  close();
}
</script>

<style scoped>
.fe { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; min-width: 0; max-width: 100%; }
.fe__value { min-width: 0; max-width: 100%; }
.fe__button, .fe__static { font: inherit; font-weight: 600; overflow-wrap: anywhere; }
.fe__button { display: inline-flex; align-items: center; gap: 4px; max-width: 100%; min-height: 24px; padding: 1px 6px; border: 1px dashed rgba(0, 0, 0, 0.22); border-radius: 6px; background: #fff; color: #1d1d1f; text-align: left; cursor: pointer; }
.fe__button .v-icon { color: #a1a1a6; }
.fe__button:hover { border-color: #0071e3; }
.fe__button.is-changed { background: #eaf4ff; border-color: rgba(0, 113, 227, 0.45); color: #0058b0; }
.fe__button.is-empty { color: #6e6e73; font-weight: 400; }
.fe__static.is-changed { color: #0058b0; }
.fe__unit { color: #6e6e73; }
.fe__editor { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; max-width: 100%; }
.fe__input { min-width: 0; width: 180px; max-width: 100%; height: 30px; padding: 0 8px; border: 1px solid #0071e3; border-radius: 6px; background: #fff; color: #1d1d1f; font: inherit; }
.fe__input--num { width: 110px; text-align: right; }
.fe__textarea { width: 220px; height: auto; padding: 6px 8px; resize: vertical; }
.fe__time { width: 110px; }
.fe__checks { display: flex; flex-direction: column; gap: 4px; max-height: 180px; overflow-y: auto; padding: 6px 8px; border: 1px solid #0071e3; border-radius: 6px; background: #fff; }
.fe__checks label { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
.fe__editor :deep(.date-input) { width: 150px; }
@media (max-width: 599.98px) { .fe__input { height: 36px; font-size: 16px; } }
</style>
