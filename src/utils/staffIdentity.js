// 員工呼叫後端時的身分：帳號密碼登入用 session；由 LINE 開啟時沒有 session，改以 LINE 身分驗證
import { useUserStore } from '@/store/user';
import { LIFF_IDS } from './liffApps';

export async function staffIdentity() {
  const userStore = useUserStore();
  if (userStore.sessionId) return { userKey: userStore.user?.key, sessionId: userStore.sessionId };
  const { initializeLiff, getLiffAccessToken } = await import('./liffAuth');
  // 已由其他 LIFF 入口登入時沿用該次登入，不重複初始化
  try { return { liffAccessToken: getLiffAccessToken() }; } catch { /* 尚未初始化 */ }
  await initializeLiff(LIFF_IDS.customerManagement);
  return { liffAccessToken: getLiffAccessToken() };
}
