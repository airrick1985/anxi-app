// 預覽卡：aiAvatarProposals/{id}；執行紀錄：aiAvatarLogs/{同一 id}
// 流程：propose（模型）→ 前端準備預覽 → 使用者確認 → authorize（後端重新檢查權限、密碼）→ 執行 → complete（記錄結果與復原資料）
// 模型沒有任何可以直接寫入的路徑；模型輸出頂多產生一張草案。
// 內容、結果與復原資料加密存放（vault.js），直接改資料庫偽造的解不開，不會被執行或復原。

const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { clean, SECRET_KEY } = require('./sanitize');
const { seal, open } = require('./vault');

const PROPOSALS = 'aiAvatarProposals';
const LOGS = 'aiAvatarLogs';
const ATTEMPTS = 'aiAvatarPasswordAttempts';
const TTL_MS = 30 * 60 * 1000;
const MAX_SEALED = 480 * 1024; // 一份紀錄有兩個大欄位（內容、復原資料），合計要小於 Firestore 的 1MB
const DEFAULT_BATCH_THRESHOLD = 2;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 10 * 60 * 1000;
const MAX_ROWS = 1000;
const MAX_FIELDS = 200;

const fits = sealed => !sealed || sealed.length <= MAX_SEALED;
const itemsAt = id => `${PROPOSALS}/${id}#items`;
const sourceAt = id => `${PROPOSALS}/${id}#source`;
const logAt = (id, field) => `${LOGS}/${id}#${field}`;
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
  const source = String(sourceMessage || '').slice(0, 1000);
  const ref = ctx.db.collection(PROPOSALS).doc();
  const itemsEnc = await seal(itemsAt(ref.id), json);
  if (!fits(itemsEnc)) throw new Error('資料量太大，請分批處理');
  const doc = {
    userKey: ctx.access.userKey, userName: ctx.access.name, sessionId: ctx.access.user.sessionId || null,
    threadId, operationId: operation.id, label: operation.label, domain: operation.domain,
    projectId: project?.projectId || null, projectName: project?.projectName || '',
    itemsEnc, itemCount: items.length, paramsSchema: JSON.stringify(operation.params),
    risk: riskOf(operation, items.length, ctx.settings.batchThreshold), baseRisk: operation.risk, batchThreshold: Number(ctx.settings.batchThreshold) || DEFAULT_BATCH_THRESHOLD,
    irreversible: operation.irreversible === true,
    runner: operation.server ? 'server' : 'client', status: 'pending',
    sourceEnc: await seal(sourceAt(ref.id), source),
    createdAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(Date.now() + TTL_MS),
  };
  await ref.set(doc);
  return payloadOf(ref.id, { ...doc, items: json });
}

async function load(ctx, proposalId) {
  if (!proposalId || typeof proposalId !== 'string' || proposalId.includes('/')) throw new HttpsError('invalid-argument', '缺少預覽卡編號');
  const ref = ctx.db.collection(PROPOSALS).doc(proposalId);
  const snap = await ref.get();
  if (!snap.exists || snap.data().userKey !== ctx.access.userKey) throw new HttpsError('not-found', '找不到這張預覽卡');
  const items = await open(itemsAt(proposalId), snap.data().itemsEnc);
  if (!items) throw new HttpsError('failed-precondition', '預覽卡內容無法驗證，請重新提出');
  const doc = { ...snap.data(), items, sourceMessage: (await open(sourceAt(proposalId), snap.data().sourceEnc)) || '' };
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

// 預覽卡上讓使用者自行填的機密欄位（例如新人員的初始密碼）只在執行端使用，後端任何紀錄都不保存原值
const maskField = f => {
  if (!SECRET_KEY.test(String(f?.key ?? '')) && !SECRET_KEY.test(String(f?.label ?? ''))) return f;
  const hide = v => (v === null || v === undefined || v === '' ? v : '•••');
  return { ...f, before: hide(f.before), after: hide(f.after) };
};
const maskRows = rows => rows.map(r => (Array.isArray(r?.fields) ? { ...r, fields: r.fields.map(maskField) } : r));

const trimRows = rows => (Array.isArray(rows) ? rows : []).map(r => ({
  key: String(r?.key ?? '').slice(0, 200), title: String(r?.title ?? '').slice(0, 200),
  fields: (Array.isArray(r?.fields) ? r.fields : []).map(f => clean(maskField({ key: f?.key, label: f?.label, before: f?.before ?? null, after: f?.after ?? null }))),
}));

/** 稽核紀錄必須完整：放不下就只留有變更的欄位，還是放不下就不執行 */
async function sealAudit(proposalId, rows) {
  if (rows.length > MAX_ROWS || rows.some(r => r.fields.length > MAX_FIELDS)) throw new HttpsError('invalid-argument', `一次最多 ${MAX_ROWS} 筆，請分批處理`);
  const full = await seal(logAt(proposalId, 'rows'), rows);
  if (fits(full)) return full;
  const changed = await seal(logAt(proposalId, 'rows'), rows.map(r => ({ ...r, fields: r.fields.filter(f => JSON.stringify(f.before) !== JSON.stringify(f.after)) })));
  if (!fits(changed)) throw new HttpsError('invalid-argument', '資料量太大，請分批處理');
  return changed;
}

/**
 * 由後端執行的操作：把前端送回的內容綁定到後端剛產生的預覽。
 * 只接受預覽裡有的列與欄位；只有可編輯欄位的新值採用使用者改過的，其餘（含 data）一律用後端的。
 * @returns {{ rows: object[], conflicts: string[] }} conflicts：預覽後資料已變動、內容對不上的列
 */
function bindRows(fresh, incoming) {
  const byKey = new Map((fresh || []).map(r => [String(r.key), r]));
  const used = new Set();
  const rows = []; const conflicts = [];
  for (const sent of Array.isArray(incoming) ? incoming : []) {
    const key = String(sent?.key ?? '');
    const base = byKey.get(key);
    if (!base || used.has(key)) throw new HttpsError('invalid-argument', '內容與預覽不符，請重新提出');
    used.add(key);
    const sentFields = new Map((Array.isArray(sent.fields) ? sent.fields : []).map(f => [String(f?.key), f]));
    const same = !base.blocked && sentFields.size === base.fields.length && base.fields.every(f => sentFields.has(String(f.key)));
    if (!same) { conflicts.push(`${base.title}：${base.blocked || '資料在預覽後已變更，請重新提出'}`); continue; }
    rows.push({ ...base, fields: base.fields.map(f => {
      const s = sentFields.get(String(f.key));
      // before 用使用者當時看到的，執行時才比對得出「已被其他人修改」
      return { ...f, before: s.before ?? null, after: f.editable === false ? f.after : s.after ?? null };
    }) });
  }
  return { rows, conflicts };
}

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
  const rowsEnc = await sealAudit(proposalId, confirmed);
  const sourceEnc = await seal(logAt(proposalId, 'source'), doc.sourceMessage);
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
      rowsEnc, rowCount: confirmed.length, runner: doc.runner, // client：結果由使用者的瀏覽器回報
      threadId: doc.threadId, sourceEnc, status: 'executing', createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { doc, operation, rows };
}

const RESULT_STATUS = ['success', 'partial', 'failed'];

async function complete(ctx, proposalId, result) {
  const { ref, doc } = await load(ctx, proposalId);
  if (doc.status !== 'executing') throw new HttpsError('failed-precondition', '這張預覽卡不在執行中');
  const status = RESULT_STATUS.includes(result?.status) ? result.status : 'failed';
  const undoEnc = result?.undo && !doc.irreversible ? await seal(logAt(proposalId, 'undo'), result.undo) : null;
  const canUndo = !!undoEnc && fits(undoEnc);
  const texts = v => (Array.isArray(v) ? v : []).slice(0, 300).map(x => String(x).slice(0, 500));
  await ref.set({ status: 'done', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  await ctx.db.collection(LOGS).doc(proposalId).set({
    status, resultEnc: await seal(logAt(proposalId, 'result'), { applied: texts(result?.applied), failed: texts(result?.failed) }), undoEnc: canUndo ? undoEnc : null, finishedAt: FieldValue.serverTimestamp(),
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
    const data = await open(logAt(proposalId, 'undo'), log.undoEnc);
    if (!data) throw new HttpsError('failed-precondition', '這次修改無法復原');
    if (log.undoStatus === 'undoing' || log.undoStatus === 'undone') throw new HttpsError('failed-precondition', '已經復原過了');
    tx.set(logRef, { undoStatus: 'undoing', undoStartedAt: FieldValue.serverTimestamp() }, { merge: true });
    return data;
  });
  return { undo, doc, operation };
}

async function finishUndo(ctx, proposalId, { ok, message }) {
  const { doc } = await load(ctx, proposalId);
  const logRef = ctx.db.collection(LOGS).doc(proposalId);
  const undoMessageEnc = await seal(logAt(proposalId, 'undoMessage'), String(message || '').slice(0, 1000));
  await ctx.db.runTransaction(async tx => {
    if ((await tx.get(logRef)).data()?.undoStatus !== 'undoing') throw new HttpsError('failed-precondition', '沒有進行中的復原');
    tx.set(logRef, {
      undoStatus: ok ? 'undone' : 'failed', undoMessageEnc, undoneAt: ok ? FieldValue.serverTimestamp() : null,
    }, { merge: true });
  });
  return doc;
}

/** 由後端執行的操作，結果與復原資料只能由後端產生；前端不可代為開始或回報 */
async function assertClientRun(ctx, proposalId) {
  const { doc, operation } = await load(ctx, proposalId);
  if (doc.runner === 'server' || operation.server) throw new HttpsError('failed-precondition', '這項操作由後端執行');
}

/** 操作紀錄的加密欄位（管理後台用） */
async function openLog(id, d, { withRows = false } = {}) {
  const [result, source, undoMessage, rows] = await Promise.all([
    open(logAt(id, 'result'), d.resultEnc), open(logAt(id, 'source'), d.sourceEnc), open(logAt(id, 'undoMessage'), d.undoMessageEnc),
    withRows ? open(logAt(id, 'rows'), d.rowsEnc) : null,
  ]);
  return { applied: result?.applied || [], failed: result?.failed || [], sourceMessage: source || '', undoMessage: undoMessage || '', rows: rows || [] };
}

module.exports = {
  openLog, logAt, PROPOSALS, LOGS, DEFAULT_BATCH_THRESHOLD, riskOf, payloadOf, create, load, assertAllowed, assertPending,
  authorize, complete, cancel, renew, beginUndo, finishUndo, verifyPassword, maskRows, bindRows, assertClientRun,
};
