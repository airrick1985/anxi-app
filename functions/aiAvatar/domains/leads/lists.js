// 聯絡名單、賞屋預約、表單回覆與本案選項查詢
const {
  REQUIRES, DEFAULT_STATUSES, UNPROCESSED, scope, toList, toMillis, text, has, ymd, inRange, dataOf,
  loadLeads, projectSettings, customerSettings, loadStaff,
} = require('./common');

const statusOf = l => l.status || UNPROCESSED;
const leadRow = l => ({
  名單編號: l.id, 姓名: l.name || '', 電話: l.phone || '', 名單日期: l.date || '', 來源: l.source || '', 預算: l.budget || '', 備註: l.note || '',
  聯絡狀況: statusOf(l), 不考慮原因: l.reason || '', 負責銷售: l.assignedName || '', 指派時間: l.assignedAt || '',
  最後回報時間: l.lastReportedAt || '', 最新回報: l.lastReport?.note || l.lastReport?.reason || '',
});

const options = {
  name: 'leads_options', label: '讀取客資選項',
  description: '本案客資人員（銷售／櫃台，含停用與名單數），以及聯絡狀況、不考慮原因、洽談紀錄標籤、需求欄位的可用選項與名單提醒設定。新增或修改客戶、名單、預約前，不確定選項或人名時先查。',
  requires: REQUIRES,
  async handler(ctx) {
    const [staff, settings, fields, leads] = await Promise.all([loadStaff(ctx), projectSettings(ctx), customerSettings(ctx), loadLeads(ctx)]);
    const recipients = await Promise.all((settings.notifyRecipients || []).map(id => ctx.db.collection('users').doc(String(id)).get()));
    return {
      rows: staff.map(s => ({
        姓名: s.name, 客資權限: s.systems.map(x => x.replace('客資系統-', '')).join('、'), 帳號狀態: s.disabled ? '已停用' : '啟用',
        ...(scope(ctx).seeAll ? { 名單數: leads.filter(l => l.assignedTo === s.key).length } : {}),
      })),
      聯絡狀況選項: settings.statusOptions?.length ? settings.statusOptions : DEFAULT_STATUSES,
      不考慮原因選項: settings.reasonOptions || [],
      洽談紀錄選項: Object.fromEntries(Object.entries(fields.fields || {}).filter(([, f]) => f?.options?.length).map(([k, f]) => [k, f.options.map(o => o?.title || o?.value || o)])),
      需求欄位選項: Object.fromEntries(Object.values(fields.vipFormFields || {}).filter(f => f?.label).map(f => [f.label, (f.options || []).map(o => o?.title || o?.value || o)])),
      名單提醒設定: { 每日提醒: !!settings.isRemindEnabled, 提醒時間: settings.remindTime || '', 固定通知人員: recipients.map(u => u.data()?.name).filter(Boolean) },
    };
  },
};

const findLeads = {
  name: 'leads_find_leads', label: '查詢聯絡名單',
  description: '聯絡名單（名單分配）：查名單狀況、未回報名單、指派給誰。回傳名單編號、姓名、電話、來源、預算、聯絡狀況、負責銷售、指派時間、最後回報。只有銷售權限的人只會查到指派給自己的名單。',
  requires: REQUIRES,
  parameters: { type: 'object', properties: {
    keyword: { type: 'string', description: '姓名、電話、備註、原因' },
    status: { type: 'array', items: { type: 'string' }, description: '聯絡狀況，未回報用「未處理」' },
    salesName: { type: 'string', description: '負責銷售；「未指派」查沒有負責人的' },
    source: { type: 'string' },
    assignedFrom: { type: 'string', format: 'date' },
    assignedTo: { type: 'string', format: 'date' },
    deleted: { type: 'boolean', description: '查回收站（僅櫃台）' },
  } },
  async handler(ctx, args) {
    const { seeAll } = scope(ctx);
    if (args.deleted && !seeAll) return { note: '回收站僅櫃台可查看' };
    const rows = (await loadLeads(ctx, { deleted: !!args.deleted }))
      .filter(l => !args.keyword || [l.name, l.phone, l.note, l.reason].some(v => has(v, args.keyword)))
      .filter(l => !args.status?.length || args.status.includes(statusOf(l)))
      .filter(l => !args.salesName || (args.salesName === '未指派' ? !l.assignedTo : has(l.assignedName, args.salesName)))
      .filter(l => !args.source || has(l.source, args.source))
      .filter(l => inRange(ymd(l.assignedAt), args.assignedFrom, args.assignedTo))
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
      .map(leadRow);
    return { rows, ...(seeAll ? {} : { note: '僅列出指派給您的名單' }) };
  },
};

const leadDetail = {
  name: 'leads_lead_detail', label: '讀取名單回報紀錄',
  description: '單筆名單（電話或名單編號）的資料、全部回報紀錄、同客戶的其他名單（同電話同銷售，含其他建案）與有效賞屋預約。',
  requires: REQUIRES,
  parameters: { type: 'object', properties: { lead: { type: 'string', description: '名單編號、電話或姓名' } }, required: ['lead'] },
  async handler(ctx, { lead: key }) {
    const list = await loadLeads(ctx);
    const exact = list.filter(l => l.id === key || l.phone === key || l.name === key);
    const matched = exact.length ? exact : list.filter(l => has(l.name, key) || has(l.phone, key));
    if (!matched.length) return { note: '查無名單（或不是指派給您的）' };
    if (matched.length > 1) return { rows: matched.map(leadRow), note: '有多筆符合，請確認是哪一筆' };
    const lead = matched[0];
    const logs = dataOf(await ctx.db.collection('leads').doc(lead.id).collection('contactLogs').get())
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
      .map(l => ({ 回報時間: l.createdAt || '', 聯絡狀況: l.status || '', 原因: l.reason || '', 內容: l.note || '', 回報人: l.createdBy || '' }));

    // 他案同客戶名單只列使用者在該案看得到的
    const linked = !lead.phone || !lead.assignedTo ? [] : dataOf(await ctx.db.collection('leads').where('phone', '==', lead.phone).get())
      .filter(l => l.id !== lead.id && !l.isDeleted && l.assignedTo === lead.assignedTo
        && ctx.access.can(REQUIRES, l.projectId)
        && (ctx.access.isAdmin || ctx.access.hasSystem(l.projectId, '客資系統-櫃台') || l.assignedTo === ctx.access.userKey));
    const reservations = !lead.phone ? [] : dataOf(await ctx.db.collection('viewing_reservations').where('projectId', '==', ctx.projectId).where('customerPhone', '==', lead.phone).get())
      .filter(r => r.status === 'active');
    return {
      rows: logs, title: `${lead.name || lead.phone} 回報紀錄`,
      名單: leadRow(lead),
      同客戶名單: linked.map(l => ({ 建案: ctx.access.projects.get(l.projectId)?.projectName || l.projectId, 名單編號: l.id, 聯絡狀況: statusOf(l) })),
      賞屋預約: reservations.map(r => ({ 預約時間: r.reservationTime, 類型: r.type, 銷售: r.salesName || '不指定', 備註: r.note || '' })),
    };
  },
};

const salesStats = {
  name: 'leads_sales_stats', label: '統計名單回報',
  description: '各銷售的名單數、已回報、未回報、回報率與各聯絡狀況筆數。from/to 依指派日期。只有銷售權限的人只看得到自己。',
  requires: REQUIRES,
  parameters: { type: 'object', properties: { from: { type: 'string', format: 'date' }, to: { type: 'string', format: 'date' } } },
  async handler(ctx, { from, to }) {
    const leads = (await loadLeads(ctx)).filter(l => inRange(ymd(l.assignedAt), from, to));
    const statuses = [...new Set(leads.map(l => l.status).filter(Boolean))];
    const groups = new Map();
    for (const l of leads) {
      const name = l.assignedName || '未指派';
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push(l);
    }
    const rows = [...groups].map(([name, list]) => {
      const done = list.filter(l => l.status).length;
      return {
        銷售: name, 名單數: list.length, 已回報: done, 未回報: list.length - done, '回報率%': Math.round(done / list.length * 100),
        ...Object.fromEntries(statuses.map(s => [s, list.filter(l => l.status === s).length])),
      };
    }).sort((a, b) => b.名單數 - a.名單數);
    return { rows, ...(scope(ctx).seeAll ? {} : { note: '僅統計指派給您的名單' }) };
  },
};

const reservations = {
  name: 'leads_find_reservations', label: '查詢賞屋預約',
  description: '賞屋預約（內部行事曆）。可依日期區間、銷售、客戶、類型查；mine=true 只查自己負責的（配合 projects ["*"] 即「我的賞屋」）。不給日期時回傳今天起的預約。修改或取消前先查出預約編號。',
  requires: REQUIRES,
  parameters: { type: 'object', properties: {
    from: { type: 'string', format: 'date' }, to: { type: 'string', format: 'date' },
    salesName: { type: 'string' }, keyword: { type: 'string', description: '客戶姓名、電話、備註、戶別' },
    type: { type: 'string', description: '新客／回訪／簽約／其他文字' },
    mine: { type: 'boolean' },
    status: { type: 'string', enum: ['有效', '已取消'] },
  } },
  async handler(ctx, args) {
    const from = args.from || (args.to || args.keyword ? '' : ymd(new Date()));
    const rows = dataOf(await ctx.db.collection('viewing_reservations').where('projectId', '==', ctx.projectId).get())
      .filter(r => (r.status === 'active') === (args.status !== '已取消'))
      .filter(r => inRange(ymd(r.reservationTime), from, args.to))
      .filter(r => !args.mine || r.salesId === ctx.access.userKey)
      .filter(r => !args.salesName || has(r.salesName, args.salesName))
      .filter(r => !args.type || has(r.type, args.type))
      .filter(r => !args.keyword || [r.customerName, r.customerPhone, r.note, r.unitId].some(v => has(v, args.keyword)))
      .sort((a, b) => toMillis(a.reservationTime) - toMillis(b.reservationTime))
      .map(r => ({
        預約編號: r.id, 預約時間: r.reservationTime, 客戶姓名: r.customerName || '', 電話: r.customerPhone || '', 類型: r.type || '',
        戶別: r.unitId || '', 銷售: r.salesName || '不指定', 備註: r.note || '', 建立者: r.creatorName || r.operatorName || '',
        ...(args.status === '已取消' ? { 取消原因: r.cancelReason || '' } : {}),
      }));
    // 行事曆頁沒有匯出功能
    return { rows, noExport: true, ...(from && !args.from ? { note: `列出 ${from} 起的預約` } : {}) };
  },
};

const formResponses = {
  name: 'leads_form_responses', label: '查詢表單回覆',
  description: '客戶資料表單（銷控設定的自訂表單）。不給 formName 回傳表單清單與回覆數；給 formName 回傳該表單的回覆內容（含回覆編號）。',
  requires: { systems: ['銷控系統'] },
  parameters: { type: 'object', properties: {
    formName: { type: 'string' }, unitId: { type: 'string', description: '戶別' }, keyword: { type: 'string' },
    deleted: { type: 'boolean', description: '查刪除紀錄' },
  } },
  async handler(ctx, args) {
    const forms = dataOf(await ctx.db.collection('customFormTemplates').where('projectId', '==', ctx.projectId).get());
    const responses = async form => dataOf(await ctx.db.collection('customFormSubmissions').where('projectId', '==', ctx.projectId).where('formId', '==', form.id).get());
    if (!args.formName) {
      const rows = await Promise.all(forms.map(async f => {
        const list = await responses(f);
        return { 表單編號: f.id, 表單名稱: f.formName || f.title || f.name || '', 回覆數: list.filter(x => !x.isDeleted).length, 已刪除: list.filter(x => x.isDeleted).length };
      }));
      return { rows };
    }
    const nameOf = f => f.formName || f.title || f.name || '';
    const exact = forms.filter(f => f.id === args.formName || nameOf(f) === args.formName);
    const matched = exact.length ? exact : forms.filter(f => has(nameOf(f), args.formName));
    if (matched.length !== 1) return { note: matched.length ? `有多個表單符合：${matched.map(nameOf).join('、')}` : `查無表單；現有：${forms.map(nameOf).join('、') || '（無）'}` };
    const rows = (await responses(matched[0]))
      .filter(r => !!r.isDeleted === !!args.deleted)
      .map(r => ({ raw: r, data: (r.snapshotAvailable && r.readableSnapshot) || r.data || {} }))
      .filter(({ raw, data }) => !args.unitId || String(raw.unitId || data['戶別'] || '') === args.unitId)
      .filter(({ data }) => !args.keyword || Object.values(data).some(v => has(JSON.stringify(v), args.keyword)))
      .sort((a, b) => toMillis(b.raw.submittedAt) - toMillis(a.raw.submittedAt))
      .map(({ raw, data }) => ({
        回覆編號: raw.id, 戶別: raw.unitId || data['戶別'] || '', 提交時間: raw.submittedAt || '',
        ...Object.fromEntries(Object.entries(data).filter(([k]) => k !== '戶別').map(([k, v]) => [k, Array.isArray(v) ? text(v.map(x => (typeof x === 'object' ? JSON.stringify(x) : x))) : v && typeof v === 'object' && !v.toDate ? JSON.stringify(v) : v])),
      }));
    return { rows, title: `${nameOf(matched[0])} 回覆` };
  },
};

module.exports = { tools: [options, findLeads, leadDetail, salesStats, reservations, formResponses] };
