// 全案繳款總表、下載 Excel 前的期款試算資料
const { classifySalesStatus } = require('../utils/salesStatusGroups');
const { dealTotalWan } = require('../utils/dealTotal');
const { normalizeSalespersons } = require('../utils/salesperson');
const { paymentRecordVersion } = require('../utils/paymentRecordStatus');
const { col, text, isDocId, toIso } = require('../customerCare/db');
const { statusOverrides, isCustomer, bindingMap, lineState } = require('../customerCare/units');

const BASE_FIELDS = [
  'unitId', 'building', 'floor', 'buyerName', 'buyerPhone', 'salesperson', 'salesStatus_backend', 'paymentRecords', 'driveFolderUrl', 'price_transaction_house', 'price_transaction_total',
];
const PLAN_FIELDS = ['contractType', 'price_package_deal', 'isFirstTimeBuyer', 'isPreferredPayment', 'usePreferredPayment', 'propertyType', 'layout', 'contractDocData.manualRows', 'contractDocData.decorationManualRows'];

const natural = (a, b) => String(a).localeCompare(String(b), 'zh-Hant', { numeric: true });
const toYuan = wan => Math.round((Number(wan) || 0) * 10000);

/** 客服：已簽約的客戶。銷控：已簽約，或還沒簽約但已有繳款紀錄（例如訂金） */
function inScope(household, overrides, via) {
  if (isCustomer(household, overrides)) return true;
  const status = household.salesStatus_backend;
  return via === 'sales' && !!status && classifySalesStatus(status) !== 'released' && (household.paymentRecords || []).length > 0;
}

/**
 * @param {{ forImport?: boolean, plan?: boolean }} options forImport：保留原始紀錄供比對，並放寬到有買方的戶別；plan：附上期款試算需要的欄位
 */
async function listUnits(db, ctx, { forImport = false, plan = false } = {}) {
  const { projectId, via } = ctx;
  const byProject = name => db.collection(name).where('projectId', '==', projectId);
  const [households, parkings, overrides] = await Promise.all([
    byProject('salesHouseholds').select(...BASE_FIELDS, ...(plan ? PLAN_FIELDS : [])).get(), byProject('salesParkings').get(), statusOverrides(db, projectId),
  ]);
  const spots = parkings.docs.map(d => d.data());
  const eligible = h => inScope(h, overrides, via) || (forImport && via === 'sales' && !!h.salesStatus_backend && classifySalesStatus(h.salesStatus_backend) !== 'released' && !!text(h.buyerName));
  return households.docs.map(d => d.data()).filter(h => isDocId(text(h.unitId)) && eligible(h)).map(h => ({
    unitId: text(h.unitId), building: text(h.building), floor: text(h.floor), buyerName: text(h.buyerName), buyerPhone: text(h.buyerPhone), salesperson: normalizeSalespersons(h.salesperson),
    driveFolderUrl: text(h.driveFolderUrl), dealYuan: toYuan(dealTotalWan(h, spots)), records: (h.paymentRecords || []).filter(Boolean),
    ...(plan ? {
      contractType: text(h.contractType), packageHouseWan: Number(h.price_package_deal) || 0, isFirstTimeBuyer: h.isFirstTimeBuyer !== false, isPreferredPayment: (typeof h.isPreferredPayment === 'boolean' ? h.isPreferredPayment : h.usePreferredPayment) === true,
      propertyType: text(h.propertyType) || text(h.layout) || '住家', contractDocData: h.contractDocData || null,
    } : {}),
  })).sort((a, b) => natural(a.unitId, b.unitId));
}

const presentRecord = r => ({
  id: r.id || '', period: text(r.period), note: text(r.note), expectedDate: r.expectedDate || '', expectedAmount: Number(r.expectedAmount) || null, date: r.date || '', amount: Number(r.amount) || null,
  interest: Number(r.interest) || null, loan: r.loan || null, planSource: r.planSource || null, paidBy: r.paidBy || '', updatedAt: r.updatedAt || '', ver: paymentRecordVersion(r),
  file: r.file?.webViewLink ? { fileId: r.file.fileId, fileName: r.file.fileName || '憑證', webViewLink: r.file.webViewLink, mimeType: r.file.mimeType || '' } : null,
});

const isoMap = value => Object.fromEntries(Object.entries(value || {}).map(([k, v]) => [k, toIso(v?.at || v)]));

async function table(db, ctx) {
  const [units, careUnits, { channel, map }] = await Promise.all([
    listUnits(db, ctx), ctx.via === 'care' ? col.units(db, ctx.projectId).get() : { docs: [] }, bindingMap(db, ctx.projectId),
  ]);
  const care = new Map(careUnits.docs.map(d => [d.id, d.data()]));
  return {
    lineReady: !!channel,
    units: units.map(u => ({
      ...u, records: u.records.map(presentRecord), line: lineState(map.get(u.unitId)),
      ...(ctx.via === 'care' ? {
        assigneeKey: care.get(u.unitId)?.assigneeKey || null, assigneeName: care.get(u.unitId)?.assigneeName || '', remindPaused: care.get(u.unitId)?.remindPaused === true, reminded: isoMap(care.get(u.unitId)?.reminded),
      } : {}),
    })),
  };
}

/** 還沒有繳款紀錄的戶別，以及試算期款要用的範本 */
async function planData(db, ctx) {
  const [units, project, templates] = await Promise.all([
    listUnits(db, ctx, { plan: true, forImport: true }), db.collection('projects').doc(ctx.projectId).get(), db.collection('paymentTermTemplates').where('projectId', '==', ctx.projectId).get(),
  ]);
  const p = project.data() || {};
  return {
    units: units.filter(u => !u.records.length).map(({ records, driveFolderUrl, ...u }) => u),
    templates: templates.docs.map(d => ({ id: d.id, ...d.data() })).filter(t => t.enabled !== false)
      .map(({ id, templateName, paymentCategory, propertyType, buyerType, minPrice, maxPrice, items }) => JSON.parse(JSON.stringify({ id, templateName, paymentCategory, propertyType, buyerType, minPrice, maxPrice, items: items || [] }))),
    project: JSON.parse(JSON.stringify({ packageContractTypes: p.packageContractTypes, showPreferredPaymentInQuote: p.showPreferredPaymentInQuote, quoteFieldDefaults: p.quoteFieldDefaults })),
  };
}

module.exports = { listUnits, table, planData, presentRecord };
