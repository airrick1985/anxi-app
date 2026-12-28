// 後台管理的修改操作定義；預覽與儲存在 src/aiAvatar/operations/admin.js（沿用頁面的儲存函式）。
// validate 只做建立預覽卡前的早期檢查，執行端會以最新資料再檢查一次。

const { MANAGE, loadScope, loadUsers, editBlock, rolesOf } = require('./scope');
const { SUPER_ADMIN, SYSTEM_ADMIN } = require('../../access');
const { canManageAnnouncements } = require('./tools');

const USERS = { systems: [MANAGE] };
const USER_ADMINS = { systems: [MANAGE], check: access => access.isAdmin };
const USER_SUPER = { systems: [MANAGE], check: access => access.isSuperAdmin };
const SUPER = { roles: [SUPER_ADMIN] };

const s = (title, extra = {}) => ({ type: 'string', title, ...extra });
const n = (title, extra = {}) => ({ type: 'number', title, ...extra });
const b = title => ({ type: 'boolean', title });
const list = (title, items = { type: 'string' }) => ({ type: 'array', title, items });
const file = title => ({ type: 'string', format: 'attachment', title });
const files = title => list(title, { type: 'string', format: 'attachment' });
const date = (title, extra = {}) => s(title, { format: 'date', ...extra });
const pick = (title, values, extra = {}) => s(title, { enum: values, ...extra });
const object = (properties, required = [], extra = {}) => ({ type: 'object', properties, required, ...extra });

const phone = s('手機號碼', { description: '先用 admin_find_users 查出' });
const PROFILE = { name: s('姓名'), email: s('Email'), companyName: s('公司名稱'), companyTaxId: s('統一編號') };
const PERMISSIONS = list('系統權限', object({ project: s('建案', { description: '建案名稱或編號' }), systems: list('權限功能') }, ['project', 'systems']));
const FIELD_LABEL = { name: '姓名', email: 'Email', companyName: '公司名稱', companyTaxId: '統一編號' };

/** 逐筆檢查既有人員：存在、在管理範圍內 */
const checkUsers = extra => async (ctx, items) => {
  const scope = await loadScope(ctx);
  const { all, permissions } = await loadUsers(ctx, scope);
  const users = new Map(all.map(u => [u.key, u]));
  return items.map((item, index) => {
    const user = users.get(item.phone);
    const message = !user ? '找不到這位人員'
      : editBlock(ctx.access, scope, user, permissions.get(user.key)) || extra?.(ctx, scope, item, user);
    return message ? { index, message: `${user?.name || item.phone}：${message}` } : null;
  });
};

const checkGrant = (scope, projectValue, systems) => {
  const project = scope.findProject(projectValue);
  if (!project || !scope.manageProjects.includes(project)) return `沒有「${projectValue}」的人員管理權限`;
  const grantable = scope.grantableSystems(project);
  const denied = (systems || []).filter(x => !grantable.includes(x) || !scope.functions.some(f => f.name === x));
  return denied.length ? `不可授予或移除：${denied.join('、')}` : '';
};

const checkProfileFields = (scope, item, isNew) => {
  const denied = Object.keys(FIELD_LABEL).filter(k => item[k] !== undefined && !scope.canWrite(k, isNew));
  return denied.length ? `沒有修改${denied.map(k => FIELD_LABEL[k]).join('、')}的權限` : '';
};

module.exports = [
  {
    id: 'admin.create_user', label: '新增人員', risk: 'high', irreversible: true, projectScoped: false, requires: USERS, maxItems: 30,
    description: '建立新的登入帳號並指派系統權限（至少一項）。初始密碼由使用者在預覽卡上自行填寫，不可在對話中詢問或提供密碼。角色另用 admin.set_roles。',
    params: object({ phone: s('手機號碼', { description: '登入帳號' }), ...PROFILE, permissions: PERMISSIONS }, ['phone', 'name', 'permissions']),
    validate: async (ctx, items) => {
      const scope = await loadScope(ctx);
      return Promise.all(items.map(async (item, index) => {
        let message = '';
        if ((await ctx.db.collection('users').doc(item.phone).get()).exists) message = '此手機號碼已被註冊';
        else if (!scope.canWrite('password', true)) message = '沒有設定密碼的權限，無法新增人員';
        else if (!scope.canEditPermissions) message = '沒有指派系統權限的權限';
        else if (!item.permissions.some(p => p.systems.length)) message = '請至少指派一項系統權限';
        else message = checkProfileFields(scope, item, true) || item.permissions.map(p => checkGrant(scope, p.project, p.systems)).find(Boolean) || '';
        return message ? { index, message: `${item.name}：${message}` } : null;
      }));
    },
  },
  {
    id: 'admin.update_user', label: '修改人員資料', projectScoped: false, requires: USERS,
    description: '修改人員的姓名、Email、公司名稱、統一編號、是否允許重複登入（限超級管理員）。不能改手機號碼與密碼。',
    params: object({ phone, ...PROFILE, allowMultiLogin: b('允許重複登入') }, ['phone']),
    validate: checkUsers((ctx, scope, item) => (item.allowMultiLogin !== undefined && !ctx.access.isSuperAdmin ? '只有超級管理員可設定重複登入' : checkProfileFields(scope, item, false))),
  },
  {
    id: 'admin.set_permissions', label: '調整系統權限', risk: 'high', projectScoped: false, requires: USERS,
    description: '新增或移除人員在某建案的系統權限（批次授權＝多筆）。先用 admin_permission_options 查可授予的權限與名額。',
    params: object({ phone, project: s('建案', { description: '建案名稱或編號' }), add: list('新增權限'), remove: list('移除權限') }, ['phone', 'project']),
    validate: checkUsers((ctx, scope, item, user) => {
      if (user.key === ctx.access.userKey && !ctx.access.isSuperAdmin) return '不可調整自己的權限';
      if (!scope.canEditPermissions) return '沒有修改系統權限的權限';
      if (!item.add?.length && !item.remove?.length) return '沒有要調整的權限';
      return checkGrant(scope, item.project, [...(item.add || []), ...(item.remove || [])]);
    }),
  },
  {
    id: 'admin.set_account_status', label: '停用／啟用帳號', risk: 'high', projectScoped: false, requires: USER_ADMINS,
    description: '停用帳號（立即登出、LINE 通知失效，權限保留）或重新啟用。',
    params: object({ phone, status: s('帳號狀態', { enum: ['停用', '啟用'] }) }, ['phone', 'status']),
    validate: checkUsers((ctx, scope, item, user) => (user.key === ctx.access.userKey ? '不可停用自己的帳號' : user.isTrial ? '試用帳號由試用設定管理' : '')),
  },
  {
    id: 'admin.set_roles', label: '調整角色', risk: 'high', projectScoped: false, requires: USER_ADMINS,
    description: '新增或移除人員的角色。只能指派自己可指派的角色，不能改自己的角色。',
    params: object({ phone, add: list('新增角色'), remove: list('移除角色') }, ['phone']),
    validate: checkUsers((ctx, scope, item, user) => {
      if (user.key === ctx.access.userKey) return '不可變更自己的角色';
      const changed = [...(item.add || []).filter(r => !rolesOf(user).includes(r)), ...(item.remove || []).filter(r => rolesOf(user).includes(r))];
      const denied = changed.filter(r => !scope.assignableRoles.includes(r));
      return denied.length ? `不可指派或移除角色：${denied.join('、')}` : '';
    }),
  },
  {
    id: 'admin.unbind_line', label: '解除 LINE 綁定', risk: 'high', irreversible: true, projectScoped: false, requires: USER_SUPER,
    description: '解除人員的 LINE 綁定，之後需本人重新綁定。',
    params: object({ phone }, ['phone']),
    validate: checkUsers((ctx, scope, item, user) => (user.lineId || user.lineIdDisabled ? '' : '目前沒有綁定 LINE')),
  },
  {
    id: 'admin.send_user_email', label: '寄送通知信', risk: 'high', irreversible: true, projectScoped: false, requires: USER_ADMINS, maxItems: 50,
    description: '寄 Email 給人員。帳號開通通知會附登入帳號與初始密碼（系統自動帶入，不顯示）；一般通知需提供主旨與內容。',
    params: object({ phone, template: s('範本', { enum: ['帳號開通通知', '一般通知'] }), subject: s('主旨'), content: s('內容', { description: '一般通知的內文（純文字）' }) }, ['phone', 'template']),
    validate: checkUsers((ctx, scope, item, user) => (!user.email ? '沒有 Email' : item.template === '一般通知' && !item.content ? '請提供信件內容' : '')),
  },
  {
    id: 'admin.save_role', label: '儲存角色設定', risk: 'high', projectScoped: false, requires: USER_SUPER, maxItems: 10,
    description: '新增或修改角色的可指派角色與人員管理欄位權限（RU 可讀寫、R 唯讀、C 僅供建立、H 隱藏）。先用 admin_roles 查現況。',
    params: object({
      role: s('角色名稱'), grantableRoles: list('可指派角色'),
      fieldPermissions: object(Object.fromEntries(Object.entries({ phone: '手機欄位', name: '姓名欄位', email: 'Email欄位', password: '密碼欄位', companyName: '公司名稱欄位', companyTaxId: '統一編號欄位', roles: '角色指派欄位', permissions: '系統權限欄位' })
        .map(([k, title]) => [k, s(title, { enum: ['RU', 'R', 'C', 'H'] })])), [], { title: '欄位權限' }),
    }, ['role']),
  },
  {
    id: 'admin.delete_role', label: '刪除角色', risk: 'high', projectScoped: false, requires: USER_SUPER, maxItems: 10,
    description: '刪除角色設定（內建的超級管理員、系統管理員不可刪）。已指派給人員的角色名稱不會自動移除。',
    params: object({ role: s('角色名稱') }, ['role']),
    validate: async (ctx, items) => items.map((x, index) => ([SUPER_ADMIN, SYSTEM_ADMIN].includes(x.role) ? { index, message: '內建角色不可刪除' } : null)),
  },
  {
    id: 'admin.save_permission_item', label: '儲存權限功能', risk: 'high', projectScoped: false, requires: USER_SUPER, maxItems: 10,
    description: '新增權限功能，或修改既有權限功能的描述與各建案名額上限。既有功能的名稱與 ID 不可改。名額填 0 代表不限。',
    params: object({
      functionId: s('功能 ID'), name: s('顯示名稱', { description: '新增時必填' }), description: s('描述'), isCore: b('核心功能'),
      quotas: list('名額上限', object({ project: s('建案'), limit: n('人數', { minimum: 0 }) }, ['project', 'limit'])),
    }, ['functionId']),
  },
  {
    id: 'admin.create_subscription', label: '新增訂閱', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 10,
    description: '新增建案訂閱（每個系統功能一筆，建立第 1 輪流程，尚未啟用）。同建案同系統已有訂閱時不可重複新增，續約用 admin.subscription_cycle。',
    params: object({
      projectName: s('建案名稱'), projectId: s('建案 ID', { description: '半形英數；新建案可留空，啟用時再填' }),
      systems: list('系統功能', { type: 'string', enum: ['驗屋系統', '銷控系統', '預約驗屋系統', '客資系統'] }),
      billToName: s('買受人公司名稱'), billToTaxId: s('統一編號'), contactName: s('聯絡人'), contactPhone: s('聯絡人手機'), contactEmail: s('聯絡人 Email'),
      subscriptionType: s('訂閱類型', { description: '月繳、年繳、季繳、試用或自訂文字' }), remarks: s('備註'), iconFile: file('建案圖示'), attachmentFiles: files('附件'),
    }, ['projectName', 'systems']),
  },
  {
    id: 'admin.update_subscription', label: '修改訂閱資料', risk: 'high', projectScoped: false, requires: SUPER,
    description: '修改訂閱的建案名稱／ID、系統功能、買受人、聯絡人、類型、備註、圖示與附件，或新增／修改／刪除使用者名額。訂閱編號與名額序號用 admin_subscriptions 查。啟用、回簽、請款等流程用 admin.subscription_step。',
    params: object({
      subscriptionId: s('訂閱編號'), projectName: s('建案名稱'), projectId: s('建案 ID'), systemFunction: s('系統功能'), billToName: s('買受人公司名稱'), billToTaxId: s('統一編號'),
      contactName: s('聯絡人'), contactPhone: s('聯絡電話'), contactEmail: s('聯絡 Email'), subscriptionType: s('訂閱類型'), remarks: s('備註'),
      iconFile: file('建案圖示'), attachmentFiles: files('新增附件'), removeAttachments: list('移除附件（檔名）'),
      addUserTier: object({ count: n('人數', { minimum: 1 }), paymentAmount: n('金額', { minimum: 0 }), paymentDate: date('付款日'), startDate: date('開始日'), endDate: date('結束日') }, ['count', 'startDate', 'endDate'], { title: '新增使用者名額' }),
      editUserTier: object({ index: n('名額序號', { minimum: 1 }), count: n('人數', { minimum: 1 }), paymentAmount: n('金額', { minimum: 0 }), paymentDate: date('付款日'), startDate: date('開始日'), endDate: date('結束日') }, ['index'], { title: '修改使用者名額' }),
      removeUserTier: n('刪除名額序號', { minimum: 1 }),
    }, ['subscriptionId']),
  },
  {
    id: 'admin.subscription_step', label: '訂閱流程步驟', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 20,
    description: '推進、略過、編輯或撤銷訂閱流程的一個步驟：報價、回簽、啟用（需起訖日與人數）、開票、送件、兌現（收款）。款項步驟要給 installmentNo（期數）。先用 admin_subscriptions（detail=流程）查目前進度。啟用會寫入訂閱期間與人數並建立建案。',
    params: object({
      subscriptionId: s('訂閱編號'), step: pick('步驟', ['報價', '回簽', '啟用', '開票', '送件', '兌現']), action: pick('動作', ['完成', '略過', '編輯', '撤銷']),
      cycleNo: n('輪次', { description: '省略＝最新一輪' }), installmentNo: n('期數'), date: date('日期'), note: s('備註'), skipReason: s('略過原因'),
      startDate: date('啟用日'), endDate: date('停用日'), userCount: n('使用人數', { minimum: 1 }), projectId: s('建案 ID'),
      invoiceNo: s('發票號碼'), invoiceAmount: n('發票金額'), expectedPayDate: date('預計撥款日'),
      method: pick('收款方式', ['匯款', '支票', '現金']), chequeNo: s('支票號碼'), chequeDueDate: date('票期'), receivedAmount: n('實收金額'),
      attachmentFiles: files('附件'),
    }, ['subscriptionId', 'step', 'action']),
  },
  {
    id: 'admin.subscription_cycle', label: '訂閱輪次', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 20,
    description: '開新一輪（續約）、把待回簽的報價標記未成交、或復原未成交。',
    params: object({ subscriptionId: s('訂閱編號'), action: pick('動作', ['開新一輪', '標記未成交', '復原未成交']), cycleNo: n('輪次'), date: date('未成交日期'), reason: s('未成交原因') }, ['subscriptionId', 'action']),
  },
  {
    id: 'admin.save_installment', label: '儲存款項', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 24,
    description: '新增或修改一期款項（名稱、金額、預計請款日、備註）。不給 installmentNo 代表新增。',
    params: object({ subscriptionId: s('訂閱編號'), cycleNo: n('輪次'), installmentNo: n('期數'), label: s('名稱'), amount: n('金額', { minimum: 0 }), dueDate: date('預計請款日', { nullable: true }), note: s('備註') }, ['subscriptionId']),
  },
  {
    id: 'admin.delete_installment', label: '刪除款項', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 24,
    description: '刪除一期款項。',
    params: object({ subscriptionId: s('訂閱編號'), cycleNo: n('輪次'), installmentNo: n('期數') }, ['subscriptionId', 'installmentNo']),
  },
  {
    id: 'admin.save_subscription_quote', label: '儲存訂閱報價單', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 1,
    description: '建立或修改某訂閱某輪的報價單內容（項目、優惠價、付款條件、備註、買受人）；未給的欄位沿用現有報價或預設值。款項尚無進度時會依付款條件重新拆期。報價單 PDF 需到訂閱管理頁產生。',
    params: object({
      subscriptionId: s('訂閱編號'), cycleNo: n('輪次'), quoteNo: s('報價單編號', { description: '留空自動取號' }), title: pick('抬頭', ['報價單', '請款單']), date: date('報價日期'), validDays: n('有效天數', { minimum: 1 }), version: n('版次', { minimum: 1 }),
      items: list('項目', object({ name: s('品名'), desc: s('說明'), amount: n('金額') }, ['name', 'amount'])),
      discountedTotal: n('優惠價', { minimum: 0 }), notes: s('備註'), billToName: s('買受人公司名稱'), billToTaxId: s('統一編號'), billToContact: s('買受人聯絡人'), billToPhone: s('買受人電話'),
      plan: list('付款條件', object({ label: s('名稱'), mode: pick('計算方式', ['percent', 'fixed']), value: n('比例或金額'), base: pick('基準', ['signed', 'activated', 'firstAppointment', 'date']), offset: n('延後'), offsetUnit: pick('單位', ['day', 'month']), fixedDate: date('指定日期') }, ['mode', 'value', 'base'])),
    }, ['subscriptionId']),
  },
  {
    id: 'admin.add_subscription_followup', label: '新增訂閱跟進紀錄', projectScoped: false, requires: SUPER,
    description: '在訂閱上新增一筆跟進紀錄，可設定下次跟進日。',
    params: object({ subscriptionId: s('訂閱編號'), type: s('類型', { enum: ['電話', 'LINE', 'Email', '拜訪', '其他'] }), content: s('內容'), nextFollowUpDate: s('下次跟進日', { format: 'date' }), attachmentFiles: files('附件') }, ['subscriptionId', 'content']),
  },
  {
    id: 'admin.delete_subscription', label: '刪除訂閱', risk: 'high', irreversible: true, projectScoped: false, requires: SUPER, maxItems: 20,
    description: '永久刪除訂閱紀錄。',
    params: object({ subscriptionId: s('訂閱編號') }, ['subscriptionId']),
  },
  {
    id: 'admin.save_announcement', label: '發佈／修改公告', risk: 'high', requires: { roles: [SUPER_ADMIN, SYSTEM_ADMIN], systems: ['銷控系統'] }, maxItems: 10,
    description: '新增或修改銷控／報價系統公告；修改時填公告編號，只填要改的欄位。圖片用 addImages（對話上傳的圖片編號）、removeImages（圖片檔名）。',
    params: object({
      announcementId: s('公告編號'), title: s('標題'), content: s('內容'), level: s('重要程度', { enum: ['一般', '重要', '緊急'] }),
      targets: list('發佈位置', { type: 'string', enum: ['銷控系統', '報價系統'] }), pinned: b('置頂'), popup: b('彈出提醒'), active: b('啟用'),
      startAt: s('開始時間', { format: 'datetime', nullable: true }), endAt: s('結束時間', { format: 'datetime', nullable: true }),
      addImages: files('新增圖片'), removeImages: list('移除圖片（檔名）'),
    }),
    validate: async (ctx, items) => items.map((x, index) => (!canManageAnnouncements(ctx.access, ctx.projectId) ? { index, message: '沒有公告管理權限' }
      : !x.announcementId && !x.title ? { index, message: '新公告需要標題' } : null)),
  },
  {
    id: 'admin.delete_announcement', label: '刪除公告', risk: 'high', irreversible: true, requires: { roles: [SUPER_ADMIN, SYSTEM_ADMIN], systems: ['銷控系統'] }, maxItems: 20,
    description: '永久刪除公告與其圖片。只是要下架請用 admin.save_announcement 把啟用設為否。',
    params: object({ announcementId: s('公告編號') }, ['announcementId']),
  },
  {
    id: 'admin.update_trial_leads', label: '更新試用留資', projectScoped: false, requires: SUPER,
    description: '修改試用留資的狀態、標籤、基本資料，新增或刪除備註。',
    params: object({ leadId: s('編號'), status: pick('狀態', ['新留資', '已聯絡', '已訂閱', '已封存']), addTags: list('新增標籤'), removeTags: list('移除標籤'), note: s('新增備註'), removeNote: s('刪除備註（內容）'),
      name: s('姓名'), company: s('公司'), useType: pick('型態', ['個人使用', '公司使用']), phone: s('電話'), email: s('Email') }, ['leadId']),
  },
  {
    id: 'admin.update_prospects', label: '更新客戶開發名單', projectScoped: false, requires: SUPER,
    description: '修改客戶開發名單：狀態、追蹤日、標籤、優先度、負責人、基本資料、聯絡人、備忘、活動紀錄。',
    params: object({
      prospectId: s('編號'), status: pick('狀態', ['未聯絡', '已寄信', '已回覆', '洽談中', '已成交', '暫緩', '不聯絡']),
      followUpDate: s('追蹤日', { format: 'date', nullable: true }), addTags: list('新增標籤'), removeTags: list('移除標籤'), note: s('新增備註紀錄'),
      priority: pick('優先度', ['一般', '高', '最高']), owner: s('負責人', { description: '超級管理員姓名；「無」＝清除' }), memo: s('備忘'),
      name: s('名稱'), region: s('區域'), builder: s('建商'), agency: s('代銷'), saleStatus: s('銷售狀態'), phone: s('電話'), website: s('網站'), facebook: s('Facebook'), line: s('LINE'), siteAddress: s('基地地址'), receptionAddress: s('接待中心地址'),
      addContact: object({ name: s('姓名'), title: s('職稱'), email: s('Email'), phone: s('電話') }, [], { title: '新增聯絡人' }), removeContactEmail: s('移除聯絡人（Email）'),
      eventType: pick('活動類型', ['電話聯絡', 'LINE 聯絡', '會面', '對方回覆']), eventText: s('活動內容'), eventDate: date('活動日期'),
    }, ['prospectId']),
  },
  {
    id: 'admin.create_prospects', label: '新增開發名單', projectScoped: false, requires: SUPER, maxItems: 2000,
    description: '新增客戶開發名單。批次匯入時用 fromDataset（使用者上傳的 Excel）把欄位對應到參數；同類別同名稱視為同一筆，只補空白欄位，overwrite=true 才覆蓋。',
    params: object({
      category: pick('類別', ['建案', '建商', '代銷', '公會平台']), name: s('名稱'), email: s('Email'), region: s('區域'), builder: s('建商'), agency: s('代銷'), saleStatus: s('銷售狀態'),
      phone: s('電話'), website: s('網站'), facebook: s('Facebook'), line: s('LINE'), siteAddress: s('基地地址'), receptionAddress: s('接待中心地址'), note: s('說明'), overwrite: b('覆蓋既有欄位'),
    }, ['category', 'name']),
  },
  {
    id: 'admin.delete_prospects', label: '刪除開發名單', risk: 'high', irreversible: true, projectScoped: false, requires: SUPER, maxItems: 500,
    description: '永久刪除開發名單。',
    params: object({ prospectId: s('編號') }, ['prospectId']),
  },
  {
    id: 'admin.send_marketing_email', label: '寄送開發／行銷 Email', risk: 'high', irreversible: true, projectScoped: false, requires: SUPER, maxItems: 500,
    description: '寄 Email 給試用留資或客戶開發名單（寄到公司外部）。每筆一位收件對象，同一張卡共用同一份主旨與內容（取第一筆）。可用 templateName 套範本；變數：試用留資 {{姓名}} {{公司}}，客戶開發 {{建案}} {{建商}} {{聯絡人}} {{公司}}。testOnly=true 只寄測試信給自己。',
    params: object({
      target: pick('名單', ['試用留資', '客戶開發']), recipientId: s('編號'), templateName: s('範本名稱'), subject: s('主旨'), content: s('內容', { description: '純文字' }),
      attachmentFiles: files('附件'), replyTo: s('回信地址'), tracking: b('追蹤開信'), testOnly: b('只寄測試信給自己'),
    }, ['target', 'recipientId']),
  },
  {
    id: 'admin.save_marketing_tag', label: '管理名單標籤', projectScoped: false, requires: SUPER, maxItems: 20,
    description: '新增、修改或刪除試用留資／客戶開發的標籤；改名與刪除會同步套用到所有名單。',
    params: object({ target: pick('名單', ['試用留資', '客戶開發']), action: pick('動作', ['新增', '修改', '刪除']), name: s('標籤名稱'), newName: s('新名稱'), color: pick('顏色', ['grey', 'blue', 'green', 'orange', 'red', 'purple', 'teal', 'pink', 'indigo', 'brown']) }, ['target', 'action', 'name']),
  },
  {
    id: 'admin.save_email_template', label: '儲存 Email 範本', projectScoped: false, requires: SUPER, maxItems: 10,
    description: '新增或修改行銷 Email 範本；不給 templateId 代表新增。',
    params: object({ target: pick('名單', ['試用留資', '客戶開發']), templateId: s('範本編號'), name: s('範本名稱'), subject: s('主旨'), content: s('內容', { description: '純文字' }), attachmentFiles: files('新增附件') }),
  },
  {
    id: 'admin.delete_email_template', label: '刪除 Email 範本', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 10,
    description: '刪除行銷 Email 範本。',
    params: object({ templateId: s('範本編號') }, ['templateId']),
  },
  {
    id: 'admin.save_trial_settings', label: '試用沙盒設定', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 1,
    description: '修改試用沙盒設定。試用帳號密碼需到頁面設定。',
    params: object({ enabled: b('開放試用'), accountKey: s('試用帳號'), projectIds: list('沙盒建案 ID'), projectNames: list('沙盒建案名稱'), sandboxCollections: list('沙盒集合'), blockOutbound: b('封鎖對外發送'), resetEnabled: b('每日重置'), resetHour: n('重置時間（時）', { minimum: 0, maximum: 23 }) }),
  },
  {
    id: 'admin.trial_sandbox', label: '試用沙盒快照／重置', risk: 'high', irreversible: true, projectScoped: false, requires: SUPER, maxItems: 1,
    description: '建立沙盒範本快照（覆蓋舊範本），或立即重置沙盒（DEMO 資料還原成範本）。',
    params: object({ action: pick('動作', ['建立快照', '立即重置']) }, ['action']),
  },
  {
    id: 'admin.save_prospect_settings', label: '客戶開發設定', projectScoped: false, requires: SUPER, maxItems: 1,
    description: '寄信後追蹤天數、預設回信地址、開信追蹤、同 Email 冷卻天數。',
    params: object({ followUpDaysAfterEmail: n('寄信後追蹤天數', { minimum: 1, maximum: 60 }), defaultReplyTo: s('預設回信地址'), trackingEnabled: b('開信追蹤'), emailCooldownDays: n('冷卻天數', { minimum: 0, maximum: 365 }) }),
  },
  {
    id: 'admin.prospect_harvest', irreversible: true, label: '網路蒐集名單', projectScoped: false, requires: SUPER, maxItems: 1,
    description: '啟動或取消網路蒐集開發名單的背景工作。搜尋金鑰需到頁面設定。',
    params: object({ action: pick('動作', ['開始', '取消']), cities: list('縣市'), categories: list('類別', { type: 'string', enum: ['建案', '建商', '代銷'] }), since: date('建案備查起日'), enrich: b('補 Email') }, ['action']),
  },
  {
    id: 'admin.run_backup', label: '執行備份', irreversible: true, projectScoped: false, requires: SUPER, maxItems: 5,
    description: '立即執行既有的備份任務，產生一份備份檔。',
    params: object({ jobId: s('任務編號') }, ['jobId']),
  },
  {
    id: 'admin.delete_backup_file', label: '刪除備份檔', risk: 'high', irreversible: true, projectScoped: false, requires: SUPER, maxItems: 20,
    description: '永久刪除備份檔案。',
    params: object({ path: s('檔案路徑', { description: '用 admin_backups 查，以 backups/ 開頭' }) }, ['path']),
    validate: async (ctx, items) => items.map((x, index) => (x.path.startsWith('backups/') ? null : { index, message: '只能刪除 backups/ 內的檔案' })),
  },
  {
    id: 'admin.rename_role', label: '角色改名', risk: 'high', projectScoped: false, requires: USER_SUPER, maxItems: 5,
    description: '修改角色名稱（內建角色不可改）。已指派該角色的人員不會自動換成新名稱，需另用 admin.set_roles。',
    params: object({ role: s('角色名稱'), newName: s('新名稱') }, ['role', 'newName']),
  },
  {
    id: 'admin.set_password', label: '修改人員密碼', risk: 'high', irreversible: true, projectScoped: false, requires: USERS, maxItems: 20,
    description: '重設既有人員的登入密碼。新密碼由使用者在預覽卡上自行輸入，不可在對話中詢問或提供。',
    params: object({ phone }, ['phone']),
    validate: checkUsers((ctx, scope) => (scope.canWrite('password') ? '' : '沒有修改密碼的權限')),
  },
  {
    id: 'admin.save_backup_job', label: '儲存資料庫任務', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 10,
    description: '新增或修改資料庫備份／刪除任務；不給 jobId 代表新增。「刪除」任務執行時會永久刪除符合條件的資料。',
    params: object({ jobId: s('任務編號'), jobName: s('任務名稱'), jobType: pick('任務類型', ['備份', '刪除']), targetCollection: s('目標集合'), projectId: s('篩選建案 ID'), scheduleType: pick('排程', ['僅手動', '每日', '每週']), scheduleTime: s('執行時間（HH:mm）'), status: pick('任務狀態', ['啟用中', '已停用']) }),
  },
  {
    id: 'admin.delete_backup_job', label: '刪除資料庫任務', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 10,
    description: '刪除任務設定（不影響已產生的備份檔）。',
    params: object({ jobId: s('任務編號') }, ['jobId']),
  },
  {
    id: 'admin.run_delete_job', label: '執行刪除任務', risk: 'high', irreversible: true, projectScoped: false, requires: SUPER, maxItems: 3,
    description: '執行「刪除」類資料庫任務：永久刪除符合條件的文件，預覽卡會先顯示筆數。',
    params: object({ jobId: s('任務編號') }, ['jobId']),
  },
  {
    id: 'admin.fix_report_upload', label: '修復報告上傳狀態', irreversible: true, projectScoped: false, requires: { roles: [SUPER_ADMIN, SYSTEM_ADMIN] }, maxItems: 200,
    description: '把「已完成且有報告、但未標記已上傳」的驗屋預約標記為已上傳。先用 admin_report_upload_check 查。',
    params: object({ appointmentId: s('預約編號') }, ['appointmentId']),
  },
  {
    id: 'admin.save_line_ai_global', label: 'LINE AI 一般設定', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 1,
    description: '修改 LINE AI 助理一般設定。先用 admin_line_ai_settings 查現況。',
    params: object({ appUrl: s('系統網址'), liffId: s('LIFF ID'), liffChannelId: s('LIFF Channel ID'), notifyChannelId: s('通知用官方帳號 ID'), notifyDelayMinutes: n('通知延遲（分）'), claimerKeys: list('可認領人員手機'), retentionMonths: n('保存月數'), summaryEvery: n('每幾則摘要'), historyMessages: n('帶入歷史則數'), perUserPerMinute: n('每人每分鐘上限') }),
  },
  {
    id: 'admin.save_line_ai_channel', label: 'LINE 官方帳號設定', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 10,
    description: '修改既有 LINE 官方帳號的名稱、預設 Agent、加入訊息、啟用。新增帳號與 Token／Secret 需到頁面輸入。',
    params: object({ channelId: s('帳號 ID'), name: s('名稱'), defaultAgentName: s('預設 Agent 名稱'), joinMessage: s('加入訊息'), enabled: b('啟用') }, ['channelId']),
  },
  {
    id: 'admin.delete_line_ai_channel', label: '刪除 LINE 官方帳號', risk: 'high', irreversible: true, projectScoped: false, requires: SUPER, maxItems: 5,
    description: '刪除官方帳號登記：對話紀錄保留，但不再接收新訊息。',
    params: object({ channelId: s('帳號 ID') }, ['channelId']),
  },
  {
    id: 'admin.set_line_ai_webhook', label: '設定 LINE Webhook', risk: 'high', irreversible: true, projectScoped: false, requires: SUPER, maxItems: 5,
    description: '把官方帳號的 Webhook 指到本系統並測試。',
    params: object({ channelId: s('帳號 ID') }, ['channelId']),
  },
  {
    id: 'admin.save_line_ai_agent', label: '儲存 LINE AI Agent', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 10,
    description: '新增或修改 Agent；不給 agentId 代表新增。apiKeyLabel 只能選已登記的 API Key 名稱（不處理金鑰內容）。',
    params: object({ agentId: s('Agent ID'), name: s('名稱'), enabled: b('啟用'), provider: s('供應商'), model: s('模型'), apiKeyLabel: s('API Key 名稱'), temperature: n('溫度'), maxOutputTokens: n('回覆上限'), thinking: pick('思考程度', ['off', 'low', 'medium', 'high']), instructions: s('指示'), styleNames: list('可用風格'), defaultStyleName: s('預設風格'), sendMode: pick('送出方式', ['manual', 'bot', 'both']), notifyEnabled: b('通知'), useCustomerData: b('使用客戶資料'), allowUserSources: b('允許個人來源'), pricePer1MInput: n('輸入單價'), pricePer1MOutput: n('輸出單價') }),
  },
  {
    id: 'admin.delete_line_ai_agent', label: '刪除 LINE AI Agent', risk: 'high', irreversible: true, projectScoped: false, requires: SUPER, maxItems: 10,
    description: '刪除 Agent；使用它的對話改用官方帳號的預設 Agent。',
    params: object({ agentId: s('Agent ID') }, ['agentId']),
  },
  {
    id: 'admin.save_line_ai_style', label: '儲存回覆風格', projectScoped: false, requires: SUPER, maxItems: 10,
    description: '新增或修改回覆風格；不給 styleId 代表新增。position 調整排序（1＝最前）。',
    params: object({ styleId: s('風格 ID'), name: s('名稱'), instruction: s('說明'), example: s('範例'), enabled: b('啟用'), position: n('排序位置', { minimum: 1 }) }),
  },
  {
    id: 'admin.delete_line_ai_style', irreversible: true, label: '刪除回覆風格', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 10,
    description: '刪除回覆風格。',
    params: object({ styleId: s('風格 ID') }, ['styleId']),
  },
  {
    id: 'admin.update_line_ai_conversation', label: '調整 LINE 對話設定', projectScoped: false, requires: SUPER, maxItems: 50,
    description: '指定對話使用的 Agent、可檢視人員與負責業務，或同步群組成員。',
    params: object({ conversationId: s('對話 ID'), agentName: s('Agent 名稱', { description: '「預設」＝用帳號預設' }), viewerKeys: list('可檢視人員手機'), assignedKey: s('負責業務手機'), syncMembers: b('同步成員') }, ['conversationId']),
  },
  {
    id: 'admin.save_line_ai_source', irreversible: true, label: 'LINE AI 共用資料來源', risk: 'high', projectScoped: false, requires: SUPER, maxItems: 10,
    description: '新增 Google Drive 共用來源、移除來源，或切換是否共用。Dropbox 金鑰與連結需到頁面設定。',
    params: object({ action: pick('動作', ['新增', '移除', '設為共用', '取消共用']), link: s('Drive 連結'), name: s('名稱'), sourceId: s('來源 ID') }, ['action']),
  },
];
