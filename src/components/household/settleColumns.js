/**
 * 交屋結算表格（SettleTableBoard）的欄位定義小工具
 * 列資料＝戶別資料（_docId、欄位原值）＋ _u（buildSettleUnits 的一戶）
 */
import DateCellEditor from '@/components/grid/DateCellEditor.vue';
import { excelRound, fmtFixed, toNumber } from '@/utils/areaSettlement';
import { formatDateSlash, parseDateInput } from '@/utils/dateInput';
import { dayNumber, dayToDate, editHandoverDate } from '@/utils/handoverSettlement';
import { SETTLE_CALC_FIELDS } from '@/utils/settleCalcColumns';

export const fmtMoney = (n) => (Number.isFinite(n) ? excelRound(n, 0).toLocaleString('en-US') : '');
export const fmtSigned = (n) => {
  if (!Number.isFinite(n)) return '';
  if (n > 0) return `+${fmtMoney(n)}`;
  if (n < 0) return `−${fmtMoney(-n)}`;
  return '0';
};

// 數字欄輸入：千分位、空白；空白＝清除；讀不出數字維持原值
export const numberParser = (p) => {
  const s = String(p.newValue ?? '').trim();
  if (s === '') return null;
  const n = toNumber(s.replace(/[%元]/g, ''));
  return n === null ? p.oldValue : n;
};

const numberFormatter = (p) => {
  const n = toNumber(p.value);
  return n === null ? (p.value ?? '') : fmtMoney(n);
};

// 數字欄共用：篩選列用數字比大小（存成文字的舊資料也能比）
const numberFilter = { filter: 'agNumberColumnFilter', filterValueGetter: (p) => toNumber(p.getValue(p.column)) };
export const calcNumberFilter = { filter: 'agNumberColumnFilter' };
/** 日期欄的篩選值：只留日期（存檔時間可能是 08:00） */
export const dateFilterValue = (v) => {
  const day = dayNumber(v);
  return day === null ? null : dayToDate(day);
};

/** 可編輯的金額欄（直接對應戶別欄位） */
export const moneyCol = (field, headerName, extra = {}) => ({
  headerName,
  field,
  editable: true,
  width: 128,
  cellClass: 'stb-num stb-edit',
  headerClass: 'stb-right',
  valueParser: numberParser,
  valueFormatter: numberFormatter,
  comparator: (a, b) => (toNumber(a) ?? -Infinity) - (toNumber(b) ?? -Infinity),
  ...numberFilter,
  ...extra,
});

/** 可編輯的面積欄（㎡，兩位小數） */
export const sqmCol = (field, headerName, extra = {}) => moneyCol(field, headerName, {
  width: 92,
  valueFormatter: (p) => {
    const n = toNumber(p.value);
    return n === null ? (p.value ?? '') : fmtFixed(n, 2);
  },
  ...extra,
});

/** 計算出來的金額欄 */
export const calcMoneyCol = (headerName, get, extra = {}) => ({
  headerName,
  colId: extra.colId || headerName,
  editable: false,
  width: 118,
  valueGetter: (p) => get(p.data._u),
  valueFormatter: (p) => fmtMoney(p.value),
  cellClass: 'stb-num',
  headerClass: 'stb-right',
  ...calcNumberFilter,
  ...extra,
});

/** 文字欄 */
export const textCol = (field, headerName, extra = {}) => ({
  headerName,
  field,
  editable: true,
  width: 150,
  cellClass: 'stb-edit',
  valueParser: (p) => String(p.newValue ?? '').trim(),
  ...extra,
});

const dateValueParser = (p) => {
  if (p.newValue == null || p.newValue instanceof Date) return p.newValue;
  const d = parseDateInput(p.newValue);
  return d === undefined ? p.oldValue : d;
};

/** 可編輯的日期欄（日曆輸入）；排序用時間 */
export const dateCol = (field, headerName, extra = {}) => ({
  headerName,
  field,
  editable: true,
  width: 150,
  cellClass: 'stb-edit',
  cellEditor: DateCellEditor,
  valueParser: dateValueParser,
  valueFormatter: (p) => formatDateSlash(p.value),
  comparator: (a, b) => (toTime(a) ?? -Infinity) - (toTime(b) ?? -Infinity),
  filter: 'agDateColumnFilter',
  filterValueGetter: (p) => dateFilterValue(p.getValue(p.column)),
  ...extra,
});

const toTime = (v) => {
  if (!v) return null;
  if (v instanceof Date) return v.getTime();
  if (typeof v?.toDate === 'function') return v.toDate().getTime();
  const t = new Date(v).getTime();
  return Number.isNaN(t) ? null : t;
};

/**
 * 交屋日欄：顯示計算用的交屋日（總表空白時帶交屋預約日期，灰色斜體）；修改寫入 handoverDate
 */
export const handoverDateCol = (extra = {}) => dateCol('handoverDate', '交屋日', {
  colId: 'handoverDate',
  valueGetter: (p) => p.data._u.handover.date,
  valueSetter: (p) => editHandoverDate(p.data, p.newValue, p.data._u.handover.date),
  cellClass: (p) => (p.data?._u?.handover.source === 'booking' ? 'stb-edit stb-derived' : 'stb-edit'),
  tooltipValueGetter: (p) => (p.data?._u?.handover.source === 'booking' ? '交屋預約日期' : ''),
  ...extra,
});

/**
 * 選單欄的 valueSetter：寫入 row[key]。resolve(文字) → 選項的顯示文字或 null；
 * 空白或 autoLabel（依建案設定／自動）＝清空，認不得的文字不寫入
 */
export const optionSetter = (key, autoLabel, resolve) => (p) => {
  const s = String(p.newValue ?? '').trim();
  const label = s === '' || s === autoLabel ? '' : resolve(s);
  if (label === null) return false;
  p.data[key] = label;
  return true;
};

/** 戶號、買方；link：戶號可點（SettleTableBoard 的 unit-click） */
export const unitCols = ({ link = false } = {}) => [
  { headerName: '戶號', field: 'unitId', pinned: 'left', width: 92, editable: false, cellClass: link ? 'stb-strong stb-link' : 'stb-strong', filter: 'agTextColumnFilter' },
  { headerName: '買方', colId: 'buyer', pinned: 'left', width: 90, editable: false, filter: 'agTextColumnFilter', valueGetter: p => p.data._u.name },
];

export const missingCol = (get, extra = {}) => ({
  headerName: '狀態',
  colId: 'status',
  width: 190,
  editable: false,
  valueGetter: (p) => get(p.data._u),
  cellClass: 'stb-warn',
  tooltipValueGetter: (p) => p.value || '',
  ...extra,
});

/** 總表欄寬下限：表頭文字＋選單鈕完整顯示 */
export const headerMinWidth = (label) => {
  const cjk = (String(label).match(/[^\x00-\xff]/g) || []).length;
  return Math.max(150, cjk * 14 + (String(label).length - cjk) * 8 + 64);
};

/**
 * 戶別資料總表的計算結果欄（唯讀）
 * @param {string} group SETTLE_CALC_FIELDS 的 group
 * @param {(docId: string) => object|undefined} getCalc 每戶計算結果（buildSettleCalcMap 的一筆）
 */
export const settleCalcColDefs = (group, getCalc) => SETTLE_CALC_FIELDS.filter(f => f.group === group).map(f => ({
  headerName: f.label,
  colId: f.key,
  editable: false,
  minWidth: headerMinWidth(f.label),
  headerClass: 'hg-calc-head',
  headerTooltip: f.kind === 'signed' ? '正數＝買方補繳，負數＝建商補貼' : '計算結果',
  ...calcNumberFilter,
  valueGetter: (p) => f.get(getCalc(p.data?._docId)),
  valueFormatter: (p) => (f.kind === 'signed' ? fmtSigned(p.value) : f.kind === 'days' ? String(p.value ?? '') : fmtMoney(p.value)),
  tooltipValueGetter: (p) => f.tip(getCalc(p.data?._docId)),
  cellClass: (p) => [
    'ag-right-aligned-cell', 'hg-calc-cell',
    ...(p.value < 0 ? ['hg-calc-neg'] : []),
    ...(f.partial?.(getCalc(p.data?._docId)) ? ['hg-calc-partial'] : []),
  ],
}));
