// AI 助理測試工具：假 Firestore＋可指定模型回覆，不連線。
// const h = createHarness({ domains: [require('../../aiAvatar/domains/sales')], seed: { 'salesHouseholds/p1_A1': {...} } });
// h.user('u1', { roles: [], permissions: { p1: ['AI 助理', '銷控系統'] } });
// await h.tool('u1', 'sales_find_units', { ... }, { projectId: 'p1' });      // 直接執行查詢工具（含權限檢查）
// await h.propose('u1', 'sales.update_unit', [{...}], { projectId: 'p1' });  // 走完整提案流程，回傳工具結果
// await h.chat('u1', { message, projectId }, [reply1, reply2]);              // 指定模型每一步的回覆
process.env.GOOGLE_APPLICATION_CREDENTIALS = '/nonexistent'; // 測試一律拿不到憑證，漏了替換也連不到正式環境
const { createFakeDb } = require('./fakeFirestore.cjs');
const { Timestamp } = require('@google-cloud/firestore');
const { build, getRegistry } = require('../../aiAvatar/registry');
const agent = require('../../aiAvatar/agent');
const settingsModule = require('../../salesAi/settings');
const { createStore } = require('../../aiAvatar/core/datasets');
const { CORE_MAP } = require('../../aiAvatar/core/coreTools');
const secrets = require('../../salesAi/secrets');
const vault = require('../../aiAvatar/core/vault');
const { openLog, logAt } = require('../../aiAvatar/core/proposals');

// 加密金鑰固定，不連 Secret Manager；測試檔另外指定時以測試檔為準
const realSecret = secrets.getSecret;
secrets.getSecret = async name => (name === 'LINEAI_ENC_KEY' ? Buffer.alloc(32, 7).toString('base64') : realSecret(name));
/** 解密一筆操作紀錄；undo 為復原資料 */
const readLog = async (store, id) => {
  const d = store.get(`aiAvatarLogs/${id}`);
  return d && { ...d, ...await openLog(id, d, { withRows: true }), undo: await vault.open(logAt(id, 'undo'), d.undoEnc) };
};
/** 掃描 AI 助理存放的所有內容（解密後），檢查機密有沒有留下 */
async function dumpAvatar(store) {
  const out = [];
  for (const [path, d] of store) {
    if (!path.startsWith('aiAvatar')) continue;
    const enc = Object.entries(d).filter(([, v]) => typeof v === 'string' && v.startsWith('v1:'));
    const field = k => k.replace(/Enc$/, '');
    const opened = await Promise.all(enc.map(async ([k, v]) => { for (const where of [path, `${path}#${field(k)}`]) { const x = await vault.open(where, v); if (x !== null) return x; } throw new Error(`無法解密 ${path} ${k}`); }));
    out.push(JSON.stringify([path, { ...d, ...Object.fromEntries(enc.map(([k]) => [k, null])) }, opened]));
  }
  return out.join('\n');
}

// 外洩檢查：seed 中屬於 p1 的資料一律複製一份到使用者沒有權限的建案，文字加上記號；工具回傳出現記號就是越權。
const HIDDEN = 'px-hidden';
const LEAK = '外洩記號';
const MARK_FIELDS = /name|title|phone|content|note|remark|email|address|text|summary|姓名|電話|備註/i;
const isMap = v => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
const swap = v => v.replace(/(^|[^A-Za-z0-9])p1(?![A-Za-z0-9])/g, `$1${HIDDEN}`);
const disguise = (v, key = '') => {
  if (typeof v === 'string') return MARK_FIELDS.test(key) && swap(v) === v ? `${LEAK}${v}` : swap(v);
  if (Array.isArray(v)) return v.map(x => disguise(x, key));
  return isMap(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [swap(k), disguise(x, k)])) : v;
};
function hiddenCopy(seed) {
  const out = {};
  for (const [path, data] of Object.entries(seed)) {
    if (/^(users|userPermissions|roles|systemFunctions|aiAvatar\w*)\//.test(path)) continue;
    const mine = swap(path) !== path || data?.projectId === 'p1';
    if (mine) out[swap(path) !== path ? swap(path) : `${path}-${HIDDEN}`] = disguise(data);
  }
  return out;
}

const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 };
const say = text => ({ text, toolCalls: [], usage, stop: 'end', profile: { id: 'test' } });
const use = (...calls) => ({ text: null, toolCalls: calls.map(([name, args], i) => ({ id: `c${Date.now()}${i}`, name, args })), usage, stop: 'tool', profile: { id: 'test' } });

function createHarness({ domains = null, seed = {}, projects = { p1: '測試一', p2: '測試二' }, hidden = true } = {}) {
  const db = createFakeDb({ ...(hidden ? hiddenCopy(seed) : {}), ...seed });
  let clock = Date.now();
  db.now = () => Timestamp.fromMillis((clock += 1));
  for (const [id, name] of Object.entries(projects)) if (!db.store.has(`projects/${id}`)) db.store.set(`projects/${id}`, { name });
  const registry = domains ? build(domains) : getRegistry();

  const h = {
    db, registry, store: db.store, say, use,
    user(key, { roles = [], permissions = {}, ...extra } = {}) {
      db.store.set(`users/${key}`, { name: key, roles, activeSessionId: 's', password: 'pw', ...extra });
      db.store.set(`userPermissions/${key}`, { permissions: Object.fromEntries(Object.entries(permissions).map(([id, systems]) => [id, { projectName: projects[id] || id, systems }])) });
      return h;
    },
    async context(key, data = {}) {
      settingsModule.invalidateGlobalCache();
      return agent.buildContext({ userKey: key, sessionId: 's', ...data }, { db, registry });
    },
    async turn(key, data = {}) {
      const ctx = await h.context(key, data);
      const out = [];
      return Object.assign(ctx, {
        threadId: 't1', message: data.message || '', datasets: createStore(), seenOperations: new Set(ctx.operations.keys()), attachmentIndex: new Map(), out,
        emit: m => out.push(m), attachMedia: list => out.push({ type: 'media', list }), touch: () => {},
      });
    },
    async tool(key, name, args = {}, data = {}) {
      const ctx = await h.turn(key, data);
      const tool = ctx.registry.toolsFor(ctx.access).find(t => t.name === name);
      if (!tool) return { error: '沒有這個工具，或使用者沒有權限' };
      const result = await agent.runDomainTool(ctx, tool, args);
      const seen = JSON.stringify([result, ctx.datasets.ids().map(id => ctx.datasets.get(id).rows), ctx.out]);
      const global = !tool.projectScoped && ctx.access.isSuperAdmin; // 超管的全域頁面（例如訂閱管理）本來就看全部建案
      if (!global && (seen.includes(LEAK) || seen.includes(HIDDEN))) throw new Error(`${name} 回傳了使用者沒有權限的建案資料：${seen.slice(Math.max(0, seen.search(new RegExp(`${LEAK}|${HIDDEN}`)) - 120)).slice(0, 300)}`);
      return { ...result, all: result.datasetId ? ctx.datasets.get(result.datasetId).rows : undefined };
    },
    async propose(key, operationId, items, data = {}) {
      const ctx = await h.turn(key, data);
      const result = await CORE_MAP.get('propose_operation').handler(ctx, { operationId, project: data.projectId, itemsJson: JSON.stringify(items) });
      return { ...result, proposal: ctx.out.find(m => m.type === 'proposal')?.payload, ctx };
    },
    async chat(key, data, replies) {
      const ctx = await h.context(key, data);
      const seen = [];
      const queue = [...replies];
      const callModel = async (_, req) => { seen.push({ ...req, messages: [...req.messages] }); const r = queue.shift(); if (r instanceof Error) throw r; return r || say('完成'); };
      const result = await agent.handleChat(ctx, data, { callModel });
      return { ...result, requests: seen };
    },
  };
  return h;
}

module.exports = { createHarness, say, use, readLog, dumpAvatar };
