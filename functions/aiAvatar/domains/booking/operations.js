// 驗屋預約的修改操作定義；預覽與儲存在 src/aiAvatar/operations/booking.js
const { EDIT } = require('./common');

const str = (title, extra) => ({ type: 'string', title, ...extra });
const bool = (title, extra) => ({ type: 'boolean', title, ...extra });
const date = title => str(title, { format: 'date' });
const time = title => str(title, { format: 'time' });
const datetime = title => str(title, { format: 'datetime' });
const list = (title, items = { type: 'string' }, extra) => ({ type: 'array', title, items, ...extra });
const object = (properties, required = []) => ({ type: 'object', properties, required });

const appointmentId = str('預約編號', { description: '用 booking_find_appointments 查到的「預約編號」' });
const notifyBooker = bool('通知預約人');
const notifyCc = list('副本收件人Email', { type: 'string' }, { description: '不填＝全部「驗屋系統信件副本」人員；不寄副本填空陣列' });
const batchRef = {
  batchId: str('批次編號', { description: '用 booking_batches 查；或改填預約項目＋批次代號' }),
  bookingType: str('預約項目'),
  batchCode: str('批次代號'),
};
const attachment = title => str(title, { format: 'attachment' });
// 系統管理頁：管理員角色之外，路由還要求本建案的預約修改權限
const ADMIN = { roles: ['超級管理員', '系統管理員'], check: (access, projectId) => access.hasSystem(projectId, '驗屋預約管理-修改') };
// 頁面上只有系統管理員看得到的欄位
const adminOnly = (keys, label) => (ctx, items) => items.map((item, index) => (!ctx.access.isAdmin && keys.some(k => item[k] !== undefined)
  ? { index, message: `${label}只有系統管理員可以改` } : null));
const FIELD_TYPES = ['text', 'textarea', 'radio', 'checkbox', 'date', 'address', 'header', 'description', 'divider', 'link'];
const formFields = list('欄位', object({
  type: str('類型', { enum: FIELD_TYPES, description: 'text 單行、textarea 多行、radio 單選、checkbox 多選、date 日期、address 地址、header 標題、description 說明、divider 分隔線、link 連結' }),
  label: str('欄位名稱'), required: bool('必填'), placeholder: str('提示文字'), content: str('說明內容'), url: str('連結網址'),
  options: list('選項'),
}, ['type', 'label']), { description: '改後的完整清單（依順序）；同名同類型的既有欄位會保留編號與子欄位' });
const modeItem = extra => object({
  ...extra,
  mode: str('名額', { enum: ['不限', '限額', '不開放'] }),
  limit: { type: 'integer', title: '限額', minimum: 1 },
}, ['mode']);

const op = (id, label, description, params, extra = {}) => ({ id, label, description, params, requires: EDIT, ...extra });

module.exports = [
  op('booking.add_appointment', '新增預約',
    '後台替客戶新增驗屋預約。先用 booking_settings（預約項目）確認方式與子項目、booking_slots 確認名額。姓名、電話、Email 可設 sameAsBuyer 帶入買方資料。名額已滿或日期不在批次內，只有使用者明確要求時才設 force。',
    object({
      unitId: str('戶別'), bookingType: str('預約項目'), date: date('預約日期'), time: time('預約時段'), inspectionMethod: str('選擇方式'),
      subOption: str('子項目'), sameAsBuyer: bool('預約人同買方'),
      bookerName: str('預約人姓名'), bookerPhone: str('預約人電話'), bookerEmail: str('預約人Email'), bookerIdNumber: str('預約人身分證(驗證碼)'),
      inspectionCompanyName: str('代驗公司'), agentName: str('受託人姓名'), agentPhone: str('受託人電話'), agentIdNumber: str('受託人身分證'), agentRelationship: str('與委託人關係'),
      customFields: list('額外欄位', object({ label: str('欄位名稱'), value: str('內容') }, ['label', 'value'])),
      inspectors: list('驗屋人員'), bookingRemarks: str('預約備註'),
      notify: bool('寄送預約成功通知', { description: '寄給預約人與「驗屋系統信件副本」人員；預設寄送' }),
      force: bool('強制新增（略過名額與批次檢查）'),
    }, ['unitId', 'bookingType', 'date', 'time', 'inspectionMethod']),
    { risk: 'high', maxItems: 50 }),

  op('booking.update_appointment', '修改預約',
    '改期、改時段、改項目或方式、改預約人／受託人／代驗公司資料。只填要改的欄位。notify=true 才寄修改通知。',
    object({
      appointmentId, date: date('預約日期'), time: time('預約時段'), bookingType: str('預約項目'), inspectionMethod: str('選擇方式'),
      bookerName: str('預約人姓名'), bookerPhone: str('預約人電話'), bookerEmail: str('預約人Email'), bookerIdNumber: str('預約人身分證(驗證碼)'),
      inspectionCompanyName: str('代驗公司'), agentName: str('受託人姓名'), agentPhone: str('受託人電話'),
      notify: bool('寄送修改通知'), notifyBooker, notifyCc,
      force: bool('強制儲存（略過名額與批次檢查）'),
    }, ['appointmentId']),
    { risk: 'high', maxItems: 50 }),

  op('booking.update_note', '修改備註與驗屋人員',
    '指派驗屋人員、改預約備註（跟著這筆預約）或重要備註（跟著戶別）。不寄任何通知。inspectors 是指派後的完整名單。',
    object({ appointmentId, inspectors: list('驗屋人員'), bookingRemarks: str('預約備註'), importantRemarks: str('重要備註') }, ['appointmentId'])),

  op('booking.cancel_appointment', '取消預約',
    '取消驗屋預約。取消後無法復原。超級管理員／系統管理員若在信件副本名單內一定會收到通知。',
    object({ appointmentId, notifyBooker, notifyCc }, ['appointmentId']),
    { risk: 'high', irreversible: true, maxItems: 50 }),

  op('booking.restore_schedule', '還原改期',
    '把改過期的預約還原成改期紀錄中的原日期時段（紀錄編號用 booking_changes 查；不填＝最近一次）。',
    object({ appointmentId, historyId: str('改期紀錄編號'), notify: bool('寄送修改通知'), notifyBooker, notifyCc, force: bool('強制還原') }, ['appointmentId']),
    { risk: 'high', maxItems: 20 }),

  op('booking.set_leave', '驗屋人員排休',
    '新增／改掉某人某天的排休（上休、下休、休假），或取消排休（type 填「取消排休」）。多人或多天用多筆。',
    object({ staffName: str('人員'), date: date('日期'), type: str('類型', { enum: ['上休', '下休', '休假', '取消排休'] }), note: str('備註') }, ['staffName', 'date', 'type'])),

  op('booking.calendar_note', '行事曆備註',
    '新增、修改、刪除時間表上的行事曆備註。修改與刪除要給 groupId（booking_calendar_notes 的「備註群組」）。dates 是套用的全部日期。',
    object({
      action: str('動作', { enum: ['新增', '修改', '刪除'] }), groupId: str('備註群組'), dates: list('日期', { type: 'string', format: 'date' }),
      note: str('內容'), color: str('顏色', { enum: ['amber', 'red', 'blue', 'green', 'purple'] }),
    }, ['action'])),

  op('booking.update_staff', '驗屋人員名單', '新增或移除驗屋人員名單（指派、排休用）。',
    object({ action: str('動作', { enum: ['新增', '移除'] }), name: str('姓名') }, ['action', 'name'])),

  op('booking.set_system_switch', '預約系統總開關',
    '開啟或關閉整個建案的客戶預約系統，立即生效。',
    object({ open: bool('預約系統啟用') }, ['open']),
    { risk: 'high', maxItems: 1 }),

  op('booking.set_batch_open', '批次開放／截止',
    '切換批次的手動開放、手動截止或依時間。手動開放時項目會一併改為客戶可見。',
    object({ ...batchRef, mode: str('批次開放', { enum: ['依時間', '開放', '截止'] }) }, ['mode']),
    { risk: 'high' }),

  op('booking.set_item_visibility', '預約項目客戶可見', '設定預約項目的入口是否讓客戶看到，立即生效。',
    object({ bookingType: str('預約項目'), visible: bool('客戶可見') }, ['bookingType', 'visible']),
    { risk: 'high' }),

  op('booking.update_batch', '修改預約批次',
    '改批次的預約開放／結束時間、可預約起訖日、子項目總名額。時段與每日名額用 booking.set_slot_quota。',
    object({
      ...batchRef,
      applicationStart: datetime('預約開放時間'), applicationEnd: datetime('預約結束時間'), bookingStart: date('可預約起始日'), bookingEnd: date('可預約結束日'),
      totalLimits: list('子項目總名額', object({ method: str('方式'), subOption: str('子項目'), limit: { type: 'integer', title: '總名額', minimum: 0, nullable: true } }, ['method', 'subOption']), { description: '只填要改的；limit 給 null＝不限' }),
    }),
    { risk: 'high' }),

  op('booking.create_batch', '新增預約批次',
    '新增批次（不含時段名額；建立後用 booking.set_slot_quota 排時段）。',
    object({
      bookingType: str('預約項目'), batchCode: str('批次代號'), quotaMode: str('名額模式', { enum: ['共用名額', '獨立名額'] }),
      applicationStart: datetime('預約開放時間'), applicationEnd: datetime('預約結束時間'), bookingStart: date('可預約起始日'), bookingEnd: date('可預約結束日'),
    }, ['bookingType', 'batchCode', 'applicationStart', 'applicationEnd', 'bookingStart', 'bookingEnd']),
    { maxItems: 20 }),

  op('booking.delete_batch', '刪除預約批次', '刪除批次與它的時段設定連結，無法復原。',
    object(batchRef), { risk: 'high', irreversible: true, maxItems: 10 }),

  op('booking.set_slot_quota', '時段名額設定',
    '設定批次某些日期的時段與名額。日期用 dates，或 dateFrom＋dateTo（可加 weekdays）。slots 只填要新增或修改的時段；replace=true 代表這些日期改成只有 slots 列出的時段；removeTimes 刪時段；clear=true 取消整天。只改本批次。',
    object({
      ...batchRef,
      dates: list('日期', { type: 'string', format: 'date' }), dateFrom: date('日期起'), dateTo: date('日期迄'),
      weekdays: list('星期', { type: 'integer', minimum: 0, maximum: 6 }, { description: '0 週日～6 週六' }),
      slots: list('時段', object({
        time: time('時段'), capacity: { type: 'integer', title: '時段名額', minimum: 1 },
        methods: list('方式名額', modeItem({ method: str('方式') })),
        subOptions: list('子項目名額', modeItem({ name: str('子項目') })),
      }, ['time'])),
      removeTimes: list('刪除時段', { type: 'string', format: 'time' }), replace: bool('取代原時段表'), clear: bool('取消這些日期'),
    }),
    { risk: 'high', maxItems: 20 }),

  op('booking.update_settings', '預約系統設定',
    '改定時開關、驗證碼機制、檢查重複預約（限系統管理員）、驗屋報告上傳與未上傳提醒、LOGO 尺寸、名額共用群組。只填要改的。',
    object({
      enableScheduledPublish: bool('啟用定時開關'), publishStartTime: datetime('自動開啟時間'), publishEndTime: datetime('自動關閉時間'),
      validateId: str('驗證碼機制', { enum: ['ON', 'OFF'] }), checkDuplicate: str('檢查重複預約', { enum: ['ON', 'OFF'] }),
      showReportUploadButton: bool('啟用上傳驗屋報告'), logoSize: str('LOGO尺寸', { enum: ['small', 'medium', 'large', 'xlarge', 'xxlarge'] }),
      capacityGroups: list('名額共用群組', { type: 'array', items: { type: 'string' } }, { description: '全部群組；每組至少 2 個預約項目' }),
      reminderEnabled: bool('每日提醒排程'), reminderTime: time('提醒時間'), reminderDays: list('驗屋後天數', { type: 'integer', minimum: 1 }),
      reminderConditions: list('提醒對象', object({ bookingType: str('預約項目'), methods: list('方式') }, ['bookingType', 'methods'])),
      reminderSubject: str('提醒主旨'), reminderBody: str('提醒內文'),
      googleSheetId: str('戶別 Sheet ID'), googleSheetTabName: str('戶別工作表'),
      appointmentsSheetId: str('預約 Sheet ID'), appointmentsSheetTabName: str('預約工作表'),
    }),
    {
      maxItems: 1,
      validate: adminOnly(['checkDuplicate', 'googleSheetId', 'googleSheetTabName', 'appointmentsSheetId', 'appointmentsSheetTabName'], '「檢查重複預約」與 Google 試算表設定'),
    }),

  op('booking.update_page_text', '預約頁內容',
    '改某預約項目的預約頁標題、說明、提醒、聯絡資訊、常見問答、顯示附件。只填要改的；faq 與 attachments 是改後的完整清單。',
    object({
      bookingType: str('預約項目'), pageTitle: str('大標題'), greeting: str('招呼語'), body: str('內文說明'), footer: str('頁尾文字'), closingText: str('結束語'),
      alertShow: bool('顯示預約說明'), alertTitle: str('預約說明標題'), alertText: str('預約說明內容'), alertConfirm: bool('須勾選我已閱讀'),
      dateReminderShow: bool('顯示日期提醒'), dateReminderContent: str('日期提醒內容'), contactName: str('聯絡人'), contactPhone: str('聯絡電話'),
      faq: list('常見問答', object({ q: str('問題'), a: str('回答') }, ['q', 'a'])), attachments: list('顯示附件', { type: 'string' }, { description: '附件庫中的檔名' }),
    }, ['bookingType']),
    { maxItems: 20 }),

  op('booking.update_menu', '預約項目與方式',
    '新增、改名、刪除（可復原）、復原、永久刪除、排序預約項目或選擇方式，或設定方式的子項目與授權流程。改名填 newName；排序填 order（改後的完整名稱順序）。永久刪除只能刪已刪除的、無法復原。',
    object({
      action: str('動作', { enum: ['新增項目', '改名項目', '刪除項目', '復原項目', '永久刪除項目', '排序項目', '新增方式', '改名方式', '刪除方式', '復原方式', '永久刪除方式', '修改方式', '排序方式'] }),
      bookingType: str('預約項目'), method: str('方式'),
      subOptions: list('子項目'), authFlow: bool('啟用授權流程'), askPresence: bool('詢問本人是否到場'), newName: str('新名稱'), order: list('順序'),
    }, ['action']),
    { risk: 'high', maxItems: 30 }),

  op('booking.set_custom_fields', '預約方式額外欄位', '設定某預約方式要客戶填的額外欄位（整份取代）。先用 booking_settings（預約項目）看現有欄位。',
    object({ bookingType: str('預約項目'), method: str('方式'), fields: formFields }, ['bookingType', 'method', 'fields']),
    { maxItems: 20 }),

  op('booking.customer_message', '客戶回傳功能',
    '新增、修改、刪除客戶回傳表單功能。修改與刪除用 functionName 指定。',
    object({
      action: str('動作', { enum: ['新增', '修改', '刪除'] }), functionName: str('功能名稱'), newName: str('新名稱'), buttonText: str('按鈕文字'), dialogTitle: str('視窗標題'),
      enableBuildingSelect: bool('棟別選單'), enableUnitSelect: bool('戶別選單'), enableIdVerification: bool('身分證驗證'), enableFileUpload: bool('附件上傳'),
      fields: formFields,
    }, ['action', 'functionName']),
    { risk: 'high', maxItems: 10 }),

  op('booking.update_field_labels', '預約欄位標籤', '改預約頁欄位的名稱與提示文字（全建案共用）。空字串＝用預設。',
    object({
      field: str('欄位', { enum: ['idNumber', 'building', 'unit', 'address', 'bookingMethod', 'subOption', 'companyName', 'name', 'phone', 'email'], description: 'idNumber 驗證碼、bookingMethod 選擇方式、subOption 子項目、companyName 代驗公司名稱' }),
      label: str('名稱'), hint: str('提示文字'),
    }, ['field']),
    { maxItems: 10 }),

  op('booking.upload_attachment', '上傳預約頁附件', '把對話中上傳的圖片或 PDF 加到建案附件庫。上傳後用 booking.update_page_text 的 attachments 勾選到項目。',
    object({ file: attachment('檔案'), name: str('檔名') }, ['file']), { maxItems: 10 }),

  op('booking.edit_attachment', '附件改名或覆蓋', '改附件庫檔案的名稱，或用對話中上傳的檔案覆蓋；各項目的勾選不變。被覆蓋的舊檔無法復原。',
    object({ name: str('目前檔名'), newName: str('新檔名'), file: attachment('新檔案') }, ['name']), { maxItems: 10 }),

  op('booking.delete_attachment', '刪除附件', '從附件庫刪除檔案，所有項目都不再顯示，無法復原。',
    object({ name: str('檔名') }, ['name']), { risk: 'high', irreversible: true, maxItems: 10 }),

  op('booking.set_logo', '預約頁 LOGO', '把對話中上傳的圖片（1MB 以內）設為預約頁 LOGO。',
    object({ file: attachment('LOGO 圖片') }, ['file']), { maxItems: 1 }),

  op('booking.update_report_page', '驗屋報告上傳頁與通知排程',
    '改上傳頁說明、驗證欄位文字、上傳須知提示框、未下載 LINE 通知排程。上傳網址與雲端資料夾限系統管理員。開關與未上傳提醒用 booking.update_settings。',
    object({
      body: str('上傳頁說明'), idFieldLabel: str('驗證欄位名稱'), idFieldPlaceholder: str('驗證欄位提示'),
      alertShow: bool('顯示提示框'), alertTitle: str('提示框標題'), alertText: str('提示框內容'),
      alertType: str('提示框樣式', { enum: ['info', 'success', 'warning', 'error'] }), alertColor: str('提示框顏色'),
      schedule: list('未下載通知排程', object({
        day: str('星期', { enum: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] }), enabled: bool('啟用'), time: time('時間'),
      }, ['day', 'enabled']), { description: '只填要改的星期' }),
      uploadUrl: str('驗屋報告上傳網址'), reportDataFolderUrl: str('驗屋報告資料夾'),
    }),
    { maxItems: 1, validate: adminOnly(['uploadUrl', 'reportDataFolderUrl'], '上傳網址與雲端資料夾') }),

  op('booking.notify_report_line', 'LINE 通知報告未下載',
    '立即用 LINE 通知人員有未下載的驗屋報告。names 不填＝全部有綁定 LINE 的通知對象。',
    object({ names: list('通知人員') }), { risk: 'high', irreversible: true, maxItems: 1 }),

  op('booking.update_event_colors', '時間表事件顏色', '改時間表卡片顏色（全建案共用）。顏色用 #RRGGBB，空字串＝清除。',
    object({
      typeColors: list('項目顏色', object({ source: str('來源', { enum: ['後台', '客戶'] }), bookingType: str('預約項目'), color: str('底色'), borderColor: str('外框色') }, ['source', 'bookingType'])),
      keywordRules: list('關鍵字規則', object({
        conditions: list('條件', object({ field: str('欄位代號', { description: '* 代表任何欄位' }), matchMode: str('比對', { enum: ['contains', 'empty'] }), keyword: str('關鍵字') }, ['field', 'matchMode'])),
        color: str('底色'), borderColor: str('外框色'),
      }, ['conditions']), { description: '改後的完整規則' }),
      keywordPriority: str('優先順序', { enum: ['type', 'keyword'] }),
    }),
    { maxItems: 1 }),

  op('booking.pivot_preset', '透視方案', '重新命名或刪除預約時間表資料透視的方案（全建案共用）。',
    object({ action: str('動作', { enum: ['改名', '刪除'] }), name: str('方案名稱'), newName: str('新名稱') }, ['action', 'name']),
    { maxItems: 10 }),

  op('booking.sync_sheet', '同步到 Google 試算表',
    '把戶別資料或預約資料寫到已設定的 Google 試算表（覆蓋 Sheet 內容，無法復原）。「期間預約」要給起訖日。',
    object({ target: str('資料', { enum: ['戶別資料', '預約資料', '期間預約'] }), dateFrom: date('日期起'), dateTo: date('日期迄') }, ['target']),
    { requires: ADMIN, risk: 'high', irreversible: true, maxItems: 3 }),
];
