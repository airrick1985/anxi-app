// 預約異動 LINE 通知
// - bookingLineNotify：預約寫入後在背景判斷並通知，不影響預約、修改、取消本身的結果
// - bookingLineNotifyApi：「批次及系統管理 → 預約系統狀態設定 → LINE 通知」的讀取、儲存與測試
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue } = require('firebase-admin/firestore');
const { onCall } = require('../utils/accountGuard');
const { shouldBlockOutbound } = require('../utils/trialGuard');
const { SYSTEM_NOTIFY_TOKEN_ENV } = require('../lineAi/settings');
const { authenticate, loadPermissions } = require('../lineAi/auth');
const { getDb } = require('../lineAi/db');
const secrets = require('../salesAi/secrets');
const { isFriend, sendTo } = require('../notifications/projectLine');
const { classify } = require('./events');
const { buildMessage, isNight } = require('./message');
const { normalizeItem, settingsRef, loadItems, itemFor, systemsOf, listCandidates, lineIdsOf, strings, text, MAX_USERS } = require('./settings');

const EDIT_SYSTEM = '驗屋預約管理-修改';
const MAX_ITEMS = 60;
const systemToken = () => text(process.env[SYSTEM_NOTIFY_TOKEN_ENV]);

async function loadProject(db, projectId) {
  const snap = await db.collection('projects').doc(projectId).get();
  if (!snap.exists) return null;
  const data = snap.data();
  return { name: data.name || projectId, token: await secrets.getSecret(text(data.lineChannelAccessTokenSecretName)) };
}

async function notifyBookingChange({ db = getDb(), appointmentId, eventId, before, after, nowMs = Date.now() }) {
  const result = classify(before, after);
  const projectId = text(after?.projectId);
  if (!result || !projectId) return null;

  const items = await loadItems(db, projectId);
  // 改項目時，原項目與新項目的人員都要知道
  const titles = strings([after.bookingType, result.changes.bookingType?.from]);
  const users = strings(titles.map(title => itemFor(items, title))
    .filter(item => item.enabled && item.events.includes(result.event)).flatMap(item => item.users));
  if (!users.length || await shouldBlockOutbound(projectId, 'line')) return null;

  const [lineIds, project] = await Promise.all([lineIdsOf(db, projectId, users), loadProject(db, projectId)]);
  if (!lineIds.length || !project) return null;
  const message = buildMessage({ ...result, projectId, projectName: project.name, appointmentId, booking: after });
  const options = { projectToken: project.token, token: systemToken(), seed: `bookingLineNotify|${eventId}`, silent: isNight(nowMs) };
  const results = await Promise.allSettled(lineIds.map(id => sendTo(id, message, options)));
  results.filter(r => r.status === 'rejected')
    .forEach(({ reason }) => console.error(`[bookingLineNotify] ${projectId} 發送失敗:`, reason?.response?.data?.message || reason?.message));
  const countOf = channel => results.filter(r => r.value === channel).length;
  const counts = { selected: users.length, project: countOf('project'), system: countOf('system'), notFriend: countOf('none'), failed: results.filter(r => r.status === 'rejected').length };
  console.log(`[bookingLineNotify] ${projectId} ${result.event} ${appointmentId}`, JSON.stringify(counts));
  return counts;
}

const bookingLineNotify = onDocumentWritten({
  document: 'appointments/{appointmentId}', database: 'anxi-app', region: 'asia-east1', memory: '512MiB', timeoutSeconds: 60, secrets: [SYSTEM_NOTIFY_TOKEN_ENV],
}, async (event) => {
  try {
    await notifyBookingChange({
      appointmentId: event.params.appointmentId, eventId: event.id, before: event.data?.before?.data(), after: event.data?.after?.data(),
    });
  } catch (error) {
    console.error('[bookingLineNotify] 處理失敗:', error?.stack || error);
  }
});

/** 操作者可能是系統管理員，不在建案的可選人員內 */
const withSelf = (people, user) => (people.some(person => person.key === user.userKey)
  ? people : [...people, { key: user.userKey, name: user.name, lineId: user.lineId }]);
const isTitle = title => typeof title === 'string' && !!title.trim() && title.length <= 200;

async function get({ db, projectId, user }) {
  const [items, candidates] = await Promise.all([loadItems(db, projectId), listCandidates(db, projectId)]);
  const known = new Set(candidates.map(person => person.key));
  return {
    items: Object.fromEntries(Object.entries(items).map(([title, item]) => {
      const { users, ...rest } = normalizeItem(item);
      return [title, { ...rest, users: users.filter(key => known.has(key)) }];
    })),
    people: candidates.map(({ lineId, ...person }) => ({ ...person, bound: !!lineId })),
    self: { key: user.userKey, name: user.name, bound: !!user.lineId },
  };
}

/** 已綁定但兩個帳號都沒加好友的人，LINE 收不到 */
async function reach({ db, projectId, user }) {
  const [candidates, project] = await Promise.all([listCandidates(db, projectId), loadProject(db, projectId)]);
  const unreachable = await Promise.all(withSelf(candidates, user).filter(person => person.lineId).map(async ({ key, lineId }) => {
    if (project?.token && await isFriend(project.token, lineId) !== false) return null;
    return await isFriend(systemToken(), lineId) === false ? key : null;
  }));
  return { notFriends: unreachable.filter(Boolean) };
}

async function save({ db, projectId, user }, data) {
  const entries = Object.entries(data.items && typeof data.items === 'object' ? data.items : {});
  if (!entries.length || entries.length > MAX_ITEMS || !entries.every(([title]) => isTitle(title))) throw new HttpsError('invalid-argument', '設定內容不正確');
  const allowed = new Set((await listCandidates(db, projectId)).map(person => person.key));
  const items = Object.fromEntries(entries.map(([title, item]) => {
    const { users, ...rest } = normalizeItem(item);
    return [title, { ...rest, users: users.filter(key => allowed.has(key)) }];
  }));
  await settingsRef(db, projectId).set({ items, updatedAt: FieldValue.serverTimestamp(), updatedByName: user.name }, { merge: true });
  return { items };
}

/** 預約項目改名：設定搬到新名稱，並記住舊名稱供已建立的預約使用 */
async function rename({ db, projectId }, { from, to }) {
  if (!isTitle(from) || !isTitle(to) || from === to) throw new HttpsError('invalid-argument', '項目名稱不正確');
  await db.runTransaction(async (transaction) => {
    const ref = settingsRef(db, projectId);
    const snap = await transaction.get(ref);
    const items = { ...((snap.exists && snap.data()?.items) || {}) };
    if (!items[from] || items[to]) return;
    items[to] = { ...items[from], aliases: strings([...strings(items[from].aliases), from]).filter(title => title !== to) };
    delete items[from];
    transaction.update(ref, { items });
  });
  return { ok: true };
}

/** 發給勾選的人（建案可選人員或操作者自己），回傳每個人的結果：project／system 已發送，none 沒加好友，unbound 未綁定，denied 沒有權限，blocked 試用建案，failed */
async function test({ db, projectId, user }, data) {
  const keys = strings(data.keys);
  if (!isTitle(data.title) || !keys.length || keys.length > MAX_USERS) throw new HttpsError('invalid-argument', '請選擇要發送的人');
  const [people, project, blocked] = await Promise.all([withSelf(await listCandidates(db, projectId), user), loadProject(db, projectId), shouldBlockOutbound(projectId, 'line')]);
  if (!project) throw new HttpsError('not-found', '找不到建案');
  const message = buildMessage({
    event: 'customerCreate', operator: user.name, projectId, projectName: project.name, isTest: true,
    booking: { bookingType: data.title, unitId: '測試訊息', appointmentDate: new Date(), appointmentTimeSlot: '10:00', inspectionMethod: '這不是真的預約' },
  });
  const now = Date.now();
  const options = { projectToken: project.token, token: systemToken(), seed: `bookingLineNotify|test|${user.userKey}|${now}`, silent: isNight(now) };
  const sendTest = async (key) => {
    const person = people.find(p => p.key === key);
    if (!person) return 'denied';
    if (blocked) return 'blocked';
    if (!person.lineId) return 'unbound';
    try {
      return await sendTo(person.lineId, message, options);
    } catch (error) {
      console.error(`[bookingLineNotifyApi] ${projectId} 測試發送失敗:`, error?.response?.data?.message || error?.message);
      return 'failed';
    }
  };
  return { results: await Promise.all(keys.map(async key => ({ key, result: await sendTest(key) }))) };
}

const ACTIONS = { get, reach, save, rename, test };

const bookingLineNotifyApi = onCall({
  region: 'asia-east1', memory: '512MiB', timeoutSeconds: 60, secrets: [SYSTEM_NOTIFY_TOKEN_ENV],
}, async (request) => {
  const data = request.data || {};
  const action = Object.prototype.hasOwnProperty.call(ACTIONS, data.action) ? ACTIONS[data.action] : null;
  const projectId = typeof data.projectId === 'string' ? data.projectId : '';
  if (!action || !projectId || projectId.includes('/')) throw new HttpsError('invalid-argument', '不支援的操作');
  const user = await authenticate(data);
  if (!user.isAdmin && !systemsOf(await loadPermissions(user), projectId).includes(EDIT_SYSTEM)) {
    throw new HttpsError('permission-denied', '沒有這個建案的預約設定權限');
  }
  try {
    return await action({ db: getDb(), projectId, user }, data);
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    // 只記 stack：連線錯誤的物件內含 LINE 憑證
    console.error(`[bookingLineNotifyApi] ${data.action}:`, error?.stack || error);
    throw new HttpsError('internal', '系統忙碌，請再試一次');
  }
});

module.exports = { bookingLineNotify, bookingLineNotifyApi, notifyBookingChange };
