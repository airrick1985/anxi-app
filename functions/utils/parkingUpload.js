// 車位 Excel 上傳：清空欄位（使用者在上傳視窗勾選後才會送來）

// 前端 src/utils/parkingExcel.js 有同一份，請保持一致
const CLEARABLE_FIELDS = new Set([
  'type', 'type2', 'deed_type', 'size', 'area', 'area_ping',
  'price_list', 'price_floor', 'price_transaction',
  'status_backend', 'status', 'reservedBy', 'reservedUntil',
  'buyerUnitId', 'buyerName', 'salesperson', 'remarks',
]);

/**
 * 把要清空的欄位加進寫入資料；這次有給值的欄位不清空。
 * @param {object} dataToSave 這一列要寫入的資料（直接修改）
 * @param {string[]} fields 要清空的欄位
 * @returns {number} 清空的欄位數
 */
function applyClearFields(dataToSave, fields) {
  const clearing = (Array.isArray(fields) ? fields : []).filter(key => CLEARABLE_FIELDS.has(key) && !(key in dataToSave));
  for (const key of clearing) dataToSave[key] = key === 'salesperson' ? [] : null;
  if (clearing.includes('salesperson')) dataToSave.salespersonUserKey = [];
  if (clearing.includes('status_backend')) {
    // 報價系統狀態跟著後台狀態；保留資訊只有保留中才有意義（與編輯車位相同）
    Object.assign(dataToSave, { status: null, reservedBy: null, reservedUntil: null, reservedNote: null, reservedAt: null });
  }
  return clearing.length;
}

module.exports = { CLEARABLE_FIELDS, applyClearFields };
