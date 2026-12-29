// 預約異動 LINE 通知：判斷一次寫入屬於哪個時機、有哪些變更
const { toTaipeiDateStr } = require('../bookingChangeNotify');

const CANCELLED = '取消';
const ACTIVE = '預約中';

// 前端 src/utils/bookingLineNotify.js 用同一組代碼
const EVENTS = ['customerCreate', 'customerCancel', 'adminUpdate', 'adminCancel', 'adminCreate'];

const text = value => String(value ?? '').trim();
const millis = value => (value && typeof value.toMillis === 'function' ? value.toMillis() : value ? new Date(value).getTime() : 0);
/** 舊資料的時段可能帶說明文字，只比對時間 */
const slotOf = value => text(value).match(/^\d{2}:\d{2}/)?.[0] || text(value);

// 重要變更：日期、時段、項目、方式（含子項目）；電話、備註、驗屋人員等不通知
const CHANGE_FIELDS = [
  ['appointmentDate', data => toTaipeiDateStr(data.appointmentDate) || ''],
  ['appointmentTimeSlot', data => slotOf(data.appointmentTimeSlot)],
  ['bookingType', data => text(data.bookingType)],
  ['inspectionMethod', data => text(data.inspectionMethod)],
  ['bookingSubOption', data => text(data.bookingSubOption)],
];

function changesOf(before, after) {
  const changes = {};
  for (const [key, read] of CHANGE_FIELDS) {
    const [from, to] = [read(before), read(after)];
    if (from !== to) changes[key] = { from, to };
  }
  return changes;
}

/** 回傳 { event, operator, changes }；不需要通知時為 null */
function classify(before, after) {
  if (!after || after.isTest === true || after.isDeleted === true) return null;

  // 同戶同一秒的新預約會覆蓋同一份文件，以預約代碼判斷是不是新的一筆
  if (!before || before.bookingCode !== after.bookingCode) {
    if (after.status !== ACTIVE) return null; // 後台補登已完成的舊紀錄
    return after.source === 'admin'
      ? { event: 'adminCreate', operator: text(after.createdByName), changes: {} }
      : { event: 'customerCreate', operator: '', changes: {} };
  }

  if (after.status === CANCELLED) {
    if (before.status === CANCELLED) return null;
    // 取消人只在這次取消有寫入時才採用，避免沿用復原前的舊值
    const recorded = millis(after.cancelledAt) !== millis(before.cancelledAt);
    if (recorded && after.cancelledSource === 'customer') return { event: 'customerCancel', operator: '', changes: {} };
    return { event: 'adminCancel', operator: text(recorded ? after.cancelledByName : after.lastModifiedByName), changes: {} };
  }

  const restored = before.status === CANCELLED;
  // 已完成的紀錄更正日期或項目，不影響之後的行程
  if (before.status !== ACTIVE && after.status !== ACTIVE) return null;
  const changes = changesOf(before, after);
  if (!restored && !Object.keys(changes).length) return null;
  return { event: 'adminUpdate', operator: text(after.lastModifiedByName), changes, ...(restored ? { restored: true } : {}) };
}

module.exports = { EVENTS, classify, slotOf };
