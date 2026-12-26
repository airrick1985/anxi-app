<!-- 銷控戶別視窗：簽約後填交接事項移交客服；移交後銷售看不到客服對話，只看得到狀態 -->
<template>
  <div v-if="info?.enabled && info.customer" class="uh">
    <div class="uh-row">
      <v-icon size="22" color="#6e6e73">mdi-account-arrow-right-outline</v-icon>
      <div class="uh-main"><div class="uh-title"><span>客服</span><span class="mac-tag" :class="{ pending: 'mac-tag--orange', handed: 'mac-tag--blue', active: 'mac-tag--green' }[info.state]">{{ STATE_LABEL[info.state] }}</span></div><div v-if="sub" class="uh-sub">{{ sub }}</div></div>
      <button type="button" class="mac-btn mac-btn--sm" :class="{ 'mac-btn--primary': info.state === 'pending' }" @click="start">{{ info.state === 'pending' ? '移交客服' : '補充' }}</button>
    </div>
    <v-dialog v-model="open" max-width="460" content-class="mac-dialog-fit" :persistent="!!note.trim()">
      <div class="mac-sheet"><div class="mac-sheet-head">{{ unitId }} {{ info.state === 'pending' ? '移交客服' : '補充交接事項' }}<button type="button" class="mac-sheet-close" aria-label="關閉" @click="open = false"><v-icon size="18">mdi-close</v-icon></button></div>
        <div class="mac-sheet-section">
          <div v-if="info.note" class="uh-prev"><small>{{ info.byName }}・{{ fullTime(info.at) }}</small>{{ info.note }}</div>
          <textarea v-model="note" class="uh-input" rows="6" maxlength="2000" placeholder="例如：承諾事項、付款方式、聯絡時間" aria-label="交接事項"></textarea>
          <div v-if="error" class="mac-callout mac-callout--error">{{ error }}</div>
        </div>
        <div class="mac-sheet-foot"><span class="mac-spacer"></span><button type="button" class="mac-btn" @click="open = false">取消</button><button type="button" class="mac-btn mac-btn--primary" :disabled="saving || (info.state !== 'pending' && !note.trim())" @click="submit">{{ info.state === 'pending' ? '移交' : '送出' }}</button></div>
      </div>
    </v-dialog>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useToast } from 'vue-toastification';
import { careCall, careErrorText, fullTime, STATE_LABEL } from './careApi';

const props = defineProps({ projectId: { type: String, required: true }, unitId: { type: String, default: '' }, buyerKey: { type: String, default: '' } });
const toast = useToast();
const info = ref(null);
const open = ref(false);
const note = ref('');
const error = ref('');
const saving = ref(false);
const sub = computed(() => (info.value.state === 'active' ? info.value.assigneeName : info.value.byName ? `${info.value.byName}・${fullTime(info.value.at)}` : ''));

let seq = 0;
async function load() {
  const mine = ++seq;
  info.value = null;
  if (!props.unitId) return;
  try { const r = await careCall('handoverInfo', props.projectId, { unitId: props.unitId }); if (mine === seq) info.value = r; } catch (e) { console.warn('[UnitHandover] 讀取交接狀態失敗:', e); }
}
watch(() => [props.projectId, props.unitId, props.buyerKey], load, { immediate: true });
function start() { note.value = ''; error.value = ''; open.value = true; }
async function submit() {
  saving.value = true;
  error.value = '';
  try { info.value = await careCall('handover', props.projectId, { unitId: props.unitId, note: note.value }); open.value = false; toast.success('已送出'); } catch (e) { error.value = careErrorText(e); } finally { saving.value = false; }
}
</script>

<style scoped>
.uh { margin: 0 0 12px; padding: 9px 12px; border-radius: 10px; background: #f5f5f7; color: #1d1d1f; font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang TC", "Noto Sans TC", sans-serif; font-size: 14px; }
.uh-row { display: flex; align-items: center; gap: 10px; }
.uh-main { flex: 1 1 auto; min-width: 0; }
.uh-title { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-weight: 600; }
.uh-sub { color: #6e6e73; font-size: 12.5px; overflow-wrap: anywhere; }
.uh-prev { margin-bottom: 10px; padding: 9px 12px; border-radius: 9px; background: #f5f5f7; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.uh-prev small { display: block; color: #6e6e73; }
.uh-input { display: block; width: 100%; padding: 9px 12px; border: 1px solid #d8d8dd; border-radius: 9px; background: #fff; color: #1d1d1f; font: inherit; font-size: 16px; line-height: 1.5; resize: vertical; }
.uh .mac-callout { margin-top: 10px; }
</style>
