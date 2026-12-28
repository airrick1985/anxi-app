// 帳號申請與審核（functions/accountRequests）：呼叫後端與共用文字
import { accountRequestApi } from '@/api';
import { describeBindingError } from '@/utils/lineBindingError';
import { staffIdentity } from '@/utils/staffIdentity';
import { getLiffAccessToken } from '@/utils/liffAuth';

/** 功能類別（與 functions/accountRequests/constants.js 的 KINDS 對應）；category 為權限分類的 id，審核時排在最前面 */
export const APPLY_KINDS = {
  inspection: { label: '驗屋', category: 'inspection' },
  sales: { label: '銷控', category: 'sales' },
  care: { label: '客服', category: 'signedCustomer' },
};
export const REQUEST_STATUS = {
  pending: { label: '待審核', tag: 'mac-tag--orange' },
  approved: { label: '已核准', tag: 'mac-tag--green' },
  rejected: { label: '未通過', tag: 'mac-tag--red' },
};

/** 申請人：以 LINE 身分呼叫（頁面要先完成 LIFF 登入） */
export const applyCall = (action, payload = {}) => accountRequestApi({ ...payload, action, liffAccessToken: getLiffAccessToken() });

// LINE 內開啟的審核頁一律用 LINE 身分：瀏覽器裡留著的登入可能早已過期
let lineIdentity = false;
export const useLineIdentity = (value) => { lineIdentity = value; };

/** 審核人：網頁版用登入身分，LINE 審核頁用 LINE 身分 */
export const reviewCall = async (action, payload = {}) => accountRequestApi({ ...payload, action, ...(lineIdentity ? { liffAccessToken: getLiffAccessToken() } : await staffIdentity()) });

/** { message, reason, details } */
export const requestError = error => describeBindingError(error);

export function requestTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('zh-TW', { timeZone: 'Asia/Taipei', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}
