// LINE 綁定頁的錯誤分類：後端被強制終止（記憶體不足、逾時、斷線）時 Firebase 只給「internal」這類代碼，
// 不能直接顯示；這類暫時性錯誤可以重試。後端主動拒絕的錯誤會帶中文訊息與 details.reason。
import { LIFF_IDS } from '@/utils/liffApps';

export const BUSY_MESSAGE = '系統忙碌，請再試一次。';
export const LINE_BINDING_LIFF_URL = `https://liff.line.me/${LIFF_IDS.lineBinding}`;

const TRANSIENT_CODES = ['internal', 'unavailable', 'deadline-exceeded', 'unknown'];
const HAS_CJK = /[㐀-鿿]/;

export function describeBindingError(error) {
  const code = String(error?.code || '').replace(/^functions\//, '');
  const details = error?.details && typeof error.details === 'object' ? error.details : {};
  const reason = details.reason || '';
  const raw = String(error?.message || '');
  const transient = !reason && TRANSIENT_CODES.includes(code);
  return {
    code,
    reason,
    details,
    transient,
    message: HAS_CJK.test(raw) ? raw : BUSY_MESSAGE,
  };
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// 只重試暫時性錯誤；delays 是每次重試前的等待毫秒數
export async function withBindingRetry(fn, delays = [1200, 2500]) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= delays.length || !describeBindingError(error).transient) throw error;
      await wait(delays[attempt]);
    }
  }
}
