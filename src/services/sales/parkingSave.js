// 車位資料儲存規則：編輯車位對話框與 AI 助理共用
import { normalizeSalespersons } from '@/utils/salespersonUtils';
import { classifyCommitment } from '@/utils/salesStatusGroups';
import { toDateKey } from '@/composables/useParkingRatio';

const isSameValue = (a, b) => JSON.stringify(a ?? '') === JSON.stringify(b ?? '');

// 沒有後台狀態＝可售（資料存空值；Excel 也可能填入「可售」）
export const backendStatusOf = (value) => { const s = String(value ?? '').trim(); return s === '可售' ? '' : s; };

// 報價系統狀態一律由後台狀態決定：空白 → 空白、來賓車位 → 來賓車位、其餘 → 已售
// 打開、切換、儲存都重算，結果才不會因打開順序或資料庫原值而不同
export const quoteStatusOf = (statusBackend) => {
  const s = backendStatusOf(statusBackend);
  if (!s) return '';
  return s === '來賓車位' ? '來賓車位' : '已售';
};

// 人員有變動才同步 salespersonUserKey（姓名對應名單電話）；已不在名單的人沿用原本的對應
const syncedUserKeys = (edited, original, personnel) => {
  const names = normalizeSalespersons(edited.salesperson);
  const oldNames = normalizeSalespersons(original.salesperson);
  if (JSON.stringify(names) === JSON.stringify(oldNames)) return null;
  const oldKeys = normalizeSalespersons(original.salespersonUserKey);
  const oldKeyOf = (name) => (oldNames.length === oldKeys.length ? oldKeys[oldNames.indexOf(name)] : '');
  return names
    .map((name) => personnel.find((p) => p.name === name)?.phone || oldKeyOf(name))
    .filter(Boolean);
};

/** 開啟當下的資料＋編輯後的資料 → 實際要寫入的欄位（只含有改過的；沒有變動回空物件） */
export function parkingChanges(original, edited, { tierOverrides = {}, personnel = [] } = {}) {
  const { docId, id, ...data } = edited;

  if (classifyCommitment(data.status_backend, tierOverrides) === 'held') {
    data.reservedBy = data.reservedBy || null;
    data.reservedUntil = toDateKey(data.reservedUntil) || null;
    data.reservedNote = data.reservedNote || null;
    // 首次進入保留才記錄開始時間，之後編輯不覆蓋（已保留天數以此計算）
    if (!data.reservedAt) data.reservedAt = new Date();
  } else {
    // 離開保留層級：清掉保留資訊，避免舊資料殘留造成誤判
    data.reservedBy = null;
    data.reservedUntil = null;
    data.reservedNote = null;
    data.reservedAt = null;
  }

  data.status = quoteStatusOf(data.status_backend);

  const userKeys = syncedUserKeys(data, original, personnel);
  if (userKeys) data.salespersonUserKey = userKeys;

  return Object.fromEntries(
    Object.entries(data).filter(([key, value]) => !isSameValue(value, original[key]))
  );
}
