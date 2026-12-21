/**
 * 預約改期紀錄（appointments.scheduleHistory，後端 functions/bookingScheduleHistory.js 寫入）
 * 每筆：{ id, at, by, fromDate, fromTime, fromStatus, toDate, toTime, restored? }
 */
import { buildBookingChanges, toTaipeiDateStr } from './bookingChanges.js';

const AT_FORMAT = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Taipei', dateStyle: 'short', timeStyle: 'short' });

export const scheduleText = (date, time) => [String(date || '').replace(/-/g, '/'), time].filter(Boolean).join(' ') || '—';

/** 給列表顯示：最新的在最前面；canRestore＝還原後會和目前不同 */
export function scheduleHistoryRows(history, { date, timeSlot } = {}) {
  const currentDate = toTaipeiDateStr(date);
  return (Array.isArray(history) ? history : []).filter((e) => e?.id).map((entry) => {
    const at = new Date(entry.at);
    return {
      entry,
      at: isNaN(at.getTime()) ? '' : AT_FORMAT.format(at).replace(/-/g, '/'),
      from: scheduleText(entry.fromDate, entry.fromTime),
      to: scheduleText(entry.toDate, entry.toTime),
      canRestore: !!entry.fromDate && (entry.fromDate !== currentDate || (!!entry.fromTime && entry.fromTime !== timeSlot)),
    };
  }).reverse();
}

/** 還原會造成的異動：[{ field, before, after }] */
export const scheduleRestoreChanges = (entry, { date, timeSlot } = {}) => buildBookingChanges(
  { appointmentDate: date, appointmentTimeSlot: timeSlot },
  { appointmentDate: entry.fromDate, ...(entry.fromTime ? { appointmentTimeSlot: entry.fromTime } : {}) },
);
