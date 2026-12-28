// 測試用進入點：登入後取得真正的 AI 助理 store
import { createPinia, setActivePinia } from 'pinia';
import { useUserStore } from '@/store/user';
import { useAvatarStore } from '@/aiAvatar/store';

export { useAiContext } from '@/aiAvatar/context';
export function login(user, sessionId) {
  setActivePinia(createPinia());
  useUserStore().$patch({ user, sessionId });
  return useAvatarStore();
}
