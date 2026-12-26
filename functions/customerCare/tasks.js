// 簽約客戶管理：服務案件、待辦、內部備註、給客戶看的文件
// 都帶戶別的 cycle（這一任買方），退戶後換了買方就不會顯示前一位的資料。

const { HttpsError } = require('firebase-functions/v2/https');
const { col, projectRef, text, isDocId, seal, open, FieldValue, Timestamp, toMillis, toIso, bump, commitAll, eachLimit } = require('./db');
const { addLog } = require('./logs');
const units = require('./units');
const threads = require('./threads');
const assets = require('./assets');
const L = require('./line');
const { notifyTargets } = require('./access');
const { staffUrl } = require('./constants');

const CASE_STATUS = { new: '待處理', doing: '處理中', waiting: '等待中', done: '已完成' };
const CASE_TYPES = ['繳款', '合約文件', '客變', '驗屋修繕', '交屋', '貸款', '其他'];
const MAX_CASE_FILES = 5;
const MAX_DOCS = 10;

const body = (value, max, message) => {
  const v = String(value || '').trim().slice(0, max);
  if (!v) throw new HttpsError('invalid-argument', message);
  return v;
};
const files = async (db, projectId, ids) => (await Promise.all((ids || []).map(async id => assets.presentAsset(projectId, await assets.getAsset(db, projectId, id))))).filter(Boolean);
const assetIdsOf = value => [...new Set((Array.isArray(value) ? value : []).filter(isDocId))].slice(0, MAX_CASE_FILES);
const dayOrNull = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? v : null);

// ───────── 案件 ─────────

async function presentCase(db, projectId, doc, { detail = false, customer = false } = {}) {
  const c = doc.data();
  const visible = (c.updates || []).filter(u => !customer || u.public === true);
  return {
    id: doc.id, no: c.no, unitId: c.unitId, type: c.type, title: await open(c.titleEnc) || '', status: c.status, statusLabel: CASE_STATUS[c.status], source: c.source,
    dueDate: c.dueDate || null, createdAt: toIso(c.createdAt), updatedAt: toIso(c.updatedAt), doneAt: toIso(c.doneAt),
    ...(customer ? {} : { assigneeKey: c.assigneeKey || null, assigneeName: c.assigneeName || '', createdByName: c.createdByName || '' }),
    ...(detail ? {
      text: await open(c.textEnc) || '', files: await files(db, projectId, c.assetIds),
      updates: await Promise.all(visible.map(async u => ({
        text: await open(u.textEnc) || '', at: toIso(u.at), status: u.status || null, statusLabel: CASE_STATUS[u.status] || '', files: await files(db, projectId, u.assetIds),
        ...(customer ? {} : { public: u.public === true, byName: u.byName || '' }),
      }))),
    } : {}),
  };
}

const nextNo = (db, projectId) => db.runTransaction(async (tx) => {
  const ref = projectRef(db, projectId);
  const no = ((await tx.get(ref)).data()?.caseSeq || 0) + 1;
  tx.set(ref, { caseSeq: no }, { merge: true });
  return no;
});

async function createCase(db, projectId, { user = null, unitId, title, text: value, type, assetIds, assignee, dueDate, source = 'staff' }) {
  const name = body(title, 80, '請輸入標題');
  const { household, unit } = await units.requireCustomerUnit(db, projectId, unitId);
  const owner = assignee === undefined ? { userKey: unit.assigneeKey, name: unit.assigneeName } : assignee;
  const ref = col.cases(db, projectId).doc();
  await ref.set({
    no: await nextNo(db, projectId), unitId: unit.unitId, cycle: unit.cycle, type: CASE_TYPES.includes(type) ? type : '其他', titleEnc: await seal(name), textEnc: await seal(String(value || '').trim().slice(0, 3000)),
    assetIds: assetIdsOf(assetIds), status: 'new', source, assigneeKey: owner?.userKey || null, assigneeName: owner?.name || '', dueDate: dayOrNull(dueDate), updates: [],
    createdByKey: user?.userKey || null, createdByName: user?.name || '客戶', createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), doneAt: null,
  });
  await addLog(db, projectId, { user: user || { name: '客戶' }, action: 'case-create', unitId: unit.unitId, summary: name });
  await bump(db, projectId);
  return { ref, unit, household, title: name };
}

async function getCase(db, projectId, id) {
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少案件');
  const snap = await col.cases(db, projectId).doc(id).get();
  if (!snap.exists) throw new HttpsError('not-found', '找不到這個案件');
  return snap;
}

async function caseDetail(db, projectId, { id }) { return presentCase(db, projectId, await getCase(db, projectId, id), { detail: true }); }

/**
 * 更新案件：留言、狀態、負責人、期限；public 的留言與狀態客戶看得到
 * notify 時以官方 LINE 通知客戶；通知失敗仍保留更新，回傳 notifyError 讓客服知道
 */
async function updateCase(db, projectId, user, data) {
  const snap = await getCase(db, projectId, data.id);
  const current = snap.data();
  const value = String(data.text || '').trim().slice(0, 3000);
  const status = CASE_STATUS[data.status] && data.status !== current.status ? data.status : null;
  const assetIds = assetIdsOf(data.assetIds);
  const patch = { updatedAt: FieldValue.serverTimestamp() };
  if (data.assignee !== undefined) Object.assign(patch, { assigneeKey: data.assignee?.userKey || null, assigneeName: data.assignee?.name || '' });
  if (data.dueDate !== undefined) patch.dueDate = dayOrNull(data.dueDate);
  if (status) Object.assign(patch, { status, doneAt: status === 'done' ? FieldValue.serverTimestamp() : null });
  if (value || status || assetIds.length) {
    patch.updates = FieldValue.arrayUnion({ textEnc: value ? await seal(value) : null, status, assetIds, public: data.public === true, byKey: user.userKey, byName: user.name, at: Timestamp.now() });
  } else if (Object.keys(patch).length === 1) throw new HttpsError('invalid-argument', '沒有要更新的內容');
  await snap.ref.set(patch, { merge: true });
  const title = await open(current.titleEnc) || '';
  await addLog(db, projectId, { user, action: 'case-update', unitId: current.unitId, summary: `#${current.no} ${title}${status ? `：${CASE_STATUS[status]}` : ''}${value ? `：${value.slice(0, 60)}` : ''}` });
  let notifyError = null;
  if (data.notify === true && data.public === true) {
    const label = CASE_STATUS[status || current.status];
    notifyError = await notifyCustomer(db, projectId, user, {
      unitId: current.unitId, cycle: current.cycle, kind: 'case', id: snap.id, body: { title: `${title}：${label}`, text: value }, message: projectName => L.caseMessage({ projectId, projectName, unitId: current.unitId, title, status: label, reply: value }),
    });
  }
  await bump(db, projectId);
  return { ...(await caseDetail(db, projectId, { id: snap.id })), notifyError };
}

/** 用官方 LINE 通知這一戶的客戶，並寫進對話；沒有通知到時回傳原因 */
async function notifyCustomer(db, projectId, user, { unitId, cycle, kind, id, body: content, message }) {
  const [thread, unit, project] = await Promise.all([threads.threadOfUnit(db, projectId, unitId), col.units(db, projectId).doc(unitId).get(), db.collection('projects').doc(projectId).get()]);
  if (!thread || unit.data()?.cycle !== cycle) return '客戶沒有綁定官方 LINE';
  if (thread.blocked) return '客戶已封鎖官方 LINE';
  if (await L.shouldBlockOutbound(projectId, 'line')) return null;
  const at = Date.now();
  try {
    await (await L.careClient(projectId)).pushOnce(thread.profile.lineUserId, [message(project.data()?.name || projectId)], `${projectId}:${kind}:${id}:${at}`);
  } catch (e) { return L.friendlySendError(e); }
  await threads.addOutgoing(db, projectId, thread.id, { id: `${kind}_${id}_${at}`, body: content, by: user });
  return null;
}

/** 目前這任買方的案件；沒有指定戶別時列出全案 */
async function listCases(db, projectId, { unitId = null, open: onlyOpen = false, customer = false } = {}) {
  let query = col.cases(db, projectId);
  if (unitId) query = query.where('unitId', '==', unitId);
  else if (onlyOpen) query = query.where('status', 'in', units.OPEN_CASE);
  const [{ docs }, cycles] = await Promise.all([query.get(), cycleMap(db, projectId, unitId)]);
  const rows = docs.filter(d => cycles.get(d.data().unitId) === d.data().cycle).sort((a, b) => b.data().no - a.data().no).slice(0, 500);
  return Promise.all(rows.map(d => presentCase(db, projectId, d, { customer, detail: customer })));
}

async function cycleMap(db, projectId, unitId = null) {
  if (unitId) {
    const snap = await col.units(db, projectId).doc(unitId).get();
    return new Map(snap.exists ? [[snap.id, snap.data().cycle]] : []);
  }
  return new Map((await col.units(db, projectId).get()).docs.map(d => [d.id, d.data().cycle]));
}

/** 客戶提出問題時通知客服 */
async function notifyCase(db, projectId, { unit, household, title, text: value }) {
  try {
    const [project, targets] = await Promise.all([db.collection('projects').doc(projectId).get(), notifyTargets(db, projectId, [unit.assigneeKey].filter(Boolean))]);
    await L.notifyStaff(projectId, targets, L.staffMessage({
      projectName: project.data()?.name || projectId, title: `${unit.unitId} ${text(household.buyerName)} 提出問題`, lines: [title, value].filter(Boolean), url: staffUrl(projectId, { careUnit: unit.unitId, careTab: 'cases' }), action: '查看',
    }));
  } catch (e) { console.warn(`[customerCare] 案件通知失敗: ${e.message}`); }
}

// ───────── 待辦 ─────────

const presentTodo = async d => ({
  id: d.id, unitId: d.data().unitId || null, title: await open(d.data().titleEnc) || '', dueAt: toIso(d.data().dueAt), done: d.data().done === true, doneAt: toIso(d.data().doneAt),
  assigneeKey: d.data().assigneeKey || null, assigneeName: d.data().assigneeName || '', createdByName: d.data().createdByName || '', createdAt: toIso(d.data().createdAt),
});

/** 未完成的在前、依時間排序；已完成只留最近 50 筆 */
async function listTodos(db, projectId, { unitId = null } = {}) {
  const query = unitId ? col.todos(db, projectId).where('unitId', '==', unitId) : col.todos(db, projectId);
  const [{ docs }, cycles] = await Promise.all([query.get(), cycleMap(db, projectId, unitId)]);
  const rows = docs.filter(d => !d.data().unitId || cycles.get(d.data().unitId) === d.data().cycle);
  const ms = (d, key) => toMillis(d.data()[key]);
  const pending = rows.filter(d => !d.data().done).sort((a, b) => (ms(a, 'dueAt') ?? Infinity) - (ms(b, 'dueAt') ?? Infinity) || (ms(a, 'createdAt') || 0) - (ms(b, 'createdAt') || 0));
  const done = rows.filter(d => d.data().done).sort((a, b) => (ms(b, 'doneAt') || 0) - (ms(a, 'doneAt') || 0)).slice(0, 50);
  return Promise.all([...pending, ...done].map(presentTodo));
}

async function saveTodo(db, projectId, user, data) {
  const ref = isDocId(data.id) ? col.todos(db, projectId).doc(data.id) : col.todos(db, projectId).doc();
  const snap = await ref.get();
  if (isDocId(data.id) && !snap.exists) throw new HttpsError('not-found', '找不到這筆待辦');
  if (data.done !== undefined && data.title === undefined) {
    await ref.set({ done: data.done === true, doneAt: data.done === true ? FieldValue.serverTimestamp() : null }, { merge: true });
    await addLog(db, projectId, { user, action: data.done ? 'todo-done' : 'todo-reopen', unitId: snap.data().unitId, summary: await open(snap.data().titleEnc) || '' });
  } else {
    const title = body(data.title, 200, '請輸入待辦內容');
    const due = data.dueAt ? new Date(data.dueAt).getTime() : null;
    if (due !== null && !Number.isFinite(due)) throw new HttpsError('invalid-argument', '時間格式不正確');
    const unit = !snap.exists && text(data.unitId) ? (await units.requireCustomerUnit(db, projectId, data.unitId)).unit : null;
    await ref.set({
      titleEnc: await seal(title), dueAt: due ? Timestamp.fromMillis(due) : null, remindAt: due && due > Date.now() ? Timestamp.fromMillis(due) : null,
      assigneeKey: data.assignee?.userKey || user.userKey, assigneeName: data.assignee?.name || user.name,
      ...(snap.exists ? {} : { unitId: unit?.unitId || null, cycle: unit?.cycle || null, done: false, doneAt: null, createdByKey: user.userKey, createdByName: user.name, createdAt: FieldValue.serverTimestamp() }),
    }, { merge: true });
    await addLog(db, projectId, { user, action: snap.exists ? 'todo-update' : 'todo-create', unitId: snap.data()?.unitId || unit?.unitId || null, summary: title });
  }
  await bump(db, projectId);
}

async function removeTodo(db, projectId, user, { id }) {
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少待辦');
  const ref = col.todos(db, projectId).doc(id);
  const snap = await ref.get();
  if (!snap.exists) return;
  await ref.delete();
  await addLog(db, projectId, { user, action: 'todo-delete', unitId: snap.data().unitId, summary: await open(snap.data().titleEnc) || '' });
  await bump(db, projectId);
}

/** 排程：待辦時間到了提醒負責人 */
async function runTodoReminders(db, projectId) {
  const { docs } = await col.todos(db, projectId).where('remindAt', '<=', Timestamp.now()).limit(50).get();
  if (!docs.length) return;
  const project = await db.collection('projects').doc(projectId).get();
  for (const d of docs) {
    const t = d.data();
    await d.ref.set({ remindAt: null }, { merge: true });
    if (t.done || !t.assigneeKey) continue;
    const user = await db.collection('users').doc(t.assigneeKey).get();
    const lineId = text(user.data()?.lineId);
    if (user.data()?.disabled === true || !lineId.startsWith('U')) continue;
    await L.notifyStaff(projectId, [{ lineId }], L.staffMessage({
      projectName: project.data()?.name || projectId, title: '待辦提醒', rows: t.unitId ? [['戶別', t.unitId]] : [], lines: [await open(t.titleEnc) || ''], url: staffUrl(projectId, { careTab: 'tasks' }), action: '查看待辦',
    }));
  }
}

// ───────── 內部備註 ─────────

async function listNotes(db, projectId, unitId, cycle) {
  const { docs } = await col.notes(db, projectId).where('unitId', '==', unitId).get();
  return Promise.all(docs.filter(d => d.data().cycle === cycle).sort((a, b) => (toMillis(b.data().at) || 0) - (toMillis(a.data().at) || 0))
    .map(async d => ({ id: d.id, text: await open(d.data().textEnc) || '', byKey: d.data().byKey, byName: d.data().byName, at: toIso(d.data().at) })));
}

async function addNote(db, projectId, user, { unitId, text: value }) {
  const note = body(value, 3000, '請輸入備註');
  const { unit } = await units.requireCustomerUnit(db, projectId, unitId);
  await col.notes(db, projectId).add({ unitId: unit.unitId, cycle: unit.cycle, textEnc: await seal(note), byKey: user.userKey, byName: user.name, at: FieldValue.serverTimestamp() });
  await addLog(db, projectId, { user, action: 'note-add', unitId: unit.unitId, summary: note.slice(0, 80) });
  await bump(db, projectId);
}

async function removeNote(db, projectId, user, { id }) {
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少備註');
  const ref = col.notes(db, projectId).doc(id);
  const snap = await ref.get();
  if (!snap.exists) return;
  if (snap.data().byKey !== user.userKey && !user.isAdmin) throw new HttpsError('permission-denied', '只能刪除自己的備註');
  await ref.delete();
  await addLog(db, projectId, { user, action: 'note-delete', unitId: snap.data().unitId, summary: (await open(snap.data().textEnc) || '').slice(0, 80) });
  await bump(db, projectId);
}

// ───────── 給客戶看的文件 ─────────

async function listDocs(db, projectId, unitId, cycle, scope = 's') {
  const { docs } = await col.docs(db, projectId).where('unitId', '==', unitId).get();
  const rows = await Promise.all(docs.filter(d => d.data().cycle === cycle).sort((a, b) => (toMillis(b.data().at) || 0) - (toMillis(a.data().at) || 0)).map(async (d) => {
    const asset = await assets.presentAsset(projectId, await assets.getAsset(db, projectId, d.data().assetId), scope);
    if (!asset) return null;
    const { openCount, lastOpenAt, ...file } = asset;
    return { id: d.id, title: await open(d.data().titleEnc) || file.name, at: toIso(d.data().at), file, ...(scope === 's' ? { byName: d.data().byName, openCount, lastOpenAt } : {}) };
  }));
  return rows.filter(Boolean);
}

/**
 * 放進客戶的「我的文件」；同一批檔案可一次給多戶
 * notify 時以官方 LINE 通知，每戶一則；通知失敗仍保留文件，回傳 notifyError 讓客服知道
 */
async function addDocs(db, projectId, user, { unitIds, docs, notify }) {
  const list = Array.isArray(docs) ? docs : [];
  if (!list.length) throw new HttpsError('invalid-argument', '請選擇檔案');
  if (list.length > MAX_DOCS) throw new HttpsError('invalid-argument', `一次最多 ${MAX_DOCS} 個檔案`);
  const items = await Promise.all(list.map(async ({ assetId, title }) => {
    const asset = await assets.getAsset(db, projectId, assetId);
    if (!asset) throw new HttpsError('not-found', '檔案已不存在，請重新選擇');
    const name = text(title).slice(0, 80) || asset.name;
    return { assetId, name, titleEnc: await seal(name) };
  }));
  const ids = units.unitIdsOf(unitIds);
  const rows = await Promise.all(ids.map(async id => (await units.requireCustomerUnit(db, projectId, id)).unit));
  await commitAll(db, rows.flatMap(unit => items.map(({ assetId, titleEnc }) => batch => batch.set(col.docs(db, projectId).doc(), {
    unitId: unit.unitId, cycle: unit.cycle, assetId, titleEnc, byKey: user.userKey, byName: user.name, at: FieldValue.serverTimestamp(),
  }))));
  const names = items.map(i => i.name);
  await addLog(db, projectId, { user, action: 'doc-add', unitIds: ids, summary: names.join('、') });
  const failed = [];
  if (notify === true) {
    await eachLimit(rows, 5, async ({ unitId, cycle }) => {
      const error = await notifyCustomer(db, projectId, user, {
        unitId, cycle, kind: 'doc', id: items[0].assetId, body: { title: '新文件', text: names.join('\n') }, message: projectName => L.docMessage({ projectId, projectName, unitId, names }),
      });
      if (error) failed.push(`${unitId} ${error}`);
      await addLog(db, projectId, { user, action: error ? 'doc-notify-failed' : 'doc-notify', unitId, summary: error ? `${names.join('、')}：${error}` : names.join('、') });
    });
  }
  await bump(db, projectId);
  return { notifyError: failed.join('、') || null };
}

async function removeDoc(db, projectId, user, { id }) {
  if (!isDocId(id)) throw new HttpsError('invalid-argument', '缺少文件');
  const ref = col.docs(db, projectId).doc(id);
  const snap = await ref.get();
  if (!snap.exists) return;
  await ref.delete();
  await addLog(db, projectId, { user, action: 'doc-remove', unitId: snap.data().unitId, summary: await open(snap.data().titleEnc) || '' });
  await bump(db, projectId);
}

module.exports = {
  CASE_STATUS, CASE_TYPES, createCase, updateCase, caseDetail, listCases, notifyCase, listTodos, saveTodo, removeTodo, runTodoReminders,
  listNotes, addNote, removeNote, listDocs, addDocs, removeDoc,
};
