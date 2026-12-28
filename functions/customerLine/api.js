// 客戶 LINE 綁定：callable API
// 公開（客戶端，只憑連結或綁定碼）：formInvite、inviteInfo
// 員工（需本案「銷控系統」或「簽約客戶管理」權限，或管理員）：unitStatus、overview、createInvites、unbind
//   account、accountSave、accountConnect、accountRemove：本案的官方帳號設定（只限「銷控系統」），見 account.js

const { HttpsError } = require('firebase-functions/v2/https');
const { getDb, toIso } = require('../lineAi/db');
const { authenticate, loadPermissions } = require('../lineAi/auth');
const store = require('./store');
const { channelOfProject, APP_URL } = require('./channels');
const account = require('./account');
const { CARE_SYSTEM } = require('../customerCare/access');
const care = require('../customerCare/hooks');
const { isCustomerDataCardForm, extractBuyer, compareBuyer, maskName, text } = require('./card');

const SALES_SYSTEM = '銷控系統';
const MAX_INVITES = 500;
const LOG_LIMIT = 20;

function lineLinks(channel, { code, unitId }) {
  const id = encodeURIComponent(channel.basicId);
  return {
    addFriendUrl: `https://line.me/R/ti/p/${id}`,
    messageUrl: `https://line.me/R/oaMessage/${id}/?${encodeURIComponent(`綁定 ${unitId}\n綁定碼 ${code}`)}`,
  };
}

const inviteUrl = code => `${APP_URL}/#/bind/${code}`;

// ───────── 公開 ─────────

/** 客戶送出表單後取得綁定連結；不符合條件一律回 enabled: false，表單照常顯示成功 */
async function formInvite(db, { submissionId, token }) {
  const id = text(submissionId);
  if (!id || id.includes('/') || !text(token)) return { enabled: false };
  const snap = await db.collection('customFormSubmissions').doc(id).get();
  const sub = snap.exists ? snap.data() : null;
  if (!sub || sub.isDeleted === true || sub.tokenUsed !== token) return { enabled: false };
  const channel = await channelOfProject(sub.projectId);
  if (!channel) return { enabled: false };
  const [form, link] = await Promise.all([db.collection('customFormTemplates').doc(sub.formId).get(), store.lockedLinkOf(db, sub)]);
  if (!link || !form.exists || !isCustomerDataCardForm(form.data())) return { enabled: false };
  if (link.expiresAt && store.toMillis(link.expiresAt) < Date.now()) return { enabled: false };
  const base = { enabled: true, unitId: sub.unitId, channelName: channel.displayName };
  const binding = await store.bindingRef(db, sub.projectId, sub.unitId).get();
  if (store.isBound(binding.data(), channel.botUserId)) return { ...base, status: 'bound' };
  const code = await store.ensureFormCode(db, { projectId: sub.projectId, unitId: sub.unitId, submissionId: id });
  return { ...base, status: 'active', code, ...lineLinks(channel, { code, unitId: sub.unitId }) };
}

async function inviteInfo(db, { code }) {
  const value = text(code).toUpperCase();
  if (value.length !== store.CODE_LENGTH) return { status: 'invalid' };
  const data = await store.findCode(db, value);
  if (!data || data.status === 'revoked') return { status: 'invalid' };
  const { projectId, unitId } = data;
  const [channel, binding, project, household] = await Promise.all([
    channelOfProject(projectId), store.bindingRef(db, projectId, unitId).get(),
    db.collection('projects').doc(projectId).get(), db.collection('salesHouseholds').doc(`${projectId}_${unitId}`).get(),
  ]);
  if (!channel) return { status: 'invalid' };
  const base = {
    unitId, projectName: project.exists ? project.data().name || '' : '',
    maskedName: maskName(household.exists ? household.data().buyerName : ''), channelName: channel.displayName,
  };
  if (store.isBound(binding.data(), channel.botUserId)) return { ...base, status: 'bound' };
  if (!store.isUsable(data)) return { status: 'invalid' };
  return { ...base, status: 'active', ...lineLinks(channel, { code: value, unitId }) };
}

// ───────── 員工 ─────────

async function requireSystems(data, systems) {
  const projectId = text(data.projectId);
  if (!projectId || projectId.includes('/')) throw new HttpsError('invalid-argument', '缺少建案');
  const user = await authenticate({ userKey: data.userKey, sessionId: data.sessionId, liffAccessToken: data.liffAccessToken });
  if (!user.isAdmin) {
    const own = (await loadPermissions(user))?.[projectId]?.systems || [];
    if (!systems.some(s => own.includes(s))) throw new HttpsError('permission-denied', `您沒有此建案的「${systems[0]}」權限`);
  }
  return { user, projectId };
}

const requireSales = data => requireSystems(data, [SALES_SYSTEM]);
/** 綁定狀態與 QR Code：銷售與簽約後的客服都會用到 */
const requireBinding = data => requireSystems(data, [SALES_SYSTEM, CARE_SYSTEM]);

function requireUnit(data) {
  const unitId = text(data.unitId);
  if (!unitId || unitId.includes('/')) throw new HttpsError('invalid-argument', '缺少戶別');
  return unitId;
}

const submittedMillis = d => store.toMillis(d.submittedAt) || 0;

/** 本案各戶最近一筆客戶資料卡：Map(unitId → { id, form, data }) */
async function latestCards(db, projectId, unitId = null) {
  const formSnap = await db.collection('customFormTemplates').where('projectId', '==', projectId).get();
  const forms = new Map(formSnap.docs.map(d => [d.id, d.data()]).filter(([, f]) => isCustomerDataCardForm(f)));
  const map = new Map();
  if (!forms.size) return map;
  let query = db.collection('customFormSubmissions').where('projectId', '==', projectId);
  if (unitId) query = query.where('unitId', '==', unitId);
  for (const doc of (await query.get()).docs) {
    const data = doc.data();
    if (data.isDeleted === true || !data.unitId || !forms.has(data.formId)) continue;
    const current = map.get(data.unitId);
    if (!current || submittedMillis(data) > submittedMillis(current.data)) map.set(data.unitId, { id: doc.id, form: forms.get(data.formId), data });
  }
  return map;
}

function cardSummary(card, household) {
  if (!card) return null;
  return {
    submissionId: card.id,
    submittedAt: toIso(card.data.submittedAt),
    diff: compareBuyer(extractBuyer(card.form, card.data), household).diff,
  };
}

async function bindingSummary(binding, channel) {
  if (!channel || !store.isBound(binding, channel.botUserId)) return null;
  const profile = await store.readProfile(binding);
  return {
    lineName: profile?.name || '', pictureUrl: profile?.pictureUrl || null,
    boundAt: toIso(binding.boundAt), via: binding.via, blocked: binding.blocked === true, blockedAt: toIso(binding.blockedAt),
  };
}

function statusOf(binding, card) {
  if (binding) return binding.blocked ? 'blocked' : 'bound';
  return card ? 'filled' : 'none';
}

async function unitStatus(db, projectId, unitId) {
  const [channel, bindingSnap, household, cards, logs] = await Promise.all([
    channelOfProject(projectId), store.bindingRef(db, projectId, unitId).get(),
    db.collection('salesHouseholds').doc(`${projectId}_${unitId}`).get(), latestCards(db, projectId, unitId),
    db.collection(store.LOGS).where('projectId', '==', projectId).where('unitId', '==', unitId).get(),
  ]);
  const h = household.exists ? household.data() : {};
  const binding = await bindingSummary(bindingSnap.data(), channel);
  const card = cardSummary(cards.get(unitId), h);
  return {
    enabled: !!channel, channelName: channel ? channel.displayName : '',
    status: statusOf(binding, card), binding, card, hasBuyer: !!text(h.buyerName),
    logs: logs.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (store.toMillis(b.at) || 0) - (store.toMillis(a.at) || 0)).slice(0, LOG_LIMIT)
      .map(l => ({ id: l.id, action: l.action, detail: l.detail || null, operatorName: l.operatorName || '', at: toIso(l.at) })),
  };
}

const HOUSEHOLD_FIELDS = [
  'unitId', 'building', 'floor', 'salesperson', 'salesStatus_backend', 'buyerName', 'buyerPhone', 'buyerIdNumber', 'buyerEmail',
  'buyerDateOfBirth', 'buyerMailingAddressCity', 'buyerMailingAddressDistrict', 'buyerMailingAddressDetail',
];

async function overview(db, projectId) {
  const [channel, households, bindings, cards] = await Promise.all([
    channelOfProject(projectId), db.collection('salesHouseholds').where('projectId', '==', projectId).select(...HOUSEHOLD_FIELDS).get(),
    db.collection(store.BINDINGS).where('projectId', '==', projectId).get(), latestCards(db, projectId),
  ]);
  const bindingByUnit = new Map(bindings.docs.map(d => [d.data().unitId, d.data()]));
  const rows = await Promise.all(households.docs.map(async (doc) => {
    const h = doc.data();
    const unitId = text(h.unitId);
    if (!unitId) return null;
    const binding = await bindingSummary(bindingByUnit.get(unitId), channel);
    const card = cardSummary(cards.get(unitId), h);
    if (!text(h.buyerName) && !binding && !card) return null; // 還沒有買方也沒填表
    return {
      unitId, building: text(h.building), buyerName: text(h.buyerName), hasBuyer: !!text(h.buyerName),
      salesperson: [].concat(h.salesperson || []).map(text).filter(Boolean), salesStatus: text(h.salesStatus_backend),
      status: statusOf(binding, card), binding, card,
    };
  }));
  return { enabled: !!channel, channelName: channel ? channel.displayName : '', rows: rows.filter(Boolean) };
}

async function createInvites(db, { projectId, user, unitIds, renew }) {
  const wanted = [...new Set((Array.isArray(unitIds) ? unitIds : []).map(text).filter(id => id && !id.includes('/')))];
  if (!wanted.length) throw new HttpsError('invalid-argument', '請選擇戶別');
  if (wanted.length > MAX_INVITES) throw new HttpsError('invalid-argument', `一次最多 ${MAX_INVITES} 戶`);
  const channel = await channelOfProject(projectId);
  if (!channel) throw new HttpsError('failed-precondition', '本案尚未設定官方 LINE');
  const [project, households, bindings] = await Promise.all([
    db.collection('projects').doc(projectId).get(),
    db.getAll(...wanted.map(id => db.collection('salesHouseholds').doc(`${projectId}_${id}`))),
    db.getAll(...wanted.map(id => store.bindingRef(db, projectId, id))),
  ]);
  const buyers = new Map();
  const skipped = [];
  wanted.forEach((unitId, i) => {
    const name = households[i].exists ? text(households[i].data().buyerName) : '';
    if (store.isBound(bindings[i].data(), channel.botUserId)) skipped.push({ unitId, reason: '已綁定' });
    else if (!name) skipped.push({ unitId, reason: '沒有買方姓名' });
    else buyers.set(unitId, name);
  });
  const codes = await store.ensureQrCodes(db, { projectId, unitIds: [...buyers.keys()], operator: user, renew: renew === true });
  const invites = [...buyers].map(([unitId, name]) => ({ unitId, maskedName: maskName(name), url: inviteUrl(codes.get(unitId)) }));
  return { projectName: project.exists ? project.data().name || '' : '', channelName: channel.displayName, invites, skipped };
}

async function handleApi(request) {
  const data = request.data || {};
  const db = getDb();
  switch (data.action) {
    case 'formInvite': return formInvite(db, data);
    case 'inviteInfo': return inviteInfo(db, data);
    case 'unitStatus': {
      const { projectId } = await requireBinding(data);
      return unitStatus(db, projectId, requireUnit(data));
    }
    case 'overview': {
      const { projectId } = await requireBinding(data);
      return overview(db, projectId);
    }
    case 'createInvites': {
      const { projectId, user } = await requireBinding(data);
      return createInvites(db, { projectId, user, unitIds: data.unitIds, renew: data.renew });
    }
    case 'unbind': {
      const { projectId, user } = await requireBinding(data);
      const unitId = requireUnit(data);
      const before = (await store.bindingRef(db, projectId, unitId).get()).data();
      const done = await store.unbind(db, { projectId, unitId, operator: user });
      if (!done) throw new HttpsError('failed-precondition', '此戶目前沒有綁定');
      await care.onUnbound(db, projectId, before);
      return unitStatus(db, projectId, unitId);
    }
    case 'account': {
      const { projectId } = await requireSales(data);
      return account.read(db, projectId);
    }
    case 'accountSave': {
      const { projectId, user } = await requireSales(data);
      return account.save(db, user, projectId, data);
    }
    case 'accountConnect': {
      const { projectId, user } = await requireSales(data);
      return account.connect(db, user, projectId);
    }
    case 'accountRemove': {
      const { projectId, user } = await requireSales(data);
      return account.remove(db, user, projectId);
    }
    default: throw new HttpsError('invalid-argument', '不支援的操作');
  }
}

module.exports = { handleApi, overview, unitStatus };
