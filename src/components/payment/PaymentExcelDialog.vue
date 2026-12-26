<!-- 繳款 Excel：下載、上傳（先預覽再寫入）、上傳紀錄與整批復原；簽約客戶管理與銷控到期清單共用 -->
<template>
  <v-dialog :model-value="true" max-width="980" persistent scrollable content-class="mac-dialog-fit">
    <v-card class="mac-sheet px">
      <div class="mac-sheet-head">
        <v-icon size="18">mdi-microsoft-excel</v-icon><span>繳款 Excel</span>
        <button type="button" class="mac-sheet-close" aria-label="關閉" :disabled="!!busy" @click="emit('close')"><v-icon size="18">mdi-close</v-icon></button>
      </div>
      <div class="px-tabs"><div class="mac-form-seg mac-form-seg--block"><button v-for="t in TABS" :key="t.id" type="button" class="mac-form-seg-btn" :class="{ 'is-active': tab === t.id }" :disabled="!!busy" @click="go(t.id)">{{ t.label }}</button></div></div>
      <v-card-text class="px-body">
        <div v-if="error" class="mac-callout mac-callout--error px-error"><v-icon size="16">mdi-alert-circle-outline</v-icon><span>{{ error }}</span></div>

        <!-- 下載 -->
        <template v-if="tab === 'download'">
          <div v-if="!source" class="mac-list-loading"><v-progress-circular v-if="!error" indeterminate size="24" width="3" color="#0071e3" /></div>
          <template v-else>
            <div class="px-line"><span><b>{{ withRecords.length }}</b> 戶已有紀錄，<b>{{ noRecords.length }}</b> 戶還沒有</span></div>
            <template v-if="noRecords.length">
              <div class="px-bar">
                <label class="px-all"><input type="checkbox" class="mac-check" :checked="allOn" :indeterminate.prop="!allOn && picked.size > 0" @change="toggleAll" />{{ picked.size ? `已選 ${picked.size} 戶` : '還沒有紀錄的戶別' }}</label>
                <v-menu content-class="mac-menu" location="bottom end" :offset="4">
                  <template #activator="{ props: menu }"><button type="button" class="mac-btn" v-bind="menu" :disabled="!picked.size">更改期款<v-icon size="16">mdi-chevron-down</v-icon></button></template>
                  <v-card><v-list density="compact"><v-list-item v-for="o in bulkOptions" :key="o.value" :title="o.title" @click="applyBulk(o.value)" /></v-list></v-card>
                </v-menu>
              </div>
              <div class="px-card">
                <div v-for="u in noRecords" :key="u.unitId" class="px-unit">
                  <input type="checkbox" class="mac-check" :aria-label="`選擇 ${u.unitId}`" :checked="picked.has(u.unitId)" @change="toggle(u.unitId)" />
                  <span class="px-unit-name"><b>{{ u.unitId }}</b> {{ u.buyerName }}<small>{{ u.dealYuan ? `成交 ${money(u.dealYuan / 10000)} 萬` : '沒有成交價' }}</small></span>
                  <select v-model="choices[u.unitId]" class="mac-form-select px-select" :aria-label="`${u.unitId} 期款`"><option v-for="o in u.options" :key="o.value" :value="o.value">{{ o.title }}{{ o.matched ? '' : '（條件不符）' }}</option></select>
                  <span class="px-unit-sum">{{ estimates.get(u.unitId).length ? `${estimates.get(u.unitId).length} 期` : '—' }}</span>
                </div>
              </div>
            </template>
          </template>
        </template>

        <!-- 上傳 -->
        <template v-else-if="tab === 'upload'">
          <div v-if="done" class="px-done">
            <v-icon size="44" color="#34c759">mdi-check-circle</v-icon>
            <b>{{ countText(done.counts) || '沒有寫入' }}</b>
            <div v-if="done.skipped.length" class="px-card px-skip"><div class="px-skip-title">{{ done.skipped.length }} 列沒有寫入</div><div v-for="s in done.skipped" :key="s.row" class="px-skip-row"><span>第 {{ s.row }} 列</span><b>{{ s.unitId }}</b><span>{{ s.reason }}</span></div></div>
          </div>
          <button v-else-if="!preview" type="button" class="px-drop" :class="{ 'is-over': dragging }" :disabled="!!busy" @click="input.click()" @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="onDrop">
            <v-progress-circular v-if="busy" indeterminate size="30" width="3" color="#0071e3" /><v-icon v-else size="40" color="#1d6f42">mdi-file-upload-outline</v-icon><b>{{ busy || '選擇 Excel 檔案' }}</b>
          </button>
          <template v-else>
            <div class="px-stats"><button v-for="s in stats" :key="s.id" type="button" :class="[`is-${s.id}`, { 'is-active': kind === s.id }]" :disabled="!s.count" @click="kind = kind === s.id ? '' : s.id"><small>{{ s.label }}</small><b>{{ s.count }}</b></button></div>
            <div v-if="!preview.items.length" class="mac-list-empty">內容沒有變動</div>
            <div v-else class="px-card">
              <div v-for="i in shown" :key="i.row" class="px-item">
                <input v-if="i.kind !== 'error'" type="checkbox" class="mac-check" :aria-label="`寫入第 ${i.row} 列`" :checked="accepted.has(i.row)" @change="toggleRow(i)" /><v-icon v-else size="18" color="#d62d20">mdi-alert-circle</v-icon>
                <div class="px-item-main">
                  <div class="px-item-head"><span class="mac-tag" :class="KIND_TAG[i.kind]">{{ KIND_LABEL[i.kind] }}</span><b>{{ i.unitId || '—' }}</b><span>{{ i.period }}</span><span v-if="i.paid" class="mac-tag mac-tag--orange">已繳款</span><span v-if="i.conflict" class="mac-tag mac-tag--red">下載後有人改過</span><small>第 {{ i.row }} 列</small></div>
                  <div v-if="i.error" class="px-bad">{{ i.error }}</div>
                  <div v-else class="px-diff"><span v-for="d in diffText(i)" :key="d.label"><small>{{ d.label }}</small><template v-if="d.from !== undefined"><s>{{ d.from }}</s><v-icon size="13">mdi-arrow-right</v-icon></template><b>{{ d.to }}</b></span></div>
                </div>
              </div>
              <button v-if="filtered.length > limit" type="button" class="px-more" @click="limit += 200">再顯示 {{ Math.min(200, filtered.length - limit) }} 筆</button>
            </div>
            <div v-if="preview.totals.length" class="mac-callout mac-callout--warning px-totals"><v-icon size="16">mdi-alert-outline</v-icon><div><b>{{ preview.totals.length }} 戶各期合計與成交總價不同</b><div v-for="t in preview.totals.slice(0, totalsAll ? undefined : 5)" :key="t.unitId">{{ t.unitId }}：合計 {{ money(t.total) }}，成交 {{ money(t.deal) }}（{{ t.total > t.deal ? '多' : '少' }} {{ money(Math.abs(t.total - t.deal)) }}）</div><button v-if="preview.totals.length > 5 && !totalsAll" type="button" class="mac-link-btn" @click="totalsAll = true">顯示全部</button></div></div>
            <div v-if="needReason" class="pay-field px-reason"><label for="px-reason">修改已繳款的原因</label><input id="px-reason" v-model.trim="reason" class="pay-input" maxlength="200" /></div>
          </template>
          <input ref="input" type="file" accept=".xlsx" hidden @change="onPick" />
        </template>

        <!-- 上傳紀錄 -->
        <template v-else>
          <div v-if="!imports" class="mac-list-loading"><v-progress-circular v-if="!error" indeterminate size="24" width="3" color="#0071e3" /></div>
          <div v-else-if="!imports.length" class="mac-list-empty">還沒有上傳過</div>
          <div v-else class="px-card">
            <div v-for="b in imports" :key="b.id" class="px-batch">
              <div class="px-item-main"><b>{{ b.fileName || 'Excel 上傳' }}</b><span>{{ b.counts ? countText(b.counts) : (b.status === 'running' ? '寫入中' : '寫入中斷') }}</span><small>{{ fullTime(b.at) }}・{{ b.operatorName }}<template v-if="b.reason">・{{ b.reason }}</template></small></div>
              <span v-if="b.undoneAt" class="mac-tag">{{ b.undoneByName }} 已復原</span>
              <button v-else-if="b.undoable" type="button" class="mac-btn" :disabled="!!busy" @click="undoBatch(b)"><v-progress-circular v-if="busy === b.id" indeterminate size="14" width="2" /><v-icon v-else size="16">mdi-undo</v-icon>整批復原</button>
            </div>
          </div>
          <div v-if="undoResult?.skipped.length" class="px-card px-skip"><div class="px-skip-title">{{ undoResult.skipped.length }} 筆沒有復原</div><div v-for="(s, n) in undoResult.skipped" :key="n" class="px-skip-row"><b>{{ s.unitId }}</b><span>{{ s.period }}</span><span>{{ s.reason }}</span></div></div>
        </template>
      </v-card-text>
      <div class="mac-sheet-foot">
        <button v-if="tab === 'upload' && (preview || done)" type="button" class="mac-btn" :disabled="!!busy" @click="resetUpload">重新選擇</button>
        <span class="mac-spacer"></span>
        <button type="button" class="mac-btn" :disabled="!!busy" @click="emit('close')">關閉</button>
        <button v-if="tab === 'download'" type="button" class="mac-btn mac-btn--primary" :disabled="!source || !!busy || !rowCount" @click="download"><v-progress-circular v-if="busy" indeterminate size="14" width="2" />下載 {{ rowCount }} 列</button>
        <button v-else-if="tab === 'upload' && preview && !done" type="button" class="mac-btn mac-btn--primary" :disabled="!!busy || !accepted.size || (needReason && !reason)" @click="apply"><v-progress-circular v-if="busy" indeterminate size="14" width="2" />寫入 {{ accepted.size }} 筆</button>
      </div>
    </v-card>
  </v-dialog>
</template>

<script setup>
import { computed, onMounted, reactive, ref, shallowRef } from 'vue';
import { useToast } from '@/components/customerCare/careToast';
import { callPayments, paymentWarnings } from '@/utils/paymentRecordActions';
import { downloadPaymentWorkbook, excelRows, parsePaymentFile } from '@/utils/paymentExcel';
import { estimatePlan, planChoices, PLAN_NONE } from '@/utils/paymentPlanEstimate';
import { taipeiToday } from '@/utils/paymentRecordStatus';
import './payment.css';

const props = defineProps({ target: { type: Object, required: true }, projectName: { type: String, default: '' }, initialTab: { type: String, default: 'download' } });
const emit = defineEmits(['close', 'saved']);
const toast = useToast();
const TABS = [{ id: 'download', label: '下載' }, { id: 'upload', label: '上傳' }, { id: 'history', label: '上傳紀錄' }];
const KIND_LABEL = { add: '新增', edit: '修改', delete: '刪除', error: '有問題' };
const KIND_TAG = { add: 'mac-tag--green', edit: 'mac-tag--blue', delete: 'mac-tag--red', error: 'mac-tag--red' };
const FIELD_LABEL = { period: '期別', note: '備註', expectedDate: '預計日', expectedAmount: '預計金額', date: '繳款日', amount: '實繳金額', interest: '其中利息' };

const tab = ref(props.initialTab);
const busy = ref('');
const error = ref('');
const money = value => Number(value || 0).toLocaleString('en-US');
const fullTime = iso => (iso ? new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '');
const countText = c => [['add', '新增'], ['edit', '修改'], ['delete', '刪除']].filter(([k]) => c?.[k]).map(([k, name]) => `${name} ${c[k]} 筆`).join('、');
async function guard(label, fn) {
  busy.value = label;
  error.value = '';
  try { await fn(); } catch (e) { error.value = e.message; } finally { busy.value = ''; }
}

// ───────── 下載 ─────────
const source = shallowRef(null);
const choices = reactive({});
const picked = ref(new Set());
const withRecords = computed(() => source.value?.units.filter(u => u.records.length) || []);
const noRecords = computed(() => source.value?.plans || []);
const estimates = computed(() => new Map(noRecords.value.map(u => [u.unitId, estimatePlan(u, choices[u.unitId], source.value.templates, source.value.project)])));
const rows = computed(() => (source.value ? excelRows([...withRecords.value, ...noRecords.value.map(u => ({ ...u, records: [], estimate: estimates.value.get(u.unitId) }))].sort((a, b) => a.unitId.localeCompare(b.unitId, 'zh-Hant', { numeric: true }))) : []));
const rowCount = computed(() => rows.value.length);
const allOn = computed(() => noRecords.value.length > 0 && picked.value.size === noRecords.value.length);
const bulkOptions = computed(() => [...new Map(noRecords.value.flatMap(u => u.options).map(o => [o.value, o])).values()].sort((a, b) => Number(a.value === PLAN_NONE) - Number(b.value === PLAN_NONE)));
function toggle(id) { const next = new Set(picked.value); if (!next.delete(id)) next.add(id); picked.value = next; }
function toggleAll() { picked.value = allOn.value ? new Set() : new Set(noRecords.value.map(u => u.unitId)); }
/** 沒有合約期款、或沒有成交價的戶別選不到時維持原本的選擇 */
function applyBulk(value) { noRecords.value.filter(u => picked.value.has(u.unitId) && u.options.some(o => o.value === value)).forEach((u) => { choices[u.unitId] = value; }); }

async function loadSource() {
  await guard('load', async () => {
    const [table, plan] = await Promise.all([callPayments(props.target, 'table'), callPayments(props.target, 'planData')]);
    const plans = plan.units.map((u) => { const { choice, options } = planChoices(u, plan.templates, plan.project); choices[u.unitId] = choice; return { ...u, options }; });
    source.value = { units: table.units, plans, templates: plan.templates, project: plan.project };
  });
}
const download = () => guard('download', () => downloadPaymentWorkbook(rows.value, `${props.projectName || props.target.projectId}_繳款_${taipeiToday().replace(/-/g, '')}.xlsx`));

// ───────── 上傳 ─────────
const input = ref(null);
const dragging = ref(false);
const preview = shallowRef(null);
const accepted = ref(new Set());
const kind = ref('');
const limit = ref(200);
const totalsAll = ref(false);
const reason = ref('');
const done = shallowRef(null);
let upload = null;

const countOf = k => preview.value.items.filter(i => i.kind === k).length;
const stats = computed(() => [...['add', 'edit', 'delete', 'error'].map(id => ({ id, label: KIND_LABEL[id], count: countOf(id) })), { id: 'conflict', label: '有人改過', count: preview.value.items.filter(i => i.conflict).length }]);
const ORDER = { error: 0, delete: 2, edit: 3, add: 4 };
const filtered = computed(() => preview.value.items.filter(i => !kind.value || (kind.value === 'conflict' ? i.conflict : i.kind === kind.value)).sort((a, b) => (a.conflict ? 1 : ORDER[a.kind]) - (b.conflict ? 1 : ORDER[b.kind]) || a.row - b.row));
const shown = computed(() => filtered.value.slice(0, limit.value));
const needReason = computed(() => preview.value?.items.some(i => i.paid && accepted.value.has(i.row)));
const showValue = (field, value) => (value === null || value === '' || value === undefined ? '空白' : (['expectedAmount', 'amount', 'interest'].includes(field) ? money(value) : (/ate$/.test(field) ? String(value).replace(/-/g, '/') : value)));
function diffText(i) {
  if (i.kind === 'edit') return i.fields.map(f => ({ label: FIELD_LABEL[f], from: showValue(f, i.before[f]), to: showValue(f, i.after[f]) }));
  const r = i.after || i.before;
  return Object.keys(FIELD_LABEL).filter(f => f !== 'period' && r[f]).map(f => ({ label: FIELD_LABEL[f], to: showValue(f, r[f]) }));
}
function toggleRow(i) { const next = new Set(accepted.value); if (!next.delete(i.row)) next.add(i.row); accepted.value = next; }
function resetUpload() { preview.value = null; done.value = null; kind.value = ''; limit.value = 200; totalsAll.value = false; reason.value = ''; error.value = ''; upload = null; }

async function readFile(file) {
  if (!file) return;
  resetUpload();
  await guard('比對中', async () => {
    const parsed = await parsePaymentFile(file);
    const result = await callPayments(props.target, 'importPreview', { rows: parsed });
    // 重送同一次上傳時沿用編號，後端不會重複寫入
    upload = { rows: parsed, fileName: file.name, clientId: `imp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}` };
    // 下載後別人改過的，預設不覆蓋
    accepted.value = new Set(result.items.filter(i => i.kind !== 'error' && !i.conflict).map(i => i.row));
    preview.value = result;
  });
}
function onPick(e) { const [file] = e.target.files; e.target.value = ''; readFile(file); }
function onDrop(e) { dragging.value = false; readFile(e.dataTransfer.files[0]); }

async function apply() {
  await guard('apply', async () => {
    const accept = preview.value.items.filter(i => accepted.value.has(i.row)).map(i => ({ row: i.row, ver: i.ver }));
    const keep = new Set(accept.map(a => a.row));
    const result = await callPayments(props.target, 'importApply', { ...upload, rows: upload.rows.filter(r => keep.has(r.row)), accept, reason: reason.value });
    done.value = result;
    source.value = null;
    paymentWarnings(result).forEach(toast.warning);
    emit('saved');
  });
}

// ───────── 上傳紀錄 ─────────
const imports = ref(null);
const undoResult = shallowRef(null);
const loadImports = () => guard('imports', async () => { ({ imports: imports.value } = await callPayments(props.target, 'imports')); });
async function undoBatch(b) {
  if (!window.confirm(`復原「${b.fileName || 'Excel 上傳'}」？之後又修改過的不會變動。`)) return;
  await guard(b.id, async () => {
    undoResult.value = await callPayments(props.target, 'importUndo', { batchId: b.id });
    toast.success(`已復原 ${undoResult.value.undone} 筆`);
    source.value = null;
    emit('saved');
  });
  if (!error.value) await loadImports();
}

function go(id) {
  tab.value = id;
  error.value = '';
  if (id === 'download' && !source.value) loadSource();
  if (id === 'history') { undoResult.value = null; loadImports(); }
}
onMounted(() => go(tab.value));
</script>

<style scoped>
.px-tabs { padding: 12px 16px 0; background: #f5f5f7; }
.px-body { min-height: 320px; padding: 12px 16px 16px !important; background: #f5f5f7; font-size: 14px; }
.px-body > * + * { margin-top: 12px; }
.px-line { padding: 0 2px; }
.px-card { overflow: hidden; border-radius: 12px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.09); }
.px-bar { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.px-all { display: flex; align-items: center; gap: 10px; padding-left: 14px; font-weight: 600; }
.px-unit { display: grid; grid-template-columns: auto minmax(120px, 1fr) minmax(0, 300px) 52px; align-items: center; gap: 12px; padding: 8px 14px; }
.px-unit + .px-unit, .px-item + .px-item, .px-batch + .px-batch { border-top: 1px solid #f0f0f3; }
.px-unit-name { min-width: 0; overflow-wrap: anywhere; }
.px-unit-name small { display: block; color: #6e6e73; font-size: 12.5px; }
.px-unit-sum { color: #6e6e73; text-align: right; white-space: nowrap; }
.px-select { width: 100%; min-width: 0; }
.px-drop { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 12px; width: 100%; min-height: 280px; border: 2px dashed #c7c7cc; border-radius: 14px; background: #fff; color: #1d1d1f; font: inherit; font-size: 15px; cursor: pointer; }
.px-drop:hover, .px-drop.is-over { border-color: #1d6f42; background: #f3faf5; }
.px-stats { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
.px-stats button { padding: 8px 12px; border: 0; border-radius: 11px; background: #fff; color: #1d1d1f; font: inherit; text-align: left; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.09); cursor: pointer; }
.px-stats button:disabled { color: #8e8e93; cursor: default; }
.px-stats .is-active { box-shadow: 0 0 0 2px #0071e3; }
.px-stats small { display: block; font-size: 12.5px; }
.px-stats b { font-size: 20px; font-variant-numeric: tabular-nums; }
.px-stats .is-error:not(:disabled) b, .px-stats .is-conflict:not(:disabled) b, .px-stats .is-delete:not(:disabled) b { color: #b3261b; }
.px-item { display: flex; align-items: flex-start; gap: 12px; padding: 10px 14px; }
.px-item > .mac-check, .px-item > .v-icon { margin-top: 2px; }
.px-item-main { flex: 1 1 auto; min-width: 0; }
.px-item-head { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; overflow-wrap: anywhere; }
.px-item-head small { margin-left: auto; color: #8e8e93; }
.px-diff { display: flex; flex-wrap: wrap; gap: 3px 18px; margin-top: 4px; font-variant-numeric: tabular-nums; }
.px-diff > span { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px; overflow-wrap: anywhere; }
.px-diff small { color: #6e6e73; font-size: 12.5px; }
.px-diff s { color: #8e8e93; }
.px-diff b { font-weight: 600; }
.px-bad { margin-top: 3px; color: #b3261b; }
.px-more { width: 100%; padding: 12px; border: 0; border-top: 1px solid #f0f0f3; background: #fff; color: #0071e3; font: inherit; cursor: pointer; }
.px-totals { align-items: flex-start; font-size: 13.5px; line-height: 1.6; }
.px-done { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 32px 0 8px; font-size: 16px; }
.px-skip { width: 100%; font-size: 14px; }
.px-skip-title { padding: 10px 14px; color: #b3261b; font-weight: 600; }
.px-skip-row { display: flex; flex-wrap: wrap; gap: 4px 12px; padding: 8px 14px; border-top: 1px solid #f0f0f3; }
.px-batch { display: flex; align-items: center; gap: 12px; padding: 12px 14px; }
.px-batch .px-item-main { display: flex; flex-direction: column; gap: 2px; overflow-wrap: anywhere; }
.px-batch small { color: #6e6e73; font-size: 12.5px; }
@media (max-width: 899px) {
  .px-unit { grid-template-columns: auto minmax(0, 1fr) auto; }
  .px-select { grid-column: 2 / -1; grid-row: 2; height: 40px; font-size: 16px; }
  .px-stats { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
</style>
