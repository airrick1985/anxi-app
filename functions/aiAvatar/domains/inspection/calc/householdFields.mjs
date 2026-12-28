/**
 * 戶別資料（households）欄位清單：AI 分身的查詢與修改共用
 * 欄名與 key 對應 HouseholdGrid.vue 的欄位定義；key 即欄位權限使用的 colId／field。
 * 後端複本在 functions/aiAvatar/domains/inspection/calc/（測試會檢查兩邊一致）。
 */
import { AREA_FIELDS, isAreaNumberField } from './areaSettlement.mjs';
import { LOAN_BASES, LOAN_FIELDS, TAX_DIRECTIONS, TAX_FIELDS, resolveSettleSettings, taxAmountKey, taxColumnLabel } from './handoverSettlement.mjs';
import { customFieldKey, normalizeFieldType } from './customFields.mjs';
import { bookingMenuTitles } from './handoverBoard.mjs';

const field = (key, label, type = 'text', extra = {}) => ({ key, label, type, group: '基本資料', editable: true, ...extra });
const derived = (key, label, extra = {}) => field(key, label, 'derived', { editable: false, ...extra });
// 表格唯讀、只開放 Excel 上傳設定
const excelOnly = (key, label) => field(key, label, 'text', { gridReadonly: true });

const BASIC_HEAD = [
  field('showInMenu', '預約系統開關', 'bool'),
  field('交屋', '交屋', 'bool'),
  derived('building', '棟別'),
  derived('unitId', '戶號'),
  field('currentStatus', '目前狀態'),
  field('salesperson', '銷售人員', 'people'),
  field('buyerName', '買方姓名'),
  field('remarks', '備註'),
  field('buyerPhone', '買方電話', 'phone'),
  field('buyerEmail', '買方Email'),
  field('buyerIdNumber', '買方身分證(驗證碼)'),
  field('parkingLots', '車位'),
  field('address', '門牌'),
  field('appropriationDate', '撥款日', 'date'),
  field('initialInspectionBatch', '初驗批次'),
  field('reInspectionBatch', '複驗批次'),
];

const BASIC_TAIL = [
  field('initialReportUploadSwitch', '初驗報告上傳開關', 'bool'),
  field('reInspectionReportUploadSwitch', '複驗報告上傳開關', 'bool'),
  derived('inspectionReportUrl', '驗屋報告'),
  excelOnly('inspectionReportFolderUrl', '驗屋報告資料夾'),
  excelOnly('inspectionDocsUrl', '驗屋文件'),
  derived('authorizationLetterUrl', '驗屋授權書'),
  derived('authStatus', '授權狀態'),
  derived('agentName', '受託人姓名'),
  derived('agentRelationship', '與委託人關係'),
  derived('agentPhone', '受託人電話'),
  derived('customerMessages', '客戶回傳'),
  field('allowMultipleBookings', '允許重複預約', 'bool'),
];

const KIND_TYPE = { sqm: 'number', number: 'number', money: 'number', pct: 'number', text: 'text', date: 'date', bool: 'bool' };

function settleField(f, group) {
  if (f.kind === 'basis') return field(f.key, f.label, 'select', { group, options: LOAN_BASES.map(b => b.label), clearable: true });
  if (f.kind === 'direction') return field(f.key, f.label, 'select', { group, options: TAX_DIRECTIONS.map(d => d.label), clearable: true });
  return field(f.key, f.label, KIND_TYPE[f.kind] || 'text', { group });
}

function customField(def) {
  const kind = normalizeFieldType(def.fieldType);
  const type = { checkbox: 'bool', select: 'select', number: 'number', percent: 'number', text: 'text' }[kind];
  return field(customFieldKey(def), def.fieldName, type, { group: '自訂欄位', def, custom: true, options: kind === 'select' ? (def.options || []) : undefined, clearable: true });
}

/** 預約項目名稱（含舊版 bookingTypes） */
export function bookingItemTitles(projectConfig) {
  if (Array.isArray(projectConfig?.bookingMenu) && projectConfig.bookingMenu.length > 0) return bookingMenuTitles(projectConfig);
  return (Array.isArray(projectConfig?.bookingTypes) ? projectConfig.bookingTypes : []).filter(Boolean);
}

function bookingColumns(projectConfig) {
  const out = [];
  const menu = Array.isArray(projectConfig?.bookingMenu) ? projectConfig.bookingMenu : [];
  for (const type of bookingItemTitles(projectConfig)) {
    const col = (key, label, booking) => out.push(derived(key, label, { group: '預約資訊', booking: { type, ...booking } }));
    col(`_booking_${type}_date`, `${type}(預約日期)`, { prop: 'date' });
    col(`_booking_${type}_timeSlot`, `${type}(時段)`, { prop: 'timeSlot' });
    col(`_booking_${type}_method`, `${type}(選擇方式)`, { prop: 'method' });
    const item = menu.find(i => i && !i.deleted && i.title === type);
    const methods = (item?.methods || []).filter(m => m && !m.deleted);
    if (methods.some(m => Array.isArray(m.subOptions) && m.subOptions.length > 0)) col(`_booking_${type}_subOption`, `${type}(子項目)`, { prop: 'subOption' });
    const seen = new Set();
    for (const cf of methods.flatMap(m => m.customFields || [])) {
      if (!cf?.expanded || !cf.label || !cf.id || seen.has(cf.label)) continue;
      seen.add(cf.label);
      col(`_methodDetail_${type}_${cf.id}`, `${type}(${cf.label})`, { detail: cf.id });
    }
  }
  return out;
}

/**
 * @param {object} projectConfig projects/{id} 文件
 * @param {object[]} customDefs projectFieldDefinitions（households）
 * @returns 依總表欄位順序
 */
export function buildHouseholdFields(projectConfig = {}, customDefs = [], projectName = '') {
  const customs = [...customDefs].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).map(customField);
  const batches = bookingItemTitles(projectConfig)
    .filter(t => t !== '初驗' && t !== '複驗')
    .map(t => field(`customBatches.${t}`, `${t}批次`));
  const periods = resolveSettleSettings(projectConfig?.handoverSettlement, projectName).tax.periods;
  return [
    ...BASIC_HEAD,
    ...customs,
    ...batches,
    ...bookingColumns(projectConfig),
    ...BASIC_TAIL,
    ...AREA_FIELDS.map(f => field(f.key, f.label, isAreaNumberField(f.key) ? 'number' : 'text', { group: '面積找補' })),
    ...LOAN_FIELDS.map(f => settleField(f, '利息補貼')),
    ...periods.map(p => field(taxAmountKey(p.id), taxColumnLabel(p), 'number', { group: '稅金補貼' })),
    ...TAX_FIELDS.map(f => settleField(f, '稅金補貼')),
  ];
}

/** 授權書陣列最新一筆的受託人資訊 */
function latestAgent(list) {
  const items = (Array.isArray(list) ? list : []).filter(f => f && f.url);
  return items[items.length - 1] || {};
}

const read = (obj, path) => String(path).split('.').reduce((o, k) => (o === null || o === undefined ? undefined : o[k]), obj);

/**
 * 欄位的純資料值：開關 → true/false；日期 → toDay(v)；銷售人員 → 「、」串接
 * @param {(v:any)=>string} toDay 日期值轉 'YYYY-MM-DD'（前後端時區不同，由呼叫端提供）
 */
export function readFieldValue(f, household, toDay) {
  if (f.booking) {
    const info = household?._bookingInfo?.[f.booking.type];
    const value = f.booking.detail ? info?.bookingMethodDetails?.[f.booking.detail] : info?.[f.booking.prop];
    if (f.booking.prop === 'date') return value ? toDay(value) : null;
    return value ?? null;
  }
  if (f.key === 'authStatus') {
    const n = (household?.authorizationLetterUrl || []).filter?.(x => x && x.url).length || 0;
    return n > 0 ? `已授權 ×${n}` : '未授權';
  }
  if (['agentName', 'agentRelationship', 'agentPhone'].includes(f.key)) return latestAgent(household?.authorizationLetterUrl)[f.key] || null;
  const v = read(household, f.key);
  if (f.key === 'inspectionReportUrl' || f.key === 'authorizationLetterUrl') {
    return (Array.isArray(v) ? v : []).filter(x => x && x.url).map(x => x.name || x.fileName || '檔案').join('、') || null;
  }
  if (f.key === 'customerMessages') return (Array.isArray(v) ? v : []).filter(m => m && !m.isDeleted).length || null;
  if (f.type === 'bool') return v === true || (typeof v === 'string' && ['TRUE', 'ON', 'Y', '是'].includes(v.trim().toUpperCase()));
  if (f.type === 'date') return v ? toDay(v) : null;
  if (f.type === 'people') return (Array.isArray(v) ? v : v ? [v] : []).join('、') || null;
  return v === undefined || v === '' ? null : v;
}

/** 戶號比對：忽略大小寫、空白與數字補零（A1-02 = a1-2） */
export function looseUnitKey(value) {
  return String(value ?? '').normalize('NFKC').replace(/\s+/g, '').toUpperCase().replace(/\d+/g, d => d.replace(/^0+(?=\d)/, ''));
}

/** 戶號完全相同優先，其次寬鬆比對且只有一戶 */
export function findHousehold(households, unitId) {
  const exact = households.find(h => String(h.unitId) === String(unitId).trim());
  if (exact) return exact;
  const key = looseUnitKey(unitId);
  const hits = households.filter(h => looseUnitKey(h.unitId) === key);
  return hits.length === 1 ? hits[0] : null;
}
