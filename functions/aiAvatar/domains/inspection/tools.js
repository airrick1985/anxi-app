// AI 分身／驗屋與交屋：查詢工具
const { REQUIRES, toDay, plain, docs, byProject, loadMeta, loadHouseholds, byUnitOrder } = require('./shared');

const UNIT_PARAMS = {
  unitIds: { type: 'array', items: { type: 'string' }, description: '戶號，例如 ["A-3"]；不填＝全部' },
  building: { type: 'string', description: '棟別' },
};
const params = (extra = {}) => ({ type: 'object', properties: { ...UNIT_PARAMS, ...extra } });

const slash = v => (v ? String(v).replace(/-/g, '/') : v);
const show = (f, value) => (f.type === 'bool' ? (value ? '是' : '否') : f.type === 'date' || f.booking?.prop === 'date' ? slash(value) : value);

/** 看得到的欄位才放進列裡 */
const identity = (meta, h) => ({
  戶號: h.unitId,
  ...(meta.visible('building') ? { 棟別: h.building ?? null } : {}),
  ...(meta.visible('buyerName') ? { 買方姓名: h.buyerName ?? null } : {}),
});

/** 交屋結算的計算欄也受欄位權限限制 */
function dropHidden(meta, rows) {
  const hidden = meta.m.calcColumns.SETTLE_CALC_FIELDS.filter(f => !meta.visible(f.key)).map(f => f.label);
  if (hidden.includes('利息補貼(元)')) hidden.push('利息補貼算式');
  return rows.map(row => Object.fromEntries(Object.entries(row).filter(([k]) => !hidden.includes(k))));
}

async function listFields(ctx) {
  const meta = await loadMeta(ctx);
  const rows = meta.fields.filter(f => meta.visible(f.key)).map(f => ({
    欄位: f.label, 分組: f.group,
    類型: { bool: '開關', date: '日期', number: '數字', select: '下拉', people: '多人姓名', derived: '唯讀' }[f.type] || '文字',
    可修改: f.editable && meta.level(f.key) === 'edit' ? '是' : '否',
    選項: f.options?.join('、') || null,
    自訂欄位: f.custom ? '是' : null,
  }));
  return { rows, note: '修改戶別時欄位名稱照「欄位」填寫' };
}

async function households(ctx, args) {
  const meta = await loadMeta(ctx);
  const { list, note } = await loadHouseholds(ctx, meta, args);
  const wanted = args.columns?.length ? args.columns : null;
  let columns = meta.fields.filter(f => meta.visible(f.key) && f.key !== 'unitId');
  if (wanted) columns = columns.filter(f => wanted.includes(f.label));
  else if (!args.includeBooking) columns = columns.filter(f => !f.booking);
  const unknown = (wanted || []).filter(n => n !== '戶號' && !columns.some(f => f.label === n));
  const rows = list.map(h => ({ 戶號: h.unitId, ...Object.fromEntries(columns.map(f => [f.label, show(f, meta.m.fields.readFieldValue(f, h, toDay))])) }));
  return { rows, columns: ['戶號', ...columns.map(f => f.label)], note: [note, unknown.length ? `沒有或無權查看的欄位：${unknown.join('、')}` : ''].filter(Boolean).join('；') || undefined };
}

async function handoverProgress(ctx, args) {
  const meta = await loadMeta(ctx);
  const { list, note } = await loadHouseholds(ctx, meta, args);
  const board = meta.m.board.buildHandoverBoard(list, meta.config, new Date(toDay(new Date())), meta.customDefs);
  const statusLabel = new Map(board.statusList.map(s => [s.key, s.label]));
  const rows = board.units.map(u => ({
    ...identity(meta, u.household),
    目前狀態: statusLabel.get(u.status) || u.status,
    下次預約日: u.nextDate ? slash(toDay(u.nextDate)) : null,
    ...Object.fromEntries(board.stages.map(s => {
      const p = u.progress[s.key] || {};
      const date = p.booked ? p.nextDate : p.lastDate;
      const text = s.virtual ? null : `${p.booked ? '已預約' : p.done ? '已完成' : '未預約'}${date ? ` ${slash(toDay(date))}` : ''}`;
      return [s.label || s.key, text];
    }).filter(([, v]) => v !== null)),
    交屋開關: meta.m.board.isHandoverOn(u.household) ? '是' : '否',
  }));
  return { rows, note };
}

async function areaSettlement(ctx, args) {
  const meta = await loadMeta(ctx);
  const { list, note } = await loadHouseholds(ctx, meta, args, { bookings: false });
  const settings = meta.m.area.resolveAreaSettings(meta.config.areaSettlement || {}, ctx.projectName);
  const see = (key, value) => (meta.visible(key) ? value : null);
  const rows = meta.m.area.buildAreaUnits(list, settings).map(u => ({
    ...identity(meta, u.household),
    '合約主建物(㎡)': see('areaSettleContractMain', u.contract.main), '權狀主建物(㎡)': see('areaSettleDeedMain', u.deed.main),
    '合約陽台(㎡)': see('areaSettleContractBalcony', u.contract.balcony), '權狀陽台(㎡)': see('areaSettleDeedBalcony', u.deed.balcony),
    '合約公設(㎡)': see('areaSettleContractCommon', u.contract.common), '權狀公設(㎡)': see('areaSettleDeedCommon', u.deed.common),
    '房地總價(元)': see('areaSettleTotalPrice', u.totalPrice), '車位價(元)': see('areaSettleParkingPrice', u.parkingPrice),
    '面積找補金額(元)': u.calc?.sum.amount ?? null,
    '面積找補實收(元)': u.calc?.pay ?? null,
    缺少資料: u.missing.join('、') || null,
  }));
  return { rows: dropHidden(meta, rows), note: [note, `實收比例 ${settings.payPct}%、找補上限 ${settings.capPct}%；金額正數＝買方補、負數＝退買方`].filter(Boolean).join('；') };
}

async function settlement(ctx, args) {
  const meta = await loadMeta(ctx);
  const { list, note } = await loadHouseholds(ctx, meta, args);
  const { settle, area } = meta.m;
  const areaSettings = area.resolveAreaSettings(meta.config.areaSettlement || {}, ctx.projectName);
  const settings = settle.resolveSettleSettings(meta.config.handoverSettlement, ctx.projectName);
  const areaById = new Map(area.buildAreaUnits(list, areaSettings).map(u => [u.docId, u]));
  const units = settle.buildSettleUnits(list, settings, { bookingType: settle.handoverBookingType(meta.config) });
  const rows = units.map(u => {
    const statement = settle.buildStatement(areaById.get(u.docId) || null, u, areaSettings);
    const loan = u.loan;
    const item = type => u.tax.byType[type];
    const missingText = statement.missing.map(x => `${x.label}（缺：${x.reasons.join('、')}）`).join('；');
    return {
      ...identity(meta, u.household),
      交屋日: meta.visible('handoverDate') && u.handover.date ? slash(toDay(u.handover.date)) : null,
      交屋日來源: u.handover.source === 'booking' ? '交屋預約' : u.handover.source ? '總表' : null,
      利息補貼天數: loan.status === 'ok' ? loan.days : null,
      '利息補貼(元)': loan.status === 'none' ? 0 : loan.amount,
      利息補貼算式: loan.status === 'ok' ? (loan.fixed ? '指定金額' : settle.loanFormulaText(loan)) : loan.status === 'none' ? '不補貼' : `缺：${loan.missing.join('、')}`,
      '地價稅找補(元)': item('land')?.signed ?? null,
      '房屋稅找補(元)': item('house')?.signed ?? null,
      '面積找補實收(元)': areaById.get(u.docId)?.calc?.pay ?? null,
      '交屋結算淨額(元)': statement.ready ? statement.total : null,
      結算單: !statement.ready ? '資料不足' : statement.missing.length ? '部分項目未列入' : '可產出',
      未列入項目: missingText || null,
    };
  });
  const periods = settings.tax.periods.map(p => `${settle.taxColumnLabel(p)}（編號 ${p.id}，${slash(p.start)}–${slash(p.end)}${p.paidDate ? `，繳納 ${slash(p.paidDate)}` : ''}）`);
  return {
    rows: dropHidden(meta, rows),
    note: [note, '淨額正數＝買方補繳、負數＝建商補貼', `利息基準 ${meta.m.settle.LOAN_BASES.find(b => b.key === settings.loan.basis)?.label}、房屋比例 ${settings.loan.housePct}%`, periods.length ? `課稅期間：${periods.join('；')}` : '尚未設定課稅期間'].filter(Boolean).join('；'),
  };
}

const RECORD_FILTERS = ['status', 'category', 'subCategory', 'area', 'phase', 'progress', 'level', 'inspectorName'];

async function records(ctx, args) {
  let q = byProject(ctx, 'inspectionRecords').where('isDeleted', '==', args.deleted === true);
  if (args.unitIds?.length === 1) q = q.where('unitId', '==', args.unitIds[0]);
  const [recordSnap, householdSnap] = await Promise.all([q.get(), byProject(ctx, 'households').get()]);
  let list = docs(recordSnap);
  // 單戶查無時退回整案以寬鬆比對（A-3 = A-03）
  if (!list.length && args.unitIds?.length === 1) list = docs(await byProject(ctx, 'inspectionRecords').where('isDeleted', '==', args.deleted === true).get());
  const { fields } = await require('./shared').calc();
  const wanted = args.unitIds?.length ? new Set(args.unitIds.map(fields.looseUnitKey)) : null;
  const buildingOf = new Map(docs(householdSnap).map(h => [fields.looseUnitKey(h.unitId), h.building || null]));
  const rows = list.map(r => ({
    record: r,
    unitId: r.unitId,
    building: buildingOf.get(fields.looseUnitKey(r.unitId)) || null,
    day: r.inspectionDate ? toDay(r.inspectionDate) : null,
  })).filter(x => (!wanted || wanted.has(fields.looseUnitKey(x.unitId)))
    && (!args.building || String(x.building || '').includes(String(args.building).replace(/棟$/, '')))
    && (!args.dateFrom || (x.day && x.day >= args.dateFrom.replace(/\//g, '-')))
    && (!args.dateTo || (x.day && x.day <= args.dateTo.replace(/\//g, '-')))
    && RECORD_FILTERS.every(k => !args[k] || x.record[k] === args[k])
    && (!args.keyword || String(x.record.description || '').includes(args.keyword)))
    .sort((a, b) => byUnitOrder(a, b) || String(b.day || '').localeCompare(String(a.day || '')))
    .map(({ record: r, building, day }) => ({
      戶號: r.unitId, 棟別: building, 驗屋日期: slash(day), 驗屋階段: r.phase || null, 區域: r.area || null,
      工程種類: r.category || null, 細項: r.subCategory || null, 狀態: r.status || null, 缺失等級: r.level || null, 進度: r.progress || null,
      說明: r.description || null, 驗屋人員: r.inspectorName || null, 照片數: (r.photos || []).length,
      顯示於報告: r.customerView === false ? '否' : '是', 客戶確認日: r.customerConfirmedAt ? slash(toDay(r.customerConfirmedAt)) : null,
      紀錄編號: r._docId,
    }));
  return { rows, note: args.deleted ? '資源回收桶中的紀錄' : undefined };
}

const OPTION_TYPES = { phase: '檢查階段', area: '區域', category: '工程種類', status: '狀態', level: '缺失等級', progress: '進度', quickReply: '快速回覆' };

async function options(ctx, args) {
  const snap = await byProject(ctx, 'inspectionOptions').get();
  const rows = docs(snap)
    .filter(o => OPTION_TYPES[o.type] && (!args.type || OPTION_TYPES[o.type] === args.type))
    .sort((a, b) => Object.keys(OPTION_TYPES).indexOf(a.type) - Object.keys(OPTION_TYPES).indexOf(b.type)
      || String(a.parentValue || '').localeCompare(String(b.parentValue || ''), 'zh-Hant') || (a.order || Infinity) - (b.order || Infinity))
    .map(o => ({ 類型: OPTION_TYPES[o.type], 名稱: o.value, 所屬工程種類: o.parentValue || null, 排序: o.order ?? null, 顏色: o.color || null }));
  return { rows };
}

async function buildings(ctx) {
  const ref = ctx.db.collection('projects').doc(ctx.projectId).collection('buildings');
  const list = docs(await ref.get()).sort((a, b) => String(a.buildingName || '').localeCompare(String(b.buildingName || ''), 'zh-Hant', { numeric: true }));
  const rows = [];
  for (const b of list) {
    const units = docs(await ref.doc(b._docId).collection('unitId').get()).map(u => u.unitId).filter(Boolean)
      .sort((x, y) => x.localeCompare(y, 'zh-Hant', { numeric: true }));
    if (!units.length) rows.push({ 棟別: b.buildingName, 戶號: null });
    else rows.push(...units.map(u => ({ 棟別: b.buildingName, 戶號: u })));
  }
  return { rows };
}

async function reportStatus(ctx, args) {
  const meta = await loadMeta(ctx);
  const { list, note } = await loadHouseholds(ctx, meta, args, { bookings: false });
  const see = key => meta.visible(key);
  const yes = v => (v === true ? '是' : '否');
  const rows = list.map(h => {
    const reports = (Array.isArray(h.inspectionReportUrl) ? h.inspectionReportUrl : []).filter(r => r?.url);
    return {
      戶號: h.unitId, ...(see('building') ? { 棟別: h.building ?? null } : {}),
      ...(see('inspectionReportUrl') ? {
        報告數: reports.length,
        已下載數: reports.filter(r => String(r.name || '').includes('已下載')).length,
        報告檔名: reports.map(r => r.name).join('、') || null,
      } : {}),
      ...(see('initialReportUploadSwitch') ? { 初驗報告上傳開關: yes(h.initialReportUploadSwitch) } : {}),
      ...(see('reInspectionReportUploadSwitch') ? { 複驗報告上傳開關: yes(h.reInspectionReportUploadSwitch) } : {}),
      ...(see('inspectionReportFolderUrl') ? { 驗屋報告資料夾: h.inspectionReportFolderUrl || null } : {}),
    };
  });
  // 只有報告管理權限的人，報告管理頁沒有匯出
  return { rows, noExport: !ctx.access.hasSystem(ctx.projectId, '驗屋預約管理-修改'), note: [note, '報告檔名含「(已下載)」「(作廢)」代表處理狀態'].filter(Boolean).join('；') };
}

async function customerMessages(ctx, args) {
  const meta = await loadMeta(ctx);
  if (!meta.visible('customerMessages')) return { rows: [], note: '您沒有查看「客戶回傳」欄位的權限' };
  const { list, note } = await loadHouseholds(ctx, meta, args, { bookings: false });
  const rows = list.flatMap(h => (Array.isArray(h.customerMessages) ? h.customerMessages : []).map(msg => ({
    ...identity(meta, h),
    日期: msg.createdAt?.seconds ? slash(toDay(new Date(msg.createdAt.seconds * 1000))) : slash(msg.createdAt),
    功能: msg.functionName || null,
    內容: Object.values(msg.data || {}).map(v => (typeof v === 'object' ? JSON.stringify(v) : v)).join('、') || null,
    附件數: (msg.attachments || []).length,
    狀態: msg.isDeleted ? '已刪除' : msg.status === 'read' ? '已讀' : '未讀',
    訊息編號: msg.id,
  })));
  return { rows, note };
}

async function columnAccess(ctx) {
  const meta = await loadMeta(ctx);
  const entries = Object.entries(meta.config.householdColumnAccess || {});
  const names = new Map(await Promise.all(entries.map(async ([key]) => [key, (await ctx.db.collection('users').doc(key).get()).data()?.name || key])));
  const label = new Map(meta.fields.map(f => [f.key, f.label]));
  const list = keys => (keys || []).map(k => label.get(k) || k).join('、') || null;
  return { noExport: true, rows: entries.map(([key, e]) => ({ 人員: names.get(key), 僅檢視欄位: list(e.readonly), 隱藏欄位: list(e.hidden) })), note: entries.length ? '沒有列出的人全部欄位可編輯' : '目前所有人全部欄位可編輯' };
}

const t = (name, label, description, requires, handler, parameters = params()) => ({ name, label, description, requires, handler, parameters });

module.exports = [
  t('inspection_household_fields', '查詢戶別欄位', '戶別資料總表有哪些欄位（含自訂欄位）、類型、選項、本人能否修改。修改戶別或 Excel 對應欄位前使用。', REQUIRES.grid, listFields, { type: 'object', properties: {} }),
  t('inspection_households', '查詢戶別資料', '驗屋戶別資料總表：買方、電話、車位、門牌、批次、開關、自訂欄位、面積找補與交屋結算的輸入欄。columns 指定欄位名稱；includeBooking＝加上各預約項目日期時段。銷控（售價、銷售狀態）不在這裡。', REQUIRES.grid, households,
    params({ keyword: { type: 'string', description: '任一欄位包含的文字，例如姓名、電話、車位' }, columns: { type: 'array', items: { type: 'string' } }, includeBooking: { type: 'boolean' } })),
  t('inspection_handover_progress', '查詢交屋進度', '交屋控管表：每戶目前狀態、各進度項目（初驗、複驗、交屋等）預約或完成日期、交屋開關。統計各狀態戶數時用 analyze_data。', REQUIRES.grid, handoverProgress),
  t('inspection_area_settlement', '查詢面積找補', '每戶合約與權狀面積、找補金額、實收金額、缺少的資料。', REQUIRES.settle, areaSettlement),
  t('inspection_settlement', '查詢交屋結算', '每戶交屋日、利息補貼、地價稅與房屋稅找補、結算淨額、結算單能否產出與缺少資料；note 含課稅期間編號。', REQUIRES.settle, settlement),
  t('inspection_records', '查詢驗屋紀錄', '驗屋缺失紀錄。可查某戶完整紀錄或整案；依棟別、分類、狀態、進度統計時查出後用 analyze_data。deleted＝資源回收桶。紀錄編號供修改使用。', REQUIRES.console, records,
    params({ status: { type: 'string' }, category: { type: 'string', description: '工程種類' }, subCategory: { type: 'string' }, area: { type: 'string' }, phase: { type: 'string', description: '驗屋階段' }, progress: { type: 'string' }, level: { type: 'string' }, inspectorName: { type: 'string' }, dateFrom: { type: 'string', description: 'YYYY-MM-DD' }, dateTo: { type: 'string' }, keyword: { type: 'string', description: '說明包含的文字' }, deleted: { type: 'boolean' } })),
  t('inspection_options', '查詢驗屋分類項目', '建案的檢查階段、區域、工程種類與細項、狀態、缺失等級、進度、快速回覆。新增或修改驗屋紀錄、調整分類前使用。', REQUIRES.console, options,
    { type: 'object', properties: { type: { type: 'string', enum: Object.values(OPTION_TYPES) } } }),
  t('inspection_buildings', '查詢棟戶別設定', '驗屋系統的棟別與戶號清單（驗屋紀錄頁的選單來源）。', REQUIRES.config, buildings, { type: 'object', properties: {} }),
  t('inspection_report_status', '查詢驗屋報告', '每戶驗屋報告上傳狀態：報告數、是否已下載或作廢、上傳開關、資料夾連結。沒有上傳＝報告數 0。', REQUIRES.report, reportStatus),
  t('inspection_customer_messages', '查詢客戶回傳', '戶別資料總表「客戶回傳」的訊息內容與附件數。', REQUIRES.grid, customerMessages),
  t('inspection_column_access', '查詢欄位權限', '戶別資料總表各人員被限制的欄位（僅檢視／隱藏）。', REQUIRES.manage, columnAccess, { type: 'object', properties: {} }),
];
