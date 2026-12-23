<!-- 戶別視窗「買方資訊」的官方 LINE 綁定狀態；本案沒有設定官方帳號也沒有綁定資料時不顯示 -->
<template>
  <div v-if="visible" class="ulb">
    <div class="ulb-row">
      <LineAvatar v-if="info.binding" :src="info.binding.pictureUrl" :size="34" />
      <v-icon v-else size="22" class="ulb-icon">mdi-message-outline</v-icon>
      <div class="ulb-main">
        <div class="ulb-title">
          <span>{{ info.binding ? info.binding.lineName || 'LINE 使用者' : '官方 LINE' }}</span>
          <span class="mac-tag" :class="tag.tag">{{ tag.label }}</span>
        </div>
        <div v-if="info.binding" class="ulb-sub">{{ bindingTime(info.binding.boundAt) }}</div>
      </div>
      <button v-if="info.binding" type="button" class="mac-btn mac-btn--sm mac-btn--danger" :disabled="busy" @click="unbind">解除綁定</button>
      <button v-else-if="info.hasBuyer && info.enabled" type="button" class="mac-btn mac-btn--sm" @click="qrOpen = true"><v-icon size="15">mdi-qrcode</v-icon>QR Code</button>
    </div>
    <div v-if="info.card?.diff?.length" class="ulb-diff">
      <span>客資卡不同：{{ info.card.diff.join('、') }}</span>
      <button type="button" class="mac-link-btn" @click="$emit('review')">核對</button>
    </div>
    <template v-if="info.logs.length">
      <button type="button" class="mac-link-btn ulb-log-btn" :aria-expanded="logsOpen" @click="logsOpen = !logsOpen">{{ logsOpen ? '收合紀錄' : `紀錄 ${info.logs.length}` }}</button>
      <ul v-if="logsOpen" class="ulb-logs">
        <li v-for="log in info.logs" :key="log.id">
          <span>{{ bindingLogText(log) }}<template v-if="log.operatorName">・{{ log.operatorName }}</template></span>
          <time>{{ bindingTime(log.at) }}</time>
        </li>
      </ul>
    </template>
    <LineBindingQrDialog v-if="qrOpen" v-model:show="qrOpen" :project-id="projectId" :unit-id="unitId" @changed="load" />
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useToast } from 'vue-toastification';
import LineAvatar from '@/components/lineAi/LineAvatar.vue';
import LineBindingQrDialog from './LineBindingQrDialog.vue';
import { BINDING_STATUS, staffBindingCall, bindingErrorText, bindingLogText, bindingTime } from '@/utils/customerLineBinding';

const props = defineProps({
  projectId: { type: String, required: true },
  unitId: { type: String, default: '' },
  // 買方資料變更時重新比對（導入客資卡、編輯買方後）
  buyerKey: { type: String, default: '' },
});
defineEmits(['review']);
const toast = useToast();

const info = ref(null);
const qrOpen = ref(false);
const logsOpen = ref(false);
const busy = ref(false);

const visible = computed(() => !!info.value && (!!info.value.binding || (info.value.enabled && (info.value.hasBuyer || !!info.value.card)) || !!info.value.card?.diff?.length));
// 單一戶別不需區分有沒有填表，只看是否綁定
const tag = computed(() => (info.value.binding ? BINDING_STATUS[info.value.status] : { label: '未綁定', tag: '' }));

let requestId = 0;
async function load() {
  const id = ++requestId;
  if (!props.unitId) { info.value = null; return; }
  try {
    const result = await staffBindingCall('unitStatus', props.projectId, { unitId: props.unitId });
    if (id === requestId) info.value = result;
  } catch (e) {
    // 附屬資訊：讀不到就不顯示，不打擾銷控操作
    console.warn('[UnitLineBinding] 讀取綁定狀態失敗:', e);
    if (id === requestId) info.value = null;
  }
}
watch(() => [props.projectId, props.unitId], () => { info.value = null; logsOpen.value = false; qrOpen.value = false; load(); }, { immediate: true });
watch(() => props.buyerKey, load);

async function unbind() {
  if (!window.confirm(`解除 ${props.unitId}「${info.value.binding.lineName || 'LINE 使用者'}」的綁定？`)) return;
  busy.value = true;
  try {
    info.value = await staffBindingCall('unbind', props.projectId, { unitId: props.unitId });
    toast.success('已解除綁定');
  } catch (e) {
    toast.error(bindingErrorText(e));
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.ulb { margin: 0 0 10px; padding: 9px 10px; border: 1px solid #e6e9ee; border-radius: 10px; background: #fff; }
.ulb-row { display: flex; align-items: center; gap: 10px; }
.ulb-icon { flex-shrink: 0; color: #06c755; }
.ulb-main { flex: 1 1 auto; min-width: 0; }
.ulb-title { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.ulb-sub { color: #6e6e73; font-size: 12px; }
.ulb-row .mac-btn { flex-shrink: 0; }
.ulb-diff { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-top: 8px; padding: 6px 10px; border-radius: 7px; background: rgba(255, 159, 10, 0.13); font-size: 12.5px; overflow-wrap: anywhere; }
.ulb-log-btn { margin-top: 6px; padding-left: 0; }
.ulb-logs { margin: 2px 0 0; padding: 0; list-style: none; font-size: 12px; color: #48484a; }
.ulb-logs li { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 0 10px; padding: 4px 0; border-top: 1px solid #f0f0f3; }
.ulb-logs time { color: #8e8e93; font-variant-numeric: tabular-nums; }
</style>
