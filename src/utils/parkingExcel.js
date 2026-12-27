// 車位 Excel 匯出／上傳共用（ParkingControl）

// 上傳時可以清空的欄位；樓層、號碼、車位編號用來識別車位，不可清空
// 後端 functions/utils/parkingUpload.js 有同一份，請保持一致
export const CLEARABLE_FIELDS = [
  'type', 'type2', 'deed_type', 'size', 'area', 'area_ping',
  'price_list', 'price_floor', 'price_transaction',
  'status_backend', 'status', 'reservedBy', 'reservedUntil',
  'buyerUnitId', 'buyerName', 'salesperson', 'remarks',
];

// 系統欄位：管理員版匯出會帶出來，上傳時不寫回
const SYSTEM_FIELDS = new Set(['docId', 'id', 'projectId', 'updatedAt', 'lastUpdated', 'reservedAt']);
const PEOPLE_FIELDS = new Set(['salesperson', 'salespersonUserKey']);

const isBlank = (value) => value === undefined || value === null
  || (Array.isArray(value) ? !value.length : String(value).trim() === '');

/** 資料 → 儲存格：多位銷售人員用頓號相連（陣列直接給 xlsx 會變成公式，只剩第一位） */
export function toExcelValue(value) {
  if (Array.isArray(value)) return value.join('、');
  if (value && typeof value === 'object' && !(value instanceof Date)) return null; // Timestamp 等無法放進儲存格
  return value;
}

/** 儲存格 → 資料 */
export function fromExcelValue(key, value) {
  if (isBlank(value)) return null;
  if (PEOPLE_FIELDS.has(key)) return String(value).split(/[,，、]/).map(s => s.trim()).filter(Boolean);
  // 在 Excel 輸入日期會變成序號（1899-12-30 起算的天數）
  if (key === 'reservedUntil' && typeof value === 'number') {
    return new Date(Math.round((value - 25569) * 86400000)).toISOString().slice(0, 10);
  }
  return value;
}

/** 一列儲存格 → 車位欄位；columns: [[欄位名, 欄索引]] */
export function parseParkingRow(row, columns) {
  return Object.fromEntries(columns
    .filter(([key]) => key && !SYSTEM_FIELDS.has(key))
    .map(([key, index]) => [key, fromExcelValue(key, row[index])]));
}

/**
 * Excel 空白、但系統裡有資料的欄位
 * @returns {Object<string, string[]>} { 車位編號: [欄位名] }
 */
export function findBlankedFields(rows, parkings) {
  const bySpot = new Map(parkings.map(p => [String(p.spotId ?? ''), p]));
  const result = {};
  for (const row of rows) {
    const current = isBlank(row.spotId) ? null : bySpot.get(String(row.spotId));
    if (!current) continue;
    const fields = CLEARABLE_FIELDS.filter(key => key in row && isBlank(row[key]) && !isBlank(current[key]));
    if (fields.length) result[row.spotId] = fields;
  }
  return result;
}
