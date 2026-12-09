// 退戶補調價：計算規則（functions CJS 版本）
// 前端對應檔案：src/utils/priceCatchUp.js（請保持一致；scripts/tests/priceCatchUp.test.mjs 會比對兩份輸出）
//
// 情境：戶別成交期間，未售戶做過調價（排程調價）；該戶退戶後表價／底價仍是成交當時的舊價。
// 規則：
//   - 一次調價＝一個步驟，依時間先後逐步套在「目前價格」上；每一步沿用排程調價的算法與尾數規則
//     （utils/scheduledPricePlan.js），因此結果等同該戶當時未售、一路被調整下來。
//   - 每一步拆成項目：房屋表價、房屋底價、每個車位的表價／底價，可各自取消（step.off）。
//     取消的項目不套用，後面的步驟以沒套用的價格接著算。
//   - 該步驟已處理過的項目（排程當時已調到、或之前補過）放在 step.done，不再列出。
//   - 手動新增的步驟：房屋用每坪／每戶／百分比，車位每個加固定金額（parking.flat，不分形式）。

const { PRICE_GROUPS, toPriceNumber, deriveTotalPrice } = require('./priceDerive');
const {
  PRICE_KINDS, KIND_LABEL, PARKING_FIELD, parkingTypeKey, planPriceUpdate,
} = require('./scheduledPricePlan');

const MANUAL_HOUSE_MODES = ['perPing', 'perUnit', 'percent'];
const HOUSE_MODE_UNIT = { perPing: '萬/坪', perUnit: '萬/戶', percent: '%' };

const text = (v) => (v === null || v === undefined ? '' : String(v).trim());
const round2 = (n) => Math.round(n * 100) / 100;
const groupOf = (kind) => PRICE_GROUPS[kind === 'list' ? 0 : 1];

const houseKey = (kind) => `h:${kind}`;
const parkingKey = (spotId, kind) => `p:${spotId}:${kind}`;

/** 項目名稱（畫面、紀錄共用） */
function itemLabel(item) {
  const kind = KIND_LABEL[item.priceKind] || '';
  return item.kind === 'parking' ? `車位 ${item.id} ${kind}` : `房屋${kind}`;
}

/** 把步驟設定轉成排程調價的設定：對象固定視為未售、不套日期條件 */
function stepPlanConfig(config, spots) {
  const c = config && typeof config === 'object' ? config : {};
  const parking = c.parking && typeof c.parking === 'object' ? c.parking : {};
  const flat = parking.flat && typeof parking.flat === 'object' ? parking.flat : null;
  let parkingCfg = parking;
  if (flat) {
    const entry = {};
    for (const kind of PRICE_KINDS) {
      const n = toPriceNumber(flat[kind]);
      if (n !== null) entry[kind] = n;
    }
    const amounts = {};
    if (Object.keys(entry).length) spots.forEach(s => { amounts[parkingTypeKey(s)] = entry; });
    parkingCfg = { enabled: Object.keys(amounts).length > 0, mode: 'fixed', amounts };
  }
  return {
    statuses: [''],
    dateRules: [],
    buildings: c.buildings,
    excludedUnitIds: c.excludedUnitIds,
    house: c.house,
    parking: parkingCfg,
  };
}

/**
 * 一個步驟在目前價格上會產生的項目。
 * @returns {object[]} 每項 { key, kind, id, priceKind, from, to, fields }；無法計算時 { key, ..., skip }
 */
function stepItems(unit, spots, step) {
  const done = new Set(Array.isArray(step.done) ? step.done : []);
  const blankUnit = { ...unit, salesStatus_backend: null, status: null };
  const blankSpots = spots.map(s => ({ ...s, status_backend: null, buyerUnitId: null }));
  const plan = planPriceUpdate([blankUnit], blankSpots, stepPlanConfig(step.config, blankSpots));
  const items = [];

  const houseRow = plan.households.find(r => !r.excluded);
  if (houseRow) {
    for (const kind of PRICE_KINDS) {
      const g = groupOf(kind);
      const key = houseKey(kind);
      if (done.has(key)) continue;
      const change = houseRow.changes[g.only];
      if (change) {
        items.push({
          key, kind: 'household', id: houseRow.id, priceKind: kind,
          from: deriveTotalPrice(change.from, unit[g.terrace]),
          to: deriveTotalPrice(change.to, unit[g.terrace]),
          fields: { [g.only]: change, [g.total]: houseRow.changes[g.total] },
        });
      } else {
        const skip = houseRow.skips.find(s => s.startsWith(KIND_LABEL[kind]) || s === '無房屋坪數');
        if (skip && stepTouchesHouse(step.config, kind, houseRow.id)) {
          items.push({ key, kind: 'household', id: houseRow.id, priceKind: kind, skip });
        }
      }
    }
  }

  for (const row of plan.parkings) {
    if (row.excluded) continue;
    for (const kind of PRICE_KINDS) {
      const key = parkingKey(row.id, kind);
      if (done.has(key)) continue;
      const change = row.changes[PARKING_FIELD[kind]];
      if (change) {
        items.push({
          key, kind: 'parking', id: row.id, priceKind: kind,
          from: change.from, to: change.to,
          fields: { [PARKING_FIELD[kind]]: change },
        });
      } else {
        const skip = row.skips.find(s => s.startsWith(KIND_LABEL[kind]));
        if (skip) items.push({ key, kind: 'parking', id: row.id, priceKind: kind, skip });
      }
    }
  }
  return items;
}

function stepTouchesHouse(config, kind, unitId) {
  const house = (config && config.house) || {};
  if (house.mode === 'manual') return toPriceNumber(house.manual && house.manual[unitId] && house.manual[unitId][kind]) !== null;
  return toPriceNumber(house[kind]) !== null;
}

/**
 * 依序套用各步驟。
 * @param {object} unit 戶別目前資料（需含 unitId、building、area_house_ping 與表價／底價明細欄位）
 * @param {object[]} spots 這次退戶釋出的車位目前資料
 * @param {object[]} steps [{ id, config, off?: string[], done?: string[] }]
 * @returns {{ steps: object[], totals: object[], unitUpdate: object, spotUpdates: object, changed: boolean }}
 *   steps[i].items 每項多一個 picked；totals 為每個項目從最初到最後的 { key, kind, id, priceKind, from, to, delta }
 */
function applyCatchUpSteps(unit, spots, steps) {
  let currentUnit = { ...(unit || {}) };
  const currentSpots = new Map((Array.isArray(spots) ? spots : []).filter(s => s && text(s.spotId)).map(s => [text(s.spotId), { ...s }]));
  const outSteps = [];
  const totalByKey = new Map();
  const unitUpdate = {};
  const spotUpdates = {};

  for (const step of Array.isArray(steps) ? steps : []) {
    const off = new Set(Array.isArray(step.off) ? step.off : []);
    const items = stepItems(currentUnit, [...currentSpots.values()], step).map(item => ({
      ...item,
      picked: !item.skip && !off.has(item.key),
    }));
    for (const item of items) {
      if (!item.picked) continue;
      const to = {};
      for (const [field, c] of Object.entries(item.fields)) to[field] = c.to;
      if (item.kind === 'household') {
        currentUnit = { ...currentUnit, ...to };
        Object.assign(unitUpdate, to);
      } else {
        currentSpots.set(item.id, { ...currentSpots.get(item.id), ...to });
        spotUpdates[item.id] = { ...(spotUpdates[item.id] || {}), ...to };
      }
      const total = totalByKey.get(item.key);
      if (total) total.to = item.to;
      else totalByKey.set(item.key, { key: item.key, kind: item.kind, id: item.id, priceKind: item.priceKind, from: item.from, to: item.to });
    }
    outSteps.push({ id: step.id, items });
  }

  // 合計固定順序：房屋表價、房屋底價，再來各車位的表價、底價
  const totals = [...totalByKey.values()]
    .map(t => ({ ...t, delta: round2((t.to || 0) - (t.from || 0)) }))
    .sort((a, b) => (
      (a.kind === 'parking') - (b.kind === 'parking')
      || String(a.id).localeCompare(String(b.id), 'zh-Hant', { numeric: true })
      || PRICE_KINDS.indexOf(a.priceKind) - PRICE_KINDS.indexOf(b.priceKind)
    ));
  return { steps: outSteps, totals, unitUpdate, spotUpdates, changed: totals.length > 0 };
}

/** 手動新增的步驟設定：只留有效內容；沒有任何調整回 null */
function normalizeManualStep(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const house = r.house && typeof r.house === 'object' ? r.house : {};
  const parking = r.parking && typeof r.parking === 'object' ? r.parking : {};
  // 可傳入表單內容（parking: { list, floor }）或已整理過的設定（parking: { flat }）
  const flat = parking.flat && typeof parking.flat === 'object' ? parking.flat : parking;
  const mode = MANUAL_HOUSE_MODES.includes(house.mode) ? house.mode : 'perPing';
  const config = {
    house: { mode, list: toPriceNumber(house.list), floor: toPriceNumber(house.floor) },
    parking: { flat: { list: toPriceNumber(flat.list), floor: toPriceNumber(flat.floor) } },
  };
  const any = [config.house.list, config.house.floor, config.parking.flat.list, config.parking.flat.floor].some(n => n !== null && n !== 0);
  return any ? config : null;
}

const signed = (n) => `${n > 0 ? '+' : ''}${round2(n)}`;

/** 手動步驟的一句話說明 */
function describeManualStep(config) {
  const c = normalizeManualStep(config);
  if (!c) return '';
  const parts = [];
  const unit = HOUSE_MODE_UNIT[c.house.mode];
  const house = PRICE_KINDS.filter(k => c.house[k]).map(k => `${KIND_LABEL[k]} ${signed(c.house[k])}${unit}`);
  if (house.length) parts.push(`房屋 ${house.join('、')}`);
  const parking = PRICE_KINDS.filter(k => c.parking.flat[k]).map(k => `${KIND_LABEL[k]} ${signed(c.parking.flat[k])}萬`);
  if (parking.length) parts.push(`車位 ${parking.join('、')}`);
  return parts.join('；');
}

module.exports = {
  MANUAL_HOUSE_MODES,
  HOUSE_MODE_UNIT,
  houseKey,
  parkingKey,
  itemLabel,
  stepItems,
  applyCatchUpSteps,
  normalizeManualStep,
  describeManualStep,
};
