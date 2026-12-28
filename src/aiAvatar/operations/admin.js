// AI 分身：後台管理的預覽與儲存（格式見 ../registry.js）
import users from './admin/users.js';
import system from './admin/system.js';
import subscriptions from './admin/subscriptions.js';
import backups from './admin/backups.js';
import outreach from './admin/outreach.js';
import lineAi from './admin/lineAi.js';

export default { ...users, ...system, ...subscriptions, ...backups, ...outreach, ...lineAi };
