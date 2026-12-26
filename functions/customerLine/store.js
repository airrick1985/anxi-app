// 客戶 LINE 綁定：資料存取
// - lineCustomerBindings/{projectId}_{unitId}：一戶一筆，status 為 bound／none
// - lineCustomerBindingCodes/{HMAC(綁定碼)}：綁定碼；文件 ID 是雜湊，明碼只有加密後的 codeEnc
// - lineCustomerBindingLogs：綁定、解除、封鎖等紀錄
// Firestore 規則目前允許前端讀取所有集合，所以 LINE userId、名稱、綁定碼都不可以明碼寫入。
// 綁定碼的雜湊與加密都用後端金鑰，外人就算能寫入這些集合也偽造不出有效的綁定碼或綁定。

const crypto = require('crypto');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { encrypt, decrypt, hmac } = require('../lineAi/crypto');
const { cancellationEventMillis } = require('../utils/restorePaymentRecords');

const BINDINGS = 'lineCustomerBindings';
const CODES = 'lineCustomerBindingCodes';
const LOGS = 'lineCustomerBindingLogs';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 不含易混淆的 I O 0 1
const CODE_LENGTH = 10;
const FORM_CODE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const FORM_CODE_REUSE_MS = 24 * 60 * 60 * 1000; // 剩不到一天就換新的
const BATCH_LIMIT = 400;

const unitKey = (projectId, unitId) => `${projectId}_${unitId}`;
const bindingRef = (db, projectId, unitId) => db.collection(BINDINGS).doc(unitKey(projectId, unitId));
// 建案換了官方帳號後，在原帳號的綁定視為無效（userId 與加好友狀態都不同），可以在新帳號重新綁定
const isBound = (binding, botUserId) => binding?.status === 'bound' && binding.botUserId === botUserId;
const toMillis = v => (v && typeof v.toMillis === 'function' ? v.toMillis() : null);

function newCode() {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return code;
}

const codeId = code => hmac(`code:${code}`);
const userHash = (botUserId, lineUserId) => hmac(`user:${botUserId}:${lineUserId}`);

function logData({ projectId, unitId, action, operator = null, detail = null }) {
  return {
    projectId, unitId, action, detail,
    operatorKey: operator?.userKey || null, operatorName: operator?.name || null,
    at: FieldValue.serverTimestamp(),
  };
}

const addLog = (db, entry) => db.collection(LOGS).add(logData(entry));

async function readProfile(binding) {
  if (!binding?.profileEnc) return null;
  try { return JSON.parse(await decrypt(binding.profileEnc)); } catch (e) {
    console.error(`[customerLine] 解密 LINE 資料失敗 ${binding.projectId}_${binding.unitId}: ${e.message}`);
    return null;
  }
}

async function codesOfUnit(db, projectId, unitId) {
  const snap = await db.collection(CODES).where('projectId', '==', projectId).where('unitId', '==', unitId).get();
  return snap.docs;
}

async function codesOfProject(db, projectId) {
  const snap = await db.collection(CODES).where('projectId', '==', projectId).get();
  return snap.docs;
}

const isUsable = (data, now = Date.now()) => data?.status === 'active' && (!data.expiresAt || toMillis(data.expiresAt) > now);

async function buildCode({ projectId, unitId, kind, submissionId = null, createdBy = null }) {
  const code = newCode();
  const [id, codeEnc] = await Promise.all([codeId(code), encrypt(code)]);
  return {
    id,
    code,
    data: {
      projectId, unitId, kind, submissionId, codeEnc, status: 'active', createdBy,
      expiresAt: kind === 'form' ? Timestamp.fromMillis(Date.now() + FORM_CODE_TTL_MS) : null,
      createdAt: FieldValue.serverTimestamp(),
    },
  };
}

/** 同一筆表單回覆沿用還有效的綁定碼，重新整理頁面不會一直產生新的 */
async function ensureFormCode(db, { projectId, unitId, submissionId }) {
  const existing = (await codesOfUnit(db, projectId, unitId))
    .find(d => d.data().kind === 'form' && d.data().submissionId === submissionId && isUsable(d.data(), Date.now() + FORM_CODE_REUSE_MS));
  if (existing) return decrypt(existing.data().codeEnc);
  const created = await buildCode({ projectId, unitId, kind: 'form', submissionId });
  await db.collection(CODES).doc(created.id).set(created.data);
  return created.code;
}

/** 批次取得各戶的 QR 綁定碼；renew 時舊碼作廢 */
async function ensureQrCodes(db, { projectId, unitIds, operator, renew = false }) {
  const byUnit = new Map();
  for (const doc of await codesOfProject(db, projectId)) {
    const data = doc.data();
    if (data.kind === 'qr' && isUsable(data) && unitIds.includes(data.unitId)) byUnit.set(data.unitId, [...(byUnit.get(data.unitId) || []), doc]);
  }
  const result = new Map();
  const writes = [];
  for (const unitId of unitIds) {
    const current = byUnit.get(unitId) || [];
    if (current.length && !renew) {
      result.set(unitId, await decrypt(current[0].data().codeEnc));
      continue;
    }
    current.forEach(doc => writes.push(batch => batch.update(doc.ref, { status: 'revoked', revokedAt: FieldValue.serverTimestamp() })));
    const created = await buildCode({ projectId, unitId, kind: 'qr', createdBy: operator?.userKey || null });
    writes.push(batch => batch.set(db.collection(CODES).doc(created.id), created.data));
    writes.push(batch => batch.set(db.collection(LOGS).doc(), logData({ projectId, unitId, action: current.length ? 'qr-renew' : 'qr-create', operator })));
    result.set(unitId, created.code);
  }
  for (let i = 0; i < writes.length; i += BATCH_LIMIT) {
    const batch = db.batch();
    writes.slice(i, i + BATCH_LIMIT).forEach(write => write(batch));
    await batch.commit();
  }
  return result;
}

async function findCode(db, code) {
  const snap = await db.collection(CODES).doc(await codeId(code)).get();
  return snap.exists ? { id: snap.id, ref: snap.ref, ...snap.data() } : null;
}

/**
 * 用綁定碼綁定 LINE 帳號
 * @returns {{ result: 'bound'|'already'|'taken'|'invalid', projectId?, unitId?, kind?, submissionId? }}
 *   already：這個 LINE 本來就綁在該戶；taken：該戶已由其他 LINE 綁定
 */
async function bindWithCode(db, { code, channel, profile }) {
  const { botUserId } = channel;
  const ref = db.collection(CODES).doc(await codeId(code));
  const [hash, profileEnc] = await Promise.all([userHash(botUserId, profile.lineUserId), encrypt(JSON.stringify(profile))]);
  return db.runTransaction(async (tx) => {
    const codeSnap = await tx.get(ref);
    const data = codeSnap.exists ? codeSnap.data() : null;
    if (!data || data.projectId !== channel.projectId) return { result: 'invalid' };
    const { projectId, unitId, kind, submissionId } = data;
    const target = bindingRef(db, projectId, unitId);
    const bindingSnap = await tx.get(target);
    const current = bindingSnap.exists ? bindingSnap.data() : null;
    if (isBound(current, botUserId)) return { result: current.userHash === hash ? 'already' : 'taken', projectId, unitId };
    if (!isUsable(data)) return { result: 'invalid' };
    tx.set(target, {
      projectId, unitId, status: 'bound', botUserId, userHash: hash, profileEnc, via: kind, submissionId: submissionId || null,
      boundAt: FieldValue.serverTimestamp(), blocked: false, blockedAt: null, released: null, updatedAt: FieldValue.serverTimestamp(),
    });
    tx.update(ref, { status: 'used', usedAt: FieldValue.serverTimestamp() });
    tx.set(db.collection(LOGS).doc(), logData({ projectId, unitId, action: 'bind', detail: kind }));
    return { result: 'bound', projectId, unitId, kind, submissionId: submissionId || null };
  });
}

const BINDING_FIELDS = ['botUserId', 'userHash', 'profileEnc', 'via', 'submissionId', 'boundAt', 'blocked', 'blockedAt'];
const clearedBinding = () => ({ status: 'none', ...Object.fromEntries(BINDING_FIELDS.map(k => [k, null])), blocked: false, updatedAt: FieldValue.serverTimestamp() });

function revokeWrites(docs) {
  return docs.filter(d => d.data().status === 'active')
    .map(d => batch => batch.update(d.ref, { status: 'revoked', revokedAt: FieldValue.serverTimestamp() }));
}

/** 人工解除：同時作廢該戶所有未使用的綁定碼，避免原本的人用舊碼再綁回來 */
async function unbind(db, { projectId, unitId, operator }) {
  const ref = bindingRef(db, projectId, unitId);
  const [snap, codes] = await Promise.all([ref.get(), codesOfUnit(db, projectId, unitId)]);
  if (!snap.exists || snap.data().status !== 'bound') return false;
  const batch = db.batch();
  batch.set(ref, { ...clearedBinding(), released: null }, { merge: true });
  revokeWrites(codes).forEach(write => write(batch));
  batch.set(db.collection(LOGS).doc(), logData({ projectId, unitId, action: 'unbind', operator }));
  await batch.commit();
  return true;
}

/**
 * 退戶：把解除綁定加進退戶的同一個 batch，避免退戶成功但舊買方仍綁在該戶
 * 原綁定留在 released，復原同一筆退戶時用來恢復
 */
async function addReleaseToBatch(db, batch, { projectId, unitId, cancelledDocId, operatorName }) {
  const ref = bindingRef(db, projectId, unitId);
  const [snap, codes] = await Promise.all([ref.get(), codesOfUnit(db, projectId, unitId)]);
  revokeWrites(codes).forEach(write => write(batch));
  if (!snap.exists || snap.data().status !== 'bound') return false;
  const released = { cancelledDocId, ...Object.fromEntries(BINDING_FIELDS.map(k => [k, snap.data()[k] ?? null])) };
  batch.set(ref, { ...clearedBinding(), released }, { merge: true });
  batch.set(db.collection(LOGS).doc(), logData({ projectId, unitId, action: 'cancel-unbind', operator: { name: operatorName } }));
  return true;
}

/** 復原退戶：該戶沒有新的綁定時恢復原本的綁定 */
async function restoreReleased(db, { projectId, unitId, cancelledDocId, operatorName }) {
  const ref = bindingRef(db, projectId, unitId);
  return db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.exists ? snap.data() : null;
    if (!data || data.status === 'bound' || data.released?.cancelledDocId !== cancelledDocId) return false;
    const { cancelledDocId: _omit, ...binding } = data.released;
    tx.set(ref, { ...binding, status: 'bound', released: null, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.set(db.collection(LOGS).doc(), logData({ projectId, unitId, action: 'restore', operator: { name: operatorName } }));
    return true;
  });
}

/** 封鎖／解除封鎖官方帳號：更新這個 LINE 綁定的所有戶別，回傳有變更的戶別 */
async function setBlocked(db, { botUserId, lineUserId, blocked }) {
  const snap = await db.collection(BINDINGS).where('userHash', '==', await userHash(botUserId, lineUserId)).get();
  const changed = snap.docs.filter(d => d.data().status === 'bound' && (d.data().blocked === true) !== blocked);
  if (!changed.length) return [];
  const batch = db.batch();
  changed.forEach((d) => {
    const { projectId, unitId } = d.data();
    batch.update(d.ref, { blocked, blockedAt: blocked ? FieldValue.serverTimestamp() : null, updatedAt: FieldValue.serverTimestamp() });
    batch.set(db.collection(LOGS).doc(), logData({ projectId, unitId, action: blocked ? 'block' : 'unblock' }));
  });
  await batch.commit();
  return changed.map(d => ({ projectId: d.data().projectId, unitId: d.data().unitId }));
}

/** 該戶最近一次退戶的時間；已復原的退戶不算（買方仍是同一人） */
async function lastCancellationMillis(db, projectId, unitId) {
  const snap = await db.collection('cancelledPurchases').where('projectId', '==', projectId).where('unitId', '==', unitId).get();
  const times = snap.docs.filter(d => d.data()._isRestored !== true)
    .map(d => cancellationEventMillis({ id: d.id, data: d.data() })).filter(ms => ms !== null);
  return times.length ? Math.max(...times) : null;
}

/**
 * 表單回覆所用的「鎖定戶別」連結；下列情況回 null：
 * 通用連結（客戶自選戶別）、戶別或表單不符、連結在該戶退戶前產生（舊買方手上的連結）
 */
async function lockedLinkOf(db, submission) {
  const { tokenUsed, projectId, unitId, formId } = submission || {};
  if (!tokenUsed || !projectId || !unitId || !formId) return null;
  const snap = await db.collection('formShareLinks').where('token', '==', String(tokenUsed)).limit(1).get();
  if (snap.empty) return null;
  const link = snap.docs[0].data();
  if (link.projectId !== projectId || link.unitId !== unitId || link.formId !== formId) return null;
  const cancelledAt = await lastCancellationMillis(db, projectId, unitId);
  if (cancelledAt !== null && !(toMillis(link.createdAt) > cancelledAt)) return null;
  return link;
}

module.exports = {
  BINDINGS, CODES, LOGS, CODE_ALPHABET, CODE_LENGTH,
  toMillis, isBound, userHash, addLog, readProfile, ensureFormCode, ensureQrCodes, findCode, isUsable, bindWithCode, bindingRef,
  unbind, addReleaseToBatch, restoreReleased, setBlocked, lockedLinkOf,
};
