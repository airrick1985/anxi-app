// 頁面「上傳戶別 EXCEL」可改、戶別視窗 AI 草案沒涵蓋的欄位；型別轉換與價格衍生沿用上傳的同一支函式
const { normalizeHouseholdUploadRow } = require('../../../utils/householdUploadRow');

const text = {
  building: '棟別', floor: '樓層', layout: '格局', propertyType: '物件類型', doorplate: '門牌', salesStatus_quote: '報價系統狀態',
  buyerGender: '性別', buyerMaritalStatus: '婚姻狀況', buyerOccupationIndustry: '行業別', buyerOccupationTitle: '職務',
  buyerPurchasePurpose: '購買用途', buyerHasPurchasedFuyu: '已購買富宇房子',
  buyerEmergencyContactName: '緊急聯絡人', buyerEmergencyContactPhone: '緊急聯絡人電話', buyerEmergencyContactRelationship: '緊急聯絡人關係',
  referrerName: '介紹人姓名', referrerPhone: '介紹人電話', constructionMethod: '興建方式', reportNo: '申報書序號',
  build_no: '建號', common_share: '共有部分持分', svgName: 'SVG圖檔', driveFolderUrl: '戶別資料夾位置', contractDrawingFolderUrl: '合約分戶圖位置',
  landBankName: '土地款匯款銀行', landBankAccount: '土地款匯款帳號', landBankAccountName: '土地款戶名',
  houseBankName: '房屋款匯款銀行', houseBankAccount: '房屋款匯款帳號', houseBankAccountName: '房屋款戶名',
  packageBankName: '配套款匯款銀行', packageBankAccount: '配套款匯款帳號', packageBankAccountName: '配套款戶名',
};
const number = {
  area_house_sqm: '房屋面積(平方公尺)', area_house_ping: '房屋面積(坪)', area_main_sqm: '主建物面積(平方公尺)', area_main_ping: '主建物面積(坪)',
  area_ancillary_sqm: '附屬建物面積(平方公尺)', area_ancillary_ping: '附屬建物面積(坪)', area_common_sqm: '共用部分面積(平方公尺)', area_common_ping: '共用部分面積(坪)',
  area_terrace_ping: '露臺(坪)', common_area_ratio: '公設比', land_share_sqm: '土地持分面積(平方公尺)', land_share_ping: '土地持分面積(坪)', land_share_ratio: '土地持分',
  area_reg_main_sqm: '登記主建物面積(平方公尺)', area_reg_ancillary_sqm: '登記附屬建物面積(平方公尺)',
  price_list_terrace_unit: '露臺單價(表價)', price_list_ancillary: '其他附屬表價', price_floor_ancillary: '其他附屬底價', price_package: '配套價格',
  payment_deposit_amount: '小訂金額', payment_supplement_amount: '補足金額', payment_contract_amount: '簽約金額',
};
const date = { payment_supplement_date: '補足日期(匯出欄)' };

const EXTRA_FIELDS = Object.fromEntries([
  ...Object.entries(text).map(([k, label]) => [k, { label, type: 'text' }]),
  ...Object.entries(number).map(([k, label]) => [k, { label, type: 'number' }]),
  ...Object.entries(date).map(([k, label]) => [k, { label, type: 'date' }]),
]);

const extraSchema = () => Object.fromEntries(Object.entries(EXTRA_FIELDS).map(([k, f]) => [k, { type: f.type === 'number' ? 'number' : 'string', title: f.label, nullable: true }]));

/** 要寫入戶別的內容（含連動欄位，例如露臺坪數以外的總價衍生） */
function extraUpdate(extras, unit, projectId) {
  const { unitId, projectId: _p, ...update } = normalizeHouseholdUploadRow({ unitId: unit.unitId, ...extras }, { projectId, existing: unit, logPrefix: 'aiAvatar' });
  return update;
}

module.exports = { EXTRA_FIELDS, extraSchema, extraUpdate };
