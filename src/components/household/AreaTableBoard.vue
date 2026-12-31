<template>
  <div>
    <SettleTableBoard
      :rows="rows"
      :column-defs="columnDefs"
      :filter-defs="filterDefs"
      :summary="summaryItems"
      :write-key="writeKey"
      :prefs-key="`settleGridColumns_${projectId}_area`"
      export-name="面積找補"
      @notify="(...a) => emit('notify', ...a)"
      @unit-click="(docId) => emit('unit-click', docId)"
    >
      <template #view><slot name="view"></slot></template>
      <template #actions>
        <button type="button" class="mac-btn" title="面積找補設定" @click="settingsOpen = true">
          <v-icon size="16">mdi-tune-variant</v-icon><span class="mac-hide-xs">設定</span>
        </button>
        <button type="button" class="mac-btn" :disabled="exporting || units.length === 0" title="下載全部戶別的面積找補" @click="exportExcel">
          <v-icon size="16">mdi-microsoft-excel</v-icon><span class="mac-hide-xs">下載 Excel</span>
        </button>
        <button type="button" class="mac-btn" title="用 Excel 更新面積與價格" @click="emit('upload')">
          <v-icon size="16">mdi-upload</v-icon><span class="mac-hide-xs">上傳 Excel</span>
        </button>
      </template>
    </SettleTableBoard>

    <AreaSettlementSettingsDialog
      v-if="settingsOpen"
      v-model="settingsOpen"
      :settings="settings"
      :default-title="defaultTitle"
      @save="saveSettings"
    />
  </div>
</template>

<script setup>
/** 面積找補表格：一戶一列，藍字欄直接修改；點戶號看單據 */
import { computed, ref } from 'vue';
import { fmtFixed, summarizeAreaUnits } from '@/utils/areaSettlement';
import { areaDiff } from '@/utils/settleCalcColumns';
import { downloadAreaTableExcel } from '@/utils/handoverSettlementExport';
import SettleTableBoard from './SettleTableBoard.vue';
import AreaSettlementSettingsDialog from './AreaSettlementSettingsDialog.vue';
import { useAreaSettings } from './useAreaSettings';
import {
  calcMoneyCol, calcNumberFilter, fmtMoney, missingCol, moneyCol, sqmCol, textCol, unitCols,
} from './settleColumns';

const props = defineProps({
  projectId: { type: String, required: true },
  projectName: { type: String, default: '' },
  projectConfig: { type: Object, default: null },
  households: { type: Array, default: () => [] },
});
const emit = defineEmits(['notify', 'update:area-settings', 'upload', 'unit-click']);

const { settings, defaultTitle, units, saveSettings } = useAreaSettings(props, emit);
const settingsOpen = ref(false);

const rows = computed(() => units.value.map(u => ({ ...u.household, _docId: u.docId, unitId: u.unitId, _name: u.name, _u: u })));
const summaryItems = computed(() => {
  const s = summarizeAreaUnits(units.value);
  if (s.ready === 0) return [];
  return [
    { label: '找補合計', value: fmtMoney(s.amount), neg: s.amount < 0 },
    { label: '實收', value: fmtMoney(s.pay), neg: s.pay < 0 },
  ];
});

const filterDefs = [
  { key: 'all', label: '全部', test: () => true },
  { key: 'ready', label: '資料齊全', test: r => !!r._u.calc },
  { key: 'missing', label: '資料不足', test: r => !r._u.calc },
];

const PARTS = [
  { key: 'Main', part: 'main', label: '主建物' },
  { key: 'Balcony', part: 'balcony', label: '陽台' },
  { key: 'Common', part: 'common', label: '公設' },
];
const signedSqm = (n) => (n > 0 ? `+${fmtFixed(n, 2)}` : fmtFixed(n, 2));
const negClass = (base = '') => (p) => (p.value < 0 ? `${base} stb-neg` : base);

const columnDefs = [
  ...unitCols({ link: true }),
  { headerName: '合約(㎡)', children: PARTS.map(x => sqmCol(`areaSettleContract${x.key}`, x.label)) },
  { headerName: '權狀(㎡)', children: PARTS.map(x => sqmCol(`areaSettleDeed${x.key}`, x.label)) },
  {
    headerName: '差異(㎡)',
    children: PARTS.map(x => ({
      headerName: x.label,
      colId: `diff${x.key}`,
      width: 84,
      editable: false,
      valueGetter: p => areaDiff(p.data._u, x.part),
      valueFormatter: p => signedSqm(p.value),
      cellClass: negClass(),
      type: 'rightAligned',
      ...calcNumberFilter,
    })),
  },
  moneyCol('areaSettleTotalPrice', '房地總價'),
  moneyCol('areaSettleParkingPrice', '車位價', { width: 116 }),
  calcMoneyCol('找補金額', u => u.calc?.sum.amount ?? null, { colId: 'amount', cellClass: negClass('stb-strong') }),
  calcMoneyCol('實收', u => u.calc?.pay ?? null, { colId: 'pay', cellClass: negClass('stb-strong') }),
  textCol('areaSettleBuildNo', '建號', { width: 100 }),
  moneyCol('areaSettleShare', '公設持分', { width: 100, valueFormatter: p => String(p.value ?? '') }),
  textCol('areaSettleNote', '找補備註', { width: 180 }),
  missingCol(u => (u.missing.length ? `缺：${u.missing.join('、')}` : '')),
];

const writeKey = (colDef) => colDef.field || '';

const exporting = ref(false);
const exportExcel = async () => {
  exporting.value = true;
  try {
    await downloadAreaTableExcel(units.value, settings.value, { projectName: props.projectName });
  } catch (err) {
    console.error('下載面積找補 Excel 失敗:', err);
    emit('notify', `下載失敗：${err.message || err}`, 'error');
  } finally {
    exporting.value = false;
  }
};
</script>
