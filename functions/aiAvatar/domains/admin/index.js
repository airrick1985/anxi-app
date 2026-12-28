// AI 分身：後台管理（格式見 ../../registry.js）
const { tools } = require('./tools');
const operations = require('./operations');
const { MANAGE } = require('./scope');
const { SUPER_ADMIN, SYSTEM_ADMIN } = require('../../access');

const page = (id, label, requires) => ({ id, label, requires, projectScoped: false });
const SUPER = { roles: [SUPER_ADMIN] };
const GOD = { roles: [SUPER_ADMIN, SYSTEM_ADMIN] };

module.exports = {
  id: 'admin', label: '後台管理', tools, operations,
  pages: [
    page('admin_users', '人員管理', { systems: [MANAGE] }),
    page('admin_subscriptions', '訂閱管理', GOD),
    page('admin_subscription_report', '訂閱使用狀況報表', GOD),
    page('admin_subscription_status', '訂閱查詢', { systems: ['訂閱查詢'] }),
    page('admin_sms', '簡訊監控', GOD),
    page('admin_tools', '管理員工具', GOD),
    page('admin_trial_leads', '試用留資管理', SUPER),
    page('admin_prospects', '客戶開發', SUPER),
    page('admin_backups', '資料庫管理', SUPER),
    page('admin_line_ai', 'LINE AI 管理', { ...SUPER, systems: ['LINE AI 助理'] }),
  ],
};
