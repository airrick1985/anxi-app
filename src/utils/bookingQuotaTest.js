// 批次名額測試（超級管理員，批次表「名額測試」）
// 用測試預約把每個時段填到可約數，再多送一筆確認被擋；另測跨日期總名額與同時搶最後一個名額。
// 預期可約數依名額設定與現有預約推算，作為後端與前台顯示的比對基準。
// API 由呼叫端注入（slots／token／save／cleanup），流程本身不碰網路，方便單元測試。

export const BASIS_LABEL = { sub: '子選項', method: '方式', slot: '時段' };
export const RACE_SIZE = 3;

// getAvailableSlots 的時段字串："09:00 (尚餘 2 位)"、"09:00 (已額滿)"
export function parseSlotLabel(label) {
  const text = String(label ?? '');
  const time = (text.match(/(\d{1,2}:\d{2})/) || [])[1] || '';
  if (text.includes('已額滿')) return { time, remaining: 0 };
  const m = text.match(/尚餘\s*(\d+)/);
  return { time, remaining: m ? Number(m[1]) : null };
}

// timeSlotsByDate → { 日期: { 時段: 尚餘 } }
export function displayedRemaining(timeSlotsByDate = {}) {
  const map = {};
  for (const [date, labels] of Object.entries(timeSlotsByDate || {})) {
    for (const label of labels || []) {
      const { time, remaining } = parseSlotLabel(label);
      if (!time) continue;
      if (!map[date]) map[date] = {};
      map[date][time] = remaining;
    }
  }
  return map;
}

export function groupTypes(bookingType, groups = []) {
  return (groups || []).find(g => Array.isArray(g?.types) && g.types.includes(bookingType))?.types || [bookingType];
}

// 時段名額的計算範圍：獨立名額只算本批次；共用名額算同預約項目（或共用群組）全部批次
export function inQuotaScope(appt, batch, groups = []) {
  if ((batch.quotaMode || 'shared') === 'isolated') {
    return appt.bookingType === batch.bookingType && appt.batchCode === batch.batchCode;
  }
  return groupTypes(batch.bookingType, groups).includes(appt.bookingType);
}

// 這個方式／子選項在時段內適用的名額：子選項名額 > 方式名額 > 時段名額（0＝不開放）
export function slotRule(slot, method, subOption) {
  const subLimits = slot?.subOptionLimits || {};
  if (subOption && Object.prototype.hasOwnProperty.call(subLimits, subOption)) {
    return { basis: 'sub', limit: Number(subLimits[subOption]) || 0 };
  }
  if (slot?.methodLimits?.[method] !== undefined) {
    return { basis: 'method', limit: Number(slot.methodLimits[method]) || 0 };
  }
  return { basis: 'slot', limit: Number(slot?.capacity) || 0 };
}

// 單一時段的預期可約數（未含跨日期總名額）
export function expectedForSlot({ slot, method, subOption, date, time, batch, groups, appointments }) {
  const { basis, limit } = slotRule(slot, method, subOption);
  const inSlot = (appointments || []).filter(a =>
    a.date === date && a.timeSlot === time && inQuotaScope(a, batch, groups));
  const used = basis === 'sub' ? inSlot.filter(a => a.subOption === subOption).length
    : basis === 'method' ? inSlot.filter(a => a.method === method).length
      : inSlot.length;
  let expected = Math.max(0, limit - used);
  const maxCapacity = Number(slot?.maxCapacity) || 0;
  if (maxCapacity > 0) expected = Math.min(expected, Math.max(0, maxCapacity - inSlot.length));
  return { basis, limit, used, maxCapacity: maxCapacity || null, expected };
}

// 跨日期總名額：同 functions/bookingTotalQuota.js，多個批次設有總名額時取最低剩餘
function inTotalScope(x, batch, groups) {
  if (x.projectId && batch.projectId && x.projectId !== batch.projectId) return false;
  if (batch.quotaMode === 'isolated') return x.bookingType === batch.bookingType && x.batchCode === batch.batchCode;
  return groupTypes(batch.bookingType, groups).includes(x.bookingType);
}

export function totalQuotaFor({ candidate, batches, groups, appointments }) {
  let best = { remaining: Infinity, limit: null, used: 0 };
  if (!candidate.subOption) return best;
  for (const b of batches || []) {
    if (b.isDeleted || !inTotalScope(candidate, b, groups)) continue;
    for (const q of b.subOptionTotalLimits || []) {
      if (q.method !== candidate.method || q.subOption !== candidate.subOption) continue;
      const limit = Number(q.limit);
      if (!Number.isFinite(limit)) continue;
      const used = (appointments || []).filter(a =>
        a.method === q.method && a.subOption === q.subOption && inTotalScope(a, b, groups)).length;
      const remaining = Math.max(0, limit - used);
      if (remaining < best.remaining) best = { remaining, limit, used };
    }
  }
  return best;
}

// 批次每個日期×時段×方式×子選項（方式有子選項時客戶一定要選子選項）
export function buildSlotCases({ rules = {}, menuMethods = [] }) {
  const cases = [];
  for (const date of Object.keys(rules).sort()) {
    const slots = rules[date]?.slots || {};
    for (const time of Object.keys(slots).sort()) {
      const slot = typeof slots[time] === 'number' ? { capacity: slots[time], methods: [] } : slots[time];
      for (const { method, subOptions } of menuMethods) {
        if (!(slot?.methods || []).includes(method)) continue;
        const subs = subOptions?.length ? subOptions : [''];
        for (const subOption of subs) {
          cases.push({ key: `${date}|${time}|${method}|${subOption}`, date, time, method, subOption, slot });
        }
      }
    }
  }
  return cases;
}

export const comboKey = (method, subOption) => `${method}|${subOption || ''}`;

const isFull = remaining => remaining === 0 || remaining === null || remaining === undefined;

// 判定單一時段的結果
export function judgeSlotCase(c) {
  if (c.error) return { status: 'error', reasons: [c.error] };
  const reasons = [];
  if (c.displayed === null || c.displayed === undefined) {
    if (c.expected > 0) reasons.push('前台沒有列出此時段');
  } else if (c.displayed !== c.expected) {
    reasons.push(`前台顯示尚餘 ${c.displayed}，應為 ${c.expected}`);
  }
  if (c.accepted > c.expected) reasons.push(`超賣：成功 ${c.accepted} 筆，可約只有 ${c.expected}`);
  else if (c.accepted < c.expected) reasons.push(`第 ${c.accepted + 1} 筆就被擋，應可約 ${c.expected}`);
  if (c.accepted > 0 && c.displayAfter !== undefined && !isFull(c.displayAfter)) {
    reasons.push(`額滿後前台仍顯示尚餘 ${c.displayAfter}`);
  }
  return { status: reasons.length ? 'fail' : 'pass', reasons };
}

const stripQuotaPrefix = msg => String(msg || '').replace(/^SLOT_FULL:\s*/, '');

// 推進清單後取回清單內的元素（report 是 Vue reactive 時，改這個才會更新畫面）
function pushItem(list, item) {
  list.push(item);
  return list[list.length - 1];
}

// 送一筆測試預約：{ ok, quota（被名額擋下）, message }
async function bookOnce(api, c) {
  const token = await api.token(c);
  return api.save(c, token);
}

// 依序送出直到被擋；上限 cap 筆（全部成功＝超賣，停在 cap）
async function fillUntilRejected(api, c, cap, shouldStop) {
  let accepted = 0;
  for (let i = 0; i < cap; i++) {
    if (shouldStop()) return { accepted, stopped: true };
    const r = await bookOnce(api, c);
    if (r.ok) { accepted++; continue; }
    if (r.quota) return { accepted, rejected: true, message: stripQuotaPrefix(r.message) };
    return { accepted, error: r.message || '送出失敗' };
  }
  return { accepted };
}

/**
 * 執行名額測試。report 由呼叫端建立（Vue 可傳 reactive 物件），流程中直接更新以顯示進度。
 * api: { slots({method, subOption}) → timeSlotsByDate, appointments() → 預約中清單,
 *        token(case) → 憑證（原樣交給 save）, save(case, 憑證) → { ok, quota, message }, cleanup(),
 *        heartbeat()（選用：每個案例前延長執行鎖，失敗就中止） }
 */
export async function runQuotaTest({ batch, batches, groups, rules, menuMethods, api, report, shouldStop = () => false }) {
  const stopped = () => shouldStop();
  const heartbeat = () => api.heartbeat?.();
  report.phase = 'prepare';
  await heartbeat();
  await api.cleanup();

  const cases = buildSlotCases({ rules, menuMethods });
  const appointments = await api.appointments();
  const combos = [...new Map(cases.map(c => [comboKey(c.method, c.subOption), c])).values()];
  const displayedBefore = {};
  const totals = {};
  for (const c of combos) {
    const key = comboKey(c.method, c.subOption);
    displayedBefore[key] = displayedRemaining(await api.slots(c));
    totals[key] = totalQuotaFor({
      candidate: { projectId: batch.projectId, bookingType: batch.bookingType, batchCode: batch.batchCode, method: c.method, subOption: c.subOption },
      batches, groups, appointments,
    });
  }

  report.slotCases = cases.map(c => {
    const key = comboKey(c.method, c.subOption);
    const own = expectedForSlot({ ...c, batch, groups, appointments });
    return {
      ...c, ...own,
      slotExpected: own.expected,
      expected: Math.min(own.expected, totals[key].remaining),
      displayed: displayedBefore[key]?.[c.date]?.[c.time] ?? null,
      status: 'pending', reasons: [], accepted: 0,
    };
  });

  // 1. 每個時段
  report.phase = 'slots';
  for (const c of report.slotCases) {
    if (stopped()) { c.status = 'skip'; continue; }
    await heartbeat();
    c.status = 'running';
    try {
      const cap = Math.max(c.expected, c.displayed ?? 0) + 1;
      const r = await fillUntilRejected(api, c, cap, stopped);
      c.accepted = r.accepted;
      c.rejectMessage = r.message || '';
      if (r.error) c.error = r.error;
      if (r.stopped) c.stoppedEarly = true;
      if (!r.error && !r.stopped && r.accepted > 0) {
        c.displayAfter = displayedRemaining(await api.slots(c))[c.date]?.[c.time] ?? null;
      }
    } catch (e) {
      c.error = e.message || String(e);
    } finally {
      if (c.accepted > 0 || c.error) await api.cleanup();
    }
    if (c.stoppedEarly) { c.status = 'skip'; continue; }
    Object.assign(c, judgeSlotCase(c));
  }

  // 2. 跨日期總名額
  report.phase = 'total';
  report.totalCases = [];
  for (const q of batch.subOptionTotalLimits || []) {
    const key = comboKey(q.method, q.subOption);
    const total = totals[key] || totalQuotaFor({
      candidate: { projectId: batch.projectId, bookingType: batch.bookingType, batchCode: batch.batchCode, method: q.method, subOption: q.subOption },
      batches, groups, appointments,
    });
    const t = pushItem(report.totalCases, {
      key, method: q.method, subOption: q.subOption,
      limit: total.limit, used: total.used, expected: total.remaining,
      status: 'pending', reasons: [], accepted: 0,
    });
    if (stopped()) { t.status = 'skip'; continue; }
    const slotsOfCombo = report.slotCases.filter(c => comboKey(c.method, c.subOption) === key && c.slotExpected > 0);
    t.slotSum = slotsOfCombo.reduce((n, c) => n + c.slotExpected, 0);
    if (!slotsOfCombo.length) {
      t.status = 'skip';
      t.reasons = ['沒有開放此子選項的時段'];
      continue;
    }
    await heartbeat();
    if (t.slotSum <= t.expected) {
      t.status = 'skip';
      t.reasons = [`各時段可約合計 ${t.slotSum}，不超過總名額剩餘 ${t.expected}`];
      continue;
    }
    t.status = 'running';
    try {
      // 依日期時段順序填到總名額剩餘數，再到下一個還有時段名額的時段多送一筆
      const queue = slotsOfCombo.flatMap(c => Array.from({ length: c.slotExpected }, () => c));
      for (let i = 0; i <= t.expected && i < queue.length; i++) {
        if (stopped()) { t.stoppedEarly = true; break; }
        const r = await bookOnce(api, queue[i]);
        if (r.ok) { t.accepted++; continue; }
        if (r.quota) { t.rejected = true; t.rejectMessage = stripQuotaPrefix(r.message); }
        else t.error = r.message || '送出失敗';
        break;
      }
      if (!t.error && !t.stoppedEarly && t.accepted > 0) {
        const after = displayedRemaining(await api.slots(slotsOfCombo[0]));
        t.openAfter = slotsOfCombo.filter(c => !isFull(after[c.date]?.[c.time])).length;
      }
    } catch (e) {
      t.error = e.message || String(e);
    } finally {
      if (t.accepted > 0 || t.error) await api.cleanup();
    }
    if (t.stoppedEarly) { t.status = 'skip'; continue; }
    if (t.error) { t.status = 'error'; t.reasons = [t.error]; continue; }
    if (t.accepted > t.expected) t.reasons.push(`超賣：成功 ${t.accepted} 筆，總名額剩餘只有 ${t.expected}`);
    else if (t.accepted < t.expected) t.reasons.push(`第 ${t.accepted + 1} 筆就被擋，總名額剩餘 ${t.expected}`);
    if (t.openAfter > 0) t.reasons.push(`總名額用完後仍有 ${t.openAfter} 個時段顯示可約`);
    t.status = t.reasons.length ? 'fail' : 'pass';
  }

  // 3. 同時搶最後一個名額：每種名額依據各挑第一個可約的時段
  report.phase = 'race';
  report.raceCases = [];
  const picked = new Map();
  for (const c of report.slotCases) {
    if (c.expected >= 1 && c.status !== 'error' && !picked.has(c.basis)) picked.set(c.basis, c);
  }
  for (const c of picked.values()) {
    const rc = pushItem(report.raceCases, {
      key: c.key, date: c.date, time: c.time, method: c.method, subOption: c.subOption,
      basis: c.basis, expected: c.expected, size: RACE_SIZE, status: 'pending', reasons: [], accepted: 0,
    });
    if (stopped()) { rc.status = 'skip'; continue; }
    await heartbeat();
    rc.status = 'running';
    let prefilled = 0;
    try {
      for (let i = 0; i < c.expected - 1; i++) {
        if (stopped()) { rc.stoppedEarly = true; break; }
        const r = await bookOnce(api, c);
        if (!r.ok) { rc.error = `補到剩 1 名時失敗：${stripQuotaPrefix(r.message)}`; break; }
        prefilled++;
      }
      if (!rc.error && !rc.stoppedEarly) {
        const tokens = await Promise.all(Array.from({ length: RACE_SIZE }, () => api.token(c)));
        const results = await Promise.all(tokens.map(tk => api.save(c, tk)));
        rc.accepted = results.filter(r => r.ok).length;
        const other = results.find(r => !r.ok && !r.quota);
        if (other) rc.error = other.message || '送出失敗';
      }
    } catch (e) {
      rc.error = e.message || String(e);
    } finally {
      if (prefilled > 0 || rc.accepted > 0 || rc.error) await api.cleanup();
    }
    if (rc.stoppedEarly) { rc.status = 'skip'; continue; }
    if (rc.error) { rc.status = 'error'; rc.reasons = [rc.error]; continue; }
    if (rc.accepted !== 1) {
      rc.reasons.push(rc.accepted > 1 ? `超賣：同時送出 ${RACE_SIZE} 筆，成功 ${rc.accepted} 筆` : `同時送出 ${RACE_SIZE} 筆，全部被擋`);
    }
    rc.status = rc.reasons.length ? 'fail' : 'pass';
  }

  report.phase = 'done';
  return report;
}

export function summarize(report) {
  const all = [...(report.slotCases || []), ...(report.totalCases || []), ...(report.raceCases || [])];
  const count = s => all.filter(x => x.status === s).length;
  return { total: all.length, pass: count('pass'), fail: count('fail'), error: count('error'), skip: count('skip'), done: all.filter(x => !['pending', 'running'].includes(x.status)).length };
}
