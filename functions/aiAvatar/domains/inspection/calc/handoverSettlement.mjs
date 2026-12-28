/**
 * 交屋結算（驗屋預約 › 交屋結算）：貸款利息補貼、稅金補貼、交屋結算單 — 純邏輯
 * 面積找補在 areaSettlement.js；四個分頁都要有「交屋結算」權限。
 *
 * 利息補貼（算法同森之樹結算表「銀行利率」）
 *   補貼天數 = 交屋日 − 撥款日 + 1
 *   補貼金額 = 基準金額 × 利率 ÷ 365 × 天數（進位方式依建案設定，預設無條件進位）
 *   基準：建案設定預設，個別戶可改用其他基準或直接指定金額；勾「不補貼利息」的戶別不計
 *   房屋／土地依比例拆分：房屋四捨五入到元，土地 = 總額 − 房屋
 *
 * 稅金補貼（算法同森之樹結算表「地價稅」「房屋稅」）
 *   建案設定課稅期間（可多期）：起日、迄日、建商繳納日；每戶每期稅額（代書預估）
 *   交屋日落在哪一期就用那一期；交屋日當天算建商負擔
 *   交屋日在繳納日（含）之後＝建商已繳整期 → 買方補繳交屋後天數（期間天數 − 建商天數）
 *   繳納日之前或未填＝之後由買方繳 → 建商補貼交屋前天數（交屋日 − 起日 + 1）
 *   個別戶可指定方向；金額 = 稅額 × 天數 ÷ 期間天數，四捨五入到元
 *
 * 金額正負（結算單、淨額）：正數＝買方應補繳給建商，負數＝建商應退（補貼）買方
 *
 * 設定存 projects/{id}.handoverSettlement = { loan, tax, statement }（各段分開寫入，互不覆蓋）
 */
import { OTHER_GROUP, SHOP_GROUP, excelRound, parseFloor, toNumber, unitGroup } from './areaSettlement.mjs';
import { formatDateIso, formatDateSlash, toDateOrNull } from './dateInput.mjs';
import { bookingMenuTitles } from './handoverBoard.mjs';

export const SETTLE_SYSTEM = '交屋結算';

/** 交屋結算的分頁（戶別資料管理頁 ?sheet=） */
export const SETTLE_SHEETS = [
  { key: 'area', label: '面積找補', icon: 'mdi-ruler-square' },
  { key: 'loan', label: '利息補貼', icon: 'mdi-bank-outline' },
  { key: 'tax', label: '稅金補貼', icon: 'mdi-receipt-text-outline' },
  { key: 'statement', label: '結算單', icon: 'mdi-file-document-outline' },
];
export const SETTLE_SHEET_KEYS = SETTLE_SHEETS.map(s => s.key);
/** 左側選單用：進入交屋結算（停在上次的分頁） */
export const SETTLE_ENTRY = 'settle';

const text = (v) => String(v ?? '').trim();

// ───────────── 選項 ─────────────

export const LOAN_BASES = [
  { key: 'minApproved', label: '核貸與合約銀貸孰低', fields: ['loanApprovedAmount', 'loanContractAmount'] },
  { key: 'minDisbursed', label: '撥款與合約銀貸孰低', fields: ['loanDisbursedAmount', 'loanContractAmount'] },
  { key: 'contract', label: '合約銀貸', fields: ['loanContractAmount'] },
  { key: 'approved', label: '核貸', fields: ['loanApprovedAmount'] },
  { key: 'disbursed', label: '撥款', fields: ['loanDisbursedAmount'] },
];
const LOAN_BASIS_MAP = Object.fromEntries(LOAN_BASES.map(b => [b.key, b]));

/** 基準：接受 key 或中文名稱（戶別欄位存中文名稱，方便 Excel 填寫）；認不出回傳 null */
export function resolveBasis(value) {
  const s = text(value);
  if (!s) return null;
  return LOAN_BASIS_MAP[s] || LOAN_BASES.find(b => b.label === s) || null;
}

export const ROUNDINGS = [
  { key: 'ceil', label: '無條件進位' },
  { key: 'round', label: '四捨五入' },
  { key: 'floor', label: '無條件捨去' },
];

/** 依進位方式取整到元；先去掉浮點誤差，避免 100.0000000001 被進位成 101 */
export function roundBy(x, mode = 'ceil') {
  if (!Number.isFinite(x)) return 0;
  const v = Number(x.toPrecision(12));
  if (mode === 'floor') return Math.floor(v) || 0;
  if (mode === 'round') return excelRound(v, 0);
  return Math.ceil(v) || 0;
}

export const TAX_TYPES = [
  { key: 'land', label: '地價稅', directionKey: 'taxLandDirection' },
  { key: 'house', label: '房屋稅', directionKey: 'taxHouseDirection' },
];
const TAX_TYPE_MAP = Object.fromEntries(TAX_TYPES.map(t => [t.key, t]));

export const TAX_DIRECTIONS = [
  { key: 'seller', label: '建商補貼' },
  { key: 'buyer', label: '買方補繳' },
];
/** 方向：接受 key 或中文名稱；認不出（含空白）回傳 null＝自動判斷 */
export function resolveDirection(value) {
  const s = text(value);
  if (!s) return null;
  const hit = TAX_DIRECTIONS.find(d => d.key === s || d.label === s);
  return hit ? hit.key : null;
}
export const directionLabel = (key) => TAX_DIRECTIONS.find(d => d.key === key)?.label || '';

// ───────────── 戶別欄位 ─────────────

/**
 * 戶別資料（households）上的交屋結算欄位；label 同時是總表欄名與 Excel 上傳表頭
 * 撥款日沿用既有 appropriationDate；貸款銀行沿用既有 bank
 */
export const LOAN_FIELDS = [
  { key: 'handoverDate', label: '交屋日', kind: 'date' },
  { key: 'loanContractAmount', label: '合約銀貸金額(元)', kind: 'money' },
  { key: 'loanApprovedAmount', label: '核貸金額(元)', kind: 'money' },
  { key: 'loanDisbursedAmount', label: '撥款金額(元)', kind: 'money' },
  { key: 'loanRate', label: '貸款利率(%)', kind: 'pct' },
  { key: 'bank', label: '貸款銀行', kind: 'text' },
  { key: 'loanBasis', label: '本戶補貼基準', kind: 'basis' },
  { key: 'loanInterestFixed', label: '利息補貼指定金額(元)', kind: 'money' },
  { key: 'loanNoSubsidy', label: '不補貼利息', kind: 'bool' },
  { key: 'loanNote', label: '利息補貼備註', kind: 'text' },
];
export const TAX_FIELDS = [
  { key: 'taxLandDirection', label: '地價稅方向', kind: 'direction' },
  { key: 'taxHouseDirection', label: '房屋稅方向', kind: 'direction' },
  { key: 'taxNote', label: '稅金備註', kind: 'text' },
];
export const SETTLE_FIELDS = [...LOAN_FIELDS, ...TAX_FIELDS];
export const SETTLE_FIELD_MAP = Object.fromEntries(SETTLE_FIELDS.map(f => [f.key, f]));
export const isSettleNumberKind = (kind) => kind === 'money' || kind === 'pct';

/** 每期稅額存在 households.settleTaxAmounts.{periodId} */
export const TAX_AMOUNTS_FIELD = 'settleTaxAmounts';
export const taxAmountKey = (periodId) => `${TAX_AMOUNTS_FIELD}.${periodId}`;

const LOAN_AMOUNT_LABELS = {
  loanContractAmount: '合約銀貸金額',
  loanApprovedAmount: '核貸金額',
  loanDisbursedAmount: '撥款金額',
};

export const isTruthy = (v) => v === true || (typeof v === 'string' && ['TRUE', 'Y', 'YES', '是', 'V', '1'].includes(v.trim().toUpperCase()));

// ───────────── 日期 ─────────────

const DAY_MS = 86400000;
/** 日期 → 整數日（以當地年月日計，不受時區與時分影響）；無效回傳 null */
export function dayNumber(value) {
  const d = toDateOrNull(value);
  if (!d) return null;
  return Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY_MS);
}
/** 整數日 → 當地午夜 Date */
export function dayToDate(n) {
  const u = new Date(n * DAY_MS);
  return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate());
}

const rocYear = (d) => d.getFullYear() - 1911;
const pad2 = (n) => String(n).padStart(2, '0');

/** 民國日期 115/07/18 */
export function fmtRoc(value) {
  const d = toDateOrNull(value);
  return d ? `${rocYear(d)}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())}` : '';
}

// ───────────── 設定 ─────────────

export const DEFAULT_LOAN_SETTINGS = Object.freeze({ basis: 'minApproved', rounding: 'ceil', housePct: 57 });

/** 期間自動名稱：整年 → 115年；其他 → 115/04–116/06 */
export function autoPeriodLabel(start, end) {
  const s = toDateOrNull(start);
  const e = toDateOrNull(end);
  if (!s || !e) return '';
  const wholeYear = s.getFullYear() === e.getFullYear() && s.getMonth() === 0 && s.getDate() === 1
    && e.getMonth() === 11 && e.getDate() === 31;
  if (wholeYear) return `${rocYear(s)}年`;
  return `${rocYear(s)}/${pad2(s.getMonth() + 1)}–${rocYear(e)}/${pad2(e.getMonth() + 1)}`;
}

/** 課稅期間清理：日期轉 yyyy-MM-dd、算天數；起迄無效的丟掉；依稅別、起日排序 */
export function normalizePeriods(list) {
  const out = [];
  for (const p of Array.isArray(list) ? list : []) {
    if (!p || !TAX_TYPE_MAP[p.type]) continue;
    const id = text(p.id);
    const start = dayNumber(p.start);
    const end = dayNumber(p.end);
    if (!id || start === null || end === null || end < start) continue;
    const paid = dayNumber(p.paidDate);
    out.push({
      id,
      type: p.type,
      label: text(p.label),
      displayLabel: text(p.label) || autoPeriodLabel(p.start, p.end),
      start: formatDateIso(p.start),
      end: formatDateIso(p.end),
      paidDate: paid === null ? '' : formatDateIso(p.paidDate),
      startDay: start,
      endDay: end,
      paidDay: paid,
      days: end - start + 1,
    });
  }
  const typeOrder = (t) => TAX_TYPES.findIndex(x => x.key === t);
  return out.sort((a, b) => typeOrder(a.type) - typeOrder(b.type) || a.startDay - b.startDay);
}

/** 合併建案設定與預設值 */
export function resolveSettleSettings(saved = {}, projectName = '') {
  const s = saved || {};
  const loan = s.loan || {};
  const pct = toNumber(loan.housePct);
  const title = text(s.statement?.title);
  return {
    loan: {
      basis: LOAN_BASIS_MAP[loan.basis] ? loan.basis : DEFAULT_LOAN_SETTINGS.basis,
      rounding: ROUNDINGS.some(r => r.key === loan.rounding) ? loan.rounding : DEFAULT_LOAN_SETTINGS.rounding,
      housePct: pct !== null && pct >= 0 && pct <= 100 ? pct : DEFAULT_LOAN_SETTINGS.housePct,
    },
    tax: { periods: normalizePeriods(s.tax?.periods) },
    statement: {
      title,
      displayTitle: title || `${text(projectName)}交屋結算單`,
    },
  };
}

/** 總表／Excel 的稅額欄名：地價稅 115年(元) */
export const taxColumnLabel = (period) => `${TAX_TYPE_MAP[period.type]?.label || ''} ${period.displayLabel}(元)`;

/** 新期間 id（Firestore 欄位名稱用，只含英數） */
export function newPeriodId(existing = []) {
  const used = new Set(existing.map(p => p.id));
  let id = '';
  do {
    id = `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  } while (used.has(id));
  return id;
}

// ───────────── 交屋日 ─────────────

const HANDOVER_KEYWORD = '交屋';
const VALID_BOOKING_STATUS = ['預約中', '已完成', ''];

/** 交屋預約項目：名稱剛好是「交屋」優先，其次最後一個含「交屋」的項目；沒有回傳 null */
export function handoverBookingType(projectConfig) {
  const titles = bookingMenuTitles(projectConfig);
  if (titles.includes(HANDOVER_KEYWORD)) return HANDOVER_KEYWORD;
  const list = titles.filter(t => t.includes(HANDOVER_KEYWORD));
  return list.length > 0 ? list[list.length - 1] : null;
}

/** 交屋預約日期：有效預約（預約中／已完成）中最晚的一筆 */
export function bookedHandoverDate(household, type) {
  if (!type) return null;
  const info = household?._bookingInfo?.[type];
  if (!info) return null;
  const list = Array.isArray(info.all) && info.all.length > 0 ? info.all : [info];
  let best = null;
  for (const bk of list) {
    if (!VALID_BOOKING_STATUS.includes(text(bk?.status))) continue;
    const d = toDateOrNull(bk?.date);
    if (d && (!best || d > best)) best = d;
  }
  return best;
}

/** 計算用交屋日：總表「交屋日」優先，空白時用交屋預約日期 */
export function effectiveHandoverDate(household, bookingType) {
  const own = toDateOrNull(household?.handoverDate);
  if (own) return { date: own, day: dayNumber(own), source: 'field' };
  const booked = bookedHandoverDate(household, bookingType);
  if (booked) return { date: booked, day: dayNumber(booked), source: 'booking' };
  return { date: null, day: null, source: null };
}

/**
 * 修改交屋日欄（畫面上空白時顯示預約日期）：改 row.handoverDate，沒有改變回傳 false
 * 和畫面上同一天、本來就空白又清空都不算修改，避免只是點進去就把預約日期寫死成交屋日
 * @param {object} row 戶別資料（會被修改）
 * @param {Date|string|null} value 新值
 * @param {Date|null} shown 修改前畫面上的日期
 */
export function editHandoverDate(row, value, shown) {
  if (value === null || value === undefined || text(value) === '') {
    if (!row.handoverDate) return false;
    row.handoverDate = null;
    return true;
  }
  const day = dayNumber(value);
  if (day !== null && day === dayNumber(shown)) return false;
  row.handoverDate = value;
  return true;
}

// ───────────── 利息補貼 ─────────────

/**
 * 單戶利息補貼
 * @param {object} h 戶別資料
 * @param {object} loanSettings resolveSettleSettings().loan
 * @param {{ day: number|null }} handover effectiveHandoverDate() 結果
 */
export function calcLoanSubsidy(h, loanSettings, handover) {
  const settings = loanSettings || DEFAULT_LOAN_SETTINGS;
  const unitBasis = resolveBasis(h?.loanBasis);
  const basis = unitBasis || LOAN_BASIS_MAP[settings.basis] || LOAN_BASIS_MAP.minApproved;
  const amounts = {
    loanContractAmount: toNumber(h?.loanContractAmount),
    loanApprovedAmount: toNumber(h?.loanApprovedAmount),
    loanDisbursedAmount: toNumber(h?.loanDisbursedAmount),
  };
  const rate = toNumber(h?.loanRate);
  const startDay = dayNumber(h?.appropriationDate);
  const endDay = handover?.day ?? null;
  const fixed = toNumber(h?.loanInterestFixed);

  const base = {
    basis,
    basisFromUnit: !!unitBasis,
    amounts,
    rate,
    startDay,
    endDay,
    days: null,
    basisAmount: null,
    formulaAmount: null,
    amount: null,
    house: null,
    land: null,
    fixed: false,
    missing: [],
    warnings: [],
  };

  if (isTruthy(h?.loanNoSubsidy)) return { ...base, status: 'none', amount: 0, house: 0, land: 0 };

  const missing = [];
  const values = basis.fields.map(f => amounts[f]);
  basis.fields.forEach((f) => { if (!(amounts[f] > 0)) missing.push(LOAN_AMOUNT_LABELS[f]); });
  if (startDay === null) missing.push('撥款日');
  if (endDay === null) missing.push('交屋日');
  if (!(rate > 0)) missing.push('貸款利率');

  const out = { ...base, missing };
  if (missing.length === 0) {
    const days = endDay - startDay + 1;
    out.days = Math.max(0, days);
    if (days < 1) out.warnings.push('交屋日早於撥款日');
    out.basisAmount = Math.min(...values);
    out.formulaAmount = roundBy(out.basisAmount * rate * out.days / 36500, settings.rounding);
  }

  if (fixed !== null) {
    out.fixed = true;
    out.amount = fixed;
  } else if (missing.length === 0) {
    out.amount = out.formulaAmount;
  }
  out.status = out.amount === null ? 'missing' : 'ok';
  if (out.amount !== null) {
    out.house = excelRound(out.amount * settings.housePct / 100, 0);
    out.land = out.amount - out.house;
  }
  return out;
}

// ───────────── 稅金補貼 ─────────────

/**
 * 單戶單一稅別
 * status：unset（建案沒有設定此稅別的期間）／missing（缺交屋日或稅額）／noPeriod（交屋日不在任何期間）／ok
 * signed：正數＝買方補繳，負數＝建商補貼
 */
export function calcTaxItem(type, h, periods, handover) {
  const meta = TAX_TYPE_MAP[type];
  const list = (periods || []).filter(p => p.type === type);
  const override = resolveDirection(h?.[meta.directionKey]);
  const base = {
    type,
    label: meta.label,
    period: null,
    taxAmount: null,
    direction: override,
    directionFromUnit: !!override,
    sellerDays: null,
    buyerDays: null,
    days: null,
    amount: null,
    signed: null,
    missing: [],
  };
  if (list.length === 0) return { ...base, status: 'unset' };
  const day = handover?.day ?? null;
  if (day === null) return { ...base, status: 'missing', missing: ['交屋日'] };
  const period = list.find(p => p.startDay <= day && day <= p.endDay) || null;
  if (!period) return { ...base, status: 'noPeriod', missing: [`${meta.label}期間`] };

  const raw = h?.[TAX_AMOUNTS_FIELD]?.[period.id];
  const taxAmount = toNumber(raw);
  const direction = override || (period.paidDay !== null && day >= period.paidDay ? 'buyer' : 'seller');
  const sellerDays = day - period.startDay + 1;
  const buyerDays = period.days - sellerDays;
  const out = { ...base, period, taxAmount, direction, sellerDays, buyerDays, days: direction === 'buyer' ? buyerDays : sellerDays };
  if (taxAmount === null || taxAmount < 0) {
    return { ...out, status: 'missing', missing: [`${meta.label}稅額`] };
  }
  const amount = excelRound(taxAmount * out.days / period.days, 0);
  return { ...out, status: 'ok', amount, signed: direction === 'buyer' ? amount : -amount };
}

export function calcTaxSubsidy(h, periods, handover) {
  const items = TAX_TYPES.map(t => calcTaxItem(t.key, h, periods, handover));
  const active = items.filter(i => i.status !== 'unset');
  const ready = active.filter(i => i.status === 'ok');
  return {
    items,
    byType: Object.fromEntries(items.map(i => [i.type, i])),
    active: active.length,
    ready: active.length > 0 && ready.length === active.length,
    missing: active.flatMap(i => i.missing).filter((m, i, arr) => arr.indexOf(m) === i),
    net: ready.reduce((s, i) => s + i.signed, 0),
    seller: ready.filter(i => i.direction === 'seller').reduce((s, i) => s + i.amount, 0),
    buyer: ready.filter(i => i.direction === 'buyer').reduce((s, i) => s + i.amount, 0),
  };
}

// ───────────── 戶別清單 ─────────────

const natural = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true, sensitivity: 'base' });
const groupOrder = (g) => (g === SHOP_GROUP ? 1 : g === OTHER_GROUP ? 2 : 0);

/** 排序同面積找補：棟別 → 樓層 → 戶號（店面、其他排最後） */
export function sortUnits(units) {
  return units.sort((a, b) =>
    groupOrder(a.group) - groupOrder(b.group)
    || (a.group !== b.group ? natural(a.group, b.group) : 0)
    || ((a.floor ?? 9999) - (b.floor ?? 9999))
    || natural(a.unitId, b.unitId));
}

/**
 * 每戶的交屋日、利息補貼、稅金補貼
 * @param {Array} households 戶別資料（含 _bookingInfo）
 * @param {object} settings resolveSettleSettings() 結果
 * @param {object} opts { bookingType } 交屋預約項目（handoverBookingType）
 */
export function buildSettleUnits(households = [], settings = resolveSettleSettings(), { bookingType = null } = {}) {
  const units = households
    .filter(h => h && text(h.unitId))
    .map((h) => {
      const handover = effectiveHandoverDate(h, bookingType);
      return {
        docId: h._docId || h.id || '',
        unitId: text(h.unitId),
        group: unitGroup(h),
        floor: parseFloor(h),
        name: text(h.buyerName),
        household: h,
        handover,
        loan: calcLoanSubsidy(h, settings.loan, handover),
        tax: calcTaxSubsidy(h, settings.tax.periods, handover),
      };
    });
  return sortUnits(units);
}

export function summarizeLoan(units) {
  const ready = units.filter(u => u.loan.status === 'ok');
  return {
    total: units.length,
    ready: ready.length,
    missing: units.filter(u => u.loan.status === 'missing').length,
    none: units.filter(u => u.loan.status === 'none').length,
    amount: ready.reduce((s, u) => s + u.loan.amount, 0),
    house: ready.reduce((s, u) => s + u.loan.house, 0),
    land: ready.reduce((s, u) => s + u.loan.land, 0),
  };
}

export function summarizeTax(units) {
  const ready = units.filter(u => u.tax.ready);
  return {
    total: units.length,
    ready: ready.length,
    missing: units.length - ready.length,
    seller: ready.reduce((s, u) => s + u.tax.seller, 0),
    buyer: ready.reduce((s, u) => s + u.tax.buyer, 0),
    net: ready.reduce((s, u) => s + u.tax.net, 0),
  };
}

// ───────────── 交屋結算單 ─────────────

const money = (n) => (Number.isFinite(n) ? excelRound(n, 0).toLocaleString('en-US') : '');
const pctText = (n) => `${excelRound(Number(n) || 0, 4)}%`;

/** 利息補貼計算說明（結算單、清單共用） */
export function loanFormulaText(loan) {
  if (!loan || loan.basisAmount === null) return '';
  return `${money(loan.basisAmount)} × ${pctText(loan.rate)} ÷ 365 × ${loan.days} 天`;
}

/** 稅金計算說明 */
export function taxFormulaText(item) {
  if (!item?.period || item.days === null) return '';
  return `${money(item.taxAmount)} × ${item.days} ÷ ${item.period.days} 天`;
}

/**
 * 一戶的結算單
 * @param {object|null} areaUnit buildAreaUnits() 的一戶（沒有 calc 的視為資料不足）
 * @param {object} settleUnit buildSettleUnits() 的一戶
 * @returns {{ items, missing, total, ready }}
 *   items：可列入的項目 [{ key, label, period, formula, amount }]（amount 正＝買方補繳、負＝建商退）
 *   missing：沒列入的項目與原因 [{ label, reasons }]
 */
export function buildStatement(areaUnit, settleUnit, areaSettings) {
  const items = [];
  const missing = [];

  if (areaUnit?.calc) {
    items.push({
      key: 'area',
      label: '面積找補',
      period: '',
      formula: `找補 ${money(areaUnit.calc.sum.amount)} × 實收 ${pctText(areaSettings?.payPct ?? 100)}`,
      amount: areaUnit.calc.pay,
    });
  } else {
    missing.push({ label: '面積找補', reasons: areaUnit?.missing?.length ? areaUnit.missing : ['沒有面積資料'] });
  }

  const loan = settleUnit?.loan;
  if (loan?.status === 'ok') {
    items.push({
      key: 'loan',
      label: '貸款利息補貼',
      period: loan.startDay !== null && loan.endDay !== null
        ? `${formatDateSlash(dayToDate(loan.startDay))}–${formatDateSlash(dayToDate(loan.endDay))}`
        : '',
      formula: loan.fixed ? '指定金額' : loanFormulaText(loan),
      amount: -loan.amount,
    });
  } else if (loan?.status === 'missing') {
    missing.push({ label: '貸款利息補貼', reasons: loan.missing });
  }

  for (const item of settleUnit?.tax?.items || []) {
    if (item.status === 'unset') continue;
    if (item.status !== 'ok') {
      missing.push({ label: item.label, reasons: item.missing });
      continue;
    }
    const p = item.period;
    const handover = settleUnit.handover.day;
    const range = item.direction === 'buyer'
      ? `${formatDateSlash(dayToDate(handover + 1))}–${formatDateSlash(dayToDate(p.endDay))}`
      : `${formatDateSlash(dayToDate(p.startDay))}–${formatDateSlash(dayToDate(handover))}`;
    items.push({
      key: `tax-${item.type}`,
      label: `${item.label}（${directionLabel(item.direction)}）`,
      period: item.days > 0 ? range : '',
      formula: taxFormulaText(item),
      amount: item.signed,
    });
  }

  const total = items.reduce((s, i) => s + i.amount, 0);
  return { items, missing, total, ready: items.length > 0 };
}

// ───────────── 檔名 ─────────────

const safeName = (s) => text(s).replace(/[\\/:*?"<>|]/g, '_');
const stamp = (d = new Date()) => `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
export function settleFileName(projectName, kind, unit, ext) {
  const parts = [safeName(projectName), kind];
  if (unit) parts.push(safeName(unit.unitId), safeName(unit.name));
  else parts.push(stamp());
  return `${parts.filter(Boolean).join('_')}.${ext}`;
}
