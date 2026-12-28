<template>
  <form class="qm" @submit.prevent="submit">
    <fieldset v-for="(q, i) in questions" :key="i" :disabled="done || store.busy">
      <legend>{{ q.label }}</legend>
      <div v-if="q.type === 'single' || q.type === 'multiple'" class="qm__options">
        <button v-for="o in q.options || []" :key="o" type="button" class="qm__option" :class="{ 'is-on': isOn(i, o) }" :aria-pressed="isOn(i, o)" @click="choose(i, q, o)">{{ o }}</button>
      </div>
      <MacDateInput v-else-if="q.type === 'date'" :model-value="values[i] || ''" :aria-label="q.label" @update:model-value="values[i] = $event" />
      <input v-else v-model="values[i]" class="qm__input" type="text" :inputmode="q.type === 'number' ? 'decimal' : undefined" :aria-label="q.label" @keydown.enter="e => (e.isComposing || e.keyCode === 229) && e.preventDefault()">
    </fieldset>
    <div v-if="done" class="qm__done">已回覆</div>
    <button v-else type="submit" class="mac-btn mac-btn--primary mac-btn--lg qm__send" :disabled="!hasAnswer || store.busy || store.quotaExhausted">送出</button>
  </form>
</template>

<script setup>
import { computed, reactive } from 'vue';
import MacDateInput from '@/components/MacDateInput.vue';
import { useAvatarStore } from '../store';

const props = defineProps({ message: { type: Object, required: true } });
const store = useAvatarStore();
const questions = computed(() => props.message.payload?.questions || []);
const done = computed(() => !!props.message.payload?.answered);
const values = reactive(questions.value.map((q, i) => {
  const saved = props.message.payload?.answers?.[i];
  return q.type === 'multiple' ? [...(saved || [])] : saved ?? '';
}));

const isOn = (i, o) => (Array.isArray(values[i]) ? values[i].includes(o) : values[i] === o);
function choose(i, q, o) {
  if (q.type !== 'multiple') values[i] = values[i] === o ? '' : o;
  else values[i] = values[i].includes(o) ? values[i].filter(x => x !== o) : [...values[i], o];
}
const hasAnswer = computed(() => values.some(v => (Array.isArray(v) ? v.length : String(v).trim())));
function submit() {
  if (done.value || !hasAnswer.value || store.busy) return;
  store.answerQuestion(props.message, values.map(v => (Array.isArray(v) ? [...v] : String(v).trim())));
}
</script>

<style scoped>
.qm { display: flex; flex-direction: column; gap: 12px; padding: 12px; border-radius: 10px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.1), 0 1px 2px rgba(0, 0, 0, 0.05); }
fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }
legend { margin-bottom: 8px; font-size: 13px; font-weight: 600; }
.qm__options { display: flex; flex-wrap: wrap; gap: 6px; }
.qm__option { min-height: 32px; max-width: 100%; padding: 5px 12px; border: 1px solid rgba(0, 0, 0, 0.14); border-radius: 8px; background: #fff; color: #1d1d1f; font: inherit; font-size: 13px; overflow-wrap: anywhere; cursor: pointer; }
.qm__option.is-on { border-color: #0071e3; background: #0071e3; color: #fff; }
.qm__option:focus-visible { outline: 2px solid rgba(0, 113, 227, 0.5); outline-offset: 2px; }
.qm__option:disabled { cursor: default; }
fieldset:disabled .qm__option:not(.is-on) { opacity: 0.5; }
.qm__input { width: 100%; height: 34px; padding: 0 10px; border: 1px solid rgba(0, 0, 0, 0.14); border-radius: 7px; font: inherit; font-size: 13px; }
.qm__input:focus { outline: none; border-color: #0071e3; box-shadow: 0 0 0 3px rgba(0, 113, 227, 0.22); }
.qm__send { align-self: flex-end; }
.qm__done { align-self: flex-end; font-size: 12px; color: #6e6e73; }
@media (max-width: 599.98px) { .qm__input { height: 38px; font-size: 16px; } }
</style>
