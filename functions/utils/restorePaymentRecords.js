// 復原退戶時合併繳款紀錄（純函式）

function toMillis(value) {
  if (!value) return null;
  if (typeof value.toMillis === 'function') return value.toMillis();
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

// 退戶實際發生的時間：文件 ID 結尾的時間（UTC）建立後不會變；
// 退戶日期可由人工回填或修改，只作為沒有時間的舊文件的退路
function cancellationEventMillis({ id, data }) {
  const match = String(id || '').match(/_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (match) {
    const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
    return Date.UTC(year, month - 1, day, hour, minute, second);
  }
  return toMillis(data?._cancellationMeta?.cancellationDate) ?? toMillis(data?.cancellationDate);
}

function latestCancellationMillis(cancellations) {
  const times = (cancellations || []).map(cancellationEventMillis).filter(ms => ms !== null);
  return times.length > 0 ? Math.max(...times) : null;
}

/**
 * 復原退戶：以備份為主，只補上該戶最近一次退戶之後才新增的紀錄。
 * 舊版退戶沒有清除繳款紀錄，戶別上可能留有其他買方的金額；沒有 createdAt 的紀錄無法判斷歸屬，一律不保留。
 */
function mergeRestoredPaymentRecords(backupRecords, currentRecords, latestCancellationMs) {
  const backup = Array.isArray(backupRecords) ? backupRecords.filter(Boolean) : [];
  const current = Array.isArray(currentRecords) ? currentRecords.filter(Boolean) : [];
  const backupIds = new Set(backup.map(r => r.id));
  const addedAfterCancellation = current.filter((record) => {
    if (backupIds.has(record.id)) return false;
    const createdMs = toMillis(record.createdAt);
    return createdMs !== null && latestCancellationMs != null && createdMs > latestCancellationMs;
  });
  return [...backup, ...addedAfterCancellation];
}

module.exports = { cancellationEventMillis, latestCancellationMillis, mergeRestoredPaymentRecords };
