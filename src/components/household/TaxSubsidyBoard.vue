<template>
  <div>
    <SettleTableBoard
      :rows="rows"
      :column-defs="columnDefs"
      :filter-defs="filterDefs"
      :summary="summaryItems"
      :write-key="writeKey"
      :prefs-key="`settleGridColumns_${projectId}_tax`"
      @notify="(...a) => emit('notify', ...a)"
    >
      <template #actions>
        <button type="button" class="mac-btn" @click="periodsOpen = true">
          <v-icon size="16">mdi-calendar-range</v-icon><span class="mac-hide-xs">課稅期間</span>
        </button>
        <button type="button" class="mac-btn" :disabled="exporting || !hasPeriods || units.length === 0" title="下載全部戶別的稅金補貼" @click="exportExcel">
          <v-icon size="16">mdi-microsoft-excel</v-icon><span class="mac-hide-xs">下載 Excel</span>
        </button>
        <button type="button" class="mac-btn" :disabled="!hasPeriods" title="用 Excel 更新稅額" @click="emit('upload')">
          <v-icon size="16">mdi-upload</v-icon><span class="mac-hide-xs">上傳 Excel</span>
        </button>
      </template>
      <template v-if="!hasPeriods" #empty>
        <div class="tsb-empty">
          <v-icon size="36" color="#c7c7cc">mdi-calendar-range</v-icon>
          <div>尚未設定課稅期間</div>
          <button type="button" class="mac-btn mac-btn--primary" @click="periodsOpen = true">設定課稅期間</button>
        </div>
      </template>
    </SettleTableBoard>

    <TaxPeriodsDialog
      v-if="periodsOpen"
      v-model="periodsOpen"
      :periods="settings.tax.periods"
      :counts="periodCounts"
      @save="(periods) => saveSection('tax', { periods }, '已儲存課稅期間')"
    />
  </div>
</template>

<script setup>
import { computed, ref } from 'vue';
import {
  TAX_AMOUNTS_FIELD, TAX_DIRECTIONS, TAX_TYPES, directionLabel, resolveDirection, summarizeTax, taxAmountKey,
  taxFormulaText,
} from '@/utils/handoverSettlement';
import { toNumber } from '@/utils/areaSettlement';
import { downloadTaxExcel } from '@/utils/handoverSettlementExport';
import SettleTableBoard from './SettleTableBoard.vue';
import TaxPeriodsDialog from './TaxPeriodsDialog.vue';
import { useSettleSettings } from './useSettleSettings';
import {
  calcNumberFilter, fmtMoney, fmtSigned, handoverDateCol, missingCol, numberParser, optionSetter, textCol, unitCols,
} from './settleColumns';

const props = defineProps({
  projectId: { type: String, required: true },
  projectName: { type: String, default: '' },
  projectConfig: { type: Object, default: null },
  households: { type: Array, default: () => [] },
});
const emit = defineEmits(['notify', 'update:settlement', 'upload']);

const { settings, units, saveSection, toRow } = useSettleSettings(props, emit);
const periodsOpen = ref(false);

const periods = computed(() => settings.value.tax.periods);
const hasPeriods = computed(() => periods.value.length > 0);
const activeTypes = computed(() => TAX_TYPES.filter(t => periods.value.some(p => p.type === t.key)));

const rows = computed(() => units.value.map(toRow));
const summary = computed(() => summarizeTax(units.value));
const summaryItems = computed(() => {
  const s = summary.value;
  if (s.ready === 0) return [];
  return [
    { label: '建商補貼', value: fmtMoney(s.seller) },
    { label: '買方補繳', value: fmtMoney(s.buyer) },
    { label: '淨額', value: fmtSigned(s.net), neg: s.net < 0 },
  ];
});

// 各期已填稅額的戶數（刪除期間前提醒）
const periodCounts = computed(() => {
  const out = {};
  for (const p of periods.value) {
    out[p.id] = props.households.filter(h => toNumber(h?.[TAX_AMOUNTS_FIELD]?.[p.id]) !== null).length;
  }
  return out;
});

const filterDefs = [
  { key: 'all', label: '全部', test: () => true },
  { key: 'ready', label: '已計算', test: r => r._u.tax.ready },
  { key: 'missing', label: '資料不足', test: r => !r._u.tax.ready },
];

const AUTO = '自動';
const itemOf = (p, type) => p.data._u.tax.byType[type];

const typeGroup = (t) => ({
  headerName: t.label,
  children: [
    {
      headerName: '期間',
      colId: `${t.key}Period`,
      width: 112,
      editable: false,
      valueGetter: p => itemOf(p, t.key).period?.displayLabel || '',
      cellClass: 'stb-muted',
    },
    {
      headerName: '稅額',
      colId: `${t.key}Amount`,
      width: 104,
      editable: p => !!itemOf(p, t.key).period,
      valueGetter: (p) => {
        const period = itemOf(p, t.key).period;
        return period ? (p.data[TAX_AMOUNTS_FIELD]?.[period.id] ?? null) : null;
      },
      valueSetter: (p) => {
        const period = itemOf(p, t.key).period;
        if (!period) return false;
        p.data[TAX_AMOUNTS_FIELD] = { ...(p.data[TAX_AMOUNTS_FIELD] || {}), [period.id]: p.newValue };
        return true;
      },
      valueParser: numberParser,
      valueFormatter: (p) => {
        const n = toNumber(p.value);
        return n === null ? '' : fmtMoney(n);
      },
      cellClass: p => (itemOf(p, t.key).period ? 'stb-num stb-edit' : 'stb-num'),
      headerClass: 'stb-right',
      filter: 'agNumberColumnFilter',
      filterValueGetter: p => toNumber(p.getValue(p.column)),
    },
    {
      headerName: '方向',
      colId: t.directionKey,
      width: 104,
      editable: true,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: { values: [AUTO, ...TAX_DIRECTIONS.map(d => d.label)] },
      valueGetter: p => directionLabel(itemOf(p, t.key).direction),
      valueSetter: optionSetter(t.directionKey, AUTO, (s) => {
        const key = resolveDirection(s);
        return key ? directionLabel(key) : null;
      }),
      cellClass: p => (itemOf(p, t.key).directionFromUnit ? 'stb-edit' : 'stb-edit stb-muted'),
      tooltipValueGetter: p => (itemOf(p, t.key).directionFromUnit ? '本戶指定' : '依建商繳納日自動判斷'),
    },
    {
      headerName: '天數',
      colId: `${t.key}Days`,
      width: 70,
      editable: false,
      valueGetter: p => (itemOf(p, t.key).status === 'ok' ? itemOf(p, t.key).days : null),
      cellClass: 'stb-num',
      headerClass: 'stb-right',
      ...calcNumberFilter,
    },
    {
      headerName: '金額',
      colId: `${t.key}Signed`,
      width: 100,
      editable: false,
      valueGetter: p => itemOf(p, t.key).signed,
      valueFormatter: p => fmtSigned(p.value),
      cellClass: p => (p.value < 0 ? 'stb-num stb-strong stb-neg' : 'stb-num stb-strong'),
      headerClass: 'stb-right',
      ...calcNumberFilter,
      tooltipValueGetter: p => taxFormulaText(itemOf(p, t.key)),
    },
  ],
});

const columnDefs = computed(() => [
  ...unitCols(),
  handoverDateCol(),
  ...activeTypes.value.map(typeGroup),
  {
    headerName: '淨額',
    colId: 'net',
    width: 108,
    editable: false,
    valueGetter: p => (p.data._u.tax.ready ? p.data._u.tax.net : null),
    valueFormatter: p => fmtSigned(p.value),
    cellClass: p => (p.value < 0 ? 'stb-num stb-strong stb-neg' : 'stb-num stb-strong'),
    headerClass: 'stb-right',
    headerTooltip: '正數＝買方補繳，負數＝建商補貼',
    ...calcNumberFilter,
  },
  textCol('taxNote', '備註', { width: 180 }),
  missingCol(u => (u.tax.missing.length ? `缺：${u.tax.missing.join('、')}` : '')),
]);

const DIRECTION_KEYS = TAX_TYPES.map(t => t.directionKey);
const writeKey = (colDef, data) => {
  if (colDef.field) return colDef.field;
  if (colDef.colId === 'handoverDate' || DIRECTION_KEYS.includes(colDef.colId)) return colDef.colId;
  const t = TAX_TYPES.find(x => colDef.colId === `${x.key}Amount`);
  const period = t ? data?._u?.tax.byType[t.key].period : null;
  return period ? taxAmountKey(period.id) : '';
};

const exporting = ref(false);
const exportExcel = async () => {
  exporting.value = true;
  try {
    await downloadTaxExcel(units.value, settings.value, { projectName: props.projectName });
  } catch (err) {
    console.error('下載稅金補貼 Excel 失敗:', err);
    emit('notify', `下載失敗：${err.message || err}`, 'error');
  } finally {
    exporting.value = false;
  }
};
</script>

<style scoped>
.tsb-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 72px 16px;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.1), 0 1px 3px rgba(0, 0, 0, 0.05);
  color: #6e6e73;
  font-size: 14px;
}
</style>
