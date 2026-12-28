// 指定日期區間內每一天的批次名額摘要（驗屋預約時間表、AI 助理共用）
// 回傳 { 日期: [ { label, types, capacity, booked, remaining, methods[], slots[] } ] }
//  - 依「預約項目」分組；projects.bookingCapacityGroups 合併計算的項目併成一列
//  - 同一天多個批次可能共用同一份 dateRules，名額以 ruleId 去重後加總
//  - 已約計入「預約中」與「已完成」（取消不計）
const { FieldPath } = require("@google-cloud/firestore");
const { toTaipeiDateStr } = require("./bookingChangeNotify");

const BOOKED_STATUSES = new Set(["預約中", "已完成"]);

async function computeDailyQuota(db, projectId, startDate, endDate) {
  // 1. 專案設定：名額合併群組
  const projectSnap = await db.collection("projects").doc(projectId).get();
  const capacityGroups = (projectSnap.exists ? projectSnap.data().bookingCapacityGroups : null) || [];
  const groupKeyForType = (type) => {
    for (const g of capacityGroups) {
      if (g && Array.isArray(g.types) && g.types.includes(type)) {
        return { key: [...g.types].sort().join("|"), types: g.types };
      }
    }
    return { key: type, types: [type] };
  };

  // 2. 批次主文件：batchId → bookingType
  const batchSnap = await db.collection("bookingBatches")
    .where("projectId", "==", projectId)
    .where("isDeleted", "==", false)
    .get();
  const batchById = new Map();
  batchSnap.forEach(doc => {
    const d = doc.data();
    if (d.bookingType) batchById.set(doc.id, { bookingType: d.bookingType, batchCode: d.batchCode || "" });
  });
  if (batchById.size === 0) return {};

  // 3. 批次↔每日規則連結（僅以 projectId 查詢後在記憶體過濾日期，避免複合索引需求）
  const linkSnap = await db.collection("batchRuleLinks")
    .where("projectId", "==", projectId)
    .where("isDeleted", "==", false)
    .get();
  const linksInRange = [];
  const ruleIdSet = new Set();
  linkSnap.forEach(doc => {
    const d = doc.data();
    if (!d.date || d.date < startDate || d.date > endDate) return;
    if (!batchById.has(d.batchId) || !d.ruleId) return;
    linksInRange.push({ date: d.date, batchId: d.batchId, ruleId: d.ruleId });
    ruleIdSet.add(d.ruleId);
  });
  if (linksInRange.length === 0) return {};

  // 4. 讀取每日規則（documentId in 查詢上限 30 筆一批）
  const ruleById = new Map();
  const ruleIds = [...ruleIdSet];
  for (let i = 0; i < ruleIds.length; i += 30) {
    const chunk = ruleIds.slice(i, i + 30);
    const snap = await db.collection("dateRules")
      .where(FieldPath.documentId(), "in", chunk)
      .get();
    snap.forEach(doc => {
      const d = doc.data();
      if (d.isDeleted === true) return;
      ruleById.set(doc.id, d.slots && typeof d.slots === "object" ? d.slots : {});
    });
  }

  // 5. 讀取區間內的預約（狀態於記憶體過濾，避免 status + 日期範圍的複合索引）
  const rangeStart = new Date(`${startDate}T00:00:00+08:00`);
  const rangeEnd = new Date(`${endDate}T23:59:59+08:00`);
  const apptSnap = await db.collection("appointments")
    .where("projectId", "==", projectId)
    .where("appointmentDate", ">=", rangeStart)
    .where("appointmentDate", "<=", rangeEnd)
    .get();
  // bookedByDate[date][bookingType] = { total, byMethod:{}, byTime:{} }
  const bookedByDate = {};
  apptSnap.forEach(doc => {
    const a = doc.data();
    if (!BOOKED_STATUSES.has(a.status)) return;
    if (!a.appointmentDate?.toDate || !a.bookingType) return;
    const dateStr = toTaipeiDateStr(a.appointmentDate);
    if (!bookedByDate[dateStr]) bookedByDate[dateStr] = {};
    const byType = bookedByDate[dateStr];
    if (!byType[a.bookingType]) byType[a.bookingType] = { total: 0, byMethod: {}, byTime: {} };
    const entry = byType[a.bookingType];
    entry.total += 1;
    if (a.inspectionMethod) entry.byMethod[a.inspectionMethod] = (entry.byMethod[a.inspectionMethod] || 0) + 1;
    if (a.appointmentTimeSlot) entry.byTime[a.appointmentTimeSlot] = (entry.byTime[a.appointmentTimeSlot] || 0) + 1;
  });

  // 6. 依「日期 → 名額群組」彙整
  const byDate = {}; // date → groupKey → { types:Set, ruleIds:Set }
  for (const link of linksInRange) {
    const { bookingType } = batchById.get(link.batchId);
    const { key, types } = groupKeyForType(bookingType);
    if (!byDate[link.date]) byDate[link.date] = new Map();
    const groups = byDate[link.date];
    if (!groups.has(key)) groups.set(key, { types: new Set(types), ruleIds: new Set() });
    const g = groups.get(key);
    types.forEach(t => g.types.add(t));
    g.ruleIds.add(link.ruleId);
  }

  const result = {};
  for (const [dateStr, groups] of Object.entries(byDate)) {
    const rows = [];
    for (const g of groups.values()) {
      let capacity = 0;
      const methodAgg = new Map(); // method → { limit, shared }
      const timeAgg = new Map();   // time → capacity

      for (const ruleId of g.ruleIds) {
        const slots = ruleById.get(ruleId);
        if (!slots) continue;
        for (const [time, rawSlot] of Object.entries(slots)) {
          // 舊資料相容：slot 直接是數字
          const slot = (typeof rawSlot === "number") ? { capacity: rawSlot, methods: [] } : (rawSlot || {});
          const slotCap = Number(slot.capacity) || 0;
          capacity += slotCap;
          timeAgg.set(time, (timeAgg.get(time) || 0) + slotCap);

          const methods = Array.isArray(slot.methods) ? slot.methods : [];
          const limits = slot.methodLimits || {};
          for (const m of methods) {
            if (!methodAgg.has(m)) methodAgg.set(m, { limit: 0, shared: false });
            const agg = methodAgg.get(m);
            const lim = limits[m];
            if (typeof lim === "number") agg.limit += lim;
            else agg.shared = true; // 未設定方式名額 → 與其他方式共用時段總名額
          }
        }
      }

      const types = [...g.types].sort();
      let booked = 0;
      const bookedByMethod = {};
      const bookedByTime = {};
      for (const t of types) {
        const e = bookedByDate[dateStr]?.[t];
        if (!e) continue;
        booked += e.total;
        for (const [m, n] of Object.entries(e.byMethod)) bookedByMethod[m] = (bookedByMethod[m] || 0) + n;
        for (const [tm, n] of Object.entries(e.byTime)) bookedByTime[tm] = (bookedByTime[tm] || 0) + n;
      }

      if (capacity === 0 && booked === 0) continue; // 該日此群組未開放且無預約 → 不顯示

      const methods = [...methodAgg.entries()]
        .map(([name, agg]) => {
          const b = bookedByMethod[name] || 0;
          const limit = agg.shared ? null : agg.limit;
          return { name, limit, booked: b, remaining: limit === null ? null : Math.max(limit - b, 0) };
        })
        .sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));

      const slotRows = [...timeAgg.entries()]
        .map(([time, cap]) => ({ time, capacity: cap, booked: bookedByTime[time] || 0 }))
        .sort((a, b) => a.time.localeCompare(b.time));

      rows.push({
        label: types.join("＋"),
        types,
        capacity,
        booked,
        remaining: Math.max(capacity - booked, 0),
        methods,
        slots: slotRows,
      });
    }
    if (rows.length) {
      rows.sort((a, b) => a.label.localeCompare(b.label, "zh-Hant"));
      result[dateStr] = rows;
    }
  }

  return result;
}

module.exports = { computeDailyQuota };
