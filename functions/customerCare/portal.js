// 簽約客戶管理：客戶自助查詢（由官方 LINE 開啟）
// 身分以 LIFF access token 向 LINE 驗證，只能看到自己綁定的戶別；沒有綁定時不透露任何資料。

const { HttpsError } = require('firebase-functions/v2/https');
const bindings = require('../customerLine/store');
const { channelOfProject } = require('../customerLine/channels');
const { checkRate } = require('../lineAi/models');
const { getDb, col, text, isDocId, seal, open, FieldValue, Timestamp, toIso, bump } = require('./db');
const { requireProject, verifyCustomer } = require('./access');
const { addLog } = require('./logs');
const units = require('./units');
const tasks = require('./tasks');
const { proofTimes, proofPatch } = require('./proofs');
const threads = require('./threads');
const assets = require('./assets');
const settings = require('./settings');
const { bookingsOf } = require('./detail');

const MAX_UPLOAD = 10 * 1024 * 1024;
const RATE_PER_MINUTE = 30;
const APP_URL = 'https://anxismart.com';
const CUSTOMER = { userKey: null, name: '客戶' };

async function session(db, data) {
  const projectId = requireProject(data);
  const lineUserId = await verifyCustomer(data.accessToken);
  const [channel, project] = await Promise.all([channelOfProject(projectId), db.collection('projects').doc(projectId).get()]);
  if (!channel || !project.exists) throw new HttpsError('not-found', '找不到建案');
  const hash = await bindings.userHash(channel.botUserId, lineUserId);
  await checkRate({ userKey: `care_${hash.slice(0, 40)}` }, RATE_PER_MINUTE);
  const snap = await db.collection(bindings.BINDINGS).where('userHash', '==', hash).get();
  const own = snap.docs.map(d => d.data()).filter(b => b.projectId === projectId && bindings.isBound(b, channel.botUserId));
  return { projectId, channel, project: project.data(), hash, bound: own, unitIds: own.map(b => b.unitId).sort((a, b) => a.localeCompare(b, 'zh-Hant', { numeric: true })) };
}

function requireOwnUnit(s, unitId) {
  const id = text(unitId);
  if (!s.unitIds.includes(id)) throw new HttpsError('permission-denied', '這一戶沒有綁定您的 LINE');
  return id;
}

/** 給客戶看的繳款資料：不含內部備註與憑證連結 */
const customerRecord = ({ id, period, expectedDate, expectedAmount, date, amount, state, label }) => ({ id, period: period || '款項', expectedDate, expectedAmount, date, amount, state, label });

async function home(db, s) {
  const base = { projectName: s.project.name || '', channelName: s.channel.displayName, addFriendUrl: `https://line.me/R/ti/p/${encodeURIComponent(s.channel.basicId)}` };
  if (!s.unitIds.length) return { ...base, bound: false, units: [] };
  const conf = await settings.read(db, s.projectId);
  const rows = await Promise.all(s.unitIds.map(async (unitId) => {
    const { household, unit } = await units.requireCustomerUnit(db, s.projectId, unitId).catch(() => ({}));
    if (!household) return null; // 還沒完成簽約
    const { planned, paid } = units.paymentList(household.paymentRecords);
    const summary = units.paymentSummary(household.paymentRecords);
    const [bookings, docs, cases] = await Promise.all([
      bookingsOf(db, s.projectId, unitId), tasks.listDocs(db, s.projectId, unitId, unit.cycle, 'c'), tasks.listCases(db, s.projectId, { unitId, customer: true }),
    ]);
    return {
      unitId, buyerName: text(household.buyerName), planned: planned.map(customerRecord), paid: paid.map(customerRecord), paidYuan: summary.paidYuan, pendingYuan: summary.pendingYuan,
      proofs: proofTimes(unit), bookings, docs, cases,
    };
  }));
  return {
    ...base, bound: true, units: rows.filter(Boolean), pendingUnits: s.unitIds.filter((_, i) => !rows[i]), bankInfo: conf.bankInfo, caseTypes: tasks.CASE_TYPES,
    bookingUrl: s.project.isPublished === true ? `${APP_URL}/#/booking/${encodeURIComponent(s.projectId)}` : null,
  };
}

async function upload(db, s, { name, mime, base64 }) {
  if (!s.unitIds.length) throw new HttpsError('permission-denied', '請先完成綁定');
  const buffer = assets.decodeBase64(base64);
  if (buffer.length > MAX_UPLOAD) throw new HttpsError('invalid-argument', '單檔上限 10MB');
  const asset = await assets.saveAsset(db, s.projectId, { buffer, name, mime, source: 'customer', threadId: s.hash });
  return { id: asset.id, name: asset.name, kind: asset.kind, size: asset.size };
}

/** 只能使用自己上傳的檔案 */
async function ownAssets(db, s, ids, max = 5) {
  const list = [...new Set((Array.isArray(ids) ? ids : []).filter(isDocId))].slice(0, max);
  const found = await Promise.all(list.map(id => assets.getAsset(db, s.projectId, id)));
  if (found.some(a => !a || a.threadId !== s.hash)) throw new HttpsError('invalid-argument', '檔案已失效，請重新上傳');
  return found;
}

const requireClientId = (v) => {
  if (!/^[A-Za-z0-9_-]{8,60}$/.test(String(v || ''))) throw new HttpsError('invalid-argument', '資料不完整，請重新整理');
  return String(v);
};

/** 匯款證明：放進對話，由客服核對後標記已繳 */
async function proof(db, s, data) {
  const unitId = requireOwnUnit(s, data.unitId);
  const messageId = `pf_${requireClientId(data.clientId)}`;
  const { household, unit } = await units.requireCustomerUnit(db, s.projectId, unitId);
  const record = units.paymentList(household.paymentRecords).planned.find(r => String(r.id) === String(data.recordId));
  if (!record) throw new HttpsError('failed-precondition', '這一期已經繳款或已更新，請重新整理');
  if (record.state === 'bank') throw new HttpsError('failed-precondition', '銀行貸款由銀行撥款，不需要上傳匯款證明');
  const [asset] = await ownAssets(db, s, [data.assetId], 1);
  if (!asset) throw new HttpsError('invalid-argument', '請選擇匯款證明');
  const profile = await bindings.readProfile(s.bound[0]);
  const thread = await threads.ensureThread(db, s.projectId, { botUserId: s.channel.botUserId, profile });
  const at = Date.now();
  const body = { name: asset.name, proof: { unitId, period: record.period || '款項', amount: record.expectedAmount } };
  const added = await threads.addIncoming(db, s.projectId, thread, { messageId, at, type: asset.kind, body, assetId: asset.id, extra: { unitId, recordId: String(record.id), kind: 'proof' } });
  if (added) {
    await unit.ref.set(proofPatch(record.id, { at, assetId: asset.id, threadId: thread.id }), { merge: true });
    const notifyNow = await threads.markPending(db, thread, { at, type: asset.kind, body });
    await addLog(db, s.projectId, { user: CUSTOMER, action: 'proof', unitId, threadId: thread.id, summary: `${record.period || '款項'} 匯款證明` });
    await bump(db, s.projectId);
    if (notifyNow) await threads.notifyIncoming(db, s.projectId, thread.id);
  }
  return home(db, s);
}

async function newCase(db, s, data) {
  const unitId = requireOwnUnit(s, data.unitId);
  await ownAssets(db, s, data.assetIds);
  const created = await tasks.createCase(db, s.projectId, { unitId, title: data.title, text: data.text, type: data.type, assetIds: data.assetIds, source: 'customer' });
  await tasks.notifyCase(db, s.projectId, { ...created, text: text(data.text).slice(0, 200) });
  return home(db, s);
}

async function replyCase(db, s, data) {
  if (!isDocId(data.id)) throw new HttpsError('invalid-argument', '缺少案件');
  const ref = col.cases(db, s.projectId).doc(data.id);
  const c = (await ref.get()).data();
  if (!c) throw new HttpsError('not-found', '找不到這個案件');
  const unitId = requireOwnUnit(s, c.unitId);
  const { household, unit } = await units.requireCustomerUnit(db, s.projectId, unitId);
  if (unit.cycle !== c.cycle) throw new HttpsError('not-found', '找不到這個案件');
  const files = await ownAssets(db, s, data.assetIds);
  const value = String(data.text || '').trim().slice(0, 2000);
  if (!value && !files.length) throw new HttpsError('invalid-argument', '請輸入內容');
  // 客戶補充後需要客服再處理：等待中、已完成的案件重新開啟
  const reopen = ['waiting', 'done'].includes(c.status);
  await ref.set({
    updates: FieldValue.arrayUnion({ textEnc: value ? await seal(value) : null, status: null, assetIds: files.map(f => f.id), public: true, byKey: null, byName: '客戶', at: Timestamp.now() }),
    ...(reopen ? { status: 'doing', doneAt: null } : {}), updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  const title = await open(c.titleEnc) || '';
  await addLog(db, s.projectId, { user: CUSTOMER, action: 'case-update', unitId, summary: `#${c.no} ${title}：${value.slice(0, 60)}` });
  await tasks.notifyCase(db, s.projectId, { unit: { ...unit, assigneeKey: c.assigneeKey || unit.assigneeKey }, household, title: `#${c.no} ${title}（客戶補充）`, text: value.slice(0, 200) });
  await bump(db, s.projectId);
  return home(db, s);
}

async function handlePortal(request) {
  const data = request.data || {};
  const db = getDb();
  const s = await session(db, data);
  switch (data.action) {
    case 'home': return home(db, s);
    case 'upload': return upload(db, s, data);
    case 'proof': return proof(db, s, data);
    case 'caseCreate': return newCase(db, s, data);
    case 'caseReply': return replyCase(db, s, data);
    default: throw new HttpsError('invalid-argument', '不支援的操作');
  }
}

module.exports = { handlePortal };
