// AI 助理：簽約客戶與訊息的頁面路由（代號與後端 domains/customer 的 pages 一致）
const pick = object => Object.fromEntries(Object.entries(object).filter(([, v]) => v));

export default {
  customer_activity: ({ projectId }) => ({ name: 'SalesControlSystem', params: { projectName: projectId }, query: { activity: '1' } }),
  customer_care: ({ projectId, params = {} }) => ({ name: 'CustomerCare', params: { projectId }, query: pick({ tab: params.tab, unit: params.unit, thread: params.thread }) }),
  line_ai: ({ params = {} }) => ({ name: 'LineAiWorkspace', query: pick({ c: params.conversationId }) }),
  message_center: () => ({ name: 'MessageCenter' }),
  message_detail: ({ params = {} }) => (params.statusId ? { name: 'MessageDetail', params: { statusId: params.statusId } } : { name: 'MessageCenter' }),
  send_message: () => ({ name: 'SendMessage' }),
  user_profile: () => ({ name: 'UserProfile' }),
  customer_query: ({ projectId }) => ({ name: 'CustomerQuery', params: { projectId } }),
  customer_data_sheet: () => ({ name: 'CustomerDataSheetLogin' }),
};
