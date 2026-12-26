// 簽約客戶管理：員工用的 callable API
// 除了銷售移交（銷控權限即可）以外，都需要本案的「簽約客戶管理」權限

const { HttpsError } = require('firebase-functions/v2/https');
const { authenticate, loadPermissions } = require('../lineAi/auth');
const { listChannels, channelOfProject } = require('../customerLine/channels');
const { getDb, text, isDocId, PREFS, FieldValue, bump } = require('./db');
const { CARE_SYSTEM, requireCare, requireSalesSide, listStaff, mutedKeys, notifyTargets } = require('./access');
const { addLog, listLogs } = require('./logs');
const { staffUrl } = require('./constants');
const units = require('./units');
const { unitDetail } = require('./detail');
const threads = require('./threads');
const assets = require('./assets');
const notices = require('./notices');
const proofs = require('./proofs');
const tasks = require('./tasks');
const settings = require('./settings');
const L = require('./line');
const { assist } = require('./ai');

/** 可以使用的建案；管理員為全部 */
async function projects(db, data) {
  const user = await authenticate(data);
  if (user.isTrial) return { projects: [] };
  const permissions = user.isAdmin ? null : await loadPermissions(user);
  const [snap, channels] = await Promise.all([db.collection('projects').select('name').get(), listChannels()]);
  const ready = new Set(channels.map(c => c.projectId));
  return {
    projects: snap.docs.filter(d => user.isAdmin || (permissions?.[d.id]?.systems || []).includes(CARE_SYSTEM))
      .map(d => ({ id: d.id, name: d.data().name || d.id, lineReady: ready.has(d.id) })).sort((a, b) => Number(b.lineReady) - Number(a.lineReady) || a.name.localeCompare(b.name, 'zh-Hant')),
  };
}

async function boot(db, projectId, user) {
  const [project, channel, staff, muted] = await Promise.all([db.collection('projects').doc(projectId).get(), channelOfProject(projectId), listStaff(db, projectId), mutedKeys(db, projectId, [user.userKey])]);
  if (!project.exists) throw new HttpsError('not-found', '找不到建案');
  await units.ensureInit(db, projectId);
  return {
    projectName: project.data().name || projectId, lineReady: !!channel, channelName: channel?.displayName || '',
    me: { userKey: user.userKey, name: user.name, isAdmin: user.isAdmin, muted: muted.has(user.userKey), hasLine: !!user.lineId },
    staff: staff.map(s => ({ userKey: s.userKey, name: s.name, hasLine: !!s.lineId })), caseTypes: tasks.CASE_TYPES, caseStatus: tasks.CASE_STATUS,
  };
}

/** 負責人只能是有本案權限的人，或操作者自己；空值代表不指定 */
async function assigneeOf(db, projectId, user, key) {
  if (key === undefined) return undefined;
  if (!key) return null;
  if (key === user.userKey) return { userKey: user.userKey, name: user.name };
  const found = (await listStaff(db, projectId)).find(s => s.userKey === key);
  if (!found) throw new HttpsError('invalid-argument', '負責人沒有本案的「簽約客戶管理」權限');
  return { userKey: found.userKey, name: found.name };
}

async function setMuted(db, projectId, user, muted) {
  await db.collection(PREFS).doc(user.userKey).set({ muted: muted ? FieldValue.arrayUnion(projectId) : FieldValue.arrayRemove(projectId) }, { merge: true });
  return { muted };
}

async function handover(db, projectId, user, data) {
  await units.ensureInit(db, projectId);
  const { household, unit, note, first } = await units.handover(db, projectId, user, data);
  await bump(db, projectId);
  const [project, targets] = await Promise.all([db.collection('projects').doc(projectId).get(), notifyTargets(db, projectId, [unit.assigneeKey].filter(Boolean))]);
  await L.notifyStaff(projectId, targets, L.staffMessage({
    projectName: project.data()?.name || projectId, title: `${unit.unitId} ${text(household.buyerName)} ${first ? '移交客服' : '交接補充'}`, rows: [['移交', user.name]], lines: note ? [note] : [],
    url: staffUrl(projectId, { careUnit: unit.unitId }), action: '開啟客戶',
  }));
  return { enabled: true, ...await units.handoverInfo(db, projectId, unit.unitId) };
}

const done = async (db, projectId, value = { ok: true }) => { await bump(db, projectId); return value; };
const NEEDS_LINE = new Set(['threads', 'messages', 'send', 'markHandled', 'assignThread', 'noticePreview', 'noticeTest', 'noticeCreate', 'noticeRetry', 'menu']);

const ACTIONS = {
  boot: (db, p, u) => boot(db, p, u),
  overview: (db, p) => units.overview(db, p),
  progress: (db, p) => units.handoverProgress(db, p),
  unit: (db, p, u, d) => unitDetail(db, p, d.unitId),
  mute: (db, p, u, d) => setMuted(db, p, u, d.muted === true),
  assign: async (db, p, u, d) => done(db, p, { count: await units.assign(db, p, u, { unitIds: d.unitIds, assignee: await assigneeOf(db, p, u, d.assigneeKey ?? null) }) }),
  // 接手時沒有指定負責人就由自己負責
  accept: async (db, p, u, d) => {
    for (const id of units.unitIdsOf(d.unitIds)) await units.requireCustomerUnit(db, p, id);
    return done(db, p, { count: await units.assign(db, p, u, { unitIds: d.unitIds, assignee: await assigneeOf(db, p, u, d.assigneeKey || u.userKey), accept: true }) });
  },
  remindPaused: async (db, p, u, d) => { await units.setRemindPaused(db, p, u, d); return done(db, p); },

  threads: (db, p) => threads.listThreads(db, p),
  messages: (db, p, u, d) => threads.listMessages(db, p, d),
  send: (db, p, u, d) => threads.send(db, p, u, d),
  markHandled: async (db, p, u, d) => { await threads.markHandled(db, p, u, d); return { ok: true }; },
  assignThread: async (db, p, u, d) => { await threads.assignThread(db, p, u, { threadId: d.threadId, assignee: await assigneeOf(db, p, u, d.assigneeKey ?? null) }); return done(db, p); },
  purge: (db, p, u, d) => threads.purge(db, p, u, d),
  upload: async (db, p, u, d) => {
    const preview = d.preview ? assets.decodeBase64(d.preview, '預覽圖') : null;
    const asset = await assets.saveAsset(db, p, { buffer: assets.decodeBase64(d.base64), name: d.name, mime: d.mime, preview, source: 'staff', user: u });
    return assets.presentAsset(p, asset);
  },
  assist: (db, p, u, d) => assist(db, p, u, d),

  noticePreview: (db, p, u, d) => notices.preview(db, p, d),
  noticeTest: (db, p, u, d) => notices.sendTest(db, p, u, d),
  noticeCreate: (db, p, u, d) => notices.create(db, p, u, d),
  noticeCancel: async (db, p, u, d) => { await notices.cancel(db, p, u, d); return { ok: true }; },
  noticeRetry: async (db, p, u, d) => { await notices.retry(db, p, u, d); return { ok: true }; },
  notices: async (db, p) => ({ notices: await notices.list(db, p) }),
  notice: (db, p, u, d) => notices.detail(db, p, d),
  proofs: async (db, p) => ({ rows: await proofs.list(db, p) }),
  proofDismiss: async (db, p, u, d) => { await proofs.dismiss(db, p, u, d); return done(db, p); },
  overdue: async (db, p) => ({ rows: await notices.overdue(db, p) }),
  quota: async (db, p) => ({ quota: await notices.quotaOf(p) }),

  cases: async (db, p, u, d) => ({ cases: await tasks.listCases(db, p, { open: d.open === true }) }),
  case: (db, p, u, d) => tasks.caseDetail(db, p, d),
  caseCreate: async (db, p, u, d) => { const { ref } = await tasks.createCase(db, p, { ...pickCase(d), user: u, assignee: await assigneeOf(db, p, u, d.assigneeKey) }); return tasks.caseDetail(db, p, { id: ref.id }); },
  caseUpdate: async (db, p, u, d) => tasks.updateCase(db, p, u, { ...d, assignee: await assigneeOf(db, p, u, d.assigneeKey) }),
  todos: async (db, p) => ({ todos: await tasks.listTodos(db, p) }),
  todoSave: async (db, p, u, d) => { await tasks.saveTodo(db, p, u, { ...d, assignee: d.assigneeKey ? await assigneeOf(db, p, u, d.assigneeKey) : null }); return { ok: true }; },
  todoRemove: async (db, p, u, d) => { await tasks.removeTodo(db, p, u, d); return { ok: true }; },
  noteAdd: async (db, p, u, d) => { await tasks.addNote(db, p, u, d); return { ok: true }; },
  noteRemove: async (db, p, u, d) => { await tasks.removeNote(db, p, u, d); return { ok: true }; },
  docAdd: (db, p, u, d) => tasks.addDocs(db, p, u, d),
  docRemove: async (db, p, u, d) => { await tasks.removeDoc(db, p, u, d); return { ok: true }; },

  logs: (db, p, u, d) => listLogs(db, p, d),
  // 前端直接完成的操作（匯出）也要留下紀錄
  logAdd: async (db, p, u, d) => {
    if (d.kind !== 'export') throw new HttpsError('invalid-argument', '不支援的紀錄');
    await addLog(db, p, { user: u, action: d.kind, unitId: isDocId(d.unitId) ? d.unitId : null, summary: text(d.summary).slice(0, 200) });
    return done(db, p);
  },

  settings: async (db, p) => ({ settings: await settings.present(db, p), templates: await settings.listTemplates(db, p) }),
  settingsSave: async (db, p, u, d) => ({ settings: await settings.save(db, p, u, d) }),
  templates: async (db, p) => ({ templates: await settings.listTemplates(db, p) }),
  templateSave: async (db, p, u, d) => ({ templates: await settings.saveTemplate(db, p, u, d) }),
  templateRemove: async (db, p, u, d) => ({ templates: await settings.removeTemplate(db, p, u, d) }),
  menu: async (db, p, u, d) => ({ settings: await settings.setMenu(db, p, u, d) }),
};

const pickCase = d => ({ unitId: d.unitId, title: d.title, text: d.text, type: d.type, assetIds: d.assetIds, dueDate: d.dueDate });

async function handleApi(request) {
  const data = request.data || {};
  const db = getDb();
  if (data.action === 'projects') return projects(db, data);
  if (data.action === 'handover' || data.action === 'handoverInfo') {
    const { user, projectId } = await requireSalesSide(data);
    if (data.action === 'handover') return handover(db, projectId, user, data);
    // 還沒有人有本案的客服權限：銷售端不顯示移交，也不建立資料
    if (!(await listStaff(db, projectId)).length) return { enabled: false };
    return { enabled: true, ...await units.handoverInfo(db, projectId, data.unitId) };
  }
  const action = Object.prototype.hasOwnProperty.call(ACTIONS, data.action) ? ACTIONS[data.action] : null;
  if (!action) throw new HttpsError('invalid-argument', '不支援的操作');
  const { user, projectId } = await requireCare(data);
  if (NEEDS_LINE.has(data.action) && data.action !== 'threads' && !await channelOfProject(projectId)) throw new HttpsError('failed-precondition', '本案尚未設定官方 LINE');
  try { return await action(db, projectId, user, data); } catch (e) {
    if (e instanceof HttpsError) throw e;
    console.error(`[customerCareApi] ${data.action} ${projectId}: ${e.message}`);
    throw new HttpsError('internal', L.friendlySendError(e));
  }
}

module.exports = { handleApi };
