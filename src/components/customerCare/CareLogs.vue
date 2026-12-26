<!-- 操作紀錄：依人員、戶別、日期、類型查詢並匯出 -->
<template>
  <div class="cl">
    <div class="cl-bar">
      <label class="cl-search"><v-icon size="18" color="#8e8e93">mdi-magnify</v-icon><input v-model.trim="filter.unitId" type="search" placeholder="戶別" aria-label="戶別" /></label>
      <select class="care-select" v-model="filter.operatorKey" aria-label="人員"><option value="">全部人員</option><option v-for="s in care.assignees.value" :key="s.userKey" :value="s.userKey">{{ s.name }}</option></select>
      <select class="care-select" v-model="filter.group" aria-label="類型"><option value="">全部類型</option><option v-for="g in LOG_GROUPS" :key="g.title" :value="g.title">{{ g.title }}</option></select>
      <div class="cl-dates"><MacDateInput v-model="filter.from" aria-label="開始日期" /><span>–</span><MacDateInput v-model="filter.to" aria-label="結束日期" /></div>
      <button type="button" class="mac-btn cl-export" :disabled="exporting || !logs?.length" @click="exportExcel"><v-progress-circular v-if="exporting" indeterminate size="14" width="2" /><v-icon v-else size="16">mdi-download</v-icon>匯出</button>
    </div>
    <div class="cl-body">
      <div v-if="error" class="mac-callout mac-callout--error">{{ error }}<button type="button" class="mac-btn mac-btn--sm" @click="load">重試</button></div>
      <div v-else-if="!logs" class="mac-list-loading"><v-progress-circular indeterminate size="26" width="3" color="#0071e3" /></div>
      <div v-else-if="!logs.length && !next" class="mac-list-empty">沒有紀錄</div>
      <template v-else><div class="cl-card"><LogRow v-for="l in logs" :key="l.id" :log="l" /></div><div v-if="next" class="cl-more"><button type="button" class="mac-btn" :disabled="loading" @click="loadMore">{{ loading ? '讀取中' : '更多' }}</button></div></template>
    </div>
  </div>
</template>

<script setup>
import { onActivated, onMounted, reactive, ref, watch } from 'vue';
import { useToast } from './careToast';
import MacDateInput from '@/components/MacDateInput.vue';
import LogRow from './LogRow.vue';
import { useCare } from './useCare';
import { careErrorText, fullTime, LOG_GROUPS, LOG_LABEL, todayKey } from './careApi';

const care = useCare();
const toast = useToast();
const MAX_EXPORT = 10000;
const filter = reactive({ unitId: '', operatorKey: '', group: '', from: '', to: '' });
const logs = ref(null);
const next = ref(null);
const error = ref('');
const loading = ref(false);
const exporting = ref(false);
let seq = 0;
const query = () => ({ unitId: filter.unitId, operatorKey: filter.operatorKey, from: filter.from, to: filter.to, actions: LOG_GROUPS.find(g => g.title === filter.group)?.value || [] });

async function load() {
  const mine = ++seq;
  error.value = '';
  try { const r = await care.call('logs', query()); if (mine === seq) { logs.value = r.logs; next.value = r.next; } } catch (e) { if (mine === seq) error.value = careErrorText(e); }
}
async function loadMore() {
  const mine = seq;
  loading.value = true;
  try { const r = await care.call('logs', { ...query(), before: next.value }); if (mine === seq) { logs.value = [...logs.value, ...r.logs]; next.value = r.next; } } catch (e) { toast.error(careErrorText(e)); } finally { loading.value = false; }
}
let timer = null;
watch(filter, () => { clearTimeout(timer); timer = setTimeout(load, 350); });
onMounted(load);
let first = true;
onActivated(() => { if (first) { first = false; return; } load(); });

async function exportExcel() {
  exporting.value = true;
  try {
    const rows = [];
    let before = null;
    do {
      const r = await care.call('logs', { ...query(), before });
      rows.push(...r.logs);
      before = r.next;
    } while (before && rows.length < MAX_EXPORT);
    const { default: ExcelJS } = await import('exceljs');
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet('操作紀錄', { views: [{ state: 'frozen', ySplit: 1 }] });
    sheet.columns = [{ header: '時間', key: 'at', width: 20 }, { header: '人員', key: 'who', width: 14 }, { header: '類型', key: 'action', width: 18 }, { header: '戶別', key: 'units', width: 22 }, { header: '內容', key: 'summary', width: 70 }];
    rows.forEach(l => sheet.addRow({ at: fullTime(l.at), who: l.operatorName, action: LOG_LABEL[l.action] || l.action, units: l.unitIds.join('、'), summary: l.summary }));
    sheet.getRow(1).font = { bold: true };
    sheet.eachRow((row) => { row.alignment = { vertical: 'top', wrapText: true }; });
    const url = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${care.boot.value.projectName}_客服操作紀錄_${todayKey()}.xlsx` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    if (before) toast.warning(`只匯出最近 ${rows.length} 筆，請縮小日期範圍`);
    care.call('logAdd', { kind: 'export', summary: `操作紀錄 ${rows.length} 筆` }).catch(e => console.warn('[customerCare] 寫入紀錄失敗:', e));
  } catch (e) { toast.error(careErrorText(e)); } finally { exporting.value = false; }
}
</script>

<style scoped>
.cl { display: flex; flex-direction: column; }
.cl-bar { flex-shrink: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; width: 100%; max-width: 1132px; margin: 0 auto; padding: 12px 16px; }
.cl-search { display: flex; align-items: center; gap: 6px; flex: 0 1 170px; height: 36px; padding: 0 11px; border-radius: 9px; background: #fff; box-shadow: 0 0 0 1px #d8d8dd; }
.cl-search input { width: 100%; min-width: 0; border: 0; outline: 0; background: transparent; font: inherit; font-size: 16px; }
.cl-bar select { height: 36px; padding: 0 8px; border: 1px solid #d8d8dd; border-radius: 9px; background: #fff; color: #1d1d1f; font: inherit; }
.cl-dates { display: grid; grid-template-columns: minmax(0, 146px) auto minmax(0, 146px); align-items: center; gap: 6px; }
.cl-export { height: 36px; margin-left: auto; }
.cl-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 16px 24px; }
.cl-body > * { max-width: 1100px; margin-right: auto; margin-left: auto; }
.cl-card { overflow: hidden; border-radius: 14px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08); }
.cl-more { display: flex; justify-content: center; padding: 16px; }
@media (max-width: 899px) { .cl-bar { padding: 10px 12px; } .cl-search { flex: 1 1 60%; order: -2; } .cl-bar select { flex: 1 1 120px; } .cl-dates { flex: 1 1 100%; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); } .cl-export { order: -1; } .cl-body { padding: 0 12px 20px; } }
</style>
