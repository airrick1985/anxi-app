// 排程調價：計算規則（前端 ESM 版本，供建立排程時即時預覽）
// functions 對應檔案：functions/utils/scheduledPricePlan.js（請保持一致；scripts/tests/scheduledPricePlan.test.mjs 會比對兩份輸出）
//
// 規則：
//   - 套用對象在「執行當下」判斷：狀態在勾選清單內（'' 代表空白狀態），可再限定棟別、手動排除特定戶。
//   - 房屋：每坪加價（金額 × 房屋坪數）、每戶加價、百分比（房屋價 × (1 + %)）→ 調整後總價（含露臺）整萬四捨五入，
//     差額由房屋價吸收，露臺價不動；逐戶填價＝直接填房屋價（不含露臺），照填不取整。
//     每坪／每戶／百分比可再逐戶加減金額（house.extra）：公式結果取整後再加減，加減的金額照填不取整；
//     該組價格沒填公式金額時，只有填加減的戶別會調整（原總價直接加減）。
//   - 車位：每個加固定金額（依車位形式分開填）→ 整萬四捨五入；逐個填新價照填。
//     空白狀態但已綁定戶別的車位視為已售（舊資料綁定時未同步狀態）。
//   - 日期條件：每個狀態可各自加條件（小訂／補足／簽約日期在某日之前或之後，含當天，台灣日期）；同一狀態多條需全部符合。
//     沒設條件的狀態全部套用；該日期沒填的戶別照樣套用並標示「無日期」。車位依綁定戶別的日期判斷。

import { PRICE_GROUPS, toPriceNumber, deriveTotalPrice } from './priceDerive.js';

const HOUSE_MODES = ['perPing', 'perUnit', 'percent', 'manual'];
const PARKING_MODES = ['fixed', 'manual'];
const PRICE_KINDS = ['list', 'floor'];
const KIND_LABEL = { list: '表價', floor: '底價' };
const PARKING_FIELD = { list: 'price_list', floor: 'price_floor' };
const NO_TYPE_KEY = '未填形式';
const DATE_FIELDS = ['payment_deposit_date', 'payment_supplement_date', 'payment_contract_date'];
const DATE_FIELD_LABEL = { payment_deposit_date: '小訂日期', payment_supplement_date: '補足日期', payment_contract_date: '簽約日期' };
const DATE_OPS = ['before', 'after'];
const DATE_OP_LABEL = { before: '之前', after: '之後' };
const TAIPEI_OFFSET_MS = 8 * 3600 * 1000;

const round2 = (n) => Math.round(n * 100) / 100;
// 整萬四捨五入；先收斂浮點誤差（1323.4999999 → 1323.5）
const roundWan = (n) => Math.round(Number(n.toFixed(6)));

const text = (v) => (v === null || v === undefined ? '' : String(v).trim());

function householdStatus(unit) {
  return text(unit ? (unit.salesStatus_backend ?? unit.status) : '');
}

function parkingStatus(spot) {
  return text(spot ? spot.status_backend : '');
}

function parkingTypeKey(spot) {
  return text(spot ? spot.type2 : '') || NO_TYPE_KEY;
}

function uniqueTexts(list) {
  if (!Array.isArray(list)) return [];
  return [...new Set(list.map(v => (v === null || v === undefined ? '' : String(v).trim())))];
}

const pad2 = (n) => String(n).padStart(2, '0');

/** 日期欄位值（Timestamp／Date／毫秒／字串）→ 台灣日期 yyyy-MM-dd；空值或無法辨識回 '' */
function dateKey(v) {
  if (v === null || v === undefined || v === '') return '';
  let ms = null;
  if (typeof v === 'string') {
    const m = v.trim().match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/);
    if (m) {
      const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
      const check = new Date(Date.UTC(y, mo - 1, d));
      return check.getUTCMonth() === mo - 1 && check.getUTCDate() === d ? `${m[1]}-${pad2(mo)}-${pad2(d)}` : '';
    }
    ms = Date.parse(v);
  } else if (typeof v === 'number') {
    ms = v;
  } else if (v instanceof Date) {
    ms = v.getTime();
  } else if (typeof v === 'object') {
    if (typeof v.toMillis === 'function') ms = v.toMillis();
    else if (typeof v.toDate === 'function') ms = v.toDate().getTime();
    else {
      const sec = v.seconds !== undefined ? v.seconds : v._seconds;
      if (typeof sec === 'number') ms = sec * 1000;
      else if (typeof v._ts === 'number') ms = v._ts;
    }
  }
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return '';
  return new Date(ms + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

/** 日期條件：只留完整且狀態有勾選的（不完整的由呼叫端先擋下，見 countValidDateRules） */
function cleanDateRules(raw, statuses) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const status = text(r.status);
    const date = typeof r.date === 'string' ? dateKey(r.date) : '';
    if (!statuses.includes(status) || !DATE_FIELDS.includes(r.field) || !DATE_OPS.includes(r.op) || !date) continue;
    out.push({ status, field: r.field, op: r.op, date });
  }
  return out;
}

/**
 * 依狀態的日期條件判斷是否套用。
 * @param {string} status 戶別或車位的狀態
 * @param {object|null} source 日期所在的戶別資料（車位＝綁定的戶別）
 * @returns {{ pass: boolean, dates: {field: string, date: string}[], noDate: boolean }}
 */
function evaluateDateRules(status, source, cfg) {
  const result = { pass: true, dates: [], noDate: false };
  for (const rule of cfg.dateRules) {
    if (rule.status !== status) continue;
    const date = dateKey(source ? source[rule.field] : null);
    if (!result.dates.some(d => d.field === rule.field)) result.dates.push({ field: rule.field, date });
    if (!date) {
      result.noDate = true;
      continue;
    }
    if (rule.op === 'after' ? date < rule.date : date > rule.date) result.pass = false;
  }
  return result;
}

function cleanAmountMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, value] of Object.entries(raw)) {
    const id = text(key);
    if (!id || !value || typeof value !== 'object') continue;
    const entry = {};
    for (const kind of PRICE_KINDS) {
      const n = toPriceNumber(value[kind]);
      if (n !== null) entry[kind] = n;
    }
    if (Object.keys(entry).length) out[id] = entry;
  }
  return out;
}

/** 逐戶加減金額：只留不是 0 的數字 */
function cleanExtraMap(raw) {
  const out = {};
  for (const [id, entry] of Object.entries(cleanAmountMap(raw))) {
    const kept = Object.fromEntries(Object.entries(entry).filter(([, n]) => n !== 0));
    if (Object.keys(kept).length) out[id] = kept;
  }
  return out;
}

/** 正規化排程設定（前端送出、後端儲存與執行都經過這裡） */
function normalizePriceConfig(config) {
  const c = config && typeof config === 'object' ? config : {};
  const house = c.house && typeof c.house === 'object' ? c.house : {};
  const parking = c.parking && typeof c.parking === 'object' ? c.parking : {};
  const houseMode = HOUSE_MODES.includes(house.mode) ? house.mode : 'perPing';
  const parkingMode = PARKING_MODES.includes(parking.mode) ? parking.mode : 'fixed';
  const statuses = uniqueTexts(c.statuses);
  return {
    statuses,
    dateRules: cleanDateRules(c.dateRules, statuses),
    buildings: uniqueTexts(c.buildings).filter(Boolean),
    excludedUnitIds: uniqueTexts(c.excludedUnitIds).filter(Boolean),
    house: {
      mode: houseMode,
      list: houseMode === 'manual' ? null : toPriceNumber(house.list),
      floor: houseMode === 'manual' ? null : toPriceNumber(house.floor),
      manual: houseMode === 'manual' ? cleanAmountMap(house.manual) : {},
      extra: houseMode === 'manual' ? {} : cleanExtraMap(house.extra),
    },
    parking: {
      enabled: parking.enabled === true,
      mode: parkingMode,
      amounts: parkingMode === 'fixed' ? cleanAmountMap(parking.amounts) : {},
      manual: parkingMode === 'manual' ? cleanAmountMap(parking.manual) : {},
      excludedSpotIds: uniqueTexts(parking.excludedSpotIds).filter(Boolean),
    },
  };
}

function isHouseholdTargeted(unit, cfg) {
  if (!unit || !text(unit.unitId)) return false;
  if (!cfg.statuses.includes(householdStatus(unit))) return false;
  if (cfg.buildings.length && !cfg.buildings.includes(text(unit.building))) return false;
  return evaluateDateRules(householdStatus(unit), unit, cfg).pass;
}

/** @param {Map<string, object>} [unitById] 戶別編號 → 戶別資料（車位的日期條件看綁定戶別） */
function isParkingTargeted(spot, cfg, unitById) {
  if (!spot || !text(spot.spotId)) return false;
  const status = parkingStatus(spot);
  if (!cfg.statuses.includes(status)) return false;
  if (status === '' && text(spot.buyerUnitId)) return false;
  return evaluateDateRules(status, parkingOwner(spot, unitById), cfg).pass;
}

function parkingOwner(spot, unitById) {
  const unitId = text(spot ? spot.buyerUnitId : '');
  return (unitId && unitById && unitById.get(unitId)) || null;
}

/**
 * 計算單一戶別某一組價格（表價或底價）的新值。
 * @returns {{ change?: object, skip?: string }}
 */
function computeHouseChange(unit, house, kind, unitId) {
  const g = PRICE_GROUPS[kind === 'list' ? 0 : 1];
  const label = KIND_LABEL[kind];
  const current = toPriceNumber(unit[g.only]);
  const terrace = toPriceNumber(unit[g.terrace]) || 0;
  let nextOnly;

  if (house.mode === 'manual') {
    const typed = toPriceNumber(house.manual[unitId] && house.manual[unitId][kind]);
    if (typed === null) return {};
    nextOnly = round2(typed);
  } else {
    const amount = house[kind];
    const extra = toPriceNumber(house.extra && house.extra[unitId] && house.extra[unitId][kind]) || 0;
    if (amount === null && !extra) return {};
    if (current === null) return { skip: `${label}無原價` };
    let total;
    if (amount === null) {
      total = current + terrace;
    } else if (house.mode === 'perPing') {
      const ping = toPriceNumber(unit.area_house_ping);
      if (ping === null || ping <= 0) return { skip: '無房屋坪數' };
      total = roundWan(current + terrace + amount * ping);
    } else if (house.mode === 'perUnit') {
      total = roundWan(current + terrace + amount);
    } else {
      total = roundWan(current * (1 + amount / 100) + terrace);
    }
    nextOnly = round2(total + extra - terrace);
  }

  if (nextOnly === current) return {};
  if (nextOnly < 0) return { skip: `${label}調整後小於 0` };
  return {
    change: {
      [g.only]: { from: current, to: nextOnly },
      [g.total]: { from: toPriceNumber(unit[g.total]), to: deriveTotalPrice(nextOnly, unit[g.terrace]) },
    },
  };
}

function computeParkingChange(spot, parking, kind, spotId) {
  const field = PARKING_FIELD[kind];
  const label = KIND_LABEL[kind];
  const current = toPriceNumber(spot[field]);
  let next;
  if (parking.mode === 'manual') {
    const typed = toPriceNumber(parking.manual[spotId] && parking.manual[spotId][kind]);
    if (typed === null) return {};
    next = round2(typed);
  } else {
    const entry = parking.amounts[parkingTypeKey(spot)];
    const amount = entry ? toPriceNumber(entry[kind]) : null;
    if (amount === null) return {};
    if (current === null) return { skip: `${label}無原價` };
    next = roundWan(current + amount);
  }
  if (next === current) return {};
  if (next < 0) return { skip: `${label}調整後小於 0` };
  return { change: { [field]: { from: current, to: next } } };
}

const naturalCompare = (a, b) => String(a).localeCompare(String(b), 'zh-Hant', { numeric: true });

/**
 * 依目前資料計算調價結果（預覽與執行共用）。
 * @returns {{ households: object[], parkings: object[], summary: object }}
 *   households/parkings 每列：{ id, excluded, changes: { 欄位: { from, to } }, skips: string[], ... }
 */
function planPriceUpdate(households, parkings, config) {
  const cfg = normalizePriceConfig(config);
  const excludedUnits = new Set(cfg.excludedUnitIds);
  const excludedSpots = new Set(cfg.parking.excludedSpotIds);

  const allUnits = Array.isArray(households) ? households : [];
  const unitById = new Map(allUnits.filter(u => u && text(u.unitId)).map(u => [text(u.unitId), u]));

  const houseRows = allUnits
    .filter(unit => isHouseholdTargeted(unit, cfg))
    .map(unit => {
      const unitId = text(unit.unitId);
      const dateCheck = evaluateDateRules(householdStatus(unit), unit, cfg);
      const row = {
        id: unitId,
        building: text(unit.building),
        floor: text(unit.floor),
        status: householdStatus(unit),
        area: toPriceNumber(unit.area_house_ping),
        dates: dateCheck.dates,
        noDate: dateCheck.noDate,
        excluded: excludedUnits.has(unitId),
        changes: {},
        skips: [],
      };
      if (!row.excluded) {
        for (const kind of PRICE_KINDS) {
          const r = computeHouseChange(unit, cfg.house, kind, unitId);
          if (r.change) Object.assign(row.changes, r.change);
          if (r.skip) row.skips.push(r.skip);
        }
      }
      return row;
    })
    .sort((a, b) => naturalCompare(a.building, b.building) || naturalCompare(a.id, b.id));

  const parkingRows = !cfg.parking.enabled ? [] : (Array.isArray(parkings) ? parkings : [])
    .filter(spot => isParkingTargeted(spot, cfg, unitById))
    .map(spot => {
      const spotId = text(spot.spotId);
      const dateCheck = evaluateDateRules(parkingStatus(spot), parkingOwner(spot, unitById), cfg);
      const row = {
        id: spotId,
        type: parkingTypeKey(spot),
        floor: text(spot.floor),
        status: parkingStatus(spot),
        dates: dateCheck.dates,
        noDate: dateCheck.noDate,
        excluded: excludedSpots.has(spotId),
        changes: {},
        skips: [],
      };
      if (!row.excluded) {
        for (const kind of PRICE_KINDS) {
          const r = computeParkingChange(spot, cfg.parking, kind, spotId);
          if (r.change) Object.assign(row.changes, r.change);
          if (r.skip) row.skips.push(r.skip);
        }
      }
      return row;
    })
    .sort((a, b) => naturalCompare(a.id, b.id));

  const changed = rows => rows.filter(r => !r.excluded && Object.keys(r.changes).length > 0).length;
  return {
    households: houseRows,
    parkings: parkingRows,
    summary: {
      unitCount: changed(houseRows),
      parkingCount: changed(parkingRows),
      skipCount: [...houseRows, ...parkingRows].filter(r => r.skips.length > 0).length,
    },
  };
}

function formatAmount(n) {
  const v = round2(n);
  return `${v > 0 ? '+' : ''}${v}`;
}

/** 排程內容一句話摘要（清單、通知共用） */
function describePriceConfig(config) {
  const cfg = normalizePriceConfig(config);
  const parts = [];
  const h = cfg.house;
  if (h.mode === 'manual') {
    const count = Object.keys(h.manual).length;
    if (count) parts.push(`房屋逐戶填價 ${count} 戶`);
  } else {
    const unit = h.mode === 'perPing' ? '萬/坪' : (h.mode === 'perUnit' ? '萬/戶' : '%');
    const kinds = PRICE_KINDS.filter(k => h[k] !== null).map(k => `${KIND_LABEL[k]} ${formatAmount(h[k])}${unit}`);
    if (kinds.length) parts.push(`房屋 ${kinds.join('、')}`);
    const extraCount = Object.keys(h.extra).length;
    if (extraCount) parts.push(`逐戶加減 ${extraCount} 戶`);
  }
  const p = cfg.parking;
  if (p.enabled) {
    if (p.mode === 'manual') {
      const count = Object.keys(p.manual).length;
      if (count) parts.push(`車位逐個填價 ${count} 個`);
    } else {
      const amounts = Object.values(p.amounts);
      const kinds = PRICE_KINDS.filter(k => amounts.some(a => a[k] !== undefined)).map(k => {
        const values = [...new Set(amounts.filter(a => a[k] !== undefined).map(a => a[k]))];
        return values.length === 1 ? `${KIND_LABEL[k]} ${formatAmount(values[0])}萬` : `${KIND_LABEL[k]}依形式調整`;
      });
      if (kinds.length) parts.push(`車位 ${kinds.join('、')}`);
    }
  }
  if (cfg.dateRules.length) {
    parts.push(cfg.dateRules.map(r => {
      const [y, m, d] = r.date.split('-').map(Number);
      return `${r.status || '空白'}限${DATE_FIELD_LABEL[r.field]} ${y}/${m}/${d} ${DATE_OP_LABEL[r.op]}`;
    }).join('、'));
  }
  return parts.join('；');
}

/** 完整可用的日期條件數（與送出的條數不同＝有條件沒填完，不可建立排程） */
function countValidDateRules(config) {
  return normalizePriceConfig(config).dateRules.length;
}

/** 設定是否有任何調整內容（全部留空就不能建立排程） */
function hasPriceAdjustment(config) {
  const cfg = normalizePriceConfig(config);
  const h = cfg.house;
  const houseAny = h.mode === 'manual'
    ? Object.keys(h.manual).length > 0
    : (h.list !== null || h.floor !== null || Object.keys(h.extra).length > 0);
  const p = cfg.parking;
  const parkingAny = p.enabled && Object.keys(p.mode === 'manual' ? p.manual : p.amounts).length > 0;
  return houseAny || parkingAny;
}

export {
  HOUSE_MODES,
  PARKING_MODES,
  PRICE_KINDS,
  KIND_LABEL,
  PARKING_FIELD,
  NO_TYPE_KEY,
  DATE_FIELDS,
  DATE_FIELD_LABEL,
  DATE_OPS,
  DATE_OP_LABEL,
  dateKey,
  countValidDateRules,
  roundWan,
  householdStatus,
  parkingStatus,
  parkingTypeKey,
  normalizePriceConfig,
  isHouseholdTargeted,
  isParkingTargeted,
  planPriceUpdate,
  describePriceConfig,
  hasPriceAdjustment,
};
