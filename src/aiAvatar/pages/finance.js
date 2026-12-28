// AI 助理：請佣與繳款的頁面路由（代號與後端 domains/finance 的 pages 一致）
const withTab = (to, params) => (params?.tab ? { ...to, query: { tab: params.tab } } : to);

export default {
  'finance.commission': ({ projectId, params }) => withTab({ name: 'CommissionBonus', params: { projectId } }, params),
  'finance.commission_templates': () => ({ name: 'CommissionTemplateManager' }),
  'finance.payment_due': ({ projectId }) => ({ name: 'PaymentDueList', params: { projectId } }),
  'finance.sales_settings': ({ projectId, params }) => withTab({ name: 'SalesSettings', params: { projectId } }, params),
  'finance.contract_doc_templates': () => ({ name: 'ContractDocTemplateManager' }),
};
