// AI 助理管理後台（aiAvatarAdmin，僅超級管理員）：設定、所有人的對話紀錄、操作紀錄、公司知識

const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue, Timestamp } = require('firebase-admin/firestore');
const { authenticate, requireSuperAdmin } = require('../salesAi/auth');
const S = require('../salesAi/settings');
const { DEFAULTS, mergeSettings } = require('./settings');
const { getRegistry } = require('./registry');
const threads = require('./core/threads');
const { LOGS, openLog } = require('./core/proposals');
const knowledge = require('./core/knowledge');
const { clean } = require('./core/sanitize');
const { getDb } = require('../salesAi/agent');

const PAGE_SIZE = 30;
const SCAN_BATCH = 100;
const SCAN_LIMIT = 500;          // 一次請求最多檢查幾筆；不足一頁時前端用游標接著查
const CONTENT_SCAN_LIMIT = 150;  // 關鍵字要翻對話內容，檢查少一點
const EXPORT_LIMIT = 2000;
const MAX_CONTENT = 100000;
const ID = /^[^/]{1,200}$/;

const iso = v => (v?.toDate ? v.toDate().toISOString() : null);
const str = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const has = (text, keyword) => String(text || '').toLowerCase().includes(keyword);
const parse = s => { try { return s ? JSON.parse(s) : []; } catch { return []; } };
const docIdOf = (value, label) => {
  const id = String(value || '');
  if (!ID.test(id) || id === '.' || id === '..') throw new HttpsError('invalid-argument', `缺少${label}`);
  return id;
};

/** 台北時間的日期字串 → 當天起訖 */
function dayBound(value, end) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ''))) return null;
  const date = new Date(`${value}T${end ? '23:59:59.999' : '00:00:00'}+08:00`);
  return Number.isNaN(date.getTime()) ? null : Timestamp.fromDate(date);
}

async function adminLog(db, user, action, detail) {
  try {
    await db.collection('aiAdminLogs').add({ action: `avatar:${action}`, detail: detail || null, userKey: user.userKey, userName: user.name, createdAt: FieldValue.serverTimestamp() });
  } catch (e) { console.warn('[aiAvatarAdmin] 寫入管理紀錄失敗', e.message); }
}

/**
 * 依時間由新到舊分批掃描並在記憶體篩選（只用單一欄位排序，不需要複合索引）
 * @returns {{ items: object[], cursor: string|null }} cursor 有值代表後面還有
 */
async function scan(db, collection, field, { from, to, cursor }, match, { size = PAGE_SIZE, limit = SCAN_LIMIT } = {}) {
  let query = db.collection(collection);
  const start = dayBound(from, false);
  const end = dayBound(to, true);
  if (start) query = query.where(field, '>=', start);
  if (end) query = query.where(field, '<=', end);
  query = query.orderBy(field, 'desc');

  let after = null;
  if (cursor) {
    after = await db.collection(collection).doc(docIdOf(cursor, '游標')).get();
    if (!after.exists) after = null;
  }
  const items = [];
  let scanned = 0;
  for (;;) {
    const snap = await (after ? query.startAfter(after) : query).limit(SCAN_BATCH).get();
    for (let i = 0; i < snap.docs.length; i++) {
      const doc = snap.docs[i];
      after = doc;
      scanned++;
      const item = await match(doc);
      if (item) items.push(item);
      if (items.length >= size || scanned >= limit) {
        const more = i < snap.docs.length - 1 || snap.docs.length === SCAN_BATCH;
        return { items, cursor: more ? doc.id : null };
      }
    }
    if (snap.docs.length < SCAN_BATCH) return { items, cursor: null };
  }
}

const personMatch = (d, person) => !person || has(d.userName, person) || has(d.userKey, person);

// ── 對話紀錄 ──
async function listThreads(db, data) {
  const person = str(data.person).toLowerCase();
  const keyword = str(data.keyword).toLowerCase();
  const projectId = str(data.projectId);
  const { items, cursor } = await scan(db, threads.THREADS, 'updatedAt', data, async doc => {
    const d = doc.data();
    if (projectId && d.projectId !== projectId) return null;
    if (!personMatch(d, person)) return null;
    const thread = await threads.threadPayload(doc);
    if (keyword && !has(thread.title, keyword)) {
      const messages = await threads.readMessages(doc.ref);
      if (!messages.some(m => has(m.text, keyword) || has(m.payload && JSON.stringify(m.payload), keyword))) return null;
    }
    return thread;
  }, { limit: keyword ? CONTENT_SCAN_LIMIT : SCAN_LIMIT });
  return { threads: items, cursor };
}

async function getThread(db, data) {
  const ref = db.collection(threads.THREADS).doc(docIdOf(data.threadId, '對話編號'));
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', '找不到這個對話');
  return { thread: await threads.threadPayload(snap), messages: clean(await threads.readMessages(ref, 500)) };
}

// ── 操作紀錄 ──
async function logPayload(doc, { withRows = false } = {}) {
  const d = doc.data();
  const { rows, ...opened } = await openLog(doc.id, d, { withRows });
  return {
    id: doc.id, userKey: d.userKey, userName: d.userName || '', projectId: d.projectId || null, projectName: d.projectName || '',
    operationId: d.operationId, label: d.label || d.operationId, domain: d.domain || '', risk: d.risk || 'normal',
    rowCount: d.rowCount || 0, status: d.status || '', undoStatus: d.undoStatus || null,
    irreversible: d.irreversible === true, createdAt: iso(d.createdAt), finishedAt: iso(d.finishedAt), undoneAt: iso(d.undoneAt),
    ...opened, threadId: d.threadId || null,
    ...(withRows ? { rows: clean(rows) } : {}),
  };
}

function logMatcher(data, options) {
  const person = str(data.person).toLowerCase();
  const keyword = str(data.keyword).toLowerCase();
  const projectId = str(data.projectId);
  const status = str(data.status);
  return async doc => {
    const d = doc.data();
    if (projectId && d.projectId !== projectId) return null;
    if (!personMatch(d, person)) return null;
    if (status && (status === 'undone' ? d.undoStatus !== 'undone' : d.status !== status)) return null;
    if (!keyword) return logPayload(doc, options);
    const { rows, ...log } = await logPayload(doc, { withRows: true });
    if (![d.label, log.sourceMessage, JSON.stringify(rows), log.applied.join(), log.failed.join()].some(v => has(v, keyword))) return null;
    return options?.withRows ? { ...log, rows } : log;
  };
}

// ── 公司知識 ──
const list = (v, max) => [...new Set((Array.isArray(v) ? v : []).map(x => str(x, 100)).filter(Boolean))].slice(0, max);

const knowledgePayload = (id, d, full) => ({
  id, title: d.title || '', category: d.category || '', projectIds: d.projectIds || [], roles: d.roles || [],
  enabled: d.enabled !== false, updatedBy: d.updatedByName || d.updatedBy || '', updatedAt: iso(d.updatedAt),
  length: (d.content || '').length, ...(full ? { content: d.content || '' } : { preview: (d.content || '').slice(0, 80) }),
});

async function saveKnowledge(db, user, data) {
  const e = data.entry || {};
  const col = db.collection(knowledge.CUSTOM);
  const ref = e.id ? col.doc(docIdOf(e.id, '編號')) : col.doc();
  const existing = e.id ? await ref.get() : null;
  if (e.id && !existing.exists) throw new HttpsError('not-found', '找不到這筆資料，可能已被刪除');
  // 只改啟用狀態時其他欄位沿用
  const next = { ...(existing && (await knowledge.openEntries([existing]))[0]), ...e };
  const title = str(next.title, 100);
  const content = String(next.content ?? '').trim();
  if (!title) throw new HttpsError('invalid-argument', '請輸入標題');
  if (!content) throw new HttpsError('invalid-argument', '請輸入內容');
  if (content.length > MAX_CONTENT) throw new HttpsError('invalid-argument', `內容最多 ${MAX_CONTENT} 字`);
  const doc = {
    bodyEnc: await knowledge.sealEntry(ref, { title, category: str(next.category, 40), content }), projectIds: list(next.projectIds, 100), roles: list(next.roles, 20),
    enabled: next.enabled !== false, updatedBy: user.userKey, updatedByName: user.name, updatedAt: FieldValue.serverTimestamp(),
  };
  await ref.set(doc, { merge: true });
  await adminLog(db, user, existing ? 'updateKnowledge' : 'addKnowledge', { id: ref.id, title, enabled: doc.enabled });
  return { id: ref.id };
}

// ── 設定 ──
async function getSettings(db, registry) {
  const global = await S.getGlobalSettings(db, { fresh: true });
  const projects = await db.collection('projects').select('name').get();
  const roles = await db.collection('roles').get();
  const item = (x, extra) => ({ label: x.label, domain: x.domain, domainLabel: registry.domains.find(d => d.id === x.domain)?.label || x.domain, ...extra });
  return {
    settings: mergeSettings(global.avatar),
    defaults: DEFAULTS,
    profiles: Object.entries(global.profiles).map(([id, p]) => ({ id, label: p.label || p.model || id, model: p.model, enabled: p.enabled !== false })),
    tools: [...registry.tools.values()].map(t => item(t, { id: t.name })),
    operations: [...registry.operations.values()].map(o => item(o, { id: o.id, risk: o.risk, irreversible: o.irreversible })),
    roles: [...new Set(['超級管理員', '系統管理員', ...roles.docs.map(d => d.data().name || d.id)])],
    projects: projects.docs.map(d => ({ id: d.id, name: d.data().name || d.id })).sort((a, b) => a.name.localeCompare(b.name, 'zh-Hant')),
  };
}

function cleanSettings(input, global, registry) {
  const s = mergeSettings({ ...global.avatar, ...(input || {}) });
  if (s.profileId && !global.profiles[s.profileId]) throw new HttpsError('invalid-argument', '找不到指定的模型');
  const int = (v, min, max, fallback) => Math.min(max, Math.max(min, Math.round(Number(v)) || fallback));
  const known = (ids, map) => list(ids, 1000).filter(id => map.has(id));
  return {
    profileId: s.profileId || null,
    style: String(s.style || '').slice(0, 2000),
    extraRules: String(s.extraRules || '').slice(0, 4000),
    batchThreshold: int(s.batchThreshold, 1, 200, DEFAULTS.batchThreshold),
    maxRounds: int(s.maxRounds, 4, 30, DEFAULTS.maxRounds),
    disabledTools: known(s.disabledTools, registry.tools),
    disabledOperations: known(s.disabledOperations, registry.operations),
    legacySalesAi: s.legacySalesAi !== false,
    quickPrompts: (Array.isArray(s.quickPrompts) ? s.quickPrompts : []).map(q => ({ label: str(q?.label, 20), text: str(q?.text, 300) })).filter(q => q.label && q.text).slice(0, 8),
  };
}

async function handleAdmin(request, { db = getDb(), registry = null } = {}) {
  const data = request.data || {};
  const user = await authenticate(db, { userKey: data.userKey, sessionId: data.sessionId });
  requireSuperAdmin(user);
  const reg = () => registry || getRegistry();
  const ok = result => ({ status: 'success', ...result });

  switch (data.action) {
    case 'getSettings':
      return ok(await getSettings(db, reg()));
    case 'saveSettings': {
      const global = await S.getGlobalSettings(db, { fresh: true });
      const before = mergeSettings(global.avatar);
      const avatar = cleanSettings(data.settings, global, reg());
      await S.globalDocRef(db).set({ avatar, updatedAt: FieldValue.serverTimestamp(), updatedBy: user.userKey }, { merge: true });
      S.invalidateGlobalCache();
      const changed = Object.keys(avatar).filter(k => JSON.stringify(avatar[k]) !== JSON.stringify(before[k]));
      await adminLog(db, user, 'saveSettings', Object.fromEntries(changed.map(k => [k, avatar[k]])));
      return ok({ settings: avatar });
    }
    case 'listThreads':
      return ok(await listThreads(db, data));
    case 'getThread':
      return ok(await getThread(db, data));
    case 'listLogs': {
      const { items, cursor } = await scan(db, LOGS, 'createdAt', data, logMatcher(data));
      return ok({ logs: items, cursor });
    }
    case 'getLog': {
      const snap = await db.collection(LOGS).doc(docIdOf(data.logId, '紀錄編號')).get();
      if (!snap.exists) throw new HttpsError('not-found', '找不到這筆紀錄');
      return ok({ log: await logPayload(snap, { withRows: true }) });
    }
    case 'exportLogs': {
      const { items, cursor } = await scan(db, LOGS, 'createdAt', { ...data, cursor: null }, logMatcher(data, { withRows: true }), { size: EXPORT_LIMIT, limit: EXPORT_LIMIT * 3 });
      return ok({ logs: items, truncated: !!cursor });
    }
    case 'tagFiles': {
      const result = await require('./core/documents').tagFiles(db);
      await adminLog(db, user, 'tagFiles', { tagged: result.tagged, remaining: result.remaining, conflicts: result.conflicts.length });
      return ok(result);
    }
    case 'listKnowledge': {
      const snap = await db.collection(knowledge.CUSTOM).orderBy('updatedAt', 'desc').limit(500).get();
      return ok({ entries: (await knowledge.openEntries(snap.docs)).map(d => knowledgePayload(d.id, d, false)) });
    }
    case 'getKnowledge': {
      const snap = await db.collection(knowledge.CUSTOM).doc(docIdOf(data.id, '編號')).get();
      if (!snap.exists) throw new HttpsError('not-found', '找不到這筆資料');
      const [entry] = await knowledge.openEntries([snap]);
      if (!entry) throw new HttpsError('failed-precondition', '這筆資料無法讀取，請刪除後重新建立');
      return ok({ entry: knowledgePayload(snap.id, entry, true) });
    }
    case 'saveKnowledge':
      return ok(await saveKnowledge(db, user, data));
    case 'deleteKnowledge': {
      const ref = db.collection(knowledge.CUSTOM).doc(docIdOf(data.id, '編號'));
      const snap = await ref.get();
      if (!snap.exists) throw new HttpsError('not-found', '找不到這筆資料，可能已被刪除');
      const title = (await knowledge.openEntries([snap]))[0]?.title || '';
      await ref.delete();
      await adminLog(db, user, 'deleteKnowledge', { id: ref.id, title });
      return ok({});
    }
    case 'testKnowledge': {
      const snap = await db.collection(knowledge.CUSTOM).where('enabled', '==', true).get();
      const roles = list(data.roles, 20);
      const hits = knowledge.rankKnowledge(await knowledge.openEntries(snap.docs), str(data.query), {
        projectId: str(data.projectId) || null, hasRole: allowed => allowed.some(r => roles.includes(r)),
      });
      return ok({ hits: hits.map(h => ({ title: h.title, category: h.heading, content: h.body })) });
    }
    default:
      throw new HttpsError('invalid-argument', `未知的動作：${data.action}`);
  }
}

module.exports = { handleAdmin };
