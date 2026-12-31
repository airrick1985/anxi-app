// 修改名單的客戶姓名（LeadDistribution 與 AI 助理共用；LINE 回報頁走後端 leadReportAccess）
import { db } from '@/firebase';
import { arrayUnion, doc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { canReportLeadClient, LEAD_NAME_MAX } from '@/utils/linkedLeads';

/** 負責銷售本人、該建案櫃台、管理員可改；只改這一筆。回傳 { before, after } */
export async function renameLead(leadId, name, user) {
  const after = String(name ?? '').trim();
  if (!after) throw new Error('請輸入姓名');
  if (after.length > LEAD_NAME_MAX) throw new Error(`姓名最多 ${LEAD_NAME_MAX} 字`);
  return runTransaction(db, async tx => {
    const ref = doc(db, 'leads', leadId);
    const snap = await tx.get(ref);
    // 開啟視窗後可能已改派或移到回收站，寫入前重新確認
    if (!snap.exists() || !canReportLeadClient(user, snap.data())) throw new Error('沒有修改權限，名單可能已改派或移除');
    const before = snap.data().name || '';
    if (before === after) return { before, after };
    tx.update(ref, {
      name: after,
      lastModifiedAt: serverTimestamp(),
      lastModifiedBy: user.name || '',
      nameLog: arrayUnion({ from: before, to: after, byKey: user.key || user.phone || '', byName: user.name || '', at: new Date() }),
    });
    return { before, after };
  });
}
