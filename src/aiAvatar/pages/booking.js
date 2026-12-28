// AI 助理：驗屋預約的頁面路由（代號與後端 domains/booking 的 pages 一致）
export default {
  'booking.calendar': ({ projectId }) => ({ name: 'InternalInspectionCalendar', params: { projectId } }),
  'booking.rules': ({ projectId }) => ({ name: 'BookingRuleManager', params: { projectId } }),
  'booking.guide': () => ({ name: 'BookingGuide' }),
  'booking.test': () => ({ name: 'BookingTest' }),
};
