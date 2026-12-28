// AI 分身：後端呼叫。身份由這裡統一帶入；後端會重新驗證，不信任其他欄位。
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/firebase';
import { useUserStore } from '@/store/user';

const identity = () => {
  const store = useUserStore();
  return { userKey: store.user?.key || null, sessionId: store.sessionId || null };
};

export class AvatarError extends Error {
  constructor(message, { code = '', reason = '' } = {}) { super(message); this.code = code; this.reason = reason; }
}

function toError(e) {
  if (e instanceof AvatarError) return e;
  const code = String(e?.code || '').replace(/^functions\//, '');
  const message = String(e?.message || '');
  if (e?.name === 'AbortError' || code === 'cancelled') return new AvatarError('已停止', { code: 'cancelled' });
  if (code === 'internal' || code === 'unknown' || !message || message.toLowerCase() === code) return new AvatarError('連線失敗，請稍後再試', { code });
  if (code === 'deadline-exceeded') return new AvatarError('處理時間過長，請把需求拆小一點再試', { code });
  return new AvatarError(message, { code, reason: e?.details?.reason || '' });
}

export async function callAvatar(action, payload = {}) {
  try {
    const { data } = await httpsCallable(functions, 'aiAvatarAgent', { timeout: 300000 })({ ...payload, action, ...identity() });
    return data;
  } catch (e) { throw toError(e); }
}

/** 對話：以串流接收進度文字（正在查詢戶別…），完成後回傳完整結果 */
export async function streamAvatar(action, payload = {}, { onProgress, signal } = {}) {
  try {
    const { stream, data } = await httpsCallable(functions, 'aiAvatarAgent', { timeout: 300000 }).stream({ ...payload, action, ...identity() }, { signal });
    for await (const chunk of stream) if (chunk?.progress) onProgress?.(chunk.progress);
    return await data;
  } catch (e) { throw toError(e); }
}

export async function callAvatarAdmin(action, payload = {}) {
  try {
    const { data } = await httpsCallable(functions, 'aiAvatarAdmin', { timeout: 120000 })({ ...payload, action, ...identity() });
    return data;
  } catch (e) { throw toError(e); }
}
