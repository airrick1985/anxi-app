<!-- 繳款：全案總表（一期一列，可直接新增、修改、刪除）、待核對的匯款證明、逾期待發 -->
<template>
  <div class="cy">
    <div class="cy-bar">
      <div class="mac-form-seg cy-seg"><button v-for="v in VIEWS" :key="v.id" type="button" class="mac-form-seg-btn" :class="{ 'is-active': view === v.id }" @click="view = v.id">{{ v.label }}<span v-if="counts[v.id]" class="cy-count">{{ counts[v.id] }}</span></button></div>
      <button type="button" class="mac-btn cy-excel" @click="excelOpen = true"><v-icon size="17">mdi-microsoft-excel</v-icon>Excel</button>
      <button type="button" class="mac-btn mac-btn--primary" :disabled="!units" @click="adding = true"><v-icon size="17">mdi-plus</v-icon>新增</button>
    </div>

    <div ref="body" class="cy-body" @scroll.passive="onScroll">
      <div v-if="error" class="mac-callout mac-callout--error cy-error"><v-icon size="18">mdi-alert-circle-outline</v-icon>{{ error }}<button type="button" class="mac-btn mac-btn--sm" @click="load">重試</button></div>
      <CareProofs v-if="view === 'proofs'" class="cy-narrow" :rows="proofs" @changed="load" />
      <CareOverdue v-else-if="view === 'overdue'" class="cy-narrow" :rows="overdue" />
      <div v-else-if="!units" class="mac-list-loading"><v-progress-circular v-if="!error" indeterminate size="26" width="3" color="#0071e3" /></div>

      <template v-else>
        <div class="cy-stats">
          <button v-for="s in stats" :key="s.id" type="button" :class="[`is-${s.id}`, { 'is-active': s.active }]" @click="s.go()"><small>{{ s.label }}</small><b>{{ s.value }}</b><span v-if="s.sub">{{ s.sub }}</span></button>
        </div>

        <div class="cy-filter">
          <label class="cy-search"><v-icon size="18" color="#8e8e93">mdi-magnify</v-icon><input v-model="keyword" type="search" placeholder="戶別、姓名、期別" aria-label="搜尋" /></label>
          <select v-model="state" class="care-select" aria-label="狀態"><option value="">全部狀態</option><option v-for="s in STATES" :key="s.id" :value="s.id">{{ s.label }}</option></select>
          <select v-model="period" class="care-select" aria-label="期別"><option value="">全部期別</option><option v-for="p in periods" :key="p" :value="p">{{ p }}</option></select>
          <select v-if="buildings.length > 1" v-model="building" class="care-select" aria-label="棟別"><option value="">全部棟別</option><option v-for="b in buildings" :key="b" :value="b">{{ b }}</option></select>
          <select v-model="assignee" class="care-select" aria-label="負責客服"><option value="">全部客服</option><option value="none">未指派</option><option v-for="a in care.assignees.value" :key="a.userKey" :value="a.userKey">{{ a.name }}</option></select>
          <button v-if="filtering" type="button" class="mac-link-btn" @click="clearFilters">清除</button>
        </div>
        <div class="cy-total"><b>{{ list.length }} 筆</b><span>預計 {{ money(sum.expected) }}</span><span>實繳 {{ money(sum.paid) }}</span></div>

        <div v-if="!list.length" class="mac-list-empty">{{ filtering ? '沒有符合的紀錄' : '還沒有繳款紀錄' }}</div>

        <div v-else-if="care.mobile.value" class="cy-card">
          <button v-for="r in shown" :key="r.key" type="button" class="cy-item" @click="menu = r">
            <span class="cy-item-main"><b>{{ r.unit.unitId }} {{ r.unit.buyerName }}</b><span>{{ r.label }}</span><small>{{ r.paid ? `${slashDate(r.record.date)} 繳` : slashDate(r.record.expectedDate) || '未定日期' }}<template v-if="r.unit.assigneeName">・{{ r.unit.assigneeName }}</template></small></span>
            <span class="cy-item-side"><strong>{{ r.money ? money(r.money) : '—' }}</strong><span class="mac-tag" :class="DUE_TAG[r.due.state]">{{ r.due.label }}</span></span>
          </button>
        </div>

        <table v-else class="cy-table">
          <thead><tr><th v-for="c in COLUMNS" :key="c.id" :class="{ 'is-num': c.num }"><button type="button" @click="sortBy(c.id)">{{ c.label }}<v-icon v-if="sort.id === c.id" size="14">{{ sort.desc ? 'mdi-arrow-down' : 'mdi-arrow-up' }}</v-icon></button></th><th aria-label="操作"></th></tr></thead>
          <tbody>
            <tr v-for="r in shown" :key="r.key" @click="act(r, 'edit')">
              <td><button type="button" class="cy-unit" @click.stop="care.openUnit(r.unit.unitId, 'pay')">{{ r.unit.unitId }}</button></td>
              <td>{{ r.unit.buyerName }}</td>
              <td>{{ r.record.period || '—' }}<small v-if="r.record.note">{{ r.record.note }}</small></td>
              <td class="cy-nowrap">{{ slashDate(r.record.expectedDate) || (r.paid ? '' : '未定') }}</td>
              <td class="is-num">{{ r.record.expectedAmount ? money(r.record.expectedAmount) : '—' }}<small v-if="!r.paid && r.interest">含利息 {{ money(r.interest) }}</small></td>
              <td class="cy-nowrap">{{ slashDate(r.record.date) }}</td>
              <td class="is-num">{{ r.paid ? money(r.record.amount) : '' }}<small v-if="r.paid && r.interest">含利息 {{ money(r.interest) }}</small></td>
              <td><span class="mac-tag" :class="DUE_TAG[r.due.state]">{{ r.due.label }}</span></td>
              <td>{{ r.unit.assigneeName }}</td>
              <td class="cy-act" @click.stop>
                <a v-if="r.record.file" class="mac-icon-btn" :href="r.record.file.webViewLink" target="_blank" rel="noopener" title="憑證" aria-label="憑證"><v-icon size="18">mdi-paperclip</v-icon></a>
                <button v-if="!r.paid" type="button" class="mac-btn mac-btn--sm" @click="act(r, 'markPaid')">標記已繳</button>
                <v-menu content-class="mac-menu" location="bottom end" :offset="4">
                  <template #activator="{ props: m }"><button type="button" class="mac-icon-btn" v-bind="m" title="更多" aria-label="更多操作"><v-icon size="18">mdi-dots-horizontal</v-icon></button></template>
                  <v-card><v-list density="compact"><v-list-item v-for="a in actionsOf(r).filter(x => x.id !== 'markPaid')" :key="a.id" :title="a.label" @click="act(r, a.id)" /></v-list></v-card>
                </v-menu>
              </td>
            </tr>
          </tbody>
        </table>
      </template>
    </div>

    <!-- 手機：點一筆後的操作 -->
    <CareSheet v-if="menu" :title="`${menu.unit.unitId} ${menu.unit.buyerName}`" :width="420" @close="menu = null">
      <div class="cy-detail">
        <b>{{ menu.label }}</b><span class="mac-tag" :class="DUE_TAG[menu.due.state]">{{ menu.due.label }}</span>
        <dl><template v-for="d in detailOf(menu)" :key="d.label"><dt>{{ d.label }}</dt><dd>{{ d.value }}</dd></template></dl>
      </div>
      <button v-for="a in actionsOf(menu)" :key="a.id" type="button" class="cy-menu" :class="{ 'is-danger': a.id === 'remove' }" @click="act(menu, a.id)"><v-icon size="21">{{ a.icon }}</v-icon>{{ a.label }}</button>
    </CareSheet>

    <!-- 新增：先選戶別 -->
    <CareSheet v-if="adding" title="新增繳款" :width="460" height="min(76vh, 640px)" full @close="adding = false">
      <div class="cy-pick"><label class="cy-search"><v-icon size="18" color="#8e8e93">mdi-magnify</v-icon><input v-model="pickKeyword" type="search" placeholder="戶別、姓名" aria-label="搜尋戶別" /></label></div>
      <button v-for="u in pickList" :key="u.unitId" type="button" class="cy-menu" @click="startAdd(u)"><b>{{ u.unitId }}</b>{{ u.buyerName }}</button>
      <div v-if="!pickList.length" class="mac-list-empty">沒有符合的戶別</div>
    </CareSheet>

    <PaymentRecordsPanel v-if="active" :key="active.unitId" ref="panel" headless writable scope="care" :model-value="active.records" :unit-id="active.unitId" :drive-folder-url="active.driveFolderUrl" :project-id="care.projectId" @saved="onSaved" />
    <PaymentExcelDialog v-if="excelOpen" :target="{ scope: 'care', projectId: care.projectId }" :project-name="care.boot.value.projectName" @close="excelOpen = false" @saved="onImported" />
  </div>
</template>

<script setup>
import { computed, defineAsyncComponent, nextTick, onActivated, onMounted, reactive, ref, shallowRef, watch } from 'vue';
import PaymentRecordsPanel from '@/components/PaymentRecordsPanel.vue';
import { DUE_TAG } from '@/components/payment/paymentLabels';
import { callPayments } from '@/utils/paymentRecordActions';
import { interestOf, isPaidRecord, paymentPeriodLabel, recordDueState, taipeiToday } from '@/utils/paymentRecordStatus';
import CareSheet from './CareSheet.vue';
import CareProofs from './CareProofs.vue';
import CareOverdue from './CareOverdue.vue';
import { useCare } from './useCare';
import { careErrorText, money, slashDate } from './careApi';

const PaymentExcelDialog = defineAsyncComponent(() => import('@/components/payment/PaymentExcelDialog.vue'));
const PAGE = 80;
const care = useCare();
const VIEWS = [{ id: 'table', label: '總表' }, { id: 'proofs', label: '待核對' }, { id: 'overdue', label: '逾期待發' }];
const STATES = [{ id: 'overdue', label: '逾期' }, { id: 'due', label: '7 天內' }, { id: 'upcoming', label: '未到期' }, { id: 'undated', label: '未定日期' }, { id: 'bank', label: '銀行貸款' }, { id: 'paid', label: '已繳' }];
const COLUMNS = [
  { id: 'unit', label: '戶別' }, { id: 'buyer', label: '買方' }, { id: 'period', label: '期別' }, { id: 'expectedDate', label: '預計日' }, { id: 'expectedAmount', label: '預計金額', num: true },
  { id: 'date', label: '繳款日' }, { id: 'amount', label: '實繳金額', num: true }, { id: 'state', label: '狀態' }, { id: 'assignee', label: '客服' },
];

const view = ref('table');
const units = shallowRef(null);
const proofs = ref(null);
const overdue = ref(null);
const error = ref('');
const counts = computed(() => ({ proofs: proofs.value?.length || 0, overdue: overdue.value?.length || 0 }));

let loading = null;
async function run() {
  try {
    const [table, a, b] = await Promise.all([callPayments({ scope: 'care', projectId: care.projectId }, 'table'), care.call('proofs'), care.call('overdue')]);
    units.value = table.units;
    proofs.value = a.rows;
    overdue.value = b.rows;
    error.value = '';
  } catch (e) { error.value = careErrorText(e); }
}
let again = false;
/** 同時間只跑一次；讀取中又有變動時，結束後再讀一次 */
function load() {
  if (loading) { again = true; return loading; }
  loading = (async () => { do { again = false; await run(); } while (again); loading = null; })();
  return loading;
}
onMounted(load);
let first = true;
onActivated(() => { if (first) { first = false; return; } load(); });
watch(care.rev, load);

// ───────── 總表 ─────────
const natural = (a, b) => String(a).localeCompare(String(b), 'zh-Hant', { numeric: true, sensitivity: 'base' });
const today = taipeiToday();
const rows = computed(() => (units.value || []).flatMap(unit => unit.records.map((record, i) => {
  const paid = isPaidRecord(record);
  const due = recordDueState(record, today);
  return {
    key: `${unit.unitId}|${record.id || i}`, unit, record, paid, due, group: ['today', 'soon'].includes(due.state) ? 'due' : due.state, label: paymentPeriodLabel(record) || '款項',
    money: paid ? record.amount : record.expectedAmount, interest: interestOf(record), search: `${unit.unitId} ${unit.buyerName} ${unit.buyerPhone} ${paymentPeriodLabel(record)}`.toUpperCase(),
  };
})));

const keyword = ref('');
const state = ref('');
const period = ref('');
const building = ref('');
const assignee = ref('');
const sort = reactive({ id: 'unit', desc: false });
const filtering = computed(() => !!(keyword.value.trim() || state.value || period.value || building.value || assignee.value));
function clearFilters() { keyword.value = ''; state.value = ''; period.value = ''; building.value = ''; assignee.value = ''; }
const periods = computed(() => [...new Set(rows.value.map(r => r.record.period).filter(Boolean))].sort(natural));
const buildings = computed(() => [...new Set((units.value || []).map(u => u.building).filter(Boolean))].sort(natural));

const SORT = {
  unit: r => r.unit.unitId, buyer: r => r.unit.buyerName, period: r => r.record.period, expectedDate: r => r.record.expectedDate || '9999', expectedAmount: r => Number(r.record.expectedAmount) || 0,
  date: r => r.record.date || '9999', amount: r => (r.paid ? Number(r.record.amount) : 0), state: r => ['overdue', 'due', 'upcoming', 'undated', 'bank', 'paid'].indexOf(r.group), assignee: r => r.unit.assigneeName || '\uffff',
};
const timeOf = r => r.record.expectedDate || r.record.date || '9999';
function sortBy(id) { if (sort.id === id) sort.desc = !sort.desc; else Object.assign(sort, { id, desc: false }); }
const compare = (a, b) => (typeof a === 'number' ? a - b : natural(a, b));
const list = computed(() => {
  const k = keyword.value.trim().toUpperCase();
  const key = SORT[sort.id];
  // 相同時依戶別、預計日排列
  return rows.value.filter(r => (!k || r.search.includes(k)) && (!state.value || r.group === state.value) && (!period.value || r.record.period === period.value) && (!building.value || r.unit.building === building.value)
    && (!assignee.value || (assignee.value === 'none' ? !r.unit.assigneeKey : r.unit.assigneeKey === assignee.value)))
    .sort((a, b) => (sort.desc ? -1 : 1) * compare(key(a), key(b)) || natural(a.unit.unitId, b.unit.unitId) || compare(timeOf(a), timeOf(b)));
});
const sum = computed(() => ({ expected: list.value.reduce((n, r) => n + (r.paid ? 0 : Number(r.record.expectedAmount) || 0), 0), paid: list.value.reduce((n, r) => n + (r.paid ? Number(r.record.amount) || 0 : 0), 0) }));

// 資料量大時分批顯示，捲到底再加
const body = ref(null);
const limit = ref(PAGE);
const shown = computed(() => list.value.slice(0, limit.value));
watch([keyword, state, period, building, assignee, () => sort.id, () => sort.desc], () => { limit.value = PAGE; });
function onScroll(e) { const el = e.target; if (limit.value < list.value.length && el.scrollTop + el.clientHeight > el.scrollHeight - 600) limit.value += PAGE; }

const total = filter => rows.value.filter(filter).reduce((n, r) => n + (Number(r.money) || 0), 0);
const countOf = group => rows.value.filter(r => r.group === group).length;
function toggleState(id) { state.value = state.value === id ? '' : id; }
const stats = computed(() => {
  const [all, paid] = [total(() => true), total(r => r.paid)];
  return [
    { id: 'all', label: '應收', value: money(all), sub: `${rows.value.length} 筆`, active: false, go: clearFilters },
    { id: 'paid', label: '已收', value: money(paid), sub: all ? `${Math.round((paid / all) * 1000) / 10}%` : '', active: state.value === 'paid', go: () => toggleState('paid') },
    { id: 'due', label: '7 天內到期', value: money(total(r => r.group === 'due')), sub: `${countOf('due')} 筆`, active: state.value === 'due', go: () => toggleState('due') },
    { id: 'overdue', label: '逾期', value: money(total(r => r.group === 'overdue')), sub: `${countOf('overdue')} 筆`, active: state.value === 'overdue', go: () => toggleState('overdue') },
    { id: 'proofs', label: '待核對', value: `${counts.value.proofs} 筆`, sub: '', active: false, go: () => { view.value = 'proofs'; } },
  ];
});

// ───────── 單筆操作 ─────────
const menu = ref(null);
const adding = ref(false);
const pickKeyword = ref('');
const pickList = computed(() => { const k = pickKeyword.value.trim().toUpperCase(); return (units.value || []).filter(u => !k || `${u.unitId} ${u.buyerName}`.toUpperCase().includes(k)); });
const active = shallowRef(null);
const panel = ref(null);
const excelOpen = ref(false);

const canRevert = r => !!r.record.expectedDate || (!!r.record.planSource && Number(r.record.expectedAmount) > 0);
const actionsOf = r => [
  !r.paid && { id: 'markPaid', label: '標記已繳', icon: 'mdi-check-circle-outline' }, { id: 'edit', label: '編輯', icon: 'mdi-pencil-outline' }, !r.paid && r.group !== 'bank' && { id: 'notice', label: '通知客戶', icon: 'mdi-bullhorn-outline' },
  r.paid && canRevert(r) && { id: 'revert', label: '改回預計', icon: 'mdi-undo' }, { id: 'openLogs', label: '修改紀錄', icon: 'mdi-history' }, { id: 'openLoan', label: '公司借貸', icon: 'mdi-hand-coin-outline' },
  { id: 'unit', label: '客戶頁', icon: 'mdi-account-outline' }, { id: 'remove', label: '刪除', icon: 'mdi-trash-can-outline' },
].filter(Boolean);
function detailOf(r) {
  const { record } = r;
  return [
    ['預計日', slashDate(record.expectedDate) || (r.paid ? '' : '未定')], ['預計金額', record.expectedAmount ? money(record.expectedAmount) : ''], ['繳款日', slashDate(record.date)], ['實繳金額', r.paid ? money(record.amount) : ''],
    ['其中利息', r.interest ? money(r.interest) : ''], ['客服', r.unit.assigneeName],
  ].filter(([, value]) => value).map(([label, value]) => ({ label, value }));
}

async function withPanel(unit, fn) {
  active.value = unit;
  await nextTick();
  fn(panel.value);
}
function act(r, id) {
  menu.value = null;
  if (id === 'unit') care.openUnit(r.unit.unitId, 'pay');
  else if (id === 'notice') care.openNotice({ type: 'payment', targets: [{ unitId: r.unit.unitId, recordId: r.record.id }] });
  else withPanel(r.unit, p => p[id](r.record));
}
function startAdd(unit) { adding.value = false; pickKeyword.value = ''; withPanel(unit, p => p.add('planned')); }

/** 先換掉這一戶的紀錄，再重新讀取整案 */
function onSaved(records) {
  const { unitId } = active.value;
  units.value = units.value.map(u => (u.unitId === unitId ? { ...u, records } : u));
  active.value = units.value.find(u => u.unitId === unitId);
  load();
  care.loadOverview();
}
function onImported() { load(); care.loadOverview(); }
</script>

<style scoped>
.cy { display: flex; flex-direction: column; }
.cy-bar { flex-shrink: 0; display: flex; align-items: center; gap: 8px; width: 100%; max-width: 1400px; margin: 0 auto; padding: 12px 16px; }
.cy-bar .mac-btn { height: 36px; }
.cy-excel { margin-left: auto; }
.cy-count { min-width: 18px; padding: 0 5px; border-radius: 9px; background: #e0352b; color: #fff; font-size: 11.5px; font-weight: 700; line-height: 18px; }
.cy-body { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 0 16px 24px; }
.cy-body > * { max-width: 1368px; margin-right: auto; margin-left: auto; }
.cy-body > .cy-narrow { max-width: 980px; }
.cy-error { margin-bottom: 12px; }
.cy-stats { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; }
.cy-stats button { display: flex; flex-direction: column; align-items: flex-start; gap: 1px; min-width: 0; padding: 11px 14px; border: 0; border-radius: 13px; background: #fff; color: #1d1d1f; font: inherit; text-align: left; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.09); cursor: pointer; }
.cy-stats button:hover { background: #fafafc; }
.cy-stats .is-active { box-shadow: 0 0 0 2px #0071e3; }
.cy-stats small { color: #6e6e73; font-size: 13px; }
.cy-stats b { max-width: 100%; font-size: 20px; letter-spacing: -0.01em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.cy-stats span { color: #6e6e73; font-size: 12.5px; }
.cy-stats .is-overdue b { color: #b3261b; }
.cy-stats .is-due b { color: #9a5b00; }
.cy-filter { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 14px; }
.cy-search { flex: 1 1 220px; display: flex; align-items: center; gap: 7px; max-width: 340px; height: 36px; padding: 0 12px; border-radius: 10px; background: #e9e9ee; }
.cy-search input { flex: 1 1 auto; min-width: 0; border: 0; outline: 0; background: transparent; font: inherit; }
.cy-filter select { height: 36px; max-width: 190px; padding: 0 10px; border: 1px solid #d8d8dd; border-radius: 9px; background-color: #fff; color: #1d1d1f; font: inherit; }
.cy-total { display: flex; flex-wrap: wrap; gap: 2px 14px; margin-top: 10px; margin-bottom: 8px; padding: 0 2px; color: #6e6e73; font-size: 13px; font-variant-numeric: tabular-nums; }
.cy-total b { color: #1d1d1f; }
.cy-card { overflow: hidden; border-radius: 14px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08); }
.cy-item { display: flex; align-items: center; gap: 12px; width: 100%; padding: 12px 14px; border: 0; background: #fff; color: #1d1d1f; font: inherit; text-align: left; cursor: pointer; }
.cy-item + .cy-item { border-top: 1px solid #f0f0f3; }
.cy-item:active { background: #f4f4f7; }
.cy-item-main { flex: 1 1 auto; display: flex; flex-direction: column; gap: 2px; min-width: 0; overflow-wrap: anywhere; }
.cy-item-main b { font-size: 15.5px; font-weight: 600; }
.cy-item-main small { color: #6e6e73; font-size: 13px; }
.cy-item-side { flex-shrink: 0; display: flex; flex-direction: column; align-items: flex-end; gap: 5px; }
.cy-item-side strong { font-size: 16px; font-variant-numeric: tabular-nums; }
.cy-table { width: 100%; border-collapse: separate; border-spacing: 0; border-radius: 14px; background: #fff; box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.08); font-size: 13.5px; }
.cy-table th { position: sticky; top: 0; z-index: 1; padding: 0; background: #f0f0f3; text-align: left; }
.cy-table th:first-child { border-top-left-radius: 14px; }
.cy-table th:last-child { border-top-right-radius: 14px; }
.cy-table th button { display: inline-flex; align-items: center; gap: 3px; width: 100%; padding: 9px 12px; border: 0; background: transparent; color: #6e6e73; font: inherit; font-size: 12.5px; font-weight: 600; white-space: nowrap; cursor: pointer; }
.cy-table .is-num { text-align: right; font-variant-numeric: tabular-nums; }
.cy-table th.is-num button { justify-content: flex-end; }
.cy-table td { padding: 9px 12px; border-top: 1px solid #f0f0f3; vertical-align: middle; overflow-wrap: anywhere; }
.cy-table td small { display: block; color: #6e6e73; font-size: 12px; }
.cy-table tbody tr { cursor: pointer; }
.cy-table tbody tr:hover { background: #f7f9fc; }
.cy-nowrap, .cy-table td.is-num, .cy-table .mac-tag { white-space: nowrap; }
.cy-unit { padding: 0; border: 0; background: transparent; color: #0066cc; font: inherit; font-weight: 600; white-space: nowrap; cursor: pointer; }
.cy-unit:hover { text-decoration: underline; }
.cy-act { white-space: nowrap; text-align: right; cursor: default; }
.cy-act > * { vertical-align: middle; }
.cy-act .mac-icon-btn { width: 30px; height: 30px; }
.cy-detail { padding: 14px 16px; }
.cy-detail > b { margin-right: 8px; font-size: 16px; overflow-wrap: anywhere; }
.cy-detail dl { display: grid; grid-template-columns: auto 1fr; gap: 5px 16px; margin: 10px 0 0; }
.cy-detail dt { color: #6e6e73; }
.cy-detail dd { margin: 0; text-align: right; font-variant-numeric: tabular-nums; }
.cy-menu { display: flex; align-items: center; gap: 13px; width: 100%; min-height: 50px; padding: 8px 18px; border: 0; border-top: 1px solid #f0f0f3; background: #fff; color: #1d1d1f; font: inherit; font-size: 16px; text-align: left; overflow-wrap: anywhere; cursor: pointer; }
.cy-menu:hover { background: #f7f7f9; }
.cy-menu .v-icon { color: #0071e3; }
.cy-menu.is-danger, .cy-menu.is-danger .v-icon { color: #c62f24; }
.cy-menu b { flex-shrink: 0; min-width: 70px; }
.cy-pick { position: sticky; top: 0; z-index: 1; padding: 12px 14px; background: #fff; }
.cy-pick .cy-search { max-width: none; height: 40px; }
.cy-pick input { font-size: 16px; }
@media (max-width: 899px) {
  .cy-bar { flex-wrap: wrap; padding: 10px 12px; }
  .cy-seg { order: 1; flex: 1 1 100%; display: flex; }
  .cy-seg .mac-form-seg-btn { flex: 1 1 0; }
  .cy-body { padding: 0 12px 20px; }
  .cy-stats { grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; }
  .cy-stats button { grid-column: span 2; padding: 9px 11px; }
  .cy-stats button:nth-child(-n+2) { grid-column: span 3; }
  .cy-stats button:nth-child(n+3) b { font-size: 16px; }
  .cy-search { flex: 1 1 100%; max-width: none; height: 40px; }
  .cy-search input { font-size: 16px; }
  .cy-filter select { flex: 1 1 calc(50% - 4px); max-width: none; height: 40px; font-size: 15px; }
}
</style>
