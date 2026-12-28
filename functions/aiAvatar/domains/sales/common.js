// 銷控領域共用：權限需求、狀態判斷、金額與日期格式
const D = require('../../../salesAi/data');

const CONTROL = { systems: ['銷控系統'] };
const QUOTE_OR_CONTROL = { systems: ['報價系統', '銷控系統'] };
const SUPER = { roles: ['超級管理員'] };
// 報價單設定頁：路由要「報價系統」，功能選單只給有「銷控系統」的人
const QUOTE_SETTINGS = { systems: ['銷控系統'], check: (access, projectId) => (projectId ? access.hasSystem(projectId, '報價系統') : access.hasAnySystem('報價系統')) };

// salesAi 的 handler／驗證器用能力集合判斷；AI 分身以本人權限為準，能進到這裡就是有銷控系統權限
const salesCaps = () => new Set(['sales.read', 'sales.write', 'sales.cancel']);

const wan = v => (v === null ? null : Math.round(v * 100) / 100);
const unitPrice = (total, ping) => (total && ping ? wan(total / ping) : null);
const byId = key => (a, b) => String(a[key]).localeCompare(String(b[key]), 'zh-Hant', { numeric: true });
const includes = (a, b) => String(a || '').toUpperCase().includes(String(b || '').toUpperCase());
const floorNo = v => Number(String(v || '').replace(/\D/g, '')) || 0;
const isDeal = (status, overrides) => ['signed', 'booked'].includes(D.classifyCommitment(status, overrides));

module.exports = { D, CONTROL, QUOTE_OR_CONTROL, QUOTE_SETTINGS, SUPER, salesCaps, wan, unitPrice, byId, includes, floorNo, isDeal };
