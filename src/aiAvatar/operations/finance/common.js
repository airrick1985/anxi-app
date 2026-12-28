import { runRows, sameValue } from '../../registry';

export const has = (object, key) => object?.[key] !== undefined && object[key] !== null;
export const field = (key, label, before, after, type = 'text', extra = {}) => ({ key, label, before: before ?? null, after: after ?? null, type, ...extra });
/** 列上使用者最後確認的值 */
export const afterOf = row => Object.fromEntries((row.fields || []).map(f => [f.key, f.after]));
export const changedKeys = row => (row.fields || []).filter(f => !sameValue(f.before, f.after)).map(f => f.key);
export const conflict = () => new Error('資料已被其他人修改，請重新查詢');

/** 逐筆執行。fn 回傳 { text?: 成功訊息, undo?: 復原用的一步 } */
export async function execute(rows, fn, options) {
  const { applied, failed, done } = await runRows(rows, fn, options);
  // runRows 在 fn 回傳物件時用 describeRow 當訊息；有自訂訊息就換掉
  const out = { applied: applied.map((text, i) => done[i].result?.text || text), failed };
  const steps = done.map(d => d.result?.undo).filter(Boolean);
  if (steps.length) out.undo = { steps };
  return out;
}

/** 依相反順序復原；遇到已被改過的就停下並回報 */
export async function undoSteps(undo, fn) {
  const failed = [];
  for (const step of [...(undo?.steps || [])].reverse()) {
    try { await fn(step); } catch (e) { failed.push(`${step.title || ''}：${e?.message || '復原失敗'}`); }
  }
  return failed.length ? { ok: false, message: failed.join('；') } : { ok: true };
}

/** Timestamp 等無法放進 JSON 的欄位拿掉，復原時由儲存函式重新產生 */
export const plain = ({ id, createdAt, updatedAt, ...data } = {}) => JSON.parse(JSON.stringify(data));
