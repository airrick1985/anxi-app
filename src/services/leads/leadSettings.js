// 聯絡名單系統設定（LeadSettingsDialog 與 AI 分身共用）
import { db } from '@/firebase';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { pruneLeadStatusColors } from '@/utils/leadStatusColors';

/** editColors：僅「客資系統-櫃台」可改狀態顏色。回傳實際寫入的顏色（未寫入為 null） */
export async function saveLeadSettings(projectId, settings, { editColors = false } = {}) {
  // statusColors 另行處理：merge:true 會深層合併 map，已刪除的顏色不會被移除，
  // 故改用 updateDoc 整個欄位覆寫；非櫃台人員不碰此欄位
  const { statusColors, ...rest } = settings;
  const settingsRef = doc(db, 'projectSettings', projectId);
  await setDoc(settingsRef, {
    ...rest,
    lastModifiedAt: new Date(),
    lastModifiedBy: '櫃檯管理員'
  }, { merge: true });
  if (!editColors) return null;
  const pruned = pruneLeadStatusColors(statusColors, rest.statusOptions);
  await updateDoc(settingsRef, { statusColors: pruned });
  return pruned;
}
