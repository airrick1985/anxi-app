// 帳號申請：申請人端（以 LIFF access token 確認 LINE 身分，沒有系統帳號也能使用）

const { HttpsError } = require('firebase-functions/v2/https');
const { verifyLineProfile } = require('../customerCare/access');
const { REQUESTS, FieldValue, Timestamp, toMillis, text, isDocId, seal, open, lineHash, requestId, addLog } = require('./store');
const { isKind, matchesKind, MAX_PENDING_PER_LINE } = require('./constants');
const { listProjects, listAccounts, friendAccounts, kindLabel } = require('./accounts');
const { accountByLine, permissionsOf, systemsOf, reviewerLineIds } = require('./people');
const { deliver, reviewerMessage } = require('./notify');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** 手機號碼就是登入帳號：統一成 09 開頭 10 碼 */
function normalizePhone(value) {
  const digits = text(value).normalize('NFKC').replace(/[\s()-]/g, '').replace(/^\+?8860?(?=9\d{8}$)/, '0');
  return /^09\d{8}$/.test(digits) ? digits : '';
}

function cleanPerson(data) {
  const name = text(data.name).replace(/\s+/g, ' ');
  const phone = normalizePhone(data.phone);
  const email = text(data.email).normalize('NFKC').toLowerCase();
  if (!name || name.length > 40) throw new HttpsError('invalid-argument', '請輸入姓名', { field: 'name' });
  if (!phone) throw new HttpsError('invalid-argument', '請輸入 09 開頭的 10 碼手機號碼', { field: 'phone' });
  if (!EMAIL.test(email) || email.length > 120) throw new HttpsError('invalid-argument', 'Email 格式不正確', { field: 'email' });
  return { name, phone, email };
}

const disabledAccount = () => new HttpsError('permission-denied', '此帳號已停用，請聯絡管理員。', { reason: 'disabled' });

async function identify(db, data) {
  const profile = await verifyLineProfile(data.liffAccessToken);
  if (typeof profile?.userId !== 'string' || !profile.userId.startsWith('U')) throw new HttpsError('unauthenticated', 'LINE 登入已失效，請重新開啟');
  const account = await accountByLine(db, profile.userId);
  return { lineId: profile.userId, lineName: text(profile.displayName).slice(0, 60), account };
}

/** 這個人在這個建案、這個功能的狀態：active 已開通、pending 審核中、rejected 未通過、none 可申請 */
async function stateOf(db, me, permissions, projectId, kind) {
  if (me.account?.isAdmin || systemsOf(permissions, projectId).some(s => matchesKind(kind, s))) return { state: 'active' };
  const snap = await db.collection(REQUESTS).doc(await requestId(me.lineId, projectId)).get();
  if (!snap.exists || !['pending', 'rejected'].includes(snap.data().status)) return { state: 'none' };
  const { name, phone, email, reason } = await open(snap.data().sealed);
  return { state: snap.data().status, form: { name, phone, email }, reason: snap.data().status === 'rejected' ? reason || '' : '' };
}

/** 開啟申請頁：連結有帶建案就用它，否則以好友關係判斷來自哪些建案帳號 */
async function start(db, data) {
  const me = await identify(db, data);
  if (me.account?.disabled) return { status: 'disabled' };
  const projects = await listProjects(db);
  const linked = isDocId(data.projectId) ? projects.find(p => p.id === data.projectId) : null;
  const kind = isKind(data.kind) ? data.kind : null;
  const targets = linked
    ? [{ projectId: linked.id, kind: kind || 'inspection' }]
    : await friendAccounts((await listAccounts(db, projects)).filter(a => !kind || a.kind === kind), me.lineId);
  const permissions = me.account ? await permissionsOf(db, me.account.userKey) : {};
  const options = await Promise.all(targets.map(async t => ({
    projectId: t.projectId, projectName: projects.find(p => p.id === t.projectId).name, kind: t.kind, kindLabel: kindLabel(t.kind),
    ...await stateOf(db, me, permissions, t.projectId, t.kind),
  })));
  options.sort((a, b) => a.projectName.localeCompare(b.projectName, 'zh-Hant') || a.kind.localeCompare(b.kind));
  return { status: 'ok', lineName: me.lineName, account: me.account ? { name: me.account.name } : null, projects: options };
}

/** 送出申請；審核前重送視為修改，不再通知審核人（改由其他功能的帳號申請時，審核人不同，要重新通知） */
async function submit(db, data) {
  const me = await identify(db, data);
  if (me.account?.disabled) throw disabledAccount();
  const { projectId, kind } = data;
  if (!isDocId(projectId) || !isKind(kind)) throw new HttpsError('invalid-argument', '缺少建案');
  const project = (await listProjects(db)).find(p => p.id === projectId);
  if (!project) throw new HttpsError('not-found', '找不到建案');

  let person;
  if (me.account) {
    const permissions = await permissionsOf(db, me.account.userKey);
    if ((await stateOf(db, me, permissions, projectId, kind)).state === 'active') throw new HttpsError('failed-precondition', '您已有此建案的權限', { reason: 'active' });
    const user = await db.collection('users').doc(me.account.userKey).get();
    person = { name: me.account.name, phone: me.account.userKey, email: text(user.data()?.email) };
  } else {
    person = cleanPerson(data);
    // 手機已有帳號：一定要先走 Email 驗證綁定，避免用別人的電話取得帳號
    const existing = await db.collection('users').doc(person.phone).get();
    if (existing.exists) {
      if (existing.data().disabled === true) throw disabledAccount();
      throw new HttpsError('already-exists', '此手機號碼已有帳號，請先綁定 LINE', { reason: 'has-account' });
    }
  }

  const id = await requestId(me.lineId, projectId);
  const hash = await lineHash(me.lineId);
  const sealed = await seal({ lineId: me.lineId, lineName: me.lineName, ...person });
  const now = Timestamp.now();
  const ref = db.collection(REQUESTS).doc(id);
  const { isNew, notify } = await db.runTransaction(async (tx) => {
    const current = await tx.get(ref);
    const before = current.data();
    const pending = before?.status === 'pending';
    if (!pending) {
      const others = await tx.get(db.collection(REQUESTS).where('lineHash', '==', hash).where('status', '==', 'pending'));
      if (others.size >= MAX_PENDING_PER_LINE) throw new HttpsError('resource-exhausted', '審核中的申請太多，請等審核完成後再申請');
    }
    tx.set(ref, {
      projectId, projectName: project.name, kind, status: 'pending', lineHash: hash, sealed,
      submittedAt: pending ? before.submittedAt : now, updatedAt: now,
    });
    return { isNew: !pending, notify: !pending || before.kind !== kind };
  });
  await addLog(db, { requestId: id, projectId, kind, action: isNew ? 'submit' : 'update' });
  if (notify) {
    try {
      const message = reviewerMessage({ id, projectName: project.name, kind, person, joining: !!me.account });
      const sent = await deliver(db, { projectId, kind }, await reviewerLineIds(db, projectId, kind), message, `accountRequest|${id}|${toMillis(now)}`);
      await ref.update({ notifiedCount: sent, notifiedAt: FieldValue.serverTimestamp() });
    } catch (e) {
      // 申請已收下，審核人仍可在人員管理看到
      console.error(`[accountRequests] 通知審核人失敗: ${e.message}`);
    }
  }
  return { state: 'pending', form: person };
}

module.exports = { start, submit, normalizePhone, cleanPerson };
