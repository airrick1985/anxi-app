// 總覽格子的五種看法：每種定義狀態、顏色、格子內的兩行文字；顏色沿用交屋控管表的 macOS 淡色系
import { buildHandoverBoard, isHandoverOn, parseUnitPosition, shortDate, towerOf } from '@/utils/handoverBoard';
import { monthDay } from './careApi';

const GREY = '#E5E5EA';
const payDate = r => monthDay(r.pay.next?.expectedDate);

export const LENSES = [
  {
    id: 'pay', label: '繳款', icon: 'mdi-cash-clock',
    states: [
      { key: 'overdue', label: '逾期', color: '#FF8A80' }, { key: 'due', label: '7 天內', color: '#FFBF80' }, { key: 'upcoming', label: '未到期', color: '#DCEBFF' },
      { key: 'undated', label: '未定日期', color: '#FFF1D2' }, { key: 'bank', label: '待銀行撥款', color: '#ECE3FB' }, { key: 'cleared', label: '已繳清', color: '#D9F3DF' }, { key: 'none', label: '未設定', color: GREY },
    ],
    of: r => (['today', 'soon'].includes(r.pay.state) ? 'due' : r.pay.state),
    text: r => (r.pay.next ? r.pay.next.label : ''), sub: r => payDate(r),
  },
  {
    id: 'line', label: 'LINE', icon: 'mdi-message-outline',
    states: [{ key: 'bound', label: '已綁定', color: '#7FD992' }, { key: 'none', label: '未綁定', color: '#FFF1D2' }, { key: 'blocked', label: '已封鎖', color: '#FF8A80' }],
    of: r => r.line,
  },
  {
    id: 'reply', label: '訊息', icon: 'mdi-message-alert-outline',
    states: [{ key: 'waiting', label: '未回覆', color: '#FF8A80' }, { key: 'replied', label: '已回覆', color: '#DCEBFF' }, { key: 'none', label: '沒有對話', color: GREY }],
    of: r => (r.needsReply ? 'waiting' : r.lastAt ? 'replied' : 'none'),
    text: r => (r.needsReply ? `${r.pendingCount} 則` : ''), sub: r => (r.lastAt ? shortDate(r.lastAt) : ''),
  },
  {
    id: 'state', label: '交接', icon: 'mdi-account-arrow-right-outline',
    states: [{ key: 'pending', label: '待移交', color: '#FFF1D2' }, { key: 'handed', label: '待接手', color: '#FFBF80' }, { key: 'active', label: '客服負責', color: '#DCEBFF' }],
    of: r => r.state, text: r => (r.state === 'active' ? r.assigneeName || '未指派' : ''),
  },
  { id: 'progress', label: '交屋', icon: 'mdi-key-variant', dynamic: true, of: r => r.progress?.status || 'pending', sub: r => (r.progress?.nextDate ? shortDate(r.progress.nextDate) : '') },
];

/** 交屋進度：狀態與顏色和「驗屋預約 → 交屋控管表」同一套規則（含該建案自訂的顏色） */
export function buildProgress(customers, data) {
  if (!data) return { states: [], byUnit: new Map() };
  const info = unitId => Object.fromEntries(Object.entries(data.units[unitId]?.bookings || {}).map(([type, all]) => [type, { all }]));
  const board = buildHandoverBoard(
    customers.map(r => ({ unitId: r.unitId, building: r.building, floor: r.floor, buyerName: r.buyerName || '已簽約', 交屋: data.units[r.unitId]?.handover, _bookingInfo: info(r.unitId) })), data.config,
  );
  return {
    states: board.statusList.filter(s => s.key !== 'unsold').map(s => ({ key: s.key, label: s.label, color: board.colors[s.key] })),
    byUnit: new Map(board.units.map(u => [u.unitId, { status: u.status, nextDate: u.nextDate, done: isHandoverOn(u.household) }])),
  };
}

const natural = (a, b) => String(a).localeCompare(String(b), 'zh-Hant', { numeric: true, sensitivity: 'base' });

/** 矩陣排列：橫向棟線、縱向樓層（高到低），規則與交屋控管表相同 */
export function buildMatrix(rows) {
  const cellMap = {};
  const special = [];
  for (const row of rows) {
    const p = parseUnitPosition(row);
    const key = `${p.floor}|${p.col}`;
    if (p.type !== 'grid' || cellMap[key]) special.push({ row, group: p.group || 'other' });
    else cellMap[key] = row;
  }
  const keys = Object.keys(cellMap).map(k => [Number(k.slice(0, k.indexOf('|'))), k.slice(k.indexOf('|') + 1)]);
  const cols = [...new Set(keys.map(k => k[1]))].sort(natural);
  const floors = [...new Set(keys.map(k => k[0]))].sort((a, b) => b - a);
  const towers = [];
  for (const col of cols) {
    const name = towerOf(col);
    const found = towers.find(t => t.name === name);
    if (found) found.cols.push(col); else towers.push({ name, cols: [col] });
  }
  return {
    cellMap, cols, floors, towers, showTowers: towers.length > 1 && towers.some(t => t.cols.length > 1),
    special: special.map(s => s.row).sort((a, b) => natural(a.unitId, b.unitId)), specialLabel: special.length && special.every(s => s.group === 'shop') ? '店面' : '其他',
  };
}
export const compareUnits = (a, b) => natural(a.unitId ?? a, b.unitId ?? b);
