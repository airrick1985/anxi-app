// 請佣與繳款：權限與共用小工具。各權限與對應頁面相同
const SALES = { systems: ['銷控系統'] };
const DUE = { systems: ['銷控系統', '報價系統'], roles: ['超級管理員', '系統管理員'] };
const COMMISSION = { systems: ['請佣獎金'] };
// 歷期總覽的修改／作廢：進頁面要「請佣獎金」，按鈕另需「銷控系統」或系統管理員（CommissionPeriodList canManage）
const COMMISSION_MANAGE = { systems: ['請佣獎金'], check: (access, projectId) => access.isAdmin || access.hasSystem(projectId, '銷控系統') };

/** 拉回既有請佣單／退佣單等同歷期總覽的「拉回編輯」；獎金在工作台就能拉回 */
const recallNeedsManage = (ctx, items) => items.map((item, index) => (item.recordId && item.type !== 'bonus' && !ctx.access.can(COMMISSION_MANAGE, ctx.projectId)
  ? { index, message: '拉回修改請佣紀錄需要本建案「銷控系統」權限或系統管理員' } : null));

const text = v => String(v ?? '').trim();
const num = v => Number(v) || 0;
const natural = (a, b) => String(a).localeCompare(String(b), 'zh-Hant', { numeric: true });
const byProject = (ctx, name) => ctx.db.collection(name).where('projectId', '==', ctx.projectId).get();
const docsOf = async (ctx, name) => (await byProject(ctx, name)).docs.map(d => ({ id: d.id, ...d.data() }));
const unitFilter = list => {
  const set = new Set((list || []).map(u => text(u).toUpperCase()).filter(Boolean));
  return unitId => !set.size || set.has(text(unitId).toUpperCase());
};
const contains = (value, keyword) => !keyword || text(Array.isArray(value) ? value.join('、') : value).includes(text(keyword));

module.exports = { SALES, DUE, COMMISSION, COMMISSION_MANAGE, recallNeedsManage, text, num, natural, byProject, docsOf, unitFilter, contains };
