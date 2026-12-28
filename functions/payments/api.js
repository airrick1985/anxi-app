// 繳款紀錄 API：銷控與簽約客戶管理共用（scope 為 sales 或 care，決定檢查哪個權限）

const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue } = require('firebase-admin/firestore');
const { interestOf, isPlannedRecord, paymentRecordVersion } = require('../utils/paymentRecordStatus');
const { dealTotalWan } = require('../utils/dealTotal');
const { getDb, isDocId, newId } = require('../customerCare/db');
const { requirePayments } = require('./access');
const { RecordError, FIELDS, mergeRecord, text, isBlank, labelOf } = require('./record');
const store = require('./store');
const loan = require('./loan');
const proof = require('./proof');
const importer = require('./importer');
const { table, planData } = require('./table');
const { boundLine, notifyPaid } = require('./notify');

const MAX_ITEMS = 300;
const SOURCES = ['manual', 'contract', 'balance', 'template'];
const uploadsRef = (db, projectId) => db.collection('projects').doc(projectId).collection('paymentUploads');

const pick = (fields) => {
  const source = fields && typeof fields === 'object' ? fields : {};
  return Object.fromEntries(FIELDS.filter(f => source[f] !== undefined).map(f => [f, source[f]]));
};
const options = ctx => ({ nowIso: new Date().toISOString(), by: ctx.user.name });

/** 找到要改的紀錄；ver 不同代表畫面上的內容已經過期 */
function findRecord(records, id, ver) {
  const current = records.find(r => r?.id && r.id === id);
  if (!current) throw store.notFound();
  if (ver && ver !== paymentRecordVersion(current)) throw new HttpsError('aborted', `「${labelOf(current)}」剛才被其他人修改過，請重新整理`, { reason: 'conflict' });
  return current;
}

const present = (result, extra = {}) => ({ records: result.records, logId: result.logId, changed: result.changes.length, ...extra });

/** 上傳後寫入失敗：檔案移到垃圾桶，不留下沒有紀錄的憑證 */
async function withUpload(file, write) {
  try { return await write(); } catch (e) {
    if (file) await proof.setTrashed(file.fileId, true);
    throw e;
  }
}

const PENDING_FILE = { fileId: 'pending', fileName: '' };

/** 一次儲存多筆新增、修改、刪除；整批成功或整批不寫入 */
async function save(db, ctx, data) {
  const items = (Array.isArray(data.items) ? data.items : []).filter(i => i && typeof i === 'object');
  const removes = (Array.isArray(data.remove) ? data.remove : []).filter(r => r?.id);
  if (!items.length && !removes.length) throw new HttpsError('invalid-argument', '沒有要儲存的內容');
  if (items.length + removes.length > MAX_ITEMS) throw new HttpsError('invalid-argument', `一次最多 ${MAX_ITEMS} 筆`);
  if (items.filter(i => i.base64).length > 1) throw new HttpsError('invalid-argument', '一次只能附一個憑證');

  const { unitId, household, records: loaded } = await store.loadUnit(db, ctx, data.unitId);
  // 修改銷控一次儲存多個憑證：檔案先用 upload 傳好，這裡以編號取用
  const uploads = new Map(await Promise.all([...new Set(items.map(i => i.uploadId).filter(isDocId))].map(async (id) => {
    const found = (await uploadsRef(db, ctx.projectId).doc(id).get()).data();
    if (found?.unitId !== unitId) throw new HttpsError('not-found', '憑證已失效，請重新選擇檔案');
    return [id, found.file];
  })));
  const mergeItem = (records, item, file) => mergeRecord(item.id ? findRecord(records, item.id, item.ver) : null, pick(item.fields), {
    ...options(ctx), file, source: !item.id && SOURCES.includes(item.source) ? item.source : undefined,
  });
  const fileOf = (item, uploaded) => (item.base64 ? uploaded : (item.uploadId ? uploads.get(item.uploadId) : (item.removeFile ? null : undefined)));

  const attach = items.find(i => i.base64);
  // 先檢查內容再上傳，避免留下沒用的檔案
  const uploaded = attach ? await proof.uploadProof(ctx.projectId, household, unitId, mergeItem(loaded, attach, PENDING_FILE), attach.base64) : null;
  const action = !removes.length && items.every(i => !i.id) ? 'payment-add' : (items.length ? 'payment-edit' : 'payment-remove');
  const result = await withUpload(uploaded, () => store.changeUnit(db, ctx, unitId, (records) => {
    const gone = new Set(removes.map(r => findRecord(records, r.id, r.ver)));
    let next = records.filter(r => !gone.has(r));
    for (const item of items) {
      const merged = mergeItem(next, item, fileOf(item, uploaded));
      next = item.id ? next.map(r => (r?.id === item.id ? merged : r)) : [...next, merged];
    }
    return next;
  }, { action, reason: data.reason }));
  await Promise.all([...uploads.keys()].map(id => uploadsRef(db, ctx.projectId).doc(id).delete().catch(() => {})));
  const files = await store.settleFiles(result.changes, [uploaded, ...uploads.values()].filter(Boolean).map(f => f.fileId));
  return present(result, files);
}

/** 標記已繳：少繳的差額另成一筆，利息先算在這次繳的金額裡 */
async function pay(db, ctx, data) {
  const { unitId, household, records: loaded } = await store.loadUnit(db, ctx, data.unitId);
  const merge = (records, file) => {
    const current = findRecord(records, data.recordId, data.ver);
    if (!isPlannedRecord(current)) throw new HttpsError('failed-precondition', '這一期已經標記已繳，請重新整理');
    const interest = isBlank(data.interest) ? Math.min(interestOf(current), Number(data.amount) || 0) : data.interest;
    return { current, paid: mergeRecord(current, { date: data.date, amount: data.amount, interest, ...(data.note === undefined ? {} : { note: data.note }) }, { ...options(ctx), file }) };
  };
  const uploaded = data.base64 ? await proof.uploadProof(ctx.projectId, household, unitId, merge(loaded, PENDING_FILE).paid, data.base64) : null;
  const result = await withUpload(uploaded, () => store.changeUnit(db, ctx, unitId, (records) => {
    const { current, paid } = merge(records, uploaded || undefined);
    const next = records.map(r => (r === current ? paid : r));
    const rest = (Number(current.expectedAmount) || 0) - paid.amount;
    if (!data.balance || rest <= 0) return next;
    return [...next, mergeRecord(null, {
      period: current.period || '', note: balanceNote(current.note), expectedDate: data.balance.expectedDate || null, expectedAmount: rest, interest: Math.min(rest, Math.max(0, interestOf(current) - interestOf(paid))),
    }, { ...options(ctx), source: 'balance', loan: current.loan || null })];
  }, { action: 'paid', reason: data.reason }));
  const record = result.records.find(r => r?.id === data.recordId);
  const notice = data.notify === true ? await notifyPaid(db, ctx, { unitId, record, logId: result.logId }) : null;
  return present(result, { notice });
}

const balanceNote = (note) => {
  const value = text(note);
  if (!value) return '尾款';
  return value.endsWith('尾款') ? value : `${value} 尾款`;
};

/** 修改銷控：先傳檔案，儲存時再放進紀錄 */
async function upload(db, ctx, data) {
  const { unitId, household } = await store.loadUnit(db, ctx, data.unitId);
  const file = await proof.uploadProof(ctx.projectId, household, unitId, mergeRecord(null, pick(data.fields), { ...options(ctx), file: PENDING_FILE }), data.base64);
  await uploadsRef(db, ctx.projectId).doc(file.fileId).set({ unitId, file, at: FieldValue.serverTimestamp() });
  return { uploadId: file.fileId };
}

async function undo(db, ctx, data) {
  const { skipped, unitId, fileWarning, renameWarning, ...result } = await store.undoLog(db, ctx, data.logId);
  return present(result, { unitId, fileWarning, renameWarning });
}

// ───────── 公司借貸 ─────────

async function loanInfo(db, ctx, data) {
  const { unitId, household, records } = await store.loadUnit(db, ctx, data.unitId);
  const byProject = name => db.collection(name).where('projectId', '==', ctx.projectId);
  const [templates, parkings] = await Promise.all([byProject('companyLoanTemplates').get(), byProject('salesParkings').get()]);
  const lump = records.find(loan.isLoanLump);
  const loanIds = [...new Set(loan.unpaidInstallments(records).map(r => r.loan.id))];
  return {
    templates: templates.docs.map((d) => {
      const t = d.data();
      return {
        id: d.id, name: text(t.loanName), ratioPercent: Number(t.ratioPercent) || 0, years: Number(t.years) || 0, periods: Number(t.periods) || 0, annualRate: Number(t.annualRate) || 0,
        amortizationType: text(t.amortizationType), roundingMethod: t.roundingMethod || '四捨五入', roundingValue: Number(t.roundingValue) || 1,
      };
    }).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')),
    dealYuan: Math.round(dealTotalWan(household, parkings.docs.map(d => d.data())) * 10000),
    lump: lump ? { id: lump.id, ver: paymentRecordVersion(lump), label: labelOf(lump), amount: Number(lump.expectedAmount) || null, expectedDate: lump.expectedDate || '' } : null,
    loans: loanIds.map(id => ({ loanId: id, name: records.find(r => r.loan?.id === id)?.loan.name || '', ...loan.payoffQuote(records, id) })),
  };
}

const configOf = c => ({ years: Number(c?.years) || 0, periods: Number(c?.periods) || 0, annualRate: Number(c?.annualRate) || 0, amortizationType: text(c?.amortizationType) });

async function loanExpand(db, ctx, data) {
  const loanId = newId();
  const result = await store.changeUnit(db, ctx, data.unitId, (records) => {
    if (data.recordId) findRecord(records, data.recordId, data.ver);
    return loan.expand(records.filter(Boolean), {
      recordId: data.recordId || null, loanId, principal: Number(data.principal), config: configOf(data.config), firstDate: data.firstDate, name: text(data.name).slice(0, 60),
    }, options(ctx));
  }, { action: 'payment-loan', reason: data.reason });
  return present(result);
}

async function loanPayoff(db, ctx, data) {
  const input = { loanId: text(data.loanId), date: data.date, principal: data.principal, interest: data.interest, note: text(data.note) };
  const { unitId, household, records } = await store.loadUnit(db, ctx, data.unitId);
  const draft = loan.payoff(records, input, options(ctx)).paid;
  const uploaded = data.base64 ? await proof.uploadProof(ctx.projectId, household, unitId, draft, data.base64) : null;
  const result = await withUpload(uploaded, () => store.changeUnit(db, ctx, unitId, (current) => {
    const next = loan.payoff(current.filter(Boolean), input, options(ctx));
    return uploaded ? next.records.map(r => (r === next.paid ? { ...r, file: uploaded } : r)) : next.records;
  }, { action: 'payment-payoff', reason: data.reason }));
  return present(result);
}

const ACTIONS = {
  table, planData, save, pay, upload, undo, loanInfo, loanExpand, loanPayoff,
  logs: async (db, ctx, d) => ({ logs: await store.listUnitLogs(db, ctx, d.unitId) }),
  line: async (db, ctx, d) => {
    if (!isDocId(d.unitId)) throw new HttpsError('invalid-argument', '缺少戶別');
    return { line: (await boundLine(db, ctx.projectId, d.unitId)).state };
  },
  importPreview: importer.preview,
  importApply: importer.apply,
  imports: async (db, ctx) => ({ imports: await importer.list(db, ctx) }),
  importUndo: importer.undo,
};

async function handleApi(request) {
  const data = request.data || {};
  const action = Object.prototype.hasOwnProperty.call(ACTIONS, data.action) ? ACTIONS[data.action] : null;
  if (!action) throw new HttpsError('invalid-argument', '不支援的操作');
  const ctx = await requirePayments(data);
  try { return await action(getDb(), ctx, data); } catch (e) {
    if (e instanceof HttpsError) throw e;
    if (e instanceof RecordError) throw new HttpsError('invalid-argument', e.message);
    console.error(`[paymentRecordsApi] ${data.action} ${ctx.projectId}:`, e);
    throw new HttpsError('internal', '處理失敗，請稍後再試');
  }
}

module.exports = { handleApi };
