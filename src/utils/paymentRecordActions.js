// 繳款紀錄的前端操作：戶別面板、到期清單、簽約客戶管理共用（後端 functions/payments）
// target：{ scope: 'sales' | 'care', projectId }，scope 決定後端檢查「銷控系統」或「簽約客戶管理」權限
import { paymentRecordsApi } from '@/api';
import { staffIdentity } from '@/utils/staffIdentity';
import { isPaidRecord, paymentRecordVersion } from '@/utils/paymentRecordStatus';

export const PAYMENT_FIELDS = ['period', 'note', 'expectedDate', 'expectedAmount', 'date', 'amount', 'interest'];

/** 後端的提示都是中文；斷線、逾時時 Firebase 只回英文代碼，換成看得懂的說明 */
export function paymentErrorText(error) {
  const message = String(error?.message || error || '').replace(/^FirebaseError:\s*/, '');
  if (/[\u4e00-\u9fff]/.test(message)) return message;
  return globalThis.navigator?.onLine === false ? '目前沒有網路' : '連線失敗，請再試一次';
}

/** callable 會把 undefined 編碼成 null，後端視為清除；沒有值的欄位要整個拿掉 */
export async function callPayments(target, action, payload = {}) {
  try {
    return await paymentRecordsApi(JSON.parse(JSON.stringify({ ...payload, ...await staffIdentity(), action, scope: target.scope || 'sales', projectId: target.projectId })));
  } catch (error) {
    throw Object.assign(new Error(paymentErrorText(error)), { reason: error?.details?.reason || '' });
  }
}

export function paymentProofFileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('讀取檔案失敗'));
    reader.readAsDataURL(file);
  });
}

/** 要改的既有紀錄；ver 讓後端知道畫面上看到的是哪一版 */
export const recordRef = record => ({ id: record.id, ver: paymentRecordVersion(record) });

/** 標記已繳視窗送出的內容 → 後端；@returns {{ records, logId, notice }} */
export async function markPaymentRecordPaid(target, unitId, { record, date, amount, interest, note, file, balancePlan, notify }) {
  const { id: recordId, ver } = recordRef(record);
  return callPayments(target, 'pay', {
    unitId, recordId, ver, date, amount, interest, note, notify: notify === true, balance: balancePlan ? { expectedDate: balancePlan.expectedDate || null } : null,
    base64: file ? await paymentProofFileToBase64(file) : undefined,
  });
}

/** 寫入成功但附帶動作沒完成的提醒 */
export function paymentWarnings(result) {
  return [
    result?.renameWarning && '憑證的 Drive 檔名沒有更新，紀錄已儲存',
    result?.fileWarning && '憑證的 Drive 檔案沒有移動，紀錄已儲存',
    result?.notice?.status === 'failed' && `沒有通知到客戶：${result.notice.error}`,
  ].filter(Boolean);
}

const blank = value => value === '' || value === null || value === undefined;
const sameValue = (a, b) => (blank(a) && blank(b)) || String(a) === String(b);

/**
 * 修改銷控整包儲存：比對編輯前後，算出要新增、修改、刪除的紀錄。
 * @returns {{ items: object[], remove: object[], touchesPaid: boolean }} items 的 file 是還沒上傳的檔案
 */
export function diffEditedRecords(before, edited) {
  const old = new Map((before || []).filter(r => r?.id).map(r => [r.id, r]));
  const kept = new Set();
  let touchesPaid = false;
  const items = [];
  for (const r of edited || []) {
    if (!r?.id) continue; // 很舊的資料沒有編號，無法對應，維持原樣
    const prev = old.get(r.id);
    const fields = Object.fromEntries(PAYMENT_FIELDS.filter(f => (prev ? !sameValue(prev[f], r[f]) : !blank(r[f]))).map(f => [f, blank(r[f]) ? null : r[f]]));
    const file = r._pendingFile || null;
    const removeFile = !!prev?.file && !r.file && !file;
    if (prev) kept.add(prev.id);
    if (prev && !Object.keys(fields).length && !file && !removeFile) continue;
    if (prev && isPaidRecord(prev) && (Object.keys(fields).length || prev.file)) touchesPaid = true;
    items.push({ ...(prev ? recordRef(prev) : { source: r.planSource || undefined }), fields, file, removeFile });
  }
  const remove = [...old.values()].filter(r => !kept.has(r.id));
  return { items, remove: remove.map(recordRef), touchesPaid: touchesPaid || remove.some(isPaidRecord) };
}

