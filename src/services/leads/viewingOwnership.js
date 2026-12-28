// 賞屋預約的客戶歸屬判斷（ViewingReservationDialog 與 AI 助理共用）
export const normalizePhoneDigits = (p) => String(p || '').replace(/\D/g, '');

/** 客資歸屬人（需仍在本案銷售名單）。有電話用電話比對（也容忍以 users 文件 ID 儲存）；舊資料只有姓名時退回姓名比對 */
export function findVipOwner(info, salesList) {
  if (!info) return null;
  const targetPhone = normalizePhoneDigits(info.latestSalesPhone);
  return salesList.find(s => {
    if (targetPhone) return normalizePhoneDigits(s.phone) === targetPhone || normalizePhoneDigits(s.id) === targetPhone;
    return !!info.latestSalesName && s.name === info.latestSalesName;
  }) || null;
}

/** 聯絡名單目前歸屬對應的本案銷售人員 */
export function findLeadOwner(lead, salesList) {
  if (!lead?.assigned || !lead.phone) return null;
  const targetPhone = normalizePhoneDigits(lead.phone);
  return salesList.find(s =>
    normalizePhoneDigits(s.phone) === targetPhone || normalizePhoneDigits(s.id) === targetPhone
  ) || null;
}

/** 客資歸屬與名單歸屬（同一人時只列一個） */
export function ownerOptions(vipOwner, leadOwner) {
  const opts = [];
  if (vipOwner) opts.push({ ...vipOwner, sourceLabel: '客資' });
  if (leadOwner && (!vipOwner || leadOwner.id !== vipOwner.id)) opts.push({ ...leadOwner, sourceLabel: '名單' });
  return opts;
}

/** 受限銷售：有「客資系統-銷售」但無櫃台權限、非管理員 */
export function isRestrictedSales(user, projectId) {
  if (!user) return false;
  const roles = user.roles || [];
  if (roles.includes('系統管理員') || roles.includes('超級管理員')) return false;
  const systems = user.permissions?.[projectId]?.systems || [];
  if (systems.includes('客資系統-櫃台')) return false;
  return systems.includes('客資系統-銷售');
}

/**
 * 是否為此電話的歸屬銷售之一：主歸屬（星號）、名單分配對象、客資的完整銷售人員名單
 * ——多位銷售共有同一客戶時，只要自己在名單內即視同自己的客戶
 */
export function isSelfOwner(user, options, vip) {
  const selfId = normalizePhoneDigits(user?.key);
  const selfName = user?.name || '';
  if (!selfId && !selfName) return false;
  if (selfId && options.some(o => normalizePhoneDigits(o.id) === selfId || normalizePhoneDigits(o.phone) === selfId)) return true;
  if (vip) {
    // 共同銷售：優先比電話，舊資料無電話時比姓名
    if (selfId && (vip.allSalesPhones || []).some(p => normalizePhoneDigits(p) === selfId)) return true;
    if (selfName && (vip.allSalesNames || []).includes(selfName)) return true;
  }
  return false;
}

/** 歸屬他人（排除自己）的有效銷售 */
export function otherOwnersOf(user, options) {
  const selfId = normalizePhoneDigits(user?.key);
  return options.filter(o => normalizePhoneDigits(o.id) !== selfId && normalizePhoneDigits(o.phone) !== selfId);
}
