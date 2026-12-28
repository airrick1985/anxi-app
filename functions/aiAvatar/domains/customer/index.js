// AI 助理：簽約客戶與訊息（格式見 ../../registry.js）
const R = require('./requires');

const page = (id, label, requires, extra = {}) => ({ id, label, requires, ...extra });
const global = { projectScoped: false };

module.exports = {
  id: 'customer',
  label: '簽約客戶與訊息',
  help: 'customer.md',
  tools: require('./tools'),
  operations: require('./operations'),
  pages: [
    page('customer_care', '簽約客戶管理', R.CARE, { params: { tab: '分頁 overview／inbox／payments／notices／tasks／logs', unit: '戶別', thread: '對話ID' } }),
    page('customer_activity', '活動訊息（含自建頁面設計）', R.ACTIVITY_VIEW),
    page('line_ai', 'LINE AI 助理', R.LINE_AI, { ...global, params: { conversationId: '對話ID' } }),
    page('message_center', '訊息中心', R.LOGIN, global),
    page('message_detail', '訊息內容', R.LOGIN, { ...global, params: { statusId: '訊息ID' } }),
    page('send_message', '發送訊息', R.SEND_MESSAGE),
    page('user_profile', '個人資料', R.LOGIN, global),
    page('customer_query', '客戶查詢', R.GUEST),
    page('customer_data_sheet', '客戶資料表', R.GUEST),
  ],
};
