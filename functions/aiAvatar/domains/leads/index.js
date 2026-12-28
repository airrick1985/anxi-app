// AI 助理：客資與賞屋（格式見 ../../registry.js）
const customers = require('./customers');
const lists = require('./lists');
const operations = require('./operations');
const { REQUIRES, REQUIRES_COUNTER } = require('./common');

const pages = [
  { id: 'leads_customers', label: '客資系統', requires: REQUIRES, params: { customerId: '客戶編號（開啟洽談紀錄）' } },
  { id: 'leads_distribution', label: '聯絡名單', requires: REQUIRES },
  { id: 'leads_reservations', label: '賞屋預約', requires: REQUIRES, params: { reservationId: '預約編號' } },
  { id: 'leads_my_reservations', label: '我的賞屋預約', projectScoped: false, requires: { systems: ['客資系統-銷售'] } },
  { id: 'leads_arbitration', label: '客資歸屬裁決', requires: REQUIRES_COUNTER, params: { customerId: '客戶編號' } },
  { id: 'leads_forms', label: '客戶資料表單', requires: { systems: ['銷控系統'] } },
];

module.exports = { id: 'leads', label: '客資與賞屋', tools: [...lists.tools, ...customers.tools], operations, pages };
