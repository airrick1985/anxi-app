// 簽約客戶管理：呼叫後端、時間與狀態文字、檔案前處理（functions/customerCare）
import { customerCareApi } from '@/api';
import { PAYMENT_LOG_LABEL } from '@/components/payment/paymentLabels';
import { staffIdentity } from '@/utils/staffIdentity';

export const CARE_SYSTEM = '簽約客戶管理';
/** 後端的提示都是中文；斷線、逾時時 Firebase 只回 internal 之類的英文代碼，換成看得懂的說明 */
export function careErrorText(e) {
  const message = String(e?.message || e || '').replace(/^FirebaseError:\s*/, '');
  if (/[\u4e00-\u9fff]/.test(message)) return message;
  return globalThis.navigator?.onLine === false ? '目前沒有網路' : '連線失敗，請再試一次';
}
export const newClientId = () => `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;

export async function careCall(action, projectId, payload = {}) {
  return customerCareApi({ ...payload, action, projectId, ...await staffIdentity() });
}

// ───────── 時間 ─────────

const TZ = { timeZone: 'Asia/Taipei' };
const dayKey = d => new Date(d).toLocaleDateString('sv-SE', TZ);
export const todayKey = () => dayKey(Date.now());
export const clockTime = iso => (iso ? new Date(iso).toLocaleTimeString('zh-TW', { ...TZ, hour: '2-digit', minute: '2-digit', hour12: false }) : '');
export const fullTime = iso => (iso ? new Date(iso).toLocaleString('zh-TW', { ...TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '');
export function shortTime(iso) {
  if (!iso) return '';
  const key = dayKey(iso);
  if (key === todayKey()) return clockTime(iso);
  if (key === dayKey(Date.now() - 86400000)) return '昨天';
  const [y, m, d] = key.split('-').map(Number);
  return `${y === Number(todayKey().slice(0, 4)) ? '' : `${y}/`}${m}/${d}`;
}
export function dayTitle(iso) {
  const key = dayKey(iso);
  if (key === todayKey()) return '今天';
  if (key === dayKey(Date.now() - 86400000)) return '昨天';
  return new Date(iso).toLocaleDateString('zh-TW', { ...TZ, year: key.slice(0, 4) === todayKey().slice(0, 4) ? undefined : 'numeric', month: 'long', day: 'numeric', weekday: 'short' });
}
export const sameDay = (a, b) => !!a && !!b && dayKey(a) === dayKey(b);
/** 台北時間的日期＋時間 → ISO */
export const taipeiIso = (ymd, hm) => new Date(`${ymd}T${hm}:00+08:00`).toISOString();
export const slashDate = ymd => (ymd ? String(ymd).slice(0, 10).replace(/-/g, '/') : '');
export const monthDay = (ymd) => { const [, m, d] = String(ymd || '').slice(0, 10).split('-').map(Number); return m && d ? `${m}/${d}` : ''; };

// ───────── 文字 ─────────

export const money = v => (Number(v) ? Number(v).toLocaleString('en-US') : '0');
export const fileSize = bytes => (bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((bytes || 0) / 1024))} KB`);
export const LINE_LABEL = { bound: '已綁定', blocked: '已封鎖', none: '未綁定' };
export const LINE_TAG = { bound: 'mac-tag--green', blocked: 'mac-tag--red', none: 'mac-tag--orange' };
export const STATE_LABEL = { pending: '待移交', handed: '待接手', active: '客服負責' };
export const PAY_TAG = { overdue: 'mac-tag--red', today: 'mac-tag--orange', soon: 'mac-tag--orange', upcoming: 'mac-tag--blue', undated: '', bank: '', none: '', cleared: 'mac-tag--green', paid: 'mac-tag--green' };
export function payText(pay) {
  if (!pay) return '';
  if (pay.state === 'none') return '未設定';
  if (pay.state === 'cleared') return '已繳清';
  if (pay.state === 'undated') return '未定日期';
  if (pay.state === 'bank') return '待銀行撥款';
  return `${monthDay(pay.next.expectedDate)} ${pay.next.label}`;
}
export const CASE_TAG = { new: 'mac-tag--red', doing: 'mac-tag--blue', waiting: 'mac-tag--orange', done: 'mac-tag--green' };
export const NOTICE_STATUS = { scheduled: { label: '預約中', tag: 'mac-tag--blue' }, sending: { label: '發送中', tag: 'mac-tag--orange' }, done: { label: '已發送', tag: 'mac-tag--green' }, failed: { label: '未完成', tag: 'mac-tag--red' }, cancelled: { label: '已取消', tag: '' } };
export const RESULT_STATUS = { sent: { label: '成功', tag: 'mac-tag--green' }, failed: { label: '失敗', tag: 'mac-tag--red' }, uncertain: { label: '無法確定', tag: 'mac-tag--orange' }, skipped: { label: '未發送', tag: '' }, pending: { label: '等待中', tag: 'mac-tag--blue' }, sending: { label: '發送中', tag: 'mac-tag--blue' } };
export const LOG_LABEL = {
  send: '發送訊息', 'send-failed': '發送失敗', 'mark-handled': '標記已處理', 'mark-pending': '改為未回覆', purge: '刪除對話',
  'notice-create': '建立通知', 'notice-schedule': '預約通知', 'notice-sent': '通知發送完成', 'notice-failed': '通知未完成', 'notice-cancel': '取消預約', 'notice-retry': '重送通知',
  handover: '移交客服', 'handover-note': '補充交接', accept: '接手', assign: '指派負責客服', 'remind-pause': '暫停繳款提醒', 'remind-resume': '恢復繳款提醒', cancelled: '退戶', restored: '復原退戶',
  'case-create': '新增案件', 'case-update': '更新案件', 'todo-create': '新增待辦', 'todo-update': '修改待辦', 'todo-done': '完成待辦', 'todo-reopen': '重新開啟待辦', 'todo-delete': '刪除待辦',
  'note-add': '新增備註', 'note-delete': '刪除備註', 'doc-add': '提供文件', 'doc-notify': '通知文件', 'doc-notify-failed': '文件通知失敗', 'doc-remove': '移除文件', proof: '客戶上傳匯款證明', 'proof-dismiss': '略過匯款證明', ...PAYMENT_LOG_LABEL,
  settings: '修改設定', template: '修改範本', 'ai-suggest': 'AI 建議回覆', 'ai-polish': 'AI 潤稿', export: '匯出',
};
export const LOG_GROUPS = [
  { title: '訊息', value: ['send', 'send-failed', 'mark-handled', 'mark-pending', 'purge', 'ai-suggest', 'ai-polish'] },
  { title: '通知', value: ['notice-create', 'notice-schedule', 'notice-sent', 'notice-failed', 'notice-cancel', 'notice-retry'] },
  { title: '繳款', value: ['proof', 'proof-dismiss', ...Object.keys(PAYMENT_LOG_LABEL), 'remind-pause', 'remind-resume'] },
  { title: '交接', value: ['handover', 'handover-note', 'accept', 'assign', 'cancelled', 'restored'] },
  { title: '案件與待辦', value: ['case-create', 'case-update', 'todo-create', 'todo-update', 'todo-done', 'todo-reopen', 'todo-delete'] },
  { title: '備註與文件', value: ['note-add', 'note-delete', 'doc-add', 'doc-notify', 'doc-notify-failed', 'doc-remove'] },
  { title: '設定', value: ['settings', 'template', 'export'] },
];

// ───────── 檔案 ─────────

export const MAX_FILE_MB = 20;
const readBase64 = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
  reader.onerror = () => reject(new Error('讀取檔案失敗'));
  reader.readAsDataURL(blob);
});

const canvasBlob = (source, width, height, max, quality) => new Promise((resolve, reject) => {
  const scale = Math.min(1, max / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; // PNG 透明底轉 JPEG 會變黑
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('圖片處理失敗'))), 'image/jpeg', quality);
});

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法讀取圖片'));
    img.src = url;
  });
}

/** 擷取影片開頭的畫面；LINE 傳影片需要預覽圖，擷取不到就以檔案卡片傳送 */
function videoFrame(url) {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    const timer = setTimeout(() => reject(new Error('無法讀取影片')), 8000);
    const finish = (fn, value) => { clearTimeout(timer); fn(value); };
    Object.assign(video, { muted: true, playsInline: true, preload: 'auto' });
    video.onloadeddata = () => { video.currentTime = Math.min(0.1, (video.duration || 1) / 2); };
    video.onseeked = () => finish(resolve, video);
    video.onerror = () => finish(reject, new Error('無法讀取影片'));
    video.src = url;
  });
}

/** 照片縮到適合傳送的大小並轉成 JPEG（iPhone 的 HEIC 也能傳），同時產生預覽圖 */
export async function prepareFile(file) {
  const url = URL.createObjectURL(file);
  try {
    if (/^image\//.test(file.type) || /\.(heic|heif)$/i.test(file.name)) {
      try {
        const img = await loadImage(url);
        const [main, preview] = [await canvasBlob(img, img.naturalWidth, img.naturalHeight, 2400, 0.86), await canvasBlob(img, img.naturalWidth, img.naturalHeight, 640, 0.8)];
        return { name: file.name.replace(/\.[^.]*$/, '') + '.jpg', mime: 'image/jpeg', blob: main, preview };
      } catch { /* 瀏覽器無法解讀的格式：當一般檔案傳送 */ }
    } else if (file.type === 'video/mp4') {
      try {
        const video = await videoFrame(url);
        return { name: file.name, mime: file.type, blob: file, preview: await canvasBlob(video, video.videoWidth, video.videoHeight, 640, 0.8) };
      } catch { /* 沒有預覽圖 */ }
    }
    return { name: file.name, mime: file.type || 'application/octet-stream', blob: file, preview: null };
  } finally { URL.revokeObjectURL(url); }
}

/** 客戶自助頁上傳：上限較小，也不需要預覽圖 */
export async function portalFile(file) {
  const ready = await prepareFile(file);
  if (ready.blob.size > 10 * 1024 * 1024) throw new Error(`${file.name} 超過 10MB`);
  return { name: ready.name, mime: ready.mime, base64: await readBase64(ready.blob) };
}

export async function uploadCareFile(projectId, file) {
  const ready = await prepareFile(file);
  if (ready.blob.size > MAX_FILE_MB * 1024 * 1024) throw new Error(`${file.name} 超過 ${MAX_FILE_MB}MB`);
  const [base64, preview] = await Promise.all([readBase64(ready.blob), ready.preview ? readBase64(ready.preview) : null]);
  return careCall('upload', projectId, { name: ready.name, mime: ready.mime, base64, preview });
}

export async function assetToFile(asset) {
  const res = await fetch(asset.url);
  if (!res.ok) throw new Error('無法讀取檔案');
  return new File([await res.blob()], asset.name, { type: asset.mime });
}
