// AI 助理：前端操作登記中心
// 後端 functions/aiAvatar/domains/<領域> 定義「有哪些操作、要什麼權限」；這裡負責「怎麼預覽、怎麼儲存」，兩邊用同一個操作代號。
//
// src/aiAvatar/operations/<領域>.js：
//   export default {
//     'sales.update_unit': {
//       async prepare({ items, projectId, projectName, user, sessionId, loadFile }) → {
//         // loadFile(附件編號) → File：對話中上傳的圖片或 PDF（prepare、execute 都可用）
//         rows: [{
//           key,                       // 唯一值，例如文件 ID
//           title,                     // 這一筆是什麼，例如「A-3」
//           subtitle?,                 // 例如買方姓名
//           fields: [{ key, label, before, after, type, options?, unit?, required?, editable? }],
//             // type：text | textarea | number | date(YYYY-MM-DD) | datetime(YYYY-MM-DD HH:mm) | select | multiselect | boolean
//             // before／after 用純資料（日期用字串）；editable 預設 true；options 可為字串或 { title, value }
//           blocked?,                  // 不能執行的原因（文字）；這一筆不會執行
//           data?,                     // 執行時需要的其他資料，須可 JSON 序列化
//         }],
//         warnings?: ['…'],            // 會影響什麼，例如「會同步更新報價系統」
//         highRisk?: true,             // 依實際內容提高風險（需輸入登入密碼）
//         irreversible?: true,         // 依實際內容判定無法復原
//       },
//       async execute({ rows, items, projectId, projectName, user, onProgress }) → {
//         applied: ['A-3：狀態 可售 → 小訂'], failed: ['A-5：資料已被其他人修改'],
//         undo?,                       // 復原需要的資料（純 JSON，含改前的值）；無法復原就不要給
//         followUp?,                   // 執行後要開啟的既有視窗，例如銷控狀態通知
//       },
//       async undo({ undo, projectId, user }) → { ok, message? }
//     },
//   }
//
// 規則：
// - prepare 找不到對象、資料不完整時直接 throw new Error('給使用者看的中文訊息')；框架會轉告 AI 修正。
// - rows 傳進 execute 時只剩使用者勾選的，fields[].after 是使用者在卡片上改過的最終值；要重新驗證，不能假設等於 prepare 的值。
// - execute 執行前要重新讀取現況，與 before 不同就放進 failed（用 sameValue 比對），避免蓋掉別人的修改。
// - 儲存一律呼叫頁面使用的同一支函式（src/api.js 或抽出的共用函式），不可另寫一套。
// - 逐筆執行時個別失敗不中斷，成功與失敗分開回報。
// - undo 也要先確認現況仍是當時改後的值，否則回 { ok: false, message }。

const LOADERS = {
  sales: () => import('./operations/sales.js'),
  finance: () => import('./operations/finance.js'),
  booking: () => import('./operations/booking.js'),
  inspection: () => import('./operations/inspection.js'),
  leads: () => import('./operations/leads.js'),
  customer: () => import('./operations/customer.js'),
  admin: () => import('./operations/admin.js'),
};

export async function loadOperation(operationId) {
  const loader = LOADERS[String(operationId).split('.')[0]];
  const operation = loader ? (await loader()).default?.[operationId] : null;
  if (!operation) throw new Error('這項操作尚未支援');
  return operation;
}

const isEmpty = v => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length);

/** 空值（null／undefined／空字串／空陣列）視為相同；陣列與物件比內容 */
export function sameValue(a, b) {
  if (isEmpty(a) && isEmpty(b)) return true;
  if (isEmpty(a) || isEmpty(b)) return false;
  if (typeof a === 'object' || typeof b === 'object') return JSON.stringify(a) === JSON.stringify(b);
  if (typeof a === 'number' || typeof b === 'number') return Number(a) === Number(b);
  return String(a) === String(b);
}

/** 顯示用文字 */
export function displayValue(field, value) {
  if (isEmpty(value)) return '—';
  if (field?.type === 'boolean' || typeof value === 'boolean') return value ? '是' : '否';
  const titleOf = v => {
    const o = (field?.options || []).find(x => (typeof x === 'object' ? x.value : x) === v);
    return typeof o === 'object' ? o.title : String(v);
  };
  if (Array.isArray(value)) return value.map(titleOf).join('、');
  if (typeof value === 'number') return `${value.toLocaleString('zh-TW', { maximumFractionDigits: 6 })}${field?.unit ? ` ${field.unit}` : ''}`;
  if (field?.type === 'date' || field?.type === 'datetime') return String(value).replace(/-/g, '/');
  return field?.options ? titleOf(value) : String(value);
}

export const changedFields = row => (row.fields || []).filter(f => !sameValue(f.before, f.after));

/** 「A-3：狀態 可售 → 小訂；成交價 — → 3,450 萬」 */
export function describeRow(row) {
  const parts = changedFields(row).map(f => `${f.label} ${displayValue(f, f.before)} → ${displayValue(f, f.after)}`);
  return `${row.title}${parts.length ? `：${parts.join('；')}` : ''}`;
}

/** 逐筆執行：個別失敗不中斷，回傳 { applied, failed, done }；done 為成功的列，供組 undo 使用 */
export async function runRows(rows, fn, { onProgress } = {}) {
  const applied = []; const failed = []; const done = [];
  for (const [i, row] of rows.entries()) {
    onProgress?.(`${i + 1} / ${rows.length}`);
    try {
      const result = await fn(row, i);
      applied.push(typeof result === 'string' ? result : describeRow(row));
      done.push({ row, result });
    } catch (e) {
      failed.push(`${row.title}：${e?.message || '執行失敗'}`);
    }
  }
  return { applied, failed, done };
}
