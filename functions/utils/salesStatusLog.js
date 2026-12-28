const { FieldValue } = require('firebase-admin/firestore');
const { classifySalesStatus } = require('./salesStatusGroups');

// ✅ [銷控狀態異動紀錄] 與通知流程脫鉤：每次後台狀態變更都寫 projects/{id}/salesStatusLogs 並在戶別蓋 salesStatusChangedAt
//    Why: AI 助理「今天／昨天成交了什麼」需要可靠的異動時間；notificationLogs 只在通知對話框出現時才寫，會漏。
async function recordSalesStatusChange(db, { projectId, unitId, oldStatus, newStatus, source, operatorName, stampUnit = true }) {
  try {
    const now = FieldValue.serverTimestamp();
    await db.collection('projects').doc(projectId).collection('salesStatusLogs').add({
      unitId, oldStatus: oldStatus || null, newStatus: newStatus || null,
      statusClass: classifySalesStatus(newStatus), source: source || 'unknown', operatorName: operatorName || null,
      createdAt: now,
    });
    if (stampUnit) {
      await db.collection('salesHouseholds').doc(`${projectId}_${unitId}`).set({ salesStatusChangedAt: now }, { merge: true });
    }
  } catch (e) {
    console.error(`[recordSalesStatusChange] ${projectId}/${unitId} 寫入失敗（不影響主流程）:`, e.message);
  }
}

module.exports = { recordSalesStatusChange };
