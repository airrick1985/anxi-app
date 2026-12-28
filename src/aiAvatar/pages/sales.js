// AI 助理：銷控與報價的頁面路由（代號與後端 domains/sales 的 pages 一致）
const control = ({ projectId }, query) => ({ name: 'SalesControlSystem', params: { projectName: projectId }, ...(query ? { query } : {}) });

export default {
  sales_control: ({ projectId, params }) => control({ projectId }, params?.unitId ? { unit: params.unitId } : null),
  sales_parking: ({ projectId, params }) => control({ projectId }, { parking: params?.tab === 'settings' ? 'settings' : 'list', ...(params?.spot ? { spot: params.spot } : {}) }),
  sales_drawings: ({ projectId }) => ({ name: 'SalesDrawingList', params: { projectId } }),
  quote_system: ({ projectId }) => ({ name: 'QuoteFunctionSelect', params: { projectName: projectId } }),
  quote_settings: ({ projectId }) => ({ name: 'QuoteSettings', params: { projectName: projectId } }),
  quote_records: () => ({ name: 'SubscriptionManagement', query: { tab: 'quotes' } }),
};
