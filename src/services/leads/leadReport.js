// 名單回報（LeadReportDialog 與 AI 分身共用）
import { db } from '@/firebase';
import { collection, doc, serverTimestamp, writeBatch } from 'firebase/firestore';

// 需要填原因的聯絡狀況；前三種原因固定
export const REASON_REQUIRED_STATUSES = ['還在討論', '空號', '未接', '不考慮'];
export const FIXED_REASONS = { 還在討論: '家人討論', 空號: '號碼錯誤/空號', 未接: '未接電話' };

/**
 * 寫入回報：更新名單狀態與最新回報、新增回報紀錄；targets（同客戶名單）一併寫入。
 * 回傳寫入的紀錄 [{ leadId, logId }]
 */
export async function submitLeadReport({ lead, projectId, projectName, report, targets = [], user }) {
  const createdBy = user?.name || '系統人員';
  const syncGroupId = targets.length ? crypto.randomUUID() : null;
  const batch = writeBatch(db);
  const written = [];
  const write = (leadId, pid, extra) => {
    // lastReport：最新一筆回報的快照，供名單表格「最新回報」欄直接顯示（不必讀 contactLogs）
    batch.update(doc(db, 'leads', leadId), {
      status: report.status,
      reason: report.reason,
      lastReportedAt: serverTimestamp(),
      lastReport: { ...report, createdBy, createdAt: serverTimestamp() }
    });
    // 存入 contactLogs 時務必帶 projectId，供 collectionGroup 統計使用
    const logRef = doc(collection(db, `leads/${leadId}/contactLogs`));
    batch.set(logRef, {
      ...report,
      projectId: pid,
      createdBy,
      createdByKey: user?.key || '',
      createdAt: serverTimestamp(),
      ...(syncGroupId ? { syncGroupId } : {}),
      ...extra
    });
    written.push({ leadId, logId: logRef.id });
  };
  write(lead.id, projectId, {});
  targets.forEach(item => write(item.id, item.projectId, {
    syncedFromLeadId: lead.id,
    syncedFromProjectName: projectName
  }));
  await batch.commit();
  return written;
}
