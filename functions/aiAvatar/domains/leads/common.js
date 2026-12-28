// 客資與賞屋：權限範圍與共用讀取
// 「客資系統-櫃台」看全案；只有「客資系統-銷售」只看自己的客戶與名單（比照頁面）
const SALES = '客資系統-銷售';
const COUNTER = '客資系統-櫃台';
const REQUIRES = { systems: [COUNTER, SALES] };
const REQUIRES_COUNTER = { systems: [COUNTER] };
// 頁面上系統／超級管理員等同櫃台的功能
const REQUIRES_MANAGE = { systems: [COUNTER, SALES], check: (access, projectId) => access.isAdmin || access.hasSystem(projectId, COUNTER) };

const DEFAULT_STATUSES = ['不考慮', '已約賞屋', '還在討論', '空號', '未接'];
const UNPROCESSED = '未處理';

const scope = ctx => {
  const counter = ctx.access.hasSystem(ctx.projectId, COUNTER);
  return { counter, seeAll: counter || ctx.access.isAdmin, userKey: ctx.access.userKey };
};

const toList = v => (Array.isArray(v) ? v : v ? [v] : []);
const toMillis = v => (v?.toMillis ? v.toMillis() : v?._seconds ? v._seconds * 1000 : v ? new Date(v).getTime() || 0 : 0);
const text = v => toList(v).filter(x => x !== null && x !== undefined && x !== '').join('、');
const has = (value, keyword) => String(value ?? '').toLowerCase().includes(String(keyword).toLowerCase());

/** YYYY-MM-DD（台灣時間）；字串日期直接正規化 */
function ymd(v) {
  if (!v) return '';
  if (typeof v === 'string') {
    const m = v.trim().match(/^(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
    if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  const ms = toMillis(v);
  return ms ? new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei' }).format(new Date(ms)) : '';
}
const inRange = (date, from, to) => (!from && !to) || (!!date && (!from || date >= from) && (!to || date <= to));

const dataOf = snap => snap.docs.map(d => ({ id: d.id, ...d.data() }));

// 客戶清單比照頁面：只有櫃台看全部（沒有櫃台權限的管理員也只看自己的）
const customerScope = ctx => ({ ...scope(ctx), seeAll: scope(ctx).counter });
// 客資匯出限「客資系統-櫃台」（頁面的 canManageSettings）
const exportLimit = ctx => (scope(ctx).counter ? {} : { noExport: true });

/** 本案客資（含其他建案關聯進來的） */
const loadGuests = async ctx => dataOf(await ctx.db.collection('vipGuests').where('allProjectIds', 'array-contains', ctx.projectId).get());

/** 銷售本人是否看得到這位客戶：名下有未隱藏的提交紀錄 */
const ownsGuest = (guest, userKey) => {
  const hidden = guest.deletedSales || [];
  return (guest.submissions || []).some(s => s['銷售人員'] && s['銷售人員電話'] === userKey && !hidden.includes(s['銷售人員']));
};

const loadLeads = async (ctx, { deleted = false } = {}) => {
  const { seeAll, userKey } = scope(ctx);
  const list = dataOf(await ctx.db.collection('leads').where('projectId', '==', ctx.projectId).get())
    .filter(l => !!l.isDeleted === deleted);
  return seeAll ? list : list.filter(l => l.assignedTo === userKey);
};

const projectSettings = async ctx => (await ctx.db.collection('projectSettings').doc(ctx.projectId).get()).data() || {};
const customerSettings = async ctx => (await ctx.db.collection('customerFieldSettings').doc(ctx.projectId).get()).data() || {};

/** 本案具客資權限的人員（不含超級管理員，比照頁面） */
async function loadStaff(ctx) {
  const snaps = await Promise.all([SALES, COUNTER].map(system =>
    ctx.db.collection('userPermissions').where(`permissions.${ctx.projectId}.systems`, 'array-contains', system).get()));
  const systems = new Map();
  snaps.forEach(snap => snap.docs.forEach(d => systems.set(d.id, d.data().permissions?.[ctx.projectId]?.systems || [])));
  const users = await Promise.all([...systems.keys()].map(id => ctx.db.collection('users').doc(id).get()));
  return users.filter(u => u.exists && !(u.data().roles || []).includes('超級管理員'))
    .map(u => ({ key: u.id, name: u.data().name || u.id, disabled: u.data().disabled === true, systems: systems.get(u.id).filter(s => s.startsWith('客資系統')) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant'));
}

module.exports = {
  SALES, COUNTER, REQUIRES, REQUIRES_COUNTER, REQUIRES_MANAGE, DEFAULT_STATUSES, UNPROCESSED,
  scope, customerScope, exportLimit, toList, toMillis, text, has, ymd, inRange, dataOf, loadGuests, ownsGuest, loadLeads, projectSettings, customerSettings, loadStaff,
};
