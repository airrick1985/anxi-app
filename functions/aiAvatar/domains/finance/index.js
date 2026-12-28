// AI 分身：請佣與繳款（格式見 ../../registry.js）
const { SALES, DUE, COMMISSION } = require('./common');

const ADMINS = { roles: ['超級管理員', '系統管理員'] };

module.exports = {
  id: 'finance', label: '請佣與繳款', help: 'finance.md',
  tools: [...require('./payments').tools, ...require('./settings').tools, ...require('./commission').tools],
  operations: require('./operations').operations,
  pages: [
    { id: 'finance.commission', label: '請佣獎金', requires: COMMISSION, params: { tab: 'workbench 請佣編輯、bonus 獎金編輯、periods 歷期總覽、stats 累計統計、export 匯出中心、settings 設定、import 歷史匯入' } },
    { id: 'finance.commission_templates', label: '請佣版型範本管理', requires: ADMINS, projectScoped: false },
    { id: 'finance.payment_due', label: '繳款到期清單', requires: DUE },
    { id: 'finance.sales_settings', label: '銷控設定', requires: SALES, params: { tab: 'settings 建案設定、parameters 狀態參數、personnel 銷售人員、paymentTerms 付款條件、paymentReminder 繳款提醒、contractDoc 合約製作設定、images 戶別圖片、svgs 銷控圖、customForms 自訂表單、officialLine 官方 LINE、realPriceReport 實價登錄、sheetSync 試算表同步、aiAssistant AI 助理、aiKnowledge AI 知識庫' } },
    { id: 'finance.contract_doc_templates', label: '合約製作範本管理', requires: { ...SALES, ...ADMINS }, projectScoped: false },
  ],
};
