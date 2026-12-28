// 名單移至回收站／還原（LeadDistribution 與 AI 分身共用）
import { db } from '@/firebase';
import { deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';

export const trashLead = (leadId, userName) => updateDoc(doc(db, 'leads', leadId), {
  isDeleted: true,
  deletedAt: serverTimestamp(),
  deletedBy: userName
});

export const restoreLead = (leadId, userName) => updateDoc(doc(db, 'leads', leadId), {
  isDeleted: false,
  restoredAt: serverTimestamp(),
  restoredBy: userName
});

/** 永久刪除（回收站） */
export const purgeLead = leadId => deleteDoc(doc(db, 'leads', leadId));
