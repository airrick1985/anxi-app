// 後台管理查詢工具（只讀）。回傳內容一律再經框架清除密碼、金鑰、lineId。

const { MANAGE, rolesOf, isAdminUser, loadScope, loadUsers } = require('./scope');
const { SUPER_ADMIN, SYSTEM_ADMIN } = require('../../access');
const { formatDate } = require('../../core/sanitize');
const pipeline = require('../../../utils/subscriptionPipeline');

const RTDB_URL = 'https://apps-script-api-443402-default-rtdb.asia-southeast1.firebasedatabase.app';

const SUPER = { roles: [SUPER_ADMIN] };
const GOD = { roles: [SUPER_ADMIN, SYSTEM_ADMIN] };
const USERS = { systems: [MANAGE] };

const text = v => String(v ?? '').toLowerCase();
const hit = (keyword, ...values) => !keyword || values.some(v => text(v).includes(text(keyword)));
const docs = snap => snap.docs.map(d => ({ ...d.data(), id: d.id }));
const toDate = v => (v?.toDate ? v.toDate() : v ? new Date(v) : null);
const day = v => { const d = toDate(v); return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }) : ''; };
const str = (description, extra = {}) => ({ type: 'string', description, ...extra });
const params = properties => ({ type: 'object', properties });

/** 使用者上線狀態在 Realtime Database；讀不到就不顯示 */
async function readPresence(ctx) {
  try {
    if (ctx.readPresence) return await ctx.readPresence();
    if (!process.env.K_SERVICE) return null;
    const { getDatabaseWithUrl } = require('firebase-admin/database');
    return (await getDatabaseWithUrl(RTDB_URL).ref('status').get()).val() || {};
  } catch (e) {
    console.warn('[aiAvatar] 讀取上線狀態失敗', e.message);
    return null;
  }
}

/** 一般管理員只看自己管理的建案；管理員看 AI 範圍內全部建案 */
const permsInScope = (scope, perms) => scope.manageProjects
  .map(p => ({ project: p, systems: perms?.[p.projectId]?.systems || [] }))
  .filter(x => x.systems.length);

const findUsers = {
  name: 'admin_find_users',
  label: '查詢人員',
  description: '人員清單（姓名、手機、Email、公司、角色、帳號是否停用、LINE 是否綁定、所屬建案、最後上線）。可依關鍵字、公司、角色、建案、權限名稱、停用狀態、幾天沒上線篩選。要修改某人前先用這個確認手機號碼。',
  requires: USERS,
  projectScoped: false,
  parameters: params({
    keyword: str('姓名、手機、Email 或公司的部分文字'),
    company: str('公司名稱'),
    role: str('角色名稱'),
    project: str('建案名稱或編號'),
    system: str('擁有的權限功能名稱'),
    status: str('帳號狀態', { enum: ['啟用中', '已停用'] }),
    line: str('LINE 綁定', { enum: ['已綁定', '未綁定'] }),
    inactiveDays: { type: 'integer', description: '超過幾天沒有上線' },
  }),
  handler: async (ctx, a) => {
    const scope = await loadScope(ctx);
    const project = a.project ? scope.findProject(a.project) : null;
    if (a.project && !project) return { note: '沒有這個建案的權限' };
    if (a.role && !scope.god) return { note: '只有系統管理員以上可以依角色查詢' };
    const [{ users, permissions }, presence] = await Promise.all([loadUsers(ctx, scope), readPresence(ctx)]);
    if (a.inactiveDays && !presence) return { note: '目前讀不到上線紀錄' };
    const rows = [];
    for (const u of users) {
      const own = permsInScope(scope, permissions.get(u.key));
      const state = presence?.[u.key];
      const line = u.lineId ? '已綁定' : u.lineIdDisabled ? '暫停' : '未綁定';
      if (!hit(a.keyword, u.name, scope.canRead('phone') && u.key, scope.canRead('email') && u.email, scope.canRead('companyName') && u.companyName)) continue;
      if (a.company && !(scope.canRead('companyName') && hit(a.company, u.companyName))) continue;
      if (a.role && !rolesOf(u).includes(a.role)) continue;
      if (project && !own.some(x => x.project.projectId === project.projectId)) continue;
      if (a.system && !own.some(x => (!project || x.project.projectId === project.projectId) && x.systems.includes(a.system))) continue;
      if (a.status && (u.disabled === true) !== (a.status === '已停用')) continue;
      if (a.line && (line === '已綁定') !== (a.line === '已綁定')) continue;
      if (a.inactiveDays && (state?.isOnline || (state?.last_changed || 0) > Date.now() - a.inactiveDays * 86400000)) continue;
      const row = { 姓名: u.name || '' };
      if (scope.canRead('phone')) row.手機 = u.key;
      if (scope.canRead('email')) row.Email = u.email || '';
      if (scope.canRead('companyName')) row.公司 = u.companyName || '';
      if (scope.canRead('companyTaxId') && u.companyTaxId) row.統一編號 = String(u.companyTaxId);
      if (scope.god) row.角色 = rolesOf(u).join('、');
      row.帳號狀態 = u.disabled === true ? '已停用' : '啟用中';
      row.LINE = line;
      row.建案 = own.map(x => x.project.projectName).join('、');
      if (presence) row.最後上線 = state?.isOnline ? '上線中' : state?.last_changed ? formatDate(new Date(state.last_changed)) : '';
      rows.push(row);
    }
    rows.sort((x, y) => x.姓名.localeCompare(y.姓名, 'zh-Hant'));
    return { rows, title: '人員清單' };
  },
};

const userPermissions = {
  name: 'admin_user_permissions',
  label: '查詢系統權限',
  description: '查某人的完整系統權限，或某個權限功能有哪些人（每人每建案一列）。user 與 system 至少填一個，或指定 project 看該建案全部成員。',
  requires: USERS,
  projectScoped: false,
  parameters: params({ user: str('姓名或手機'), system: str('權限功能名稱，例如 銷控系統'), project: str('建案名稱或編號') }),
  handler: async (ctx, a) => {
    const scope = await loadScope(ctx);
    if (!scope.canRead('permissions')) return { note: '您沒有查看系統權限的權限' };
    const project = a.project ? scope.findProject(a.project) : null;
    if (a.project && !project) return { note: '沒有這個建案的權限' };
    if (!a.user && !a.system && !project) return { note: '請指定人員、權限功能或建案' };
    const { users, permissions } = await loadUsers(ctx, scope);
    const rows = [];
    for (const u of users) {
      if (!hit(a.user, u.name, scope.canRead('phone') ? u.key : '')) continue;
      for (const { project: p, systems } of permsInScope(scope, permissions.get(u.key))) {
        if (project && p.projectId !== project.projectId) continue;
        if (a.system && !systems.includes(a.system)) continue;
        rows.push({
          姓名: u.name || '', ...(scope.canRead('phone') ? { 手機: u.key } : {}), 帳號狀態: u.disabled === true ? '已停用' : '啟用中',
          建案: p.projectName, 建案編號: p.projectId, 權限: systems.join('、'),
        });
      }
    }
    return { rows, title: a.system ? `有「${a.system}」權限的人員` : '系統權限', note: '只包含您管理範圍內的建案' };
  },
};

const permissionOptions = {
  name: 'admin_permission_options',
  label: '查詢可授權項目',
  description: '可授權的權限功能（每建案每功能一列：能否授予、名額上限、已使用）、可指派的角色、本人可寫入的人員欄位。新增人員、改權限、改角色前使用。',
  requires: USERS,
  projectScoped: false,
  parameters: params({ project: str('建案名稱或編號'), system: str('權限功能名稱') }),
  handler: async (ctx, a) => {
    const scope = await loadScope(ctx);
    const project = a.project ? scope.findProject(a.project) : null;
    if (a.project && !project) return { note: '沒有這個建案的權限' };
    const { all, permissions } = await loadUsers(ctx, scope);
    const admins = new Set(all.filter(isAdminUser).map(u => u.key));
    const rows = [];
    for (const p of scope.manageProjects) {
      if (project && p.projectId !== project.projectId) continue;
      const grantable = new Set(scope.grantableSystems(p));
      for (const f of scope.functions) {
        if (a.system && f.name !== a.system) continue;
        const limit = Number(f.quotaPerProject?.[p.projectId]) || 0;
        const used = [...permissions].filter(([key, perms]) => !admins.has(key) && perms[p.projectId]?.systems?.includes(f.name)).length;
        rows.push({ 建案: p.projectName, 建案編號: p.projectId, 權限功能: f.name, 可授予: scope.canEditPermissions && grantable.has(f.name) ? '是' : '否', 名額上限: limit || '不限', 已使用: used, 說明: f.description || '' });
      }
    }
    const fields = Object.entries({ name: '姓名', email: 'Email', password: '密碼', companyName: '公司名稱', companyTaxId: '統一編號' });
    return {
      rows, title: '權限功能與名額',
      note: `可指派角色：${scope.assignableRoles.join('、') || '無'}；可修改欄位：${fields.filter(([k]) => scope.canWrite(k)).map(f => f[1]).join('、') || '無'}；名額不含系統管理員與超級管理員`,
    };
  },
};

const roleDefs = {
  name: 'admin_roles',
  label: '查詢角色設定',
  description: '角色清單：可指派的角色、人員管理欄位權限（RU 可讀寫、R 唯讀、C 僅供建立、H 隱藏）、人數。',
  requires: SUPER,
  projectScoped: false,
  parameters: params({}),
  handler: async ctx => {
    const [roles, users] = await Promise.all([ctx.db.collection('roles').get(), ctx.db.collection('users').get()]);
    const all = users.docs.map(d => d.data());
    const rows = docs(roles).map(r => {
      const f = r.fieldPermissions?.UserManagement || {};
      return {
        角色: r.name, 人數: all.filter(u => rolesOf(u).includes(r.name)).length, 可指派角色: (r.grantableRoles || []).join('、'),
        手機: f.phone || '', 姓名: f.name || '', Email: f.email || '', 密碼欄: f.password || '', 公司名稱: f.companyName || '', 統一編號: f.companyTaxId || '', 角色指派: f.roles || '', 系統權限: f.permissions || '',
      };
    });
    return { rows, title: '角色設定' };
  },
};

const subscriptionStatusOf = (sub, today) => {
  const start = day(sub.startDate);
  const end = day(sub.endDate);
  if (!start) return { status: '未啟用' };
  if (!end) return { status: '日期不完整' };
  const left = pipeline.diffDays(end, today);
  if (pipeline.diffDays(start, today) > 0) return { status: '尚未啟用', left };
  if (left < 0) return { status: '已到期', left };
  return { status: left <= 14 ? '即將到期' : '啟用中', left };
};

/** 流程步驟、款項期別、名額級距、附件：操作時用輪次／期別／名額序號指定 */
function subscriptionDetails(sub) {
  const base = { 訂閱編號: sub.id, 建案: sub.projectName || '', 系統功能: sub.systemFunction || '' };
  const stepRow = (cycleNo, installmentNo, key, step = {}) => ({
    ...base, 類別: '步驟', 輪次: cycleNo, 期別: installmentNo, 項目: pipeline.STEP_LABELS[key] || key,
    狀態: step.status === 'done' ? '已完成' : step.status === 'skipped' ? '已略過' : '未完成', 日期: step.date || '', 金額: step.invoiceAmount || step.receivedAmount || '',
    說明: [step.invoiceNo, step.skipReason, step.note].filter(Boolean).join('；'),
  });
  const rows = [];
  for (const cycle of pipeline.legacyToCycles({ ...sub, startDate: day(sub.startDate), endDate: day(sub.endDate) })) {
    if (cycle.lost) rows.push({ ...base, 類別: '未成交', 輪次: cycle.no, 狀態: '未成交', 日期: cycle.lost.date || '', 說明: cycle.lost.reason || '' });
    if (cycle.quote) rows.push({ ...base, 類別: '報價單', 輪次: cycle.no, 項目: cycle.quote.quoteNo || '', 日期: cycle.quote.date || '', 金額: cycle.quote.total ?? '', 說明: cycle.quote.title || '' });
    for (const key of pipeline.cycleStepKeys(cycle)) rows.push(stepRow(cycle.no, '', key, cycle.steps[key]));
    for (const inst of cycle.installments) {
      rows.push({ ...base, 類別: '款項', 輪次: cycle.no, 期別: inst.no, 項目: inst.label || '', 日期: inst.dueDate || '', 金額: inst.amount ?? '', 說明: inst.note || '' });
      for (const key of pipeline.INSTALLMENT_STEP_KEYS) rows.push(stepRow(cycle.no, inst.no, key, inst.steps[key]));
    }
  }
  (sub.userLimitTiers || []).forEach((t, i) => rows.push({ ...base, 類別: '名額', 期別: i + 1, 項目: `名額序號 ${i + 1}`, 日期: `${t.startDate || ''}~${t.endDate || ''}`, 說明: `${t.count} 人` }));
  for (const f of sub.attachments || []) rows.push({ ...base, 類別: '附件', 項目: f.name });
  return rows;
}

const subscriptions = {
  name: 'admin_subscriptions',
  label: '查詢訂閱',
  description: '訂閱管理資料：各建案各系統功能的訂閱狀態、起訖日、剩餘天數、使用者名額上限與目前使用人數、聯絡人、跟進進度、訂閱編號。detail 填「流程」改列各輪流程步驟、款項期別、報價單、名額序號、附件，推進流程或改款項前用這個確認輪次與期別。',
  requires: SUPER,
  projectScoped: false,
  parameters: params({
    project: str('建案名稱或編號'),
    system: str('系統功能名稱'),
    status: str('訂閱狀態', { enum: ['啟用中', '即將到期', '已到期', '尚未啟用', '未啟用'] }),
    expiringWithinDays: { type: 'integer', description: '幾天內到期（不含已到期）' },
    detail: str('改列明細', { enum: ['流程'] }),
  }),
  handler: async (ctx, a) => {
    const [subSnap, permSnap, userSnap] = await Promise.all(['subscriptions', 'userPermissions', 'users'].map(c => ctx.db.collection(c).get()));
    const admins = new Set(userSnap.docs.filter(d => isAdminUser(d.data())).map(d => d.id));
    const today = pipeline.taiwanToday();
    const rows = [];
    for (const sub of docs(subSnap)) {
      const { status, left } = subscriptionStatusOf(sub, today);
      if (!(hit(a.project, sub.projectName) || sub.projectId === a.project)) continue;
      if (!hit(a.system, sub.systemFunction)) continue;
      if (a.status && status !== a.status) continue;
      if (a.expiringWithinDays !== undefined && !(left >= 0 && left <= a.expiringWithinDays)) continue;
      if (a.detail) { rows.push(...subscriptionDetails(sub)); continue; }
      const limit = (sub.userLimitTiers || []).reduce((n, t) => n + (t.startDate && t.endDate && t.startDate <= today && today <= t.endDate ? Number(t.count) || 0 : 0), 0);
      const used = permSnap.docs.filter(d => !admins.has(d.id) && d.data().permissions?.[sub.projectId]?.systems?.includes(sub.systemFunction)).length;
      rows.push({
        訂閱編號: sub.id, 建案: sub.projectName || '', 建案編號: sub.projectId || '', 系統功能: sub.systemFunction || '', 狀態: status,
        啟用日: day(sub.startDate), 到期日: day(sub.endDate), 剩餘天數: left ?? '', 使用者上限: limit, 目前人數: used,
        訂閱類型: sub.subscriptionType || '', 聯絡人: sub.contactName || '', 聯絡電話: sub.contactPhone || '', 聯絡Email: sub.contactEmail || '',
        下次跟進: sub.nextFollowUpDate || '', 最近跟進: sub.lastFollowUpText || '', 備註: sub.remarks || '',
      });
    }
    if (a.detail) return { rows, title: '訂閱流程明細' };
    rows.sort((x, y) => String(x.到期日 || '9999').localeCompare(String(y.到期日 || '9999')));
    return { rows, title: '訂閱清單', note: '目前人數不含管理員帳號' };
  },
};

const mySubscription = {
  name: 'admin_subscription_status',
  label: '查詢訂閱狀態',
  description: '訂閱查詢頁的內容：本建案各系統功能的訂閱狀態與有效期間、聯絡人。',
  requires: { systems: ['訂閱查詢'] },
  parameters: params({}),
  handler: async ctx => {
    const snap = await ctx.db.collection('subscriptions').where('projectName', '==', ctx.projectName).get();
    const today = pipeline.taiwanToday();
    const rows = docs(snap).filter(s => s.startDate).map(s => ({
      系統功能: s.systemFunction || '', 狀態: subscriptionStatusOf(s, today).status.replace('即將到期', '啟用中'),
      啟用日: day(s.startDate), 到期日: day(s.endDate), 聯絡人: s.contactName || '', 聯絡電話: s.contactPhone || '',
    }));
    return { rows, title: '訂閱狀態' };
  },
};

const projects = {
  name: 'admin_projects',
  label: '查詢建案設定',
  description: '建案清單與基本設定：名稱、編號、預約項目、棟別、AI 額度與用量。銷控、驗屋等細部參數用各領域工具。',
  requires: GOD,
  projectScoped: true,
  parameters: params({}),
  handler: async ctx => {
    const snap = await ctx.db.collection('projects').doc(ctx.projectId).get();
    if (!snap.exists) return { rows: [] };
    const p = snap.data();
    return {
      title: '建案設定',
      rows: [{
        建案: p.name || ctx.projectName, 建案編號: ctx.projectId,
        預約項目: (p.bookingMenu || []).filter(i => !i.deleted).map(i => i.title).join('、'),
        圖示: p.iconUrl ? '已設定' : '未設定',
        AI額度: p.aiTokenQuota || 0, AI已用: p.aiTokenUsed || 0,
      }],
    };
  },
};

const sms = {
  name: 'admin_sms_reports',
  label: '查詢簡訊紀錄',
  description: '簡訊回報監控：最近 500 筆簡訊的時間、送達狀態、收件人、內容、客戶回覆、扣點。可依狀態、建案、姓名或手機篩選；用量用 analyze_data 加總點數。',
  requires: GOD,
  projectScoped: false,
  parameters: params({ keyword: str('姓名或手機'), project: str('建案名稱'), status: str('送達狀態', { enum: ['成功送達', '發送失敗', '客戶回覆', '處理中'] }) }),
  handler: async (ctx, a) => {
    const snap = await ctx.db.collection('sms_reports').orderBy('receivedAt', 'desc').limit(500).get();
    const names = [...ctx.access.projects.values()].map(p => p.projectName);
    const label = code => ({ 100: '成功送達', 999: '客戶回覆', 0: '處理中', 301: '額度不足' }[code] || `錯誤(${code})`);
    const kind = code => ({ 100: '成功送達', 999: '客戶回覆', 0: '處理中' }[code] || '發送失敗');
    const rows = docs(snap)
      // 系統管理員只看自己 AI 範圍內建案的簡訊
      .filter(r => ctx.access.isSuperAdmin || names.some(n => String(r.subject || '').includes(n)))
      .filter(r => hit(a.keyword, r.name, r.mobile) && (!a.project || String(r.subject || '').includes(a.project)) && (!a.status || kind(r.status) === a.status))
      .map(r => ({
        時間: formatDate(toDate(r.receivedAt)) || r.reportTime || '', 狀態: label(r.status), 姓名: r.name || '', 手機: r.mobile || '',
        主旨: r.subject || '', 發送內容: r.sentContent || '', 客戶回覆: r.replyMsg || '', 點數: Number(r.charge) || 0,
      }));
    return { rows, title: '簡訊紀錄', note: '只含最近 500 筆回報' };
  },
};

const announcementState = (a, now) => {
  if (a.active === false) return '停用';
  if (a.startAt && now < toDate(a.startAt)) return '排程中';
  if (a.endAt && now > toDate(a.endAt)) return '已過期';
  return '進行中';
};
/** 與銷控系統頁的公告管理權限一致 */
const canManageAnnouncements = (access, projectId) => access.isAdmin || access.hasSystem(projectId, '銷控系統');
const TARGETS = { sales: '銷控系統', quote: '報價系統' };

const announcements = {
  name: 'admin_announcements',
  label: '查詢系統公告',
  description: '銷控／報價系統公告：標題、重要程度、狀態、發佈位置、起訖時間、內容、公告編號。修改或刪除公告前先用這個取得編號。',
  requires: { roles: [SUPER_ADMIN, SYSTEM_ADMIN], systems: ['銷控系統', '報價系統'] },
  parameters: params({ keyword: str('標題或內容'), status: str('狀態', { enum: ['進行中', '排程中', '已過期', '停用'] }) }),
  handler: async (ctx, a) => {
    const snap = await ctx.db.collection('announcements').where('projectId', '==', ctx.projectId).get();
    const manage = canManageAnnouncements(ctx.access, ctx.projectId);
    const now = new Date();
    const rows = docs(snap)
      .map(x => ({ ...x, state: announcementState(x, now), targets: x.targets?.length ? x.targets : ['sales', 'quote'] }))
      .filter(x => manage || (x.state === '進行中' && x.targets.some(t => ctx.access.hasSystem(ctx.projectId, TARGETS[t]))))
      .filter(x => hit(a.keyword, x.title, x.contentText, x.content) && (!a.status || x.state === a.status))
      .map(x => ({
        公告編號: x.id, 標題: x.title || '', 重要程度: { info: '一般', important: '重要', urgent: '緊急' }[x.level] || '一般', 狀態: x.state,
        發佈位置: x.targets.map(t => TARGETS[t]).join('、'), 置頂: x.pinned ? '是' : '否', 彈出提醒: x.popup ? '是' : '否',
        開始: formatDate(toDate(x.startAt)) || '', 結束: formatDate(toDate(x.endAt)) || '',
        內容: x.contentText || x.content || '', 發佈人: x.authorName || '', 圖片數: (x.images || []).length,
      }));
    return { rows, title: '系統公告' };
  },
};

/** 兩個名單頁共用的標籤、範本、寄信紀錄分頁（範圍：trial／prospect） */
async function marketingRows(ctx, kind, scope, keyword) {
  if (kind === '標籤') {
    const snap = await ctx.db.collection('systemSettings').doc(scope === 'trial' ? 'trialLeadTags' : 'prospectTags').get();
    return { title: '標籤', rows: (snap.exists ? snap.data().tags || [] : []).map(t => ({ 名稱: t.name, 顏色: t.color || '' })) };
  }
  if (kind === '範本') {
    const snap = await ctx.db.collection('emailTemplates').get();
    const rows = docs(snap).filter(t => (t.scope || 'trial') === scope && hit(keyword, t.name, t.subject))
      .map(t => ({ 範本編號: t.id, 名稱: t.name || '', 主旨: t.subject || '', 附件: (t.attachments || []).map(f => f.name).join('、') }));
    return { title: '信件範本', rows };
  }
  const snap = await ctx.db.collection('emailCampaigns').get();
  const rows = docs(snap).filter(c => (c.target === 'prospects' ? 'prospect' : 'trial') === scope && hit(keyword, c.subject))
    .map(c => ({
      寄送時間: formatDate(toDate(c.createdAt)) || '', 主旨: c.subject || '', 收件數: (c.recipients || []).length,
      成功: (c.recipients || []).filter(r => r.status === 'sent').length, 失敗: (c.recipients || []).filter(r => r.status === 'failed').length,
    }))
    .sort((x, y) => y.寄送時間.localeCompare(x.寄送時間));
  return { title: '寄信紀錄', rows };
}

const trialLeads = {
  name: 'admin_trial_leads',
  label: '查詢試用留資',
  description: '試用留資名單：姓名、電話、Email、公司、狀態、標籤、登入次數、最後登入、備註、編號。kind 可改查標籤、信件範本、寄信紀錄、試用沙盒設定。',
  requires: SUPER,
  projectScoped: false,
  parameters: params({
    keyword: str('姓名、電話、Email 或公司'), status: str('狀態', { enum: ['新留資', '已聯絡', '已訂閱', '已封存'] }), tag: str('標籤'),
    kind: str('查詢內容（預設名單）', { enum: ['名單', '標籤', '範本', '寄信紀錄', '設定'] }),
  }),
  handler: async (ctx, a) => {
    if (a.kind === '設定') {
      const snap = await ctx.db.collection('systemSettings').doc('trial').get();
      const t = snap.exists ? snap.data() : {};
      const onOff = v => (v === false ? '關' : '開');
      return {
        title: '試用沙盒設定',
        rows: [{
          開放試用: onOff(t.enabled), 試用帳號: t.accountKey || 'TESTA', 沙盒建案ID: (t.projectIds || []).join('、'), 沙盒建案名稱: (t.projectNames || ['TESTA']).join('、'),
          封鎖對外發送: onOff(t.blockOutbound), 每日重置: onOff(t.resetEnabled), 重置時間: t.resetHour ?? 4, 沙盒集合: (t.sandboxCollections || []).join('、'),
        }],
      };
    }
    if (a.kind && a.kind !== '名單') return marketingRows(ctx, a.kind, 'trial', a.keyword);
    const snap = await ctx.db.collection('trialLeads').get();
    const label = { new: '新留資', contacted: '已聯絡', subscribed: '已訂閱', archived: '已封存' };
    const rows = docs(snap)
      .filter(l => hit(a.keyword, l.name, l.phone, l.email, l.company) && (!a.status || label[l.status || 'new'] === a.status) && (!a.tag || (l.tags || []).includes(a.tag)))
      .map(l => ({
        編號: l.id, 姓名: l.name || '', 電話: l.phone || '', Email: l.email || '', 公司: l.company || '', 狀態: label[l.status || 'new'] || l.status,
        標籤: (l.tags || []).join('、'), 登入次數: l.loginCount || 0, 最後登入: day(l.lastLoginAt), 申請日: day(l.createdAt),
        備註: (l.notes || []).map(n => n.text).join('；'),
      }))
      .sort((x, y) => y.申請日.localeCompare(x.申請日));
    return { rows, title: '試用留資' };
  },
};

const PROSPECT_STATUS = { new: '未聯絡', emailed: '已寄信', replied: '已回覆', negotiating: '洽談中', won: '已成交', paused: '暫緩', do_not_contact: '不聯絡' };

const prospects = {
  name: 'admin_prospects',
  label: '查詢客戶開發',
  description: '客戶開發名單（建案／公司）：名稱、地區、建設、代銷、電話、Email、狀態、追蹤日、負責人、標籤、編號。kind 可改查標籤、信件範本、寄信紀錄、開發設定、網路蒐集工作。',
  requires: SUPER,
  projectScoped: false,
  parameters: params({
    keyword: str('名稱、建設、代銷、公司或地區'),
    status: str('狀態', { enum: Object.values(PROSPECT_STATUS) }),
    tag: str('標籤'),
    dueOnly: { type: 'boolean', description: '只列追蹤日已到' },
    kind: str('查詢內容（預設名單）', { enum: ['名單', '標籤', '範本', '寄信紀錄', '設定', '蒐集工作'] }),
  }),
  handler: async (ctx, a) => {
    if (a.kind === '設定') {
      const snap = await ctx.db.collection('systemSettings').doc('prospecting').get();
      const p = snap.exists ? snap.data() : {};
      return { title: '客戶開發設定', rows: [{ 寄信後追蹤天數: p.followUpDaysAfterEmail ?? 7, 預設回信地址: p.defaultReplyTo || '', 開信追蹤: p.trackingEnabled === false ? '關' : '開', 冷卻天數: p.emailCooldownDays ?? 30 }] };
    }
    if (a.kind === '蒐集工作') {
      const snap = await ctx.db.collection('prospectHarvestJobs').get();
      const label = { queued: '排隊中', running: '執行中', done: '完成', failed: '失敗', canceled: '已取消', cancelled: '已取消' };
      const rows = docs(snap).map(j => ({ 建立時間: formatDate(toDate(j.createdAt)) || '', 狀態: label[j.status] || j.status || '', 縣市: (j.params?.cities || []).join('、'), 訊息: j.message || j.error || '' }))
        .sort((x, y) => y.建立時間.localeCompare(x.建立時間));
      return { title: '網路蒐集工作', rows };
    }
    if (a.kind && a.kind !== '名單') return marketingRows(ctx, a.kind, 'prospect', a.keyword);
    const snap = await ctx.db.collection('prospects').get();
    const today = pipeline.taiwanToday();
    const rows = docs(snap)
      .filter(p => hit(a.keyword, p.name, p.builder, p.agency, p.companyName, p.region) && (!a.status || PROSPECT_STATUS[p.status || 'new'] === a.status) && (!a.tag || (p.tags || []).includes(a.tag)))
      .filter(p => !a.dueOnly || (p.followUpAt && day(p.followUpAt) <= today && p.status !== 'do_not_contact'))
      .map(p => ({
        編號: p.id, 名稱: p.name || '', 類型: { project: '建案', builder: '建商', agency: '代銷', resource: '公會平台' }[p.category] || '建案', 地區: p.region || '', 建設: p.builder || '', 代銷: p.agency || '',
        電話: p.phone || '', Email: (p.contacts || []).map(c => c.email).filter(Boolean).join('、'), 狀態: PROSPECT_STATUS[p.status || 'new'] || p.status, 追蹤日: day(p.followUpAt), 負責人: p.ownerName || '',
        標籤: (p.tags || []).join('、'), 寄信次數: p.emailCount || 0, 備忘: p.memo || p.note || '',
      }));
    return { rows, title: '客戶開發名單' };
  },
};

const backups = {
  name: 'admin_backups',
  label: '查詢備份',
  description: '資料庫管理：備份任務清單與上次執行結果；指定 path（例如 backups/ 或 backups/集合名稱/日期/）可列出備份檔案。',
  requires: SUPER,
  projectScoped: false,
  parameters: params({ path: str('備份資料夾路徑，需以 backups/ 開頭') }),
  handler: async (ctx, a) => {
    if (a.path) {
      if (!a.path.startsWith('backups/')) return { note: '只能查 backups/ 資料夾' };
      const bucket = ctx.bucket || require('firebase-admin/storage').getStorage().bucket();
      const [files, , api] = await bucket.getFiles({ prefix: a.path, delimiter: '/' });
      const rows = [
        ...(api?.prefixes || []).map(p => ({ 類型: '資料夾', 路徑: p, 大小KB: '', 建立時間: '' })),
        ...files.filter(f => !f.name.endsWith('/')).map(f => ({ 類型: '檔案', 路徑: f.name, 大小KB: Math.round(Number(f.metadata.size) / 1024), 建立時間: formatDate(new Date(f.metadata.timeCreated)) })),
      ];
      return { rows, title: `備份檔案 ${a.path}` };
    }
    const snap = await ctx.db.collection('backupJobs').get();
    const rows = docs(snap).map(j => ({
      任務編號: j.id, 任務名稱: j.jobName || '', 類型: j.jobType === 'delete' ? '刪除' : '備份', 目標集合: j.targetCollection || '', 建案編號: j.filters?.projectId || '全部',
      上次執行: formatDate(toDate(j.lastRun?.timestamp)) || '', 結果: j.lastRun?.status === 'success' ? '成功' : j.lastRun?.status ? '失敗' : '', 筆數: j.lastRun?.docsAffected ?? '',
    }));
    return { rows, title: '備份任務' };
  },
};

const lineAi = {
  name: 'admin_line_ai_settings',
  label: '查詢 LINE AI 設定',
  description: 'LINE AI 助理後台設定：官方帳號、Agent、回覆風格、一般設定、共用資料來源與 API Key 名稱（不含任何金鑰）。kind 填「對話」列出對話與指派。修改前用這個取得編號。',
  requires: SUPER,
  projectScoped: false,
  parameters: params({ kind: str('查詢內容（預設設定）', { enum: ['設定', '對話'] }), keyword: str('名稱') }),
  handler: async (ctx, a) => {
    const [global, channels, agents, styles] = await Promise.all([
      ctx.db.collection('systemSettings').doc('lineAi').get(),
      ...['lineAiChannels', 'lineAiAgents', 'lineAiStyles'].map(c => ctx.db.collection(c).get()),
    ]);
    const agentName = new Map(agents.docs.map(d => [d.id, d.data().name]));
    if (a.kind === '對話') {
      const snap = await ctx.db.collection('lineAiConversations').limit(1000).get();
      const rows = docs(snap)
        .map(c => ({
          編號: c.id, 名稱: (c.type === 'user' ? c.customerName || c.name : c.name) || '', 類型: c.type === 'user' ? '一對一' : '群組',
          Agent: c.agentId ? agentName.get(c.agentId) || '' : '預設', 可檢視人員: (c.manualViewerKeys || []).join('、'), 負責業務: c.assignedKey || '',
        }))
        .filter(r => hit(a.keyword, r.名稱));
      return { rows, title: 'LINE AI 對話' };
    }
    const sources = await ctx.db.collection('lineAiSources').get();
    const g = global.exists ? global.data() : {};
    const onOff = v => (v === false ? '停用' : '啟用');
    const rows = [
      ...docs(channels).map(c => ({ 類型: '官方帳號', 編號: c.id, 名稱: c.name || c.displayName || c.id, 狀態: onOff(c.enabled), 內容: `預設 Agent：${agentName.get(c.defaultAgentId) || '未設定'}` })),
      ...docs(agents).map(x => ({ 類型: 'Agent', 編號: x.id, 名稱: x.name || x.id, 狀態: onOff(x.enabled), 內容: `${x.provider || ''} ${x.model || ''}；送出方式 ${x.sendMode || 'manual'}` })),
      ...docs(styles).sort((x, y) => (x.order || 0) - (y.order || 0)).map(s => ({ 類型: '回覆風格', 編號: s.id, 名稱: s.name || s.id, 狀態: onOff(s.enabled), 內容: s.instruction || '' })),
      ...docs(sources).filter(x => x.shared).map(x => ({ 類型: '共用來源', 編號: x.id, 名稱: x.name || x.id, 狀態: '', 內容: x.type || '' })),
      ...(g.keys || []).map(k => ({ 類型: 'API Key', 編號: '', 名稱: k.label || '', 狀態: '', 內容: k.provider || '' })),
      { 類型: '一般設定', 編號: '', 名稱: '通知與保存', 狀態: '', 內容: `通知延遲 ${g.notifyDelayMinutes ?? 2} 分鐘；對話保存 ${g.retentionMonths ?? 12} 個月；每人每分鐘 ${g.perUserPerMinute ?? 20} 次` },
    ].filter(r => hit(a.keyword, r.名稱));
    return { rows, title: 'LINE AI 設定' };
  },
};

// 與 functions/checkReportUploadMismatch.js 的判斷相同（該函式沒有身分驗證，這裡另外唯讀實作）
const reportUpload = {
  name: 'admin_report_upload_check',
  label: '檢查驗屋報告上傳狀態',
  description: '管理員工具：找出戶別已有驗屋報告、但已完成的初驗／複驗預約仍標示「未上傳」的資料。',
  requires: GOD,
  parameters: params({}),
  handler: async ctx => {
    const [households, appointments] = await Promise.all(['households', 'appointments'].map(c => ctx.db.collection(c).where('projectId', '==', ctx.projectId).get()));
    const reports = new Map(docs(households).filter(h => Array.isArray(h.inspectionReportUrl) && h.inspectionReportUrl.length).map(h => [h.unitId, h.inspectionReportUrl.length]));
    const rows = docs(appointments)
      .filter(x => reports.has(x.unitId) && ['初驗', '複驗'].includes(x.bookingType) && x.reportUploaded === false && x.status === '已完成')
      .map(x => ({ 預約編號: x.id, 戶別: x.unitId, 預約代碼: x.bookingCode || '', 預約類型: x.bookingType, 預約方式: x.inspectionMethod || '', 預約人: x.bookerName || '', 報告數: reports.get(x.unitId) }));
    return { rows, title: '報告上傳狀態不一致', note: rows.length ? '' : '沒有不一致的資料' };
  },
};

// 只有試用留資與客戶開發的頁面提供匯出，其他查詢結果不提供下載
const EXPORTABLE = [trialLeads, prospects];
const limitExport = tool => (EXPORTABLE.includes(tool) ? tool : { ...tool, handler: async (ctx, args) => ({ ...(await tool.handler(ctx, args)), noExport: true }) });

module.exports = {
  canManageAnnouncements,
  tools: [findUsers, userPermissions, permissionOptions, roleDefs, subscriptions, mySubscription, projects, sms, announcements, trialLeads, prospects, backups, lineAi, reportUpload].map(limitExport),
};
