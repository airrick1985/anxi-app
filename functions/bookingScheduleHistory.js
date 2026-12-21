/**
 * 預約改期紀錄（appointments.scheduleHistory）與還原
 * 每筆：{ id, at, by, fromDate, fromTime, fromStatus, toDate, toTime, restored? }
 * 日期存台灣日期字串 yyyy-MM-dd、at 存 ISO 字串：經 Cloud Function 或直讀 Firestore 到前端都是同一種格式。
 */
const { randomUUID } = require("crypto");

// 存在預約文件內、會跟著時間表一起讀取，只留最近幾筆
const MAX_ENTRIES = 20;

const listOf = (history) => (Array.isArray(history) ? history : []);

/** 新增一筆改期紀錄；回傳 { entry, history } */
function appendScheduleHistory(history, { by, from, to, restored = false }) {
  const entry = {
    id: randomUUID(),
    at: new Date().toISOString(),
    by: by || "",
    fromDate: from.date || "",
    fromTime: from.time || "",
    fromStatus: from.status || "",
    toDate: to.date || "",
    toTime: to.time || "",
    ...(restored ? { restored: true } : {}),
  };
  return { entry, history: [...listOf(history), entry].slice(-MAX_ENTRIES) };
}

const findScheduleHistory = (history, id) => listOf(history).find((e) => e && e.id === id) || null;

const TAIPEI_NOW = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Taipei", dateStyle: "short", timeStyle: "short",
});
const DAILY_COMPLETE_TIME = "20:10"; // dailyAppointmentStatusUpdate 執行時間

/**
 * 還原到 fromDate 時的狀態：未來＝預約中、過去＝已完成、今天＝當時的狀態。
 * 每日排程只處理當天且一天一次，過去日期（或當天排程跑完後）留在預約中就不會再變，所以直接算已完成。
 */
function restoredStatus(entry, now = new Date()) {
  const [today, time] = TAIPEI_NOW.format(now).split(" ");
  if (entry.fromDate > today) return "預約中";
  if (entry.fromDate < today || time >= DAILY_COMPLETE_TIME) return "已完成";
  return entry.fromStatus === "已完成" ? "已完成" : "預約中";
}

module.exports = { MAX_ENTRIES, appendScheduleHistory, findScheduleHistory, restoredStatus };
