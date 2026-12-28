<template>
  <Suspense @resolve="finishStartup">
    <component :is="layoutComponent">
      <router-view />
    </component>
    <template #fallback><div role="status" class="pa-6 text-center">正在載入頁面…</div></template>
  </Suspense>

  <!-- ✅ [新增] 版本強制更新對話框：useVersionCheck 偵測到新版本（前景）時開啟 -->
  <UpdateDialog v-if="needUpdate" :model-value="needUpdate" :latest-version="latestVersion" />

  <v-dialog
    v-model="sessionErrorDialog"
    max-width="400"
    persistent
    class="align-center justify-center"
  >
    <v-card class="text-center pa-4">
      <v-icon size="64" color="error" class="mb-4">mdi-alert-circle-outline</v-icon>
      
      <v-card-title class="text-h5 font-weight-bold mb-2">
        帳號已登出
      </v-card-title>
      
      <v-card-text class="text-body-1">
        您的帳號已在另一處登入，為了安全起見，本裝置已登出。
        <br><br>
        請點擊下方按鈕重新整理頁面後再次登入。
      </v-card-text>

      <v-card-actions class="justify-center mt-4">
        <v-btn
          color="primary"
          variant="elevated"
          size="large"
          block
          prepend-icon="mdi-refresh"
          @click="reloadPage"
        >
          重新整理頁面
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>

  <!-- 帳號已停用（人員管理一鍵停用）：登入中被停用、或由 LINE 入口進入時顯示 -->
  <v-dialog v-model="accountDisabledDialog" max-width="360" persistent content-class="mac-dialog-fit">
    <v-card class="mac-sheet">
      <div class="account-disabled-body">
        <v-icon size="44" color="#d62d20">mdi-account-cancel-outline</v-icon>
        <div class="account-disabled-title">帳號已停用</div>
        <div class="mac-sheet-note">此帳號目前無法使用，請聯絡管理員。</div>
      </div>
      <div class="mac-sheet-foot">
        <button type="button" class="mac-btn mac-btn--primary mac-btn--lg mac-btn--block" @click="acknowledgeAccountDisabled">確定</button>
      </div>
    </v-card>
  </v-dialog>

  <!-- AI 助理：有權限的帳號在內部頁面的浮動助理 -->
  <AvatarRoot v-if="showAvatar" />

  <!-- 系統問題回報（全域浮動按鈕，不顯示於對外頁面） -->
  <SystemBugReport v-if="showBugReport" />
  </template>

<script setup>
// ✓ 步驟一：在 import 區域加入 useRouter
import { computed, defineAsyncComponent, onMounted, onBeforeUnmount, watch, ref } from 'vue'; 
import { useRoute, useRouter } from 'vue-router'; // <--- 修改此行，加入 useRouter
import { useProjectStore } from '@/store/projectStore';
import { useUserStore } from '@/store/user'; 
import { db } from '@/firebase'; 
import { doc, onSnapshot } from 'firebase/firestore'; 
import { useToast } from 'vue-toastification'; 
import { DefaultLayout } from './layouts';
const SystemBugReport = defineAsyncComponent(() => import('@/components/SystemBugReport.vue'));
const UpdateDialog = defineAsyncComponent(() => import('@/components/UpdateDialog.vue'));
import { useVersionCheck } from '@/composables/useVersionCheck';
import { ACCOUNT_DISABLED_EVENT } from '@/utils/accountDisabled';
import { useAvatarStore } from '@/aiAvatar/store';
const AvatarRoot = defineAsyncComponent(() => import('@/aiAvatar/components/AvatarRoot.vue'));

// ✓ 步驟二：建立 router 實例
const router = useRouter(); // <--- 新增此行
const route = useRoute();
const projectStore = useProjectStore();
const userStore = useUserStore(); 
const toast = useToast(); 

// ✅ [新增] 版本檢查器：每 5 分鐘 + 分頁回前景時比對線上版本，
// 背景分頁靜默更新、前景跳強制更新對話框（UpdateDialog）
const { needUpdate, latestVersion } = useVersionCheck();

// ✅ [新增] 控制錯誤 Dialog 的變數
const sessionErrorDialog = ref(false);

// ✅ [新增] 重新整理頁面的函式
const reloadPage = () => {
  // logoutUser 會先等 RTDB goOffline 回應才清狀態，離線／連線不穩時可能卡住；
  // 這裡直接同步清掉本機登入狀態，確保重整後一定回到登入頁而不會再次觸發此對話框
  try {
    userStore.clearUser();
    sessionStorage.removeItem('anxi-user-session');
  } catch (e) {
    console.warn('[Session Check] 清除本機登入狀態失敗:', e);
  }
  window.location.hash = '#/login';
  window.location.reload();
};

// ✅ 帳號已停用（人員管理一鍵停用）
// 來源：users/{key}.disabled 即時監聽、Cloud Function 回報停用、LINE 入口查到停用帳號
const accountDisabledDialog = ref(false);

const handleAccountDisabled = () => {
  // 登入頁自己會在表單上顯示錯誤訊息，不再多跳一層對話框
  if (route.name === 'Login') return;
  // 同步清掉本機登入狀態：不等 logoutUser 的 RTDB 回應，確保停用後畫面上的資料無法再操作
  try {
    userStore.clearUser();
    sessionStorage.removeItem('anxi-user-session');
  } catch (e) {
    console.warn('[Account Disabled] 清除本機登入狀態失敗:', e);
  }
  accountDisabledDialog.value = true;
};

const acknowledgeAccountDisabled = () => {
  accountDisabledDialog.value = false;
  // 主系統頁面回登入頁並重新整理，清掉記憶體內殘留的資料；LINE 內開啟的公開頁留在原頁
  if (route.meta.requiresAuth) {
    window.location.hash = '#/login';
    window.location.reload();
  }
};

window.addEventListener(ACCOUNT_DISABLED_EVENT, handleAccountDisabled);
onBeforeUnmount(() => window.removeEventListener(ACCOUNT_DISABLED_EVENT, handleAccountDisabled));

// 系統問題回報浮動按鈕：不顯示於對外頁面（首頁、產品介紹、客戶填表、客戶綁定官方 LINE）與帳號申請頁
const PAGES_WITHOUT_BUG_REPORT = ['LandingPage', 'ProductDeck', 'ProductPage', 'PublicFormLink', 'LineBindPage', 'MyHome', 'AccountApply', 'AccountReview'];
const showBugReport = computed(() => !!route.name && !PAGES_WITHOUT_BUG_REPORT.includes(route.name));

const layoutComponent = computed(() => route.meta.layout || DefaultLayout);
const finishStartup = () => window.__anxiStartup?.finish();

const avatarStore = useAvatarStore();
const showAvatar = computed(() => avatarStore.enabled && !!route.name && route.name !== 'Login' && layoutComponent.value === DefaultLayout);

// PWA 已停用：原本的 useRegisterSW / needRefresh 邏輯（stub no-op、永不觸發）已移除，
// 版本更新改由上方 useVersionCheck 負責。

// ✓ 步驟三：修改 onMounted 函式
onMounted(() => {
  // --- 新增的 LIFF 重新導向處理邏輯 START ---
  const params = new URLSearchParams(window.location.search);
  const liffPath = params.get('liff_path');

  if (liffPath) {
    // 如果有路標，就使用 router 導向到正確的 Hash 路徑
    // 使用 replace 可避免在瀏覽歷史中留下帶有 liff_path 的紀錄
    // 以字串形式導向，讓 liff_path 內夾帶的 query（例如 contact?id=xxx）能被正確解析
    router.replace(`/${liffPath.replace(/^\/+/, '')}`);
  }
  // --- 新增的 LIFF 重新導向處理邏輯 END ---

});

// 靜態公開頁與登入頁不需要全建案列表；切到需要資料的頁面後再載入。
watch(() => route.name, (name) => {
  if (name && !['LandingPage', 'Login', 'PrivacyPolicy', 'TermsOfService', 'LeadReport', 'LeadDistributionEntry', 'ProductPage', 'ProductDeck', 'MyHome'].includes(name)) {
    projectStore.fetchProjects();
  }
}, { immediate: true });

// ✅ 權限即時同步：權限只在登入時讀一次，管理員之後的調整要靠監聽 userPermissions 套用
// 只比對 key：登入、換人時重新監聽；套用權限只改 user.permissions，不會觸發這裡
let unsubscribePermissions = null;
watch(() => userStore.user?.key, (key) => {
  if (unsubscribePermissions) {
    unsubscribePermissions();
    unsubscribePermissions = null;
  }
  if (!key) return;
  unsubscribePermissions = onSnapshot(doc(db, 'userPermissions', key), (snap) => {
    // 快取快照可能比登入時取得的權限還舊，只採用伺服器確認過的資料
    if (snap.metadata.fromCache || !snap.exists() || userStore.user?.key !== key) return;
    userStore.applyPermissions(snap.data().permissions);
  }, (error) => {
    console.warn('[Permission Sync] onSnapshot error (ignored):', error);
  });
}, { immediate: true });

let unsubscribe = null; 

watch(() => userStore.user, (newUser) => {
  if (unsubscribe) {
    unsubscribe();
    unsubscribe = null;
  }

  // ✅ 本地環境不比對 activeSessionId，避免開發時頻繁登出；帳號停用仍照常檢查
  const skipSessionCheck = window.location.hostname === 'localhost';

  if (newUser && newUser.key) {
    const userDocRef = doc(db, 'users', newUser.key);

    // 強制登出：先停掉監聽、同步清空本機登入狀態（避免重整後殘留舊 session 再次觸發），再顯示對話框
    const forceLogout = (reason) => {
      console.warn(`[Session Check] ${reason} Forcing logout.`);
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
      sessionErrorDialog.value = true;
      userStore.logoutUser();
    };

    unsubscribe = onSnapshot(userDocRef, (docSnap) => {
      if (!userStore.user) {
        if (unsubscribe) unsubscribe();
        return;
      }

      // ✅ Firestore 已啟用持久化快取：onSnapshot 第一次會先回傳「上次快取」的資料，
      //    其中的 activeSessionId 是上一次登入的舊值，必然與本次新產生的 sessionId 不同。
      //    只信任伺服器確認過的快照，快取快照一律略過，否則每次重新登入都會被誤判成「另一處登入」。
      if (docSnap.metadata.fromCache) {
        return;
      }

      if (docSnap.exists()) {
        // ✅ 帳號被停用（人員管理一鍵停用）：立即登出並顯示「帳號已停用」；優先於重複登入判斷
        if (docSnap.data().disabled === true) {
          if (unsubscribe) {
            unsubscribe();
            unsubscribe = null;
          }
          handleAccountDisabled();
          return;
        }

        if (skipSessionCheck) {
          return;
        }

        // ✅ 指定帳號可不受重複登入限制（多裝置同時在線），跳過 Session 比對
        if (docSnap.data().allowMultiLogin === true) {
          return;
        }

        const serverSessionId = docSnap.data().activeSessionId;
        const clientSessionId = userStore.sessionId;

        if (serverSessionId && clientSessionId && serverSessionId !== clientSessionId) {
          forceLogout('Session ID mismatch!');
        }
      } else if (!skipSessionCheck) {
        // 使用者被刪除
        forceLogout('User document no longer exists.');
      }
    }, (error) => {
      // 監聽失敗（權限不足／網路）不視為重複登入，只記錄不登出
      console.warn('[Session Check] onSnapshot error (ignored):', error);
    });
  }
}, { immediate: true });
</script>

<style>
.account-disabled-body {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 26px 20px 20px;
  text-align: center;
}
.account-disabled-title { font-size: 17px; font-weight: 700; color: #1d1d1f; }

/* 您原本在 App.vue 中的全局 CSS 樣式可以保留在這裡 */
html {
  overflow-y: auto !important;
}
.v-main::-webkit-scrollbar {
  width: 8px;
}
.v-main::-webkit-scrollbar-thumb {
  background: #F4F4F7;
  border-radius: 4px;
}
.v-main::-webkit-scrollbar-track {
  background: #F4F4F7;
}
</style>