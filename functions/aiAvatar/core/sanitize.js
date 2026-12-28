// 工具輸出統一處理：移除機密欄位、把 Firestore 型別轉成純資料
// 任何工具回給模型或前端的內容都會經過這裡，各領域不必自行處理。

// 只比對欄位名稱；中文「密碼」也擋。lineId 是識別碼，不給模型也不顯示
const SECRET_KEY = /passw(or)?d|密碼|secret|token(?!Used|Quota|s$)|api_?key|private_?key|credential|activeSessionId|sessionId|channelAccess|金鑰|^lineId(Disabled)?$|^lineUserId$/i;

const taipei = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** Date → 'YYYY/MM/DD' 或 'YYYY/MM/DD HH:mm'（台灣時間 00:00 只顯示日期） */
function formatDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null;
  const [d, t] = taipei.format(date).split(' ');
  return t === '00:00' ? d.replace(/-/g, '/') : `${d.replace(/-/g, '/')} ${t}`;
}

function clean(value, depth = 0) {
  if (value === undefined || typeof value === 'function') return undefined;
  if (value === null || typeof value !== 'object') return typeof value === 'number' && !Number.isFinite(value) ? null : value;
  if (value instanceof Date) return formatDate(value);
  if (typeof value.toDate === 'function') return formatDate(value.toDate());
  if (depth > 8) return null;
  if (Array.isArray(value)) return value.map(v => clean(v, depth + 1)).filter(v => v !== undefined);
  if (typeof value.path === 'string' && typeof value.get === 'function') return value.path; // DocumentReference
  const out = {};
  for (const [k, v] of Object.entries(value)) {
    if (SECRET_KEY.test(k)) continue;
    const c = clean(v, depth + 1);
    if (c !== undefined) out[k] = c;
  }
  return out;
}

/** 使用者在訊息裡直接打出的密碼（英數字）遮蔽；新密碼一律在預覽卡輸入 */
const maskSecrets = text => String(text || '').replace(/((?:密碼|password)[\s:：,，]*(?:是|為|改成|改為|改|設成|設為|設定為|設定成|設|換成)?[\s:：「『"']*)([\x21-\x7e]{4,})/gi, '$1••••');

module.exports = { maskSecrets, clean, formatDate, SECRET_KEY };
