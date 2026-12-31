import { createRouter, createWebHashHistory } from 'vue-router';
import { useUserStore } from '@/store/user';
import { useProjectStore } from '@/store/projectStore';
import { useQuoteStore } from '@/store/quoteStore';
import { isChunkLoadError, recoverFromChunkError } from '@/utils/chunkReload';
import { prefersMyViewingReservations } from '@/utils/viewingReservationAccess';



import { DefaultLayout, PublicLayout } from '@/layouts';

// --- 保持您原有的延遲載入 View 元件 ---
const InspectionManagement = () => import('@/views/InspectionManagement.vue');
const InspectionConsole = () => import('@/views/public/InspectionConsole.vue');
const ProjectSelector = () => import('@/views/ProjectSelector.vue');
const ViewingReservationCalendar = () => import('@/views/ViewingReservationCalendar.vue');
const MessageCenter = () => import('@/views/MessageCenter.vue');
const SendMessage = () => import('@/views/SendMessage.vue');
const MessageDetail = () => import('@/views/MessageDetail.vue');
const UserManagement = () => import('@/views/UserManagement.vue');
const SubscriptionManagement = () => import('@/views/SubscriptionManagement.vue');
const SubscriptionStatus = () => import('@/views/SubscriptionStatus.vue');
const SubscriptionUsageReport = () => import('@/views/SubscriptionUsageReport.vue');
const BookingRuleManager = () => import('@/views/BookingRuleManager.vue');
const InspectionCalendar = () => import('@/views/public/InspectionCalendar.vue');
const InspectionAdmin = () => import('@/views/admin/InspectionAdmin.vue');
const SmsReportMonitor = () => import('@/views/SmsReportMonitor.vue');
// ✅ 新增：管理員工具中心
const AdminToolsCenter = () => import('@/views/AdminToolsCenter.vue');

const routes = [
  {
    path: '/',
    name: 'LandingPage',
    component: () => import('@/views/LandingPage.vue'),
    meta: {
      requiresAuth: false, // 公開頁面
      layout: PublicLayout, // 使用公開 Layout
      title: 'ANXI 安熙智慧 - 首頁'
    }
  },

  { path: '/login', name: 'Login', component: () => import('@/views/Login.vue') }, // ✅

  // ✅ 開始試用（留資 → 自動以試用帳號登入；docs/SPEC_LandingTrialLeadsOnboarding.md §3）
  {
    path: '/trial',
    name: 'TrialSignup',
    component: () => import('@/views/TrialSignup.vue'),
    meta: {
      requiresAuth: false,
      layout: PublicLayout,
      title: 'ANXI 安熙智慧 - 開始試用'
    }
  },

  // 產品簡報（公開，業務對外介紹用；:slide 為頁面 id，例如 /deck/ai 直接開到 AI 助理頁）
  {
    path: '/deck/:slide?',
    name: 'ProductDeck',
    component: () => import('@/views/ProductDeck.vue'),
    meta: {
      requiresAuth: false,
      layout: PublicLayout,
      title: 'ANXI 安熙智慧 - 產品簡報'
    }
  },

  // 產品介紹（公開，完整功能型錄；:section 為章節 id，例如 /product/commission 直接定位到請佣獎金）
  {
    path: '/product/:section?',
    name: 'ProductPage',
    component: () => import('@/views/ProductPage.vue'),
    meta: {
      requiresAuth: false,
      layout: PublicLayout,
      title: 'ANXI 安熙智慧 - 產品介紹'
    }
  },

  // ✅ 試用留資管理（超級管理員；docs/SPEC_LandingTrialLeadsOnboarding.md §5）
  {
    path: '/admin/trial-leads',
    name: 'TrialLeadsManager',
    component: () => import('@/views/admin/TrialLeadsManager.vue'),
    meta: {
      requiresAuth: true,
      requiredRoles: ['超級管理員'],
      layout: DefaultLayout,
      title: '試用留資管理'
    }
  },
  // ✅ AI 助理管理（超級管理員；docs/銷控AI智能助理-spec.md §12）
  {
    path: '/admin/ai-assistant',
    name: 'AiAssistantAdmin',
    component: () => import('@/views/admin/AiAssistantAdmin.vue'),
    meta: {
      requiresAuth: true,
      requiredRoles: ['超級管理員'],
      layout: DefaultLayout,
      title: 'AI 助理管理'
    }
  },
  // ✅ LINE AI 助理：工作台（網頁）、LINE 內入口（LIFF 驗證）、超級管理員後台
  {
    path: '/line-ai',
    name: 'LineAiWorkspace',
    component: () => import('@/views/LineAiWorkspace.vue'),
    meta: {
      requiresAuth: true,
      requiredRoles: ['超級管理員'],
      requiredRolesOrSystem: 'LINE AI 助理', // 具任一建案「LINE AI 助理」權限者亦可進入
      layout: DefaultLayout,
      title: 'LINE AI 助理'
    }
  },
  {
    path: '/line-ai-entry',
    name: 'LineAiEntry',
    component: () => import('@/views/LineAiEntry.vue'),
    meta: {
      requiresAuth: false, // 由頁面內 LIFF 驗證
      layout: PublicLayout,
      title: 'LINE AI 助理'
    }
  },
  {
    path: '/admin/line-ai',
    name: 'LineAiAdmin',
    component: () => import('@/views/admin/LineAiAdmin.vue'),
    meta: {
      requiresAuth: true,
      requiredRoles: ['超級管理員'],
      layout: DefaultLayout,
      title: 'LINE AI 助理管理'
    }
  },
  // ✅ 客戶開發（超級管理員；docs/SPEC_CustomerProspecting.md §3.2）
  {
    path: '/admin/prospects',
    name: 'ProspectManager',
    component: () => import('@/views/admin/ProspectManager.vue'),
    meta: {
      requiresAuth: true,
      requiredRoles: ['超級管理員'],
      layout: DefaultLayout,
      title: '客戶開發'
    }
  },
  { path: '/home', name: 'Home', component: () => import('@/views/Home.vue'), meta: { requiresAuth: true } }, // ✅


  {
    path: '/admin/inspection-admin',
    name: 'InspectionAdmin',
    component: InspectionAdmin,
    meta: {
      requiredSystem: '驗屋系統',
      requiredRoles: ['超級管理員', '系統管理員', '客服主管', '工務主管'],
      requiresAuth: true,
      layout: DefaultLayout // ✅
    }
  },


  {
    path: '/test',
    name: 'Test',
    component: () => import('@/views/PrintQuotation.vue'),
    meta: {
      title: 'TEST',
      layout: PublicLayout // ✅
    }
  },

  {
    path: '/profile',
    name: 'UserProfile',
    component: () => import('@/views/UserProfile.vue'),
    meta: {
      requiresAuth: true,
      layout: DefaultLayout // ✅
    }
  },
  {
    path: '/inspection-detail/:unitId',
    name: 'InspectionDetail',
    component: () => import('@/views/InspectionDetail.vue'), // ✅
    props: true,
    meta: { requiresAuth: true, layout: DefaultLayout } // ✅
  },
  {
    path: '/inspection-record-table/:unitId',
    name: 'InspectionRecordTable',
    component: () => import('@/components/InspectionRecordTable.vue'), // ✅
    props: true,
    meta: { requiresAuth: true, layout: DefaultLayout } // ✅
  },
  {
    // ✅ 3. 修改「銷控系統」入口
    path: '/sales-control-entry',
    name: 'SalesControlSystemEntry',
    component: ProjectSelector, // (保持延遲載入)
    meta: {
      requiresAuth: true,
      requiredSystem: '銷控系統',
      layout: DefaultLayout, // ✅
      targetRouteName: 'SalesControlSystem',
      paramKey: 'projectName'
    }
  },
  {
    // ✅ 4. 修改「報價系統」入口
    // 選建案後改導向「選擇功能」頁（QuoteFunctionSelect），由該頁分流到
    // 銷控表(需密碼) 或 列印報價(QuoteSettings)。checkInToSystem 仍在 ProjectSelector 觸發。
    path: '/quote-system-entry',
    name: 'QuoteSystemEntry',
    component: ProjectSelector, // (保持延遲載入)
    meta: {
      requiresAuth: true,
      requiredSystem: '報價系統',
      layout: DefaultLayout, // ✅
      targetRouteName: 'QuoteFunctionSelect',
      paramKey: 'projectName'
    }
  },
  {
    // ✅ 新增：報價系統「選擇功能」頁（銷控表 / 列印報價）
    path: '/quote-function-select/:projectName',
    name: 'QuoteFunctionSelect',
    component: () => import('@/views/QuoteFunctionSelect.vue'),
    props: true,
    meta: {
      requiresAuth: true,
      requiredSystem: '報價系統',
      layout: DefaultLayout, // ✅
      viewMode: 'quote',
      title: '選擇功能'
    }
  },


  {
    path: '/inspection-console/:projectId?', // ✓ 保持 '?'
    name: 'InspectionConsole',
    component: InspectionConsole, // (保持延遲載入)
    props: true,
    meta: {
      layout: PublicLayout, // ✅
      title: '驗屋紀錄'
    }
  },
  // ✓ END: 修改

  {
    path: '/sales-control/:projectName',
    name: 'SalesControlSystem',
    component: () => import('@/views/SalesControlSystem.vue'),
    props: true,
    meta: {
      requiresAuth: true,
      viewMode: 'sales',
      requiredSystem: '銷控系統',
      layout: DefaultLayout // ✅
    }
  },
  {
    path: '/quote-system/:projectName',
    name: 'QuoteSystem',
    component: () => import('@/views/SalesControlSystem.vue'),
    props: true,
    meta: {
      requiresAuth: true,
      viewMode: 'quote',
      requiredSystem: '報價系統',
      layout: DefaultLayout // ✅
    }
  },
  {
    path: '/quote-settings/:projectName',
    name: 'QuoteSettings',
    component: () => import('@/views/QuoteSettings.vue'),
    props: true,
    meta: {
      requiresAuth: true,
      requiredSystem: '報價系統',
    }
  },
  {
    path: '/payment-settings/:projectName/:unitId',
    name: 'PaymentSettings',
    component: () => import('@/views/PaymentSettings.vue'),
    props: true,
    meta: {
      requiresAuth: true,
      requiredSystem: '銷控系統',
      layout: DefaultLayout // ✅
    }
  },
  {
    path: '/sales-settings/:projectId',
    name: 'SalesSettings',
    component: () => import('@/views/SalesSettings.vue'),
    meta: {
      requiresAuth: true,
      requiredSystem: '銷控系統',
      title: '銷控設定'
    }
  },
  {
    // ✅ [新增] 請佣獎金系統（docs/請佣獎金系統-spec.md）
    path: '/commission-bonus/:projectId',
    name: 'CommissionBonus',
    component: () => import('@/views/CommissionBonus.vue'),
    meta: {
      requiresAuth: true,
      requiredSystem: '請佣獎金',
      layout: DefaultLayout,
      title: '請佣獎金'
    }
  },
  {
    // ✅ [新增] 請佣獎金 匯出版型全域範本管理（限超管/系管）
    path: '/commission-export-templates',
    name: 'CommissionTemplateManager',
    component: () => import('@/views/CommissionTemplateManager.vue'),
    meta: {
      requiresAuth: true,
      requiredRoles: ['超級管理員', '系統管理員'],
      layout: DefaultLayout,
      title: '請佣獎金版型範本管理'
    }
  },
  {
    path: '/quote-summary',
    name: 'QuoteSummary',
    component: () => import('@/views/QuoteSummary.vue'),
    meta: {
      requiresAuth: true,
      layout: DefaultLayout // ✅
    }
  },
  {
    path: '/messages',
    name: 'MessageCenter',
    component: MessageCenter, // (保持延遲載入)
    meta: { requiresAuth: true, layout: DefaultLayout } // ✅
  },
  {
    path: '/message/:statusId',
    name: 'MessageDetail',
    component: MessageDetail, // (保持延遲載入)
    props: true,
    meta: { requiresAuth: true, layout: DefaultLayout } // ✅
  },
  {
    path: '/send-message',
    name: 'SendMessage',
    component: SendMessage, // (保持延遲載入)
    meta: {
      requiresAuth: true,
      requiresPermission: 'canSendMessage',
      layout: DefaultLayout // ✅
    }
  },
  {
    path: '/user-management',
    name: 'UserManagement',
    component: UserManagement, // (保持延遲載入)
    meta: {
      requiresAuth: true,
      requiredSystem: '人員管理',
      layout: DefaultLayout // ✅
    }
  },
  {
    path: '/subscription-management',
    name: 'SubscriptionManagement',
    component: SubscriptionManagement, // (保持延遲載入)
    meta: {
      requiresAuth: true,
      requiredRoles: ['超級管理員', '系統管理員'],
      layout: DefaultLayout // ✅
    }
  },
  {
    path: '/subscription-management/usage-report',
    name: 'SubscriptionUsageReport',
    component: SubscriptionUsageReport, // (保持延遲載入)
    meta: {
      requiresAuth: true,
      requiredRoles: ['超級管理員', '系統管理員'],
      layout: DefaultLayout // ✅
    }
  },
  {
    path: '/subscription-status',
    name: 'SubscriptionStatus',
    component: SubscriptionStatus, // (保持延遲載入)
    meta: {
      requiresAuth: true,
      requiredSystem: '訂閱查詢',
      layout: DefaultLayout // ✅
    }
  },
  {
    path: '/booking/:projectId',
    name: 'PublicBookingPage',
    component: () => import('@/views/BookingPage.vue'),
    props: true,
    meta: {
      layout: PublicLayout // ✅
    }
  },
  {
    path: '/vip-form/:projectId',
    name: 'VipForm',
    component: () => import('@/views/VipForm.vue'), // ✓ 指向新檔案
    props: true,
    meta: {
      layout: PublicLayout, // ✓ 使用 PublicLayout
      title: '貴賓資料表'
    }
  },

  {
    path: '/vip-login', // 這是銷售人員的登入入口
    name: 'VipFormLogin',
    component: () => import('@/views/VipFormLogin.vue'),
    props: true,
    meta: {
      layout: PublicLayout, // ✓ 使用 PublicLayout
      title: '貴賓資料表選擇入口'
    }
  },

  {
    path: '/customer-form-share',
    name: 'CustomerFormShare',
    component: () => import('@/views/CustomerFormShare.vue'),
    meta: { requiresAuth: true, layout: DefaultLayout, title: '客戶資料表' }
  },
  {
    // ✓ 1. 新增「銷售人員登入」專用路徑 (沒有 props)
    path: '/customer-data-sheet',
    name: 'CustomerDataSheetLogin', // 登入頁
    component: () => import('@/views/CustomerDataSheet.vue'),
    props: false, // ✓ 確保 props 為 false
    meta: {
      layout: PublicLayout,
      title: '客戶資料表登入'
    }
  },
  {
    // ✓ 2. 修改「客戶 QR Code」專用路徑 (有 props)
    path: '/customer-data-sheet/:projectId/:docId?',
    name: 'CustomerDataSheetForm', // 表單頁
    component: () => import('@/views/CustomerDataSheet.vue'),
    props: true,
    meta: {
      layout: PublicLayout,
      title: '客戶資料表'
    }
  },
  // ✅ [新增] 客資查詢 - 入口 (負責 LIFF 驗證與分流)
  {
    path: '/customer-query-entry',
    name: 'CustomerQueryEntry',
    component: () => import('@/views/CustomerQueryEntry.vue'),
    meta: {
      layout: PublicLayout,
      title: '客資查詢系統入口',
      requiresAuth: false
    } // 頁面內部處理 LIFF 登入
  },

  // ✅ [新增] 客資查詢 - 主頁面 (需權限)
  {
    path: '/customer-query/:projectId',
    name: 'CustomerQuery',
    component: () => import('@/views/CustomerQuery.vue'),
    meta: {
      layout: PublicLayout,
      title: '客資查詢系統',
      requiresAuth: true,
      requiredAnySystem: ['客資系統-櫃台', '客資系統-銷售'] // 路由守衛會檢查
    }
  },


  {
    path: '/sign-auth/:token',
    name: 'AuthSigningPage',
    component: () => import('@/views/public/AuthSigningPage.vue'),
    props: true,
    meta: {
      layout: PublicLayout // ✅
    }
  },

  {
    path: '/line-binding',
    name: 'LineBindingPage',
    component: () => import('@/views/public/LineBinding.vue'),
    meta: {
      layout: PublicLayout // ✅
    }
  },

  // 帳號申請：由建案 LINE 帳號開啟；審核頁由 LINE 通知開啟（電腦版在「人員管理 → 申請」）
  {
    path: '/account-apply',
    name: 'AccountApply',
    component: () => import('@/views/public/AccountApply.vue'),
    meta: { layout: PublicLayout, title: '帳號申請' }
  },
  {
    path: '/account-review/:requestId?',
    name: 'AccountReview',
    component: () => import('@/views/public/AccountReview.vue'),
    props: true,
    meta: { layout: PublicLayout, title: '帳號申請審核' }
  },

  {
    path: '/verify-line-binding',
    name: 'VerifyLineBindingPage',
    component: () => import('@/views/public/VerifyLineBinding.vue'),
    meta: {
      layout: PublicLayout // ✅
    }
  },

  {
    path: '/appointment-query',
    name: 'AppointmentQueryPage',
    component: () => import('@/views/public/AppointmentQuery.vue'),
    meta: {
      layout: PublicLayout // ✅
    }
  },

  {
    path: '/liffinspection-calendar',
    name: 'LiffInspectionCalendar',
    component: () => import('@/views/public/LiffInspectionCalendar.vue'),
    meta: {
      layout: PublicLayout // ✅
    }
  },

  {
    path: '/report-folder-manager/:projectId?',
    name: 'ReportFolderManager',
    component: () => import('@/views/public/ReportFolderManager.vue'),
    props: true,
    meta: {
      layout: PublicLayout, // ✅
      title: '驗屋報告資料夾管理'
    }
  },
  // 驗屋報告管理：獨立入口（獨立權限「驗屋報告管理」控管）
  {
    path: '/inspection-reports/:projectId?',
    name: 'InspectionReportManager',
    component: () => import('@/views/public/ReportFolderManager.vue'),
    props: true,
    meta: {
      requiresAuth: true,
      requiredAnySystem: ['驗屋報告管理'],
      layout: DefaultLayout,
      title: '驗屋報告管理'
    }
  },
  // ✓ START: 新增客戶端驗屋報告路由
  {
    path: '/customer-report', // Path matches the URL
    name: 'CustomerInspectionReport',
    component: () => import('@/views/public/CustomerInspectionReport.vue'),
    // props: true, // 這行其實可以移除，因為 projectId/unitId 來自 token
    meta: {
      layout: PublicLayout, // ✅
      title: '驗屋報告'
      // <<-- 這裡正確地沒有 requiresAuth: true -->>
    }
  },
  // ✓ END: 新增客戶端驗屋報告路由
  {
    path: '/inspection-calendar/:projectId',
    name: 'InspectionCalendar',
    component: InspectionCalendar, // (保持延遲載入)
    meta: {
      title: '驗屋預約表',
      layout: PublicLayout // ✅
    }
  },

  {

    path: '/privacy',
    name: 'PrivacyPolicy',
    component: () => import('@/views/public/PrivacyPolicy.vue'),
    meta: {
      title: '隱私權政策',
      layout: PublicLayout
    }
  },

  // ✅ [新增] 服務條款路由
  {
    path: '/terms',
    name: 'TermsOfService',
    component: () => import('@/views/public/TermsOfService.vue'),
    meta: {
      title: '服務條款',
      layout: PublicLayout
    }
  },

  // 預約系統使用說明（公開，可直接分享；:section 為章節，例如 /guide/booking/batches）
  {
    path: '/guide/booking/:section?',
    name: 'BookingGuide',
    component: () => import('@/views/guide/BookingGuide.vue'),
    meta: {
      requiresAuth: false,
      title: '預約系統使用說明',
      layout: PublicLayout
    }
  },


  {
    // ✅ 5. 修改「驗屋預約」入口
    path: '/inspection-calendar-entry',
    name: 'ProjectSelector',
    component: ProjectSelector, // (保持延遲載入)
    meta: {
      requiresAuth: true,
      requiredAnySystem: ['驗屋預約管理-修改', '驗屋預約管理-檢視'],
      layout: DefaultLayout, // ✅
      targetRouteName: 'HouseholdGrid',
      paramKey: 'projectId'
    }
  },
  {
    path: '/inspection-management/:projectId',
    component: InspectionManagement, // (保持延遲載入)
    children: [
      {
        path: 'calendar',
        name: 'InternalInspectionCalendar',
        component: InspectionCalendar, // (保持延遲載入)
        props: true,
        meta: {
          requiresAuth: true,
          requiredAnySystem: ['驗屋預約管理-修改', '驗屋預約管理-檢視'],
          layout: DefaultLayout // ✅
        }
      },
      {
        path: 'households',
        name: 'HouseholdGrid',
        component: () => import('@/views/HouseholdGrid.vue'), // ✅
        props: true,
        meta: {
          requiresAuth: true,
          requiredAnySystem: ['驗屋預約管理-修改'],
          layout: DefaultLayout // ✅
        }
      },
      {
        path: 'rules',
        name: 'BookingRuleManager',
        component: BookingRuleManager, // (保持延遲載入)
        props: true,
        meta: {
          requiresAuth: true,
          requiredSystem: '驗屋預約管理-修改',
          layout: DefaultLayout // ✅
        }
      },
      {
        path: 'reports',
        name: 'InternalReportFolderManager',
        component: () => import('@/views/public/ReportFolderManager.vue'),
        props: true,
        meta: {
          requiresAuth: true,
          requiredAnySystem: ['驗屋報告管理'],
          layout: DefaultLayout // ✅
        }
      }
    ]
  },

  {
    path: '/backup-management',
    name: 'BackupManagement',
    component: () => import('@/views/BackupManagement.vue'),
    meta: {
      requiresAuth: true,
      requiredRoles: ['超級管理員']
    }
  },

  {
    path: '/booking-test',
    name: 'BookingTest',
    component: () => import('@/views/BookingTestPage.vue'),
    meta: {
      requiresAuth: true,
      requiredRoles: ['超級管理員'],
      title: 'BookingPage 功能測試'
    }
  },

  {
    path: '/special-report-upload/:projectId',
    name: 'SpecialReportUpload',
    component: () => import('@/views/SpecialReportUpload.vue'),
    meta: {
      layout: PublicLayout // ✅
    }
  },

  {
    path: '/sizing-tool/:projectId/:unitId',
    name: 'FloorplanSizingTool',
    component: () => import('@/views/FloorplanSizingTool.vue'),
    meta: {
      requiresAuth: true,
      title: '平面圖測量工具'
    }
  },

  {
    // 舊網址：圖面設定已併入銷控系統的「車位銷控」視窗
    path: '/parking-floorplan-manager/:projectId',
    name: 'ParkingFloorplanManager',
    redirect: to => ({
      name: 'SalesControlSystem',
      params: { projectName: to.params.projectId },
      query: { parking: 'settings' }
    })
  },
  {
    // ✅ [新增] 銷售圖面編輯器（docs/銷售圖面編輯器-spec.md）：圖面列表
    path: '/sales-drawings/:projectId',
    name: 'SalesDrawingList',
    component: () => import('@/views/SalesDrawingList.vue'),
    props: true,
    meta: {
      requiresAuth: true,
      requiredSystem: '銷控系統',
      layout: DefaultLayout,
      title: '銷售圖面'
    }
  },
  {
    // ✅ [新增] 銷售圖面編輯器：編輯／檢視（?mode=view 為檢視模式）
    path: '/sales-drawings/:projectId/:drawingId',
    name: 'SalesDrawingEditor',
    component: () => import('@/views/SalesDrawingEditor.vue'),
    props: true,
    meta: {
      requiresAuth: true,
      requiredSystem: '銷控系統',
      layout: DefaultLayout,
      title: '銷售圖面編輯器',
      hideGlobalMenu: true // 全畫布介面：隱藏左上角浮動漢堡選單，避免遮住返回鈕
    }
  },
  {
    // 舊網址：車位清單已併入銷控系統的「車位銷控」視窗（?spot= 會帶入搜尋）
    path: '/parking-control/:projectId',
    name: 'ParkingControl',
    redirect: to => ({
      name: 'SalesControlSystem',
      params: { projectName: to.params.projectId },
      query: { parking: 'list', ...(to.query.spot ? { spot: to.query.spot } : {}) }
    })
  },

  {
    path: '/customer-system-entry',
    name: 'CustomerSystemEntry',
    component: ProjectSelector, // 重用 ProjectSelector
    meta: {
      requiresAuth: true,
      // 權限檢查：使用者必須至少有這兩個權限之一
      requiredAnySystem: ['客資系統-櫃台', '客資系統-銷售'],
      layout: DefaultLayout,
      // 點選建案後要導向的目標路由
      targetRouteName: 'CustomerManagementSystem',
      // 傳遞的參數名稱
      paramKey: 'projectId'
    }
  },
  // ✓ END: 新增「客資系統」入口

  // 1. 新增入口路由 (負責驗證與建案選擇)
  {
    path: '/customer-management-entry',
    name: 'CustomerManagementEntry',
    component: () => import('@/views/CustomerManagementEntry.vue'),
    meta: {
      requiresAuth: false, // 避開全域登入，由組件內 LIFF 驗證
      layout: PublicLayout,
      title: '客資系統 - 建案選擇'
    }
  },

  // ✓ START: 新增「客資系統」最終頁面 (待開發)
  {
    path: '/customer-management/:projectId',
    name: 'CustomerManagementSystem',
    // 指向我們即將建立的 CustomerManagement.vue 檔案
    component: () => import('@/views/CustomerManagement.vue'),
    props: true,
    meta: {
      requiresAuth: true,
      // 進入此頁面也需要權限
      requiredAnySystem: ['客資系統-櫃台', '客資系統-銷售'],
      layout: DefaultLayout,
      title: '客資系統'
    }
  },

  // ✅ 客資歸屬裁決入口頁（LINE 通知連結導向；LIFF 自動登入後轉入裁決頁）
  {
    path: '/vip-arbitration-entry/:projectId/:docId',
    name: 'VipArbitrationEntry',
    component: () => import('@/views/VipArbitrationEntry.vue'),
    props: true,
    meta: {
      requiresAuth: false, // 避開全域登入，由組件內 LIFF 驗證
      layout: PublicLayout,
      title: '客資歸屬裁決'
    }
  },

  // ✅ 洽談紀錄入口頁（LINE「客戶資料完成」通知連結導向；LIFF 自動登入後轉入客資系統並開啟該客戶）
  {
    path: '/customer-log-entry/:projectId/:docId',
    name: 'CustomerLogEntry',
    component: () => import('@/views/CustomerLogEntry.vue'),
    props: true,
    meta: {
      requiresAuth: false, // 避開全域登入，由組件內 LIFF 驗證
      layout: PublicLayout,
      title: '開啟洽談紀錄'
    }
  },

  // ✅ 繳款到期入口頁（LINE／Email 繳款提醒連結導向；LIFF 自動登入後轉入到期清單）
  // 簽約客戶管理（簽約後客服）；與銷售階段的客資系統、「客戶管理」權限無關
  {
    path: '/customer-care/:projectId?',
    name: 'CustomerCare',
    component: () => import('@/views/CustomerCare.vue'),
    meta: {
      requiresAuth: true,
      requiresPermission: 'canUseCustomerCare', // 各建案的權限由後端檢查
      layout: DefaultLayout,
      title: '簽約客戶管理'
    }
  },
  {
    path: '/customer-care-entry/:projectId',
    name: 'CustomerCareEntry',
    component: () => import('@/views/CustomerCareEntry.vue'),
    props: true,
    meta: {
      requiresAuth: false, // LINE 通知連結，由組件內 LIFF 驗證
      layout: PublicLayout,
      title: '簽約客戶管理'
    }
  },
  {
    path: '/payment-due-entry/:projectId',
    name: 'PaymentDueEntry',
    component: () => import('@/views/PaymentDueEntry.vue'),
    props: true,
    meta: {
      requiresAuth: false, // 避開全域登入，由組件內 LIFF 驗證
      layout: PublicLayout,
      title: '開啟繳款到期'
    }
  },

  // ✅ 繳款到期清單（docs/SPEC_PaymentDueReminder.md）；銷控與報價權限看到的範圍不同，由頁面與 API 判定
  {
    path: '/payment-due/:projectId',
    name: 'PaymentDueList',
    component: () => import('@/views/PaymentDueList.vue'),
    props: true,
    meta: {
      requiresAuth: true,
      layout: DefaultLayout,
      title: '繳款到期'
    }
  },

  // ✅ 客資歸屬裁決頁（LINE 裁決通知連結導向，限櫃台）
  {
    path: '/vip-guest-arbitration/:projectId/:docId',
    name: 'VipGuestArbitration',
    component: () => import('@/views/VipGuestArbitration.vue'),
    props: true,
    meta: {
      requiresAuth: true,
      requiredAnySystem: ['客資系統-櫃台'],
      layout: DefaultLayout,
      title: '客資歸屬裁決'
    }
  },

  {
    path: '/booking-sync/:projectId',
    name: 'BookingSync',
    component: () => import('@/views/public/BookingSync.vue'),
    props: true,
    meta: {
      layout: PublicLayout,
      title: '預約同步'
    }
  },

  // ✅ [新增] 自訂表單公開連結
  {
    path: '/s/:token',
    name: 'PublicFormLink',
    component: () => import('@/views/public/PublicFormPage.vue'),
    meta: {
      layout: PublicLayout,
      title: '填寫表單',
      requiresAuth: false
    }
  },

  // 客戶自助查詢：由官方 LINE 開啟，看自己的繳款、文件、預約與提出問題
  {
    path: '/my-home/:projectId',
    name: 'MyHome',
    component: () => import('@/views/public/MyHome.vue'),
    meta: {
      layout: PublicLayout,
      title: '我的家',
      requiresAuth: false // 由頁面內 LIFF 驗證
    }
  },

  // 客戶綁定官方 LINE（戶別專屬 QR Code）
  {
    path: '/bind/:code',
    name: 'LineBindPage',
    component: () => import('@/views/public/LineBindPage.vue'),
    meta: {
      layout: PublicLayout,
      title: '綁定官方 LINE',
      requiresAuth: false
    }
  },

  // 表單回覆檢視/修改頁（提供給 LINE 通知收件人代客修改）
  {
    path: '/form-view/:submissionId',
    name: 'PublicFormView',
    component: () => import('@/views/public/PublicFormView.vue'),
    meta: {
      layout: PublicLayout,
      title: '修改表單回覆',
      requiresAuth: false
    }
  },

  // --- ✅ START: 新增 Standby 路由 ---
  {
    path: '/standby/:projectId', // ✓ 路由路徑，包含 projectId 參數
    name: 'Standby', // ✓ 路由名稱
    component: () => import('@/views/Standby.vue'), // ✓ 指向新的 Standby.vue 組件
    props: true, // ✓ 允許將路由參數 projectId 作為 props 傳遞給組件
    meta: {
      layout: PublicLayout, // ✅
      title: '接待狀態看板', // ✓ 頁面標題
      remountOnParamChange: true // 「進入建案BY序」切換建案時需重新載入

    }
  },
  // --- ✅ END: 新增 Standby 路由 ---

  // ✅ [修改] 賞屋預約系統 - 入口 (負責 LIFF 驗證與分流)
  // URL: /?liff_path=/viewing-reservation-entry
  {
    path: '/viewing-reservation-entry',
    name: 'ViewingReservationEntry',
    component: () => import('@/views/ViewingReservationEntry.vue'), // 指向新建立的 Entry 組件
    meta: {
      requiresAuth: false, // ⚠️ 關鍵：設為 false 以避開全域登入跳轉
      layout: PublicLayout,
      title: '賞屋預約 - 建案選擇'
    }
  },

  // ✅ [新增] 簡訊回報監控頁面
  {
    path: '/sms-monitor',
    name: 'SmsReportMonitor',
    component: SmsReportMonitor,
    meta: {
      requiresAuth: true,               // 需要登入主系統
      requiredRoles: ['超級管理員', '系統管理員'], // 僅限管理員層級進入
      layout: DefaultLayout,             // 依照您的需求使用 PublicLayout (或依專案改為 DefaultLayout)
      title: '簡訊回報監控'
    }
  },

  // ✅ [新增] 管理員工具中心
  {
    path: '/admin-tools',
    name: 'AdminToolsCenter',
    component: AdminToolsCenter,
    meta: {
      requiresAuth: true,
      requiredRoles: ['超級管理員', '系統管理員'],
      layout: DefaultLayout,
      title: '管理員工具中心'
    }
  },

  // ✅ [新增] 合約製作範本管理（全域，docs/合約製作資料範本-spec.md §6.1）
  {
    path: '/contract-doc-templates',
    name: 'ContractDocTemplateManager',
    component: () => import('@/views/ContractDocTemplateManager.vue'),
    meta: {
      requiresAuth: true,
      requiredRoles: ['超級管理員', '系統管理員'],
      requiredRolesOrSystem: '銷控系統', // 具任一建案「銷控系統」權限者亦可新增／移除全域範本
      layout: DefaultLayout,
      title: '合約製作範本管理'
    }
  },

  {
    path: '/viewing-reservation-entry',
    name: 'ViewingReservationCalendarEntry',
    component: ProjectSelector, // 重用 ProjectSelector
    meta: {
      requiresAuth: true,
      // 權限檢查：使用者必須至少有這兩個權限之一
      requiredAnySystem: ['客資系統-櫃台', '客資系統-銷售'],
      layout: DefaultLayout,
      // 點選建案後要導向的目標路由
      targetRouteName: 'ViewingReservationCalendar',
      // 傳遞的參數名稱
      paramKey: 'projectId'
    },
    // 有銷售權限者直接進「我的賞屋預約」；只有櫃台權限者留在建案選擇
    beforeEnter: () => {
      if (prefersMyViewingReservations(useUserStore())) return { name: 'MyViewingReservations' };
    }
  },

  // 我的賞屋預約：彙整所有建案中指定銷售為自己的預約
  {
    path: '/my-viewing-reservations',
    name: 'MyViewingReservations',
    component: ViewingReservationCalendar,
    props: { personal: true },
    meta: {
      requiresAuth: false, // 與行事曆主頁相同：由組件內部檢查登入（LINE 入口登入後導入）
      layout: DefaultLayout,
      title: '我的賞屋預約'
    }
  },

  // ✅ [修改] 賞屋預約系統 - 行事曆主頁
  {
    path: '/viewing-reservation/:projectId',
    name: 'ViewingReservationCalendar',
    component: ViewingReservationCalendar,
    props: true,
    meta: {
      requiresAuth: false, // ⚠️ 關鍵：設為 false，由組件內部檢查狀態
      layout: DefaultLayout,
      title: '賞屋預約行事曆'
    }
  },

  // ✅ 客資系統 - 入口 (負責 LIFF 驗證與權限分流)
  {
    path: '/lead-distribution-entry',
    name: 'LeadDistributionEntry',
    component: () => import('@/views/LeadDistributionEntry.vue'),
    meta: {
      requiresAuth: false, // 由頁面內部 LIFF 檢查
      layout: PublicLayout,
      title: '聯絡名單系統 - 驗證中'
    }
  },

  // ✅ 客資系統 - 主頁面 (包含名單分配與回報列表)
  {
    path: '/lead-distribution/:projectId',
    name: 'LeadDistribution',
    component: () => import('@/views/LeadDistribution.vue'),
    props: true,
    meta: {
      requiresAuth: false,
      layout: DefaultLayout,
      title: '聯絡名單管理'
    }
  },

  {
    path: '/contact',
    name: 'LeadReport',
    component: () => import('@/views/LeadReport.vue'),
    meta: {
      requiresAuth: false,
      layout: PublicLayout,
      title: '聯絡名單'
    } // 因為是從 LINE 直接點擊，通常由頁面內部判斷或透過 LIFF 登入
  },




  // ✅ 未知路由：先檢查是否為「新版才有的路由 + 舊版快取」，有新版就帶原網址自動更新，
  //    否則導回首頁（處理邏輯見 NotFoundHandler.vue）
  {
    path: '/:pathMatch(.*)*',
    name: 'NotFound',
    component: () => import('@/views/NotFoundHandler.vue'),
    meta: { requiresAuth: false, layout: PublicLayout, title: '頁面載入中' }
  }

];



const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes
});

// ✅ chunk 載入失敗自救：發新版後舊 chunk 檔已從伺服器消失，
// 長開分頁／安裝版切換頁面時 dynamic import 會失敗 → 清掉舊 SW／快取後自動重新載入拿新版。
// 保險絲與二次判斷（比對線上 manifest 版本）集中在 utils/chunkReload.js。
router.onError((error, to) => {
  if (!isChunkLoadError(error)) return;
  recoverFromChunkError(to?.fullPath).then((reloaded) => {
    if (!reloaded) console.error('[Router] chunk 載入失敗且線上無新版本，放棄自動處理:', error);
  });
});


// -----------------------------------------------------------------
// ✅ 以下 router.beforeEach 路由守衛部分保持不變，未做修改
// -----------------------------------------------------------------
router.beforeEach(async (to, from, next) => {
  // --- 1. 初始進入 Log ---
  const isMobile = /Mobi|Android/i.test(navigator.userAgent); // 簡單判斷是否為手機
  const logPrefix = `[Router Guard Debug - ${isMobile ? 'Mobile' : 'Desktop'}]`;
  //console.log(`${logPrefix} Entry Point. To: ${to.fullPath}, From: ${from.name}, Query: ${JSON.stringify(to.query)}`);


  // **** 👇👇👇 新增：LIFF 路徑救援邏輯 👇👇👇 ****

  // 1. 取得網址中問號後的參數 (window.location.search 包含 ?liff.state=...)
  const urlParams = new URLSearchParams(window.location.search);
  const liffState = urlParams.get('liff.state');

  // 2. 如果偵測到 liff.state 且目前路由停在首頁 '/'
  if (liffState && to.path === '/') {
    // URLSearchParams 已解碼；query-only state 不能當路由重新導向根目錄，否則守衛無限重入。
    // 名單回報的多層 state 已由 bootstrap 在 LIFF 初始化後還原。
    const cleanPath = liffState.replace(/^#/, '');
    if (cleanPath.startsWith('/') && !cleanPath.startsWith('//') && cleanPath !== to.fullPath) {
      return next(cleanPath);
    }
  }

  // **** 👆👆👆 修改點結束 👆👆👆 ****


  const userStore = useUserStore();
  const projectStore = useProjectStore();
  const isLoggedIn = userStore.isLoggedIn; // 獲取主系統登入狀態

  // ✅ [公用電腦防殘留] 每次換頁檢查報價單：持有者不同或閒置逾時 → 清空；否則視為一次活動
  if (isLoggedIn) {
    try {
      const quoteStore = useQuoteStore();
      if (!quoteStore.ensureFreshForUser(userStore.user?.key)) quoteStore.touchActivity();
    } catch (e) { console.warn('[Router] 檢查報價單狀態失敗:', e); }
  }

  // --- 2. LIFF 路徑判斷 Log ---
  const liffPath = to.query.liff_path;
  //console.log(`${logPrefix} Checking LIFF Entry. liffPath: ${liffPath}, from.name: ${from.name}`);
  const isLiffEntry = liffPath && from.name === undefined; // <-- 檢查 from.name 是否為 undefined
  //console.log(`${logPrefix} isLiffEntry evaluated to: ${isLiffEntry}`);

  if (isLiffEntry) {
    //console.log(`${logPrefix} LIFF Entry Detected.`);
    const targetPath = liffPath.startsWith('/') ? liffPath : `/${liffPath}`;
    //console.log(`${logPrefix} --> Redirecting via next('${targetPath}')`); // <-- Log LIFF 重導向目標
    return next(targetPath); // 執行重導向
  }

  // --- ✅ 2. [新增] 針對「首頁」的已登入自動跳轉 ---
  // 如果使用者要去首頁 (/)，且已經登入，直接送去 Home
  if ((to.path === '/' || to.name === 'TrialSignup') && isLoggedIn) {
    return next({ name: 'Home' });
  }

  // 已安裝的 App 把起始網址記成 #/login（改 manifest 不會更新）→ 剛開啟時改到落地頁。
  // 重新整理、從落地頁點「登入」、帶 redirect 的登入都照常留在登入頁。
  if (to.name === 'Login' && !isLoggedIn && !to.query.redirect && from.name === undefined) {
    const isApp = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    const isReload = performance.getEntriesByType('navigation')[0]?.type === 'reload';
    if (isApp && !isReload) return next({ name: 'LandingPage' });
  }

  // --- 3. 檢查 requiresAuth Log ---
  const requiresAuth = to.meta.requiresAuth; // <-- 取得目標路由的 requiresAuth 值
  //console.log(`${logPrefix} Auth Check. Path: ${to.fullPath}, requiresAuth: ${requiresAuth}`); // <-- Log requiresAuth 的值

  // --- 不需要驗證的公開路由 ---
  if (!requiresAuth) {
    //console.log(`${logPrefix} Public route detected.`);
    // 如果是公開路由，但使用者已登入且目標是 Login 頁，導向 Home
    if (isLoggedIn && to.name === 'Login') {
      //console.log(`${logPrefix} Already logged in, redirecting from Login to Home. Calling next({ name: 'Home' })`);
      return next({ name: 'Home' });
    }
    // 允許訪問公開路由
    //console.log(`${logPrefix} --> Allowing public route via next(). Target: ${to.fullPath}`); // <-- Log 允許公開路由
    return next();
  }

  // --- 需要驗證的路由 ---
  if (!isLoggedIn) {
    // 直接開系統首頁（書籤、網址列自動完成、無效網址導回）→ 落地頁；
    // 其他內部頁仍到登入頁，登入後回到原本要開的頁面。
    if (to.name === 'Home') return next({ name: 'LandingPage' });
    const redirectTarget = { name: 'Login', query: { redirect: to.fullPath } };
    return next(redirectTarget);
  }

  // --- 使用者已登入 (主系統)，執行後續權限檢查 ---
  //console.log(`${logPrefix} User Logged In (userStore.isLoggedIn is true). Proceeding with permission checks.`);

  // --- 載入建案資料 (如果需要) ---
  if (projectStore.projectsList.length === 0 && !projectStore.isLoading) {
    //console.log(`${logPrefix} Fetching projects...`);
    await projectStore.fetchProjects();
  }

  const requiredRoles = to.meta.requiredRoles;
  if (requiredRoles && Array.isArray(requiredRoles)) {
    const userRoles = userStore.currentUserRoles;
    const hasRequiredRole = requiredRoles.some(role => userRoles.includes(role));
    // 若路由另外指定 requiredRolesOrSystem，具任一建案該系統權限者亦可通過
    const orSystem = to.meta.requiredRolesOrSystem;
    const hasOrSystem = !!orSystem && userStore.hasPermission(orSystem);
    if (!hasRequiredRole && !hasOrSystem) {
      alert(`權限不足：您需要具備 [${requiredRoles.join(', ')}] 角色${orSystem ? `或「${orSystem}」權限` : ''}才能訪問此頁面。`);
      return next({ name: 'Home' });
    }
  }

  const requiredAny = to.meta.requiredAnySystem;
  if (requiredAny && Array.isArray(requiredAny)) {
    const projectId = to.params.projectId;

    // 情境 A: 路由包含 projectId，需檢查「該建案」是否擁有任一權限
    if (projectId) {
      const fullProjectName = projectStore.idToNameMap[projectId];

      if (!fullProjectName) {
        console.error(`路由守衛：找不到 projectId "${projectId}" 對應的建案名稱。`);
        alert(`錯誤：無法驗證建案權限 (ID: ${projectId})。`);
        return next({ name: 'Home' });
      }

      // 檢查使用者在該建案下，是否擁有 requiredAny 中的任一個系統權限
      const hasProjectAccess = requiredAny.some(sys => userStore.hasProjectPermission(sys, fullProjectName));

      if (!hasProjectAccess) {
        alert(`權限不足：您沒有進入建案「${fullProjectName}」的權限 (需具備 ${requiredAny.join(' 或 ')} )。`);
        return next({ name: 'Home' });
      }
    }
    // 情境 B: 一般全域權限檢查 (如入口頁)
    else {
      const hasAccess = requiredAny.some(permissionName => userStore.hasPermission(permissionName));
      if (!hasAccess) {
        alert(`權限不足：您沒有進入此系統的權限。`);
        return next({ name: 'Home' });
      }
    }
  }

  const requiredPermission = to.meta.requiresPermission;
  if (requiredPermission && !userStore[requiredPermission]) {
    alert(`權限不足：您沒有執行此操作的權限。`);
    return next({ name: 'Home' });
  }

  const requiredSystem = to.meta.requiredSystem;
  if (requiredSystem) {
    const requiredProjectForSystem = to.meta.requiredProjectForSystem; // 特定建案的特定系統 (如訂閱管理)

    if (requiredProjectForSystem) {
      // 情況 A: 檢查特定建案的特定系統權限 (邏輯不變)
      if (!userStore.hasProjectPermission(requiredSystem, requiredProjectForSystem)) {
        alert(`權限不足：您沒有進入「${requiredSystem}」的權限。`);
        return next({ name: 'Home' });
      }
    } else {
      // 情況 B: 檢查路由參數中的建案權限 或 檢查是否有任一建案權限
      const projectId = to.params.projectId; // 獲取 projectId
      const projectNameParam = to.params.projectName; // 獲取 projectName

      if (projectId) {
        // 情況 B.1: 路由包含 projectId (例如 /inspection-console/:projectId)
        // ✓ START: 修改 - 路由守衛現在會檢查 projectStore
        // 我們需要確保 projectStore 已經載入
        if (projectStore.projectsList.length === 0 && !projectStore.isLoading) {
          await projectStore.fetchProjects(); // 確保 idToNameMap 是最新的
        }
        // ✓ END: 修改
        const fullProjectName = projectStore.idToNameMap[projectId];
        if (!fullProjectName) {
          // 如果 projectStore 還沒載入完畢，可能需要等待或顯示錯誤
          console.error(`路由守衛：找不到 projectId "${projectId}" 對應的建案名稱。`);
          alert(`錯誤：無法驗證建案權限 (ID: ${projectId})。`);
          // 可以在這裡加載 projectStore 或直接跳轉
          // await projectStore.fetchProjects(); // 嘗試重新加載
          // const retryName = projectStore.idToNameMap[projectId];
          // if(!retryName) ...
          return next({ name: 'Home' });
        }
        if (!userStore.hasProjectPermission(requiredSystem, fullProjectName)) {
          alert(`權限不足：您沒有進入建案「${fullProjectName}」的「${requiredSystem}」權限。`);
          return next({ name: 'Home' });
        }
      } else if (projectNameParam) {
        // 情況 B.2: 路由包含 projectName (需要修改)
        // **** 👇👇👇 修改點開始 👇👇👇 ****
        // 1. 從 projectStore 透過 ID ('fuyu141') 查找完整的建案名稱
        const fullProjectName = projectStore.idToNameMap[projectNameParam];
        //console.log(`${logPrefix} ProjectNameParam ('${projectNameParam}') resolved to FullProjectName: '${fullProjectName}'`);

        // 2. 檢查是否成功找到建案名稱
        if (!fullProjectName) {
          console.error(`${logPrefix} 找不到建案 ID "${projectNameParam}" 對應的建案名稱。Project Store Data:`, projectStore.idToNameMap);
          alert(`錯誤：無法驗證建案權限 (ID: ${projectNameParam})。請確認建案資料已載入。`);
          return next({ name: 'Home' }); // 中斷並導向 Home
        }

        // 3. 使用找到的完整建案名稱進行權限驗證
        if (!userStore.hasProjectPermission(requiredSystem, fullProjectName)) {
          alert(`權限不足：您沒有進入建案「${fullProjectName}」的「${requiredSystem}」權限。`);
          return next({ name: 'Home' }); // 權限不足，導向 Home
        }
        // **** 👆👆👆 修改點結束 👆👆👆 ****
      }
      else {
        // 情況 B.3: 路由不包含建案參數 (例如入口路由 /inspection-console-entry)
        // 檢查使用者是否 *至少有一個* 該系統的權限
        const hasAnyAccess = userStore.hasPermission(requiredSystem);
        if (!hasAnyAccess) {
          alert(`權限不足：您沒有進入「${requiredSystem}」的權限。`);
          return next({ name: 'Home' });
        }
        // 如果有任一權限，則放行，讓 ProjectSelector 元件去處理顯示哪些建案
      }
    }
  }

  //console.log(`${logPrefix} All permission checks passed.`);
  //console.log(`${logPrefix} --> Allowing protected route via next(). Target: ${to.fullPath}`); // <-- Log 允許受保護路由
  return next();
});

export default router;


