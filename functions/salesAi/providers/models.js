// 向各供應商查詢可用的對話模型（銷控 AI、全站 AI 助理、LINE AI 助理共用）
const axios = require('axios');

// 文字對話用不到的模型（嵌入、語音、影像生成等）
const NON_CHAT = /embed|tts|whisper|transcribe|realtime|audio|dall-e|image|imagen|veo|moderation|aqa|search|instruct|babbage|davinci|computer-use|robotics|-live/i;

function apiError(e) {
  const d = e?.response?.data;
  return d?.error?.message || d?.message || e.message;
}

// GPT-6 起使用工具必須走 Responses API，openai.js 走的是 Chat Completions，選了會在查資料時失敗
const NEEDS_RESPONSES_API = /^gpt-([6-9]|\d{2,})/;

/** 向供應商查詢這把金鑰可用的模型（新到舊） */
async function listModels({ provider, apiKey, baseUrl }) {
  try {
    if (provider === 'anthropic') {
      const r = await axios.get('https://api.anthropic.com/v1/models', { headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }, params: { limit: 100 }, timeout: 15000 });
      return (r.data?.data || []).map(m => ({ id: m.id, label: m.display_name || m.id }));
    }
    if (provider === 'gemini') {
      const r = await axios.get('https://generativelanguage.googleapis.com/v1beta/models', { params: { key: apiKey, pageSize: 1000 }, timeout: 15000 });
      return (r.data?.models || [])
        .filter(m => (m.supportedGenerationMethods || []).includes('generateContent'))
        .map(m => ({ id: String(m.name || '').replace(/^models\//, ''), label: m.displayName || '' }))
        .filter(m => /gemini/.test(m.id) && !NON_CHAT.test(m.id))
        .sort((a, b) => b.id.localeCompare(a.id, 'en', { numeric: true }));
    }
    const base = String(baseUrl || '').trim().replace(/\/+$/, '') || 'https://api.openai.com/v1';
    const r = await axios.get(`${base}/models`, { headers: { Authorization: `Bearer ${apiKey || 'none'}` }, timeout: 15000 });
    return (r.data?.data || [])
      .filter(m => provider !== 'openai' || (/^(gpt-|o\d|chatgpt-)/.test(m.id) && !NON_CHAT.test(m.id) && !NEEDS_RESPONSES_API.test(m.id)))
      .sort((a, b) => (b.created || 0) - (a.created || 0) || String(b.id).localeCompare(String(a.id)))
      .map(m => ({ id: m.id, label: m.id }));
  } catch (e) {
    throw new Error(apiError(e));
  }
}

module.exports = { listModels };
