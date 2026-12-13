/**
 * 市調競案比較網站讀取銷控資料的唯讀出口（exportMarketSurveySales）。
 *
 * Why: 一研九鼎「競案比較網站」(GitHub Actions 每月 1／11／21 日自動更新) 的本案成交原本用實價登錄，
 *      成屋要過戶後才登錄、晚 1–3 個月。2026-12-13 使用者決定改由銷控系統提供本案成交，雲端直接讀，不靠本機檔案。
 *
 * 呼叫：POST，標頭 X-API-Key＝Secret Manager 的 MARKET_SURVEY_API_KEY；body { projectId } 或 { projectName }。
 * 只回傳非個資欄位：戶別、棟樓、狀態、坪數、日期、價格、車位編號與價格，以及退戶紀錄的同類欄位。
 * 另有贈品合計（gift_total，萬；系統的房屋成交價沒扣贈品，實際房價＝成交價−贈品，使用者 2026-12-13）與退戶原因（只輸出預設選項，如「換戶」）。
 * 買方姓名、電話、身分證、地址、銀行帳號、業務、介紹人、備註、贈品品項與備註、自填退戶原因一律不輸出：
 * 戶別與車位用 Firestore select 只讀白名單欄位；退戶紀錄的車位明細在陣列裡無法遮罩，讀進來後只挑車位編號與價格。
 */

const crypto = require('crypto');
const { onRequest } = require('firebase-functions/v2/https');
const { Firestore, FieldPath } = require('@google-cloud/firestore');

const SECRET = 'MARKET_SURVEY_API_KEY';

// 戶別（salesHouseholds）只讀這些欄位；欄位定義見 src/constants/householdColumns.js
const HOUSEHOLD_FIELDS = [
  'unitId', 'building', 'floor', 'propertyType', 'layout', 'salesStatus_backend', 'contractType',
  'area_house_ping', 'area_terrace_ping', 'common_area_ratio',
  'price_list_house_only', 'price_list_house_total', 'price_floor_house_only', 'price_floor_house_total',
  'price_transaction_house', 'total_transaction',
  'payment_deposit_date', 'payment_supplement_date', 'payment_contract_date',
  '持有車位', 'gifts',
];
const PARKING_FIELDS = ['spotId', 'floor', 'number', 'type', 'type2', 'price_list', 'price_floor', 'price_transaction',
  'status_backend', 'buyerUnitId'];
const CANCELLED_FIELDS = [
  'unitId', 'building', 'floor', 'layout', 'salesStatus_backend', 'contractType', 'area_house_ping',
  'price_floor_house_only', 'price_transaction_house', 'total_transaction',
  'payment_deposit_date', 'payment_supplement_date', 'payment_contract_date',
  'cancellationDate', 'isDeleted', 'isRestored', '持有車位', 'parkingData', 'gifts', 'cancelReasons',
];
// 退戶原因預設選項（同 src/utils/cancelReasons.js）；使用者自填的文字可能含個資，不輸出
const CANCEL_REASONS = ['總價太高', '單價太高', '自備款不足', '貸款成數太少', '地點不符', '家人反對', '家人意外、重病', '資金斷鏈',
  '神明指示', '風水忌諱', '生活機能不足', '環境不喜歡', '換戶', '景氣不好', '工期太久', '財務規劃暫不買房'];

/** Firestore Timestamp／Date／字串 → 'YYYY-MM-DD'（台北時區），無效回 null */
function ymd(value) {
  if (!value) return null;
  let d = null;
  if (value instanceof Date) d = value;
  else if (typeof value.toDate === 'function') d = value.toDate();
  else if (typeof value === 'object' && Number.isFinite(value.seconds)) d = new Date(value.seconds * 1000);
  else if (typeof value === 'object' && Number.isFinite(value._seconds)) d = new Date(value._seconds * 1000);
  else {
    const s = String(value).trim();
    if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(s)) {
      const [y, m, dd] = s.split(/[-/]/).map(Number);
      return `${y}-${String(m).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
    }
    d = new Date(s);
  }
  if (!d || Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Taipei' });   // sv-SE＝YYYY-MM-DD
}

function num(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(String(value).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function text(value) {
  return value === null || value === undefined ? null : String(value).trim() || null;
}

/** 車位明細只留編號與價格（持有車位用中文 key，車位文件用英文 key） */
function spots(list) {
  if (!Array.isArray(list)) return [];
  return list.map((p) => ({
    spotId: text(p?.['車位編號'] ?? p?.spotId),
    price_transaction: num(p?.['車位成交價'] ?? p?.price_transaction),
    price_floor: num(p?.['車位底價'] ?? p?.price_floor),
  })).filter((p) => p.spotId || p.price_transaction !== null);
}

/** 贈品合計（萬）：gifts[].amount 單位是元（同 src/utils/unitFeeGifts.js） */
function giftTotal(list) {
  if (!Array.isArray(list)) return 0;
  const yuan = list.reduce((s, g) => s + (Number(g?.amount) || 0), 0);
  return Math.round(yuan) / 10000;
}

function household(d) {
  return {
    unitId: text(d.unitId), building: text(d.building), floor: text(d.floor),
    propertyType: text(d.propertyType), layout: text(d.layout),
    status: text(d.salesStatus_backend), contractType: text(d.contractType),
    area_house_ping: num(d.area_house_ping), area_terrace_ping: num(d.area_terrace_ping),
    common_area_ratio: num(d.common_area_ratio),
    price_list_house_only: num(d.price_list_house_only), price_list_house_total: num(d.price_list_house_total),
    price_floor_house_only: num(d.price_floor_house_only), price_floor_house_total: num(d.price_floor_house_total),
    price_transaction_house: num(d.price_transaction_house), total_transaction: num(d.total_transaction),
    deposit_date: ymd(d.payment_deposit_date), supplement_date: ymd(d.payment_supplement_date),
    contract_date: ymd(d.payment_contract_date),
    parkings: spots(d['持有車位']),
    gift_total: giftTotal(d.gifts),
  };
}

function cancelledRecord(d) {
  const h = household(d);
  delete h.propertyType; delete h.common_area_ratio; delete h.area_terrace_ping;
  delete h.price_list_house_only; delete h.price_list_house_total; delete h.price_floor_house_total;
  return {
    ...h,
    parkings: spots(Array.isArray(d['持有車位']) && d['持有車位'].length ? d['持有車位'] : d.parkingData),
    cancellation_date: ymd(d.cancellationDate),
    cancel_reasons: (Array.isArray(d.cancelReasons) ? d.cancelReasons : []).filter((r) => CANCEL_REASONS.includes(r)),
  };
}

function parking(d) {
  return {
    spotId: text(d.spotId), floor: text(d.floor), number: text(d.number), type: text(d.type), type2: text(d.type2),
    price_list: num(d.price_list), price_floor: num(d.price_floor), price_transaction: num(d.price_transaction),
    status: text(d.status_backend), unitId: text(d.buyerUnitId),
  };
}

/** 純函式：三組 Firestore 文件資料 → 回傳內容（測試用；排序固定，方便比對差異） */
function buildMarketSurveyExport({ project, households = [], parkings = [], cancelled = [] }) {
  const byUnit = (a, b) => String(a.unitId || a.spotId).localeCompare(String(b.unitId || b.spotId), 'zh-Hant', { numeric: true });
  return {
    projectId: project.projectId,
    projectName: project.projectName,
    households: households.map(household).sort(byUnit),
    parkings: parkings.map(parking).sort(byUnit),
    // 刪除的退戶紀錄不算；已復原（戶別回到 salesHouseholds）的紀錄也不算退戶
    cancelled: cancelled.filter((d) => !d.isDeleted && !d.isRestored).map(cancelledRecord).sort(byUnit),
  };
}

async function findProject(db, { projectId, projectName }) {
  if (projectId) {
    const snap = await db.collection('projects').doc(String(projectId)).get();
    if (!snap.exists) return null;
    const d = snap.data() || {};
    return { projectId: snap.id, projectName: d.projectName || d.name || null };
  }
  for (const field of ['projectName', 'name']) {
    const snap = await db.collection('projects').where(field, '==', String(projectName).trim()).limit(2).get();
    if (snap.size === 1) {
      const doc = snap.docs[0];
      const d = doc.data() || {};
      return { projectId: d.projectId || doc.id, projectName: d.projectName || d.name || null };
    }
    if (snap.size > 1) return { ambiguous: true };
  }
  return null;
}

/** 金鑰比對（常數時間，避免逐字元試出金鑰） */
function keyMatches(given, expected) {
  if (typeof given !== 'string' || !expected) return false;
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

const select = (query, fields) => query.select(...fields.map((f) => new FieldPath(f)));

exports.exportMarketSurveySales = onRequest(
  { region: 'asia-east1', secrets: [SECRET], memory: '512MiB', timeoutSeconds: 120 },
  async (request, response) => {
    const tag = '[exportMarketSurveySales]';
    try {
      if (request.method !== 'POST') {
        response.status(405).send({ error: { message: 'Method Not Allowed' } });
        return;
      }
      const key = process.env[SECRET];
      if (!keyMatches(request.headers['x-api-key'], key)) {
        console.warn(`${tag} API Key 不正確`);
        response.status(401).send({ error: { message: 'Unauthenticated' } });
        return;
      }
      const { projectId, projectName } = request.body || {};
      if (!projectId && !projectName) {
        response.status(400).send({ error: { message: 'Missing projectId or projectName' } });
        return;
      }
      const db = new Firestore({ databaseId: 'anxi-app' });
      const project = await findProject(db, { projectId, projectName });
      if (!project) {
        response.status(404).send({ error: { message: 'Project not found' } });
        return;
      }
      if (project.ambiguous) {
        response.status(409).send({ error: { message: 'Project name matches more than one project; use projectId' } });
        return;
      }
      const pid = project.projectId;
      const [hs, ps, cs] = await Promise.all([
        select(db.collection('salesHouseholds').where('projectId', '==', pid), HOUSEHOLD_FIELDS).get(),
        select(db.collection('salesParkings').where('projectId', '==', pid), PARKING_FIELDS).get(),
        select(db.collection('cancelledPurchases').where('projectId', '==', pid), CANCELLED_FIELDS).get(),
      ]);
      const out = buildMarketSurveyExport({
        project,
        households: hs.docs.map((d) => d.data()),
        parkings: ps.docs.map((d) => d.data()),
        cancelled: cs.docs.map((d) => d.data()),
      });
      out.generatedAt = new Date().toISOString();
      console.log(`${tag} ${pid}：戶別 ${out.households.length}、車位 ${out.parkings.length}、退戶 ${out.cancelled.length}`);
      response.status(200).send(out);
    } catch (error) {
      console.error(`${tag} 執行錯誤`, error);
      response.status(500).send({ error: { message: 'Internal error' } });
    }
  },
);

exports.buildMarketSurveyExport = buildMarketSurveyExport;
exports.ymd = ymd;
exports.keyMatches = keyMatches;
