<!-- 待辦：直接輸入新增、點圈圈完成 -->
<template>
  <div>
    <form class="tl-new" @submit.prevent="add">
      <v-icon size="22" color="#c7c7cc">mdi-plus-circle-outline</v-icon>
      <input v-model="title" class="tl-input" placeholder="新增待辦" maxlength="200" aria-label="新增待辦" />
      <template v-if="title.trim()">
        <MacDateInput v-model="date" aria-label="日期" class="tl-date" />
        <select v-if="date" v-model="time" class="care-select tl-select" aria-label="時間"><option v-for="t in TIMES" :key="t" :value="t">{{ t }}</option></select>
        <select v-model="assignee" class="care-select tl-select" aria-label="負責人"><option v-for="s in care.assignees.value" :key="s.userKey" :value="s.userKey">{{ s.name }}</option></select>
        <button type="submit" class="mac-btn mac-btn--primary" :disabled="saving">新增</button>
      </template>
    </form>
    <div v-for="t in pending" :key="t.id" class="tl-row">
      <button type="button" class="tl-check" :aria-label="`完成 ${t.title}`" @click="toggle(t, true)"></button>
      <span class="tl-main"><b>{{ t.title }}</b><span class="tl-meta"><button v-if="t.unitId && !unitId" type="button" class="mac-link-btn" @click="care.openUnit(t.unitId)">{{ t.unitId }} {{ care.customerMap.value.get(t.unitId)?.buyerName }}</button><span v-if="t.dueAt" :class="{ 'is-late': new Date(t.dueAt) < new Date() }">{{ fullTime(t.dueAt) }}</span><span>{{ t.assigneeName }}</span></span></span>
      <button type="button" class="mac-icon-btn tl-del" aria-label="刪除" @click="remove(t)"><v-icon size="18">mdi-close</v-icon></button>
    </div>
    <template v-if="done.length">
      <button type="button" class="mac-link-btn tl-more" @click="showDone = !showDone">{{ showDone ? '隱藏' : '顯示' }}已完成 {{ done.length }}</button>
      <div v-for="t in showDone ? done : []" :key="t.id" class="tl-row is-done"><button type="button" class="tl-check is-on" :aria-label="`重新開啟 ${t.title}`" @click="toggle(t, false)"><v-icon size="14">mdi-check</v-icon></button><span class="tl-main"><b>{{ t.title }}</b><span class="tl-meta"><span v-if="t.unitId && !unitId">{{ t.unitId }}</span><span>{{ t.assigneeName }}</span></span></span></div>
    </template>
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import { useToast } from './careToast';
import MacDateInput from '@/components/MacDateInput.vue';
import { useCare } from './useCare';
import { careErrorText, fullTime, taipeiIso } from './careApi';

const props = defineProps({ items: { type: Array, default: () => [] }, unitId: { type: String, default: '' } });
const emit = defineEmits(['changed']);
const care = useCare();
const toast = useToast();
const TIMES = Array.from({ length: 29 }, (_, i) => `${String(8 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const title = ref('');
const date = ref('');
const time = ref('10:00');
const assignee = ref(care.me.value.userKey);
const saving = ref(false);
const showDone = ref(false);
const pending = computed(() => props.items.filter(t => !t.done));
const done = computed(() => props.items.filter(t => t.done));

async function run(action, payload) {
  try { await care.call(action, payload); emit('changed'); return true; } catch (e) { toast.error(careErrorText(e)); return false; }
}
async function add() {
  if (!title.value.trim() || saving.value) return;
  saving.value = true;
  if (await run('todoSave', { title: title.value, dueAt: date.value ? taipeiIso(date.value, time.value) : null, assigneeKey: assignee.value, unitId: props.unitId || undefined })) { title.value = ''; date.value = ''; }
  saving.value = false;
}
const toggle = (t, value) => run('todoSave', { id: t.id, done: value });
function remove(t) { if (window.confirm(`刪除「${t.title}」？`)) run('todoRemove', { id: t.id }); }
</script>

<style scoped>
.tl-new { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 50px; padding: 6px 14px; }
.tl-input { flex: 1 1 200px; min-width: 120px; height: 36px; border: 0; outline: 0; background: transparent; color: #1d1d1f; font: inherit; font-size: 16px; }
.tl-date { flex: 0 0 150px; }
.tl-select { height: 34px; padding: 0 8px; border: 1px solid #d8d8dd; border-radius: 8px; background: #fff; color: #1d1d1f; font: inherit; }
.tl-row { display: flex; align-items: flex-start; gap: 11px; padding: 10px 8px 10px 14px; border-top: 1px solid #f0f0f3; }
.tl-check { flex-shrink: 0; display: grid; place-items: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 50%; background: transparent; box-shadow: inset 0 0 0 1.5px #aeaeb2; color: #fff; cursor: pointer; }
.tl-check:hover { background: rgba(0, 113, 227, 0.12); box-shadow: inset 0 0 0 1.5px #0071e3; }
.tl-check.is-on { background: #34c759; box-shadow: none; }
.tl-main { flex: 1 1 auto; min-width: 0; }
.tl-main b { display: block; font-weight: 500; line-height: 24px; overflow-wrap: anywhere; }
.tl-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; color: #6e6e73; font-size: 13px; }
.tl-meta .mac-link-btn { padding: 0; }
.is-done b { color: #8e8e93; text-decoration: line-through; }
.is-late { color: #b3261b; font-weight: 600; }
.tl-del { width: 36px; height: 36px; margin: -5px 0; }
.tl-more { margin: 8px 10px 12px; }
</style>
