<template>
  <div>
  <SettleTableBoard
    :rows="rows"
    :column-defs="columnDefs"
    :filter-defs="filterDefs"
    :summary="summaryItems"
    :write-key="writeKey"
    :prefs-key="`settleGridColumns_${projectId}_loan`"
    @notify="(...a) => emit('notify', ...a)"
  >
    <template #actions>
      <button type="button" class="mac-btn" :title="`補貼基準：${basisLabel}`" @click="settingsOpen = true">
        <v-icon size="16">mdi-tune-variant</v-icon><span class="mac-hide-xs">設定</span>
      </button>
      <button type="button" class="mac-btn" :disabled="exporting || units.length === 0" title="下載全部戶別的利息補貼" @click="exportExcel">
        <v-icon size="16">mdi-microsoft-excel</v-icon><span class="mac-hide-xs">下載 Excel</span>
      </button>
      <button type="button" class="mac-btn" title="用 Excel 更新貸款資料" @click="emit('upload')">
        <v-icon size="16">mdi-upload</v-icon><span class="mac-hide-xs">上傳 Excel</span>
      </button>
    </template>
  </SettleTableBoard>

  <LoanSubsidySettingsDialog
    v-if="settingsOpen"
    v-model="settingsOpen"
    :settings="settings.loan"
    @save="(v) => saveSection('loan', v, '已儲存利息補貼設定')"
  />
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import {
  LOAN_BASES, isTruthy, loanFormulaText, resolveBasis, summarizeLoan,
} from '@/utils/handoverSettlement';
import { downloadLoanExcel } from '@/utils/handoverSettlementExport';
import SettleTableBoard from './SettleTableBoard.vue';
import LoanSubsidySettingsDialog from './LoanSubsidySettingsDialog.vue';
import SwitchRenderer from './SwitchRenderer.vue';
import { useSettleSettings } from './useSettleSettings';
import {
  calcMoneyCol, calcNumberFilter, dateCol, fmtMoney, handoverDateCol, missingCol, moneyCol, optionSetter, textCol, unitCols,
} from './settleColumns';

const props = defineProps({
  projectId: { type: String, required: true },
  projectName: { type: String, default: '' },
  projectConfig: { type: Object, default: null },
  households: { type: Array, default: () => [] },
});
const emit = defineEmits(['notify', 'update:settlement', 'upload']);

const { settings, units, saveSection, toRow } = useSettleSettings(props, emit);
const settingsOpen = ref(false);

const rows = computed(() => units.value.map(toRow));
const summary = computed(() => summarizeLoan(units.value));
const basisLabel = computed(() => LOAN_BASES.find(b => b.key === settings.value.loan.basis)?.label || '');

const summaryItems = computed(() => {
  const s = summary.value;
  if (s.ready === 0) return [];
  return [
    { label: '補貼合計', value: fmtMoney(s.amount) },
    { label: '房屋', value: fmtMoney(s.house) },
    { label: '土地', value: fmtMoney(s.land) },
  ];
});

const filterDefs = [
  { key: 'all', label: '全部', test: () => true },
  { key: 'ready', label: '已計算', test: r => r._u.loan.status === 'ok' },
  { key: 'missing', label: '資料不足', test: r => r._u.loan.status === 'missing' },
  { key: 'none', label: '不補貼', test: r => r._u.loan.status === 'none' },
];

const DEFAULT_BASIS = '依建案設定';

const columnDefs = computed(() => [
  ...unitCols(),
  handoverDateCol(),
  dateCol('appropriationDate', '撥款日'),
  { headerName: '天數', colId: 'days', width: 72, editable: false, valueGetter: p => p.data._u.loan.days, cellClass: 'stb-num', headerClass: 'stb-right', ...calcNumberFilter },
  moneyCol('loanContractAmount', '合約銀貸'),
  moneyCol('loanApprovedAmount', '核貸'),
  moneyCol('loanDisbursedAmount', '撥款金額'),
  moneyCol('loanRate', '利率(%)', { width: 84, valueFormatter: p => String(p.value ?? '') }),
  {
    headerName: '補貼基準',
    colId: 'loanBasis',
    width: 150,
    editable: true,
    cellEditor: 'agRichSelectCellEditor',
    cellEditorParams: { values: [DEFAULT_BASIS, ...LOAN_BASES.map(b => b.label)] },
    valueGetter: p => (p.data._u.loan.status === 'none' ? '' : p.data._u.loan.basis.label),
    valueSetter: optionSetter('loanBasis', DEFAULT_BASIS, s => resolveBasis(s)?.label || null),
    cellClass: p => (p.data?._u?.loan.basisFromUnit ? 'stb-edit' : 'stb-edit stb-muted'),
    tooltipValueGetter: p => (p.data?._u?.loan.basisFromUnit ? '本戶指定' : '依建案設定'),
  },
  calcMoneyCol('基準金額', u => u.loan.basisAmount, { colId: 'basisAmount' }),
  {
    headerName: '利息補貼',
    colId: 'amount',
    width: 128,
    editable: false,
    valueGetter: p => p.data._u.loan.amount,
    cellRenderer: (p) => {
      const loan = p.data._u.loan;
      if (loan.status === 'none') return '<span class="stb-muted">不補貼</span>';
      if (loan.amount === null) return '';
      return `${fmtMoney(loan.amount)}${loan.fixed ? '<span class="stb-tag">指定</span>' : ''}`;
    },
    cellClass: 'stb-num stb-strong',
    headerClass: 'stb-right',
    ...calcNumberFilter,
    tooltipValueGetter: p => (p.data?._u?.loan.fixed ? '' : loanFormulaText(p.data?._u?.loan)),
  },
  moneyCol('loanInterestFixed', '指定金額', { width: 110 }),
  calcMoneyCol('房屋', u => u.loan.house, { colId: 'house', width: 100 }),
  calcMoneyCol('土地', u => u.loan.land, { colId: 'land', width: 100 }),
  {
    headerName: '不補貼',
    colId: 'loanNoSubsidy',
    width: 90,
    editable: true,
    cellDataType: 'boolean',
    // 內建勾選元件以 renderer 來源寫值，表格資料替換後會讀到舊值而不觸發寫入；改用總表的開關元件
    cellRenderer: SwitchRenderer,
    cellEditor: 'agCheckboxCellEditor',
    valueGetter: p => isTruthy(p.data.loanNoSubsidy),
    valueSetter: (p) => {
      const next = isTruthy(p.newValue);
      if (next === isTruthy(p.data.loanNoSubsidy)) return false;
      p.data.loanNoSubsidy = next;
      return true;
    },
    filter: 'agSetColumnFilter',
    filterValueGetter: p => (isTruthy(p.data.loanNoSubsidy) ? '是' : '否'),
  },
  textCol('bank', '貸款銀行', { width: 110 }),
  textCol('loanNote', '備註', { width: 180 }),
  missingCol((u) => {
    const l = u.loan;
    if (l.status === 'missing') return `缺：${l.missing.join('、')}`;
    return l.warnings.join('、');
  }),
]);

const writeKey = (colDef) => colDef.field || (['handoverDate', 'loanBasis', 'loanNoSubsidy'].includes(colDef.colId) ? colDef.colId : '');

const exporting = ref(false);
const exportExcel = async () => {
  exporting.value = true;
  try {
    await downloadLoanExcel(units.value, settings.value, { projectName: props.projectName });
  } catch (err) {
    console.error('下載利息補貼 Excel 失敗:', err);
    emit('notify', `下載失敗：${err.message || err}`, 'error');
  } finally {
    exporting.value = false;
  }
};
</script>
