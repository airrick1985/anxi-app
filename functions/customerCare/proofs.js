// 客戶上傳的匯款證明：units/{unitId}.proofs[繳款紀錄 id] = { at, assetId, threadId, dismissedAt }
// 紀錄標記已繳或刪除後就不再是「待核對」，不必另外清除。
const { HttpsError } = require('firebase-functions/v2/https');
const { splitPaymentRecords, paymentRecordVersion } = require('../utils/paymentRecordStatus');
const { col, text, toIso, Timestamp } = require('./db');
const { addLog } = require('./logs');
const units = require('./units');
const assets = require('./assets');

/** { 紀錄 id: 上傳時間 } */
const proofTimes = unit => Object.fromEntries(units.openProofs(unit).map(([id, v]) => [id, toIso(v.at)]));

const proofPatch = (recordId, { at, assetId, threadId }) => ({ proofs: { [recordId]: { at: Timestamp.fromMillis(at), assetId, threadId, dismissedAt: null } } });

async function list(db, projectId) {
  const [households, overrides, snap] = await Promise.all([units.loadHouseholds(db, projectId), units.statusOverrides(db, projectId), col.units(db, projectId).get()]);
  const byUnit = new Map(snap.docs.map(d => [d.id, d.data()]));
  const rows = await Promise.all(households.filter(h => units.isCustomer(h, overrides)).flatMap((h) => {
    const unitId = text(h.unitId);
    const planned = new Map(splitPaymentRecords(h.paymentRecords).planned.map(r => [String(r.id), r]));
    return units.openProofs(byUnit.get(unitId)).filter(([id]) => planned.has(id)).map(async ([id, v]) => {
      const record = planned.get(id);
      return {
        unitId, recordId: id, buyerName: text(h.buyerName), assigneeName: byUnit.get(unitId).assigneeName || '', at: toIso(v.at), threadId: v.threadId || null, ver: paymentRecordVersion(record), record,
        asset: await assets.presentAsset(projectId, v.assetId ? await assets.getAsset(db, projectId, v.assetId) : null),
      };
    });
  }));
  return rows.sort((a, b) => a.at.localeCompare(b.at));
}

async function dismiss(db, projectId, user, { unitId, recordId }) {
  const { household, unit } = await units.requireCustomerUnit(db, projectId, unitId);
  const id = text(recordId);
  if (!unit.proofs?.[id]) throw new HttpsError('not-found', '找不到這筆匯款證明');
  await unit.ref.set({ proofs: { [id]: { dismissedAt: Timestamp.now(), dismissedByName: user.name } } }, { merge: true });
  const record = (household.paymentRecords || []).find(r => String(r?.id) === id);
  await addLog(db, projectId, { user, action: 'proof-dismiss', unitId: unit.unitId, summary: units.publicPeriod(record) });
}

module.exports = { proofTimes, proofPatch, list, dismiss };
