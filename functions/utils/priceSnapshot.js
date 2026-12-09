// 全案價格快照：列組裝、與目前資料比對、還原計畫（純函式，Firestore 讀寫在 scheduledUpdates.js）
//
// 快照只存價格相關欄位（不存客戶姓名、電話等個資）。
// 比對以戶別 unitId／車位 spotId 對應；還原只改表價、底價（戶別總價由 finalizeHouseholdUpdate 重算），
// 成交價與銷控狀態只供查看。快照時不是小訂／補足／簽約、現在是的列標示為「快照後成交」。

const { sameValue, finalizeHouseholdUpdate } = require('./scheduledUpdateDiff');
const { householdStatus, parkingStatus } = require('./scheduledPricePlan');
const { FORMAL_PARKING_STATUSES } = require('./salesStatusGroups');

const KINDS = ['household', 'parking'];

// 快照保存的欄位（id 欄位在前）
const SNAPSHOT_FIELDS = {
  household: [
    'unitId', 'building', 'floor', 'layout', 'area_house_ping', 'area_terrace_ping', 'salesStatus_backend',
    'price_list_house_only', 'price_list_terrace', 'price_list_house_total',
    'price_floor_house_only', 'price_floor_terrace', 'price_floor_house_total',
    'price_transaction_house',
  ],
  parking: ['spotId', 'type', 'type2', 'status_backend', 'buyerUnitId', 'price_list', 'price_floor', 'price_transaction'],
};

const ID_FIELD = { household: 'unitId', parking: 'spotId' };
const STATUS_FIELD = { household: 'salesStatus_backend', parking: 'status_backend' };

// 還原時會改回的欄位：只有表價、底價
const RESTORE_FIELDS = {
  household: ['price_list_house_only', 'price_list_terrace', 'price_floor_house_only', 'price_floor_terrace'],
  parking: ['price_list', 'price_floor'],
};

// 比對時列出的欄位（不含 id）
const COMPARE_FIELDS = {
  household: SNAPSHOT_FIELDS.household.filter(k => k !== 'unitId'),
  parking: SNAPSHOT_FIELDS.parking.filter(k => k !== 'spotId'),
};

const DEAL_STATUSES = FORMAL_PARKING_STATUSES; // 小訂、補足、簽約
const COLLECTION_OF = { household: 'salesHouseholds', parking: 'salesParkings' };

const text = (v) => (v === null || v === undefined ? '' : String(v).trim());
const round2 = (n) => Math.round(n * 100) / 100;
const naturalCompare = (a, b) => String(a).localeCompare(String(b), 'zh-Hant', { numeric: true });

/** 快照欄位值：只留數字／文字／布林，其他（物件、時間）一律 null */
function snapshotValue(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    const s = v.trim();
    return s === '' ? null : s;
  }
  if (typeof v === 'boolean') return v;
  return null;
}

/** 單一戶別／車位的快照列 */
function buildSnapshotRow(kind, entry) {
  const data = (entry && entry.data) || {};
  const row = { docId: text(entry && entry.docId) };
  for (const key of SNAPSHOT_FIELDS[kind]) row[key] = snapshotValue(data[key]);
  row[ID_FIELD[kind]] = text(data[ID_FIELD[kind]]);
  // 狀態沿用排程規則：戶別 salesStatus_backend 空值時看 status
  row[STATUS_FIELD[kind]] = (kind === 'household' ? householdStatus(data) : parkingStatus(data)) || null;
  return row;
}

function sortRows(kind, rows) {
  return rows.sort((a, b) => (kind === 'household'
    ? naturalCompare(text(a.building), text(b.building)) || naturalCompare(a.unitId, b.unitId)
    : naturalCompare(a.spotId, b.spotId)));
}

/**
 * 全案快照列（同一 id 只取第一筆，與排程執行一致）。
 * @param {{docId: string, data: object}[]} households
 * @param {{docId: string, data: object}[]} parkings
 */
function buildSnapshotRows(households, parkings) {
  const out = {};
  const sources = { household: households, parking: parkings };
  for (const kind of KINDS) {
    const seen = new Set();
    const rows = [];
    for (const entry of Array.isArray(sources[kind]) ? sources[kind] : []) {
      const id = text(entry && entry.data && entry.data[ID_FIELD[kind]]);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      rows.push(buildSnapshotRow(kind, entry));
    }
    out[kind] = sortRows(kind, rows);
  }
  return { households: out.household, parkings: out.parking };
}

const isDealStatus = (s) => DEAL_STATUSES.includes(text(s));

function numberOf(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
  return null;
}

/** 價格欄位的價差（現在 − 當時）；任一邊沒有數字就不算 */
function priceDelta(key, then, now) {
  if (!key.startsWith('price_')) return null;
  const a = numberOf(then);
  const b = numberOf(now);
  return a === null || b === null ? null : round2(b - a);
}

function indexRows(kind, rows) {
  const map = new Map();
  for (const row of Array.isArray(rows) ? rows : []) {
    const id = text(row && row[ID_FIELD[kind]]);
    if (id && !map.has(id)) map.set(id, row);
  }
  return map;
}

function diffKind(kind, thenRows, nowRows) {
  const thenMap = indexRows(kind, thenRows);
  const nowMap = indexRows(kind, nowRows);
  const statusKey = STATUS_FIELD[kind];
  const restoreKeys = new Set(RESTORE_FIELDS[kind]);
  const rows = [];
  for (const [id, then] of thenMap) {
    const now = nowMap.get(id);
    if (!now) {
      rows.push({ kind, id, change: 'removed', then, now: null, fields: [], restorable: false, newlyDealt: false });
      continue;
    }
    const fields = [];
    for (const key of COMPARE_FIELDS[kind]) {
      if (sameValue(then[key], now[key])) continue;
      fields.push({ key, then: then[key] ?? null, now: now[key] ?? null, delta: priceDelta(key, then[key], now[key]), restore: restoreKeys.has(key) });
    }
    if (!fields.length) continue;
    rows.push({
      kind,
      id,
      change: 'changed',
      then,
      now,
      fields,
      restorable: fields.some(f => f.restore),
      newlyDealt: !isDealStatus(then[statusKey]) && isDealStatus(now[statusKey]),
    });
  }
  for (const [id, now] of nowMap) {
    if (!thenMap.has(id)) rows.push({ kind, id, change: 'added', then: null, now, fields: [], restorable: false, newlyDealt: false });
  }
  const buildingOf = r => (kind === 'household' ? text((r.now || r.then).building) : '');
  return rows.sort((a, b) => naturalCompare(buildingOf(a), buildingOf(b)) || naturalCompare(a.id, b.id));
}

/**
 * 快照與目前資料比對：只列有差異、已不存在、快照後新增的列。
 * @param {{households: object[], parkings: object[]}} snapshot 快照列
 * @param {{households: object[], parkings: object[]}} current 目前資料（同樣以 buildSnapshotRows 組出）
 */
function diffSnapshot(snapshot, current) {
  const households = diffKind('household', snapshot && snapshot.households, current && current.households);
  const parkings = diffKind('parking', snapshot && snapshot.parkings, current && current.parkings);
  const count = (rows, change) => rows.filter(r => r.change === change).length;
  return {
    households,
    parkings,
    summary: {
      unitChanged: count(households, 'changed'),
      unitRemoved: count(households, 'removed'),
      unitAdded: count(households, 'added'),
      parkingChanged: count(parkings, 'changed'),
      parkingRemoved: count(parkings, 'removed'),
      parkingAdded: count(parkings, 'added'),
    },
  };
}

/** 預設勾選：有可還原的價格差異，且不是快照後才成交 */
function defaultRestoreIds(diff) {
  const pick = rows => (rows || []).filter(r => r.change === 'changed' && r.restorable && !r.newlyDealt).map(r => r.id);
  return { unitIds: pick(diff && diff.households), spotIds: pick(diff && diff.parkings) };
}

/**
 * 單筆還原：把表價、底價改回快照值；戶別總價重算。
 * @param {'household'|'parking'} kind
 * @param {object} thenRow 快照列
 * @param {object} current 目前資料
 * @returns {{ update: object, changes: object }}
 */
function planRowRestore(kind, thenRow, current) {
  const update = {};
  for (const key of RESTORE_FIELDS[kind]) {
    const target = thenRow ? (thenRow[key] ?? null) : null;
    if (sameValue(current ? current[key] : undefined, target)) continue;
    update[key] = target;
  }
  if (kind === 'household') return finalizeHouseholdUpdate(current || {}, update);
  const changes = {};
  for (const [key, value] of Object.entries(update)) {
    changes[key] = { from: current && current[key] !== undefined ? current[key] : null, to: value };
  }
  return { update, changes };
}

/**
 * 還原計畫：以還原當下的資料重新比對，只處理勾選的戶別／車位。
 * @param {{households: object[], parkings: object[]}} snapshot 快照列
 * @param {{households: {docId, data}[], parkings: {docId, data}[]}} current 目前資料
 * @param {{unitIds: string[], spotIds: string[]}} selection
 * @returns {{ writes: object[], skipped: object[], unitsRestored: number, parkingsRestored: number, newlyDealt: object[] }}
 */
function planSnapshotRestore(snapshot, current, selection) {
  const writes = [];
  const skipped = [];
  const newlyDealt = [];
  const counts = { household: 0, parking: 0 };
  const uniqueIds = list => [...new Set((Array.isArray(list) ? list : []).map(text).filter(Boolean))];
  const selected = {
    household: uniqueIds(selection && selection.unitIds),
    parking: uniqueIds(selection && selection.spotIds),
  };
  const snapshotRows = { household: snapshot && snapshot.households, parking: snapshot && snapshot.parkings };
  const currentEntries = { household: current && current.households, parking: current && current.parkings };
  for (const kind of KINDS) {
    const thenMap = indexRows(kind, snapshotRows[kind]);
    const nowMap = new Map();
    for (const entry of Array.isArray(currentEntries[kind]) ? currentEntries[kind] : []) {
      const id = text(entry && entry.data && entry.data[ID_FIELD[kind]]);
      if (id && !nowMap.has(id)) nowMap.set(id, entry);
    }
    for (const id of selected[kind]) {
      const then = thenMap.get(id);
      if (!then) {
        skipped.push({ kind, id, reason: '快照中沒有' });
        continue;
      }
      const entry = nowMap.get(id);
      if (!entry) {
        skipped.push({ kind, id, reason: '目前已不存在' });
        continue;
      }
      const data = entry.data || {};
      const r = planRowRestore(kind, then, data);
      if (!Object.keys(r.update).length) {
        skipped.push({ kind, id, reason: '表價底價與快照相同' });
        continue;
      }
      const nowStatus = kind === 'household' ? householdStatus(data) : parkingStatus(data);
      if (!isDealStatus(then[STATUS_FIELD[kind]]) && isDealStatus(nowStatus)) newlyDealt.push({ kind, id });
      writes.push({ collection: COLLECTION_OF[kind], docId: entry.docId, kind, id, update: r.update, changes: r.changes });
      counts[kind] += 1;
    }
  }
  return { writes, skipped, unitsRestored: counts.household, parkingsRestored: counts.parking, newlyDealt };
}

/** 快照列分塊（避免單一文件超過 1MB）：[{ kind, index, rows }] */
function chunkSnapshotRows(rows, size = 400) {
  const chunks = [];
  const sources = { household: rows && rows.households, parking: rows && rows.parkings };
  for (const kind of KINDS) {
    const list = Array.isArray(sources[kind]) ? sources[kind] : [];
    for (let i = 0, index = 0; i < list.length; i += size, index += 1) {
      chunks.push({ id: `${kind === 'household' ? 'h' : 'p'}${String(index).padStart(4, '0')}`, kind, index, rows: list.slice(i, i + size) });
    }
  }
  return chunks;
}

/** 分塊讀回後組成快照列（依塊序） */
function mergeSnapshotChunks(chunks) {
  const sorted = [...(Array.isArray(chunks) ? chunks : [])]
    .filter(c => c && KINDS.includes(c.kind))
    .sort((a, b) => (a.kind === b.kind ? (a.index || 0) - (b.index || 0) : (a.kind === 'household' ? -1 : 1)));
  const out = { households: [], parkings: [] };
  for (const c of sorted) (c.kind === 'household' ? out.households : out.parkings).push(...(c.rows || []));
  return out;
}

module.exports = {
  SNAPSHOT_FIELDS,
  RESTORE_FIELDS,
  COMPARE_FIELDS,
  DEAL_STATUSES,
  snapshotValue,
  buildSnapshotRow,
  buildSnapshotRows,
  isDealStatus,
  diffSnapshot,
  defaultRestoreIds,
  planRowRestore,
  planSnapshotRestore,
  chunkSnapshotRows,
  mergeSnapshotChunks,
};
