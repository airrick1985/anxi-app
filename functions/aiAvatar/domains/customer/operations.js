// AI 分身：簽約客戶與訊息的修改操作（儲存在前端 src/aiAvatar/operations/customer.js）
const R = require('./requires');

const s = (title, extra = {}) => ({ type: 'string', title, ...extra });
const b = title => ({ type: 'boolean', title });
const list = (title, extra = {}) => ({ type: 'array', title, items: { type: 'string' }, ...extra });
const unit = s('戶別', { description: '例如 A-3' });
const CASE_TYPES = ['繳款', '合約文件', '客變', '驗屋修繕', '交屋', '貸款', '其他'];
const CASE_STATUS = ['待處理', '處理中', '等待中', '已完成'];
const SENT = { risk: 'high', irreversible: true };
const REMOVE = { risk: 'high', irreversible: true };
const global = { projectScoped: false };
const file = (title = '附件') => s(title, { format: 'attachment' });

const op = (id, label, requires, description, properties, required = [], extra = {}) => ({
  id: `customer.${id}`, label, requires, description, params: { type: 'object', properties, required }, ...extra,
});

module.exports = [
  // 簽約客戶管理
  op('send_line_message', '傳送 LINE 訊息給客戶', R.CARE, '以建案官方 LINE 傳訊息給簽約客戶（訊息分頁）。一戶一筆；給戶別或對話ID。', { unitId: unit, threadId: s('對話ID'), text: s('訊息內容'), file: file() }, [], { ...SENT, maxItems: 20 }),
  op('create_notice', '發送客戶通知', R.CARE, '批次通知／繳款通知（通知分頁），可附一個檔案。一筆＝一則通知。內容可用變數 {姓名}{戶別}{建案}，繳款通知另有 {期別}{金額}{繳款日}。',
    { title: s('主旨'), body: s('內容'), type: s('類型', { enum: ['一般通知', '繳款通知'] }), unitIds: list('收件戶別'), sms: b('未綁定改發簡訊'), scheduledAt: s('預約時間', { format: 'datetime' }), file: file() }, ['unitIds'], { ...SENT, maxItems: 5 }),
  op('test_notice', '通知測試發送', R.CARE, '把通知內容（以第一位收件客戶代入）發到自己的 LINE 試看，客戶不會收到。',
    { title: s('主旨'), body: s('內容'), type: s('類型', { enum: ['一般通知', '繳款通知'] }), unitIds: list('收件戶別'), file: file() }, ['unitIds'], { irreversible: true, maxItems: 1 }),
  op('add_documents', '提供客戶文件', R.CARE, '把上傳的檔案放進客戶的「我的文件」；notify 時用官方 LINE 通知客戶。一筆＝一戶一個檔案。',
    { unitId: unit, file: file('檔案'), title: s('名稱'), notify: b('LINE 通知客戶') }, ['unitId', 'file'], { risk: 'high', maxItems: 50 }),
  op('set_line_menu', '開關客戶 LINE 選單', R.CARE, '開啟或關閉已綁定客戶在官方 LINE 看到的「我的家」四格選單。', { enabled: b('LINE 選單') }, ['enabled'], { risk: 'high', maxItems: 1 }),
  op('send_binding_link', '傳送綁定連結', R.CARE, '對未綁定的客戶對話傳送指定戶別的 LINE 綁定連結。', { threadId: s('對話ID'), unitId: unit }, ['threadId', 'unitId'], { ...SENT, maxItems: 1 }),
  op('cancel_notice', '取消預約通知', R.CARE, '取消尚未發送的預約通知。公告ID 用 customer_care_notices 查。', { noticeId: s('公告ID') }, ['noticeId'], REMOVE),
  op('retry_notice', '重送失敗通知', R.CARE, '重送通知中發送失敗的客戶。', { noticeId: s('公告ID') }, ['noticeId'], { ...SENT, maxItems: 5 }),
  op('assign_units', '指派／接手客戶', R.CARE, '指派負責客服或接手客戶。assignee 為客服姓名（customer_care_info view=staff），空字串＝不指定。',
    { unitId: unit, assignee: s('負責客服'), accept: b('接手') }, ['unitId']),
  op('set_reminder_pause', '暫停／恢復繳款提醒', R.CARE, '單戶暫停或恢復自動繳款提醒。', { unitId: unit, paused: b('暫停繳款提醒') }, ['unitId', 'paused']),
  op('set_care_notify', '我的客服通知', R.CARE, '開啟或關閉自己在本案收到的客服 LINE 通知。', { enabled: b('接收 LINE 通知') }, ['enabled'], { maxItems: 1 }),
  op('create_case', '新增服務案件', R.CARE, '替簽約客戶開服務案件。', { unitId: unit, title: s('標題'), text: s('內容'), type: s('類型', { enum: CASE_TYPES }), assignee: s('負責人'), dueDate: s('期限', { format: 'date' }), file: file() }, ['unitId', 'title'], { irreversible: true }),
  op('update_case', '修改服務案件', R.CARE, '改案件狀態、負責人、期限，或加一則內部處理紀錄（客戶看不到內容）。要回覆客戶用 customer.reply_case。',
    { caseNo: { type: 'integer', title: '案件編號' }, status: s('狀態', { enum: CASE_STATUS }), assignee: s('負責人'), dueDate: s('期限', { format: 'date', nullable: true }), note: s('內部處理紀錄') }, ['caseNo']),
  op('reply_case', '回覆客戶案件', R.CARE, '在案件留下客戶看得到的回覆，可同時用官方 LINE 通知客戶。', { caseNo: { type: 'integer', title: '案件編號' }, text: s('回覆內容'), status: s('狀態', { enum: CASE_STATUS }), notify: b('LINE 通知客戶'), file: file() }, ['caseNo', 'text'], SENT),
  op('save_todo', '新增／修改待辦', R.CARE, '新增或修改客服待辦、標記完成。修改時給待辦ID。到期時間會用 LINE 提醒負責人。',
    { todoId: s('待辦ID'), title: s('內容'), unitId: unit, dueAt: s('到期時間', { format: 'datetime', nullable: true }), assignee: s('負責人'), done: b('完成') }),
  op('delete_todo', '刪除待辦', R.CARE, '刪除客服待辦。', { todoId: s('待辦ID') }, ['todoId'], REMOVE),
  op('add_note', '新增內部備註', R.CARE, '在客戶頁加內部備註（客戶看不到）。', { unitId: unit, text: s('備註') }, ['unitId', 'text']),
  op('delete_note', '刪除內部備註', R.CARE, '刪除內部備註，只能刪自己的（管理員除外）。備註ID 用 customer_care_unit 查。', { unitId: unit, noteId: s('備註ID') }, ['unitId', 'noteId'], REMOVE),
  op('remove_document', '移除客戶文件', R.CARE, '移除「我的文件」中的檔案。新增用 customer.add_documents。', { unitId: unit, documentId: s('文件ID') }, ['unitId', 'documentId'], REMOVE),
  op('dismiss_proof', '略過匯款證明', R.CARE, '把客戶上傳的匯款證明移出待核對（不改繳款紀錄）。用 customer_care_notices view=proofs 查。', { unitId: unit, recordId: s('紀錄ID') }, ['unitId', 'recordId'], { irreversible: true }),
  op('mark_thread', '標記對話處理狀態', R.CARE, '將客戶對話標記已處理或改為未回覆。', { threadId: s('對話ID'), handled: b('已處理') }, ['threadId', 'handled']),
  op('assign_thread', '指派對話客服', R.CARE, '指定對話的負責客服；空字串＝不指定。', { threadId: s('對話ID'), assignee: s('負責客服') }, ['threadId', 'assignee']),
  op('purge_thread', '刪除客戶對話', R.CARE_ADMIN, '刪除一位客戶的整段對話與檔案（依法請求刪除個資時），僅系統管理員。', { threadId: s('對話ID') }, ['threadId'], { ...REMOVE, maxItems: 1 }),
  op('save_template', '新增／修改訊息範本', R.CARE, '客服訊息範本。修改時給範本ID。', { templateId: s('範本ID'), title: s('名稱'), body: s('內容') }),
  op('delete_template', '刪除訊息範本', R.CARE, '刪除訊息範本。', { templateId: s('範本ID') }, ['templateId'], { risk: 'high' }),
  op('update_care_settings', '修改繳款提醒設定', R.CARE, '本案自動繳款提醒與匯款資訊。開啟後系統會自動發給客戶。',
    { enabled: b('自動繳款提醒'), offsetDays: { type: 'array', title: '到期前幾天', items: { type: 'integer', minimum: 0, maximum: 60 }, maxItems: 5 }, sendHour: { type: 'integer', title: '發送時間（時）', minimum: 8, maximum: 21 }, sms: b('未綁定改發簡訊'), body: s('提醒內容'), bankInfo: s('匯款資訊'), aiAgent: s('AI 助理', { description: '客服潤稿與建議用的 Agent 名稱，「不使用」為清除' }) }, [], { risk: 'high', maxItems: 1 }),
  op('handover', '移交客服', R.HANDOVER, '銷售把簽約戶移交客服，或補充交接事項；會用 LINE 通知客服。', { unitId: unit, note: s('交接事項') }, ['unitId'], { ...SENT, maxItems: 50 }),
  op('unbind_line', '解除客戶 LINE 綁定', R.BINDING, '解除一戶的官方 LINE 綁定。', { unitId: unit }, ['unitId'], REMOVE),

  // LINE AI 助理（一律人工確認後送出）
  op('send_line_ai_message', '以官方帳號回覆 LINE', R.LINE_AI, 'LINE AI 工作台中用官方帳號代發訊息。一律由使用者確認後送出。', { conversationId: s('對話ID'), text: s('訊息內容') }, ['conversationId', 'text'], { ...global, ...SENT, maxItems: 5 }),
  op('claim_conversation', '認領對話', R.LINE_AI, '認領待認領的一對一對話。', { conversationId: s('對話ID') }, ['conversationId'], { ...global, irreversible: true }),
  op('link_conversation_customer', '對話連結客戶', R.LINE_AI, '把 LINE 對話連到建案與客資客戶；customerKeyword 用姓名或電話，空字串＝取消連結客戶。',
    { conversationId: s('對話ID'), projectId: s('建案編號'), customerKeyword: s('客戶姓名或電話') }, ['conversationId', 'projectId'], global),
  op('update_conversation_memory', '修改對話記憶', R.LINE_AI, '修改對話的摘要與重點。', { conversationId: s('對話ID'), summary: s('摘要'), facts: list('重點', { maxItems: 20 }) }, ['conversationId'], global),
  op('add_drive_source', '新增雲端資料來源', R.LINE_AI, '新增 Google 雲端硬碟連結作為自己的 AI 資料來源。', { link: s('雲端硬碟連結'), name: s('名稱') }, ['link'], global),
  op('remove_source', '移除資料來源', R.LINE_AI, '移除自己的資料來源。', { sourceId: s('來源ID') }, ['sourceId'], { ...global, ...REMOVE }),
  op('disconnect_dropbox', '解除 Dropbox 連結', R.LINE_AI, '解除自己的 Dropbox 連結。連結 Dropbox 要到 LINE AI 頁面授權。', {}, [], { ...global, ...REMOVE, maxItems: 1 }),
  op('refresh_conversation_memory', '重新整理對話記憶', R.LINE_AI, '讓 AI 依最新訊息更新對話摘要與重點。', { conversationId: s('對話ID') }, ['conversationId'], { ...global, irreversible: true, maxItems: 10 }),
  op('mark_conversation_read', 'LINE 對話標為已讀', R.LINE_AI, '把 LINE AI 工作台的對話標為自己已讀。', { conversationId: s('對話ID') }, ['conversationId'], { ...global, irreversible: true }),

  // 活動訊息
  op('update_activity', '修改活動訊息', R.ACTIVITY_MANAGE, '改活動訊息標題、說明、隱藏／顯示、釘選到報價單。自建頁面的版面設計用 open_page customer_activity。',
    { activityId: s('活動訊息ID'), title: s('標題'), description: s('說明'), hidden: b('隱藏'), pinnedToQuote: b('釘選到報價單') }, ['activityId']),
  op('add_activity', '上傳活動訊息', R.ACTIVITY_MANAGE, '把上傳的圖片或 PDF 新增為活動訊息。',
    { file: file('檔案'), title: s('標題'), description: s('說明') }, ['file'], { maxItems: 20 }),
  op('replace_activity_file', '更換活動訊息檔案', R.ACTIVITY_MANAGE, '換掉一則活動訊息的圖片或 PDF，標題、說明、排序、狀態保留。',
    { activityId: s('活動訊息ID'), file: file('新檔案') }, ['activityId', 'file'], { irreversible: true, maxItems: 1 }),
  op('move_activity', '活動訊息排序', R.ACTIVITY_MANAGE, '把活動訊息移到最前或最後；多筆依給的順序排列。',
    { activityId: s('活動訊息ID'), position: s('位置', { enum: ['最前', '最後'] }) }, ['activityId', 'position']),
  op('delete_activity', '刪除活動訊息', R.ACTIVITY_MANAGE, '刪除活動訊息與檔案。', { activityId: s('活動訊息ID') }, ['activityId'], REMOVE),

  // 訊息中心
  op('send_message', '發送訊息', R.SEND_MESSAGE, '訊息中心「撰寫新訊息」。功能分類與收件人用 customer_message_recipients 查；recipients 留空＝該分類全部收件人。',
    { systemFunction: s('功能分類'), recipients: list('收件人'), subject: s('主旨'), body: s('內容'), file: file() }, ['systemFunction', 'subject', 'body'], { ...SENT, maxItems: 1 }),
  op('mark_messages', '標記訊息', R.LOGIN, '將自己收到的訊息標為已讀／未讀、重要。', { statusId: s('訊息ID'), read: b('已讀'), important: b('重要') }, ['statusId'], global),
  op('delete_messages', '刪除訊息', R.LOGIN, '刪除自己收件匣的訊息。', { statusId: s('訊息ID') }, ['statusId'], { ...global, ...REMOVE }),

  // 個人資料、客戶資料表
  op('update_profile', '修改個人資料', R.LOGIN, '修改本人姓名、Email（不含密碼）。', { name: s('姓名'), email: s('Email') }, [], { ...global, risk: 'high', maxItems: 1 }),
  op('submit_data_sheet', '送出客戶資料表', R.GUEST, '客戶資料表：新增來訪客戶資料；同電話已存在時會加一筆來訪紀錄。answers 為問卷欄位（欄位名稱: 選項），欄位與選項依建案設定。只登錄姓名電話、沒有問卷內容時改用 leads.add_customer。',
    { name: s('姓名'), phone: s('電話'), visitDate: s('拜訪日期', { format: 'date' }), salesperson: s('銷售人員', { description: '櫃台可指定，未填為自己' }), city: s('居住城市'), district: s('居住鄉鎮市區'), address: s('居住詳細地址'), company: s('任職公司'), answers: { type: 'object', title: '問卷欄位', additionalProperties: true } },
    ['name', 'phone'], { irreversible: true, maxItems: 1 }),
];
