// 預約異動 LINE 通知設定（functions/bookingLineNotify）：時機代碼與後端呼叫
import { bookingLineNotifyApi } from '@/api';
import { staffIdentity } from '@/utils/staffIdentity';

export const NOTIFY_EVENTS = [
  { key: 'customerCreate', label: '客戶預約' },
  { key: 'customerCancel', label: '客戶取消' },
  { key: 'adminUpdate', label: '後台修改' },
  { key: 'adminCancel', label: '後台取消' },
  { key: 'adminCreate', label: '後台新增' },
];
export const defaultNotifyItem = () => ({
  enabled: false, events: NOTIFY_EVENTS.map(event => event.key).filter(key => key !== 'adminCreate'), users: [],
});

/** 測試發送的結果（每位收件人） */
export const TEST_RESULTS = {
  project: { ok: true, label: '已發送' },
  system: { ok: true, label: '已發送（ANXI銷售系統）' },
  none: { label: '未加好友' },
  unbound: { label: '未綁定' },
  denied: { label: '沒有權限' },
  blocked: { label: '試用建案不發送' },
  failed: { label: '發送失敗' },
};

export const notifyCall = async (action, projectId, payload = {}) => bookingLineNotifyApi({ ...payload, action, projectId, ...await staffIdentity() });
