const { HttpsError } = require('firebase-functions/v2/https');
const { FieldValue } = require('@google-cloud/firestore');

// Total quotas span all dates. Scope follows each batch's existing quota mode.
function matchesScope(appointment, batch, groups = []) {
  if (appointment.projectId !== batch.projectId) return false;
  if (batch.quotaMode === 'isolated') {
    return appointment.bookingType === batch.bookingType && appointment.batchCode === batch.batchCode;
  }
  const types = groups.find(g => Array.isArray(g?.types) && g.types.includes(batch.bookingType))?.types || [batch.bookingType];
  return types.includes(appointment.bookingType);
}

function quotaRemaining(candidate, batches, appointments, groups = [], exclusions = {}) {
  let remaining = Infinity;
  for (const batch of batches) {
    if (batch.isDeleted || !matchesScope(candidate, batch, groups)) continue;
    for (const quota of batch.subOptionTotalLimits || []) {
      if (quota.method !== candidate.inspectionMethod || quota.subOption !== candidate.bookingSubOption) continue;
      const limit = quota.limit;
      if (!Number.isSafeInteger(limit) || limit < 0) {
        throw new HttpsError('failed-precondition', '子項目總名額設定無效，請聯繫管理員。');
      }
      const used = appointments.filter(a =>
        a.status === '預約中' && !a.isDeleted &&
        !(exclusions.id && a.id === exclusions.id) &&
        !(exclusions.bookingCode && a.bookingCode === exclusions.bookingCode) &&
        a.inspectionMethod === quota.method && a.bookingSubOption === quota.subOption &&
        matchesScope(a, batch, groups)
      ).length;
      remaining = Math.min(remaining, Math.max(0, limit - used));
    }
  }
  return remaining;
}

async function readTotalQuota(db, candidate, transaction = null, exclusions = {}) {
  if (!candidate.bookingSubOption) return { remaining: Infinity, commit: () => {} };
  const get = ref => transaction ? transaction.get(ref) : ref.get();
  const projectRef = db.collection('projects').doc(candidate.projectId);
  const project = await get(projectRef);
  const batches = await get(db.collection('bookingBatches').where('projectId', '==', candidate.projectId));
  const groups = project.data()?.bookingCapacityGroups || [];
  const applicable = batches.docs.map(d => d.data()).filter(b => !b.isDeleted &&
    matchesScope(candidate, b, groups) && (b.subOptionTotalLimits || []).some(q =>
      q.method === candidate.inspectionMethod && q.subOption === candidate.bookingSubOption));
  if (!applicable.length) return { remaining: Infinity, commit: () => {} };
  const lockRef = db.collection('bookingQuotaLocks').doc(candidate.projectId);
  if (transaction) await get(lockRef);
  const appointments = await get(db.collection('appointments')
    .where('projectId', '==', candidate.projectId).where('status', '==', '預約中'));
  const remaining = quotaRemaining(candidate, applicable,
    appointments.docs.map(d => ({ ...d.data(), id: d.id })), groups, exclusions);
  return {
    remaining,
    // Write only after all transaction reads. A common document serializes bookings
    // in different slots/batches, including when no appointments exist yet.
    commit: () => transaction?.set(lockRef, { revision: FieldValue.increment(1) }, { merge: true }),
  };
}

async function checkTotalQuota(db, candidate, transaction, exclusions = {}) {
  const quota = await readTotalQuota(db, candidate, transaction, exclusions);
  if (quota.remaining <= 0) {
    throw new HttpsError('resource-exhausted', `SLOT_FULL:「${candidate.bookingSubOption}」跨日期總名額已滿，請選擇其他子項目。`);
  }
  return quota.commit;
}

module.exports = { matchesScope, quotaRemaining, readTotalQuota, checkTotalQuota };
