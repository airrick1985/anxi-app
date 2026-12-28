// 送給模型的工具宣告必須符合各供應商限制，否則整個對話會被 API 退件
const test = require('node:test');
const assert = require('node:assert/strict');
const { createHarness, say } = require('./helpers/avatarHarness.cjs');
const { getRegistry, DOMAIN_IDS } = require('../aiAvatar/registry');
const gemini = require('../salesAi/providers/gemini');

const systems = new Set();
for (const id of DOMAIN_IDS) {
  const d = require(`../aiAvatar/domains/${id}`);
  for (const x of [...d.tools, ...d.operations, ...(d.pages || [])]) for (const s of x.requires.systems || []) systems.add(s);
}
const declared = async () => {
  const h = createHarness().user('boss', { roles: ['超級管理員'], permissions: { p1: ['AI 分身', ...systems] } });
  return (await h.chat('boss', { message: '嗨', projectId: 'p1' }, [say('好')])).requests[0].tools;
};
const walk = (s, path, visit) => {
  if (!s || typeof s !== 'object') return;
  visit(s, path);
  for (const [k, v] of Object.entries(s.properties || {})) walk(v, `${path}.${k}`, visit);
  if (s.items) walk(s.items, `${path}[]`, visit);
};

test('全權限帳號的工具宣告符合 Gemini／OpenAI／Anthropic 限制', async () => {
  const tools = await declared();
  assert.ok(tools.length <= 128, `工具數 ${tools.length} 超過 128`);
  assert.ok(getRegistry());
  const problems = [];
  for (const t of tools) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(t.name)) problems.push(`${t.name}：名稱不合法`);
    if (t.parameters?.type !== 'object') problems.push(`${t.name}：參數最外層必須是 object`);
    walk(gemini.toDeclaration(t).parameters, t.name, (s, path) => {
      if (!s.type) problems.push(`${path}：缺少 type`);
      if (s.type === 'ARRAY' && !s.items) problems.push(`${path}：陣列缺少 items`);
      if (s.type === 'OBJECT' && !Object.keys(s.properties || {}).length) problems.push(`${path}：物件沒有欄位`);
      if (s.enum && s.type !== 'STRING') problems.push(`${path}：enum 只能用在字串`);
      if (s.enum?.some(v => v === '')) problems.push(`${path}：enum 不可有空字串`);
      if (s.type === 'STRING' && s.format && !['enum', 'date-time'].includes(s.format)) problems.push(`${path}：Gemini 不支援 format ${s.format}`);
      for (const r of s.required || []) if (!s.properties?.[r]) problems.push(`${path}：required 的 ${r} 不存在`);
    });
  }
  assert.deepEqual(problems, []);
});
