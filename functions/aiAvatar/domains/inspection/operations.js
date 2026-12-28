// AI 助理／驗屋與交屋：修改操作（預覽與儲存在 src/aiAvatar/operations/inspection.js）
const { REQUIRES } = require('./shared');

const text = (title, extra = {}) => ({ type: 'string', title, ...extra });
const clearable = title => text(title, { nullable: true });
const flag = title => ({ type: 'boolean', title });
const num = (title, extra = {}) => ({ type: 'number', title, ...extra });
const obj = (properties, required = [], extra = {}) => ({ type: 'object', properties, required, ...extra });

const HOUSEHOLD_PARAMS = {
  unitId: text('戶號'),
  buyerName: clearable('買方姓名'),
  buyerPhone: clearable('買方電話'),
  buyerEmail: clearable('買方Email'),
  buyerIdNumber: clearable('買方身分證(驗證碼)'),
  salesperson: clearable('銷售人員'),
  parkingLots: clearable('車位'),
  address: clearable('門牌'),
  currentStatus: clearable('目前狀態'),
  remarks: clearable('備註'),
  appropriationDate: clearable('撥款日'),
  handoverDate: clearable('交屋日'),
  initialInspectionBatch: clearable('初驗批次'),
  reInspectionBatch: clearable('複驗批次'),
  showInMenu: flag('預約系統開關'),
  handedOver: flag('交屋'),
  initialReportUploadSwitch: flag('初驗報告上傳開關'),
  reInspectionReportUploadSwitch: flag('複驗報告上傳開關'),
  allowMultipleBookings: flag('允許重複預約'),
  fields: {
    type: 'array', title: '其他欄位', description: '上面沒有的欄位（自訂欄位、批次、面積找補、交屋結算等），name 用 inspection_household_fields 的欄位名稱',
    items: obj({ name: text('欄位名稱'), value: clearable('值') }, ['name']),
  },
};

const HOW_TO = '每筆一戶。可用上面的固定參數、fields 陣列，或直接以欄位中文名稱當參數名（Excel 批次：fromDataset 的 map 把 param 設為欄位名稱、column 設為 Excel 欄名，戶號對應 unitId）。null 代表清空。';

const RECORD_PARAMS = {
  inspectionDate: text('驗屋日期', { format: 'date' }),
  phase: text('驗屋階段'),
  area: text('區域'),
  category: text('工程種類'),
  subCategory: text('細項'),
  status: text('狀態'),
  level: text('缺失等級'),
  progress: text('進度'),
  description: text('說明'),
  customerView: flag('顯示於驗屋報告'),
};

const file = title => ({ type: 'string', format: 'attachment', title });
const list = (title, items = text(title)) => ({ type: 'array', title, items });
const PHOTOS = list('照片', file('照片'));

const OPTION_TYPE = text('類型', { enum: ['檢查階段', '區域', '工程種類', '狀態', '缺失等級', '進度', '快速回覆'] });

const op = (id, label, description, requires, params, extra = {}) => ({ id: `inspection.${id}`, label, description, requires, params, ...extra });

module.exports = [
  op('update_household', '修改戶別資料', `修改戶別資料總表的現有戶別。${HOW_TO}`, REQUIRES.grid,
    obj(HOUSEHOLD_PARAMS, ['unitId'], { additionalProperties: true }), { maxItems: 500 }),
  op('add_household', '新增戶別', `在戶別資料總表新增還不存在的戶別。${HOW_TO}`, REQUIRES.grid,
    obj({ building: text('棟別'), ...HOUSEHOLD_PARAMS }, ['unitId'], { additionalProperties: true }), { maxItems: 500, irreversible: true }),
  op('sync_from_sales', '同步銷控資料', '把銷控系統的買方、電話、Email、身分證、銷售人員、車位、門牌同步到驗屋戶別資料（等同總表「同步銷控資料」）。不填戶號＝全部有差異的戶別。', REQUIRES.grid,
    obj({
      unitId: text('戶號'),
      columns: { type: 'array', title: '只同步欄位', items: text('欄位', { enum: ['買方姓名', '買方電話', '買方Email', '買方身分證(驗證碼)', '銷售人員', '車位', '門牌'] }) },
      includeNew: flag('一併新增驗屋沒有的戶別'),
      includeClear: flag('銷控沒有買方時清空驗屋買方資料'),
    }), { maxItems: 500 }),
  op('custom_field', '新增／修改自訂欄位', '戶別資料總表的自訂欄位。新增給 fieldName＋fieldType；修改給現有 fieldName 與要改的項目。下拉欄位要給 options（完整清單）。', REQUIRES.grid,
    obj({
      action: text('動作', { enum: ['新增', '修改'] }),
      fieldName: text('欄位名稱'),
      newName: text('新名稱'),
      fieldType: text('格式', { enum: ['開關', '文字', '下拉', '數字', '％'] }),
      options: { type: 'array', title: '下拉選項', items: text('選項') },
      decimals: { type: 'integer', title: '小數位數', minimum: 0, maximum: 4 },
      unit: text('單位'),
    }, ['action', 'fieldName'])),
  op('delete_custom_field', '刪除自訂欄位', '刪除戶別資料總表的自訂欄位（只移除欄位定義，各戶資料保留）。', REQUIRES.grid,
    obj({ fieldName: text('欄位名稱') }, ['fieldName']), { risk: 'high' }),
  op('column_access', '設定欄位權限', '設定某位人員在本建案戶別資料總表的欄位權限。每筆一人；沒提到的欄位維持原設定。', REQUIRES.manage,
    obj({
      userName: text('人員姓名'),
      hidden: { type: 'array', title: '隱藏欄位', items: text('欄位') },
      readonly: { type: 'array', title: '僅檢視欄位', items: text('欄位') },
      editable: { type: 'array', title: '恢復可編輯欄位', items: text('欄位') },
      resetAll: flag('全部恢復可編輯'),
    }, ['userName']), { risk: 'high' }),
  op('customer_message', '處理客戶回傳訊息', '刪除（可復原）、復原或永久刪除戶別的客戶回傳訊息。訊息編號用 inspection_customer_messages 查。', REQUIRES.grid,
    obj({ unitId: text('戶號'), messageId: text('訊息編號'), action: text('動作', { enum: ['刪除', '復原', '永久刪除'] }) }, ['unitId', 'messageId', 'action'])),
  op('mark_report_downloaded', '標記驗屋報告已下載', '把戶別的驗屋報告檔案加註「(已下載)」。一戶多份時要給檔名（inspection_report_status 查）。', REQUIRES.grid,
    obj({ unitId: text('戶號'), fileName: text('報告檔名') }, ['unitId']), { irreversible: true }),
  op('deprecate_report', '作廢驗屋報告', '作廢戶別的驗屋報告：雲端檔案與資料夾加註作廢，並從戶別資料移除。', REQUIRES.grid,
    obj({ unitId: text('戶號'), fileName: text('報告檔名') }, ['unitId']), { risk: 'high', irreversible: true }),
  op('settlement_settings', '修改交屋結算設定', '面積找補比例、利息補貼算法、結算單標題、地價稅／房屋稅課稅期間。一次一筆；修改或刪除期間用期間編號。', REQUIRES.settle,
    obj({
      areaTitle: clearable('面積找補單標題'),
      buildingPct: num('房屋價款比例(%)', { minimum: 0, maximum: 100 }),
      sideRatio: num('陽台公設折算', { minimum: 0 }),
      capPct: num('找補上限(%)', { minimum: 0, maximum: 100 }),
      payPct: num('實收比例(%)', { minimum: 0, maximum: 100 }),
      publicArea: num('大公面積(㎡)', { nullable: true, minimum: 0 }),
      shareDen: num('公設持分分母', { minimum: 1 }),
      loanBasis: text('利息補貼基準', { description: '用畫面上的名稱，例如「核貸與合約銀貸孰低」' }),
      rounding: text('利息進位', { enum: ['無條件進位', '四捨五入', '無條件捨去'] }),
      housePct: num('利息房屋比例(%)', { minimum: 0, maximum: 100 }),
      statementTitle: clearable('結算單標題'),
      periodAction: text('課稅期間動作', { enum: ['新增', '修改', '刪除'] }),
      periodId: text('期間編號'),
      taxType: text('稅別', { enum: ['地價稅', '房屋稅'] }),
      periodStart: text('期間起日', { format: 'date' }),
      periodEnd: text('期間迄日', { format: 'date' }),
      paidDate: text('繳納日', { format: 'date', nullable: true }),
      periodLabel: clearable('期間名稱'),
    }), { maxItems: 20 }),
  op('add_record', '新增驗屋紀錄', '新增驗屋缺失紀錄。photos 放使用者上傳的圖片編號（最多 4 張）。分類與項目先用 inspection_options 查；驗屋人員為本人。', REQUIRES.console,
    obj({ unitId: text('戶號'), ...RECORD_PARAMS, photos: PHOTOS }, ['unitId', 'area', 'category', 'subCategory'])),
  op('update_record', '修改驗屋紀錄', '修改驗屋紀錄的狀態、進度、分類、說明、照片等（複驗結果也是改狀態與進度）。addPhotos 放上傳的圖片編號，removePhotos 是第幾張（從 1 起）。紀錄編號用 inspection_records 查。', REQUIRES.console,
    obj({ unitId: text('戶號'), recordId: text('紀錄編號'), ...RECORD_PARAMS, clearConfirmation: flag('清除客戶確認'), addPhotos: list('新增照片', file('照片')), removePhotos: list('移除第幾張照片', { type: 'integer', title: '第幾張', minimum: 1 }) }, ['unitId', 'recordId'])),
  op('delete_record', '刪除驗屋紀錄', '把驗屋紀錄移到資源回收桶。', REQUIRES.console,
    obj({ unitId: text('戶號'), recordId: text('紀錄編號') }, ['unitId', 'recordId']), { risk: 'high' }),
  op('restore_record', '還原驗屋紀錄', '從資源回收桶還原驗屋紀錄。紀錄編號用 inspection_records（deleted=true）查。', REQUIRES.console,
    obj({ unitId: text('戶號'), recordId: text('紀錄編號') }, ['unitId', 'recordId'])),
  op('save_option', '新增／修改驗屋分類項目', '新增或修改驗屋的檢查階段、區域、工程種類與細項、狀態、缺失等級、進度、快速回覆。修改時 name 填現有名稱、newName 填新名稱。', REQUIRES.config,
    obj({ type: OPTION_TYPE, name: text('名稱'), newName: text('新名稱'), parentValue: text('所屬工程種類'), order: num('排序'), color: text('顏色'), icon: text('圖示') }, ['type', 'name'])),
  op('delete_option', '刪除驗屋分類項目', '刪除驗屋分類項目；刪除工程種類會一併刪除其細項。', REQUIRES.config,
    obj({ type: OPTION_TYPE, name: text('名稱'), parentValue: text('所屬工程種類') }, ['type', 'name']), { risk: 'high', irreversible: true }),
  op('save_building', '新增／修改棟戶別', '驗屋系統的棟別與戶號設定。批次新增戶別時每戶一筆。', REQUIRES.config,
    obj({ action: text('動作', { enum: ['新增棟別', '修改棟別名稱', '新增戶別', '修改戶號'] }), building: text('棟別'), unitId: text('戶號'), newName: text('新名稱') }, ['action', 'building']), { maxItems: 500 }),
  op('delete_building', '刪除棟戶別', '刪除棟戶別設定；只填棟別＝刪除該棟，填戶號＝刪除該戶。不影響驗屋紀錄與戶別資料總表。', REQUIRES.config,
    obj({ building: text('棟別'), unitId: text('戶號') }, ['building']), { risk: 'high' }),
  op('add_customer_message', '新增客戶回傳訊息', '替戶別代建一則客戶回傳訊息（不通知客戶）。functionName 是建案的回傳功能名稱，不填用第一個；fields 的 name 用該功能的欄位名稱；files 放上傳的圖片或 PDF 編號。', REQUIRES.grid,
    obj({ unitId: text('戶號'), functionName: text('回傳功能'), fields: list('填寫內容', obj({ name: text('欄位名稱'), value: text('值') }, ['name', 'value'])), files: list('附件', file('附件')) }, ['unitId'])),
  op('send_upload_reminder', '寄送未上傳報告提醒', '寄 Email 提醒預約人上傳驗屋報告（同戶別視窗的提醒）。主旨與內文不填用建案範本。', REQUIRES.grid,
    obj({ unitId: text('戶號'), bookingType: text('預約項目'), subject: text('主旨'), body: text('內文'), reminder: text('提醒事項') }, ['unitId']), { risk: 'high', irreversible: true }),
  op('column_prefs', '調整我的總表欄位', '只影響本人的戶別資料總表：隱藏、顯示、凍結、排到最前面、恢復預設。欄名用 inspection_household_fields 的名稱。', REQUIRES.grid,
    obj({ hide: list('隱藏'), show: list('顯示'), pinLeft: list('靠左凍結'), pinRight: list('靠右凍結'), unpin: list('取消凍結'), order: list('排到最前面'), reset: flag('恢復預設') })),
  op('custom_field_order', '調整自訂欄位順序', '依 names 的順序把自訂欄位排到前面（影響全建案）。', REQUIRES.grid,
    obj({ names: list('欄位順序') }, ['names'])),
  op('handover_board', '修改交屋控管表設定', '控管表的進度項目（預約項目名稱，依順序）、各狀態顏色、附加統計、恢復預設。', REQUIRES.grid,
    obj({ stages: list('進度項目'), colors: list('狀態顏色', obj({ status: text('狀態'), color: text('顏色') }, ['status', 'color'])), extraStats: list('附加統計'), reset: flag('恢復預設') })),
  op('report_template', '修改驗屋報告模板', '驗屋報告封面、內頁、寄送信件與固定附件設定。變數如 {建案名稱}{戶別}{產權人姓名}。', REQUIRES.config,
    obj({
      coverTitle: text('封面標題'), showProjectInfo: flag('顯示建案資訊'), showDisclaimer: flag('顯示聲明'), disclaimer: text('聲明文字'),
      showSignature: flag('顯示簽名欄'), signatureLabel: text('簽名欄標籤'), showDate: flag('顯示日期'), dateLabel: text('日期標籤'),
      headerNote: text('內頁頁首'), footerNote: text('內頁頁尾'), showInspectorName: flag('顯示驗屋人員'), showPhotos: flag('顯示照片'),
      maxPhotosPerRecord: num('每筆照片數', { minimum: 0, maximum: 4 }),
      emailSubject: text('信件主旨'), emailBody: text('信件內文'), showDriveButton: flag('顯示查看按鈕'), buttonText: text('按鈕文字'), footerText: text('信件頁尾'),
      attachmentsEnabled: flag('寄送固定附件'), addAttachments: list('新增附件', file('附件')), removeAttachments: list('移除附件'),
      infoFields: list('封面欄位', obj({ label: text('欄位'), newLabel: text('新名稱'), enabled: flag('顯示') }, ['label'])),
    })),
  op('annotate_report_folder', '加註驗屋報告資料夾', '驗屋報告管理頁的「加註」：雲端硬碟報告資料夾改名加上已下載或作廢。', { systems: ['驗屋報告管理'] },
    obj({ folderName: text('資料夾名稱'), mark: text('加註', { enum: ['已下載', '作廢'] }) }, ['folderName', 'mark']), { irreversible: true }),
  op('upload_special_report', '上傳驗屋報告', '驗屋報告上傳頁（限有設定的建案）：每筆一個使用者上傳的 PDF，檔名需與戶號相同；會寄上傳紀錄到 email（不填用本人 Email）。', { systems: ['驗屋報告管理'] },
    obj({ file: file('報告 PDF'), email: text('紀錄寄至') }, ['file']), { risk: 'high', irreversible: true }),
  op('share_link', '產生驗屋報告連結', '產生給客戶查看與簽認某戶驗屋紀錄的連結（90 天有效）。', REQUIRES.console,
    obj({ unitId: text('戶號') }, ['unitId']), { irreversible: true }),
];
