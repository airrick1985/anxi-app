<template>
  <!-- 排程明細：執行前／執行後快照 -->
  <template v-if="rows.length">
    <div class="mac-form-label">價格快照</div>
    <div class="mac-form-group">
      <div v-for="s in rows" :key="s.key" class="mac-form-row">
        <span class="mac-form-row-label">{{ s.label }}</span>
        <button v-if="s.id" type="button" class="mac-link-btn sud-snap-open" @click="emit('open', s.id)">開啟快照</button>
        <span v-else class="sud-snap-error">建立失敗：{{ s.error }}</span>
      </div>
    </div>
  </template>
</template>

<script setup>
import { computed } from 'vue';

const props = defineProps({
  job: { type: Object, default: null },
});
const emit = defineEmits(['open']);

const rows = computed(() => [
  { key: 'before', label: '執行前', id: props.job?.snapshotBeforeId, error: props.job?.snapshotBeforeError },
  { key: 'after', label: '執行後', id: props.job?.snapshotAfterId, error: props.job?.snapshotAfterError },
].filter(s => s.id || s.error));
</script>

<style scoped>
.sud-snap-open { margin-left: auto; }
.sud-snap-error { margin-left: auto; min-width: 0; color: #b3261b; text-align: right; overflow-wrap: anywhere; }
@media (max-width: 600px) {
  .sud-snap-error { margin-left: 0; text-align: left; }
}
</style>
