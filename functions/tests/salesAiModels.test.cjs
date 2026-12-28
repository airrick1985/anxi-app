// 模型選單（向供應商即時查詢）與步數上限時的請求內容
const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { listModels } = require('../salesAi/providers/models');
const anthropic = require('../salesAi/providers/anthropic');
const openai = require('../salesAi/providers/openai');
const { createHarness, say, use } = require('./helpers/avatarHarness.cjs');

const withAxios = async (stub, fn) => {
  const real = { get: axios.get, post: axios.post };
  Object.assign(axios, stub);
  try { return await fn(); } finally { Object.assign(axios, real); }
};
const ids = (provider, data) => withAxios({ get: async () => ({ data }) }, async () => (await listModels({ provider, apiKey: 'k' })).map(m => m.id));

test('各供應商只列出能用的對話模型，新的在前', async () => {
  assert.deepEqual(await ids('anthropic', { data: [{ id: 'claude-opus-5-6', display_name: 'Claude Opus 5.6' }, { id: 'claude-haiku-5-5' }] }), ['claude-opus-5-6', 'claude-haiku-5-5']);
  const g = (name, methods = ['generateContent']) => ({ name: `models/${name}`, supportedGenerationMethods: methods });
  assert.deepEqual(await ids('gemini', { models: [g('gemini-3-flash-preview'), g('gemini-3.8-flash'), g('gemini-4-neon'), g('gemini-embedding-001', ['embedContent']), g('gemini-3.1-flash-tts'), g('gemini-4-live'), g('gemini-robotics-er-2'), g('gemma-4')] }),
    ['gemini-4-neon', 'gemini-3.8-flash', 'gemini-3-flash-preview']);
  assert.deepEqual(await ids('openai', { data: [{ id: 'gpt-5.4', created: 1 }, { id: 'gpt-5.5', created: 2 }, { id: 'gpt-6.2-sol', created: 9 }, { id: 'gpt-6-luna', created: 8 }, { id: 'gpt-image-2', created: 7 }, { id: 'text-embedding-3-large', created: 6 }] }),
    ['gpt-5.5', 'gpt-5.4']);
});

test('供應商退件時回報原因', async () => {
  await assert.rejects(withAxios({ get: async () => { throw Object.assign(new Error('x'), { response: { data: { error: { message: 'invalid x-api-key' } } } }); } }, () => listModels({ provider: 'anthropic', apiKey: 'k' })), /invalid x-api-key/);
});

test('步數用完：仍帶工具清單，但禁止再使用工具', async () => {
  const h = createHarness().user('boss', { roles: ['超級管理員'], permissions: { p1: ['AI 助理', '銷控系統'] } });
  h.store.set('systemSettings/aiAssistant', { avatar: { maxRounds: 1 } });
  const { requests } = await h.chat('boss', { message: '有幾戶', projectId: 'p1' }, [use(['sales_units', {}]), say('好')]);
  assert.equal(requests.length, 2);
  assert.equal(requests[0].toolChoice, undefined);
  assert.equal(requests[1].toolChoice, 'none');
  assert.deepEqual(requests[1].tools, requests[0].tools);
});

test('禁止使用工具時，各供應商的請求格式', async () => {
  const tools = [{ name: 'a', description: 'a', parameters: { type: 'object', properties: { x: { type: 'string' } } } }];
  const send = (provider, model, data, toolChoice) => withAxios({ post: async (_, body) => { send.body = body; return { data }; } }, async () => {
    await provider.chat({ system: 's', messages: [{ role: 'user', content: 'q' }], tools, toolChoice, apiKey: 'k', profile: { model, thinking: 'medium', maxOutputTokens: 100 } });
    return send.body;
  });
  const claude = { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' };
  const last = await send(anthropic, 'claude-sonnet-5-6', claude, 'none');
  assert.deepEqual(last.tool_choice, { type: 'none' });
  assert.equal(last.tools.length, 1);
  assert.equal((await send(anthropic, 'claude-sonnet-5-6', claude)).tool_choice, undefined);
  const gpt = { choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] };
  assert.equal((await send(openai, 'gpt-5.5', gpt, 'none')).tool_choice, 'none');
  assert.equal((await send(openai, 'gpt-5.5', gpt)).tool_choice, 'auto');
});
