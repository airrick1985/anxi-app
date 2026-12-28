<template>
  <form class="avf" @submit.prevent="$emit('search')">
    <input v-model.trim="filters.person" class="mac-form-input avf__item" placeholder="人員" aria-label="人員">
    <select v-model="filters.projectId" class="mac-form-input mac-form-select avf__item" aria-label="建案">
      <option value="">全部建案</option>
      <option v-for="p in projects" :key="p.id" :value="p.id">{{ p.name }}</option>
    </select>
    <slot />
    <div class="avf__dates">
      <MacDateInput v-model="filters.from" aria-label="開始日期" />
      <span>–</span>
      <MacDateInput v-model="filters.to" aria-label="結束日期" />
    </div>
    <input v-model.trim="filters.keyword" class="mac-form-input avf__item" placeholder="關鍵字" aria-label="關鍵字">
    <button type="submit" class="mac-btn mac-btn--primary" :disabled="loading">查詢</button>
    <slot name="actions" />
  </form>
</template>

<script setup>
import MacDateInput from '@/components/MacDateInput.vue';

defineProps({ filters: { type: Object, required: true }, projects: { type: Array, default: () => [] }, loading: Boolean });
defineEmits(['search']);
</script>

<style scoped>
.avf { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 12px; }
.avf__item { flex: 1 1 120px; max-width: 190px; height: 34px; }
.avf__dates { display: flex; align-items: center; gap: 6px; color: #8e8e93; }
.avf__dates > :deep(.date-input) { width: 140px; }
@media (max-width: 600px) {
  .avf__item { max-width: none; flex-basis: 45%; font-size: 16px; }
  .avf__dates { width: 100%; }
  .avf__dates > :deep(.date-input) { flex: 1; width: auto; min-width: 0; }
}
</style>
