// 預約系統的開放狀態：總開關（projects.isPublished）與定時開關。關閉時批次就算開放中，客戶也無法預約。
// system：projects 文件的 { isPublished, enableScheduledPublish, publishStartTime, publishEndTime }；null 代表尚未讀到，不判斷。

export function toMs(value) {
  if (!value) return null;
  if (typeof value.toDate === 'function') return value.toDate().getTime();
  const seconds = value.seconds ?? value._seconds;
  const ms = typeof seconds === 'number' ? seconds * 1000 : new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/** 指定時間客戶會被系統擋下的原因：'off' 總開關關閉、'schedule' 不在定時開關的時間內、null 開放中 */
export function systemClosedReason(system, atMs = Date.now()) {
  if (!system) return null;
  if (system.isPublished !== true) return 'off';
  if (!system.enableScheduledPublish) return null;
  const start = toMs(system.publishStartTime);
  const end = toMs(system.publishEndTime);
  return (start && atMs < start) || (end && atMs > end) ? 'schedule' : null;
}

/** 客戶最快可預約這個批次的時間：開放中為現在、未開始為開放時間；已截止或沒設定時間為 null */
export function batchOpenAt(batch, nowMs = Date.now()) {
  if (batch.openOverride === 'open') return nowMs;
  if (batch.openOverride === 'closed') return null;
  const start = toMs(batch.applicationStart);
  const end = toMs(batch.applicationEnd);
  if (!start || (end && nowMs > end)) return null;
  return Math.max(start, nowMs);
}

/** 批次管理頂端橫條：有開放中或未開始的批次會被系統擋下時，回傳原因 */
export function blockedBatchesReason(batches, system, nowMs = Date.now()) {
  const reasons = batches.map(batch => {
    const at = batchOpenAt(batch, nowMs);
    return at === null ? null : systemClosedReason(system, at);
  });
  return ['off', 'schedule'].find(reason => reasons.includes(reason)) || null;
}
