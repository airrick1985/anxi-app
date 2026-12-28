// AI 分身：客資與賞屋的頁面路由（代號與後端 domains/leads 的 pages 一致）
export default {
  leads_customers: ({ projectId, params }) => ({ name: 'CustomerManagementSystem', params: { projectId }, query: params.customerId ? { openLog: params.customerId } : {} }),
  leads_distribution: ({ projectId }) => ({ name: 'LeadDistribution', params: { projectId } }),
  leads_reservations: ({ projectId, params }) => ({ name: 'ViewingReservationCalendar', params: { projectId }, query: params.reservationId ? { reservationId: params.reservationId } : {} }),
  leads_my_reservations: () => ({ name: 'MyViewingReservations' }),
  leads_arbitration: ({ projectId, params }) => (params.customerId
    ? { name: 'VipGuestArbitration', params: { projectId, docId: params.customerId } }
    : { name: 'CustomerManagementSystem', params: { projectId } }),
  leads_forms: ({ projectId }) => ({ name: 'SalesSettings', params: { projectId } }),
};
