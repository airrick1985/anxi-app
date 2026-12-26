<!-- 客戶頁：一戶的買方、繳款、預約、文件、案件、待辦、備註、紀錄 -->
<template>
  <CareSheet full :width="920" height="min(88vh, 860px)" @close="$emit('close')">
    <template #title><span class="cu-title">{{ unitId }} {{ row?.buyerName || data?.buyer.name || '' }}</span></template>
    <div v-if="error" class="cu-state"><div class="mac-callout mac-callout--error"><v-icon size="18">mdi-alert-circle-outline</v-icon>{{ error }}</div><button type="button" class="mac-btn" @click="load">重試</button></div>
    <div v-else-if="!data" class="mac-list-loading"><v-progress-circular indeterminate size="26" width="3" color="#0071e3" /></div>
    <div v-else class="cu">
      <div class="cu-quick">
        <button type="button" class="cu-act" :disabled="!data.line.threadId" @click="care.openThread(data.line.threadId)"><span><v-icon size="23">mdi-message-text-outline</v-icon></span>訊息</button>
        <a class="cu-act" :class="{ 'is-off': !data.buyer.phone }" :href="data.buyer.phone ? `tel:${data.buyer.phone}` : undefined"><span><v-icon size="23">mdi-phone-outline</v-icon></span>電話</a>
        <button type="button" class="cu-act" @click="care.openNotice({ unitIds: [unitId] })"><span><v-icon size="23">mdi-bullhorn-outline</v-icon></span>通知</button>
        <button type="button" class="cu-act" @click="caseOpen = {}"><span><v-icon size="23">mdi-clipboard-plus-outline</v-icon></span>案件</button>
      </div>

      <div v-if="data.state !== 'active'" class="cu-handed">
        <div><b>{{ STATE_LABEL[data.state] }}</b><small v-if="data.handover">{{ data.handover.byName }}・{{ fullTime(data.handover.at) }}</small></div>
        <button type="button" class="mac-btn mac-btn--primary" :disabled="busy" @click="run('accept', { unitIds: [unitId] }, '已接手')">接手</button>
      </div>

      <nav class="cu-tabs"><button v-for="s in sections" :key="s.id" type="button" :class="{ 'is-active': section === s.id }" @click="section = s.id">{{ s.label }}<span v-if="s.count">{{ s.count }}</span></button></nav>

      <div v-show="section === 'info'" class="cu-pane">
        <div class="cu-group">
          <div class="cu-item"><span>負責客服</span>
            <v-menu content-class="mac-menu" location="bottom end" :offset="4">
              <template #activator="{ props: menu }"><button type="button" class="mac-btn" v-bind="menu">{{ data.assigneeName || '未指派' }}<v-icon size="16">mdi-chevron-down</v-icon></button></template>
              <v-card><v-list density="compact"><v-list-item v-for="s in care.assignees.value" :key="s.userKey" :title="s.name" :active="s.userKey === data.assigneeKey" @click="run('assign', { unitIds: [unitId], assigneeKey: s.userKey }, '已指派')" /><v-list-item title="不指定" @click="run('assign', { unitIds: [unitId], assigneeKey: '' }, '已取消指派')" /></v-list></v-card>
            </v-menu>
          </div>
          <div class="cu-item"><span>電話</span><b>{{ data.buyer.phone || '—' }}</b></div>
          <div v-if="data.buyer.email" class="cu-item"><span>Email</span><b>{{ data.buyer.email }}</b></div>
          <div v-if="data.buyer.address" class="cu-item"><span>通訊地址</span><b>{{ data.buyer.address }}</b></div>
          <div class="cu-item"><span>簽約日期</span><b>{{ slashDate(data.buyer.signedAt) || '—' }}</b></div>
          <div v-if="data.buyer.parkings.length" class="cu-item"><span>車位</span><b>{{ data.buyer.parkings.join('、') }}</b></div>
          <div class="cu-item"><span>銷售</span><b>{{ data.buyer.salesperson.join('、') || '—' }}</b></div>
        </div>
        <UnitLineBinding :project-id="care.projectId" :unit-id="unitId" class="cu-line" />
        <div class="cu-group"><div class="cu-label">預約</div><div v-for="(b, i) in data.bookings" :key="i" class="cu-item"><span>{{ b.type }}</span><b>{{ slashDate(b.date) }} {{ b.timeSlot }}</b><span class="mac-tag">{{ b.status || '預約中' }}</span></div><div v-if="!data.bookings.length" class="cu-none">沒有預約</div></div>
        <div v-if="data.handover" class="cu-group">
          <div class="cu-label">交接事項</div>
          <div class="cu-text">{{ data.handover.note || '沒有填寫' }}</div>
          <div class="cu-sub">{{ data.handover.byName }}・{{ fullTime(data.handover.at) }}</div>
        </div>
      </div>

      <div v-show="section === 'pay'" class="cu-pane">
        <div class="cu-group cu-item"><span>自動提醒</span><input type="checkbox" class="mac-switch" aria-label="自動提醒" :checked="!data.remindPaused" :disabled="busy" @change="run('remindPaused', { unitId, paused: !$event.target.checked }, $event.target.checked ? '已恢復自動提醒' : '已暫停自動提醒')" /></div>
        <PaymentRecordsPanel :model-value="data.payments.records" writable scope="care" default-expanded :total-price-wan="data.dealWan" :unit-id="unitId" :drive-folder-url="data.driveFolderUrl" :project-id="care.projectId" @saved="onPaid">
          <template #planned-tags="{ record }"><span v-if="data.proofs[record.id]" class="mac-tag mac-tag--green">客戶已傳憑證</span><span v-if="data.reminded[record.id]" class="mac-tag">{{ shortTime(data.reminded[record.id]) }} 已通知</span></template>
          <template #planned-actions="{ record }"><button v-if="!isBankLoanRecord(record)" type="button" class="mac-btn mac-btn--sm" @click="care.openNotice({ type: 'payment', targets: [{ unitId, recordId: record.id }] })">通知</button></template>
        </PaymentRecordsPanel>
      </div>

      <div v-show="section === 'cases'" class="cu-pane">
        <div class="cu-group">
          <div class="cu-label">案件<span class="cu-grow"></span><button type="button" class="mac-btn" @click="caseOpen = {}"><v-icon size="16">mdi-plus</v-icon>新增</button></div>
          <CaseRow v-for="c in data.cases" :key="c.id" :item="c" hide-unit @click="caseOpen = { id: c.id }" />
          <div v-if="!data.cases.length" class="cu-none">沒有案件</div>
        </div>
        <div class="cu-group"><div class="cu-label">待辦</div><TodoList :items="data.todos" :unit-id="unitId" @changed="load" /></div>
      </div>

      <div v-show="section === 'docs'" class="cu-pane">
        <div class="cu-group">
          <div class="cu-label">客戶可以看到的文件<span class="cu-grow"></span><button type="button" class="mac-btn"  @click="docInput.click()"><v-icon size="16">mdi-plus</v-icon>新增</button></div>
          <div v-for="d in data.docs" :key="d.id" class="cu-doc"><v-icon size="24" color="#6e6e73">mdi-file-document-outline</v-icon><a :href="d.file.url" target="_blank" rel="noopener"><b>{{ d.title }}</b><span class="cu-sub">{{ shortTime(d.at) }}・{{ d.openCount ? `已開啟 ${d.openCount} 次` : '未開啟' }}</span></a><button type="button" class="mac-icon-btn mac-icon-btn--danger cu-del" aria-label="移除" @click="removeDoc(d)"><v-icon size="19">mdi-trash-can-outline</v-icon></button></div>
          <div v-if="!data.docs.length" class="cu-none">沒有文件</div>
          <input ref="docInput" type="file" multiple hidden @change="docFiles = [...$event.target.files]; $event.target.value = ''" />
        </div>
      </div>

      <div v-show="section === 'notes'" class="cu-pane">
        <div class="cu-group cu-note-new"><textarea v-model="note" class="mac-form-textarea" rows="3" placeholder="內部備註，客戶看不到"></textarea><button type="button" class="mac-btn mac-btn--primary" :disabled="!note.trim() || busy" @click="addNote">儲存</button></div>
        <div v-for="n in data.notes" :key="n.id" class="cu-group"><div class="cu-text">{{ n.text }}</div><div class="cu-sub cu-note-foot">{{ n.byName }}・{{ fullTime(n.at) }}<button v-if="n.byKey === care.me.value.userKey || care.me.value.isAdmin" type="button" class="mac-link-btn" @click="removeNote(n)">刪除</button></div></div>
        <div v-if="!data.notes.length" class="cu-none">沒有備註</div>
      </div>

      <div v-show="section === 'logs'" class="cu-pane"><div class="cu-group"><LogRow v-for="l in data.logs" :key="l.id" :log="l" hide-unit /><div v-if="!data.logs.length" class="cu-none">沒有紀錄</div></div></div>
    </div>

    <CaseDialog v-if="caseOpen" :case-id="caseOpen.id" :unit-id="unitId" @close="caseOpen = null" @changed="load" />
    <DocAddDialog v-if="docFiles.length" :unit-id="unitId" :files="docFiles" :line-state="data.line.state" @close="docFiles = []" @changed="load" />
  </CareSheet>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { useToast } from './careToast';
import UnitLineBinding from '@/components/customerLine/UnitLineBinding.vue';
import { isBankLoanRecord } from '@/utils/paymentRecordStatus';
import PaymentRecordsPanel from '@/components/PaymentRecordsPanel.vue';
import CareSheet from './CareSheet.vue';
import CaseRow from './CaseRow.vue';
import CaseDialog from './CaseDialog.vue';
import DocAddDialog from './DocAddDialog.vue';
import TodoList from './TodoList.vue';
import LogRow from './LogRow.vue';
import { useCare } from './useCare';
import { careErrorText, fullTime, shortTime, slashDate, STATE_LABEL } from './careApi';

const props = defineProps({ unitId: { type: String, required: true }, initialSection: { type: String, default: '' } });
defineEmits(['close']);
const care = useCare();
const toast = useToast();
const row = computed(() => care.customerMap.value.get(props.unitId));
const data = ref(null);
const error = ref('');
const busy = ref(false);
const section = ref(props.initialSection || 'info');
const caseOpen = ref(null);
const note = ref('');
const docInput = ref(null);
const docFiles = ref([]);

const sections = computed(() => [
  { id: 'info', label: '資料' }, { id: 'pay', label: '繳款', count: data.value?.payments.summary.overdueCount }, { id: 'cases', label: '案件', count: data.value?.cases.filter(c => c.status !== 'done').length },
  { id: 'docs', label: '文件' }, { id: 'notes', label: '備註', count: 0 }, { id: 'logs', label: '紀錄' },
]);

async function load() {
  error.value = '';
  try { data.value = await care.call('unit', { unitId: props.unitId }); } catch (e) { if (!data.value) error.value = careErrorText(e); }
}
onMounted(load);
watch(care.rev, load);

async function run(action, payload, message) {
  busy.value = true;
  try { await care.call(action, payload); toast.success(message); await Promise.all([load(), care.loadOverview()]); return true; } catch (e) { toast.error(careErrorText(e)); await load(); return false; } finally { busy.value = false; }
}
async function addNote() { if (await run('noteAdd', { unitId: props.unitId, text: note.value }, '已儲存')) note.value = ''; }
function removeNote(n) { if (window.confirm('刪除這則備註？')) run('noteRemove', { id: n.id }, '已刪除'); }
function removeDoc(d) { if (window.confirm(`移除「${d.title}」？客戶將看不到這份文件。`)) run('docRemove', { id: d.id }, '已移除'); }
/** 先換成剛存好的紀錄，再重新讀取合計與提醒狀態 */
function onPaid(records) { data.value.payments.records = records; load(); care.loadOverview(); }
</script>

<style scoped>
.cu-title { font-size: 17px; font-weight: 700; overflow-wrap: anywhere; }
.cu { min-height: 100%; padding-bottom: 28px; background: #f5f5f7; }
.cu-state { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 32px 16px; }
.cu-quick { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; max-width: 420px; margin: 0 auto; padding: 16px 12px 10px; }
.cu-act { display: flex; flex-direction: column; align-items: center; gap: 5px; padding: 0; border: 0; background: transparent; color: #1d1d1f; font: inherit; font-size: 13px; text-decoration: none; cursor: pointer; }
.cu-act span { display: grid; place-items: center; width: 52px; height: 52px; border-radius: 50%; background: #fff; color: #0071e3; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.09), 0 1px 3px rgba(0, 0, 0, 0.06); }
.cu-act:hover span { background: #eaf3ff; }
.cu-act:disabled, .cu-act.is-off { opacity: 0.38; pointer-events: none; }
.cu-handed { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 4px 16px 6px; padding: 10px 14px; border-radius: 12px; background: #fff1d6; }
.cu-handed small { display: block; color: #6b4a00; font-size: 12.5px; }
.cu-tabs { position: sticky; top: 0; z-index: 2; display: flex; gap: 2px; padding: 8px 12px; overflow-x: auto; background: rgba(245, 245, 247, 0.97); scrollbar-width: none; }
.cu-tabs::-webkit-scrollbar { display: none; }
.cu-tabs button { display: inline-flex; align-items: center; gap: 5px; flex-shrink: 0; height: 34px; padding: 0 13px; border: 0; border-radius: 17px; background: transparent; color: #48484a; font: inherit; font-weight: 500; cursor: pointer; }
.cu-tabs button.is-active { background: #1d1d1f; color: #fff; }
.cu-tabs span { min-width: 18px; padding: 0 5px; border-radius: 9px; background: #e0352b; color: #fff; font-size: 11.5px; font-weight: 700; line-height: 18px; }
.cu-pane { display: flex; flex-direction: column; gap: 12px; padding: 4px 16px 0; }
.cu-group { overflow: hidden; border-radius: 12px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.07); }
.cu-label { display: flex; align-items: center; gap: 8px; min-height: 42px; padding: 6px 14px 4px; color: #6e6e73; font-size: 13px; font-weight: 600; }
.cu-grow { flex: 1 1 auto; }
.cu-item { display: flex; align-items: center; gap: 12px; min-height: 46px; padding: 7px 14px; }
.cu-item + .cu-item { border-top: 1px solid #f0f0f3; }
.cu-item > span:first-child { flex-shrink: 0; min-width: 68px; margin-right: auto; color: #6e6e73; }
.cu-item b { font-weight: 500; text-align: right; overflow-wrap: anywhere; user-select: text; }
.cu-line { margin: 0 !important; }
.cu-text { padding: 2px 14px 8px; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; }
.cu-group > .cu-text:first-child { padding-top: 12px; }
.cu-sub { color: #6e6e73; font-size: 13px; }
.cu-group > .cu-sub { padding: 0 14px 12px; }
.cu-note-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.cu-none { padding: 14px; color: #8e8e93; text-align: center; }
.cu-doc { display: flex; align-items: center; gap: 10px; padding: 8px 8px 8px 14px; border-top: 1px solid #f0f0f3; }
.cu-doc a { flex: 1 1 auto; min-width: 0; color: #1d1d1f; text-decoration: none; }
.cu-doc b { display: block; overflow-wrap: anywhere; }
.cu-del { width: 40px; height: 40px; }
.cu-note-new { display: flex; flex-direction: column; align-items: flex-end; gap: 8px; padding: 12px; }
.cu-note-new textarea { width: 100%; font-size: 16px; }
@media (max-width: 899px) { .cu-tabs { justify-content: space-between; padding: 8px 10px; } .cu-tabs button { padding: 0 11px; font-size: 15px; } .cu-pane { padding: 4px 12px 0; } }
</style>
