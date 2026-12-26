<!-- 待辦：待接手、服務案件、待辦事項 -->
<template>
  <div class="ct">
    <div class="ct-bar">
      <div class="mac-form-seg ct-seg"><button v-for="v in views" :key="v.id" type="button" class="mac-form-seg-btn" :class="{ 'is-active': view === v.id }" @click="view = v.id">{{ v.label }}<span v-if="v.count" class="ct-count">{{ v.count }}</span></button></div>
      <label v-if="view !== 'handover'" class="ct-mine"><input v-model="mine" type="checkbox" class="mac-switch" />只看我的</label>
      <button v-if="view === 'cases'" type="button" class="mac-btn mac-btn--primary ct-new" @click="opened = {}"><v-icon size="17">mdi-plus</v-icon>新增案件</button>
    </div>
    <div class="ct-body">
      <div v-if="error" class="mac-callout mac-callout--error">{{ error }}<button type="button" class="mac-btn mac-btn--sm" @click="load">重試</button></div>
      <template v-if="view === 'cases'">
        <div class="ct-status"><button v-for="s in statuses" :key="s.id" type="button" :class="{ 'is-active': status === s.id }" @click="status = s.id">{{ s.label }}<span v-if="cases">{{ countOf(s.id) }}</span></button></div>
        <div v-if="!cases" class="mac-list-loading"><v-progress-circular indeterminate size="26" width="3" color="#0071e3" /></div>
        <div v-else-if="!shownCases.length" class="mac-list-empty">沒有案件</div>
        <div v-else class="ct-card"><CaseRow v-for="c in shownCases" :key="c.id" :item="c" :name="care.customerMap.value.get(c.unitId)?.buyerName" @click="opened = { id: c.id }" /></div>
      </template>
      <template v-else-if="view === 'todos'"><div v-if="!todos" class="mac-list-loading"><v-progress-circular indeterminate size="26" width="3" color="#0071e3" /></div><div v-else class="ct-card"><TodoList :items="shownTodos" @changed="load" /></div></template>
      <template v-else>
        <div v-if="!handed.length" class="mac-list-empty">沒有待接手的客戶</div>
        <div v-else class="ct-card"><div v-for="r in handed" :key="r.unitId" class="ct-hand"><button type="button" @click="care.openUnit(r.unitId)"><b>{{ r.unitId }} {{ r.buyerName }}</b><span v-if="r.salesperson?.length">銷售 {{ [].concat(r.salesperson).join('、') }}</span></button><button type="button" class="mac-btn mac-btn--primary" :disabled="busy === r.unitId" @click="accept(r.unitId)">接手</button></div></div>
      </template>
    </div>
    <CaseDialog v-if="opened" :case-id="opened.id" @close="opened = null" @changed="load" />
  </div>
</template>

<script setup>
import { computed, onActivated, onMounted, ref, watch } from 'vue';
import { useToast } from './careToast';
import CaseRow from './CaseRow.vue';
import CaseDialog from './CaseDialog.vue';
import TodoList from './TodoList.vue';
import { useCare } from './useCare';
import { careErrorText } from './careApi';

const care = useCare();
const toast = useToast();
const view = ref('cases');
const mine = ref(false);
const status = ref('open');
const cases = ref(null);
const todos = ref(null);
const error = ref('');
const opened = ref(null);
const busy = ref('');
async function load() {
  error.value = '';
  try { const [a, b] = await Promise.all([care.call('cases'), care.call('todos')]); cases.value = a.cases; todos.value = b.todos; } catch (e) { error.value = careErrorText(e); }
}
onMounted(load);
let first = true;
onActivated(() => { if (first) { first = false; return; } load(); });
watch(care.rev, load);

const isMine = x => !mine.value || x.assigneeKey === care.me.value.userKey;
const handed = computed(() => care.customers.value.filter(r => r.state === 'handed'));
const views = computed(() => [
  { id: 'cases', label: '服務案件', count: cases.value?.filter(c => c.status !== 'done' && isMine(c)).length }, { id: 'todos', label: '待辦事項', count: todos.value?.filter(t => !t.done && isMine(t)).length }, { id: 'handover', label: '待接手', count: handed.value.length },
]);
const statuses = computed(() => [{ id: 'open', label: '未完成' }, ...Object.entries(care.boot.value.caseStatus).map(([id, label]) => ({ id, label }))]);
const inStatus = (c, s) => (s === 'open' ? c.status !== 'done' : c.status === s);
const countOf = s => cases.value.filter(c => isMine(c) && inStatus(c, s)).length;
const shownCases = computed(() => cases.value.filter(c => isMine(c) && inStatus(c, status.value)));
const shownTodos = computed(() => todos.value.filter(isMine));
async function accept(unitId) {
  busy.value = unitId;
  try { await care.call('accept', { unitIds: [unitId] }); toast.success('已接手'); await care.loadOverview(); } catch (e) { toast.error(careErrorText(e)); } finally { busy.value = ''; }
}
</script>

<style scoped>
.ct { display: flex; flex-direction: column; }
.ct-bar { flex-shrink: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 10px 16px; width: 100%; max-width: 1012px; min-height: 60px; margin: 0 auto; padding: 12px 16px; }
.ct-count { min-width: 18px; padding: 0 5px; border-radius: 9px; background: rgba(0, 0, 0, 0.12); font-size: 11.5px; font-weight: 700; line-height: 18px; }
.ct-mine { display: inline-flex; align-items: center; gap: 9px; cursor: pointer; }
.ct-new { margin-left: auto; height: 36px; }
.ct-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 16px 24px; }
.ct-body > * { max-width: 980px; margin-right: auto; margin-left: auto; }
.ct-status { display: flex; gap: 6px; padding: 0 0 12px; overflow-x: auto; }
.ct-status button { flex-shrink: 0; height: 32px; padding: 0 13px; border: 0; border-radius: 16px; background: rgba(0, 0, 0, 0.055); color: #3a3a3c; font: inherit; font-weight: 500; cursor: pointer; }
.ct-status span { margin-left: 5px; opacity: 0.7; font-variant-numeric: tabular-nums; }
.ct-status .is-active { background: #1d1d1f; color: #fff; }
.ct-card { overflow: hidden; border-radius: 14px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08); }
.ct-card > :deep(:first-child) { border-top: 0; }
.ct-hand { display: flex; align-items: center; gap: 12px; padding: 10px 14px; }
.ct-hand + .ct-hand { border-top: 1px solid #f0f0f3; }
.ct-hand > button:first-child { flex: 1 1 auto; min-width: 0; padding: 0; border: 0; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.ct-hand b { display: block; font-size: 15px; } .ct-hand span { color: #6e6e73; font-size: 13px; }
.ct-hand .mac-btn { height: 36px; }
@media (max-width: 899px) { .ct-bar { padding: 10px 12px; } .ct-seg { flex: 1 1 100%; display: flex; } .ct-seg .mac-form-seg-btn { flex: 1 1 0; } .ct-body { padding: 0 12px 20px; } }
</style>
