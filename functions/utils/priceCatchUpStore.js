// 退戶補調價：Firestore 讀寫與 scheduledUpdateApi 的 catchUp action（計算規則見 ./priceCatchUp.js）
//
// 「錯過的調價」＝該戶成交期間（最早的小訂／補足／簽約日期～退戶當下）執行完成的調價排程，
//   排程對象含空白狀態、棟別符合、沒手動排除該戶，且排程的異動紀錄（changes）裡沒有這一戶／這個車位。
//   已還原、已取消、失敗的排程與 Excel 排程不列入；直接改價沒有紀錄，由使用者手動新增步驟。
// 車位只處理這次退戶釋出、目前仍沒有買方的車位。
//
// 集合 priceCatchUps/{id}：每次補調價一筆
//   projectId, unitId, cancelledDocId, at, by: { userKey, name },
//   steps: [{ jobId（手動為 null）, at（排程執行時間毫秒）, summary, items: [{ key, kind, id, priceKind, from, to }] }],
//   totals: [{ key, kind, id, priceKind, from, to, delta }], jobKeys: { jobId: [已補的項目 key] }
// 權限由 scheduledUpdateApi 入口的 getAccess 統一檢查。

const { HttpsError } = require('firebase-functions/v2/https');
const { FieldPath, FieldValue } = require('@google-cloud/firestore');
const {
  DATE_FIELDS, dateKey, normalizePriceConfig, describePriceConfig,
} = require('./scheduledPricePlan');
const { finalizeHouseholdUpdate } = require('./scheduledUpdateDiff');
const {
  houseKey, parkingKey, stepItems, applyCatchUpSteps, normalizeManualStep, describeManualStep,
} = require('./priceCatchUp');

const COLLECTION = 'priceCatchUps';
const JOBS = 'scheduledUpdates';
const MAX_STEPS = 60;
const PRICE_KINDS = ['list', 'floor'];
const UNIT_FIELDS = [
  'unitId', 'building', 'floor', 'area_house_ping',
  'price_list_house_only', 'price_list_terrace', 'price_list_house_total',
  'price_floor_house_only', 'price_floor_terrace', 'price_floor_house_total',
];
const SPOT_FIELDS = ['spotId', 'type2', 'floor', 'price_list', 'price_floor'];

const text = (v) => (v === null || v === undefined ? '' : String(v).trim());
const serverTime = () => FieldValue.serverTimestamp();
const millisOf = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : null);
const pick = (data, fields) => Object.fromEntries(fields.map(f => [f, data[f] === undefined ? null : data[f]]));

function updateArgs(update) {
  const args = [];
  for (const [key, value] of Object.entries(update)) args.push(new FieldPath(key), value);
  args.push(new FieldPath('updatedAt'), serverTime());
  return args;
}

async function findOne(db, collection, projectId, field, value) {
  const snap = await db.collection(collection).where('projectId', '==', projectId).where(field, '==', value).limit(1).get();
  return snap.empty ? null : { docId: snap.docs[0].id, data: snap.docs[0].data() || {} };
}

/** 退戶紀錄文件 ID 尾端的 YYYYMMDDHHMMSS（UTC）＝實際辦理退戶的時間 */
function cancelledAtMs(docId, record) {
  const m = text(docId).match(/_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/);
  if (m) {
    const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    if (Number.isFinite(ms)) return ms;
  }
  const entered = millisOf(record && record._cancellationMeta && record._cancellationMeta.cancellationDate);
  return entered ? entered + 24 * 3600 * 1000 : Date.now();
}

/** 成交期間的起點：最早的小訂／補足／簽約日期（台灣日期）；都沒填回 '' */
function saleStartOf(source) {
  return DATE_FIELDS.map(f => dateKey(source ? source[f] : null)).filter(Boolean).sort()[0] || '';
}

const hasBuyer = (unit) => !!text(unit.buyerName) || DATE_FIELDS.some(f => dateKey(unit[f]));

function slimConfig(config, unitId, spotIds) {
  const cfg = normalizePriceConfig(config);
  const only = (map, ids) => Object.fromEntries(Object.entries(map || {}).filter(([id]) => ids.includes(id)));
  return {
    buildings: cfg.buildings,
    excludedUnitIds: cfg.excludedUnitIds.includes(unitId) ? [unitId] : [],
    house: {
      mode: cfg.house.mode, list: cfg.house.list, floor: cfg.house.floor,
      manual: only(cfg.house.manual, [unitId]), extra: only(cfg.house.extra, [unitId]),
    },
    parking: {
      enabled: cfg.parking.enabled,
      mode: cfg.parking.mode,
      amounts: cfg.parking.amounts,
      manual: only(cfg.parking.manual, spotIds),
      excludedSpotIds: cfg.parking.excludedSpotIds.filter(id => spotIds.includes(id)),
    },
  };
}

function serializeRecord(id, r) {
  return {
    id,
    unitId: text(r.unitId),
    cancelledDocId: text(r.cancelledDocId),
    at: millisOf(r.at) || (typeof r.at === 'number' ? r.at : null),
    by: r.by || null,
    steps: Array.isArray(r.steps) ? r.steps : [],
    totals: Array.isArray(r.totals) ? r.totals : [],
  };
}

/**
 * 讀取戶別、車位、錯過的調價與補調價紀錄。
 * data.cancelledDocId：已退戶（依退戶紀錄）；只給 data.unitId：辦理退戶前（依目前成交資料）。
 */
async function loadContext(db, projectId, data) {
  const cancelledDocId = text(data.cancelledDocId);
  let unitId = text(data.unitId);
  let record = null;
  if (cancelledDocId) {
    const snap = await db.collection('cancelledPurchases').doc(cancelledDocId).get();
    if (!snap.exists) throw new HttpsError('not-found', '找不到退戶紀錄。');
    record = snap.data() || {};
    if (text(record.projectId) !== projectId) throw new HttpsError('permission-denied', '退戶紀錄不屬於此建案。');
    unitId = text(record.unitId);
  }
  if (!unitId) throw new HttpsError('invalid-argument', '缺少戶別。');

  const household = await findOne(db, 'salesHouseholds', projectId, 'unitId', unitId);
  if (!household) throw new HttpsError('not-found', `找不到戶別 ${unitId}。`);

  let spots;
  let blocked = null;
  if (record) {
    const spotIds = [...new Set((Array.isArray(record.parkingData) ? record.parkingData : []).map(p => text(p && p.spotId)).filter(Boolean))];
    const found = await Promise.all(spotIds.map(id => findOne(db, 'salesParkings', projectId, 'spotId', id)));
    // 退戶後已被別戶買走或另有狀態的車位不處理
    spots = found.filter(s => s && !text(s.data.buyerUnitId) && !text(s.data.status_backend));
    if (record._isRestored) blocked = '此筆退戶已復原';
    else if (hasBuyer(household.data)) blocked = '戶別已有新的買方資料';
  } else {
    const snap = await db.collection('salesParkings').where('projectId', '==', projectId).where('buyerUnitId', '==', unitId).get();
    spots = snap.docs.map(d => ({ docId: d.id, data: d.data() || {} })).filter(s => text(s.data.spotId));
  }
  spots.sort((a, b) => text(a.data.spotId).localeCompare(text(b.data.spotId), 'zh-Hant', { numeric: true }));
  const spotIds = spots.map(s => text(s.data.spotId));

  const [jobsSnap, historySnap] = await Promise.all([
    db.collection(JOBS).where('projectId', '==', projectId).get(),
    db.collection(COLLECTION).where('projectId', '==', projectId).where('unitId', '==', unitId).get(),
  ]);

  // 之前補過的項目
  const caughtUp = new Map();
  const history = [];
  historySnap.docs.forEach(d => {
    const r = d.data() || {};
    for (const [jobId, keys] of Object.entries(r.jobKeys || {})) {
      const set = caughtUp.get(jobId) || new Set();
      (Array.isArray(keys) ? keys : []).forEach(k => set.add(k));
      caughtUp.set(jobId, set);
    }
    if (!cancelledDocId || text(r.cancelledDocId) === cancelledDocId) history.push(serializeRecord(d.id, r));
  });
  history.sort((a, b) => (a.at || 0) - (b.at || 0));

  const saleStart = saleStartOf(record || household.data);
  const endMs = record ? cancelledAtMs(cancelledDocId, record) : Date.now();
  const unitData = household.data;
  const spotsData = spots.map(s => s.data);

  const jobs = jobsSnap.docs
    .map(d => ({ ref: d.ref, id: d.id, job: d.data() || {} }))
    .filter(({ job }) => job.type === 'price' && job.status === 'done')
    .map(j => ({ ...j, at: millisOf(j.job.finishedAt) || millisOf(j.job.runAt) }))
    .filter(j => j.at && j.at <= endMs && (!saleStart || dateKey(j.at) >= saleStart))
    .filter(j => normalizePriceConfig(j.job.config).statuses.includes(''))
    .sort((a, b) => a.at - b.at);

  const candidates = [];
  if (!blocked) {
    const built = await Promise.all(jobs.map(async j => {
      const refs = [j.ref.collection('changes').doc(`h_${household.docId}`), ...spots.map(s => j.ref.collection('changes').doc(`p_${s.docId}`))];
      const snaps = await db.getAll(...refs);
      const done = new Set(caughtUp.get(j.id) || []);
      if (snaps[0].exists) PRICE_KINDS.forEach(k => done.add(houseKey(k)));
      spots.forEach((s, i) => {
        if (snaps[i + 1].exists) PRICE_KINDS.forEach(k => done.add(parkingKey(text(s.data.spotId), k)));
      });
      const config = slimConfig(j.job.config, unitId, spotIds);
      const step = {
        id: j.id,
        jobId: j.id,
        at: j.at,
        summary: text(j.job.summary) || describePriceConfig(j.job.config),
        config,
        done: [...done],
      };
      return stepItems(unitData, spotsData, step).length ? step : null;
    }));
    built.filter(Boolean).forEach(s => candidates.push(s));
  }

  return {
    unitId, cancelledDocId, record, household, spots, unitData, spotsData,
    saleStart, blocked, candidates, history,
  };
}

async function handleCatchUpPreview({ db, projectId, data }) {
  const ctx = await loadContext(db, projectId, data);
  return {
    status: 'success',
    unitId: ctx.unitId,
    cancelledDocId: ctx.cancelledDocId,
    unit: pick(ctx.unitData, UNIT_FIELDS),
    spots: ctx.spotsData.map(s => pick(s, SPOT_FIELDS)),
    steps: ctx.candidates,
    saleStart: ctx.saleStart,
    blocked: ctx.blocked,
    history: ctx.history,
  };
}

/**
 * 套用補調價。
 * data.steps：依畫面順序 [{ jobId, off } | { manual: { house: { mode, list, floor }, parking: { list, floor } }, off }]
 * data.expect：{ 項目 key: 畫面上的最終價 }，與重算結果不同就拒絕（價格在預覽後被改過）
 */
async function handleCatchUpApply({ db, projectId, access, data }) {
  if (!text(data.cancelledDocId)) throw new HttpsError('invalid-argument', '缺少退戶紀錄。');
  const ctx = await loadContext(db, projectId, data);
  if (ctx.blocked) throw new HttpsError('failed-precondition', `${ctx.blocked}，無法補調價。`);

  const byJob = new Map(ctx.candidates.map(c => [c.jobId, c]));
  const input = Array.isArray(data.steps) ? data.steps.slice(0, MAX_STEPS) : [];
  const steps = [];
  input.forEach((s, i) => {
    if (!s || typeof s !== 'object') return;
    const off = Array.isArray(s.off) ? [...new Set(s.off.map(text).filter(Boolean))] : [];
    const jobId = text(s.jobId);
    if (jobId) {
      const candidate = byJob.get(jobId);
      if (!candidate) throw new HttpsError('failed-precondition', '調價內容已變動，請重新開啟再確認。');
      if (steps.some(x => x.jobId === jobId)) return;
      steps.push({ ...candidate, off });
    } else {
      const config = normalizeManualStep(s.manual);
      if (config) steps.push({ id: `manual-${i}`, jobId: null, at: null, summary: describeManualStep(config), config, off, done: [] });
    }
  });

  const result = applyCatchUpSteps(ctx.unitData, ctx.spotsData, steps);
  if (!result.changed) throw new HttpsError('failed-precondition', '沒有可補上的調整。');

  const expect = data.expect && typeof data.expect === 'object' ? data.expect : null;
  if (expect) {
    const same = result.totals.length === Object.keys(expect).length && result.totals.every(t => Number(expect[t.key]) === t.to);
    if (!same) throw new HttpsError('failed-precondition', '價格已變動，請重新開啟再確認。');
  }

  const batch = db.batch();
  const fin = finalizeHouseholdUpdate(ctx.household.data, { ...result.unitUpdate });
  if (Object.keys(fin.update).length) {
    batch.update(db.collection('salesHouseholds').doc(ctx.household.docId), ...updateArgs(fin.update));
  }
  const spotBySpotId = new Map(ctx.spots.map(s => [text(s.data.spotId), s]));
  for (const [spotId, update] of Object.entries(result.spotUpdates)) {
    batch.update(db.collection('salesParkings').doc(spotBySpotId.get(spotId).docId), ...updateArgs(update));
  }

  const recordSteps = [];
  const jobKeys = {};
  result.steps.forEach((s, i) => {
    const items = s.items.filter(it => it.picked).map(({ key, kind, id, priceKind, from, to }) => ({ key, kind, id, priceKind, from, to }));
    if (!items.length) return;
    const step = steps[i];
    recordSteps.push({ jobId: step.jobId, at: step.at, summary: step.summary, items });
    if (step.jobId) jobKeys[step.jobId] = items.map(it => it.key);
  });
  const ref = db.collection(COLLECTION).doc();
  const record = {
    projectId,
    unitId: ctx.unitId,
    cancelledDocId: ctx.cancelledDocId,
    by: { userKey: access.userKey, name: access.name },
    steps: recordSteps,
    totals: result.totals,
    jobKeys,
  };
  batch.set(ref, { ...record, at: serverTime() });
  await batch.commit();
  console.log(`[priceCatchUp] ${projectId} ${ctx.unitId} 補調價 ${recordSteps.length} 次，項目 ${result.totals.length}（${access.name}）`);

  return { status: 'success', record: serializeRecord(ref.id, { ...record, at: Date.now() }) };
}

module.exports = {
  handleCatchUpPreview,
  handleCatchUpApply,
  // 測試用
  cancelledAtMs,
  saleStartOf,
  slimConfig,
};
