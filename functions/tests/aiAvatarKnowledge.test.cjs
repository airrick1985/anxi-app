// AI 助理：說明與公司知識的搜尋排序
const test = require('node:test');
const assert = require('node:assert/strict');
const k = require('../aiAvatar/core/knowledge');
const { createHarness } = require('./helpers/avatarHarness.cjs');

const entry = (title, content, extra = {}) => ({ title, heading: '', body: content, ...extra });

test('問句用語不影響排序', () => {
  assert.ok(!k.queryTerms('請問怎麼改密碼').some(t => ['請問', '怎麼'].includes(t)));
  assert.ok(k.queryTerms('怎麼').length, '全是問句用語時退回原查詢');
});

test('稀有詞勝過常見詞；只命中常見詞的不列', () => {
  const list = [entry('權限設定', '設定與管理各種功能'), entry('車位', '車位平面圖的設定'), entry('其他', '系統管理')];
  assert.deepEqual(k.rank(list, '車位要怎麼設定', 5).map(x => x.title), ['車位']);
});

test('標題命中排在內文命中前面', () => {
  const list = [entry('調價', '內文提到交屋'), entry('交屋結算', '利息與稅金')];
  assert.equal(k.rank(list, '交屋', 5)[0].title, '交屋結算');
});

test('長文切塊後搜得到後段內容', () => {
  const content = `${'一般說明。\n'.repeat(600)}裝潢退款須附切結書`;
  assert.ok(k.chunks(content).length > 1);
  assert.ok(k.chunks('長'.repeat(4000)).every(c => c.length <= 1500));
  const hits = k.rankKnowledge([{ title: '客變辦法', content }], '裝潢退款', { hasRole: () => false });
  assert.match(hits[0].body, /切結書/);
});

test('公司知識依建案、角色、啟用狀態限制', async () => {
  const entry = async (id, title, rest) => [`aiAvatarKnowledge/${id}`, { bodyEnc: await k.sealEntry({ path: `aiAvatarKnowledge/${id}` }, { title, category: '', content: '接待話術' }), ...rest }];
  const h = createHarness({ domains: [], seed: Object.fromEntries(await Promise.all([
    entry('a', '接待話術甲', { enabled: true, projectIds: [], roles: [] }),
    entry('b', '接待話術乙', { enabled: true, projectIds: ['p2'], roles: [] }),
    entry('c', '接待話術丙', { enabled: true, projectIds: [], roles: ['系統管理員'] }),
    entry('d', '接待話術丁', { enabled: false, projectIds: [], roles: [] }),
  ])) });
  h.user('u1', { permissions: { p1: ['AI 助理'] } });
  const ctx = await h.context('u1', { projectId: 'p1' });
  const found = await k.searchCustom(ctx, '接待話術');
  assert.deepEqual(found.entries.map(e => e.標題), ['接待話術甲']);
  assert.ok((await k.searchCustom(ctx, '接待話術', 'p2')).error, '沒有權限的建案');
});

test('一般操作說明找得到', () => {
  const titles = q => (k.searchHelp({}, q).sections || []).map(s => s.標題);
  for (const [query, title] of [
    ['忘記密碼怎麼辦', '忘記密碼'],
    ['怎麼回報問題', '問題回報'],
    ['預覽卡要怎麼確認', '預覽卡怎麼確認'],
    ['誰看得到我的對話紀錄', '對話紀錄誰看得到'],
  ]) assert.equal(titles(query)[0], title, query);
});
