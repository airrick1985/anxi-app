// 簽約客戶管理：LINE 對話
// 一位客戶（一個 LINE 帳號）一段對話；同一人買多戶時共用。文件 ID 是帳號雜湊，與綁定資料的 userHash 相同。
// needsReply：客戶傳來後還沒有人回覆；客服回覆或標記已處理才會清除。

const { HttpsError } = require('firebase-functions/v2/https');
const bindings = require('../customerLine/store');
const { channelOfProject } = require('../customerLine/channels');
const { col, text, isDocId, seal, open, FieldValue, Timestamp, toMillis, toIso, bump } = require('./db');
const { addLog } = require('./logs');
const assets = require('./assets');
const L = require('./line');
const { notifyTargets } = require('./access');
const { staffUrl, MAX_FILE_BYTES, TEXT_LIMIT } = require('./constants');

const PAGE = 40;
const MAX_THREADS = 1000;
const MAX_ITEMS = 5; // LINE 一次最多 5 則
const REPLY_TOKEN_MS = 45 * 1000; // 官方限制約 1 分鐘，保留餘裕
const RENOTIFY_MS = 10 * 60 * 1000;
const MEDIA = { image: '圖片', video: '影片', audio: '語音', file: '檔案' };
const MAX_MEDIA_BYTES = 25 * 1024 * 1024;

const threadRef = (db, projectId, id) => col.threads(db, projectId).doc(id);
const messagesOf = ref => ref.collection('messages');

function previewOf(type, body = {}) {
  if (body.proof) return `[匯款證明] ${text(body.proof.unitId)} ${text(body.proof.period)}`.slice(0, 80);
  if (type === 'text') return text(body.text).slice(0, 80);
  if (type === 'notice') return `[通知] ${text(body.title || body.text).slice(0, 60)}`;
  if (type === 'file') return `[檔案] ${text(body.name).slice(0, 60)}`;
  if (type === 'sticker') return '[貼圖]';
  if (type === 'location') return `[位置] ${text(body.title || body.address).slice(0, 60)}`;
  if (type === 'system') return text(body.text).slice(0, 80);
  if (type === 'unsent') return '已收回訊息';
  return `[${MEDIA[type] || '訊息'}]`;
}

/** 這個 LINE 帳號目前綁定的戶別 */
async function unitsOfThread(db, projectId, threadId, botUserId) {
  const snap = await db.collection(bindings.BINDINGS).where('userHash', '==', threadId).get();
  return snap.docs.map(d => d.data()).filter(b => b.projectId === projectId && bindings.isBound(b, botUserId)).map(b => b.unitId).sort();
}

/** 取得對話；還沒有時依 LINE 資料建立 */
async function ensureThread(db, projectId, { botUserId, profile }) {
  const id = await bindings.userHash(botUserId, profile.lineUserId);
  const ref = threadRef(db, projectId, id);
  const snap = await ref.get();
  const known = snap.exists ? await open(snap.data().profileEnc) : null;
  if (!known || (profile.name && (known.name !== profile.name || known.pictureUrl !== profile.pictureUrl))) {
    await ref.set({ botUserId, profileEnc: await seal({ ...known, ...profile }), ...(snap.exists ? {} : { needsReply: false, pendingCount: 0, blocked: false, createdAt: FieldValue.serverTimestamp() }) }, { merge: true });
  }
  return { id, ref, profile: { ...known, ...profile }, data: snap.exists ? snap.data() : {} };
}

async function threadOfUnit(db, projectId, unitId) {
  const [channel, snap] = await Promise.all([channelOfProject(projectId), bindings.bindingRef(db, projectId, unitId).get()]);
  if (!channel || !bindings.isBound(snap.data(), channel.botUserId)) return null;
  const profile = await bindings.readProfile(snap.data());
  if (!profile?.lineUserId) return null;
  return { ...(await ensureThread(db, projectId, { botUserId: channel.botUserId, profile })), blocked: snap.data().blocked === true };
}

async function requireThread(db, projectId, threadId) {
  if (!isDocId(threadId)) throw new HttpsError('invalid-argument', '缺少對話');
  const ref = threadRef(db, projectId, threadId);
  const [snap, channel] = await Promise.all([ref.get(), channelOfProject(projectId)]);
  if (!snap.exists) throw new HttpsError('not-found', '找不到這段對話');
  if (!channel) throw new HttpsError('failed-precondition', '本案尚未設定官方 LINE');
  if (snap.data().botUserId !== channel.botUserId) throw new HttpsError('failed-precondition', '這段對話屬於先前的官方帳號，請客戶重新綁定');
  return { id: ref.id, ref, channel, data: snap.data(), profile: await open(snap.data().profileEnc) || {} };
}

// ───────── 客戶傳來 ─────────

const wantsMessage = event => event?.source?.type === 'user' && !!event.source.userId
  && ((event.type === 'message' && !!event.message?.id) || event.type === 'unsend');

async function readIncoming(db, projectId, threadId, event, client) {
  const m = event.message;
  if (m.type === 'text') return { type: 'text', body: { text: String(m.text || '').slice(0, TEXT_LIMIT) } };
  if (m.type === 'sticker') return { type: 'sticker', body: { stickerId: m.stickerId, keywords: (m.keywords || []).slice(0, 3) } };
  if (m.type === 'location') return { type: 'location', body: { title: m.title || '', address: m.address || '', lat: m.latitude, lng: m.longitude } };
  if (!MEDIA[m.type]) return { type: 'text', body: { text: '[不支援的訊息，請到 LINE 官方後台查看]' } };
  const name = m.fileName || `${MEDIA[m.type]}_${new Date(event.timestamp || Date.now()).toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' }).replace(/-/g, '')}`;
  if (m.contentProvider?.type === 'external' || Number(m.fileSize) > MAX_MEDIA_BYTES) return { type: 'file', body: { name, note: '檔案過大，請到 LINE 官方後台查看' } };
  try {
    const { buffer, contentType } = await client.content(m.id);
    if (buffer.length > MAX_FILE_BYTES) return { type: 'file', body: { name, note: '檔案過大，請到 LINE 官方後台查看' } };
    const asset = await assets.saveAsset(db, projectId, { buffer, name, mime: contentType, source: 'customer', threadId });
    return { type: m.type === 'file' ? 'file' : m.type, body: { name: asset.name }, assetId: asset.id };
  } catch (e) {
    console.error(`[customerCare] 下載客戶檔案失敗 ${projectId}: ${e.message}`);
    return { type: 'file', body: { name, note: '檔案下載失敗，請到 LINE 官方後台查看' } };
  }
}

/** 寫入一則客戶訊息並更新對話；LINE 重送同一則時略過。回傳是否為新訊息 */
async function addIncoming(db, projectId, thread, { messageId, at, type, body, assetId = null, extra = {} }) {
  const ref = messagesOf(thread.ref).doc(messageId);
  try {
    await ref.create({ dir: 'in', type, bodyEnc: await seal(body), assetId, at: Timestamp.fromMillis(at), status: 'received', ...extra });
  } catch (e) {
    if (e.code === 6) return false;
    throw e;
  }
  return true;
}

async function markPending(db, thread, { at, type, body, token = {} }) {
  const previewEnc = await seal(previewOf(type, body));
  return db.runTransaction(async (tx) => {
    const data = (await tx.get(thread.ref)).data() || {};
    const waiting = data.needsReply === true;
    const notifiedAt = toMillis(data.notifiedAt);
    const now = Date.now();
    // 第一則立刻通知；之後 10 分鐘內的訊息合併成一次，由排程發送
    const notifyNow = !waiting || !notifiedAt;
    tx.set(thread.ref, {
      needsReply: true, pendingCount: waiting ? (data.pendingCount || 0) + 1 : 1, waitingSince: waiting ? data.waitingSince || Timestamp.fromMillis(at) : Timestamp.fromMillis(at),
      lastAt: Timestamp.fromMillis(at), lastDir: 'in', previewEnc, ...token,
      ...(notifyNow ? { notifiedAt: Timestamp.fromMillis(now), notifyDueAt: null } : { notifyDueAt: data.notifyDueAt || Timestamp.fromMillis(Math.max(now, notifiedAt + RENOTIFY_MS)) }),
    }, { merge: true });
    return notifyNow;
  });
}

async function handleUnsend(db, projectId, thread, messageId) {
  const ref = messagesOf(thread.ref).doc(`in_${messageId}`);
  const snap = await ref.get();
  if (!snap.exists) return;
  if (snap.data().assetId) await assets.removeAsset(db, projectId, snap.data().assetId).catch(e => console.warn(`[customerCare] 刪除收回的檔案失敗: ${e.message}`));
  await ref.set({ type: 'unsent', bodyEnc: null, assetId: null }, { merge: true });
  await thread.ref.set({ previewEnc: await seal(previewOf('unsent')) }, { merge: true });
}

async function receive(db, channel, event, client) {
  const { projectId, botUserId } = channel;
  const lineUserId = event.source.userId;
  const id = await bindings.userHash(botUserId, lineUserId);
  const existing = await threadRef(db, projectId, id).get();
  if (event.type === 'unsend') {
    if (existing.exists) await handleUnsend(db, projectId, { ref: existing.ref }, event.unsend?.messageId);
    await bump(db, projectId);
    return;
  }
  // 每次都更新名稱與頭像：客戶換頭像後原本的圖片網址會失效
  const p = await client.userProfile(lineUserId).catch(() => ({}));
  const thread = await ensureThread(db, projectId, { botUserId, profile: { lineUserId, ...(p.displayName ? { name: p.displayName, pictureUrl: p.pictureUrl || null } : {}) } });
  const at = Number(event.timestamp) || Date.now();
  const content = await readIncoming(db, projectId, id, event, client);
  const added = await addIncoming(db, projectId, thread, { messageId: `in_${event.message.id}`, at, ...content });
  if (!added) return;
  const token = {
    replyEnc: event.replyToken ? await seal(event.replyToken) : null, replyAt: event.replyToken ? Timestamp.fromMillis(at) : null,
    ...(event.message.markAsReadToken ? { readEnc: await seal(event.message.markAsReadToken) } : {}),
  };
  const notifyNow = await markPending(db, thread, { at, ...content, token });
  await bump(db, projectId);
  if (notifyNow) await notifyIncoming(db, projectId, id);
}

/** 通知客服有新訊息：最多列出最近 3 則 */
async function notifyIncoming(db, projectId, threadId) {
  try {
    const ref = threadRef(db, projectId, threadId);
    const [snap, project, channel] = await Promise.all([ref.get(), db.collection('projects').doc(projectId).get(), channelOfProject(projectId)]);
    const data = snap.data();
    if (!data?.needsReply) return;
    const unitIds = channel ? await unitsOfThread(db, projectId, threadId, channel.botUserId) : [];
    const units = unitIds.length ? await db.getAll(...unitIds.map(u => col.units(db, projectId).doc(u))) : [];
    const owners = [...new Set([...units.map(u => u.data()?.assigneeKey), unitIds.length ? null : data.assigneeKey].filter(Boolean))];
    const targets = await notifyTargets(db, projectId, owners);
    if (!targets.length) return;
    const recent = (await messagesOf(ref).orderBy('at', 'desc').limit(3).get()).docs.filter(d => d.data().dir === 'in').reverse();
    const lines = await Promise.all(recent.slice(-Math.min(3, data.pendingCount || 1)).map(async d => previewOf(d.data().type, await open(d.data().bodyEnc) || {})));
    const names = unitIds.length ? await db.getAll(...unitIds.map(u => db.collection('salesHouseholds').doc(`${projectId}_${u}`))) : [];
    const profile = await open(data.profileEnc) || {};
    await L.notifyStaff(projectId, targets, L.staffMessage({
      projectName: project.data()?.name || projectId, title: unitIds.length ? `${unitIds.join('、')} ${text(names[0]?.data()?.buyerName)}` : `未綁定客戶 ${profile.name || ''}`,
      lines, url: staffUrl(projectId, { careThread: threadId }), action: '開啟對話',
    }));
  } catch (e) {
    console.error(`[customerCare] 來訊通知失敗 ${projectId}: ${e.message}`);
  }
}

/** 排程：發送合併後的來訊通知 */
async function runDueNotifications(db, projectId) {
  const snap = await col.threads(db, projectId).where('notifyDueAt', '<=', Timestamp.now()).limit(50).get();
  for (const doc of snap.docs) {
    const due = await db.runTransaction(async (tx) => {
      const data = (await tx.get(doc.ref)).data();
      if (!data?.notifyDueAt || toMillis(data.notifyDueAt) > Date.now()) return false;
      tx.set(doc.ref, { notifyDueAt: null, ...(data.needsReply ? { notifiedAt: Timestamp.now() } : {}) }, { merge: true });
      return data.needsReply === true;
    });
    if (due) await notifyIncoming(db, projectId, doc.id);
  }
}

/** 綁定、封鎖等事件也留在對話裡 */
async function addSystemMessage(db, projectId, threadId, message) {
  const ref = threadRef(db, projectId, threadId);
  await messagesOf(ref).add({ dir: 'sys', type: 'system', bodyEnc: await seal({ text: message }), assetId: null, at: Timestamp.now(), status: 'sent' });
  await ref.set({ lastAt: Timestamp.now(), lastDir: 'sys', previewEnc: await seal(message) }, { merge: true });
}

async function onBound(db, channel, { unitId, profile }) {
  const thread = await ensureThread(db, channel.projectId, { botUserId: channel.botUserId, profile });
  await addSystemMessage(db, channel.projectId, thread.id, `${unitId} 完成綁定`);
  await bump(db, channel.projectId);
}

async function onBlockChange(db, channel, lineUserId, blocked) {
  const id = await bindings.userHash(channel.botUserId, lineUserId);
  const ref = threadRef(db, channel.projectId, id);
  if (!(await ref.get()).exists) return;
  await ref.set({ blocked }, { merge: true });
  await addSystemMessage(db, channel.projectId, id, blocked ? '客戶封鎖了官方帳號' : '客戶重新加入好友');
  await bump(db, channel.projectId);
}

// ───────── 客服發送 ─────────

/** 剛收到客戶訊息時用免費的回覆憑證；憑證只能用一次，先在交易中取走 */
async function takeReplyToken(db, ref) {
  const sealed = await db.runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data() || {};
    if (!data.replyEnc || Date.now() - (toMillis(data.replyAt) || 0) > REPLY_TOKEN_MS) return null;
    tx.set(ref, { replyEnc: null, replyAt: null }, { merge: true });
    return data.replyEnc;
  });
  return sealed ? open(sealed) : null;
}

/** @returns {{ via: 'reply'|'push' }} */
async function deliver(db, { client, ref, lineUserId, messages, seed, allowReply }) {
  const token = allowReply ? await takeReplyToken(db, ref) : null;
  if (token) {
    try {
      await client.reply(token, messages);
      return { via: 'reply' };
    } catch (e) {
      // 只有 LINE 明確拒絕（憑證失效）才改用主動發送；連線中斷時不確定是否已送達，交給客服判斷
      if (e.status !== 400) throw e;
    }
  }
  await client.pushOnce(lineUserId, messages, seed);
  return { via: 'push' };
}

async function buildItems(db, projectId, items) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) throw new HttpsError('invalid-argument', '請輸入訊息');
  if (list.length > MAX_ITEMS) throw new HttpsError('invalid-argument', `一次最多 ${MAX_ITEMS} 則`);
  return Promise.all(list.map(async (item) => {
    if (item?.type === 'asset') {
      const asset = await assets.getAsset(db, projectId, item.assetId);
      if (!asset) throw new HttpsError('not-found', '檔案已不存在，請重新選擇');
      return { type: asset.kind, body: { name: asset.name }, assetId: asset.id, line: await L.assetMessage(projectId, asset) };
    }
    const value = String(item?.text || '').trim();
    if (!value) throw new HttpsError('invalid-argument', '請輸入訊息');
    if (value.length > TEXT_LIMIT) throw new HttpsError('invalid-argument', `單則訊息最多 ${TEXT_LIMIT} 字`);
    return { type: 'text', body: { text: value }, assetId: null, line: L.textMessage(value) };
  }));
}

async function resolveTarget(db, projectId, { threadId, unitId }) {
  if (threadId) return requireThread(db, projectId, threadId);
  const own = await threadOfUnit(db, projectId, text(unitId));
  if (!own) throw new HttpsError('failed-precondition', '這一戶還沒有綁定官方 LINE');
  return requireThread(db, projectId, own.id);
}

/**
 * 客服發送。clientId 由前端產生：重複送出（網路不穩、連點）時不會重複發給客戶
 * 發送失敗的訊息留在對話中，可用同一個 clientId 重送
 */
async function send(db, projectId, user, { threadId, unitId, items, clientId }) {
  if (!/^[A-Za-z0-9_-]{8,60}$/.test(String(clientId || ''))) throw new HttpsError('invalid-argument', '缺少訊息編號');
  const thread = await resolveTarget(db, projectId, { threadId, unitId });
  if (!thread.profile.lineUserId) throw new HttpsError('failed-precondition', '找不到客戶的 LINE 帳號');
  const built = await buildItems(db, projectId, items);
  const refs = built.map((_, i) => messagesOf(thread.ref).doc(`out_${clientId}_${i}`));
  const before = await refs[0].get();
  if (before.exists && ['sent', 'sending'].includes(before.data().status) && Date.now() - (toMillis(before.data().at) || 0) < 60000) return present(db, projectId, thread.id, refs);
  const at = Date.now();
  const batch = db.batch();
  await Promise.all(built.map(async (b, i) => ({ ref: refs[i], bodyEnc: await seal(b.body), b, i }))).then(rows => rows.forEach(({ ref, bodyEnc, b, i }) => batch.set(ref, {
    dir: 'out', type: b.type, bodyEnc, assetId: b.assetId, at: Timestamp.fromMillis(at + i), status: 'sending', error: null, byKey: user.userKey, byName: user.name, kind: 'chat',
  })));
  await batch.commit();
  let failure = null;
  let via = null;
  if (await L.shouldBlockOutbound(projectId, 'line')) via = 'blocked';
  else {
    try {
      ({ via } = await deliver(db, { client: await L.careClient(projectId), ref: thread.ref, lineUserId: thread.profile.lineUserId, messages: built.map(b => b.line), seed: `${projectId}:${clientId}`, allowReply: true }));
    } catch (e) {
      failure = L.friendlySendError(e);
      console.warn(`[customerCare] 發送失敗 ${projectId}: ${e.message}`);
    }
  }
  const last = built[built.length - 1];
  const previewEnc = await seal(previewOf(last.type, last.body));
  const done = db.batch();
  refs.forEach(ref => done.set(ref, { status: failure ? 'failed' : 'sent', error: failure, via }, { merge: true }));
  if (!failure) done.set(thread.ref, { ...cleared(user), lastAt: Timestamp.fromMillis(at + built.length), lastDir: 'out', previewEnc }, { merge: true });
  await done.commit();
  const unitIds = await unitsOfThread(db, projectId, thread.id, thread.channel.botUserId);
  await addLog(db, projectId, { user, action: failure ? 'send-failed' : 'send', unitIds, threadId: thread.id, summary: built.map(b => previewOf(b.type, b.body)).join('、') + (failure ? `（${failure}）` : '') });
  await bump(db, projectId);
  return present(db, projectId, thread.id, refs);
}

const cleared = user => ({ needsReply: false, pendingCount: 0, waitingSince: null, notifyDueAt: null, notifiedAt: null, handledByName: user.name });

async function markHandled(db, projectId, user, { threadId, handled }) {
  const thread = await requireThread(db, projectId, threadId);
  await thread.ref.set(handled === false ? { needsReply: true, pendingCount: 1 } : cleared(user), { merge: true });
  await addLog(db, projectId, { user, action: handled === false ? 'mark-pending' : 'mark-handled', unitIds: await unitsOfThread(db, projectId, thread.id, thread.channel.botUserId), threadId });
  await bump(db, projectId);
}

/** 通知、案件進度等也寫進對話 */
async function addOutgoing(db, projectId, threadId, { id, type = 'notice', body, assetId = null, by, status = 'sent', error = null, kind = 'notice', noticeId = null, at = Date.now() }) {
  const ref = threadRef(db, projectId, threadId);
  await messagesOf(ref).doc(id).set({
    dir: 'out', type, bodyEnc: await seal(body), assetId, at: Timestamp.fromMillis(at), status, error, byKey: by?.userKey || null, byName: by?.name || '系統', kind, noticeId,
  });
  if (status === 'sent') await ref.set({ lastAt: Timestamp.fromMillis(at), lastDir: 'out', previewEnc: await seal(previewOf(type, body)) }, { merge: true });
}

// ───────── 讀取 ─────────

async function presentMessage(db, projectId, doc) {
  const m = doc.data();
  const [body, asset] = await Promise.all([open(m.bodyEnc), m.assetId ? assets.getAsset(db, projectId, m.assetId) : null]);
  return {
    id: doc.id, dir: m.dir, type: m.type, at: toIso(m.at), body: body || {}, asset: await assets.presentAsset(projectId, asset), status: m.status,
    error: m.error || null, byName: m.byName || '', byKey: m.byKey || null, kind: m.kind || null, noticeId: m.noticeId || null, recordId: m.recordId || null, unitId: m.unitId || null,
  };
}

const present = async (db, projectId, threadId, refs) => ({
  threadId, messages: await Promise.all((await db.getAll(...refs)).map(d => presentMessage(db, projectId, d))),
});

async function listThreads(db, projectId) {
  const channel = await channelOfProject(projectId);
  if (!channel) return { ready: false, threads: [] };
  const [snap, bound] = await Promise.all([
    col.threads(db, projectId).orderBy('lastAt', 'desc').limit(MAX_THREADS).get(),
    db.collection(bindings.BINDINGS).where('projectId', '==', projectId).get(),
  ]);
  const unitsByThread = new Map();
  bound.docs.map(d => d.data()).filter(b => bindings.isBound(b, channel.botUserId)).forEach(b => unitsByThread.set(b.userHash, [...(unitsByThread.get(b.userHash) || []), b.unitId]));
  const rows = await Promise.all(snap.docs.filter(d => d.data().botUserId === channel.botUserId).map(async (d) => {
    const t = d.data();
    const profile = await open(t.profileEnc) || {};
    return {
      id: d.id, lineName: profile.name || '', pictureUrl: profile.pictureUrl || null, unitIds: (unitsByThread.get(d.id) || []).sort(),
      preview: await open(t.previewEnc) || '', lastAt: toIso(t.lastAt), lastDir: t.lastDir || null, needsReply: t.needsReply === true, pendingCount: t.pendingCount || 0,
      waitingSince: toIso(t.waitingSince), blocked: t.blocked === true, assigneeKey: t.assigneeKey || null, assigneeName: t.assigneeName || '',
    };
  }));
  return { ready: true, channelName: channel.displayName, threads: rows };
}

/** 一段對話的訊息，由新到舊分頁；before 為上一頁最舊一則的 id */
async function listMessages(db, projectId, { threadId, before }) {
  const thread = await requireThread(db, projectId, threadId);
  let query = messagesOf(thread.ref).orderBy('at', 'desc');
  if (isDocId(before)) {
    const cursor = await messagesOf(thread.ref).doc(before).get();
    if (cursor.exists) query = query.startAfter(cursor);
  }
  const { docs } = await query.limit(PAGE + 1).get();
  const page = docs.slice(0, PAGE).reverse();
  if (!before && thread.data.readEnc) await sendReadMark(projectId, thread).catch(e => console.warn(`[customerCare] 標示已讀失敗: ${e.message}`));
  return {
    threadId, more: docs.length > PAGE, messages: await Promise.all(page.map(d => presentMessage(db, projectId, d))),
    needsReply: thread.data.needsReply === true, blocked: thread.data.blocked === true,
    // 45 秒內回覆不計入則數，前端用來提示
    freeReplyUntil: thread.data.replyAt ? new Date(toMillis(thread.data.replyAt) + REPLY_TOKEN_MS).toISOString() : null,
  };
}

/** 客服打開對話時，客戶端顯示已讀（官方帳號的「聊天」開啟時才有作用） */
async function sendReadMark(projectId, thread) {
  const token = await open(thread.data.readEnc);
  await thread.ref.set({ readEnc: null }, { merge: true });
  if (token && !(await L.shouldBlockOutbound(projectId, 'line'))) await (await L.careClient(projectId)).markAsRead(token);
}

async function assignThread(db, projectId, user, { threadId, assignee }) {
  const thread = await requireThread(db, projectId, threadId);
  await thread.ref.set({ assigneeKey: assignee?.userKey || null, assigneeName: assignee?.name || '' }, { merge: true });
  await addLog(db, projectId, { user, action: 'assign', threadId, summary: assignee ? `負責客服：${assignee.name}` : '取消指定負責客服' });
}

/** 刪除一位客戶的對話與檔案（依法請求刪除個資時由系統管理員執行） */
async function purge(db, projectId, user, { threadId }) {
  if (!user.isAdmin) throw new HttpsError('permission-denied', '只有系統管理員可以刪除對話');
  const thread = await requireThread(db, projectId, threadId);
  const unitIds = await unitsOfThread(db, projectId, thread.id, thread.channel.botUserId);
  let count = 0;
  for (;;) {
    const { docs } = await messagesOf(thread.ref).limit(200).get();
    if (!docs.length) break;
    for (const d of docs) if (d.data().assetId && d.data().dir === 'in') await assets.removeAsset(db, projectId, d.data().assetId);
    const batch = db.batch();
    docs.forEach(d => batch.delete(d.ref));
    await batch.commit();
    count += docs.length;
  }
  await thread.ref.delete();
  await addLog(db, projectId, { user, action: 'purge', unitIds, summary: `刪除 ${count} 則訊息` });
  await bump(db, projectId);
  return { count };
}

module.exports = {
  wantsMessage, receive, onBound, onBlockChange, notifyIncoming, runDueNotifications, threadOfUnit, unitsOfThread, requireThread, ensureThread,
  addIncoming, markPending, send, markHandled, addOutgoing, listThreads, listMessages, assignThread, purge, presentMessage, messagesOf, threadRef, previewOf,
};
