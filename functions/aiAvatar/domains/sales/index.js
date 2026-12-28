// AI 助理：銷控與報價（格式見 ../../registry.js）
const { tools } = require('./queries');
const { operations } = require('./operations');
const { CONTROL, SUPER } = require('./common');

const pages = [
  { id: 'sales_control', label: '銷控系統', requires: CONTROL, params: { unitId: '要直接開啟的戶別' } },
  { id: 'sales_parking', label: '車位銷控', requires: CONTROL, params: { tab: 'list＝車位清單、settings＝圖面設定', spot: '車位編號' } },
  { id: 'sales_drawings', label: '銷售圖面', requires: CONTROL },
  { id: 'quote_system', label: '報價系統', requires: { systems: ['報價系統'] } },
  { id: 'quote_settings', label: '報價單設定', requires: { systems: ['報價系統'] } },
  { id: 'quote_records', label: '訂閱與報價單紀錄', requires: SUPER, projectScoped: false },
];

module.exports = { id: 'sales', label: '銷控與報價', tools, operations, pages, help: 'sales.md' };
