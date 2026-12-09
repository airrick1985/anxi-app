// 全案價格快照：畫面欄位、標籤、勾選規則與 Excel 內容（純函式）
// 快照列、比對結果由後端 scheduledUpdateApi（snapshotDetail）產生，規則見 functions/utils/priceSnapshot.js

export const SNAPSHOT_SOURCE_META = {
  beforeJob: { label: '排程執行前', cls: 'mac-tag--blue' },
  afterJob: { label: '排程執行後', cls: 'mac-tag--green' },
  manual: { label: '手動', cls: '' },
  beforeRestore: { label: '還原前', cls: 'mac-tag--orange' },
};
export const sourceMeta = (source) => SNAPSHOT_SOURCE_META[source] || { label: source || '—', cls: '' };

export const SNAPSHOT_COLUMNS = {
  household: [
    { key: 'unitId', label: '戶別' },
    { key: 'building', label: '棟別' },
    { key: 'floor', label: '樓層' },
    { key: 'layout', label: '格局' },
    { key: 'area_house_ping', label: '房屋坪數', num: true },
    { key: 'area_terrace_ping', label: '露臺坪數', num: true },
    { key: 'salesStatus_backend', label: '銷控狀態', status: true },
    { key: 'price_list_house_only', label: '房屋表價', num: true },
    { key: 'price_list_terrace', label: '露臺表價', num: true },
    { key: 'price_list_house_total', label: '房屋總表價', num: true },
    { key: 'price_floor_house_only', label: '房屋底價', num: true },
    { key: 'price_floor_terrace', label: '露臺底價', num: true },
    { key: 'price_floor_house_total', label: '房屋總底價', num: true },
    { key: 'price_transaction_house', label: '房屋成交價', num: true },
  ],
  parking: [
    { key: 'spotId', label: '車位' },
    { key: 'type', label: '類型' },
    { key: 'type2', label: '形式' },
    { key: 'status_backend', label: '後台狀態', status: true },
    { key: 'buyerUnitId', label: '綁定戶別' },
    { key: 'price_list', label: '表價', num: true },
    { key: 'price_floor', label: '底價', num: true },
    { key: 'price_transaction', label: '成交價', num: true },
  ],
};

export const KIND_UNIT = { household: '戶', parking: '個' };
export const KIND_LABEL = { household: '戶別', parking: '車位' };

const COLUMN_BY_KEY = {
  household: Object.fromEntries(SNAPSHOT_COLUMNS.household.map(c => [c.key, c])),
  parking: Object.fromEntries(SNAPSHOT_COLUMNS.parking.map(c => [c.key, c])),
};

export const fieldLabel = (kind, key) => COLUMN_BY_KEY[kind]?.[key]?.label || key;
const isStatusField = (kind, key) => !!COLUMN_BY_KEY[kind]?.[key]?.status;

const toNum = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

export function fmtNum(v) {
  const n = toNum(v);
  return n === null ? '—' : n.toLocaleString('zh-TW', { maximumFractionDigits: 2 });
}

export const fmtSigned = (d) => (d === null || d === undefined || d === 0
  ? ''
  : `${d > 0 ? '+' : ''}${Number(d).toLocaleString('zh-TW', { maximumFractionDigits: 2 })}`);

/** 畫面上的欄位值：數字加千分位、狀態空值顯示「空白」、其他空值「—」 */
export function fmtField(kind, key, value) {
  if (value === null || value === undefined || value === '') return isStatusField(kind, key) ? '空白' : '—';
  if (COLUMN_BY_KEY[kind]?.[key]?.num) return fmtNum(value);
  return String(value);
}

/** 差異列每一行（欄位）；已不存在／新增的列回傳一行說明 */
export function diffLines(row) {
  if (!row) return [];
  if (row.change === 'removed') return [{ note: '目前已不存在' }];
  if (row.change === 'added') return [{ note: '快照後新增' }];
  return row.fields || [];
}

/** 可勾選還原：目前仍存在、且表價或底價和快照不同 */
export const isRestorable = (row) => !!row && row.change === 'changed' && !!row.restorable;

/** 預設勾選：可還原、且不是快照後才成交 */
export const isDefaultSelected = (row) => isRestorable(row) && !row.newlyDealt;

export function defaultSelection(diff) {
  const pick = rows => (rows || []).filter(isDefaultSelected).map(r => r.id);
  return { household: pick(diff?.households), parking: pick(diff?.parkings) };
}

/** 確認還原時的句子 */
export function restoreConfirmText(unitCount, spotCount, newlyDealtCount) {
  const parts = [];
  if (unitCount) parts.push(`${unitCount} 戶`);
  if (spotCount) parts.push(`${spotCount} 個車位`);
  const extra = newlyDealtCount ? `（含快照後成交 ${newlyDealtCount} 筆）` : '';
  return `把 ${parts.join('、')}的表價、底價改回快照當時？${extra}`;
}

// ───── Excel 內容（二維陣列） ─────

function sheetValue(kind, key, value) {
  if (value === null || value === undefined || value === '') return isStatusField(kind, key) ? '空白' : '';
  if (COLUMN_BY_KEY[kind]?.[key]?.num) {
    const n = toNum(value);
    return n === null ? String(value) : n;
  }
  return String(value);
}

/** 完整價格表 */
export function fullSheetRows(kind, rows) {
  const cols = SNAPSHOT_COLUMNS[kind];
  return [
    cols.map(c => c.label),
    ...(rows || []).map(row => cols.map(c => sheetValue(kind, c.key, row[c.key]))),
  ];
}

/** 差異：每個不同的欄位一列 */
export function diffSheetRows(kind, diffRows) {
  const out = [[KIND_LABEL[kind], '異動', '快照後成交', '欄位', '當時', '現在', '價差']];
  for (const row of diffRows || []) {
    if (row.change !== 'changed') {
      out.push([row.id, row.change === 'removed' ? '目前已不存在' : '快照後新增', '', '', '', '', '']);
      continue;
    }
    for (const f of row.fields || []) {
      out.push([
        row.id,
        '不同',
        row.newlyDealt ? '是' : '',
        fieldLabel(kind, f.key),
        sheetValue(kind, f.key, f.then),
        sheetValue(kind, f.key, f.now),
        f.delta === null || f.delta === undefined ? '' : f.delta,
      ]);
    }
  }
  return out;
}

/** 依內容估欄寬（中文字算 2） */
export function sheetColumnWidths(aoa) {
  const widths = [];
  for (const row of aoa) {
    row.forEach((cell, i) => {
      const s = typeof cell === 'number' ? cell.toLocaleString('en-US') : String(cell ?? '');
      const w = [...s].reduce((n, ch) => n + (ch.charCodeAt(0) > 255 ? 2 : 1), 0);
      widths[i] = Math.min(40, Math.max(widths[i] || 6, w + 2));
    });
  }
  return widths.map(wch => ({ wch }));
}
