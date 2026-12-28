// AI 助理／驗屋與交屋：權限需求與資料讀取
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const GRID_SYSTEM = '驗屋預約管理-修改';
const CONSOLE_SYSTEM = '驗屋系統';
const SETTLE_SYSTEM = '交屋結算';
const MANAGE_SYSTEM = '戶別資料總表管理';
const REPORT_SYSTEM = '驗屋報告管理';

const hasIn = (access, projectId, system) => (projectId ? access.hasSystem(projectId, system) : access.hasAnySystem(system));

// 與頁面路由／元件判斷一致
const REQUIRES = {
  grid: { systems: [GRID_SYSTEM] },
  settle: { systems: [GRID_SYSTEM], check: (a, p) => hasIn(a, p, SETTLE_SYSTEM) },
  manage: { systems: [GRID_SYSTEM], check: (a, p) => a.isAdmin || hasIn(a, p, MANAGE_SYSTEM) },
  console: { systems: [CONSOLE_SYSTEM] },
  config: { systems: [GRID_SYSTEM], check: (a, p) => a.isAdmin || hasIn(a, p, CONSOLE_SYSTEM) },
  report: { systems: [REPORT_SYSTEM, GRID_SYSTEM] },
};

/** 與前端同一套欄位與計算（src/utils 的複本） */
let modulesPromise = null;
function calc() {
  const load = name => import(pathToFileURL(path.join(__dirname, 'calc', `${name}.mjs`)).href);
  return (modulesPromise ||= Promise.all(['areaSettlement', 'handoverSettlement', 'handoverBoard', 'householdColumnAccess', 'householdFields', 'settleCalcColumns'].map(load))
    .then(([area, settle, board, access, fields, calcColumns]) => ({ area, settle, board, access, fields, calcColumns })));
}

const taipeiDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit' });
const toDay = v => {
  const d = v?.toDate ? v.toDate() : new Date(v);
  return Number.isNaN(d.getTime()) ? null : taipeiDay.format(d);
};

/** Timestamp／Date → 台灣日期字串：伺服器是 UTC，直接用本地日期計算會差一天 */
function plain(value) {
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date || typeof value.toDate === 'function') return toDay(value);
  if (Array.isArray(value)) return value.map(plain);
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]));
}

const docs = snap => snap.docs.map(d => ({ ...d.data(), _docId: d.id }));
const byProject = (ctx, collection) => ctx.db.collection(collection).where('projectId', '==', ctx.projectId);

/** 與總表頁面相同的預約彙整（_bookingInfo） */
function bookingMap(appointments) {
  const map = {};
  for (const a of appointments) {
    if (!a.unitId || !a.bookingType) continue;
    const bucket = ((map[a.unitId] ||= {})[a.bookingType] ||= { all: [] });
    bucket.all.push({
      date: a.appointmentDate ? toDay(a.appointmentDate) : null,
      timeSlot: a.appointmentTimeSlot || '', method: a.inspectionMethod || '', subOption: a.bookingSubOption || '',
      bookingMethodDetails: a.bookingMethodDetails || {}, status: a.status || '', appointmentId: a._docId,
    });
  }
  for (const types of Object.values(map)) {
    for (const bucket of Object.values(types)) {
      bucket.all.sort((a, b) => String(a.date || '9999').localeCompare(String(b.date || '9999')));
      const dated = bucket.all.filter(e => e.date);
      Object.assign(bucket, dated.length ? dated[dated.length - 1] : bucket.all[0]);
    }
  }
  return map;
}

const byUnitOrder = (a, b) => String(a.building || '').localeCompare(String(b.building || ''), 'zh-Hant', { numeric: true })
  || String(a.unitId || '').localeCompare(String(b.unitId || ''), 'zh-Hant', { numeric: true });

/** 建案設定、自訂欄位、欄位清單與本人的欄位權限 */
async function loadMeta(ctx) {
  const m = await calc();
  const [projectSnap, defSnap] = await Promise.all([
    ctx.db.collection('projects').doc(ctx.projectId).get(),
    byProject(ctx, 'projectFieldDefinitions').get(),
  ]);
  const config = projectSnap.exists ? projectSnap.data() : {};
  const customDefs = docs(defSnap).filter(d => d.collectionName === 'households');
  const fields = m.fields.buildHouseholdFields(config, customDefs, ctx.projectName);
  const systems = [...(ctx.access.projects.get(ctx.projectId)?.systems || [])];
  const entry = m.access.isAccessExempt({ roles: ctx.access.roles, systems }) ? null : config.householdColumnAccess?.[ctx.access.userKey] || null;
  const level = key => (entry ? m.access.accessLevel(entry, key) : 'edit');
  return { m, config, customDefs, fields, level, visible: key => level(key) !== 'hidden' };
}

/** 戶別＋預約資訊；unitIds／building 只篩選回傳內容 */
async function loadHouseholds(ctx, meta, { unitIds, building, keyword } = {}, { bookings = true } = {}) {
  const [householdSnap, appointmentSnap] = await Promise.all([
    byProject(ctx, 'households').get(),
    bookings ? byProject(ctx, 'appointments').where('status', 'in', ['預約中', '已完成']).get() : null,
  ]);
  const map = appointmentSnap ? bookingMap(docs(appointmentSnap)) : {};
  let list = docs(householdSnap).map(h => ({ ...plain(h), _bookingInfo: map[h.unitId] || {} })).sort(byUnitOrder);
  const missing = [];
  if (unitIds?.length) {
    const found = new Set();
    for (const id of unitIds) {
      const h = meta.m.fields.findHousehold(list, id);
      if (h) found.add(h); else missing.push(id);
    }
    list = list.filter(h => found.has(h));
  }
  if (building) list = list.filter(h => String(h.building || '').includes(String(building).replace(/棟$/, '')));
  if (keyword) {
    const word = String(keyword).toLowerCase();
    const keys = meta.fields.filter(f => !f.booking && meta.visible(f.key));
    list = list.filter(h => keys.some(f => String(meta.m.fields.readFieldValue(f, h, toDay) ?? '').toLowerCase().includes(word)));
  }
  return { list, note: missing.length ? `查無戶別：${missing.join('、')}` : undefined };
}

module.exports = { REQUIRES, calc, toDay, plain, docs, byProject, loadMeta, loadHouseholds, byUnitOrder };
