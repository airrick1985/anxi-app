// 供應商工廠
const gemini = require('./gemini');
const openai = require('./openai');
const anthropic = require('./anthropic');
const { ProviderError } = require('./base');

const PROVIDERS = {
  gemini,
  openai,
  'openai-compatible': openai,
  anthropic,
};

// suggestedModels：讀不到供應商即時清單時才使用
const PROVIDER_META = {
  gemini: { label: 'Google Gemini', defaultSecret: 'SALES_BOT_GEMINI_KEY', suggestedModels: ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'] },
  openai: { label: 'OpenAI', defaultSecret: 'OPENAI_API_KEY', suggestedModels: ['gpt-5.5', 'gpt-5.4', 'gpt-5.4-mini'] },
  anthropic: { label: 'Anthropic Claude', defaultSecret: 'ANTHROPIC_API_KEY', suggestedModels: ['claude-sonnet-5-6', 'claude-opus-5-6', 'claude-haiku-5-5'] },
  'openai-compatible': { label: 'OpenAI 相容端點（自架／代理）', defaultSecret: 'OPENAI_COMPAT_API_KEY', suggestedModels: [] },
};

function getProvider(name) {
  const p = PROVIDERS[name];
  if (!p) throw new ProviderError(`不支援的供應商：${name}`, { code: 'config' });
  return p;
}

module.exports = { getProvider, PROVIDER_META, ProviderError };
