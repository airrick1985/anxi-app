/**
 * 戶別資料總表：框選多格修改的整理（去重、確認文字、依戶合併、日期值）與還原上一步
 *
 * 一格變更：{ docId, colId, field, headerName, unitId, oldValue, newValue, value }
 *   newValue＝AG Grid 事件帶的值；value＝要寫入的值（銷售人員已解析成陣列等）
 * 還原的一格：{ docId, colId, field, headerName, unitId, before, after }
 *   before＝寫入前 Firestore 的原始值（欄位不存在＝FIELD_MISSING）；after＝實際寫入的值（日期為 Date）
 */
import { parseDateInput } from './dateInput.js';

// 表頭全選開關寫入後同步畫面用的 setDataValue 來源：已寫入，onCellValueChanged 不再收集
export const SYNCED_EDIT_SOURCE = 'householdSynced';

// Firestore 一個 batch 上限 500 筆寫入，留餘裕
export const WRITE_CHUNK = 400;

// 與 api.js updateHouseholdData 相同的日期欄
export const HOUSEHOLD_DATE_FIELDS = ['initialInspectionDate', 'reInspectionDate', 'statusDate', 'appropriationDate', 'handoverDate'];

// 還原堆疊上限（步）
export const UNDO_LIMIT = 20;

// 寫入前欄位不存在：還原時要刪除欄位（deleteField），不能寫成 null
export const FIELD_MISSING = Symbol('fieldMissing');

export const isEmptyEditValue = (v) =>
  v === null || v === undefined || (typeof v === 'string' && v.trim() === '') || (Array.isArray(v) && v.length === 0);

/** 同一格（docId + colId）只留一筆：保留最早的 oldValue、最後的新值；改回原值的格子不算變更 */
export function dedupeCellChanges(changes) {
  const byCell = new Map();
  for (const c of changes) {
    const key = `${c.docId}\u0000${c.colId}`;
    const prev = byCell.get(key);
    byCell.set(key, prev ? { ...c, oldValue: prev.oldValue } : c);
  }
  return [...byCell.values()].filter(c => !Object.is(c.newValue, c.oldValue));
}

/** 依欄位分組計數，順序同第一次出現 */
export function groupByColumn(changes) {
  const byCol = new Map();
  for (const c of changes) {
    const g = byCol.get(c.colId);
    if (g) g.count += 1;
    else byCol.set(c.colId, { colId: c.colId, headerName: c.headerName || c.field || c.colId, count: 1 });
  }
  return [...byCol.values()];
}

/** 確認文字：一欄「要修改『欄名』N 筆資料」、多欄「要修改 M 個欄位共 N 筆資料」；verb：修改／清空／還原 */
export function buildConfirmMessage(columns, verb = '修改') {
  const total = columns.reduce((sum, c) => sum + c.count, 0);
  if (columns.length === 1) return `要${verb}『${columns[0].headerName}』${total} 筆資料，確定嗎？`;
  return `要${verb} ${columns.length} 個欄位共 ${total} 筆資料，確定嗎？`;
}

/** 對話框要顯示的內容；mode：edit／clear（新值全空）／undo */
export function summarizeCellChanges(changes) {
  const columns = groupByColumn(changes);
  const clearing = changes.length > 0 && changes.every(c => isEmptyEditValue(c.value));
  return { columns, mode: clearing ? 'clear' : 'edit', message: buildConfirmMessage(columns, clearing ? '清空' : '修改') };
}

export function summarizeUndoCells(cells) {
  const columns = groupByColumn(cells);
  return { columns, mode: 'undo', message: buildConfirmMessage(columns, '還原') };
}

/**
 * 日期欄的值 → Date（當地午夜）／null（清空）／undefined（無法辨識，不寫入）
 * 文字用日期輸入框同一套解析（2026/12/1、2026-12-01、民國 115/12/1…），不用 new Date 猜，避免「12」變成 2001 年
 */
export function normalizeDateValue(value) {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : value;
  if (typeof value?.toDate === 'function') {
    const d = value.toDate();
    return d instanceof Date && !Number.isNaN(d.getTime()) ? d : undefined;
  }
  if (typeof value !== 'string') return undefined;
  const s = value.trim();
  if (!s) return null;
  const parsed = parseDateInput(s);
  if (parsed !== undefined) return parsed;
  // ISO 含時間（例 2026-12-01T00:00:00.000Z）
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  return undefined;
}

/**
 * 依戶合併成 batchUpdateHouseholds 的格式；日期欄有效轉 toTimestamp(Date)、空值 null，無法辨識的放進 skipped
 * written＝會寫入的格子，after 為寫入的值（日期為 Date，供還原比對）
 * @returns {{ updates: {docId: string, data: object}[], skipped: object[], written: object[] }}
 */
export function buildHouseholdUpdates(changes, { toTimestamp = (d) => d, dateFields = HOUSEHOLD_DATE_FIELDS } = {}) {
  const byDoc = new Map();
  const skipped = [];
  const written = [];
  for (const c of changes) {
    let after = c.value;
    let value = after;
    if (dateFields.includes(c.field)) {
      after = normalizeDateValue(c.value);
      if (after === undefined) {
        skipped.push(c);
        continue;
      }
      value = after === null ? null : toTimestamp(after);
    }
    if (!byDoc.has(c.docId)) byDoc.set(c.docId, {});
    byDoc.get(c.docId)[c.field] = value;
    written.push({ ...c, after });
  }
  return { updates: [...byDoc].map(([docId, data]) => ({ docId, data })), skipped, written };
}

/** 分批呼叫 write（回傳 { status }）；任一批失敗就丟錯，之前的批次已寫入 */
export async function writeInChunks(updates, write, size = WRITE_CHUNK) {
  for (let i = 0; i < updates.length; i += size) {
    const res = await write(updates.slice(i, i + size));
    if (res?.status !== 'success') throw new Error(res?.message || '寫入失敗');
  }
}

// ───────────── 還原上一步 ─────────────

/** 讀文件欄位的原始值；field 可為 Firestore dot path（customBatches.交屋）；不存在回 FIELD_MISSING */
export function readStoredField(doc, field) {
  let cur = doc;
  for (const key of String(field).split('.')) {
    if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, key)) return FIELD_MISSING;
    cur = cur[key];
  }
  return cur;
}

const isEmptyStored = (v) => v === null || v === undefined || v === FIELD_MISSING;

// Date／Firestore Timestamp → 毫秒；其他回 undefined
const toMillis = (v) => {
  if (v instanceof Date) return v.getTime();
  if (typeof v?.toMillis === 'function') return v.toMillis();
  if (typeof v?.toDate === 'function') return v.toDate().getTime();
  return undefined;
};

/** 兩個存放值是否相同：日期比毫秒、陣列／物件逐項比，null／undefined／不存在都視為空 */
export function sameStoredValue(a, b) {
  if (isEmptyStored(a) || isEmptyStored(b)) return isEmptyStored(a) && isEmptyStored(b);
  const ta = toMillis(a);
  const tb = toMillis(b);
  if (ta !== undefined || tb !== undefined) return ta !== undefined && tb !== undefined && Object.is(ta, tb);
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameStoredValue(x, b[i]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys].every(k => sameStoredValue(a[k], b[k]));
  }
  return Object.is(a, b);
}

/** 目前值仍等於當初寫入的 after 才還原；之後被改過（別人或其他管道）或該戶已不存在的略過，避免蓋掉別人的修改 */
export function splitUndoCells(cells, docsById) {
  const restorable = [];
  const changed = [];
  for (const c of cells) {
    const doc = docsById.get(c.docId);
    if (doc && sameStoredValue(readStoredField(doc, c.field), c.after)) restorable.push(c);
    else changed.push(c);
  }
  return { restorable, changed };
}

/** 還原的寫入內容：依戶合併；before 為 Date 轉 toTimestamp，原本不存在寫 deleteValue（deleteField()） */
export function buildUndoUpdates(cells, { toTimestamp = (d) => d, deleteValue = null } = {}) {
  const byDoc = new Map();
  for (const c of cells) {
    const { before } = c;
    const value = before === FIELD_MISSING ? deleteValue : (before instanceof Date ? toTimestamp(before) : before);
    if (!byDoc.has(c.docId)) byDoc.set(c.docId, {});
    byDoc.get(c.docId)[c.field] = value;
  }
  return [...byDoc].map(([docId, data]) => ({ docId, data }));
}

/** 推進還原堆疊（回傳新陣列），超過上限丟最舊的 */
export function pushUndoStep(stack, step, limit = UNDO_LIMIT) {
  const next = [...stack, step];
  return next.length > limit ? next.slice(next.length - limit) : next;
}
