// AI 分身：後台管理的頁面路由（代號與後端 domains/admin 的 pages 一致）
const to = name => () => ({ name });

export default {
  admin_users: to('UserManagement'),
  admin_subscriptions: to('SubscriptionManagement'),
  admin_subscription_report: to('SubscriptionUsageReport'),
  admin_subscription_status: to('SubscriptionStatus'),
  admin_sms: to('SmsReportMonitor'),
  admin_tools: to('AdminToolsCenter'),
  admin_trial_leads: to('TrialLeadsManager'),
  admin_prospects: to('ProspectManager'),
  admin_backups: to('BackupManagement'),
  admin_line_ai: to('LineAiAdmin'),
};
