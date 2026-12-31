// 客資與賞屋的修改操作（儲存在前端 src/aiAvatar/operations/leads.js，沿用頁面流程）
const { REQUIRES, REQUIRES_COUNTER, REQUIRES_MANAGE, SALES, COUNTER } = require('./common');

const SALES_SYSTEM = '銷控系統';
const ADMIN_ONLY = { roles: ['系統管理員', '超級管理員'] };

const str = (title, description) => ({ type: 'string', title, ...(description ? { description } : {}) });
const list = title => ({ type: 'array', title, items: { type: 'string' } });
const object = (properties, required = []) => ({ type: 'object', properties, required });

const LEAD = str('名單', '名單編號或電話');
const CUSTOMER = str('客戶', '客戶編號、姓名或電話');
const RESERVATION = str('預約', '預約編號（先用 leads_find_reservations 查）');

const logFields = {
  date: { type: 'string', format: 'date', title: '日期' },
  startTime: str('開始時間', 'HH:mm'),
  endTime: str('結束時間', 'HH:mm'),
  content: str('洽談內容'),
  interactionType: str('互動方式', '選項見 leads_options'),
  visitors: str('來人數'),
  rating: str('等級'),
  keyTags: list('重點標籤'),
  noPurchaseReason: list('未買原因'),
};
const reservationFields = {
  customerName: str('客戶姓名'),
  customerPhone: str('電話', '09 開頭 10 碼'),
  time: { type: 'string', format: 'datetime', title: '預約時間' },
  type: str('類型', '新客／回訪／簽約，或其他自訂文字'),
  unitId: str('戶別', '僅「簽約」類型'),
  salesName: str('銷售', '人名；「不指定」為不指定銷售'),
  note: str('備註'),
};

module.exports = [
  {
    id: 'leads.add_leads', label: '新增聯絡名單', requires: REQUIRES_COUNTER,
    description: '新增並分配聯絡名單（單筆或由 Excel 批次匯入）。同電話已有名單時要指定 duplicateAction。預設不發 LINE；notify=true 會通知銷售與固定通知人員。',
    params: object({
      name: str('客戶姓名'), phone: str('電話'), source: str('來源'), budget: str('購屋預算'), date: str('名單日期', 'YYYY/MM/DD'), note: str('備註'),
      salesName: str('指派銷售', '不填時沿用既有客資或名單的負責銷售'),
      duplicateAction: { type: 'string', title: '重複電話處理', enum: ['新增一筆', '覆蓋原名單', '略過'] },
      notify: { type: 'boolean', title: '發送 LINE 通知' },
      historyStatus: str('名單狀態', '歷史資料移轉用：本案聯絡狀況選項或「舊資料上傳」'),
      reason: str('不考慮原因', '僅名單狀態為「不考慮」時保留'),
      lastReportedAt: str('最後回報時間', 'YYYY/MM/DD，需有名單狀態'),
      markLegacy: { type: 'boolean', title: '未填狀態標記為舊資料上傳', description: '匯入歷史名單 Excel 時設 true（頁面匯入預設開啟）' },
    }, ['phone']),
    maxItems: 500,
  },
  {
    id: 'leads.reassign', label: '改派名單', risk: 'high', requires: REQUIRES_MANAGE,
    description: '把聯絡名單分配或改派給另一位銷售，保留聯絡狀況與回報紀錄，會以 LINE 通知新銷售與固定通知人員。同客戶（同電話、原同一銷售）的名單預設一併改派。',
    params: object({ lead: LEAD, salesName: str('新銷售'), includeLinked: { type: 'boolean', title: '同客戶名單一併改派' } }, ['lead', 'salesName']),
    maxItems: 400,
  },
  {
    id: 'leads.report', label: '回報聯絡狀況', requires: REQUIRES,
    description: '回報名單的聯絡狀況並寫入回報紀錄；同客戶名單預設一起回報。銷售只能回報自己的名單。「不考慮」必須有原因；「已約賞屋」應另用 leads.add_reservation 建立預約。',
    params: object({ lead: LEAD, status: str('聯絡狀況', '選項見 leads_options'), reason: str('原因'), note: str('回報內容'), syncLinked: { type: 'boolean', title: '同步同客戶名單' } }, ['lead', 'status']),
  },
  {
    id: 'leads.rename_lead', label: '修改名單姓名', requires: REQUIRES,
    description: '修改聯絡名單的客戶姓名，只改這一筆名單（同客戶名單、賞屋預約、客戶資料不連動）。銷售只能改自己的名單。',
    params: object({ lead: LEAD, name: str('新姓名', '最多 50 字') }, ['lead', 'name']),
  },
  {
    id: 'leads.trash_lead', label: '名單移至回收站', risk: 'high', requires: REQUIRES_COUNTER,
    description: '把聯絡名單移到回收站（可還原）。',
    params: object({ lead: LEAD }, ['lead']),
  },
  {
    id: 'leads.restore_lead', label: '還原回收站名單', requires: REQUIRES_MANAGE,
    description: '從回收站還原名單。',
    params: object({ lead: LEAD }, ['lead']),
  },
  {
    id: 'leads.update_lead_settings', label: '修改名單系統設定', requires: REQUIRES_MANAGE,
    description: '聯絡名單系統設定：每日未回報提醒、聯絡狀況與不考慮原因選項、固定通知人員。清單欄位用「、」分隔，給的是完整的新清單。',
    params: object({
      isRemindEnabled: { type: 'boolean', title: '每日提醒' }, remindTime: str('提醒時間', 'HH:00 或 HH:30'),
      statusOptions: str('聯絡狀況選項'), reasonOptions: str('不考慮原因選項'), notifyRecipients: str('固定通知人員', '人名'),
      statusColors: str('狀態顏色', '「狀況=#RRGGBB」以「、」分隔，顏色留空為恢復預設；僅櫃台'),
    }),
    maxItems: 1,
  },
  {
    id: 'leads.add_customer', label: '新增客戶資料', risk: 'high', requires: REQUIRES,
    description: '在客資系統新增客戶。銷售只能指定自己。會依建案設定以 LINE 通知相關人員。電話已存在時會併入原客戶。有來訪問卷內容（需求、預算、動機等）時改用 customer.submit_data_sheet。',
    params: object({ name: str('姓名'), phone: str('電話'), salesName: str('銷售人員', '銷售可不填（自己）'), visitDate: { type: 'string', format: 'date', title: '拜訪日期' } }, ['name', 'phone']),
  },
  {
    id: 'leads.update_customer', label: '修改客戶基本資料', requires: REQUIRES,
    description: '修改客戶基本資料與需求。只填要改的欄位。需求欄位（購屋動機、房型需求等）放在 demands。變更歸屬銷售請用 leads.arbitrate_customer。',
    params: object({
      customer: CUSTOMER, name: str('姓名'), gender: str('性別'), age: str('年齡'), occupation: str('職業'), company: str('任職公司'),
      city: str('居住城市'), district: str('居住鄉鎮市區'), address: str('居住詳細地址'),
      demands: { type: 'array', title: '需求欄位', items: object({ label: str('欄位'), value: str('內容', '多選用「、」分隔') }, ['label', 'value']) },
    }, ['customer']),
  },
  {
    id: 'leads.add_log', label: '新增洽談紀錄', requires: REQUIRES,
    description: '為客戶新增洽談紀錄。建案有設定的標籤欄位（互動方式、來人數、等級、未買原因）為必填，缺少時先詢問。',
    params: object({ customer: CUSTOMER, ...logFields }, ['customer', 'content']),
  },
  {
    id: 'leads.update_log', label: '修改洽談紀錄', requires: REQUIRES,
    description: '修改洽談紀錄。非櫃台只能改自己記錄的。紀錄編號用 leads_customer_detail 查。',
    params: object({ customer: CUSTOMER, logId: str('紀錄編號'), ...logFields }, ['customer', 'logId']),
  },
  {
    id: 'leads.delete_log', label: '刪除洽談紀錄', risk: 'high', irreversible: true, requires: REQUIRES,
    description: '永久刪除洽談紀錄（含櫃台備註附件）。非櫃台只能刪自己記錄的。',
    params: object({ customer: CUSTOMER, logId: str('紀錄編號') }, ['customer', 'logId']),
  },
  {
    id: 'leads.hide_customer', label: '刪除客戶（隱藏）', risk: 'high', requires: REQUIRES_COUNTER,
    description: '把客戶從某銷售的客戶清單隱藏（可復原）。系統沒有從這裡永久刪除。',
    params: object({ customer: CUSTOMER, salesName: str('銷售人員', '客戶只有一位銷售時可不填') }, ['customer']),
  },
  {
    id: 'leads.restore_customer', label: '復原客戶', requires: REQUIRES_COUNTER,
    description: '復原已隱藏的客戶。',
    params: object({ customer: CUSTOMER, salesName: str('銷售人員') }, ['customer']),
  },
  {
    id: 'leads.arbitrate_customer', label: '變更客戶歸屬', risk: 'high', requires: REQUIRES_MANAGE,
    description: '客資歸屬裁決：指定唯一歸屬銷售，其他銷售的清單不再顯示這位客戶。',
    params: object({ customer: CUSTOMER, salesName: str('歸屬銷售') }, ['customer', 'salesName']),
  },
  {
    id: 'leads.add_reservation', label: '新增賞屋預約', risk: 'high', requires: REQUIRES,
    description: '新增賞屋預約（內部使用）。會以 LINE 通知銷售與櫃台，並同步聯絡名單為「已約賞屋」。該電話已有有效預約時改用 leads.update_reservation。',
    params: object({ ...reservationFields, remind: { type: 'boolean', title: 'LINE 預約前提醒' } }, ['customerName', 'customerPhone', 'time']),
  },
  {
    id: 'leads.update_reservation', label: '修改賞屋預約', requires: REQUIRES,
    description: '修改賞屋預約。改時間會以 LINE 通知銷售與櫃台。',
    params: object({ reservationId: RESERVATION, ...reservationFields }, ['reservationId']),
  },
  {
    id: 'leads.cancel_reservation', label: '取消賞屋預約', risk: 'high', irreversible: true, requires: REQUIRES,
    description: '取消賞屋預約（無法復原）。會以 LINE 通知銷售與櫃台。',
    params: object({ reservationId: RESERVATION, reason: str('取消原因') }, ['reservationId']),
  },
  {
    id: 'leads.delete_form_response', label: '刪除表單回覆', risk: 'high', requires: { systems: ['銷控系統'] },
    description: '把客戶資料表單的回覆移到刪除紀錄（可還原）。',
    params: object({ responseId: str('回覆編號') }, ['responseId']),
  },
  {
    id: 'leads.restore_form_response', label: '還原表單回覆', requires: { systems: ['銷控系統'] },
    description: '還原刪除紀錄中的表單回覆。',
    params: object({ responseId: str('回覆編號') }, ['responseId']),
  },
  {
    id: 'leads.create_form_link', label: '產生表單填寫連結', irreversible: true, requires: { systems: ['銷控系統'] },
    description: '為自訂表單產生公開填寫連結；指定戶別則只能填該戶。不會自動傳給客戶。',
    params: object({ formName: str('表單名稱'), unitId: str('戶別'), expireDays: { type: 'integer', title: '有效天數', minimum: 1, description: '不填為永久' } }, ['formName']),
    maxItems: 50,
  },
  {
    id: 'leads.purge_lead', label: '永久刪除名單', risk: 'high', irreversible: true, requires: REQUIRES_MANAGE,
    description: '永久刪除回收站裡的名單（無法復原）。要先用 leads.trash_lead 移到回收站。清空全部名單不支援，請用 open_page 開聯絡名單頁。',
    params: object({ lead: LEAD }, ['lead']),
  },
  {
    id: 'leads.purge_customer', label: '永久刪除客戶', risk: 'high', irreversible: true, requires: REQUIRES_COUNTER,
    description: '永久刪除整份客戶資料（含所有銷售的紀錄，無法復原）。客戶要先用 leads.hide_customer 隱藏。',
    params: object({ customer: CUSTOMER }, ['customer']),
  },
  {
    id: 'leads.purge_form_response', label: '永久刪除表單回覆', risk: 'high', irreversible: true, requires: { systems: [SALES_SYSTEM] },
    description: '永久刪除「刪除紀錄」裡的表單回覆（無法復原）。',
    params: object({ responseId: str('回覆編號') }, ['responseId']),
  },
  {
    id: 'leads.import_customers', label: '批次匯入客戶資料', risk: 'high', requires: ADMIN_ONLY,
    description: '客資批次匯入／更新（系統管理員）。一筆一位客戶，可用 fromDataset 由 Excel「客戶資料」工作表對應欄位。電話已存在時預設保留舊資料；覆蓋會以匯入內容取代原洽談與提交紀錄。「洽談紀錄」工作表的內容放在 logs。',
    params: object({
      phone: str('電話'), name: str('姓名'), otherPhones: str('其他聯絡人', '「姓名(關係):電話; …」'), salesName: str('銷售人員'), salesPhone: str('銷售人員PHONE', '不填依姓名帶入'),
      createdAt: str('建立時間', 'YYYY/MM/DD'), rating: str('等級'), city: str('居住城市'), district: str('居住區域'), address: str('居住詳細地址'),
      budget: str('購屋預算'), motive: str('購屋動機'), rooms: str('房型需求'), sizes: str('坪數需求'), media: str('從何得知本建案'), occupation: str('職業'), company: str('任職公司'),
      linkedProjects: str('關聯建案', '建案代碼，逗號分隔'),
      duplicateAction: { type: 'string', title: '重複電話處理', enum: ['保留舊資料', '覆蓋'] },
      logs: { type: 'array', title: '洽談紀錄', items: object({ date: str('洽談日期'), type: str('互動類型'), content: str('詳細內容'), recorder: str('記錄人員'), recorderPhone: str('記錄人員電話'), rating: str('當下等級'), visitors: str('訪客數'), noPurchaseReason: str('未買原因'), keyTags: str('重點標籤') }) },
    }, ['phone']),
    maxItems: 1000,
  },
  {
    id: 'leads.update_projects', label: '變更客戶建案歸屬', risk: 'high', requires: REQUIRES,
    description: '變更客戶的主歸屬建案或關聯建案（建案用名稱）。linkedProjects 給完整的新清單（「、」分隔，「無」＝全部取消）。新建案有同電話客戶時系統會自動合併。',
    params: object({ customer: CUSTOMER, mainProject: str('主歸屬建案'), linkedProjects: str('關聯建案') }, ['customer']),
    maxItems: 50,
  },
  {
    id: 'leads.viewing_hidden_sales', label: '賞屋預約隱藏銷售', requires: { systems: [SALES_SYSTEM], check: (access, projectId) => access.hasSystem(projectId, [COUNTER, SALES]) },
    description: '設定賞屋預約的銷售選單要隱藏哪些人。給完整的隱藏名單（「、」分隔，「無」＝全部顯示）。',
    params: object({ hidden: str('隱藏人員') }, ['hidden']),
    maxItems: 1,
  },
  {
    id: 'leads.set_reminder', label: '設定預約提醒', requires: REQUIRES,
    description: '只改賞屋預約的 LINE 預約前提醒（不動預約內容、不通知）。',
    params: object({ reservationId: RESERVATION, enabled: { type: 'boolean', title: 'LINE 提醒' }, offsets: str('提前分鐘數', '例如「30、60、1440」') }, ['reservationId']),
  },
  {
    id: 'leads.update_form', label: '修改表單設定', requires: { systems: [SALES_SYSTEM] },
    description: '修改自訂表單的基本設定。題目欄位與通知名單請在表單編輯器調整（open_page）。',
    params: object({
      formName: str('表單名稱'), newTitle: str('新名稱'), description: str('表單說明'), isActive: { type: 'boolean', title: '啟用' },
      submitSuccessMessage: str('送出成功訊息'), isCustomerDataCard: { type: 'boolean', title: '客戶資料卡' },
    }, ['formName']),
  },
  {
    id: 'leads.update_form_response', label: '修改表單回覆', requires: { systems: [SALES_SYSTEM] },
    description: '修改表單回覆內容。field 用回覆上顯示的題目名稱（先用 leads_form_responses 查），多選用「、」分隔。',
    params: object({ responseId: str('回覆編號'), values: { type: 'array', title: '修改內容', items: object({ field: str('題目'), value: str('內容') }, ['field', 'value']) } }, ['responseId', 'values']),
  },
  {
    id: 'leads.update_crm_settings', label: '修改客資系統設定', risk: 'high', requires: ADMIN_ONLY,
    description: '客資系統設定（系統管理員）：洽談紀錄與貴賓表單欄位的選項／必填／單複選、重複客資提醒、貴賓表單網站與封面。改欄位時給 section 與 fieldName（畫面上的欄位名）；options 是完整的新清單。',
    params: object({
      section: { type: 'string', title: '設定區', enum: ['洽談紀錄欄位', '貴賓表單欄位', '重複提醒', '貴賓表單'] },
      fieldName: str('欄位名稱'), options: str('選項', '「、」分隔'),
      isRequired: { type: 'boolean', title: '必填' }, allowCustom: { type: 'boolean', title: '允許自訂輸入' },
      selectionMode: { type: 'string', title: '選取模式', enum: ['單選', '複選'] },
      counterLine: { type: 'boolean', title: '櫃台 LINE 提醒' }, counterEmail: { type: 'boolean', title: '櫃台 EMAIL 提醒' },
      salesLine: { type: 'boolean', title: '銷售 LINE 提醒' }, salesEmail: { type: 'boolean', title: '銷售 EMAIL 提醒' },
      websiteUrl: str('建案網站'), showCover: { type: 'boolean', title: '顯示封面圖片' },
      coverImage: { type: 'string', format: 'attachment', title: '封面圖片' },
    }, ['section']),
    maxItems: 30,
  },
  {
    id: 'leads.sheet_sync', label: 'Google Sheet 同步', risk: 'high', requires: { systems: [COUNTER, SALES_SYSTEM] },
    description: '設定並執行 Google Sheet 同步（客戶資料、聯絡名單、表單回覆）。給 url 綁定或更換；同步會覆蓋整個工作表。只開關自動同步時只給 auto。',
    params: object({
      target: { type: 'string', title: '同步內容', enum: ['客戶資料', '聯絡名單', '表單回覆'] },
      formName: str('表單名稱', '表單回覆才需要'), url: str('試算表網址'), tabName: str('工作表'),
      auto: { type: 'boolean', title: '自動同步' }, syncNow: { type: 'boolean', title: '立即同步' },
    }, ['target']),
    maxItems: 1,
  },
];
