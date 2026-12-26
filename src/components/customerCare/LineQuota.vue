<!-- 官方 LINE 本月用量。數字來自 LINE：上限已含加購則數，已用為約略值（含官方後台發出的），回覆客戶不計 -->
<template>
  <div v-if="care.boot.value.lineReady && loaded" class="lq" :class="[level, { 'lq--wide': wide }]">
    <template v-if="quota">
      <div class="lq-text">
        <b>{{ limited ? `LINE 剩 ${money(quota.remaining)} 則` : 'LINE 無上限' }}</b>
        <span>本月已用約 {{ money(used) }}{{ limited ? `／${money(quota.limit)}` : ' 則' }}</span>
      </div>
      <div v-if="limited" class="lq-bar" role="progressbar" aria-label="LINE 本月用量" aria-valuemin="0" :aria-valuemax="quota.limit" :aria-valuenow="used"><i :style="{ width: `${percent}%` }"></i></div>
    </template>
    <div v-else class="lq-text lq-fail"><span>讀不到 LINE 用量</span><button type="button" class="mac-btn mac-btn--sm" :disabled="busy" @click="load">重試</button></div>
  </div>
</template>

<script setup>
import { computed, onActivated, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useCare } from './useCare';
import { money } from './careApi';

defineProps({ wide: Boolean });
const MIN_INTERVAL = 30 * 1000; // 資料有變動就更新，但不要每次都去問 LINE
const care = useCare();
const quota = ref(null);
const loaded = ref(false);
const busy = ref(false);
let last = 0;
let timer = null;

const used = computed(() => quota.value?.used || 0);
const limited = computed(() => quota.value?.remaining != null);
const percent = computed(() => (quota.value.limit > 0 ? Math.min(100, (used.value / quota.value.limit) * 100) : 100));
const level = computed(() => (!limited.value ? '' : percent.value >= 95 ? 'is-out' : percent.value >= 80 ? 'is-low' : ''));

async function load() {
  if (busy.value || !care.boot.value.lineReady) return;
  busy.value = true;
  last = Date.now();
  try { quota.value = (await care.call('quota')).quota; } catch { quota.value = null; } finally { busy.value = false; loaded.value = true; }
}
function loadSoon() {
  clearTimeout(timer);
  timer = setTimeout(load, Math.max(0, last + MIN_INTERVAL - Date.now()));
}
onMounted(load);
onActivated(() => { if (last) loadSoon(); });
watch(care.rev, loadSoon);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<style scoped>
.lq { display: flex; flex-direction: column; gap: 5px; min-width: 168px; font-variant-numeric: tabular-nums; }
.lq-text { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 0 12px; }
.lq-text b { color: #1d1d1f; font-size: 14px; font-weight: 600; }
.lq-text span { color: #6e6e73; font-size: 12.5px; }
.lq-bar { overflow: hidden; height: 5px; border-radius: 3px; background: #dcdce1; }
.lq-bar i { display: block; height: 100%; border-radius: 3px; background: #34a853; transition: width 0.3s; }
.is-low .lq-bar i { background: #f0941f; }
.is-low .lq-text b { color: #8a5200; }
.is-out .lq-bar i { background: #e0352b; }
.is-out .lq-text b { color: #b3261b; }
.lq-fail { align-items: center; }
.lq--wide { gap: 9px; padding: 13px 14px 15px; }
.lq--wide .lq-text b { font-size: 16px; }
.lq--wide .lq-text span { font-size: 13.5px; }
.lq--wide .lq-bar { height: 7px; border-radius: 4px; }
</style>
