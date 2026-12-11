// 前台可預約時段：單一時段對某方式／子選項的剩餘名額（bookingApi getAvailableSlots 用）。
// 回傳 null＝不列給客戶（沒勾這個方式或名額 0）；內部代填（isDevBypass）一律列出，沒有名額回 0。
// 前端 src/utils/batchQuotaHealth.js 的 slotRemaining 是同一套規則，改這裡要一起改。
// counts：{ total: 時段已約數, ofMethod(方式): 已約數, ofSub(子選項): 已約數 }
function slotRemaining(slotInfo, bookingMethod, subOption, counts, isDevBypass = false) {
  if (!slotInfo || !Array.isArray(slotInfo.methods) || !slotInfo.methods.includes(bookingMethod)) return null;
  const closed = isDevBypass ? 0 : null;
  const maxCapacity = slotInfo.maxCapacity;

  // 1. 子選項有設定名額（含 0）：用子選項名額
  if (subOption && slotInfo.subOptionLimits && subOption in slotInfo.subOptionLimits) {
    const subCap = slotInfo.subOptionLimits[subOption] ?? 0;
    if (subCap === 0) return closed;
    return Math.max(0, subCap - counts.ofSub(subOption));
  }

  // 2. 子選項未設定名額、有時段總名額上限：共用上限的剩餘部分
  if (subOption && maxCapacity) {
    let totalSubOptionBookings = 0;
    for (const sub in slotInfo.subOptionLimits || {}) totalSubOptionBookings += counts.ofSub(sub);
    return Math.max(0, maxCapacity - totalSubOptionBookings);
  }

  // 3. 方式有設定名額（含 0）：用方式名額，另受時段總名額上限限制
  if (slotInfo.methodLimits?.[bookingMethod] !== undefined) {
    const methodCap = slotInfo.methodLimits[bookingMethod] || 0;
    if (!(methodCap > 0)) return closed;
    let remaining = Math.max(0, methodCap - counts.ofMethod(bookingMethod));
    if (maxCapacity) {
      let totalAssignedBookings = 0;
      let totalAssignedCapacity = 0;
      for (const method in slotInfo.methodLimits) {
        const cap = slotInfo.methodLimits[method] || 0;
        if (cap > 0) {
          totalAssignedCapacity += cap;
          totalAssignedBookings += counts.ofMethod(method);
        }
      }
      if (totalAssignedCapacity > maxCapacity) {
        remaining = Math.min(remaining, Math.max(0, maxCapacity - totalAssignedBookings));
      }
    }
    return remaining;
  }

  // 4. 方式未設定名額（不限）：用時段名額，與送出預約的檢查一致；
  //    舊資料若另有時段總名額上限，取較低者（以前這種時段會被整個跳過，客戶看不到）
  const cap = slotInfo.capacity || 0;
  if (cap === 0) return closed;
  let remaining = Math.max(0, cap - counts.total);
  if (maxCapacity) remaining = Math.min(remaining, Math.max(0, maxCapacity - counts.total));
  return remaining;
}

module.exports = { slotRemaining };
