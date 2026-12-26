// 簽約客戶管理：批次通知、預約發送、繳款提醒
// 建立時只記錄「要通知誰、內容是什麼」，真正發送前才依當下資料產生名單（期間可能退戶、繳清或解除綁定）。
// 名單產生後寫進 results，中斷時由排程接續；LINE 用固定的重試金鑰，不會重複發給客戶。

const { HttpsError } = require('firebase-functions/v2/https');
const { channelOfProject } = require('../customerLine/channels');
const bindings = require('../customerLine/store');
const { recordDueState, isPlannedRecord, isBankLoanRecord, taipeiToday, isValidYmd, splitPaymentRecords } = require('../utils/paymentRecordStatus');
const { col, projectRef, text, isDocId, seal, open, FieldValue, Timestamp, toMillis, toIso, commitAll, eachLimit, bump } = require('./db');
const { addLog } = require('./logs');
const units = require('./units');
const threads = require('./threads');
const assets = require('./assets');
const settings = require('./settings');
const L = require('./line');
const { notifyTargets } = require('./access');
const { staffUrl, TEXT_LIMIT } = require('./constants');

const MAX_TARGETS = 500;
const MAX_ASSETS = 4;
const PUSH_OBJECTS = 5;
const LEASE_MS = 6 * 60 * 1000;
const MAX_AHEAD_MS = 90 * 24 * 60 * 60 * 1000;
const VARS = ['姓名', '戶別', '建案', '期別', '金額', '繳款日'];
const PAY_VARS = ['期別', '金額', '繳款日'];

const fill = (template, vars) => String(template || '').replace(/\{([^{}]{1,6})\}/g, (all, key) => (VARS.includes(key) ? vars[key] ?? '' : all));
const usesPayment = body => PAY_VARS.some(k => String(body || '').includes(`{${k}}`));

function parseSpec(data) {
  const type = data.type === 'payment' ? 'payment' : 'text';
  const seen = new Set();
  const targets = (Array.isArray(data.targets) ? data.targets : []).map(t => ({ unitId: text(t?.unitId), recordId: text(t?.recordId) || null }))
    .filter(t => isDocId(t.unitId) && !seen.has(`${t.unitId}|${t.recordId}`) && seen.add(`${t.unitId}|${t.recordId}`));
  if (!targets.length) throw new HttpsError('invalid-argument', '請選擇戶別');
  if (targets.length > MAX_TARGETS) throw new HttpsError('invalid-argument', `一次最多 ${MAX_TARGETS} 戶`);
  const body = String(data.body || '').trim();
  if (body.length > TEXT_LIMIT / 2) throw new HttpsError('invalid-argument', `內容最多 ${TEXT_LIMIT / 2} 字`);
  const assetIds = [...new Set((Array.isArray(data.assetIds) ? data.assetIds : []).filter(isDocId))];
  if (assetIds.length > MAX_ASSETS) throw new HttpsError('invalid-argument', `附件最多 ${MAX_ASSETS} 個`);
  if (type === 'text' && !body && !assetIds.length) throw new HttpsError('invalid-argument', '請輸入內容或加入附件');
  return { type, targets, title: text(data.title).slice(0, 60) || (type === 'payment' ? '繳款通知' : '通知'), body, assetIds, sms: data.sms === true };
}

function pickRecord(household, recordId) {
  const { planned } = splitPaymentRecords(household.paymentRecords);
  if (recordId) return planned.find(r => String(r.id) === recordId) || null;
  // 銀行貸款由銀行撥款，不通知客戶繳
  return planned.find(r => isValidYmd(r.expectedDate) && !isBankLoanRecord(r)) || null;
}

/** 依當下資料產生名單：同一個 LINE 或同一支手機有多戶時合併成一次發送 */
async function plan(db, projectId, spec) {
  const [project, households, overrides, { channel, map }] = await Promise.all([
    db.collection('projects').doc(projectId).get(), units.loadHouseholds(db, projectId), units.statusOverrides(db, projectId), units.bindingMap(db, projectId),
  ]);
  const projectName = project.data()?.name || projectId;
  const byUnit = new Map(households.map(h => [text(h.unitId), h]));
  const today = taipeiToday();
  const groups = new Map();
  const skipped = [];
  const needsRecord = spec.type === 'payment' || usesPayment(spec.body);
  for (const { unitId, recordId } of spec.targets) {
    const h = byUnit.get(unitId);
    const name = text(h?.buyerName);
    const skip = reason => skipped.push({ unitId, name, reason });
    if (!h || !units.isCustomer(h, overrides)) { skip('不是已簽約的客戶'); continue; }
    const record = needsRecord ? pickRecord(h, recordId) : null;
    if (needsRecord && !record) { skip(recordId ? '這期已繳或已刪除' : '沒有待繳款項'); continue; }
    const payment = record ? {
      recordId: record.id || null, period: units.publicPeriod(record), amount: Number(record.expectedAmount) || null,
      dueDate: isValidYmd(record.expectedDate) ? record.expectedDate.replace(/-/g, '/') : '', overdue: recordDueState(record, today).state === 'overdue',
    } : null;
    const entry = {
      unitId, payment,
      text: fill(spec.body, { 姓名: name, 戶別: unitId, 建案: projectName, 期別: payment?.period, 金額: L.moneyText(payment?.amount), 繳款日: payment?.dueDate }),
    };
    const binding = map.get(unitId);
    const phone = L.mobileOf(h.buyerPhone);
    let key = null;
    if (binding && binding.blocked !== true) key = `l_${binding.userHash}`;
    else if (spec.sms && phone && (spec.type === 'payment' || entry.text)) key = `s_${phone}`;
    if (!key) {
      skip((binding ? '客戶已封鎖官方 LINE' : '未綁定 LINE') + (spec.sms ? (phone ? '，簡訊不能只傳附件' : '，手機號碼無效') : ''));
      continue;
    }
    const group = groups.get(key) || { key, channel: key.startsWith('l_') ? 'line' : 'sms', name, phone, threadId: binding?.userHash || null, binding, entries: [] };
    group.entries.push(entry);
    groups.set(key, group);
  }
  return { projectName, channel, recipients: [...groups.values()], skipped };
}

const uniqueTexts = entries => [...new Set(entries.map(e => e.text).filter(Boolean))];

/** 一位收件人的 LINE 訊息，每 5 個物件一次（一次計一則） */
function lineChunks(ctx, spec, entries) {
  const messages = spec.type === 'payment'
    ? entries.map(e => L.paymentMessage({ projectId: ctx.projectId, projectName: ctx.projectName, unitId: e.unitId, body: e.text, bankInfo: ctx.bankInfo, ...e.payment }))
    : uniqueTexts(entries).map(L.textMessage);
  const all = [...messages, ...ctx.attachments];
  return Array.from({ length: Math.ceil(all.length / PUSH_OBJECTS) }, (_, i) => all.slice(i * PUSH_OBJECTS, (i + 1) * PUSH_OBJECTS));
}

function smsTexts(ctx, spec, entries) {
  if (spec.type !== 'payment') return uniqueTexts(entries).map(t => `【${ctx.projectName}】${t}`);
  return entries.map(({ unitId, text: body, payment }) => `【${ctx.projectName}】${[
    `${unitId} ${payment.period}`, L.moneyText(payment.amount), payment.overdue ? `原繳款日 ${payment.dueDate}` : (payment.dueDate && `繳款日 ${payment.dueDate}`), body,
  ].filter(Boolean).join('，')}`);
}

async function buildContext(db, projectId, spec, projectName) {
  const [conf, files] = await Promise.all([settings.read(db, projectId), Promise.all(spec.assetIds.map(id => assets.getAsset(db, projectId, id)))]);
  if (files.some(f => !f)) throw new HttpsError('not-found', '附件已不存在，請重新選擇');
  return { projectId, projectName, bankInfo: conf.bankInfo, files, attachments: await Promise.all(files.map(f => L.assetMessage(projectId, f))) };
}

async function quotaOf(projectId) {
  try {
    const q = await (await L.careClient(projectId)).quota();
    return { limit: q.type === 'none' ? null : q.limit, used: q.used, remaining: q.type === 'none' || q.limit === null ? null : Math.max(0, q.limit - (q.used || 0)) };
  } catch (e) {
    console.warn(`[customerCare] 讀取訊息額度失敗 ${projectId}: ${e.message}`);
    return null;
  }
}

function usageOf(ctx, spec, recipients) {
  const line = recipients.filter(r => r.channel === 'line').reduce((n, r) => n + lineChunks(ctx, spec, r.entries).length, 0);
  const sms = recipients.filter(r => r.channel === 'sms').reduce((n, r) => n + smsTexts(ctx, spec, r.entries).reduce((a, t) => a + L.smsParts(t), 0), 0);
  return { line, sms };
}

async function preview(db, projectId, data) {
  const spec = parseSpec(data);
  const { projectName, recipients, skipped } = await plan(db, projectId, spec);
  const [ctx, quota] = await Promise.all([buildContext(db, projectId, spec, projectName), quotaOf(projectId)]);
  const first = recipients.find(r => r.channel === 'line') || recipients[0];
  return {
    recipients: recipients.map(r => ({ name: r.name, unitIds: r.entries.map(e => e.unitId), channel: r.channel })), skipped, usage: usageOf(ctx, spec, recipients), quota,
    sample: first ? { unitId: first.entries[0].unitId, name: first.name, texts: spec.type === 'payment' ? [first.entries[0].text] : uniqueTexts(first.entries), payment: spec.type === 'payment' ? first.entries[0].payment : null, bankInfo: ctx.bankInfo, sms: smsTexts(ctx, spec, first.entries)[0] || '' } : null,
  };
}

/** 先發給自己看：以第一位收件人的內容，用安熙官方帳號傳給操作者 */
async function sendTest(db, projectId, user, data) {
  if (!user.lineId) throw new HttpsError('failed-precondition', '您的帳號還沒有綁定 LINE');
  const spec = parseSpec(data);
  const { projectName, recipients } = await plan(db, projectId, spec);
  if (!recipients.length) throw new HttpsError('failed-precondition', '沒有可以發送的客戶');
  const ctx = await buildContext(db, projectId, spec, projectName);
  const first = recipients.find(r => r.channel === 'line') || recipients[0];
  try {
    for (const chunk of lineChunks(ctx, spec, first.entries)) await L.staffClient().push(user.lineId, chunk);
  } catch (e) { throw new HttpsError('unavailable', L.friendlySendError(e)); }
  return { unitId: first.entries[0].unitId };
}

// ───────── 建立、取消、發送 ─────────

async function create(db, projectId, user, data) {
  if (!/^[A-Za-z0-9_-]{8,60}$/.test(String(data.clientId || ''))) throw new HttpsError('invalid-argument', '缺少通知編號');
  const spec = parseSpec(data);
  let scheduledAt = null;
  if (data.scheduledAt) {
    scheduledAt = new Date(data.scheduledAt).getTime();
    if (!Number.isFinite(scheduledAt) || scheduledAt < Date.now() + 60 * 1000) throw new HttpsError('invalid-argument', '預約時間需晚於現在');
    if (scheduledAt > Date.now() + MAX_AHEAD_MS) throw new HttpsError('invalid-argument', '最多預約 90 天內');
  }
  const ref = col.notices(db, projectId).doc(`n_${data.clientId}`);
  try {
    await ref.create(await noticeData(spec, { kind: data.kind === 'overdue' ? 'overdue' : 'batch', user, scheduledAt }));
  } catch (e) {
    if (e.code !== 6) throw e; // 重複送出同一則：沿用已建立的通知
    return { id: ref.id, repeated: true };
  }
  await addLog(db, projectId, { user, action: scheduledAt ? 'notice-schedule' : 'notice-create', unitIds: [...new Set(spec.targets.map(t => t.unitId))], summary: spec.title });
  if (!scheduledAt) await run(db, projectId, ref.id);
  await bump(db, projectId);
  return { id: ref.id };
}

async function noticeData(spec, { kind, user, scheduledAt }) {
  return {
    kind, type: spec.type, title: spec.title, bodyEnc: await seal(spec.body), targets: spec.targets, assetIds: spec.assetIds, sms: spec.sms,
    status: scheduledAt ? 'scheduled' : 'sending', scheduledAt: scheduledAt ? Timestamp.fromMillis(scheduledAt) : null, leaseUntil: null, planned: false,
    createdByKey: user?.userKey || null, createdByName: user?.name || '系統', createdAt: FieldValue.serverTimestamp(), counts: null, error: null,
  };
}

async function cancel(db, projectId, user, { id }) {
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少通知');
  const ref = col.notices(db, projectId).doc(id);
  const title = await db.runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    if (data?.status !== 'scheduled') throw new HttpsError('failed-precondition', '這則通知已經開始發送或已取消');
    tx.set(ref, { status: 'cancelled' }, { merge: true });
    return data.title;
  });
  await addLog(db, projectId, { user, action: 'notice-cancel', summary: title });
  await bump(db, projectId);
}

async function claim(db, ref) {
  return db.runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    if (!data || !['scheduled', 'sending'].includes(data.status)) return null;
    if (data.status === 'scheduled' && toMillis(data.scheduledAt) > Date.now()) return null;
    if (data.leaseUntil && toMillis(data.leaseUntil) > Date.now()) return null;
    tx.set(ref, { status: 'sending', leaseUntil: Timestamp.fromMillis(Date.now() + LEASE_MS), ...(data.startedAt ? {} : { startedAt: FieldValue.serverTimestamp() }) }, { merge: true });
    return data;
  });
}

async function writePlan(db, projectId, ref, spec) {
  const { projectName, recipients, skipped } = await plan(db, projectId, spec);
  const ctx = await buildContext(db, projectId, spec, projectName);
  const { line } = usageOf(ctx, spec, recipients);
  const quota = line ? await quotaOf(projectId) : null;
  if (quota && quota.remaining !== null && quota.remaining < line) throw new HttpsError('resource-exhausted', `官方帳號本月剩 ${quota.remaining} 則，這次需要 ${line} 則`);
  const results = ref.collection('results');
  // 上次產生名單時中斷：還沒有發給任何人，清掉重來
  await commitAll(db, (await results.get()).docs.map(d => batch => batch.delete(d.ref)));
  const writes = await Promise.all(recipients.map(async (r) => {
    const profile = r.channel === 'line' ? await bindings.readProfile(r.binding) : null;
    const dataEnc = await seal({ name: r.name, phone: r.phone, profile, entries: r.entries });
    return batch => batch.set(results.doc(r.channel === 'line' ? r.key : `s_${r.entries[0].unitId}`), {
      channel: r.channel, unitIds: [...new Set(r.entries.map(e => e.unitId))], threadId: r.channel === 'line' ? r.threadId : null, dataEnc, status: 'pending', error: null,
    });
  }));
  for (const [i, s] of skipped.entries()) {
    const dataEnc = await seal({ name: s.name });
    writes.push(batch => batch.set(results.doc(`x_${i}`), { channel: 'none', unitIds: [s.unitId], threadId: null, dataEnc, status: 'skipped', error: s.reason }));
  }
  await commitAll(db, writes);
  await ref.set({ planned: true }, { merge: true });
}

async function sendOne(db, projectId, notice, ctx, spec, doc) {
  const r = doc.data();
  const data = await open(r.dataEnc);
  if (await L.shouldBlockOutbound(projectId, r.channel)) return { status: 'sent', error: '試用建案不會實際發送' };
  if (r.channel === 'sms') {
    // 簡訊沒有防重複的機制：先標記發送中，中斷後不自動重發
    await doc.ref.set({ status: 'sending' }, { merge: true });
    for (const message of smsTexts(ctx, spec, data.entries)) await L.sendSms({ phone: data.phone, message, subject: ctx.projectName });
  } else {
    const client = await L.careClient(projectId);
    const chunks = lineChunks(ctx, spec, data.entries);
    for (let i = 0; i < chunks.length; i++) await client.pushOnce(data.profile.lineUserId, chunks[i], `${projectId}:${notice.id}:${doc.id}:${i}`);
    await recordInThread(db, projectId, notice, ctx, spec, data);
  }
  if (spec.type === 'payment') {
    await Promise.all(data.entries.filter(e => e.payment?.recordId).map(e => col.units(db, projectId).doc(e.unitId).set({ reminded: { [e.payment.recordId]: Timestamp.now() } }, { merge: true })));
  }
  return { status: 'sent', error: null };
}

/** 發出的通知也寫進對話；寫入失敗不影響發送結果 */
async function recordInThread(db, projectId, notice, ctx, spec, data) {
  try {
    const channel = await channelOfProject(projectId);
    const thread = await threads.ensureThread(db, projectId, { botUserId: channel.botUserId, profile: data.profile });
    const by = notice.createdByKey ? { userKey: notice.createdByKey, name: notice.createdByName } : null;
    const at = Date.now();
    const texts = uniqueTexts(data.entries);
    const bodies = spec.type === 'payment'
      ? data.entries.map(e => ({ title: spec.title, text: e.text, unitId: e.unitId, payment: e.payment }))
      : texts.map(t => ({ title: spec.title, text: t }));
    const rows = [...bodies.map(body => ({ type: 'notice', body })), ...ctx.files.map(f => ({ type: f.kind, body: { name: f.name }, assetId: f.id }))];
    for (let i = 0; i < rows.length; i++) await threads.addOutgoing(db, projectId, thread.id, { id: `nt_${notice.id}_${i}`, ...rows[i], by, noticeId: notice.id, at: at + i });
  } catch (e) { console.error(`[customerCare] 通知寫入對話失敗 ${notice.id}: ${e.message}`); }
}

/** 發送一則通知；中斷後可再次呼叫，已送達的不會重送 */
async function run(db, projectId, noticeId) {
  const ref = col.notices(db, projectId).doc(noticeId);
  const data = await claim(db, ref);
  if (!data) return;
  const notice = { id: noticeId, ...data };
  const spec = { type: data.type, targets: data.targets || [], title: data.title, body: await open(data.bodyEnc) || '', assetIds: data.assetIds || [], sms: data.sms === true };
  try {
    if (!data.planned) await writePlan(db, projectId, ref, spec);
    const project = await db.collection('projects').doc(projectId).get();
    const ctx = await buildContext(db, projectId, spec, project.data()?.name || projectId);
    const { docs } = await ref.collection('results').get();
    // 上次中斷時正在發的簡訊：無法確定客戶有沒有收到
    await Promise.all(docs.filter(d => d.data().status === 'sending').map(d => d.ref.set({ status: 'uncertain', error: '發送中斷，無法確定是否送出' }, { merge: true })));
    let stopped = null;
    await eachLimit(docs.filter(d => d.data().status === 'pending'), 5, async (doc) => {
      let result;
      if (stopped) result = { status: 'failed', error: stopped };
      else {
        try { result = await sendOne(db, projectId, notice, ctx, spec, doc); } catch (e) {
          result = { status: e.uncertain ? 'uncertain' : 'failed', error: L.friendlySendError(e) };
          if (doc.data().channel === 'line' && (e.status === 401 || (e.status === 429 && /monthly/i.test(e.message)))) stopped = result.error;
        }
      }
      await doc.ref.set({ ...result, at: Timestamp.now() }, { merge: true });
    });
    await finish(db, projectId, ref, notice);
  } catch (e) {
    const message = e instanceof HttpsError ? e.message : L.friendlySendError(e);
    console.error(`[customerCare] 通知發送失敗 ${projectId}/${noticeId}: ${e.message}`);
    await ref.set({ status: 'failed', error: message, leaseUntil: null, doneAt: FieldValue.serverTimestamp() }, { merge: true });
    await addLog(db, projectId, { user: noticeUser(notice), action: 'notice-failed', summary: `${notice.title}：${message}` });
    await alertStaff(db, projectId, notice, message);
  }
  await bump(db, projectId);
}

const noticeUser = n => (n.createdByKey ? { userKey: n.createdByKey, name: n.createdByName } : null);

async function finish(db, projectId, ref, notice) {
  const { docs } = await ref.collection('results').get();
  const count = status => docs.filter(d => d.data().status === status).length;
  const counts = { total: docs.length, sent: count('sent'), failed: count('failed'), skipped: count('skipped'), uncertain: count('uncertain'), sms: docs.filter(d => d.data().channel === 'sms').length };
  await ref.set({ status: 'done', counts, error: null, leaseUntil: null, doneAt: FieldValue.serverTimestamp() }, { merge: true });
  await addLog(db, projectId, {
    user: noticeUser(notice), action: 'notice-sent', unitIds: [...new Set(docs.filter(d => d.data().status === 'sent').flatMap(d => d.data().unitIds))],
    summary: `${notice.title}：成功 ${counts.sent}${counts.failed ? `、失敗 ${counts.failed}` : ''}${counts.skipped ? `、未發送 ${counts.skipped}` : ''}`,
  });
  // 沒有人在畫面前的發送（預約、自動提醒）有失敗時通知客服
  if ((counts.failed || counts.uncertain) && (notice.scheduledAt || notice.kind === 'auto')) await alertStaff(db, projectId, notice, `${counts.failed + counts.uncertain} 位客戶沒有發送成功`);
}

async function alertStaff(db, projectId, notice, message) {
  if (!notice.scheduledAt && notice.kind !== 'auto') return;
  try {
    const [project, targets] = await Promise.all([db.collection('projects').doc(projectId).get(), notifyTargets(db, projectId, [notice.createdByKey].filter(Boolean))]);
    await L.notifyStaff(projectId, targets, L.staffMessage({ projectName: project.data()?.name || projectId, title: `通知未完成：${notice.title}`, lines: [message], url: staffUrl(projectId, { careTab: 'notices' }), action: '查看' }));
  } catch (e) { console.warn(`[customerCare] 通知客服失敗: ${e.message}`); }
}

/** 重送失敗的客戶；簡訊「無法確定」的不重送 */
async function retry(db, projectId, user, { id }) {
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少通知');
  const ref = col.notices(db, projectId).doc(id);
  const failed = (await ref.collection('results').get()).docs.filter(d => d.data().status === 'failed');
  // 以交易搶到「重送中」：兩個人同時按只會有一個人成功，簡訊不會重複發；鎖定到名單改好為止，排程不會插隊
  const title = await db.runTransaction(async (tx) => {
    const data = (await tx.get(ref)).data();
    if (!['done', 'failed'].includes(data?.status)) throw new HttpsError('failed-precondition', '這則通知目前不能重送');
    if (data.planned && !failed.length) throw new HttpsError('failed-precondition', '沒有需要重送的客戶');
    tx.set(ref, { status: 'sending', leaseUntil: Timestamp.fromMillis(Date.now() + LEASE_MS), error: null }, { merge: true });
    return data.title;
  });
  await commitAll(db, failed.map(d => batch => batch.set(d.ref, { status: 'pending', error: null }, { merge: true })));
  await ref.set({ leaseUntil: null }, { merge: true });
  await addLog(db, projectId, { user, action: 'notice-retry', summary: title });
  await run(db, projectId, id);
}

// ───────── 讀取 ─────────

const presentNotice = async d => ({
  id: d.id, kind: d.data().kind, type: d.data().type, title: d.data().title, body: await open(d.data().bodyEnc) || '', status: d.data().status, error: d.data().error || null,
  counts: d.data().counts || null, targetCount: new Set((d.data().targets || []).map(t => t.unitId)).size, scheduledAt: toIso(d.data().scheduledAt), createdAt: toIso(d.data().createdAt),
  doneAt: toIso(d.data().doneAt), createdByName: d.data().createdByName, sms: d.data().sms === true, assetIds: d.data().assetIds || [],
});

async function list(db, projectId) {
  const { docs } = await col.notices(db, projectId).orderBy('createdAt', 'desc').limit(100).get();
  return Promise.all(docs.map(presentNotice));
}

async function detail(db, projectId, { id }) {
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少通知');
  const snap = await col.notices(db, projectId).doc(id).get();
  if (!snap.exists) throw new HttpsError('not-found', '找不到這則通知');
  const [notice, results, files] = await Promise.all([
    presentNotice(snap), snap.ref.collection('results').get(), Promise.all((snap.data().assetIds || []).map(async a => assets.presentAsset(projectId, await assets.getAsset(db, projectId, a)))),
  ]);
  const order = { failed: 0, uncertain: 1, skipped: 2, pending: 3, sending: 3, sent: 4 };
  const rows = await Promise.all(results.docs.map(async d => ({
    id: d.id, unitIds: d.data().unitIds, channel: d.data().channel, threadId: d.data().threadId || null, name: (await open(d.data().dataEnc))?.name || '', status: d.data().status, error: d.data().error || null, at: toIso(d.data().at),
  })));
  return { notice, files: files.filter(Boolean), results: rows.sort((a, b) => order[a.status] - order[b.status] || a.unitIds[0].localeCompare(b.unitIds[0], 'zh-Hant', { numeric: true })) };
}

/** 逾期待發清單：每天依繳款資料重新計算，由客服核對後發出 */
async function overdue(db, projectId) {
  const [households, overrides, unitSnap, { map }] = await Promise.all([
    units.loadHouseholds(db, projectId), units.statusOverrides(db, projectId), col.units(db, projectId).get(), units.bindingMap(db, projectId),
  ]);
  const unitMap = new Map(unitSnap.docs.map(d => [d.id, d.data()]));
  const today = taipeiToday();
  return households.filter(h => units.isCustomer(h, overrides)).flatMap((h) => {
    const unitId = text(h.unitId);
    const unit = unitMap.get(unitId);
    return splitPaymentRecords(h.paymentRecords).planned.filter(r => r.id && recordDueState(r, today).state === 'overdue').map(r => ({
      unitId, recordId: String(r.id), buyerName: text(h.buyerName), period: units.publicPeriod(r), note: text(r.note), amount: Number(r.expectedAmount) || null, expectedDate: r.expectedDate,
      daysLate: -recordDueState(r, today).daysLeft, line: units.lineState(map.get(unitId)), hasMobile: !!L.mobileOf(h.buyerPhone),
      assigneeName: unit?.assigneeName || '', remindPaused: unit?.remindPaused === true, remindedAt: toIso(unit?.reminded?.[r.id]),
    }));
  }).sort((a, b) => b.daysLate - a.daysLate || a.unitId.localeCompare(b.unitId, 'zh-Hant', { numeric: true }));
}

// ───────── 排程 ─────────

/** 到期前自動提醒：每案每天一次；同一天重複執行不會再發 */
async function runAutoReminder(db, projectId, now = new Date()) {
  const conf = await settings.read(db, projectId);
  const today = taipeiToday(now);
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Taipei', hour: '2-digit', hourCycle: 'h23' }).format(now));
  if (!conf.reminder.enabled || conf.autoReminderDay === today || hour < conf.reminder.sendHour || hour > 21) return null;
  const [households, overrides, unitSnap] = await Promise.all([units.loadHouseholds(db, projectId), units.statusOverrides(db, projectId), col.units(db, projectId).get()]);
  const paused = new Set(unitSnap.docs.filter(d => d.data().remindPaused === true).map(d => d.id));
  const targets = households.filter(h => units.isCustomer(h, overrides) && !paused.has(text(h.unitId))).flatMap(h => (h.paymentRecords || [])
    .filter(r => r?.id && isPlannedRecord(r) && !isBankLoanRecord(r) && isValidYmd(r.expectedDate) && conf.reminder.offsetDays.includes(recordDueState(r, today).daysLeft))
    .map(r => ({ unitId: text(h.unitId), recordId: String(r.id) })));
  let id = null;
  for (let i = 0; i * MAX_TARGETS < targets.length; i++) {
    id = `auto_${today.replace(/-/g, '')}${i ? `_${i}` : ''}`;
    const spec = { type: 'payment', targets: targets.slice(i * MAX_TARGETS, (i + 1) * MAX_TARGETS), title: '繳款提醒', body: conf.reminder.body, assetIds: [], sms: conf.reminder.sms };
    await col.notices(db, projectId).doc(id).create(await noticeData(spec, { kind: 'auto', user: null, scheduledAt: null })).catch((e) => { if (e.code !== 6) throw e; });
    await run(db, projectId, id);
  }
  await projectRef(db, projectId).set({ autoReminderDay: today }, { merge: true });
  return id;
}

/** 到時間的預約，以及中斷未完成的發送 */
async function runDue(db, projectId) {
  const { docs } = await col.notices(db, projectId).where('status', 'in', ['scheduled', 'sending']).get();
  for (const d of docs) if (d.data().status === 'sending' || toMillis(d.data().scheduledAt) <= Date.now()) await run(db, projectId, d.id);
}

module.exports = { preview, sendTest, create, cancel, retry, run, list, detail, overdue, runAutoReminder, runDue, quotaOf, plan, fill, parseSpec };
