<template>
  <v-dialog :model-value="show" max-width="400" content-class="mac-dialog-fit" @update:model-value="$emit('update:show', $event)">
    <div class="mac-sheet">
      <div class="mac-sheet-head">
        {{ unitId }} 綁定 QR Code
        <button type="button" class="mac-sheet-close" aria-label="關閉" @click="$emit('update:show', false)"><v-icon size="18">mdi-close</v-icon></button>
      </div>
      <div class="lbq-body">
        <div v-if="error" class="mac-callout mac-callout--error"><v-icon size="18">mdi-alert-circle-outline</v-icon>{{ error }}</div>
        <div v-else-if="!qr" class="lbq-loading"><v-progress-circular indeterminate size="28" width="3" color="#0071e3" /></div>
        <template v-else>
          <img :src="qr" class="lbq-qr" :alt="`${unitId} 綁定 QR Code`" />
          <div class="lbq-name">{{ invite.maskedName }}</div>
          <div class="lbq-channel">{{ data.channelName }}</div>
          <div class="lbq-actions">
            <button type="button" class="mac-btn" @click="copy"><v-icon size="16">mdi-link-variant</v-icon>複製連結</button>
            <a class="mac-btn" :href="qr" :download="`${data.projectName}_${unitId}_LINE綁定.png`"><v-icon size="16">mdi-download</v-icon>下載</a>
            <button type="button" class="mac-btn" @click="print"><v-icon size="16">mdi-printer-outline</v-icon>列印</button>
          </div>
        </template>
      </div>
      <div class="mac-sheet-foot">
        <button v-if="qr" type="button" class="mac-btn mac-btn--danger" :disabled="busy" @click="renew">重新產生</button>
        <span class="mac-spacer" />
        <button type="button" class="mac-btn" @click="$emit('update:show', false)">關閉</button>
      </div>
    </div>
  </v-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue';
import { useToast } from 'vue-toastification';
import { staffBindingCall, bindingErrorText, bindingQrDataUrl, printBindingCards } from '@/utils/customerLineBinding';

const props = defineProps({
  show: { type: Boolean, default: false },
  projectId: { type: String, required: true },
  unitId: { type: String, required: true },
});
const emit = defineEmits(['update:show', 'changed']);
const toast = useToast();

const data = ref(null);
const qr = ref('');
const error = ref('');
const busy = ref(false);
const invite = computed(() => data.value?.invites?.[0] || null);

async function load(renewCode = false) {
  busy.value = true;
  error.value = '';
  qr.value = '';
  try {
    const result = await staffBindingCall('createInvites', props.projectId, { unitIds: [props.unitId], renew: renewCode });
    if (!result.invites.length) throw new Error(result.skipped[0]?.reason || '無法產生');
    data.value = result;
    qr.value = await bindingQrDataUrl(result.invites[0].url);
    emit('changed');
  } catch (e) {
    error.value = bindingErrorText(e);
  } finally {
    busy.value = false;
  }
}
watch(() => props.show, (visible) => { if (visible) load(); }, { immediate: true });

function renew() {
  if (window.confirm('重新產生後，已交給客戶的 QR Code 會失效。確定重新產生？')) load(true);
}
async function copy() {
  try { await navigator.clipboard.writeText(invite.value.url); toast.success('已複製'); } catch { toast.error('複製失敗'); }
}
async function print() {
  try { await printBindingCards(async () => data.value); } catch (e) { toast.error(bindingErrorText(e)); }
}
</script>

<style scoped>
.lbq-body { padding: 18px 16px 16px; background: #fff; text-align: center; }
.lbq-loading { display: grid; place-items: center; height: 240px; }
.lbq-qr { display: block; width: 220px; height: 220px; margin: 0 auto; }
.lbq-name { margin-top: 8px; font-size: 16px; font-weight: 600; }
.lbq-channel { margin-top: 2px; color: #6e6e73; font-size: 13px; overflow-wrap: anywhere; }
.lbq-actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin-top: 14px; }
.mac-callout { text-align: left; }
</style>
