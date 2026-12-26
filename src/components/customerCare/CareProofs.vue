<!-- 待核對：客戶上傳的匯款證明，核對後標記已繳 -->
<template>
  <div>
    <div v-if="!rows" class="mac-list-loading"><v-progress-circular indeterminate size="26" width="3" color="#0071e3" /></div>
    <div v-else-if="!rows.length" class="mac-list-empty">沒有待核對的匯款證明</div>
    <div v-else class="cr-grid">
      <article v-for="r in rows" :key="`${r.unitId}|${r.recordId}`" class="cr-card">
        <button v-if="isImage(r.asset)" type="button" class="cr-thumb" aria-label="放大" @click="zoom = r"><img :src="r.asset.url" alt="" loading="lazy" /></button>
        <a v-else-if="r.asset" class="cr-thumb cr-doc" :href="r.asset.url" target="_blank" rel="noopener"><v-icon size="34" color="#c62f24">mdi-file-document-outline</v-icon>開啟檔案</a>
        <div v-else class="cr-thumb cr-doc">檔案已刪除</div>
        <div class="cr-main">
          <button type="button" class="cr-unit" @click="care.openUnit(r.unitId, 'pay')">{{ r.unitId }} {{ r.buyerName }}</button>
          <span>{{ paymentPeriodLabel(r.record) || '款項' }}</span>
          <strong>{{ r.record.expectedAmount ? money(r.record.expectedAmount) : '未填金額' }}</strong>
          <span class="cr-sub">預計 {{ slashDate(r.record.expectedDate) || '未定' }}・{{ shortTime(r.at) }} 上傳<template v-if="r.assigneeName">・{{ r.assigneeName }}</template></span>
        </div>
        <div class="cr-act">
          <button v-if="r.threadId" type="button" class="mac-icon-btn cr-icon" title="訊息" aria-label="訊息" @click="care.openThread(r.threadId)"><v-icon size="19">mdi-message-text-outline</v-icon></button>
          <button type="button" class="mac-btn" :disabled="!!busy" @click="dismiss(r)">略過</button>
          <button type="button" class="mac-btn mac-btn--primary" :disabled="!!busy" @click="open(r)"><v-progress-circular v-if="busy === r.recordId" indeterminate size="14" width="2" />標記已繳</button>
        </div>
      </article>
    </div>
    <CareLightbox v-if="zoom" :images="[zoom.asset]" @close="zoom = null" />
    <CareProofDialog v-if="paying" :target="paying" @close="paying = null" @done="onDone" />
  </div>
</template>

<script setup>
import { ref, shallowRef } from 'vue';
import { paymentPeriodLabel } from '@/utils/paymentRecordStatus';
import { useToast } from './careToast';
import CareLightbox from './CareLightbox.vue';
import CareProofDialog from './CareProofDialog.vue';
import { useCare } from './useCare';
import { careErrorText, money, shortTime, slashDate } from './careApi';

defineProps({ rows: { type: Array, default: null } });
const emit = defineEmits(['changed']);
const care = useCare();
const toast = useToast();
const zoom = ref(null);
const paying = shallowRef(null);
const busy = ref('');
const isImage = asset => /^image\//.test(asset?.mime || '');

async function open(r) {
  busy.value = r.recordId;
  try { paying.value = { unit: await care.call('unit', { unitId: r.unitId }), record: r.record, asset: r.asset }; } catch (e) { toast.error(careErrorText(e)); } finally { busy.value = ''; }
}
function onDone() { paying.value = null; emit('changed'); care.loadOverview(); }
async function dismiss(r) {
  if (!window.confirm(`略過 ${r.unitId} 的匯款證明？對話裡的檔案會保留。`)) return;
  busy.value = r.recordId;
  try { await care.call('proofDismiss', { unitId: r.unitId, recordId: r.recordId }); emit('changed'); care.loadOverview(); } catch (e) { toast.error(careErrorText(e)); } finally { busy.value = ''; }
}
</script>

<style scoped>
.cr-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
.cr-card { display: flex; flex-direction: column; overflow: hidden; border-radius: 14px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08); }
.cr-thumb { display: block; width: 100%; height: 190px; padding: 0; border: 0; background: #ececf0; cursor: zoom-in; }
.cr-thumb img { width: 100%; height: 100%; object-fit: contain; }
.cr-doc { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; color: #48484a; font-size: 13.5px; text-decoration: none; cursor: pointer; }
.cr-main { flex: 1 1 auto; display: flex; flex-direction: column; align-items: flex-start; gap: 3px; padding: 12px 14px 8px; overflow-wrap: anywhere; }
.cr-main strong { font-size: 19px; font-variant-numeric: tabular-nums; }
.cr-unit { padding: 0; border: 0; background: transparent; color: #1d1d1f; font: inherit; font-size: 15.5px; font-weight: 600; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.cr-unit:hover { color: #0066cc; }
.cr-sub { color: #6e6e73; font-size: 13px; }
.cr-act { display: flex; align-items: center; gap: 8px; padding: 4px 12px 12px; }
.cr-act .mac-btn { height: 36px; }
.cr-act .mac-btn--primary { flex: 1 1 auto; justify-content: center; }
.cr-icon { width: 36px; height: 36px; }
</style>
