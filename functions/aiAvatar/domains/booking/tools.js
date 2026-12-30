// 驗屋預約的查詢工具（只讀）
const { FieldPath } = require('@google-cloud/firestore');
const { VIEW, EDIT, toDate, day, minute, today } = require('./common');
const { computeDailyQuota } = require('../../../bookingDailyQuota');
const { matchesScope } = require('../../../bookingTotalQuota');
const { getBatchOpenOverride } = require('../../../utils/batchOpenOverride');
const { parseBatchDate } = require('../../../bookingVisibility');

const text = v => (Array.isArray(v) ? v.join('、') : v ?? '');
const contains = (keyword, values) => values.some(v => String(v ?? '').toLowerCase().includes(keyword));
const dateParam = title => ({ type: 'string', format: 'date', title });
const listParam = title => ({ type: 'array', items: { type: 'string' }, title });
const inList = (list, value) => !list?.length || list.includes(value);

const byProject = async (ctx, collection) =>
  (await ctx.db.collection(collection).where('projectId', '==', ctx.projectId).get()).docs.map(d => ({ id: d.id, ...d.data() }));
const projectData = async ctx => (await ctx.db.collection('projects').doc(ctx.projectId).get()).data() || {};

const startOfDay = d => new Date(`${d}T00:00:00+08:00`);
const endOfDay = d => new Date(`${d}T23:59:59+08:00`);

async function loadAppointments(ctx, { dateFrom, dateTo, unitId }) {
  let query = ctx.db.collection('appointments').where('projectId', '==', ctx.projectId);
  if (unitId) query = query.where('unitId', '==', unitId);
  else {
    if (dateFrom) query = query.where('appointmentDate', '>=', startOfDay(dateFrom));
    if (dateTo) query = query.where('appointmentDate', '<=', endOfDay(dateTo));
  }
  const list = (await query.get()).docs.map(d => ({ id: d.id, ...d.data() }));
  return unitId ? list.filter(a => (!dateFrom || day(a.appointmentDate) >= dateFrom) && (!dateTo || day(a.appointmentDate) <= dateTo)) : list;
}

const batchCodeOf = (household, bookingType) => household.customBatches?.[bookingType]
  || (bookingType === '初驗' ? household.initialInspectionBatch : household.reInspectionBatch) || '';

const menuOf = project => (project.bookingMenu || []).filter(i => !i.deleted);

/** 批次有效的時段設定：同一天只取最新的一份（同頁面 fetchRulesForBatch） */
async function batchRules(ctx, batchIds) {
  const links = (await byProject(ctx, 'batchRuleLinks')).filter(l => !l.isDeleted && batchIds.has(l.batchId));
  const ids = [...new Set(links.map(l => l.ruleId))];
  const rules = new Map();
  for (let i = 0; i < ids.length; i += 30) {
    const snap = await ctx.db.collection('dateRules').where(FieldPath.documentId(), 'in', ids.slice(i, i + 30)).get();
    snap.docs.forEach(d => { if (!d.data().isDeleted) rules.set(d.id, d.data()); });
  }
  const out = new Map(); // batchId → { 日期: slots }
  const createdAt = new Map();
  for (const link of links) {
    const rule = rules.get(link.ruleId);
    if (!rule) continue;
    const at = toDate(rule.createdAt)?.getTime() || 0;
    const key = `${link.batchId}|${link.date}`;
    if (createdAt.has(key) && createdAt.get(key) >= at) continue;
    createdAt.set(key, at);
    if (!out.has(link.batchId)) out.set(link.batchId, {});
    out.get(link.batchId)[link.date] = rule.slots || {};
  }
  return out;
}

const slotOf = slot => (typeof slot === 'number' ? { capacity: slot, methods: [] } : slot || {});
const methodText = slot => (slot.methods || []).map(m => {
  const limit = slot.methodLimits?.[m];
  return limit === undefined ? `${m}（不限）` : `${m}（${limit}）`;
}).join('、');
const subText = slot => Object.entries(slot.subOptionLimits || {}).map(([k, v]) => `${k} ${v}`).join('、');

function batchStatus(batch, project, now = new Date()) {
  const systemClosed = project.isPublished !== true || (project.enableScheduledPublish && (
    (toDate(project.publishStartTime) && now < toDate(project.publishStartTime))
    || (toDate(project.publishEndTime) && now > toDate(project.publishEndTime))));
  const opened = t => (systemClosed ? '系統關閉中' : t);
  const mode = getBatchOpenOverride(batch);
  if (mode === 'open') return opened('開放中（手動）');
  if (mode === 'closed') return '已截止（手動）';
  const start = parseBatchDate(batch.applicationStart);
  const end = parseBatchDate(batch.applicationEnd);
  if (!start || !end) return '時間未設定';
  if (now < start) return '尚未開放';
  return now > end ? '已截止' : opened('開放中');
}

async function holidaysOf(years) {
  const out = {};
  for (const year of years) {
    try {
      // 與頁面同一個來源（src/utils/taiwanHolidays.js）
      const res = await fetch(`https://cdn.jsdelivr.net/gh/ruyut/TaiwanCalendar/data/${year}.json`, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      for (const d of await res.json()) {
        if (d.isHoliday && d.description) out[`${d.date.slice(0, 4)}-${d.date.slice(4, 6)}-${d.date.slice(6, 8)}`] = d.description;
      }
    } catch (e) { console.warn(`[aiAvatar] 讀取 ${year} 假日失敗`, e.message); }
  }
  return out;
}

module.exports = [
  {
    name: 'booking_find_appointments', label: '查詢預約',
    description: '查驗屋預約：某日／期間、某戶、某客戶、驗屋方式、驗屋人員、狀態。要修改或取消預約前先用它取得「預約編號」。沒給日期、戶別時回傳全部。',
    requires: VIEW,
    parameters: {
      type: 'object',
      properties: {
        dateFrom: dateParam('預約日期起'), dateTo: dateParam('預約日期迄'),
        unitId: { type: 'string', title: '戶別' }, keyword: { type: 'string', title: '關鍵字（戶別、姓名、電話、Email、預約代碼）' },
        types: listParam('預約項目'), statuses: listParam('狀態：預約中／已完成／取消'), methods: listParam('驗屋方式'),
        inspector: { type: 'string', title: '驗屋人員' },
      },
    },
    handler: async (ctx, a) => {
      const households = new Map((await byProject(ctx, 'households')).map(h => [h.unitId, h]));
      const keyword = String(a.keyword || '').trim().toLowerCase();
      const rows = (await loadAppointments(ctx, a))
        .filter(x => !x.isDeleted && inList(a.types, x.bookingType) && inList(a.statuses, x.status) && inList(a.methods, x.inspectionMethod))
        .filter(x => !a.inspector || String(x.inspectors || '').split(',').includes(a.inspector))
        .filter(x => {
          const h = households.get(x.unitId) || {};
          return !keyword || contains(keyword, [x.unitId, x.bookerName, x.bookerPhone, x.bookerEmail, x.bookingCode, h.buyerName, h.buyerPhone]);
        })
        .sort((x, y) => `${day(x.appointmentDate)}${x.appointmentTimeSlot}${x.unitId}`.localeCompare(`${day(y.appointmentDate)}${y.appointmentTimeSlot}${y.unitId}`, 'zh-Hant', { numeric: true }))
        .map(x => {
          const h = households.get(x.unitId) || {};
          return {
            預約編號: x.id, 戶別: x.unitId, 預約項目: x.bookingType, 預約日期: day(x.appointmentDate), 預約時段: x.appointmentTimeSlot || '',
            狀態: x.status, 選擇方式: x.inspectionMethod || '', 子項目: x.bookingSubOption || '', 代驗公司: x.inspectionCompanyName || '',
            預約人: x.bookerName || '', 預約人電話: x.bookerPhone || '', 預約人Email: x.bookerEmail || '', 預約人身分證: x.bookerIdNumber || '',
            受託人: x.agentName || '', 受託人電話: x.agentPhone || '',
            驗屋人員: text(String(x.inspectors || '').split(',').filter(Boolean)),
            銷售人員: text(h.salesperson), 買方姓名: h.buyerName || '', 預約備註: x.bookingRemarks || '', 重要備註: h.remarks || '',
            來源: x.source === 'admin' ? '後台' : '客戶', 建立時間: minute(x.createdAt), 預約代碼: x.bookingCode || '',
          };
        });
      return { rows };
    },
  },
  {
    name: 'booking_changes', label: '查詢改期與取消紀錄',
    description: '查預約的改期紀錄（含可還原的紀錄編號）與取消紀錄。期間指「異動發生的日期」。',
    requires: VIEW,
    parameters: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['改期', '取消', '全部'], title: '種類' },
        unitId: { type: 'string', title: '戶別' }, dateFrom: dateParam('異動日起'), dateTo: dateParam('異動日迄'),
      },
    },
    handler: async (ctx, a) => {
      const within = d => (!a.dateFrom || d >= a.dateFrom) && (!a.dateTo || d <= a.dateTo);
      const kind = a.kind || '全部';
      const rows = [];
      for (const x of await loadAppointments(ctx, { unitId: a.unitId })) {
        const base = { 預約編號: x.id, 戶別: x.unitId, 預約項目: x.bookingType, 預約人: x.bookerName || '' };
        if (kind !== '取消') {
          for (const e of x.scheduleHistory || []) {
            if (!within(day(e.at))) continue;
            rows.push({ ...base, 異動: e.restored ? '還原' : '改期', 異動時間: minute(e.at), 操作人: e.by || '', 原日期時段: `${e.fromDate} ${e.fromTime}`, 新日期時段: `${e.toDate} ${e.toTime}`, 紀錄編號: e.id });
          }
        }
        if (kind !== '改期' && x.status === '取消' && within(day(x.cancelledAt))) {
          rows.push({ ...base, 異動: '取消', 異動時間: minute(x.cancelledAt), 操作人: '', 原日期時段: `${day(x.appointmentDate)} ${x.appointmentTimeSlot || ''}`, 新日期時段: '', 紀錄編號: '' });
        }
      }
      rows.sort((x, y) => y.異動時間.localeCompare(x.異動時間));
      return { rows, note: '改期紀錄每筆預約保留最近 20 次；取消紀錄不含操作人' };
    },
  },
  {
    name: 'booking_batches', label: '查詢預約批次',
    description: '查各預約批次的開放狀態、申請與可約日期期間、名額模式、剩餘名額（今天之後）、指派戶數，以及預約系統總開關狀態。',
    requires: EDIT,
    handler: async ctx => {
      const [project, all, appointments, households] = await Promise.all([
        projectData(ctx), byProject(ctx, 'bookingBatches'),
        ctx.db.collection('appointments').where('projectId', '==', ctx.projectId).where('status', '==', '預約中').get(),
        byProject(ctx, 'households'),
      ]);
      const batches = all.filter(b => !b.isDeleted);
      const rules = await batchRules(ctx, new Set(batches.map(b => b.id)));
      const booked = appointments.docs.map(d => d.data()).filter(x => !x.isDeleted);
      const rows = batches.map(b => {
        const mine = booked.filter(x => matchesScope(x, b, project.bookingCapacityGroups || []));
        let capacity = 0; let used = 0;
        for (const [date, slots] of Object.entries(rules.get(b.id) || {})) {
          if (date <= today() || (b.bookingStart && date < b.bookingStart) || (b.bookingEnd && date > b.bookingEnd)) continue;
          for (const [time, raw] of Object.entries(slots)) {
            const cap = Number(slotOf(raw).capacity) || 0;
            const n = mine.filter(x => day(x.appointmentDate) === date && x.appointmentTimeSlot === time).length;
            capacity += cap; used += Math.min(n, cap);
          }
        }
        const units = households.filter(h => String(batchCodeOf(h, b.bookingType)).trim() === String(b.batchCode || '').trim());
        return {
          批次編號: b.id, 預約項目: b.bookingType, 批次代號: b.batchCode || '', 批次狀態: batchStatus(b, project),
          批次開放: { open: '手動開放', closed: '手動截止' }[getBatchOpenOverride(b)] || '依時間',
          客戶可見: project.pageSettingsByItem?.[b.bookingType]?.visibleToCustomer === false ? '否' : '是',
          預約開放時間: minute(parseBatchDate(b.applicationStart)), 預約結束時間: minute(parseBatchDate(b.applicationEnd)),
          可預約起始日: b.bookingStart || '', 可預約結束日: b.bookingEnd || '',
          名額模式: b.quotaMode === 'isolated' ? '獨立名額' : '共用名額',
          總名額: capacity, 剩餘名額: capacity - used, 指派戶數: units.length,
          子項目總名額: (b.subOptionTotalLimits || []).map(q => `${q.method}－${q.subOption} ${q.limit}`).join('、'),
        };
      }).sort((x, y) => `${x.預約項目}${x.批次代號}`.localeCompare(`${y.預約項目}${y.批次代號}`, 'zh-Hant', { numeric: true }));
      const system = project.isPublished === true ? '啟用中' : '已關閉';
      const schedule = project.enableScheduledPublish ? `，定時開關 ${minute(project.publishStartTime) || '未設定'} ～ ${minute(project.publishEndTime) || '未設定'}` : '';
      return { rows, note: `預約系統總開關：${system}${schedule}。名額只算今天之後的日期` };
    },
  },
  {
    name: 'booking_slots', label: '查詢時段名額',
    description: '查日期區間內各時段名額使用。給 batchCode 或 unitId（戶別所屬批次）時列出該批次每天每時段的方式限額與剩餘；都沒給時列出時間表的每日名額摘要（依預約項目）。新增或改期前用它找有名額的時段。',
    requires: VIEW,
    parameters: {
      type: 'object',
      properties: {
        dateFrom: dateParam('日期起'), dateTo: dateParam('日期迄'),
        bookingType: { type: 'string', title: '預約項目' }, batchCode: { type: 'string', title: '批次代號' }, unitId: { type: 'string', title: '戶別' },
      },
      required: ['dateFrom', 'dateTo'],
    },
    handler: async (ctx, a) => {
      if (!a.batchCode && !a.unitId) {
        const summary = await computeDailyQuota(ctx.db, ctx.projectId, a.dateFrom, a.dateTo);
        const rows = Object.entries(summary).sort().flatMap(([date, groups]) => groups
          .filter(g => !a.bookingType || g.types.includes(a.bookingType))
          .flatMap(g => g.slots.map(s => ({ 日期: date, 預約項目: g.label, 時段: s.time, 名額: s.capacity, 已約: s.booked, 剩餘: Math.max(s.capacity - s.booked, 0) }))));
        return { rows, note: '已約含預約中與已完成（同時間表名額摘要）' };
      }
      const [project, all] = await Promise.all([projectData(ctx), byProject(ctx, 'bookingBatches')]);
      let batches = all.filter(b => !b.isDeleted && (!a.bookingType || b.bookingType === a.bookingType));
      if (a.unitId) {
        const household = (await ctx.db.collection('households').doc(`${ctx.projectId}_${a.unitId}`).get()).data();
        if (!household) return { error: `找不到戶別 ${a.unitId}` };
        batches = batches.filter(b => b.batchCode && b.batchCode === batchCodeOf(household, b.bookingType));
      }
      if (a.batchCode) batches = batches.filter(b => b.batchCode === a.batchCode);
      if (!batches.length) return { rows: [], note: '沒有對應的批次（戶別可能尚未指派批次）' };
      const [rules, appointments] = await Promise.all([batchRules(ctx, new Set(batches.map(b => b.id))), loadAppointments(ctx, { dateFrom: a.dateFrom, dateTo: a.dateTo })]);
      const booked = appointments.filter(x => x.status === '預約中' && !x.isDeleted);
      const rows = batches.flatMap(b => Object.entries(rules.get(b.id) || {})
        .filter(([date]) => date >= a.dateFrom && date <= a.dateTo)
        .flatMap(([date, slots]) => Object.entries(slots).map(([time, raw]) => {
          const slot = slotOf(raw);
          const same = booked.filter(x => day(x.appointmentDate) === date && x.appointmentTimeSlot === time && matchesScope(x, b, project.bookingCapacityGroups || []));
          return {
            日期: date, 預約項目: b.bookingType, 批次代號: b.batchCode, 時段: time, 名額: Number(slot.capacity) || 0, 已約: same.length,
            剩餘: Math.max((Number(slot.capacity) || 0) - same.length, 0), 開放方式: methodText(slot), 子項目限額: subText(slot),
          };
        })))
        .sort((x, y) => `${x.日期}${x.時段}${x.批次代號}`.localeCompare(`${y.日期}${y.時段}${y.批次代號}`));
      return { rows, note: '已約只算「預約中」' };
    },
  },
  {
    name: 'booking_unbooked_units', label: '查詢未預約戶別',
    description: '查某預約項目（例如初驗、交屋）尚未預約的戶別。「未預約」＝沒有預約中或已完成的紀錄。',
    requires: VIEW,
    parameters: {
      type: 'object',
      properties: {
        bookingType: { type: 'string', title: '預約項目' }, batchCode: { type: 'string', title: '批次代號' },
        onlyAssigned: { type: 'boolean', title: '只列已指派批次的戶別' },
      },
      required: ['bookingType'],
    },
    handler: async (ctx, a) => {
      const [households, appointments] = await Promise.all([byProject(ctx, 'households'), byProject(ctx, 'appointments')]);
      const booked = new Set(appointments.filter(x => !x.isDeleted && x.status !== '取消' && x.bookingType === a.bookingType).map(x => x.unitId));
      const rows = households.filter(h => !booked.has(h.unitId))
        .map(h => ({ h, code: batchCodeOf(h, a.bookingType) }))
        .filter(({ code }) => (!a.batchCode || code === a.batchCode) && (!a.onlyAssigned || code))
        .sort((x, y) => String(x.h.unitId).localeCompare(String(y.h.unitId), 'zh-Hant', { numeric: true }))
        .map(({ h, code }) => ({
          戶別: h.unitId, 棟別: h.building || '', 批次代號: code, 預約系統開關: h.showInMenu === true ? '開啟' : '關閉',
          買方姓名: h.buyerName || '', 買方電話: h.buyerPhone || '', 銷售人員: text(h.salesperson),
        }));
      return { rows };
    },
  },
  {
    name: 'booking_staff', label: '查詢驗屋人員',
    description: '查驗屋人員名單、排休，或期間內各人員的預約工作量。',
    requires: VIEW,
    parameters: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['名單', '排休', '工作量'], title: '查什麼' },
        dateFrom: dateParam('日期起'), dateTo: dateParam('日期迄'), staffName: { type: 'string', title: '人員' },
      },
      required: ['view'],
    },
    handler: async (ctx, a) => {
      const match = name => !a.staffName || name === a.staffName;
      if (a.view === '名單') return { rows: ((await projectData(ctx)).inspectionStaff || []).filter(match).map(name => ({ 驗屋人員: name })) };
      if (a.view === '排休') {
        const rows = (await byProject(ctx, 'inspectorLeaves'))
          .filter(x => (!a.dateFrom || x.date >= a.dateFrom) && (!a.dateTo || x.date <= a.dateTo) && (x.kind === 'note' ? !a.staffName : match(x.staffName)))
          .sort((x, y) => x.date.localeCompare(y.date))
          .map(x => ({ 日期: x.date, 驗屋人員: x.staffName || '', 類型: x.kind === 'note' ? '備註' : { am: '上休', pm: '下休', full: '休假' }[x.type] || x.type, 備註: x.note || '' }));
        return { rows };
      }
      const rows = (await loadAppointments(ctx, a)).filter(x => !x.isDeleted && x.status !== '取消').flatMap(x => {
        const names = String(x.inspectors || '').split(',').filter(Boolean);
        return (names.length ? names : ['（未指派）']).filter(match).map(name => ({ 驗屋人員: name, 日期: day(x.appointmentDate), 時段: x.appointmentTimeSlot || '', 戶別: x.unitId, 預約項目: x.bookingType, 狀態: x.status }));
      }).sort((x, y) => `${x.驗屋人員}${x.日期}${x.時段}`.localeCompare(`${y.驗屋人員}${y.日期}${y.時段}`, 'zh-Hant'));
      return { rows, note: '一筆多位人員各算一次；統計件數用 analyze_data 依「驗屋人員」分組' };
    },
  },
  {
    name: 'booking_calendar_notes', label: '查詢行事曆備註與假日',
    description: '查日期區間內的行事曆備註與國定假日（含補假）。',
    requires: VIEW,
    parameters: { type: 'object', properties: { dateFrom: dateParam('日期起'), dateTo: dateParam('日期迄') }, required: ['dateFrom', 'dateTo'] },
    handler: async (ctx, a) => {
      const within = d => d >= a.dateFrom && d <= a.dateTo;
      const first = Number(a.dateFrom.slice(0, 4));
      const years = Array.from({ length: Math.max(0, Math.min(Number(a.dateTo.slice(0, 4)) - first + 1, 3)) }, (_, i) => first + i);
      const [notes, holidays] = await Promise.all([byProject(ctx, 'calendarNotes'), holidaysOf(years)]);
      const rows = [
        ...notes.filter(n => within(n.date)).map(n => ({ 日期: n.date, 類型: '行事曆備註', 內容: n.note || '', 備註群組: n.groupId || n.id })),
        ...Object.entries(holidays).filter(([d]) => within(d)).map(([d, name]) => ({ 日期: d, 類型: '國定假日', 內容: name, 備註群組: '' })),
      ].sort((x, y) => x.日期.localeCompare(y.日期));
      return { rows };
    },
  },
  {
    name: 'booking_settings', label: '查詢預約系統設定',
    description: '查預約系統設定：總開關與一般設定、預約項目與方式（子項目、授權流程、額外欄位）、某項目的預約頁文字與附件、驗屋報告提醒。修改設定或新增預約前先查。',
    requires: EDIT,
    parameters: {
      type: 'object',
      properties: {
        section: { type: 'string', enum: ['一般', '預約項目', '預約頁', '報告提醒'], title: '區塊' },
        bookingType: { type: 'string', title: '預約項目（查預約頁時）' },
      },
      required: ['section'],
    },
    handler: async (ctx, a) => {
      const p = await projectData(ctx);
      if (a.section === '預約項目') {
        const rows = menuOf(p).flatMap(item => (item.methods?.length ? item.methods.filter(m => !m.deleted) : [{}]).map(m => ({
          預約項目: item.title, 選擇方式: m.title || '', 子項目: text(m.subOptions || []), 授權流程: m.triggerAuthFlow ? '啟用' : '',
          詢問本人到場: m.askOwnerPresence ? '啟用' : '', 額外欄位: (m.customFields || []).filter(f => !f.deleted).map(f => f.label).filter(Boolean).join('、'),
          客戶可見: p.pageSettingsByItem?.[item.title]?.visibleToCustomer === false ? '否' : '是',
        })));
        const removed = (p.bookingMenu || []).flatMap(i => (i.deleted ? [i.title] : (i.methods || []).filter(m => m.deleted).map(m => `${i.title}／${m.title}`)));
        return { rows, note: removed.length ? `已刪除（可復原）：${removed.join('、')}` : undefined };
      }
      if (a.section === '預約頁') {
        const titles = a.bookingType ? [a.bookingType] : menuOf(p).map(i => i.title);
        return {
          頁面: titles.map(title => {
            const ps = p.pageSettingsByItem?.[title] || {};
            const intro = ps.intro || {};
            return {
              預約項目: title, 大標題: ps.pageTitle || p.pageTitle || '', 招呼語: intro.greeting || '', 內文: intro.body || '',
              預約說明: intro.alert || {}, 日期選擇提醒: intro.datePickerReminder || {}, 聯絡資訊: intro.contact || {}, 頁尾文字: intro.footer || '',
              結束語: intro.closingText || '', 常見問答: intro.faq || [],
              附件: intro.showAttachments ? (p.attachmentLibrary || []).filter(f => (intro.selectedAttachmentPaths || []).includes(f.path)).map(f => f.name) : [],
            };
          }),
          附件庫: (p.attachmentLibrary || []).map(f => f.name),
        };
      }
      if (a.section === '報告提醒') {
        const r = p.reportSettings || {};
        return {
          啟用上傳驗屋報告: p.showReportUploadButton === true, 每日提醒: r.uploadReminderSchedule || {}, 驗屋後天數: r.uploadReminderDays || [],
          提醒對象: r.uploadReminderConditions || [], 主旨: r.uploadReminderEmail?.subject || '', 內文: r.uploadReminderEmail?.body || '',
          未下載通知排程: r.notDownloadedReminderSchedule || {},
        };
      }
      return {
        預約系統總開關: p.isPublished === true ? '啟用中' : '已關閉', 定時開關: p.enableScheduledPublish === true,
        自動開啟時間: minute(p.publishStartTime), 自動關閉時間: minute(p.publishEndTime),
        驗證碼機制: p.validateId || 'OFF', 檢查重複預約: p.checkDuplicate || 'OFF', 啟用上傳驗屋報告: p.showReportUploadButton === true,
        LOGO尺寸: p.logoSize || 'medium', 名額共用群組: (p.bookingCapacityGroups || []).map(g => g.types), 驗屋人員: p.inspectionStaff || [],
        預約網址: `https://anxismart.com/#/booking/${ctx.projectId}`,
      };
    },
  },
];
