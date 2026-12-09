/**
 * 銷控網格下載 PDF — 總銷統計（docs/銷控網格下載PDF-spec.md §3.4）
 *
 * 全案數字（不受畫面住家／店面切換影響），純函式、不依賴 Vue。
 * 金額單位皆為萬：用原始數值加總，顯示時才四捨五入。
 */
import { isDealParking, buildUnitStatusMap } from './salesStatusGroups.js';

// 可採用成交價的戶別後台狀態（同 getDisplayTotalPrice）
const TRANSACTION_STATUSES = ['小訂', '補足', '簽約'];

const toNum = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const isFormalStatus = (status) => TRANSACTION_STATUSES.includes(status);

/**
 * 單戶總價與露台價（與 SalesControlSystem getDisplayTotalPrice 銷控模式同口徑，不逐戶四捨五入）。
 * 採用成交價的戶露台價為 0（成交價無拆分，露台含在總銷內）。
 */
export function getHouseholdPrice(h, priceDisplayMode) {
  const list = toNum(h?.price_list_house_total);
  if (priceDisplayMode === 'transaction') {
    const deal = toNum(h?.price_transaction_house);
    if (isFormalStatus(h?.salesStatus_backend) && deal) return { total: deal, terrace: 0 };
    return { total: list, terrace: toNum(h?.price_list_terrace) };
  }
  if (priceDisplayMode === 'floor') {
    const floor = toNum(h?.price_floor_house_total);
    if (floor) return { total: floor, terrace: toNum(h?.price_floor_terrace) };
    return { total: list, terrace: toNum(h?.price_list_terrace) };
  }
  return { total: list, terrace: toNum(h?.price_list_terrace) };
}

/** 單一車位價格；unitStatus 為綁定戶別的後台狀態 */
export function getParkingPrice(p, priceDisplayMode, unitStatus) {
  const list = toNum(p?.price_list);
  if (priceDisplayMode === 'floor') return toNum(p?.price_floor) || list;
  if (priceDisplayMode === 'transaction') {
    const deal = toNum(p?.price_transaction);
    if (deal && isFormalStatus(unitStatus) && isDealParking(p, undefined, unitStatus)) return deal;
    return list;
  }
  return list;
}

/** 全案原始數字（未四捨五入） */
export function computeSalesSummary({ households, parkings, priceDisplayMode = 'list' } = {}) {
  const units = Array.isArray(households) ? households.filter(Boolean) : [];
  const spots = Array.isArray(parkings) ? parkings.filter(Boolean) : [];

  const home = { count: 0, area: 0, total: 0 };
  const store = { count: 0, area: 0, total: 0 };
  let terrace = 0;
  for (const h of units) {
    const bucket = h.layout === '店面' ? store : home;
    const price = getHouseholdPrice(h, priceDisplayMode);
    bucket.count += 1;
    bucket.area += toNum(h.area_house_ping);
    bucket.total += price.total - price.terrace;
    terrace += price.terrace;
  }

  const statusOf = buildUnitStatusMap(units);
  let parking = 0;
  for (const p of spots) parking += getParkingPrice(p, priceDisplayMode, statusOf.get(p.buyerUnitId));

  return {
    home,
    store,
    parking: { count: spots.length, total: parking },
    terrace,
    grandTotal: home.total + store.total + parking + terrace,
  };
}

const fmt2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmt0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

const fmtPing = (v) => `${fmt2.format(v)}坪`;
const fmtWan = (v) => `${fmt0.format(Math.round(v))}萬`;
const fmtAvg = (total, area) => (area ? `${fmt2.format(total / area)}萬/坪` : '-');

/**
 * 總銷統計表列
 * 省略規則：無店面戶 → 省略店面三列；無車位 → 省略車位總銷；露台合計為 0 → 省略露台價格
 * @returns {Array<{ key, label, value, highlight }>}
 */
export function buildSalesSummaryRows(opts = {}) {
  const s = computeSalesSummary(opts);
  const rows = [
    { key: 'homeArea', label: '住家總售坪', value: fmtPing(s.home.area), highlight: false },
    { key: 'homeTotal', label: '住家總銷', value: fmtWan(s.home.total), highlight: false },
    { key: 'homeAvg', label: '住家均價', value: fmtAvg(s.home.total, s.home.area), highlight: true },
  ];
  if (s.store.count > 0) {
    rows.push(
      { key: 'storeArea', label: '店面總售坪', value: fmtPing(s.store.area), highlight: false },
      { key: 'storeTotal', label: '店面總銷', value: fmtWan(s.store.total), highlight: false },
      { key: 'storeAvg', label: '店面均價', value: fmtAvg(s.store.total, s.store.area), highlight: true },
    );
  }
  if (s.parking.count > 0) rows.push({ key: 'parkingTotal', label: '車位總銷', value: fmtWan(s.parking.total), highlight: false });
  if (s.terrace) rows.push({ key: 'terraceTotal', label: '露台價格', value: fmtWan(s.terrace), highlight: false });
  rows.push({ key: 'grandTotal', label: '全案總銷', value: fmtWan(s.grandTotal), highlight: true });
  return rows;
}
