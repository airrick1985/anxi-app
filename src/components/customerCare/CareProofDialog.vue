<!-- 把客戶傳來的圖片存成某一期的繳款憑證並標記已繳：先選期別，再用銷控原有的「標記已繳」視窗 -->
<template>
  <div>
    <CareSheet v-if="!record" title="標記已繳" :width="440" @close="$emit('close')">
      <div v-if="error" class="mac-callout mac-callout--error pd-error"><v-icon size="18">mdi-alert-circle-outline</v-icon>{{ error }}</div>
      <div v-else-if="!units" class="mac-list-loading"><v-progress-circular indeterminate size="24" width="3" color="#0071e3" /></div>
      <template v-else>
        <template v-for="u in units" :key="u.unitId">
          <div class="pd-unit">{{ u.unitId }} {{ u.buyer.name }}</div>
          <button v-for="r in u.payments.planned" :key="r.id" type="button" class="pd-row" @click="choose(u, r)">
            <span><b>{{ paymentPeriodLabel(r) || '款項' }}</b><small>{{ slashDate(r.expectedDate) || '未定日期' }}</small></span><span class="pd-amount">{{ r.expectedAmount ? money(r.expectedAmount) : '' }}</span><v-icon size="20" color="#c7c7cc">mdi-chevron-right</v-icon>
          </button>
          <div v-if="!u.payments.planned.length" class="pd-none">沒有待繳款項</div>
        </template>
      </template>
    </CareSheet>
    <MarkPaidDialog v-else :model-value="true" :record="record" :unit-id="unit.unitId" :drive-folder-url="unit.driveFolderUrl" :target="payTarget" :initial-file="file" :submit-handler="submit" @update:model-value="v => !v && $emit('close')" />
  </div>
</template>

<script setup>
import { onMounted, ref, shallowRef } from 'vue';
import { useToast } from './careToast';
import MarkPaidDialog from '@/components/payment/MarkPaidDialog.vue';
import { markPaymentRecordPaid, paymentWarnings } from '@/utils/paymentRecordActions';
import { paymentPeriodLabel } from '@/utils/paymentRecordStatus';
import CareSheet from './CareSheet.vue';
import { useCare } from './useCare';
import { assetToFile, careErrorText, money, slashDate } from './careApi';

// target：{ unit, record, asset } 已經知道是哪一期時直接開啟；asset 是客戶上傳的證明
const props = defineProps({ message: { type: Object, default: null }, unitIds: { type: Array, default: () => [] }, target: { type: Object, default: null } });
const emit = defineEmits(['close', 'done']);
const care = useCare();
const toast = useToast();
const payTarget = { scope: 'care', projectId: care.projectId };
const units = ref(null);
const unit = ref(null);
const record = ref(null);
const file = shallowRef(null);
const error = ref('');

async function choose(u, r) {
  const asset = props.target?.asset || props.message?.asset;
  if (asset && !file.value) {
    try { file.value = await assetToFile(asset); } catch { toast.warning('無法讀取圖片，請手動選擇憑證'); }
  }
  unit.value = u;
  // 清單上的是顯示用的摘要；寫入要用完整紀錄，才能判斷有沒有被別人改過
  record.value = u.payments?.records.find(x => x.id === r.id) || r;
}
onMounted(async () => {
  if (props.target) { choose(props.target.unit, props.target.record); return; }
  const ids = props.message?.unitId ? [props.message.unitId] : props.unitIds;
  if (!ids.length) { error.value = '這位客戶還沒有綁定戶別'; return; }
  try {
    const list = await Promise.all(ids.map(unitId => care.call('unit', { unitId })));
    units.value = list;
    // 客戶在自助頁指定了期別：直接帶入
    const match = props.message?.recordId && list[0].payments.planned.find(r => r.id === props.message.recordId);
    if (match) choose(list[0], match);
  } catch (e) { error.value = careErrorText(e); }
});

async function submit(input) {
  const result = await markPaymentRecordPaid(payTarget, unit.value.unitId, input);
  toast.success('已標記已繳');
  paymentWarnings(result).forEach(toast.warning);
  emit('done');
}
</script>

<style scoped>
.pd-error { margin: 14px; }
.pd-unit { padding: 12px 16px 6px; color: #6e6e73; font-size: 13px; font-weight: 600; }
.pd-row { display: flex; align-items: center; gap: 10px; width: 100%; min-height: 54px; padding: 8px 12px 8px 16px; border: 0; border-top: 1px solid #ececf0; background: #fff; color: #1d1d1f; font: inherit; text-align: left; cursor: pointer; }
.pd-row:hover { background: #f7f7f9; }
.pd-row > span:first-child { flex: 1 1 auto; min-width: 0; }
.pd-row b { display: block; overflow-wrap: anywhere; }
.pd-row small { color: #6e6e73; font-size: 13px; }
.pd-amount { font-weight: 600; font-variant-numeric: tabular-nums; }
.pd-none { padding: 4px 16px 16px; color: #8e8e93; }
</style>
