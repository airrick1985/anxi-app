<!-- 選擇範本：變數依這一戶的資料帶入 -->
<template>
  <CareSheet title="範本" :width="460" @close="$emit('close')">
    <div v-if="error" class="mac-callout mac-callout--error tp-error">{{ error }}</div>
    <div v-else-if="!list" class="mac-list-loading"><v-progress-circular indeterminate size="24" width="3" color="#0071e3" /></div>
    <div v-else-if="!list.length" class="mac-list-empty">還沒有範本<br /><button type="button" class="mac-link-btn" @click="$emit('close'); care.go('notices')">到通知新增</button></div>
    <button v-for="t in list || []" :key="t.id" type="button" class="tp-item" @click="$emit('pick', raw ? t.body : fill(t.body))"><b>{{ t.title }}</b><span>{{ raw ? t.body : fill(t.body) }}</span></button>
  </CareSheet>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import CareSheet from './CareSheet.vue';
import { useCare } from './useCare';
import { careErrorText, money, slashDate } from './careApi';

const props = defineProps({ unitId: { type: String, default: '' }, raw: Boolean });
defineEmits(['close', 'pick']);
const care = useCare();
const list = ref(null);
const error = ref('');
function fill(body) {
  const row = care.customerMap.value.get(props.unitId);
  const next = row?.pay.next;
  const vars = { 姓名: row?.buyerName, 戶別: row?.unitId, 建案: care.boot.value.projectName, 期別: next?.period, 金額: next?.amount ? `NT$ ${money(next.amount)}` : '', 繳款日: slashDate(next?.expectedDate) };
  return body.replace(/\{([^{}]{1,6})\}/g, (all, key) => vars[key] || all); // 沒有資料的變數保留，客服才會注意到
}
onMounted(async () => { try { list.value = (await care.call('templates')).templates; } catch (e) { error.value = careErrorText(e); } });
</script>

<style scoped>
.tp-error { margin: 14px; }
.tp-item { display: flex; flex-direction: column; gap: 4px; width: 100%; padding: 12px 16px; border: 0; border-bottom: 1px solid #ececf0; background: #fff; color: #1d1d1f; font: inherit; text-align: left; cursor: pointer; }
.tp-item:hover { background: #f7f7f9; }
.tp-item b { font-size: 15px; }
.tp-item span { color: #6e6e73; font-size: 13.5px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
