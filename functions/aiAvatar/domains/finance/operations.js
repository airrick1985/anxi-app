// 修改操作定義（預覽與儲存在 src/aiAvatar/operations/finance.js）
const { SALES, COMMISSION, COMMISSION_MANAGE, recallNeedsManage } = require('./common');
const { KNOWLEDGE } = require('./settings');

const str = (title, extra = {}) => ({ type: 'string', title, ...extra });
const num = (title, extra = {}) => ({ type: 'number', title, ...extra });
const int = (title, extra = {}) => ({ type: 'integer', title, ...extra });
const bool = (title, extra = {}) => ({ type: 'boolean', title, ...extra });
const list = (title, extra = {}) => ({ type: 'array', title, items: { type: 'string' }, ...extra });
const date = title => str(title, { description: 'YYYY-MM-DD' });
const obj = (properties, required = []) => ({ type: 'object', properties, required });

const UNIT = str('戶別');
const RECORD_ID = str('紀錄編號', { description: '用 finance_payment_records 查' });
const REASON = str('修改原因', { description: '修改或刪除「已繳」必填，使用者沒說就用 ask_user 問' });
const PLAN = str('請佣方案', { description: '方案 ID，預設 general；用 finance_commission_config what=plans 查' });
const SUBMISSION = str('類型', { enum: ['claim', 'bonus'], description: 'claim 請佣、bonus 獎金' });

const payment = (def) => ({ requires: SALES, ...def });
const RECORD_FIELDS = {
  period: str('期別'), note: str('備註'), expectedDate: date('預計日'), expectedAmount: int('預計金額(元)'),
  date: date('繳款日'), amount: int('實繳金額(元)'), interest: int('其中利息(元)'),
};

const operations = [
  // ── 繳款紀錄 ──
  payment({
    id: 'finance.add_payment', label: '新增繳款紀錄',
    description: '新增預計或已繳的繳款紀錄。預計填預計日或預計金額；已繳同時填繳款日與實繳金額。多戶同一天到期＝多筆 items。憑證檔案只能在畫面上傳。',
    params: obj({ file: { type: 'string', format: 'attachment', title: '繳款憑證' }, unitId: UNIT, ...RECORD_FIELDS }, ['unitId']),
  }),
  payment({
    id: 'finance.update_payment', label: '修改繳款紀錄',
    description: '修改一筆繳款紀錄的內容；只給要改的欄位。改預計為已繳請用 finance.mark_payment_paid。',
    params: obj({ file: { type: 'string', format: 'attachment', title: '繳款憑證' }, removeFile: { type: 'boolean', title: '移除憑證' }, unitId: UNIT, recordId: RECORD_ID, ...RECORD_FIELDS, reason: REASON }, ['unitId', 'recordId']),
  }),
  payment({
    id: 'finance.delete_payment', label: '刪除繳款紀錄', risk: 'high',
    description: '刪除繳款紀錄（憑證檔案移到垃圾桶，可復原）。',
    params: obj({ unitId: UNIT, recordId: RECORD_ID, reason: REASON }, ['unitId', 'recordId']),
  }),
  payment({
    id: 'finance.mark_payment_paid', label: '標記已繳',
    description: '把一筆預計繳款標記已繳。少繳時 splitBalance=true 會把差額另成一筆；notify=true 會用建案官方 LINE 通知客戶（預設不通知）。',
    params: obj({ file: { type: 'string', format: 'attachment', title: '繳款憑證' },
      unitId: UNIT, recordId: RECORD_ID, date: date('繳款日'), amount: int('實繳金額(元)', { description: '不填＝預計金額' }), interest: int('其中利息(元)'), note: str('備註'),
      splitBalance: bool('差額另成一筆'), balanceExpectedDate: date('差額預計日'), notify: bool('LINE 通知客戶'),
    }, ['unitId', 'recordId']),
  }),
  payment({
    id: 'finance.import_payments', label: '繳款紀錄批次匯入',
    description: '使用者上傳繳款 Excel／CSV 時用 fromDataset 匯入（比對規則同 Excel 上傳視窗）。action 可填 新增／修改／刪除，空白＝自動比對期別；key 是下載檔的紀錄識別欄；金額單位元。改到已繳要附 reason。',
    maxItems: 2000,
    params: obj({
      unitId: str('戶別'), action: str('動作'), period: str('期別'), note: str('備註'), expectedDate: date('預計日'), expectedAmount: num('預計金額(元)'),
      date: date('繳款日'), amount: num('實繳金額(元)'), interest: num('利息(元)'), key: str('紀錄識別'), reason: REASON,
    }, ['unitId']),
  }),
  payment({
    id: 'finance.undo_payment_import', label: '復原繳款批次匯入', description: '整批復原一次 Excel／AI 匯入；batchId 不填＝最近一次可復原的。',
    risk: 'high', irreversible: true, maxItems: 1,
    params: obj({ batchId: str('批次編號') }),
  }),
  payment({
    id: 'finance.send_reminder_test', label: '繳款提醒測試發送', description: '用 Email 與 LINE 發一則測試提醒給操作者本人。',
    risk: 'high', irreversible: true, maxItems: 1, params: obj({}),
  }),
  payment({
    id: 'finance.generate_payment_plan', label: '帶入期款分期',
    description: '替「還沒有任何繳款紀錄」的戶，依已存的合約期款或期款範本產生各期預計金額（與 Excel 下載前的試算相同）。不指定 templateName 時自動選。',
    params: obj({ unitId: UNIT, templateName: str('期款範本', { description: '範本名稱；「合約期款」代表已存的合約期款' }) }, ['unitId']),
  }),
  payment({
    id: 'finance.expand_company_loan', label: '公司借貸展開分期',
    description: '把公司借貸總額依方案換成各期預計繳款。有「公司借貸」預計紀錄時取代該筆。',
    params: obj({ unitId: UNIT, loanName: str('借貸方案', { description: '用 finance_payment_terms kind=loans 查' }), firstDate: date('第一期日期'), principal: int('借貸金額(元)', { description: '不填＝該戶公司借貸紀錄金額，或成交總價×成數' }) }, ['unitId', 'loanName', 'firstDate']),
  }),
  payment({
    id: 'finance.payoff_company_loan', label: '公司借貸提前還清', risk: 'high',
    description: '未繳的各期刪除，改記一筆提前還清的已繳紀錄。金額不填＝剩餘本金加最近一期利息。',
    params: obj({ unitId: UNIT, date: date('還清日'), principal: int('本金(元)'), interest: int('利息(元)'), note: str('備註'), reason: REASON }, ['unitId']),
  }),
  payment({
    id: 'finance.update_payment_reminder', label: '修改繳款提醒設定',
    description: '建案的繳款到期自動通知設定。啟用後系統會自動發 LINE／Email 給管理人員與銷售人員（不發給客戶）。',
    params: obj({ excludeManagers: list('不通知的管理人員（姓名）'), includeManagers: list('恢復通知的管理人員（姓名）'),
      enabled: bool('啟用'), offsetDays: { type: 'array', title: '到期前天數', items: { type: 'integer' } }, sendHour: int('發送時間(6-22 點)'),
      overdueEnabled: bool('逾期提醒'), overdueIntervalDays: int('逾期提醒間隔天數'),
      managerChannels: list('管理人員通知方式', { description: 'email、line' }), salespersonChannels: list('銷售人員通知方式', { description: 'email、line' }),
    }),
    maxItems: 1,
  }),

  // ── 付款條件 ──
  payment({
    id: 'finance.manage_payment_template', label: '修改期款範本',
    description: 'action：create 新增、update 修改、copy 複製、delete 刪除。範本 ID 用 finance_payment_terms 查。期款項目用 finance.edit_payment_item。',
    params: obj({
      action: str('動作', { enum: ['create', 'update', 'copy', 'delete'] }), templateId: str('範本ID'), templateName: str('範本名稱'), enabled: bool('啟用'),
      paymentCategory: str('期款類別', { description: '例如 一般期款、優付期款、配套期款' }), propertyType: str('物件類型', { description: '住家、店面或自訂' }),
      buyerTypes: list('買家類型', { description: '首購、非首購' }), minPrice: num('最低價(萬)'), maxPrice: num('最高價(萬)'), applyNote: str('套用說明'), loanName: str('附掛的公司借貸方案', { description: '空字串＝不附掛' }),
    }, ['action']),
    maxItems: 30,
  }),
  payment({
    id: 'finance.edit_payment_item', label: '修改期款項目',
    description: '新增、修改、刪除期款範本內的項目（含比例、公式、進位）。公式可用「總價」「配套金額」、其他項目名稱與四則運算；「尾款」類項目用公式吸收尾差。刪除母項會一併刪子項。',
    params: obj({
      templateId: str('範本ID'), action: str('動作', { enum: ['add', 'update', 'delete'] }), itemId: str('項目ID'), parentId: str('上層項目ID'), name: str('項目名稱'),
      conditionalValue: num('比例%'), formula: str('公式'), roundingMethod: str('進位方式', { enum: ['四捨五入', '無條件進位', '無條件捨去'] }), roundingValue: num('進位單位'),
    }, ['templateId', 'action']),
  }),
  payment({
    id: 'finance.manage_loan_template', label: '修改公司借貸方案',
    description: 'action：create、update、delete。刪除時附掛它的期款範本會解除附掛。',
    params: obj({
      action: str('動作', { enum: ['create', 'update', 'delete'] }), loanName: str('方案名稱'), newName: str('新名稱'), ratioPercent: num('成數%'), years: num('年限'), periods: int('期數'), annualRate: num('年利率%'),
      amortizationType: str('攤還方式', { enum: ['本金平均攤還', '本息平均攤還'] }), roundingMethod: str('進位方式', { enum: ['四捨五入', '無條件進位', '無條件捨去'] }), roundingValue: num('進位單位'), note: str('備註'),
    }, ['action', 'loanName']),
    maxItems: 10,
  }),

  // ── 銷控設定 ──
  payment({
    id: 'finance.update_project_settings', label: '修改建案設定', maxItems: 1,
    description: '銷控設定的「建案設定」「AI 助理」「AI 知識庫」分頁欄位；只給要改的。logo、房土比公式、報價顯示欄位請到畫面操作。',
    params: obj({
      activityMessageSlideId: str('活動訊息簡報ID'), contractTemplateUrl: str('合約書範本網址'), loanWarningText: str('貸款警語'), remitNoteText: str('匯款提醒'),
      addContractType: str('新增合約方式'), removeContractType: str('移除合約方式'), packageContractTypes: list('配套合約方式'),
      aiAllowWrite: bool('允許 AI 修改銷控'), aiAllowCancel: bool('允許 AI 建立退戶草案'), aiWriteRoles: list('可修改的角色'), aiDailyProposalLimit: int('每日草案上限'),
      aiProjectIntro: str('AI 建案介紹'), aiExtraRules: str('AI 補充規則'), aiTokenQuota: int('Token 額度上限'), resetAiTokenUsed: bool('已使用 Token 歸零'),
      ...Object.fromEntries(Object.entries(KNOWLEDGE).map(([k, label]) => [k, k === 'totalUnits' ? int(label) : str(label)])),
    }),
  }),
  payment({
    id: 'finance.manage_sales_status', label: '修改銷控狀態參數', risk: 'high',
    description: '銷控狀態的名稱、顏色、排序、確定度層級。action：create、update、delete。改名或刪除不會改到戶別上已存的狀態文字。',
    params: obj({
      action: str('動作', { enum: ['create', 'update', 'delete'] }), statusName: str('狀態名稱'), newName: str('新名稱'), colorCode: str('色碼', { description: '#RRGGBB' }), order: num('排序'),
      commitmentTier: str('確定度層級', { enum: ['auto', 'signed', 'booked', 'held', 'guest', 'released', 'available'] }),
    }, ['action', 'statusName']),
    maxItems: 20,
  }),
  payment({
    id: 'finance.manage_personnel', label: '修改銷售人員',
    description: '銷控設定的銷售人員名單。action：create(姓名、電話必填)、update、delete。電話不可改；保留款／稅金區段、團獎分組請到畫面設定。',
    params: obj({ bonusSegments: { type: 'array', title: '請佣扣款設定（各進退場段落，整組取代）', items: obj({ inDate: str('進場日'), outDate: str('結案日'), keepPct: num('保留款%'), taxPct: num('稅金%'), nhiPct: num('二代健保%'), teamGroupKeys: list('團獎案場（建案ID）'), remark: str('備註') }) }, action: str('動作', { enum: ['create', 'update', 'delete'] }), personId: str('人員ID', { description: '用 finance_personnel 查' }), name: str('姓名'), phone: str('電話'), email: str('Email'), positions: list('職務') }, ['action']),
  }),
];

const commission = [
  {
    id: 'finance.submit_commission', label: '送出請佣／獎金',
    description: '送出新的請佣單或獎金（等同工作台「確認送出」），或帶 recordId 拉回修改既有紀錄（取代原紀錄）。金額由系統依工作台邏輯計算，不要也不能填金額。同一次只能同一 type 與方案；期別與日期整批共用。比例沒指定＝剩餘比例。獎金的人員沒指定時照設定自動帶入。',
    requires: COMMISSION, validate: recallNeedsManage, risk: 'high', irreversible: true, maxItems: 100,
    params: obj({
      type: SUBMISSION, planId: PLAN, unitId: str('戶別'), recordId: str('拉回修改的紀錄ID'),
      period: { type: 'integer', title: '期別', minimum: 1 }, requestDate: str('請佣／獎金日期', { description: 'YYYY-MM-DD，預設今天' }),
      ratioPct: num('本次比例%'), commPct: num('佣金比例%'), keepPct: num('保留款%'), partyAFee: num('介紹費A(元)'), partyBFee: num('介紹費B(元)'), note: str('備註'),
      priceSource: str('價格來源'), manualFloor: num('手動房屋底價(萬)'),
      people: { type: 'array', title: '獎金人員', description: '指定某些類別的人員；沒列到的類別照預設', items: obj({ category: str('獎金類別（代號或名稱）'), name: str('姓名'), sharePct: num('分配%'), amount: num('指定金額(元)') }, ['category', 'name']) },
    }, ['type', 'unitId']),
  },
  {
    id: 'finance.submit_commission_refund', label: '送出退佣／退獎金',
    description: '送出退佣（type=claim）或退獎金（type=bonus）；帶 recordId 是拉回修改既有的退佣紀錄。金額由系統依原紀錄計算。sourceRecordIds 不填＝該戶全部可退回紀錄。',
    requires: COMMISSION, validate: recallNeedsManage, risk: 'high', irreversible: true, maxItems: 100,
    params: obj({
      type: SUBMISSION, planId: PLAN, unitId: str('戶別'), recordId: str('拉回修改的退佣紀錄ID'),
      sourceRecordIds: { type: 'array', title: '要退回的原紀錄ID', items: { type: 'string' } },
      period: { type: 'integer', title: '期別', minimum: 1 }, requestDate: str('日期', { description: 'YYYY-MM-DD' }),
      reason: str('原因'), note: str('備註'), refundRatioPct: num('退回比例%'), includeKeep: { type: 'boolean', title: '含保留款' },
      adjustments: { type: 'array', title: '逐人金額調整', description: '同退佣卡片：amount 是該人該類別要追回的金額（0～原數），remove=true 整個人不追回；沒列到的人照原數', items: obj({ name: str('人員姓名'), category: str('獎金類別'), amount: num('追回金額(元)'), remark: str('備註'), remove: bool('不追回') }, ['name']) },
    }, ['type', 'unitId']),
  },
  {
    id: 'finance.import_commission_history', label: '請佣歷史匯入',
    description: '匯入舊系統的請佣紀錄，每筆一列，使用者上傳 Excel 時用 fromDataset 對應欄位。比對與檢查同匯入畫面，金額由系統計算。獎金明細放在對應列的 bonuses；獎金在另一個工作表時用 fromDataset.nested（param=bonuses，join 期別與戶別，collect={param:"amounts",nameKey:"category",valueKey:"amount",columns:[各獎金類別欄]}）。匯入後可用 finance.undo_commission_import 撤銷。比例 ≤1 視為小數。',
    requires: COMMISSION_MANAGE, risk: 'high', irreversible: true, maxItems: 500,
    params: obj({
      planId: PLAN, replaceExisting: { type: 'boolean', title: '覆蓋同期既有紀錄（先整期作廢）' },
      period: { type: 'integer', title: '期別' }, unitId: str('戶別'), requestDate: str('請佣日期'), ratioPct: num('請佣比例'), commPct: num('佣金比例'), keepPct: num('保留款%'),
      partyAFee: num('介紹費A(元)'), partyBFee: num('介紹費B(元)'), contractType: str('合約方式'), priceSource: str('價格來源'),
      packagePrice: num('配套價格(萬)'), packageFloor: num('配套底價(萬)'), transactionTotal: num('成交總價(萬)'), dealTotal: num('請佣總價含車(萬)'),
      houseDeal: num('房屋成交價(萬)'), parkDeal: num('車位成交總價(萬)'), houseFloor: num('房屋底價(萬)'), parkFloor: num('車位底價(萬)'), totalFloor: num('總底價(萬)'), spread: num('溢差價(萬)'),
      buyerName: str('買方姓名'), contractDate: str('簽約日期'), depositDate: str('小訂日期'), parkingSpots: str('持有車位'), salesperson: str('銷售人員'), note: str('備註'),
      bonuses: { type: 'array', title: '獎金明細', items: obj({
        name: str('人員姓名'), phone: str('人員電話'), role: str('職務'), subtotal: num('獎金小計'), keep: num('保留款'), tax: num('稅金'), nhi: num('二代健保'), net: num('實發金額'), note: str('備註'), sourceProjectName: str('來源建案'),
        amounts: { type: 'array', title: '各類別金額', items: obj({ category: str('獎金類別'), amount: num('金額(元)') }, ['category', 'amount']) },
      }, ['name']) },
    }, ['period', 'unitId', 'ratioPct']),
  },
  {
    id: 'finance.manage_bonus_category', label: '修改獎金類別',
    description: '請佣獎金設定的獎金類別：新增、修改（比例、分配對象、職務、預設人員等）、刪除。',
    requires: COMMISSION, maxItems: 1,
    params: obj({
      action: str('動作', { enum: ['create', 'update', 'delete'] }), planId: PLAN, categoryKey: str('類別（代號或名稱）'), label: str('名稱'),
      mode: str('分配對象', { enum: ['individual', 'role', 'team', 'handover'] }), ratePct: num('比例%'), enabled: bool('啟用'), rolePositions: list('職務'),
      defaultPersonNames: list('預設人員姓名'), allocMode: str('分配方式', { enum: ['even', 'each'] }), sourceCatKey: str('提撥來源類別代號'), order: int('排序'),
    }, ['action']),
  },
  {
    id: 'finance.set_bonus_period_notes', label: '修改當期人員備註', description: '獎金表上某期某人的備註（工作台「當期彙總」）。append=true 加在原備註後。',
    requires: COMMISSION,
    params: obj({ period: int('期別'), person: str('姓名'), notes: list('備註'), append: bool('附加') }, ['period', 'person', 'notes']),
  },
  {
    id: 'finance.set_commission_sort', label: '獎金表排序', description: '獎金表人員欄順序（列出要排前面的姓名）與戶別排序方式。',
    requires: COMMISSION, maxItems: 1,
    params: obj({ personNames: list('人員順序'), unitSort: str('戶別排序', { enum: ['unit', 'contractDate'] }) }),
  },
  {
    id: 'finance.reorder_personnel', label: '銷售人員排序', description: '調整銷售人員顯示順序；列出要排前面的姓名，其餘維持原順序。',
    requires: SALES, maxItems: 1, params: obj({ names: list('人員順序') }, ['names']),
  },
  {
    id: 'finance.update_real_price_settings', label: '修改實價登錄預設值', description: '實價登錄的建案預設值（單一欄位一筆）。土地、車位清單用 finance.update_real_price_list。',
    requires: SALES, params: obj({ section: str('區塊', { enum: ['mainDefaults', 'buildDefaults', 'signDefaults'] }), key: str('欄位代號'), value: str('值') }, ['section', 'key', 'value']),
  },
  {
    id: 'finance.sync_sheet', label: '同步到試算表', description: '把銷控資料（sales）或退戶資料（cancelled）整批同步到 Google 試算表並啟用即時同步。url、sheetName 不填沿用已設定的。',
    requires: SALES, risk: 'high', irreversible: true, maxItems: 2,
    params: obj({ kind: str('資料', { enum: ['sales', 'cancelled'] }), url: str('試算表網址'), sheetName: str('工作表名稱') }, ['kind']),
  },
  {
    id: 'finance.manage_contract_doc_template', label: '管理合約製作資料範本', description: '全域合約製作資料範本：建立（預設內容）、複製、改名稱描述、刪除。範本內容請開頁面編輯。',
    requires: { ...SALES, roles: ['超級管理員', '系統管理員'] }, projectScoped: false,
    params: obj({ action: str('動作', { enum: ['create', 'copy', 'rename', 'delete'] }), templateId: str('範本ID或名稱'), name: str('名稱'), description: str('描述') }, ['action']),
  },
  // ── 公式、logo、套印範本、實價登錄清單、官方 LINE ──
  payment({
    id: 'finance.update_price_formula', label: '修改房土比公式', maxItems: 1,
    description: '銷控設定的房屋／土地價款公式。公式用文字寫，可用：成交總價、車位總價、房屋價款比例、土地價款比例、房屋價款、土地價款、數字、+ - × ÷ ( )；比例是百分數要自己除以 100。只給要改的；reset=true 恢復系統預設。unitId 可另外附一戶的試算。',
    params: obj({
      houseFormula: str('房屋價款公式'), landFormula: str('土地價款公式'),
      houseRounding: str('房屋進位', { enum: ['round', 'ceil', 'floor'], description: 'round 四捨五入、ceil 進位、floor 捨去' }), houseDecimals: int('房屋小數位', { minimum: 0, maximum: 3 }),
      landRounding: str('土地進位', { enum: ['round', 'ceil', 'floor'] }), landDecimals: int('土地小數位', { minimum: 0, maximum: 3 }),
      reset: bool('恢復預設'), unitId: str('試算戶別'),
    }),
  }),
  payment({
    id: 'finance.update_payment_logo', label: '上傳或移除付款表 logo', maxItems: 1,
    description: '付款表用的建案 logo。使用者上傳圖片後帶 file；remove=true 移除。',
    params: obj({ file: { type: 'string', format: 'attachment', title: 'logo 圖片' }, remove: bool('移除') }),
  }),
  payment({
    id: 'finance.manage_contract_print_template', label: '合約套印範本改名／刪除／換 PDF', maxItems: 20,
    description: '合約套印範本：rename 改名、delete 刪除、replace_pdf 換空白合約 PDF（欄位沿用原頁碼座標）。欄位位置的設計要開合約套印畫面。',
    params: obj({
      action: str('動作', { enum: ['rename', 'delete', 'replace_pdf'] }), templateId: str('範本ID或名稱'), name: str('新名稱'),
      file: { type: 'string', format: 'attachment', title: '新的 PDF' },
    }, ['action', 'templateId']),
  }),
  payment({
    id: 'finance.update_real_price_list', label: '修改實價登錄土地／車位清單', maxItems: 100,
    description: '實價登錄建案預設的土地、車位清單。update／delete 用 index（第幾筆，從 1 起）；values 是要填的欄位。土地用名稱欄即可（land_x45c 縣市、land_x46c 鄉鎮、land_x48c 段小段、land_no 地號、land_area、land_rightc、land_rightDeno、land_rightNume、land_usec、land_useText）；車位用 car_typec、car_floorc、car_price、car_area、car_typeText。代碼欄由系統帶入。',
    params: obj({
      list: str('清單', { enum: ['land', 'car'] }), action: str('動作', { enum: ['add', 'update', 'delete'] }), index: int('第幾筆', { minimum: 1 }),
      values: { type: 'array', title: '欄位值', items: obj({ key: str('欄位'), value: str('值') }, ['key', 'value']) },
    }, ['list', 'action']),
  }),
  payment({
    id: 'finance.remove_official_line', label: '移除建案官方 LINE', risk: 'high', irreversible: true, maxItems: 1,
    description: '移除本建案連接的官方 LINE 帳號，已綁定的客戶會失效。連接或更換帳號需要金鑰，請開銷控設定頁。',
    params: obj({}),
  }),
  {
    id: 'finance.edit_commission_record', label: '修改請佣紀錄', requires: COMMISSION_MANAGE,
    description: '歷期總覽的單欄修改，後端重算並留稽核。獎金紀錄只能改 日期、備註、比例。改佣金比例或價格會重算並覆蓋手動調整過的金額。退佣紀錄改價格只改顯示值；退獎金紀錄只能改日期、備註。',
    params: obj({
      recordId: str('紀錄ID', { description: '用 finance_commission_records 查' }), type: SUBMISSION,
      field: str('欄位', { enum: ['requestDate', 'note', 'ratioPct', 'commPct', 'transactionTotal', 'houseDeal', 'houseFloor', 'parkDeal', 'parkFloor', 'dealAfter', 'realClaim', 'claimKeep', 'thisClaim'], description: 'requestDate 日期、note 備註、ratioPct 比例%、commPct 佣金比例%、transactionTotal 成交總價(萬)、houseDeal 房屋總價、houseFloor 房屋底價、parkDeal 車位總價、parkFloor 車位底價(萬)、dealAfter 折數後總價(萬)、realClaim 實際請領、claimKeep 保留款、thisClaim 本次請佣(元)' }),
      value: str('新值', { description: '日期用 yyyy/MM/dd' }),
    }, ['recordId', 'type', 'field', 'value']),
  },
  {
    id: 'finance.void_commission_record', label: '作廢請佣紀錄', requires: COMMISSION_MANAGE, risk: 'high', irreversible: true,
    description: '作廢一筆請佣或獎金紀錄：回溯該戶已請比例；獎金紀錄連動作廢人員明細。作廢退佣會恢復原紀錄。已退佣的原紀錄要先作廢退佣紀錄。',
    params: obj({ recordId: str('紀錄ID'), type: SUBMISSION, reason: str('作廢原因') }, ['recordId', 'type', 'reason']),
  },
  {
    id: 'finance.void_commission_period', label: '整期作廢', requires: COMMISSION_MANAGE, risk: 'high', irreversible: true, maxItems: 5,
    description: '作廢某方案某期的全部有效紀錄。該期有保留款發還登記時要先刪除。',
    params: obj({ period: int('期別'), type: SUBMISSION, planId: PLAN, reason: str('作廢原因') }, ['period', 'type', 'reason']),
  },
  {
    id: 'finance.purge_voided_commission', label: '清除已作廢紀錄', requires: COMMISSION_MANAGE, risk: 'high', irreversible: true, maxItems: 5,
    description: '實體刪除某期「已作廢」的紀錄，有效紀錄不受影響。',
    params: obj({ period: int('期別'), type: SUBMISSION, planId: PLAN }, ['period', 'type']),
  },
  {
    id: 'finance.undo_commission_import', label: '撤銷歷史匯入', requires: COMMISSION_MANAGE, risk: 'high', irreversible: true, maxItems: 1,
    description: '依匯入批次編號刪除那次歷史匯入的全部紀錄並回溯比例。批次編號在請佣紀錄的「匯入批次」。',
    params: obj({ importBatchId: str('匯入批次'), planId: PLAN }, ['importBatchId']),
  },
  {
    id: 'finance.manage_commission_plan', label: '修改請佣方案', requires: COMMISSION, maxItems: 1,
    description: 'action：create、rename、delete。內建方案（一般、配套）只能改名；已有紀錄的方案不能刪除。',
    params: obj({ action: str('動作', { enum: ['create', 'rename', 'delete'] }), planId: str('方案ID'), name: str('方案名稱'), priceBasis: str('價格來源', { enum: ['package', 'house'] }) }, ['action']),
  },
  {
    id: 'finance.update_commission_settings', label: '修改請佣獎金設定', requires: COMMISSION, maxItems: 20,
    description: '請佣獎金「設定」分頁：預設比例、標籤、備註文字、基準取法、各獎金類別的比例與啟停。只影響之後的新紀錄與匯出。人員名單與團獎分組請到畫面設定。',
    params: obj({
      planId: PLAN, defaultCommissionPct: num('預設佣金比例%'), preferredPaymentFactor: num('優付折數'), defaultKeepPct: num('預設保留款%'), defaultCashPct: num('現金票比例%'),
      partyALabel: str('甲方標籤'), partyBLabel: str('乙方標籤'), projectShortName: str('建案簡稱'), note1: str('備註一'), note2: str('備註二'),
      claimBasisMethod: str('請佣基準', { enum: ['lower', 'deal', 'floor'] }), bonusBasisMethod: str('獎金基準', { enum: ['lower', 'deal', 'floor'] }), partyBFeeTiming: str('介紹費B扣除時機', { enum: ['before', 'after'] }),
      categoryKey: str('獎金類別代號'), categoryRatePct: num('類別比例%'), categoryEnabled: bool('類別啟用'),
    }),
  },
  {
    id: 'finance.manage_retention_payout', label: '保留款發還登記', requires: COMMISSION,
    description: 'action：add 登記發還、delete 刪除發還紀錄。type=owner 業主請佣保留款、person 人員獎金保留款(要填人員識別)。',
    params: obj({ action: str('動作', { enum: ['add', 'delete'] }), planId: PLAN, payoutId: str('發還紀錄ID'), type: str('類型', { enum: ['owner', 'person'] }), personKey: str('人員識別'), periods: { type: 'array', title: '對應期別', items: { type: 'integer' } }, amount: int('發還金額(元)'), payoutDate: str('發還日期', { description: 'yyyy/MM/dd' }), note: str('備註') }, ['action']),
  },
];

module.exports = { operations: [...operations, ...commission] };
