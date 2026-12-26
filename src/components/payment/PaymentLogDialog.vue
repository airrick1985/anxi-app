<!-- 一戶的繳款修改紀錄，可以復原 -->
<template>
  <v-dialog :model-value="true" max-width="620" scrollable content-class="mac-dialog-fit" @update:model-value="v => !v && emit('close')">
    <v-card class="mac-sheet pl">
      <div class="mac-sheet-head"><v-icon size="18">mdi-history</v-icon><span>{{ unitId }} 修改紀錄</span><button type="button" class="mac-sheet-close" aria-label="關閉" @click="emit('close')"><v-icon size="18">mdi-close</v-icon></button></div>
      <v-card-text class="pl-body">
        <div v-if="error" class="mac-callout mac-callout--error"><v-icon size="16">mdi-alert-circle-outline</v-icon><span>{{ error }}</span></div>
        <div v-if="!logs && !error" class="mac-list-loading"><v-progress-circular indeterminate size="24" width="3" color="#0071e3" /></div>
        <div v-else-if="logs && !logs.length" class="mac-list-empty">沒有修改紀錄</div>
        <div v-for="log in logs || []" :key="log.id" class="pl-row" :class="{ 'is-undone': log.undone }">
          <div class="pl-main">
            <div class="pl-head"><b>{{ PAYMENT_LOG_LABEL[log.action] || '修改' }}</b><span v-if="log.batchId" class="mac-tag">整批</span><span v-if="log.undone" class="mac-tag">已復原</span></div>
            <div class="pl-text">{{ log.summary }}</div>
            <div v-if="log.reason && log.action !== 'payment-undo'" class="pl-sub">原因：{{ log.reason }}</div>
            <div class="pl-sub">{{ fullTime(log.at) }}・{{ log.operatorName }}</div>
          </div>
          <button v-if="log.undoable" type="button" class="mac-btn" :disabled="!!busy" @click="undo(log)"><v-progress-circular v-if="busy === log.id" indeterminate size="14" width="2" /><v-icon v-else size="16">mdi-undo</v-icon>復原</button>
        </div>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { onMounted, ref } from 'vue';
import { useToast } from '@/components/customerCare/careToast';
import { callPayments, paymentWarnings } from '@/utils/paymentRecordActions';
import { PAYMENT_LOG_LABEL } from './paymentLabels';

const props = defineProps({ target: { type: Object, required: true }, unitId: { type: String, required: true } });
const emit = defineEmits(['close', 'saved']);
const toast = useToast();
const logs = ref(null);
const error = ref('');
const busy = ref('');
const fullTime = iso => (iso ? new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '');

async function load() {
  try { ({ logs: logs.value } = await callPayments(props.target, 'logs', { unitId: props.unitId })); error.value = ''; } catch (e) { error.value = e.message; }
}
onMounted(load);

async function undo(log) {
  busy.value = log.id;
  try {
    const result = await callPayments(props.target, 'undo', { logId: log.id });
    emit('saved', result.records);
    toast.success('已復原');
    paymentWarnings(result).forEach(toast.warning);
  } catch (e) { toast.error(e.message); }
  await load();
  busy.value = '';
}
</script>

<style scoped>
.pl-body { padding: 4px 16px 16px !important; }
.pl-row { display: flex; align-items: center; gap: 12px; padding: 12px 0; font-size: 14px; }
.pl-row + .pl-row { border-top: 1px solid #ececf0; }
.pl-main { flex: 1 1 auto; min-width: 0; }
.pl-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.pl-text { margin: 2px 0; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; }
.pl-sub { color: #6e6e73; font-size: 12.5px; overflow-wrap: anywhere; }
.is-undone .pl-text { color: #8e8e93; text-decoration: line-through; }
</style>
