/**
 * 交屋結算的計算結果（戶別資料總表的唯讀欄）
 * 和交屋結算各分頁、結算單用同一套計算；欄位不存在資料庫，上傳時會被略過。
 */
import { buildAreaUnits, excelRound, resolveAreaSettings } from './areaSettlement.mjs';
import {
  buildSettleUnits, buildStatement, handoverBookingType, loanFormulaText, resolveSettleSettings, taxFormulaText,
} from './handoverSettlement.mjs';

const PREFIX = '_settleCalc_';
export const isSettleCalcKey = (key) => String(key || '').startsWith(PREFIX);

/** 面積差異（權狀 − 合約，㎡）；兩邊都有值才算 */
export const areaDiff = (unit, part) => {
  const a = unit?.contract?.[part];
  const b = unit?.deed?.[part];
  return a === null || a === undefined || b === null || b === undefined ? null : excelRound(b - a, 2);
};

const missingText = (list) => (list?.length ? `缺：${list.join('、')}` : '');

const loanOf = (c) => (c?.settle?.loan?.status === 'ok' ? c.settle.loan : null);
const loanTip = (c) => {
  const loan = c?.settle?.loan;
  if (!loan) return '';
  if (loan.status === 'none') return '不補貼';
  if (loan.status !== 'ok') return missingText(loan.missing);
  return loan.fixed ? '指定金額' : loanFormulaText(loan);
};
const taxItemOf = (c, type) => c?.settle?.tax?.byType?.[type] || null;
const taxTip = (c, type) => {
  const item = taxItemOf(c, type);
  if (!item || item.status === 'unset') return '';
  return item.status === 'ok' ? taxFormulaText(item) : missingText(item.missing);
};
const areaTip = (c) => (c?.area && !c.area.calc ? missingText(c.area.missing) : '');
const netTip = (c) => {
  const list = c?.statement?.missing || [];
  return list.length ? `未列入：${list.map(m => m.label).join('、')}` : '';
};

/**
 * group：下載視窗的分組，也決定放在哪一組輸入欄後面
 * partial：有項目缺資料沒算進去（顯示成斜體，提示列出缺什麼）
 * kind：days 天數／money 金額／signed 正負金額（正＝買方補繳、負＝建商補貼）
 */
export const SETTLE_CALC_FIELDS = [
  { key: `${PREFIX}areaAmount`, group: 'area', label: '面積找補金額(元)', kind: 'money', get: c => c?.area?.calc?.sum.amount ?? null, tip: areaTip },
  { key: `${PREFIX}areaPay`, group: 'area', label: '面積找補實收(元)', kind: 'money', get: c => c?.area?.calc?.pay ?? null, tip: areaTip },
  { key: `${PREFIX}loanDays`, group: 'loan', label: '利息補貼天數', kind: 'days', get: c => loanOf(c)?.days ?? null, tip: loanTip },
  { key: `${PREFIX}loanAmount`, group: 'loan', label: '利息補貼(元)', kind: 'money', get: c => loanOf(c)?.amount ?? null, tip: loanTip },
  { key: `${PREFIX}loanHouse`, group: 'loan', label: '利息補貼房屋(元)', kind: 'money', get: c => loanOf(c)?.house ?? null, tip: loanTip },
  { key: `${PREFIX}loanLand`, group: 'loan', label: '利息補貼土地(元)', kind: 'money', get: c => loanOf(c)?.land ?? null, tip: loanTip },
  { key: `${PREFIX}taxLand`, group: 'tax', label: '地價稅找補(元)', kind: 'signed', get: c => taxItemOf(c, 'land')?.signed ?? null, tip: c => taxTip(c, 'land') },
  { key: `${PREFIX}taxHouse`, group: 'tax', label: '房屋稅找補(元)', kind: 'signed', get: c => taxItemOf(c, 'house')?.signed ?? null, tip: c => taxTip(c, 'house') },
  { key: `${PREFIX}taxNet`, group: 'tax', label: '稅金淨額(元)', kind: 'signed', get: c => (c?.settle?.tax?.ready ? c.settle.tax.net : null), tip: c => missingText(c?.settle?.tax?.missing) },
  { key: `${PREFIX}net`, group: 'settle', label: '交屋結算淨額(元)', kind: 'signed', get: c => (c?.statement?.ready ? c.statement.total : null), tip: netTip, partial: c => !!c?.statement?.missing?.length },
];
export const SETTLE_CALC_MAP = Object.fromEntries(SETTLE_CALC_FIELDS.map(f => [f.key, f]));

/** 每戶計算結果：docId → { area, settle, statement } */
export function buildSettleCalcMap(households = [], projectConfig = null, projectName = '') {
  const areaSettings = resolveAreaSettings(projectConfig?.areaSettlement || {}, projectName);
  const settings = resolveSettleSettings(projectConfig?.handoverSettlement, projectName);
  const areaById = new Map(buildAreaUnits(households, areaSettings).map(u => [u.docId, u]));
  const map = new Map();
  for (const settle of buildSettleUnits(households, settings, { bookingType: handoverBookingType(projectConfig) })) {
    const area = areaById.get(settle.docId) || null;
    map.set(settle.docId, { area, settle, statement: buildStatement(area, settle, areaSettings) });
  }
  return map;
}
