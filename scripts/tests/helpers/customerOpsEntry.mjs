// 測試用進入點：建立 Pinia 登入身分後匯出簽約客戶與訊息的操作
import { createPinia, setActivePinia } from 'pinia';
import { useUserStore } from '@/store/user';
import ops from '@/aiAvatar/operations/customer';

export function login(user, sessionId) {
  setActivePinia(createPinia());
  useUserStore().$patch({ user, sessionId });
}
export default ops;
