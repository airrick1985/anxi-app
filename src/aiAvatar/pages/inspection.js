// AI 分身：驗屋與交屋的頁面路由（代號與後端 domains/inspection 的 pages 一致）
const households = (projectId, sheet) => ({ name: 'HouseholdGrid', params: { projectId }, ...(sheet ? { query: { sheet } } : {}) });

export default {
  inspection_households: ({ projectId }) => households(projectId),
  inspection_handover: ({ projectId }) => households(projectId, 'handover'),
  inspection_settlement: ({ projectId, params }) => households(projectId, ['area', 'loan', 'tax', 'statement'].includes(params.sheet) ? params.sheet : 'area'),
  inspection_console: ({ projectId }) => ({ name: 'InspectionConsole', params: { projectId } }),
  inspection_reports: ({ projectId }) => ({ name: 'InternalReportFolderManager', params: { projectId } }),
  inspection_settings: ({ projectId }) => ({ name: 'BookingRuleManager', params: { projectId } }),
  inspection_report_upload: ({ projectId }) => ({ name: 'SpecialReportUpload', params: { projectId } }),
};
