// 繳款紀錄：欄位規則、差異與文字（純函式）。狀態判定在 utils/paymentRecordStatus.js
// 金額單位一律為元；date／amount 只存實繳，expectedDate／expectedAmount 是預計；interest 是金額裡的利息。

const { isValidYmd, isPaidRecord, isPlannedRecord, paymentPeriodLabel, paymentRecordVersion } = require('../utils/paymentRecordStatus');

const FIELDS = ['period', 'note', 'expectedDate', 'expectedAmount', 'date', 'amount', 'interest'];
const FIELD_LABEL = { period: '期別', note: '備註', expectedDate: '預計日', expectedAmount: '預計金額', date: '繳款日', amount: '實繳金額', interest: '其中利息' };
const PERIOD_MAX = 60;
const NOTE_MAX = 500;
const MAX_YUAN = 10_000_000_000;

/** 使用者看得懂的錯誤；API 轉成 invalid-argument，Excel 匯入則列在該列 */
class RecordError extends Error {}

const text = value => String(value ?? '').trim();
const isBlank = value => value === null || value === undefined || value === '';
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const newRecordId = () => `pr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

function dateOf(value, label) {
  if (isBlank(value)) return null;
  if (!isValidYmd(value)) throw new RecordError(`${label}不正確`);
  return String(value);
}

function amountOf(value, label, { zero = false } = {}) {
  if (isBlank(value)) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || (n === 0 && !zero) || n > MAX_YUAN) throw new RecordError(`${label}須為${zero ? '' : '大於 0 的'}整數`);
  return n;
}

/**
 * 套用修改並檢查。patch 有帶的欄位才會改；帶空值代表清除。
 * @param {object|null} current 既有紀錄；null 代表新增
 * @param {object} patch FIELDS 的部分欄位
 * @param {{ nowIso: string, by: string, file?: object|null, source?: string, loan?: object|null }} options file 未帶代表不變
 */
function mergeRecord(current, patch, { nowIso, by, file, source, loan }) {
  const next = { ...(current || { id: newRecordId(), date: '', amount: null, note: '', file: null, createdAt: nowIso }) };
  if (has(patch, 'period')) next.period = text(patch.period).slice(0, PERIOD_MAX);
  if (has(patch, 'note')) next.note = text(patch.note).slice(0, NOTE_MAX);
  if (has(patch, 'expectedDate')) next.expectedDate = dateOf(patch.expectedDate, FIELD_LABEL.expectedDate);
  if (has(patch, 'expectedAmount')) next.expectedAmount = amountOf(patch.expectedAmount, FIELD_LABEL.expectedAmount);
  if (has(patch, 'date')) next.date = dateOf(patch.date, FIELD_LABEL.date) || '';
  if (has(patch, 'amount')) next.amount = amountOf(patch.amount, FIELD_LABEL.amount);
  if (has(patch, 'interest')) {
    const interest = amountOf(patch.interest, FIELD_LABEL.interest, { zero: true });
    if (interest) next.interest = interest; else delete next.interest;
  }
  if (file !== undefined) next.file = file;
  if (loan) next.loan = loan;

  if (!!next.date !== (next.amount !== null && next.amount !== undefined)) throw new RecordError('繳款日和實繳金額要一起填');
  const paid = isPaidRecord(next);
  if (!paid) {
    if (!isValidYmd(next.expectedDate) && !(Number(next.expectedAmount) > 0)) throw new RecordError('預計日和預計金額至少要填一個');
    if (next.file) throw new RecordError('預計的紀錄不能有憑證，請先移除憑證');
    next.planSource = source || next.planSource || 'manual';
  } else if (source) next.planSource = source;
  if ((next.interest || 0) > (Number(paid ? next.amount : next.expectedAmount) || 0)) throw new RecordError('利息不可大於金額');

  const wasPaid = !!current && isPaidRecord(current);
  if (paid && !wasPaid) Object.assign(next, { paidAt: nowIso, paidBy: by });
  else if (!paid && (wasPaid || !current)) Object.assign(next, { paidAt: null, paidBy: null });
  next.updatedAt = nowIso;
  return next;
}

const fileIdOf = record => record?.file?.fileId || null;
const sameContent = (a, b) => (!a && !b) || (!!a && !!b && paymentRecordVersion(a) === paymentRecordVersion(b) && fileIdOf(a) === fileIdOf(b));

/** 兩份清單的差異；沒有 id 的舊資料無法對應，不列入 */
function diffRecords(before, after) {
  const list = value => (Array.isArray(value) ? value : []).filter(r => r && r.id);
  const next = new Map(list(after).map(r => [r.id, r]));
  const seen = new Set();
  const changes = [];
  for (const r of list(before)) {
    seen.add(r.id);
    const now = next.get(r.id) || null;
    if (!sameContent(r, now)) changes.push({ id: r.id, before: r, after: now });
  }
  for (const r of next.values()) if (!seen.has(r.id)) changes.push({ id: r.id, before: null, after: r });
  return changes;
}

/** 修改或刪除「已繳」：要填原因。補上原本沒有的憑證不算修改 */
function touchesPaid({ before, after }) {
  if (!before || isPlannedRecord(before)) return false;
  if (!after) return true;
  if (paymentRecordVersion(before) !== paymentRecordVersion(after)) return true;
  return !!fileIdOf(before) && fileIdOf(before) !== fileIdOf(after);
}

const money = value => Number(value).toLocaleString('en-US');
const slash = value => (value ? String(value).replace(/-/g, '/') : '');
function valueText(field, value) {
  if (isBlank(value)) return '空白';
  if (['expectedAmount', 'amount', 'interest'].includes(field)) return money(value);
  return ['expectedDate', 'date'].includes(field) ? slash(value) : text(value);
}

const labelOf = record => paymentPeriodLabel(record) || '款項';
function recordText(record) {
  const amount = isPaidRecord(record) ? record.amount : record.expectedAmount;
  return [labelOf(record), isPaidRecord(record) ? `${slash(record.date)} 已繳` : slash(record.expectedDate), amount ? `${money(amount)} 元` : ''].filter(Boolean).join(' ');
}

const changedFields = (before, after) => FIELDS.filter(f => text(before?.[f]) !== text(after?.[f]));

function changeText({ before, after }) {
  if (!before) return `新增 ${recordText(after)}`;
  if (!after) return `刪除 ${recordText(before)}`;
  const parts = changedFields(before, after).map(f => `${FIELD_LABEL[f]} ${valueText(f, before[f])} → ${valueText(f, after[f])}`);
  if (fileIdOf(before) !== fileIdOf(after)) parts.push(!after.file ? '移除憑證' : (before.file ? '更換憑證' : '加入憑證'));
  return `${labelOf(before)}：${parts.join('、')}`;
}

function summaryOf(changes) {
  const lines = changes.slice(0, 6).map(changeText);
  if (changes.length > 6) lines.push(`另有 ${changes.length - 6} 筆`);
  return lines.join('\n');
}

module.exports = {
  FIELDS, FIELD_LABEL, RecordError, text, isBlank, newRecordId, mergeRecord, diffRecords, sameContent, touchesPaid, fileIdOf, changedFields, changeText, summaryOf, labelOf, recordText, money,
};
