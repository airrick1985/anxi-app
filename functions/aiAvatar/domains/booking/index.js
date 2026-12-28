// AI 助理：驗屋預約（格式見 ../../registry.js）
// 權限同頁面：時間表「修改」「檢視」可看；批次及系統管理與所有修改只限「修改」
const { VIEW, EDIT } = require('./common');
const tools = require('./tools');
const operations = require('./operations');

module.exports = {
  id: 'booking',
  label: '驗屋預約',
  help: 'booking.md',
  tools,
  operations,
  pages: [
    { id: 'booking.calendar', label: '驗屋預約時間表', requires: VIEW },
    { id: 'booking.rules', label: '批次及系統管理', requires: EDIT },
    { id: 'booking.guide', label: '預約系統使用說明', requires: VIEW, projectScoped: false },
    { id: 'booking.test', label: '預約頁功能測試', requires: { roles: ['超級管理員'] }, projectScoped: false },
  ],
};
