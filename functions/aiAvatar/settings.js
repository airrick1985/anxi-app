// AI 分身設定：systemSettings/aiAssistant 的 avatar 區塊（模型與金鑰沿用同一份設定）
const { getGlobalSettings } = require('../salesAi/settings');

const DEFAULTS = {
  profileId: null,          // 專用模型；null＝沿用建案或全域預設
  style: '',
  extraRules: '',
  batchThreshold: 2,        // 幾筆以上視為批次，需輸入登入密碼
  maxRounds: 14,
  disabledTools: [],
  disabledOperations: [],
  legacySalesAi: true,      // 沒有「AI 分身」權限的人是否仍可使用舊的銷控 AI 助理
  quickPrompts: [
    { label: '今日重點', text: '整理今天各建案的重點：銷控異動、今天的預約、到期未收的款項' },
    { label: '本月成交', text: '各建案本月成交幾戶、金額多少？用圖表比較' },
    { label: '待處理事項', text: '目前有哪些需要我處理的事項？' },
  ],
};

const mergeSettings = raw => ({ ...DEFAULTS, ...(raw && typeof raw === 'object' ? raw : {}) });

async function getAvatarSettings(db, options) {
  const global = await getGlobalSettings(db, options);
  return { global, settings: mergeSettings(global.avatar) };
}

module.exports = { DEFAULTS, mergeSettings, getAvatarSettings };
