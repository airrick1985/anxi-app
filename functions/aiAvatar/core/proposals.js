// 預覽卡：aiAvatarProposals/{id}；執行紀錄：aiAvatarLogs/{同一 id}
// 流程：propose（模型）→ 前端準備預覽 → 使用者確認 → authorize（後端重新檢查權限、密碼）→ 執行 → complete（記錄結果與復原資料）
// 模型沒有任何可以直接寫入的路徑；模型輸出頂多產生一張草案。

const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { clean } = require('./sanitize');

const PROPOSALS = 'aiAvatarProposals';
const LOGS = 'aiAvatarLogs';
const ATTEMPTS = 'aiAvatarPasswordAttempts';
const TTL_MS = 30 * 60 * 1000;
const MAX_JSON = 800 * 1024;
const DEFAULT_BATCH_THRESHOLD = 2;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 10 * 60 * 1000;

const fits = json => Buffer.byteLength(json) <= MAX_JSON;
const parse = s => { try { return s ? JSON.parse(s) : null; } catch { return null; } };

function riskOf(operation, count, batchThreshold) {
  return operation.risk === 'high' || count >= (Number(batchThreshold) || DEFAULT_BATCH_THRESHOLD) ? 'high' : 'normal';
}

function payloadOf(id, p) {
  return {
    proposalId: id, operationId: p.operationId, label: p.label, domain: p.domain,
    projectId: p.projectId, projectName: p.projectName, items: parse(p.items) || [], params: p.paramsSchema ? parse(p.paramsSchema) : null,
    risk: p.risk, baseRisk: p.baseRisk, irreversible: p.irreversible, runner: p.runner, status: p.status,
    batchThreshold: p.batchThreshold,
    expiresAt: p.expiresAt.toDate().toISOString(),
  };
}

async function create(ctx, { operation, project, items, threadId, sourceMessage }) {
  const json = JSON.stringify(items);
  if (!fits(json)) throw new Error('資料量太大，請分批處理');
  const doc = {
    userKey: ctx.access.userKey, userName: ctx.access.name, sessionId: ctx.access.user.sessionId || null,
    threadId, operationId: operation.id, label: operation.label, domain: operation.domain,
    projectId: project?.projectId || null, projectName: project?.projectName || '',
    items: json, itemCount: items.length, paramsSchema: JSON.stringify(operation.params),
    risk: riskOf(operation, items.length, ctx.settings.batchThreshold), baseRisk: operation.risk, batchThreshold: Number(ctx.settings.batchThreshold) || DEFAULT_BATCH_THRESHOLD,
    irreversible: operation.irreversible === true,
    runner: operation.server ? 'server' : 'client', status: 'pending',
    sourceMessage: String(sourceMessage || '').slice(0, 1000),
    createdAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + TTL_MS),
  };
  const ref = ctx.db.collection(PROPOSALS).doc();
  await ref.set(doc);
  return payloadOf(ref.id, doc);
}

async function load(ctx, proposalId) {
  if (!proposalId || typeof proposalId !== 'string' || proposalId.includes('/')) throw new HttpsError('invalid-argument', '缺少預覽卡編號');
  const ref = ctx.db.collection(PROPOSALS).doc(proposalId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().userKey !== ctx.access.userKey) throw new HttpsError('not-found', '找不到這張預覽卡');
  const doc = snap.data();
  const operation = ctx.registry.operations.get(doc.operationId);
  if (!operation || (ctx.settings.disabledOperations || []).includes(doc.operationId)) throw new HttpsError('failed-precondition', '這項操作目前無法使用');
  return { ref, doc, operation };
}

/** 每次都用最新的權限檢查，不沿用建立預覽卡當時的結果 */
function assertAllowed(ctx, operation, projectId) {
  if (!ctx.access.can(operation.requires, operation.projectScoped ? projectId : null)) {
    throw new HttpsError('permission-denied', '您目前沒有這項操作的權限');
  }
  if (operation.projectScoped && !projectId) throw new HttpsError('failed-precondition', '缺少建案');
}

function assertPending(doc) {
  if (doc.status !== 'pending') throw new HttpsError('failed-precondition', doc.status === 'cancelled' ? '這張預覽卡已取消' : '這張預覽卡已執行過');
  if (doc.expiresAt.toMillis() < Date.now()) throw new HttpsError('failed-precondition', '預覽卡已逾時，請重新提出');
}

async function verifyPassword(ctx, password) {
  const ref = ctx.db.collection(ATTEMPTS).doc(ctx.access.userKey);
  const outcome = await ctx.db.runTransaction(async tx => {
    const [attempt, user] = [await tx.get(ref), await tx.get(ctx.db.collection('users').doc(ctx.access.userKey))];
    const a = attempt.exists ? attempt.data() : {};
    if (a.lockedUntil && a.lockedUntil.toMillis() > Date.now()) return 'locked';
    if (password && user.exists && String(user.data().password) === String(password)) {
      if (attempt.exists) tx.delete(ref);
      return 'ok';
    }
    if (!password) return 'missing';
    const failures = (a.lockedUntil ? 0 : a.failures || 0) + 1;
    tx.set(ref, { failures, lockedUntil: failures >= MAX_ATTEMPTS ? Timestamp.fromMillis(Date.now() + LOCK_MS) : null, updatedAt: FieldValue.serverTimestamp() });
    return failures >= MAX_ATTEMPTS ? 'locked' : 'wrong';
  });
  if (outcome === 'ok') return;
  const message = { missing: '請輸入登入密碼', wrong: '密碼錯誤', locked: '密碼錯誤次數過多，請 10 分鐘後再試' }[outcome];
  throw new HttpsError('failed-precondition', message, { reason: `password-${outcome}` });
}

const trimRows = rows => (Array.isArray(rows) ? rows : []).slice(0, 500).map(r => ({
  key: String(r?.key ?? '').slice(0, 200), title: String(r?.title ?? '').slice(0, 200),
  fields: (Array.isArray(r?.fields) ? r.fields : []).slice(0, 80).map(f => clean({ key: f?.key, label: f?.label, before: f?.before ?? null, after: f?.after ?? null })),
}));

/**
 * 使用者按下確認：重新檢查權限、期限、筆數與密碼，並以交易標記為執行中，避免重複執行。
 * rows 為使用者最後確認的內容（可能在卡片上改過或取消部分勾選），寫入稽核紀錄。
 */
async function authorize(ctx, { proposalId, rows, highRisk, password }) {
  const { ref, doc, operation } = await load(ctx, proposalId);
  assertPending(doc);
  assertAllowed(ctx, operation, doc.projectId);
  const confirmed = trimRows(rows);
  if (!confirmed.length) throw new HttpsError('invalid-argument', '沒有要執行的項目');
  // 前端只能把風險調高，不能調低
  const risk = highRisk === true ? 'high' : riskOf(operation, confirmed.length, ctx.settings.batchThreshold);
  if (risk === 'high') await verifyPassword(ctx, password);
  await ctx.db.runTransaction(async tx => {
    const s = await tx.get(ref);
    assertPending(s.data());
    tx.set(ref, { status: 'executing', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    tx.set(ctx.db.collection(LOGS).doc(proposalId), {
      userKey: doc.userKey, userName: doc.userName, projectId: doc.projectId, projectName: doc.projectName,
      operationId: doc.operationId, label: doc.label, domain: doc.domain, risk, irreversible: doc.irreversible,
      rows: fits(JSON.stringify(confirmed)) ? JSON.stringify(confirmed) : JSON.stringify(confirmed.map(r => ({ title: r.title }))), rowCount: confirmed.length,
      threadId: doc.threadId, sourceMessage: doc.sourceMessage, status: 'executing', createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { doc, operation, rows };
}

const RESULT_STATUS = ['success', 'partial', 'failed'];

async function complete(ctx, proposalId, result) {
  const { ref, doc } = await load(ctx, proposalId);
  if (doc.status !== 'executing') throw new HttpsError('failed-precondition', '這張預覽卡不在執行中');
  const status = RESULT_STATUS.includes(result?.status) ? result.status : 'failed';
  const undo = result?.undo && !doc.irreversible ? JSON.stringify(result.undo) : null;
  const canUndo = !!undo && fits(undo);
  const texts = v => (Array.isArray(v) ? v : []).slice(0, 300).map(x => String(x).slice(0, 500));
  await ref.set({ status: 'done', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await ctx.db.collection(LOGS).doc(proposalId).set({
    status, applied: texts(result?.applied), failed: texts(result?.failed), undo: canUndo ? undo : null, finishedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  return { status, canUndo };
}

async function cancel(ctx, proposalId) {
  const { ref, doc } = await load(ctx, proposalId);
  if (doc.status === 'pending') await ref.set({ status: 'cancelled', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
}

/** 逾時的預覽卡用同樣內容重新建立 */
async function renew(ctx, proposalId) {
  const { ref, doc, operation } = await load(ctx, proposalId);
  if (doc.status !== 'pending') throw new HttpsError('failed-precondition', '這張預覽卡已處理');
  assertAllowed(ctx, operation, doc.projectId);
  const expiresAt = Timestamp.fromMillis(Date.now() + TTL_MS);
  await ref.set({ expiresAt, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  return payloadOf(ref.id, { ...doc, expiresAt });
}

async function beginUndo(ctx, proposalId) {
  const { doc, operation } = await load(ctx, proposalId);
  assertAllowed(ctx, operation, doc.projectId);
  const logRef = ctx.db.collection(LOGS).doc(proposalId);
  const undo = await ctx.db.runTransaction(async tx => {
    const s = await tx.get(logRef);
    const log = s.data() || {};
    if (!log.undo) throw new HttpsError('failed-precondition', '這次修改無法復原');
    if (log.undoStatus === 'undoing' || log.undoStatus === 'undone') throw new HttpsError('failed-precondition', '已經復原過了');
    tx.set(logRef, { undoStatus: 'undoing', undoStartedAt: FieldValue.serverTimestamp() }, { merge: true });
    return parse(log.undo);
  });
  return { undo, doc, operation };
}

async function finishUndo(ctx, proposalId, { ok, message }) {
  const { doc } = await load(ctx, proposalId);
  await ctx.db.collection(LOGS).doc(proposalId).set({
    undoStatus: ok ? 'undone' : 'failed', undoMessage: String(message || '').slice(0, 1000), undoneAt: ok ? FieldValue.serverTimestamp() : null,
  }, { merge: true });
  return doc;
}

module.exports = {
  PROPOSALS, LOGS, DEFAULT_BATCH_THRESHOLD, riskOf, payloadOf, create, load, assertAllowed, assertPending,
  authorize, complete, cancel, renew, beginUndo, finishUndo, verifyPassword,
};
