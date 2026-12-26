<template>
  <div class="lr"><time>{{ fullTime(log.at) }}</time><div class="lr-main"><b>{{ LOG_LABEL[log.action] || log.action }}</b><span v-if="!hideUnit && log.unitIds.length" class="lr-units">{{ units }}</span><span v-if="log.summary" class="lr-text">{{ log.summary }}</span></div><span class="lr-who">{{ log.operatorName }}</span></div>
</template>
<script setup>
import { computed } from 'vue';
import { fullTime, LOG_LABEL } from './careApi';
const props = defineProps({ log: { type: Object, required: true }, hideUnit: Boolean });
const units = computed(() => (props.log.unitIds.length > 6 ? `${props.log.unitIds.slice(0, 6).join('、')} 等 ${props.log.unitIds.length} 戶` : props.log.unitIds.join('、')));
</script>
<style scoped>
.lr { display: grid; grid-template-columns: 136px minmax(0, 1fr) auto; gap: 4px 14px; padding: 10px 14px; font-size: 14px; line-height: 1.45; }
.lr + .lr { border-top: 1px solid #f0f0f3; }
.lr time { color: #6e6e73; font-size: 13px; font-variant-numeric: tabular-nums; }
.lr-main { min-width: 0; overflow-wrap: anywhere; }
.lr-main b { margin-right: 8px; font-weight: 600; }
.lr-units { margin-right: 8px; color: #0058b0; font-weight: 500; }
.lr-text { color: #3a3a3c; white-space: pre-wrap; }
.lr-who { color: #6e6e73; font-size: 13px; }
@media (max-width: 899px) { .lr { grid-template-columns: minmax(0, 1fr) auto; } .lr time { order: 2; } .lr-who { order: 1; } .lr-main { order: 0; grid-column: 1 / -1; } .lr time { text-align: right; } }
</style>
