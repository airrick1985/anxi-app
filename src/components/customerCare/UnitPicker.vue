<!-- 選擇收件戶別：依繳款、綁定、棟別、負責人篩選後勾選 -->
<template>
  <CareSheet title="選擇戶別" :width="560" height="min(86vh, 760px)" full @close="$emit('close')">
    <div class="up-filter">
      <label class="up-search"><v-icon size="18" color="#8e8e93">mdi-magnify</v-icon><input v-model="keyword" type="search" placeholder="戶別、姓名" aria-label="搜尋" /></label>
      <select class="care-select" v-model="building" aria-label="棟別"><option value="">全部棟別</option><option v-for="b in buildings" :key="b" :value="b">{{ b }}</option></select>
      <select class="care-select" v-model="line" aria-label="LINE"><option value="">LINE 全部</option><option v-for="(label, key) in LINE_LABEL" :key="key" :value="key">{{ label }}</option></select>
      <select class="care-select" v-model="pay" aria-label="繳款"><option value="">繳款全部</option><option value="overdue">逾期</option><option value="due">7 天內</option><option value="upcoming">未到期</option><option value="cleared">已繳清</option></select>
      <select class="care-select" v-model="assignee" aria-label="負責客服"><option value="">客服全部</option><option v-for="s in care.assignees.value" :key="s.userKey" :value="s.userKey">{{ s.name }}</option></select>
    </div>
    <label class="up-row up-all"><input type="checkbox" class="mac-check" :checked="allOn" :indeterminate.prop="!allOn && someOn" @change="toggleAll" /><b>全選</b><span>{{ list.length }} 戶</span></label>
    <label v-for="r in list" :key="r.unitId" class="up-row"><input type="checkbox" class="mac-check" :checked="picked.has(r.unitId)" @change="toggle(r.unitId)" /><b>{{ r.unitId }}</b><span class="up-name">{{ r.buyerName }}</span><span class="mac-tag" :class="LINE_TAG[r.line]">{{ LINE_LABEL[r.line] }}</span></label>
    <div v-if="!list.length" class="mac-list-empty">沒有符合的戶別</div>
    <template #foot><button v-if="picked.size" type="button" class="mac-link-btn" @click="picked = new Set()">清除</button><span class="mac-spacer"></span><button type="button" class="mac-btn mac-btn--primary" @click="$emit('pick', [...picked])">確定（{{ picked.size }} 戶）</button></template>
  </CareSheet>
</template>

<script setup>
import { computed, ref } from 'vue';
import CareSheet from './CareSheet.vue';
import { useCare } from './useCare';
import { LINE_LABEL, LINE_TAG } from './careApi';

const props = defineProps({ modelValue: { type: Array, default: () => [] } });
defineEmits(['close', 'pick']);
const care = useCare();
const picked = ref(new Set(props.modelValue));
const keyword = ref('');
const building = ref('');
const line = ref('');
const pay = ref('');
const assignee = ref('');
const buildings = computed(() => [...new Set(care.customers.value.map(r => r.building).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true })));
const payKey = r => (['today', 'soon'].includes(r.pay.state) ? 'due' : r.pay.state);
const list = computed(() => {
  const k = keyword.value.trim().toUpperCase();
  return care.customers.value.filter(r => (!k || `${r.unitId} ${r.buyerName}`.toUpperCase().includes(k)) && (!building.value || r.building === building.value) && (!line.value || r.line === line.value)
    && (!pay.value || payKey(r) === pay.value) && (!assignee.value || r.assigneeKey === assignee.value));
});
const allOn = computed(() => list.value.length > 0 && list.value.every(r => picked.value.has(r.unitId)));
const someOn = computed(() => list.value.some(r => picked.value.has(r.unitId)));
function toggle(id) { const next = new Set(picked.value); if (!next.delete(id)) next.add(id); picked.value = next; }
function toggleAll() { const next = new Set(picked.value); const on = !allOn.value; list.value.forEach(r => (on ? next.add(r.unitId) : next.delete(r.unitId))); picked.value = next; }
</script>

<style scoped>
.up-filter { position: sticky; top: 0; z-index: 1; display: flex; flex-wrap: wrap; gap: 8px; padding: 12px 14px; background: #fff; border-bottom: 1px solid #ececf0; }
.up-search { flex: 1 1 100%; display: flex; align-items: center; gap: 7px; height: 40px; padding: 0 12px; border-radius: 10px; background: #f1f1f4; }
.up-search input { flex: 1 1 auto; min-width: 0; border: 0; outline: 0; background: transparent; font: inherit; font-size: 16px; }
.up-filter select { flex: 1 1 100px; min-width: 0; height: 36px; padding: 0 8px; border: 1px solid #d8d8dd; border-radius: 8px; background: #fff; color: #1d1d1f; font: inherit; }
.up-row { display: flex; align-items: center; gap: 11px; min-height: 46px; padding: 6px 16px; border-bottom: 1px solid #f0f0f3; cursor: pointer; }
.up-row:hover { background: #f7f7f9; }
.up-row b { flex-shrink: 0; min-width: 64px; }
.up-name { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.up-all span { color: #6e6e73; }
</style>
