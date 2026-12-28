// 客戶資料（vipGuests）查詢
const { REQUIRES, REQUIRES_MANAGE, scope, customerScope, exportLimit, toList, toMillis, text, has, ymd, inRange, loadGuests, ownsGuest, customerSettings } = require('./common');

const PROFILE_FIELDS = ['性別', '年齡', '職業', '任職公司', '居住城市', '居住鄉鎮市區', '居住詳細地址'];
const DEMAND_FIELDS = ['購屋動機', '房型需求', '坪數需求', '購屋預算', '從何得知本建案'];
const ON_SITE = '現場介紹';

const value = (guest, sub, key) => (guest.profile?.[key] !== undefined ? guest.profile[key] : sub?.[key]);
const sortedLogs = logs => [...(logs || [])].filter(Boolean).sort((a, b) => ymd(b.date).localeCompare(ymd(a.date)));
const otherContacts = guest => toList(guest.otherPhones?.length ? guest.otherPhones : guest.profile?.otherPhones)
  .map(p => [p?.name, p?.relation, p?.phone].filter(Boolean).join(' ')).filter(Boolean).join('、');

/** 客戶列表：每位銷售一列、取其最新一筆提交（比照 customerApi fetchCustomerList） */
function customerRows(guest, { seeAll, userKey, includeHidden }) {
  const groups = new Map();
  for (const sub of guest.submissions || []) {
    const name = sub['銷售人員'];
    if (!name || (!seeAll && sub['銷售人員電話'] !== userKey)) continue;
    const last = groups.get(name);
    if (!last || toMillis(sub.submittedAt) >= toMillis(last.submittedAt)) groups.set(name, sub);
  }
  const logs = sortedLogs(guest.interactionLogs);
  const latest = logs[0];
  const onSite = logs.filter(l => l.date && l.tags?.interactionType === ON_SITE);
  return [...groups].flatMap(([name, sub]) => {
    const hidden = (guest.deletedSales || []).includes(name);
    if (hidden && !includeHidden) return [];
    return [{
      客戶編號: guest.id, 姓名: guest.latestName || '未知', 電話: guest.phone || '', 銷售人員: name,
      拜訪日期: ymd(onSite[0]?.date), '新客回訪': onSite.length === 0 ? '' : onSite.length === 1 ? '新客' : '回訪',
      等級: text(latest?.tags?.rating), 未買原因: text(latest?.tags?.noPurchaseReason),
      最新洽談日期: ymd(latest?.date), 最新洽談方式: text(latest?.tags?.interactionType), 最新洽談內容: latest?.content || '',
      ...Object.fromEntries([...PROFILE_FIELDS, ...DEMAND_FIELDS].map(k => [k, text(value(guest, sub, k))])),
      其他聯絡人: otherContacts(guest), 建立日期: ymd(guest.createdAt),
      ...(includeHidden ? { 已隱藏: hidden ? '是' : '否' } : {}),
    }];
  });
}

const searchText = (guest, canSeeNotes) => [
  guest.id, guest.latestName, guest.phone, ...(guest.searchablePhones || []), ...(guest.searchableNames || []), otherContacts(guest),
  ...(guest.interactionLogs || []).flatMap(l => [l?.content, ...(canSeeNotes ? (l?.counterNotes || []).map(n => n?.content) : [])]),
].filter(Boolean).join('\n');

const findCustomers = {
  name: 'leads_find_customers', label: '查詢客戶資料',
  description: '客資系統「客戶資料」清單（已到訪／建檔的客戶，不是尚在聯絡的名單）。可用姓名／電話／洽談內容關鍵字、銷售、等級、拜訪日期、多久沒聯絡篩選。回傳客戶編號、姓名、電話、銷售、拜訪日期、等級、需求、最新洽談等。只有銷售權限的人只會查到自己的客戶。',
  requires: REQUIRES,
  parameters: { type: 'object', properties: {
    keyword: { type: 'string', description: '姓名、電話或洽談內容' },
    salesName: { type: 'string' },
    rating: { type: 'string', description: '等級，例如 A' },
    visitFrom: { type: 'string', format: 'date', description: '拜訪日期起' },
    visitTo: { type: 'string', format: 'date' },
    noContactSince: { type: 'string', format: 'date', description: '此日期之後沒有任何洽談紀錄的客戶' },
    includeHidden: { type: 'boolean', description: '包含已隱藏（刪除）的客戶，僅櫃台' },
  } },
  async handler(ctx, args) {
    const { counter, seeAll, userKey } = customerScope(ctx);
    const includeHidden = !!args.includeHidden && seeAll;
    const rows = (await loadGuests(ctx))
      .filter(g => !args.keyword || has(searchText(g, counter), args.keyword))
      .flatMap(g => customerRows(g, { seeAll, userKey, includeHidden }))
      .filter(r => !args.salesName || has(r.銷售人員, args.salesName))
      .filter(r => !args.rating || has(r.等級, args.rating))
      .filter(r => inRange(r.拜訪日期, args.visitFrom, args.visitTo))
      .filter(r => !args.noContactSince || !r.最新洽談日期 || r.最新洽談日期 < args.noContactSince)
      .sort((a, b) => b.拜訪日期.localeCompare(a.拜訪日期));
    return { rows, ...exportLimit(ctx), ...(seeAll ? {} : { note: '僅列出您自己的客戶' }) };
  },
};

const customerDetail = {
  name: 'leads_customer_detail', label: '讀取客戶完整資料',
  description: '單一客戶的基本資料、需求與全部洽談紀錄（含紀錄編號）。用客戶編號、姓名或電話查；多人符合時回傳候選清單。修改洽談紀錄或基本資料前先用這個。',
  requires: REQUIRES,
  parameters: { type: 'object', properties: { customer: { type: 'string', description: '客戶編號、姓名或電話' } }, required: ['customer'] },
  async handler(ctx, { customer }) {
    const { seeAll, userKey } = customerScope(ctx);
    const guests = (await loadGuests(ctx)).filter(g => seeAll || ownsGuest(g, userKey));
    const exact = guests.filter(g => g.id === customer || g.phone === customer || g.latestName === customer);
    const matched = exact.length ? exact : guests.filter(g => has(searchText(g, false), customer));
    if (!matched.length) return { note: '查無客戶（或不是您的客戶）' };
    if (matched.length > 1) return { rows: matched.map(g => ({ 客戶編號: g.id, 姓名: g.latestName || '', 電話: g.phone || '', 銷售人員: g.latestSalesName || '' })), note: '有多位符合，請確認是哪一位', ...exportLimit(ctx) };

    const guest = matched[0];
    const settings = await customerSettings(ctx);
    // 櫃台備註：非櫃台只看得到開放銷售可見的
    const canSeeHidden = ctx.access.hasSystem(ctx.projectId, '客資系統-櫃台');
    const demand = Object.values(settings.vipFormFields || {}).map(f => f.label).filter(Boolean);
    const info = {
      客戶編號: guest.id, 姓名: guest.latestName || '', 電話: guest.phone || '', 目前歸屬銷售: guest.latestSalesName || '',
      銷售人員: text(guest.profile?.['銷售人員']), 其他聯絡人: otherContacts(guest), 建立日期: ymd(guest.createdAt),
      ...Object.fromEntries([...new Set([...PROFILE_FIELDS, ...DEMAND_FIELDS, ...demand])].map(k => [k, text(guest.profile?.[k])]).filter(([, v]) => v)),
      表單提交次數: (guest.submissions || []).length,
    };
    const rows = sortedLogs(guest.interactionLogs).map(l => ({
      紀錄編號: l.logId, 日期: ymd(l.date), 時間: [l.startTime, l.endTime].filter(Boolean).join('～'), 洽談內容: l.content || '',
      互動方式: text(l.tags?.interactionType), 來人數: text(l.tags?.visitors), 等級: text(l.tags?.rating),
      重點標籤: text(l.tags?.keyTags), 未買原因: text(l.tags?.noPurchaseReason), 記錄人: l.recorderName || '',
      櫃台備註: text((l.counterNotes || []).filter(n => canSeeHidden || n.visibleToSales === true).map(n => n.content)),
    }));
    return { rows, title: `${info.姓名} 洽談紀錄`, 客戶資料: info, ...exportLimit(ctx) };
  },
};

const DIMENSIONS = ['從何得知本建案', '居住城市', '居住鄉鎮市區', '購屋預算', '購屋動機', '房型需求', '坪數需求', '年齡', '職業', '性別', '等級', '未買原因'];

const visitStats = {
  name: 'leads_visit_stats', label: '統計來客',
  description: '來客統計（客資儀表板）。dimension 指定分布維度（媒體來源＝從何得知本建案、區域＝居住城市／居住鄉鎮市區、需求＝房型需求／坪數需求／購屋預算…），回傳各選項人數；不給 dimension 回傳期間來訪組數、新客、回訪、追蹤互動。from/to 為洽談紀錄日期。',
  requires: REQUIRES,
  parameters: { type: 'object', properties: {
    dimension: { type: 'string', enum: DIMENSIONS },
    from: { type: 'string', format: 'date' },
    to: { type: 'string', format: 'date' },
    salesName: { type: 'string' },
  } },
  async handler(ctx, args) {
    const { seeAll, userKey } = scope(ctx);
    const customers = (await loadGuests(ctx))
      .filter(g => seeAll || ownsGuest(g, userKey))
      // 所有銷售都隱藏的客戶不列入
      .filter(g => { const names = (g.submissions || []).map(s => s['銷售人員']).filter(Boolean); return !names.length || names.some(n => !(g.deletedSales || []).includes(n)); })
      .filter(g => !args.salesName || has(g.latestSalesName, args.salesName))
      .map(g => {
        // 只算本案的洽談紀錄
        const logs = sortedLogs(g.interactionLogs).filter(l => (l.sourceProjectId || g.projectId || ctx.projectId) === ctx.projectId).reverse();
        const first = logs.find(l => l.tags?.interactionType === ON_SITE);
        return { guest: g, logs, first, active: logs.filter(l => inRange(ymd(l.date), args.from, args.to)) };
      });
    const picked = args.from || args.to ? customers.filter(c => c.active.length) : customers;
    const note = seeAll ? undefined : '僅統計您自己的客戶';
    if (!args.dimension) {
      const logs = picked.flatMap(c => c.active.map(l => ({ l, isNew: l === c.first })));
      const onSite = logs.filter(x => x.l.tags?.interactionType === ON_SITE);
      return { rows: [{
        客戶數: picked.length, 來訪組數: onSite.length, 新客: onSite.filter(x => x.isNew).length, 回訪: onSite.filter(x => !x.isNew).length,
        來訪人數: onSite.reduce((s, x) => s + (parseInt(toList(x.l.tags?.visitors)[0], 10) || 0), 0), 追蹤互動: logs.length - onSite.length,
      }], note };
    }
    const counts = new Map();
    for (const { guest, logs } of picked) {
      const rated = [...logs].reverse().find(l => toList(l.tags?.rating).length);
      const reason = [...logs].reverse().find(l => toList(l.tags?.noPurchaseReason).length);
      const sub = (guest.submissions || []).at(-1);
      const raw = args.dimension === '等級' ? rated?.tags.rating : args.dimension === '未買原因' ? reason?.tags.noPurchaseReason : value(guest, sub, args.dimension);
      const values = toList(raw).flatMap(v => String(v).split(',')).map(v => v.trim()).filter(Boolean);
      for (const v of new Set(values.length ? values : ['（未填）'])) counts.set(v, (counts.get(v) || 0) + 1);
    }
    const rows = [...counts].sort((a, b) => b[1] - a[1]).map(([k, n]) => ({ [args.dimension]: k, 客戶數: n, '占比%': Math.round(n / picked.length * 1000) / 10 }));
    return { rows, 客戶總數: picked.length, note };
  },
};

const arbitration = {
  name: 'leads_vip_arbitration', label: '查詢貴賓表單與歸屬',
  description: '貴賓資料表與客資歸屬待辦：同一客戶由多位銷售建檔而尚未裁決、或客戶填了貴賓表單但尚未指定銷售。僅櫃台。裁決用 leads.arbitrate_customer。',
  requires: REQUIRES_MANAGE,
  parameters: { type: 'object', properties: { type: { type: 'string', enum: ['待裁決', '未指定銷售', '全部'] } } },
  async handler(ctx, { type = '全部' }) {
    const rows = (await loadGuests(ctx)).flatMap(g => {
      const hidden = g.deletedSales || [];
      const all = [...new Set((g.submissions || []).map(s => s['銷售人員']).filter(Boolean))];
      const active = all.filter(n => !hidden.includes(n));
      const status = active.length > 1 ? '待裁決' : !all.length && (g.submissions || []).length ? '未指定銷售' : '';
      if (!status || (type !== '全部' && type !== status)) return [];
      return [{
        客戶編號: g.id, 姓名: g.latestName || '', 電話: g.phone || '', 狀態: status, 相關銷售: active.join('、'),
        目前歸屬: g.latestSalesName || '', 最後提交: ymd((g.submissions || []).at(-1)?.submittedAt),
        裁決次數: (g.arbitrationLog || []).filter(e => e.decidedByKey !== 'system').length,
      }];
    });
    return { rows, ...exportLimit(ctx) };
  },
};

module.exports = { tools: [findCustomers, customerDetail, visitStats, arbitration], PROFILE_FIELDS, DEMAND_FIELDS };
