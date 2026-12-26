<template>
  <button type="button" class="cr" @click="$emit('click')">
    <span class="cr-main"><b>{{ item.title }}</b><span>#{{ item.no }}<template v-if="!hideUnit">・{{ item.unitId }} {{ name }}</template>・{{ item.type }}<template v-if="item.assigneeName">・{{ item.assigneeName }}</template></span><span v-if="item.dueDate" :class="{ 'is-late': late }">期限 {{ slashDate(item.dueDate) }}</span></span>
    <span class="cr-side"><span class="mac-tag" :class="CASE_TAG[item.status]">{{ item.statusLabel }}</span><small>{{ shortTime(item.updatedAt) }}</small></span>
  </button>
</template>
<script setup>
import { computed } from 'vue';
import { CASE_TAG, shortTime, slashDate, todayKey } from './careApi';
const props = defineProps({ item: { type: Object, required: true }, name: { type: String, default: '' }, hideUnit: Boolean });
defineEmits(['click']);
const late = computed(() => props.item.status !== 'done' && props.item.dueDate < todayKey());
</script>
<style scoped>
.cr { display: flex; align-items: flex-start; gap: 10px; width: 100%; padding: 11px 14px; border: 0; border-top: 1px solid #f0f0f3; background: #fff; color: #1d1d1f; font: inherit; text-align: left; cursor: pointer; }
.cr:hover { background: #f7f7f9; }
.cr-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 3px; color: #6e6e73; font-size: 13px; overflow-wrap: anywhere; }
.cr-main b { color: #1d1d1f; font-size: 15px; font-weight: 600; }
.is-late { color: #b3261b; font-weight: 600; }
.cr-side { flex-shrink: 0; display: flex; flex-direction: column; align-items: flex-end; gap: 4px; }
.cr-side small { color: #8e8e93; font-size: 12px; }
</style>
