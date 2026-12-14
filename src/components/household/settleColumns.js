/**
 * 交屋結算表格（SettleTableBoard）的欄位定義小工具
 * 列資料＝戶別資料（_docId、欄位原值）＋ _u（buildSettleUnits 的一戶）
 */
import DateCellEditor from '@/components/grid/DateCellEditor.vue';
import { excelRound, toNumber } from '@/utils/areaSettlement';
import { formatDateSlash, parseDateInput } from '@/utils/dateInput';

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
  width: 116,
  cellClass: 'stb-edit',
  cellEditor: DateCellEditor,
  valueParser: dateValueParser,
  valueFormatter: (p) => formatDateSlash(p.value),
  comparator: (a, b) => (toTime(a) ?? -Infinity) - (toTime(b) ?? -Infinity),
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
  valueSetter: (p) => {
    p.data.handoverDate = p.newValue;
    return true;
  },
  cellClass: (p) => (p.data?._u?.handover.source === 'booking' ? 'stb-edit stb-derived' : 'stb-edit'),
  tooltipValueGetter: (p) => (p.data?._u?.handover.source === 'booking' ? '交屋預約日期' : ''),
  ...extra,
});

export const unitCols = () => [
  { headerName: '戶號', field: 'unitId', pinned: 'left', width: 92, editable: false, cellClass: 'stb-strong' },
  { headerName: '買方', colId: 'buyer', pinned: 'left', width: 90, editable: false, valueGetter: p => p.data._u.name },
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
