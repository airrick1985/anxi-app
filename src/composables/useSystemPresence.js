// src/composables/useSystemPresence.js

import { onMounted, onUnmounted, ref } from 'vue';
import { useUserStore } from '@/store/user';
import { goOffline } from '@/api';
import { useRouter } from 'vue-router';

// 設定閒置超時時間 (10分鐘)
const IDLE_TIMEOUT = 10 * 60 * 1000;

export function useSystemPresence(projectId, systemName) {
  const userStore = useUserStore();
  const router = useRouter();
  let idleTimer = null;

  const userKey = userStore.user?.key;

  // 重置閒置計時器的函式
  const resetIdleTimer = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      console.warn(`[Presence] User has been idle for ${IDLE_TIMEOUT / 60000} minutes. Releasing system spot.`);
      // 閒置時間到了，導航回首頁，這會觸發 onUnmounted 中的清理邏輯
      router.push('/home'); 
    }, IDLE_TIMEOUT);
  };

  // 監聽使用者活動的事件
  const activityEvents = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll'];

  // 元件掛載時 (使用者進入頁面)
  onMounted(() => {
    if (!userKey || !projectId || !systemName) {
      console.error('[Presence] Missing userKey, projectId, or systemName. Cannot set online status.');
      return;
    }

    // 啟動閒置計時器
    resetIdleTimer();
    activityEvents.forEach(event => window.addEventListener(event, resetIdleTimer));
  });

  // 元件卸載時 (使用者離開頁面)
  onUnmounted(() => {
    if (!userKey) return;


    // 1. 將使用者狀態設為離線
    goOffline(userKey);

    // 2. 清理閒置計時器和事件監聽
    clearTimeout(idleTimer);
    activityEvents.forEach(event => window.removeEventListener(event, resetIdleTimer));
  });
}