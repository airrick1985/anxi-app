// 車位資訊卡（ParkingSpotInfo）、編輯視窗（ParkingSpotEditDialog）、車位圖與清單共用：色調、狀態顏色、保留期限標籤
import { classifyCommitment } from '@/utils/salesStatusGroups';
import { diffDays, toDateKey, todayKey } from '@/composables/useParkingRatio';
import { getContrastTextColor } from '@/utils/unitTags';

// 後台狀態的固定選項；已售＝確定售出（已簽約層級），與保留類分開
export const BACKEND_STATUSES = ['小訂', '補足', '簽約', '已售', '保留', '主管保留', '來賓車位'];
// 車位圖「銷售狀態」會上色的狀態，其他都視為可售
export const SALES_STATUSES = ['已售', '來賓車位'];

// 沒有設定顏色的後台狀態用同層級的代表狀態顏色，才不會看起來跟可售一樣
const TIER_COLOR_STATUS = { signed: '簽約', booked: '小訂', held: '保留', guest: '來賓車位' };

/**
 * 車位套用哪個狀態的顏色（default＝可售）
 * @param {object} statusColors 建案設定 { backend: { 狀態: 色碼 }, sales: { ... } }
 * @param {'backend'|'sales'} mode 後台狀態｜銷售狀態
 */
export function spotColorKey(statusColors, mode, parking, overrides) {
  const colors = statusColors?.[mode] || {};
  const status = mode === 'backend' ? parking?.status_backend : SALES_STATUSES.find(s => s === parking?.status);
  if (!status) return 'default';
  if (colors[status]) return status;
  return (mode === 'backend' && TIER_COLOR_STATUS[classifyCommitment(status, overrides)]) || 'default';
}

/**
 * 車位在車位圖與清單上的狀態顏色
 * @returns {{ backgroundColor: string, borderColor: string, textColor: string }}
 */
export function spotColor(statusColors, mode, parking, overrides) {
  const colors = statusColors?.[mode] || {};
  const color = colors[spotColorKey(statusColors, mode, parking, overrides)] || colors.default || '#f5f5f5';
  return typeof color === 'string' ? { backgroundColor: color, borderColor: '#000000', textColor: '#000000' } : color;
}

// 依確定度層級；onSolid 為 solid 底色上的文字色
export const SPOT_TONES = {
  signed: { solid: '#c62828', onSolid: '#fff', soft: '#fde7e5', text: '#a11b12' },
  booked: { solid: '#d35400', onSolid: '#fff', soft: '#ffe8d6', text: '#8f3a00' },
  held: { solid: '#f9b233', onSolid: '#3d2900', soft: '#fff1d1', text: '#7a4d00' },
  guest: { solid: '#1565c0', onSolid: '#fff', soft: '#e3effc', text: '#0d4a94' },
  released: { solid: '#6a1b9a', onSolid: '#fff', soft: '#f1e4f7', text: '#561480' },
  available: { solid: '#2e7d32', onSolid: '#fff', soft: '#e4f4e5', text: '#1f6224' },
  unset: { solid: '#e3e3e8', onSolid: '#3a3a3c', soft: '#f2f2f5', text: '#3a3a3c' },
};

/** 後台狀態的色調：solid 取自狀態顏色設定（與車位圖同色），層級標籤的 soft／text 依確定度層級；沒有設定時全部依層級 */
export function backendTone(statusBackend, overrides, statusColors) {
  const tone = (statusBackend && SPOT_TONES[classifyCommitment(statusBackend, overrides)]) || SPOT_TONES.unset;
  if (!statusColors?.backend) return tone;
  // 設定值可能帶透明度（#RRGGBBAA），只取前 7 碼
  const solid = spotColor(statusColors, 'backend', { status_backend: statusBackend }, overrides).backgroundColor.slice(0, 7);
  return { ...tone, solid, onSolid: getContrastTextColor(solid) };
}

/** 報價系統狀態的色調 */
export function quoteTone(status) {
  if (!status) return SPOT_TONES.unset;
  if (status === '已售') return SPOT_TONES.signed;
  if (status === '來賓車位') return SPOT_TONES.guest;
  return SPOT_TONES.available;
}

/** 保留期限標籤 { label, tone: normal | warn | danger | muted } */
export function holdDeadline(reservedUntil) {
  const key = toDateKey(reservedUntil);
  if (!key) return { label: '未設到期日', tone: 'muted' };
  const left = diffDays(todayKey(), key);
  if (left < 0) return { label: `已逾期 ${-left} 天`, tone: 'danger' };
  if (left === 0) return { label: '今天到期', tone: 'danger' };
  return { label: `剩 ${left} 天`, tone: left <= 3 ? 'warn' : 'normal' };
}
