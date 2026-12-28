// 銷控與報價的修改操作。除「修改戶別」在後端執行外，其餘由前端沿用頁面的儲存函式（src/aiAvatar/operations/sales.js）
const { CONTROL, SUPER, QUOTE_OR_CONTROL, QUOTE_SETTINGS } = require('./common');
const { operation: updateUnit } = require('./unitOp');
const { CANCEL_REASONS } = require('../../../salesAi/tools');

const s = (title, extra = {}) => ({ type: 'string', title, ...extra });
const n = (title, extra = {}) => ({ type: 'number', title, ...extra });
const b = title => ({ type: 'boolean', title });
const file = title => s(title, { format: 'attachment' });
const list = (title, items = { type: 'string' }) => ({ type: 'array', title, items });
const params = (properties, required = []) => ({ type: 'object', properties, required });
const nul = schema => ({ ...schema, nullable: true });

const operations = [
  updateUnit,
  {
    id: 'sales.cancel_purchase', label: '辦理退戶', requires: CONTROL, risk: 'high',
    description: `退戶：清除買方、付款進度、銷售人員與車位關聯，備份到退戶紀錄。原因建議用：${CANCEL_REASONS.join('、')}（也可自訂）。沒提供原因用 ask_user 問。`,
    params: params({ unitId: s('戶別'), reasons: list('退戶原因'), date: s('退戶日期', { format: 'date' }) }, ['unitId', 'reasons']),
  },
  {
    id: 'sales.restore_cancelled', label: '復原退戶', requires: CONTROL, risk: 'high', irreversible: true, maxItems: 20,
    description: '把退戶紀錄的資料寫回戶別與車位。cancelledDocId 先用 sales_cancelled_records 查（紀錄編號）。',
    params: params({ cancelledDocId: s('紀錄編號'), keepRecord: b('保留退戶紀錄'), skipParkingConflicts: b('略過已被使用的車位') }, ['cancelledDocId']),
  },
  {
    id: 'sales.update_cancel_record', label: '修改退戶紀錄', requires: CONTROL,
    description: '修改退戶原因、退戶日期或備註留言；deleted=true 刪除紀錄（可再取消刪除），false 取消刪除。紀錄編號與備註編號先用 sales_cancelled_records 查。',
    params: params({ cancelledDocId: s('紀錄編號'), reasons: list('退戶原因'), date: s('退戶日期', { format: 'date' }), deleted: b('刪除紀錄'), addRemark: s('新增備註'), editNoteId: s('要修改的備註編號'), editContent: s('修改後內容'), removeNoteId: s('要刪除的備註編號') }, ['cancelledDocId']),
  },
  {
    id: 'sales.delete_cancel_record', label: '永久刪除退戶紀錄', requires: CONTROL, risk: 'high', irreversible: true, maxItems: 20,
    description: '永久刪除退戶紀錄，無法找回。使用者只說「刪除」時用 sales.update_cancel_record 的 deleted。',
    params: params({ cancelledDocId: s('紀錄編號') }, ['cancelledDocId']),
  },
  {
    id: 'sales.update_parking', label: '修改車位資料', requires: CONTROL, maxItems: 1000,
    description: '修改車位本身的資料：表價、底價、成交價、狀態、保留資訊、車位資料；附件 Excel 批次更新車位用 fromDataset。不能新增車位。把車位配給某戶或解除請用 sales.update_unit。狀態傳 null＝可售。',
    params: params({
      spotId: s('車位編號'), status_backend: nul(s('狀態')), price_list: nul(n('表價（萬）')), price_floor: nul(n('底價（萬）')), price_transaction: nul(n('成交價（萬）')),
      buyerName: nul(s('買方姓名')), salesperson: nul(list('銷售人員')), reservedBy: nul(s('保留人')), reservedUntil: nul(s('保留到期', { format: 'date' })), reservedNote: nul(s('保留備註')),
      type: nul(s('類型', { enum: ['法定', '增設', '獎勵'] })), type2: nul(s('車位形式')), size: nul(s('尺寸')), remarks: nul(s('備註')),
      deed_type: nul(s('權狀類型')), area: nul(n('面積')), area_ping: nul(n('面積（坪）')), buyerUnitId: nul(s('戶別')), status: nul(s('報價系統狀態')),
    }, ['spotId']),
  },
  {
    id: 'sales.update_unit_marks', label: '修改戶別標籤與加註', requires: CONTROL,
    description: '戶別的文字標籤（最多 5 個，給的是修改後的完整清單，原有標籤顏色會保留）與加註說明（傳 null 清除）。備註留言請用 sales.update_unit 的 remark。',
    params: params({ unitId: s('戶別'), tags: nul(list('文字標籤')), annotation: nul(s('加註說明')) }, ['unitId']),
  },
  {
    id: 'sales.schedule_price', label: '新增排程調價', requires: CONTROL, risk: 'high', maxItems: 1,
    description: '指定時間（或立即）對某些狀態的戶別與車位調整表價／底價，執行後 LINE 通知指定同事。mode 為房屋調整方式，金額是「調整量」。車位為每個加固定金額。只改幾戶且不排時間用 sales.update_unit。逐戶填價與 Excel 排程請開銷控系統操作。',
    params: params({
      runAt: s('執行時間', { format: 'datetime' }), runNow: b('立即執行'),
      statuses: list('套用狀態'), buildings: list('限定棟別'), excludedUnitIds: list('排除戶別'),
      mode: s('調整方式', { enum: ['每坪加價', '每戶加價', '百分比'] }),
      listAmount: n('表價調整'), floorAmount: n('底價調整'),
      parking: list('車位加價', { type: 'object', properties: { type: s('車位形式'), list: n('表價加（萬）'), floor: n('底價加（萬）') }, required: ['type'] }),
      recipients: list('LINE 通知對象（姓名）'),
    }, ['statuses']),
  },
  {
    id: 'sales.manage_schedule', label: '處理排程', requires: CONTROL, risk: 'high', irreversible: true, maxItems: 10,
    description: '取消待執行的排程、立即執行待執行的排程，或還原已完成的排程。jobId 先用 sales_scheduled_updates 查。',
    params: params({ jobId: s('排程編號'), action: s('動作', { enum: ['取消', '立即執行', '還原'] }) }, ['jobId', 'action']),
  },
  {
    id: 'sales.price_catch_up', label: '退戶補調價', requires: CONTROL, risk: 'high', irreversible: true, maxItems: 1,
    description: '替退戶戶別與釋出車位補調價。預設補上成交期間錯過的排程調價；也可手動輸入調整金額（manual*＝房屋、parking*＝車位每個加固定金額），skipScheduled 只套手動金額。紀錄編號先用 sales_cancelled_records 查。',
    params: params({ cancelledDocId: s('紀錄編號'), jobIds: list('只補這些排程編號'), skipScheduled: b('不套排程調價'), manualMode: s('房屋調整方式', { enum: ['每坪加價', '每戶加價', '百分比'] }), manualList: n('房屋表價調整'), manualFloor: n('房屋底價調整'), parkingList: n('車位表價加（萬）'), parkingFloor: n('車位底價加（萬）') }, ['cancelledDocId']),
  },
  {
    id: 'sales.update_quote_approval', label: '修改報價核准設定', requires: QUOTE_SETTINGS, maxItems: 1,
    description: '報價低於底價時的授權額度（萬）與核准主管。approverKeys 是修改後的完整名單（帳號代碼，用 sales_quote_settings 查），空陣列＝全部有銷控權限者。',
    params: params({ tolerance: n('授權額度（萬）', { minimum: 0 }), approverKeys: list('核准主管') }),
  },
  {
    id: 'sales.update_quote_remark', label: '修改報價備註', requires: QUOTE_SETTINGS, maxItems: 1,
    description: '報價單下方的建案備註（整段取代，純文字）。先用 sales_quote_settings 看現有內容；傳空字串清除。',
    params: params({ content: s('報價備註') }, ['content']),
  },
  {
    id: 'sales.schedule_manual_price', label: '逐戶填價排程', requires: CONTROL, risk: 'high', maxItems: 500,
    description: '每戶／每車位直接填新價格（非調整量），指定時間或立即生效。一筆是一戶（unitId）或一個車位（spotId）；房屋價不含露臺。可用 fromDataset 從附件 Excel 對應欄位。runAt／runNow／recipients 給第一筆即可（fromDataset 用 constantsJson）。',
    params: params({ unitId: s('戶別'), spotId: s('車位編號'), list: n('表價（萬）'), floor: n('底價（萬）'), runAt: s('執行時間', { format: 'datetime' }), runNow: b('立即執行'), recipients: list('LINE 通知對象（姓名）') }),
  },
  {
    id: 'sales.update_unit_images', label: '戶別圖片', requires: CONTROL, maxItems: 1000,
    description: '上傳對話附件圖片並套到戶別（images 放附件編號，同一張可給多戶），或把圖庫既有圖片加入（addNames）／移出（removeNames）。圖片名稱用 sales_images 查。',
    params: params({ unitId: s('戶別'), images: list('要上傳的附件', { type: 'string', format: 'attachment' }), imageName: s('上傳圖片命名'), addNames: list('加入的圖庫圖片'), removeNames: list('移出的圖片') }, ['unitId']),
  },
  {
    id: 'sales.replace_unit_image', label: '更換戶別圖片', requires: CONTROL, maxItems: 1,
    description: '用附件圖片換掉圖庫中的一張圖。多戶共用時：給 unitId 只換該戶（另存新圖），不給則全部一起換（無法復原）。共用時先問使用者範圍。',
    params: params({ imageName: s('要更換的圖片名稱'), file: file('新圖片'), unitId: s('只換這一戶') }, ['imageName', 'file']),
  },
  {
    id: 'sales.save_quote_plan', label: '報價方案', requires: QUOTE_SETTINGS, maxItems: 1,
    description: '新增或修改報價方案：planName＝要修改的方案（新增不給）。disable=true 立即停用（結束時間設為現在）、remove=true 刪除。時間格式 YYYY-MM-DD HH:mm。現有方案與期款範本名稱用 sales_quote_settings 查。',
    params: params({ planName: s('要修改的方案'), name: s('方案名稱'), templates: list('付款方式（期款範本名稱）'), perTsubo: nul(n('每坪加減（萬）')), directAmount: nul(n('直接加減（萬）')), totalPrice: nul(n('輸入總價（萬）')), activeFrom: nul(s('啟用時間')), activeUntil: nul(s('結束時間')), note: nul(s('文字內容')), disable: b('停用'), remove: b('刪除方案') }),
  },
  {
    id: 'sales.notify_quote_approval', label: '送主管確認報價', requires: QUOTE_OR_CONTROL, risk: 'high', irreversible: true, maxItems: 10,
    description: '報價低於底價時通知核准主管（LINE／Email）。quoteTotal＝含車位的報價總價（萬），不給用表價。未低於底價的戶別不會發送。',
    params: params({ unitId: s('戶別'), quoteTotal: n('報價總價（含車位，萬）'), parkingSpotIds: list('車位'), supervisorNames: list('通知主管姓名'), salesName: s('銷售姓名') }, ['unitId']),
  },
  {
    id: 'sales.save_service_project', label: '專案服務', requires: SUPER, projectScoped: false, maxItems: 1,
    description: '新增或修改專案服務（不需訂閱的客製服務）。修改時給 caseId（用 sales_quote_records 的 cases 查）。',
    params: params({ caseId: s('案件編號'), serviceName: s('服務名稱'), projectName: s('建案名稱'), billToName: s('公司名稱'), billToTaxId: s('統編'), contactName: s('聯絡人'), contactPhone: s('電話'), contactEmail: s('Email'), remarks: s('備註') }),
  },
  {
    id: 'sales.save_case_quote', label: '專案服務報價單', requires: SUPER, projectScoped: false, maxItems: 1,
    description: '新增或修改專案服務某一輪的報價單（caseId 與輪次用 sales_quote_records 查；不給輪次＝最新一輪）。items 是完整品項清單。訂閱的報價單用 admin.save_subscription_quote。付款條件、圖片、PDF 匯出請到訂閱管理。',
    params: params({ caseId: s('案件編號'), cycleNo: { type: 'integer', title: '輪次' }, title: s('標題', { enum: ['報價單', '請款單'] }), no: s('編號'), date: s('日期', { format: 'date' }), validDays: n('有效天數'), billToName: s('公司名稱'), billToTaxId: s('統編'), contactName: s('聯絡人'), phone: s('電話'), items: list('品項', { type: 'object', properties: { name: { type: 'string', title: '名稱' }, desc: { type: 'string', title: '說明' }, amount: { type: 'number', title: '金額' } }, required: ['name'] }), discountedTotal: n('優惠總價'), notes: s('備註說明') }, ['caseId']),
  },
  {
    id: 'sales.duplicate_drawing', label: '複製銷售圖面', requires: CONTROL, maxItems: 20,
    description: '複製銷售圖面。drawingId 用 sales_drawings 查。',
    params: params({ drawingId: s('圖面編號'), name: s('新名稱') }, ['drawingId']),
  },
  {
    id: 'sales.delete_drawing', label: '刪除銷售圖面', requires: CONTROL, risk: 'high', irreversible: true, maxItems: 20,
    description: '刪除銷售圖面（含底圖檔案），無法復原。',
    params: params({ drawingId: s('圖面編號') }, ['drawingId']),
  },
  {
    id: 'sales.rename_drawing', label: '銷售圖面改名', requires: CONTROL,
    description: '修改銷售圖面名稱。drawingId 用 sales_drawings 查。新增與編輯圖面請開銷售圖面頁。',
    params: params({ drawingId: s('圖面編號'), name: s('名稱') }, ['drawingId', 'name']),
  },
];

module.exports = { operations };
