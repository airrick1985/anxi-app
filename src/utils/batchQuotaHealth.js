// 預約批次名額檢查：找出客戶在前台會看到「無可預約日期」的批次／方式／子選項。
// 時段是否列出與剩餘名額的算法與後端 functions/utils/slotRemaining.js 相同，
// 後端改名額規則時這裡要一起改。純函式，資料由呼叫端提供。
import { inQuotaScope, totalQuotaFor } from './bookingQuotaTest.js';

// 預約項目的方式清單 → 客戶實際要選的組合（方式有子選項時一定要選子選項）
export function quotaTargets(menuMethods = []) {
  const targets = [];
  for (const { method, subOptions } of menuMethods || []) {
    if (!method) continue;
    if (subOptions?.length) {
      for (const subOption of subOptions) targets.push({ method, subOption, label: `${method}－${subOption}` });
    } else {
      targets.push({ method, subOption: '', label: method });
    }
  }
  return targets;
}

// 單一時段對某方式／子選項的剩餘名額；null＝前台不會列出這個時段（沒勾這個方式，或名額 0）
// 規則與後端 functions/utils/slotRemaining.js 相同（scripts/tests 有逐項比對）
export function slotRemaining(slot, method, subOption, counts) {
  if (!slot || !Array.isArray(slot.methods) || !slot.methods.includes(method)) return null;
  const subLimits = slot.subOptionLimits;
  const methodLimits = slot.methodLimits;
  const { total = 0, byMethod = {}, bySub = {} } = counts || {};

  if (subOption && subLimits && subOption in subLimits) {
    const cap = subLimits[subOption] ?? 0;
    if (cap === 0) return null;
    return Math.max(0, cap - (bySub[subOption] || 0));
  }
  if (subOption && slot.maxCapacity) {
    let used = 0;
    for (const sub in subLimits || {}) used += bySub[sub] || 0;
    return Math.max(0, slot.maxCapacity - used);
  }
  if (methodLimits?.[method] !== undefined) {
    const methodCap = methodLimits[method] || 0;
    if (!(methodCap > 0)) return null;
    let remaining = Math.max(0, methodCap - (byMethod[method] || 0));
    if (slot.maxCapacity) {
      let assignedCap = 0;
      let assignedUsed = 0;
      for (const m in methodLimits) {
        const cap = methodLimits[m] || 0;
        if (cap > 0) {
          assignedCap += cap;
          assignedUsed += byMethod[m] || 0;
        }
      }
      if (assignedCap > slot.maxCapacity) {
        remaining = Math.min(remaining, Math.max(0, slot.maxCapacity - assignedUsed));
      }
    }
    return remaining;
  }
  // 方式未設定名額（不限）：用時段名額；舊資料另有時段總名額上限時取較低者
  const cap = slot.capacity || 0;
  if (cap === 0) return null;
  let remaining = Math.max(0, cap - total);
  if (slot.maxCapacity) remaining = Math.min(remaining, Math.max(0, slot.maxCapacity - total));
  return remaining;
}

const normalizeSlot = slot => (typeof slot === 'number' ? { capacity: slot, methods: [] } : slot);

// 日期×時段的已約數（只算會佔用這個批次名額的預約）
function countBookings(appointments, batch, groups) {
  const map = new Map();
  for (const a of appointments || []) {
    if (!a?.date || !a.timeSlot || !inQuotaScope(a, batch, groups)) continue;
    const key = `${a.date}|${a.timeSlot}`;
    let entry = map.get(key);
    if (!entry) map.set(key, (entry = { total: 0, byMethod: {}, bySub: {} }));
    entry.total += 1;
    if (a.method) entry.byMethod[a.method] = (entry.byMethod[a.method] || 0) + 1;
    if (a.subOption) entry.bySub[a.subOption] = (entry.bySub[a.subOption] || 0) + 1;
  }
  return map;
}

/**
 * 逐一檢查方式／子選項在這個批次能不能約。
 * state：ok 可約／none 沒有名額／full 已約滿／past 有名額的日期都已過（或不在可預約區間）
 * @param {object} p
 * @param {object} p.batch 批次（bookingType、batchCode、quotaMode、bookingStart、bookingEnd、subOptionTotalLimits）
 * @param {Array} [p.batches] 建案全部批次（跨日期總名額用）
 * @param {Array} [p.groups] 名額共用群組
 * @param {Array} p.menuMethods [{ method, subOptions }]
 * @param {object} p.rules { 日期: { slots } }
 * @param {Array} [p.appointments] 建案「預約中」的預約 { date, timeSlot, bookingType, method, subOption, batchCode }
 * @param {string} p.today YYYY-MM-DD；客戶只能約今天之後的日期
 */
export function checkBatchQuota({ batch, batches, groups = [], menuMethods = [], rules = {}, appointments = [], today }) {
  const booked = countBookings(appointments, batch, groups);
  const allBatches = batches?.length ? batches : [batch];
  const start = batch.bookingStart || '';
  const end = batch.bookingEnd || '';
  const usableDate = date => (!today || date > today) && (!start || date >= start) && (!end || date <= end);

  const targets = quotaTargets(menuMethods).map(target => {
    const quota = totalQuotaFor({
      candidate: { ...target, bookingType: batch.bookingType, batchCode: batch.batchCode },
      batches: allBatches, groups, appointments,
    });
    let listed = false;
    let usableListed = false;
    let available = false;
    for (const date of Object.keys(rules || {})) {
      const slots = rules[date]?.slots || {};
      for (const time of Object.keys(slots)) {
        const remaining = slotRemaining(normalizeSlot(slots[time]), target.method, target.subOption,
          booked.get(`${date}|${time}`));
        if (remaining === null) continue;
        listed = true;
        if (!usableDate(date)) continue;
        usableListed = true;
        if (Math.min(remaining, quota.remaining) > 0) available = true;
      }
    }
    let state = 'ok';
    if (!listed || quota.limit === 0) state = 'none';
    else if (!available) state = usableListed ? 'full' : 'past';
    return { ...target, state };
  });

  const labelsOf = state => targets.filter(t => t.state === state).map(t => t.label);
  return { targets, none: labelsOf('none'), full: labelsOf('full'), past: labelsOf('past') };
}

// 戶別指派的批次代號（同後端：customBatches 優先，否則初驗看初驗批次、其餘看複驗批次）
export function householdBatchCode(household, bookingType) {
  const custom = household?.customBatches?.[bookingType];
  if (custom) return custom;
  return (bookingType === '初驗' ? household?.initialInspectionBatch : household?.reInspectionBatch) || '';
}

export function countAssignedUnits(households, batch) {
  const code = String(batch?.batchCode ?? '').trim();
  if (!code) return 0;
  return (households || []).filter(h =>
    String(householdBatchCode(h, batch.bookingType)).trim() === code).length;
}

/**
 * 整理成要提醒的項目（空陣列＝不用提醒）。
 * 「已約滿／日期已過」只在整個批次都約不到時才算；個別方式約滿是正常狀況。
 * @param {object|null} check checkBatchQuota 的結果
 * @param {object} [opts]
 * @param {number|null} [opts.unitCount] 指派到批次的戶數；null＝不檢查
 */
export function batchIssues(check, { unitCount = null } = {}) {
  const issues = [];
  const targets = check?.targets || [];
  if (targets.length) {
    const noneCount = check.none.length;
    if (noneCount === targets.length) {
      issues.push({ key: 'empty', label: '無名額', color: 'error', text: '沒有任何方式設定名額', items: [] });
    } else {
      if (noneCount) {
        issues.push({ key: 'none', label: `${noneCount} 項無名額`, color: 'warning', text: '沒有名額', items: check.none });
      }
      if (!targets.some(t => t.state === 'ok')) {
        issues.push(check.full.length
          ? { key: 'full', label: '已約滿', color: 'warning', text: '名額已全部約滿', items: [] }
          : { key: 'past', label: '日期已過', color: 'warning', text: '有名額的日期都已過', items: [] });
      }
    }
  }
  if (unitCount === 0) {
    issues.push({ key: 'noUnits', label: '未指派戶別', color: 'warning', text: '沒有戶別指派到這個批次', items: [] });
  }
  return issues;
}
