import userProfileIcon from '@/assets/icons/glass/home/user-profile.svg';
import backupManagementIcon from '@/assets/icons/glass/home/backup-management.svg';
import subscriptionManagementIcon from '@/assets/icons/glass/home/subscription-management.svg';
import userManagementIcon from '@/assets/icons/glass/home/user-management.svg';
import subscriptionStatusIcon from '@/assets/icons/glass/home/subscription-status.svg';
import messageCenterIcon from '@/assets/icons/glass/home/message-center.svg';
import sendMessageIcon from '@/assets/icons/glass/home/send-message.svg';
import inspectionSystemIcon from '@/assets/icons/glass/home/inspection-system.svg';
import quoteSystemIcon from '@/assets/icons/glass/home/quote-system.svg';
import salesSystemIcon from '@/assets/icons/glass/home/sales-system.svg';
import customerSystemIcon from '@/assets/icons/glass/home/customer-system.svg';
import designChangeSystemIcon from '@/assets/icons/glass/home/design-change-system.svg';
import inspectionTimetableIcon from '@/assets/icons/glass/home/inspection-timetable.svg';
import inspectionReportManagerIcon from '@/assets/icons/glass/home/inspection-report-manager.svg';
import viewingReservationIcon from '@/assets/icons/glass/home/viewing-reservation.svg';
import myViewingReservationIcon from '@/assets/icons/glass/home/my-viewing-reservation.svg';
import smsMonitorIcon from '@/assets/icons/glass/home/sms-monitor.svg';
import adminToolsCenterIcon from '@/assets/icons/glass/home/admin-tools-center.svg';
import trialLeadsIcon from '@/assets/icons/glass/home/trial-leads.svg';
import aiAssistantAdminIcon from '@/assets/icons/glass/home/ai-assistant-admin.svg';
import customerCareIcon from '@/assets/icons/glass/home/customer-care.svg';
import lineAiIcon from '@/assets/icons/glass/home/line-ai.svg';
import lineAiAdminIcon from '@/assets/icons/glass/home/line-ai-admin.svg';
import prospectingIcon from '@/assets/icons/glass/home/prospecting.svg';
import bookingTestIcon from '@/assets/icons/glass/home/booking-test.svg';

export const homeFeatures = [

 { 
    id: 'userProfile', 
    text: '個人資料', 
    icon: userProfileIcon,
    permissionType: 'loggedIn', // 權限類型：只要登入就可見
    nav: { name: 'UserProfile' } // 導航目標：UserProfile 頁面
  },
   { 
    id: 'backupManagement', 
    text: '資料庫管理', 
    icon: backupManagementIcon,
    permissionType: 'system', 
    permissionArgs: ['超級管理員'], // 權限檢查，只檢查 roles 是否包含 '超級管理員'
    nav: { name: 'BackupManagement' } 
  },
  { id: 'subscriptionManagement', text: '訂閱管理', icon: subscriptionManagementIcon, permissionType: 'system', permissionArgs: ['系統管理員', '超級管理員'], nav: { name: 'SubscriptionManagement' } },
  { id: 'UserManagement', text: '人員管理', icon: userManagementIcon, permissionType: 'system', permissionArgs: ['人員管理'], nav: { name: 'UserManagement' } },
  { id: 'subscriptionStatus', text: '訂閱查詢', icon: subscriptionStatusIcon, permissionType: 'system', permissionArgs: ['訂閱查詢'], nav: { name: 'SubscriptionStatus' } },
  { id: 'messageCenter', text: '訊息中心', icon: messageCenterIcon, permissionType: 'loggedIn', nav: { name: 'MessageCenter' } },
  { id: 'sendMessage', text: '發送訊息', icon: sendMessageIcon, permissionType: 'getter', permissionArgs: ['canSendMessage'], nav: { name: 'SendMessage' } },
  { id: 'inspectionSystem', text: '驗屋系統', icon: inspectionSystemIcon, permissionType: 'system', permissionArgs: ['驗屋系統'],  nav: { name: 'InspectionConsole' } },
  { id: 'quoteSystem', text: '報價系統', icon: quoteSystemIcon, permissionType: 'system', permissionArgs: ['報價系統'], nav: { name: 'QuoteSystemEntry', query: { viewMode: 'quote' } } },
  { id: 'salesSystem', text: '銷控系統', icon: salesSystemIcon, permissionType: 'system', permissionArgs: ['銷控系統'], nav: { name: 'SalesControlSystemEntry', query: { viewMode: 'sales' } } },
  



  // ✓ START: 新增「客資系統」按鈕
  { 
    id: 'customerSystem', 
    text: '客資系統', 
    icon: customerSystemIcon,
    permissionType: 'anySystem', // 使用 'anySystem'
    permissionArgs: ['客資系統-櫃台', '客資系統-銷售'], // 檢查這兩個權限
    nav: { name: 'CustomerSystemEntry' } // 導向新的路由入口
  },
  // ✓ END: 新增按鈕

  { id: 'designChangeSystem', text: '客變系統', icon: designChangeSystemIcon, permissionType: 'system', permissionArgs: ['客變系統'], nav: null },
  { id: 'inspectionTimetable', text: '驗屋預約', icon: inspectionTimetableIcon, permissionType: 'anySystem', permissionArgs:  ['驗屋預約管理-修改', '驗屋預約管理-檢視'], nav: { name: 'ProjectSelector' }
  },

  // 驗屋報告管理：獨立權限、獨立入口
  {
    id: 'inspectionReportManager',
    text: '驗屋報告',
    icon: inspectionReportManagerIcon,
    permissionType: 'system',
    permissionArgs: ['驗屋報告管理'],
    nav: { name: 'InspectionReportManager' }
  },
   { 
    id: 'ViewingReservation', 
    text: '賞屋預約', 
    icon: viewingReservationIcon,
    permissionType: 'anySystem', // 使用 'anySystem'
    permissionArgs: ['客資系統-櫃台', '客資系統-銷售'], // 檢查這兩個權限
    nav: { name: 'ViewingReservationCalendarEntry' } // 導向新的路由入口（有銷售權限者由路由轉往「我的賞屋預約」）
  },
  {
    id: 'myViewingReservation',
    text: '我的賞屋',
    icon: myViewingReservationIcon,
    permissionType: 'anySystem',
    permissionArgs: ['客資系統-銷售'],
    nav: { name: 'MyViewingReservations' }, // 彙整所有建案中指定銷售為自己的預約
    newForDays: 14 // 新功能高亮：每人首次看到起 14 天，點過即取消
  },

  {
    id: 'smsMonitor',
    text: '簡訊監控',
    icon: smsMonitorIcon,
    permissionType: 'system',
    permissionArgs: ['系統管理員','超級管理員'], // 依照您的 Home.vue 邏輯，會檢查角色是否包含此權限
    nav: { name: 'SmsReportMonitor' } // 導向您在 router/index.js 定義的名稱
  },

  // ✅ 新增：管理員工具中心
  {
    id: 'adminToolsCenter',
    text: '管理員工具',
    icon: adminToolsCenterIcon,
    permissionType: 'system',
    permissionArgs: ['系統管理員', '超級管理員'],
    nav: { name: 'AdminToolsCenter' }
  },

  // ✅ 試用留資管理（僅超級管理員；docs/SPEC_LandingTrialLeadsOnboarding.md §5）
  {
    id: 'trialLeads',
    text: '試用留資',
    icon: trialLeadsIcon,
    permissionType: 'system',
    permissionArgs: ['超級管理員'],
    nav: { name: 'TrialLeadsManager' }
  },

  // ✅ AI 助理管理（僅超級管理員；docs/銷控AI智能助理-spec.md §12）
  {
    id: 'aiAssistantAdmin',
    text: 'AI 助理管理',
    icon: aiAssistantAdminIcon,
    permissionType: 'system',
    permissionArgs: ['超級管理員'],
    nav: { name: 'AiAssistantAdmin' }
  },

  // ✅ 簽約客戶管理（簽約後客服）；與銷售階段的客資系統分開，需「簽約客戶管理」權限
  {
    id: 'customerCare',
    text: '簽約客戶管理',
    icon: customerCareIcon,
    permissionType: 'getter',
    permissionArgs: ['canUseCustomerCare'],
    nav: { name: 'CustomerCare' }
  },

  // ✅ LINE AI 助理：需「LINE AI 助理」權限（超級管理員免勾）；可看的對話由後端依群組成員／負責業務決定
  {
    id: 'lineAi',
    text: 'LINE AI 助理',
    icon: lineAiIcon,
    permissionType: 'getter',
    permissionArgs: ['canUseLineAi'],
    nav: { name: 'LineAiWorkspace' }
  },

  // ✅ LINE AI 助理管理（僅超級管理員）
  {
    id: 'lineAiAdmin',
    text: 'LINE AI 管理',
    icon: lineAiAdminIcon,
    permissionType: 'system',
    permissionArgs: ['超級管理員'],
    nav: { name: 'LineAiAdmin' }
  },

  // ✅ 客戶開發（僅超級管理員；docs/SPEC_CustomerProspecting.md §3.1）
  {
    id: 'prospecting',
    text: '客戶開發',
    icon: prospectingIcon,
    permissionType: 'system',
    permissionArgs: ['超級管理員'],
    nav: { name: 'ProspectManager' }
  },

  // 預約頁功能測試（僅超級管理員）
  {
    id: 'bookingTest',
    text: '預約頁測試',
    icon: bookingTestIcon,
    permissionType: 'system',
    permissionArgs: ['超級管理員'],
    nav: { name: 'BookingTest' }
  },
];

// ✅ 試用帳號隱藏的管理類功能（docs/SPEC_LandingTrialLeadsOnboarding.md §3.7）
const HIDE_FOR_TRIAL = new Set([
  'backupManagement', 'subscriptionManagement', 'UserManagement', 'subscriptionStatus',
  'sendMessage', 'smsMonitor', 'adminToolsCenter', 'bookingTest', 'trialLeads', 'prospecting',
  'lineAi', 'lineAiAdmin', 'customerCare',
]);

// Home 與全站選單共用權限規則，功能入口本身仍由路由守衛驗證。
export function getAvailableHomeFeatures(userStore) {
  if (!userStore.user) return [];
  return homeFeatures.filter(button => {
    if (userStore.isTrialUser && HIDE_FOR_TRIAL.has(button.id)) return false;
    switch (button.permissionType) {
      case 'project':
        return userStore.hasProjectPermission(...button.permissionArgs);
      case 'anySystem':
        return userStore.hasAnyPermission(button.permissionArgs);
      case 'system': {
        const roles = button.permissionArgs.filter(arg => ['超級管理員', '系統管理員'].includes(arg));
        return roles.length
          ? roles.some(role => userStore.currentUserRoles.includes(role))
          : userStore.hasPermission(button.permissionArgs[0]);
      }
      case 'getter':
        return !!userStore[button.permissionArgs[0]];
      case 'loggedIn':
        return true;
      default:
        return false;
    }
  });
}
