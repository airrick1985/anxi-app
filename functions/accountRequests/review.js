// 帳號申請：審核端（人員管理的「申請」分頁、LINE 通知開啟的審核頁）

const crypto = require('crypto');
const { HttpsError } = require('firebase-functions/v2/https');
const { REQUESTS, FieldValue, toMillis, toIso, text, isDocId, seal, open, addLog } = require('./store');
const { KINDS, isKind, applyUrl, MANAGE_SYSTEM } = require('./constants');
const { listProjects, listAccounts, connect, disconnect, kindLabel } = require('./accounts');
const { accountByLine, reviewerScope, systemsOf, holdersOf, isAdminUser } = require('./people');
const { cleanPerson } = require('./apply');
const { deliver, approvedMessage, rejectedMessage, sendActivationMail } = require('./notify');

const DONE_LIMIT = 100;
const PASSWORD_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const newPassword = () => Array.from({ length: 10 }, () => PASSWORD_CHARS[crypto.randomInt(PASSWORD_CHARS.length)]).join('');

async function present(doc) {
  const d = doc.data();
  const person = await open(d.sealed);
  return {
    id: doc.id, projectId: d.projectId, projectName: d.projectName, kind: d.kind, kindLabel: kindLabel(d.kind), status: d.status,
    name: person.name, phone: person.phone, email: person.email, lineName: person.lineName, reason: person.reason || '',
    submittedAt: toIso(d.submittedAt), version: toMillis(d.updatedAt), reviewedAt: toIso(d.reviewedAt), reviewerName: d.reviewerName || '', systems: d.grantedSystems || [],
  };
}

async function presentAll(docs) {
  const rows = await Promise.all(docs.map(doc => present(doc).catch((e) => { console.error(`[accountRequests] ${doc.id} 讀取失敗: ${e.message}`); return null; })));
  return rows.filter(Boolean);
}

async function pendingDocs(db, scope) {
  const snap = await db.collection(REQUESTS).where('status', '==', 'pending').get();
  return snap.docs.filter(d => scope.canReview(d.data().projectId, d.data().kind));
}

async function list(db, user, data) {
  const scope = await reviewerScope(db, user);
  const pending = await pendingDocs(db, scope);
  if (data.status !== 'done') {
    const items = await presentAll(pending);
    return { items: items.sort((a, b) => a.submittedAt.localeCompare(b.submittedAt)), pendingCount: pending.length };
  }
  const snap = await db.collection(REQUESTS).orderBy('reviewedAt', 'desc').limit(DONE_LIMIT).get();
  return { items: await presentAll(snap.docs.filter(d => scope.canReview(d.data().projectId, d.data().kind))), pendingCount: pending.length };
}

const count = async (db, user) => ({ pendingCount: (await pendingDocs(db, await reviewerScope(db, user))).length });

async function loadForReview(db, user, id) {
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少申請編號');
  const [snap, scope] = await Promise.all([db.collection(REQUESTS).doc(id).get(), reviewerScope(db, user)]);
  if (!snap.exists) throw new HttpsError('not-found', '找不到這筆申請');
  if (!scope.canReview(snap.data().projectId, snap.data().kind)) throw new HttpsError('permission-denied', '您沒有審核這筆申請的權限');
  return { snap, scope };
}

/** 可以給的權限項目：審核人自己有的（系統管理員不限） */
async function grantableFunctions(db, scope, projectId) {
  const own = scope.grantable(projectId);
  const snap = await db.collection('systemFunctions').get();
  return snap.docs.map(d => d.data()).filter(f => text(f.name) && (!own || own.includes(f.name)))
    .map(f => ({ name: f.name, description: text(f.description), limit: Number(f.quotaPerProject?.[projectId]) || 0 }));
}

/** 申請內容＋可給的權限、名額、可比照的同建案人員 */
async function detail(db, user, { id }) {
  const { snap, scope } = await loadForReview(db, user, id);
  const { projectId } = snap.data();
  const request = await present(snap);
  if (request.status !== 'pending') return { request };

  const { lineId } = await open(snap.data().sealed);
  const [functions, account, byPhone, users, permissionDocs] = await Promise.all([
    grantableFunctions(db, scope, projectId), accountByLine(db, lineId), db.collection('users').doc(request.phone).get(),
    db.collection('users').get(), db.collection('userPermissions').get(),
  ]);
  const people = new Map(users.docs.map(d => [d.id, d.data()]));
  const members = permissionDocs.docs.map(d => ({ key: d.id, user: people.get(d.id), systems: systemsOf(d.data().permissions, projectId) }))
    .filter(m => m.systems.length && !isAdminUser(m.user));
  const names = new Set(functions.map(f => f.name));
  return {
    request,
    joining: !!account,
    accountDisabled: account?.disabled === true,
    phoneTaken: !account && byPhone.exists,
    current: account ? members.find(m => m.key === account.userKey)?.systems || [] : [],
    functions: functions.map(f => ({ ...f, used: f.limit ? members.filter(m => m.systems.includes(f.name)).length : 0 })),
    references: members.filter(m => m.user && m.user.disabled !== true && m.key !== account?.userKey)
      .map(m => ({ key: m.key, name: m.user.name || m.key, companyName: m.user.companyName || '', systems: m.systems.filter(s => names.has(s)) }))
      .filter(m => m.systems.length).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')),
  };
}

const reviewedAlready = status => new HttpsError('failed-precondition', status === 'approved' ? '這筆申請已由其他人核准' : '這筆申請已由其他人退回', { reason: 'reviewed' });

/** 交易內重讀：避免兩人同時審核，或申請人剛修改過資料 */
async function readPending(tx, ref, version) {
  const snap = await tx.get(ref);
  const data = snap.data();
  if (data?.status !== 'pending') throw reviewedAlready(data?.status);
  if (Number(version) !== toMillis(data.updatedAt)) throw new HttpsError('aborted', '申請資料已更新，請重新確認', { reason: 'changed' });
  return data;
}

async function assertQuota(db, tx, projectId, name, limit) {
  const holders = await tx.get(holdersOf(db, projectId, name));
  const users = await Promise.all(holders.docs.map(d => tx.get(db.collection('users').doc(d.id))));
  if (users.filter(u => !isAdminUser(u.data())).length >= limit) throw new HttpsError('resource-exhausted', `「${name}」名額已滿（${limit} 人）`, { reason: 'quota' });
}

async function approve(db, user, data) {
  const { snap, scope } = await loadForReview(db, user, data.id);
  const { projectId, projectName, kind } = snap.data();
  const functions = await grantableFunctions(db, scope, projectId);
  const systems = [...new Set(Array.isArray(data.systems) ? data.systems.map(text) : [])];
  if (!systems.length) throw new HttpsError('invalid-argument', '請至少勾選一項權限');
  const denied = systems.filter(s => !functions.some(f => f.name === s));
  if (denied.length) throw new HttpsError('permission-denied', `您不能給予這些權限：${denied.join('、')}`);

  const password = newPassword();
  const stamp = { lastModifiedBy: user.name, lastModifiedByPhone: user.userKey };
  const done = await db.runTransaction(async (tx) => {
    const current = await readPending(tx, snap.ref, data.version);
    const sealed = await open(current.sealed);
    const account = await accountByLine(db, sealed.lineId, q => tx.get(q));
    if (account?.disabled) throw new HttpsError('failed-precondition', '申請人的帳號已停用');
    const person = account ? { name: account.name, phone: account.userKey, email: sealed.email } : cleanPerson(data);
    const userRef = db.collection('users').doc(person.phone);
    const permissionRef = db.collection('userPermissions').doc(person.phone);
    if (!account && (await tx.get(userRef)).exists) {
      throw new HttpsError('already-exists', '此手機號碼已有帳號，請申請人先綁定 LINE 再申請', { reason: 'has-account' });
    }
    const existing = account ? systemsOf((await tx.get(permissionRef)).data()?.permissions, projectId) : [];
    const added = systems.filter(s => !existing.includes(s));
    if (!added.length) throw new HttpsError('invalid-argument', '申請人已有所勾選的權限');
    for (const f of functions) if (f.limit > 0 && added.includes(f.name)) await assertQuota(db, tx, projectId, f.name, f.limit);

    const permissions = { [projectId]: { projectName, systems: [...existing, ...added] } };
    const record = { userName: person.name, permissions, lastModifiedBy: user.name, lastModifiedAt: FieldValue.serverTimestamp() };
    if (account) tx.set(permissionRef, record, { merge: true });
    else {
      tx.set(userRef, {
        ...person, password, companyName: text(data.companyName).slice(0, 80), companyTaxId: '', roles: [], allowMultiLogin: false,
        lineId: sealed.lineId, createdFrom: 'accountRequest', createdAt: FieldValue.serverTimestamp(), ...stamp,
      });
      tx.set(permissionRef, record);
    }
    tx.update(snap.ref, {
      status: 'approved', sealed: await seal({ ...sealed, ...person }), grantedSystems: added, accountCreated: !account,
      reviewedAt: FieldValue.serverTimestamp(), reviewerKey: user.userKey, reviewerName: user.name,
    });
    return { person, lineId: sealed.lineId, joining: !!account, systems: added };
  });
  await addLog(db, { requestId: snap.id, projectId, kind, action: 'approve', targetUserKey: done.person.phone, systems: done.systems, operatorKey: user.userKey, operatorName: user.name });

  // 帳號已開通；信件或 LINE 沒送達時回報給審核人，由審核人另行通知
  let emailSent = false;
  if (!done.joining) {
    emailSent = await sendActivationMail({ person: done.person, password }).then(() => true, (e) => { console.error(`[accountRequests] 開通信寄送失敗: ${e.message}`); return false; });
  }
  const message = approvedMessage({ projectName, person: done.person, joining: done.joining, emailSent });
  const lineSent = await notifyApplicant(db, { projectId, kind }, done.lineId, message, `accountRequest|${snap.id}|approved|${data.version}`);
  return { ok: true, joining: done.joining, name: done.person.name, emailSent, lineSent };
}

const notifyApplicant = (db, target, lineId, message, seed) => deliver(db, target, [lineId], message, seed)
  .then(sent => sent > 0, (e) => { console.error(`[accountRequests] 通知申請人失敗: ${e.message}`); return false; });

async function reject(db, user, data) {
  const { snap } = await loadForReview(db, user, data.id);
  const { projectId, projectName, kind } = snap.data();
  const reason = text(data.reason).slice(0, 200);
  const sealed = await db.runTransaction(async (tx) => {
    const current = await readPending(tx, snap.ref, data.version);
    const value = await open(current.sealed);
    tx.update(snap.ref, {
      status: 'rejected', sealed: await seal({ ...value, reason }),
      reviewedAt: FieldValue.serverTimestamp(), reviewerKey: user.userKey, reviewerName: user.name,
    });
    return value;
  });
  await addLog(db, { requestId: snap.id, projectId, kind, action: 'reject', operatorKey: user.userKey, operatorName: user.name });
  const message = rejectedMessage({ projectId, projectName, kind, reason });
  return { ok: true, name: sealed.name, lineSent: await notifyApplicant(db, { projectId, kind }, sealed.lineId, message, `accountRequest|${snap.id}|rejected|${data.version}`) };
}

/** 各建案、各功能的申請連結；系統管理員另可連接銷控、客服的 LINE 帳號 */
async function links(db, user) {
  const scope = await reviewerScope(db, user);
  const projects = (await listProjects(db)).filter(p => scope.canManage(p.id));
  if (!projects.length) throw new HttpsError('permission-denied', `您沒有「${MANAGE_SYSTEM}」權限`);
  const accounts = await listAccounts(db, projects);
  return {
    canConnect: scope.isAdmin,
    projects: projects.map(p => ({
      id: p.id, name: p.name,
      kinds: Object.keys(KINDS).map((kind) => {
        const account = accounts.find(a => a.projectId === p.id && a.kind === kind);
        return { kind, label: kindLabel(kind), url: applyUrl(p.id, kind), connected: !!account, accountName: account?.displayName || '' };
      }),
    })).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')),
  };
}

async function setAccount(db, user, data) {
  if (!user.isAdmin) throw new HttpsError('permission-denied', '僅限系統管理員連接 LINE 帳號');
  if (!isDocId(data.projectId) || !isKind(data.kind) || !(await listProjects(db)).some(p => p.id === data.projectId)) throw new HttpsError('invalid-argument', '缺少建案');
  if (data.remove === true) await disconnect(db, data.projectId, data.kind);
  else await connect(db, user, data.projectId, data.kind, data.accessToken);
  await addLog(db, { projectId: data.projectId, kind: data.kind, action: data.remove === true ? 'disconnect' : 'connect', operatorKey: user.userKey, operatorName: user.name });
  return links(db, user);
}

module.exports = { list, count, detail, approve, reject, links, setAccount };
