// AI 分身測試工具：假 Firestore＋可指定模型回覆，不連線。
// const h = createHarness({ domains: [require('../../aiAvatar/domains/sales')], seed: { 'salesHouseholds/p1_A1': {...} } });
// h.user('u1', { roles: [], permissions: { p1: ['AI 分身', '銷控系統'] } });
// await h.tool('u1', 'sales_find_units', { ... }, { projectId: 'p1' });      // 直接執行查詢工具（含權限檢查）
// await h.propose('u1', 'sales.update_unit', [{...}], { projectId: 'p1' });  // 走完整提案流程，回傳工具結果
// await h.chat('u1', { message, projectId }, [reply1, reply2]);              // 指定模型每一步的回覆
const { createFakeDb } = require('./fakeFirestore.cjs');
const { Timestamp } = require('@google-cloud/firestore');
const { build, getRegistry } = require('../../aiAvatar/registry');
const agent = require('../../aiAvatar/agent');
const settingsModule = require('../../salesAi/settings');
const { createStore } = require('../../aiAvatar/core/datasets');
const { CORE_MAP } = require('../../aiAvatar/core/coreTools');

const usage = { inputTokens: 10, outputTokens: 5, totalTokens: 15 };
const say = text => ({ text, toolCalls: [], usage, stop: 'end', profile: { id: 'test' } });
const use = (...calls) => ({ text: null, toolCalls: calls.map(([name, args], i) => ({ id: `c${Date.now()}${i}`, name, args })), usage, stop: 'tool', profile: { id: 'test' } });

function createHarness({ domains = null, seed = {}, projects = { p1: '測試一', p2: '測試二' } } = {}) {
  const db = createFakeDb(seed);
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

module.exports = { createHarness, say, use };
