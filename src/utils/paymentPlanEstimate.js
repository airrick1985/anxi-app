// 還沒有繳款紀錄的戶別：依期款範本或已存的合約期款算出各期金額，供 Excel 下載前帶入
import { runNewCalculationEngine } from './paymentCalculation.js';
import { isTemplateMatched, resolveUnitPreferredPayment, selectAutoPaymentTemplate, selectCategoryTemplate } from './paymentTemplateMatch.js';
import { buildContractPlan } from './contractPaymentPlan.js';
import { isSpecialContractType } from '@/composables/usePriceFormula';

export const PLAN_CONTRACT = 'contract';
export const PLAN_NONE = 'none';
const PACKAGE_CATEGORY = '配套期款';

/** 範本 → 合約期款的列（母項有子項時列子項；每期四捨五入到萬）；合約製作也用這個 */
export function buildRowsFromTemplate(template, baseValue, baseVariable = '總價') {
  if (!template || !Array.isArray(template.items) || baseValue <= 0) return [];
  const items = template.items;
  const results = runNewCalculationEngine(items, baseValue, baseVariable);
  const amountOf = item => Math.round(Number(results[item.name]?.value) || 0);
  return items.filter(i => !i.parentId).map((p) => {
    const children = items.filter(i => i.parentId === p.id);
    const base = { key: p.id, name: p.name, percent: Number(p.conditionalValue) || 0 };
    if (!children.length) return { ...base, type: 'single', amount: amountOf(p) };
    const useSeq = children.length >= 3;
    return {
      ...base, type: 'group', verticalLabel: useSeq ? p.name : null,
      children: children.map((c, idx) => ({ key: c.id, seq: useSeq ? idx + 1 : null, name: c.name, amount: amountOf(c) })),
    };
  });
}

function unitContext(unit, project) {
  const isPackage = isSpecialContractType(unit.contractType, project?.packageContractTypes);
  const dealWan = (Number(unit.dealYuan) || 0) / 10000;
  // 配套戶：期款以配套房屋總價計算，其餘的配套價格另列裝修期款（與合約製作相同）
  const mainBase = Math.round(isPackage ? Number(unit.packageHouseWan) || 0 : dealWan);
  return {
    isPackage, mainBase, decorationBase: isPackage ? Math.max(0, Math.round(dealWan - (Number(unit.packageHouseWan) || 0))) : 0,
    cond: { propertyType: unit.propertyType || '住家', totalPrice: mainBase, buyerType: unit.isFirstTimeBuyer !== false ? '首購' : '非首購' },
    preferred: resolveUnitPreferredPayment(unit, project),
  };
}

const plansOf = (ctx, manualRows, decorationManualRows) => buildContractPlan({ manualRows, decorationManualRows }, { isPackageContract: ctx.isPackage, mainBase: ctx.mainBase, decorationBase: ctx.decorationBase })
  .rows.map(r => ({ period: r.period, amount: r.amount }));

/**
 * 這一戶可以選的帶入方式與預設值。
 * @returns {{ choice: string, options: { value: string, title: string, matched: boolean }[] }}
 */
export function planChoices(unit, templates, project) {
  const ctx = unitContext(unit, project);
  const hasContract = plansOf(ctx, unit.contractDocData?.manualRows, unit.contractDocData?.decorationManualRows).length > 0;
  const usable = ctx.mainBase > 0 ? (templates || []).filter(t => t.paymentCategory !== PACKAGE_CATEGORY) : [];
  const matched = selectAutoPaymentTemplate(usable, ctx.preferred, ctx.cond);
  const options = [
    ...(hasContract ? [{ value: PLAN_CONTRACT, title: '合約期款', matched: true }] : []),
    ...usable.map(t => ({ value: t.id, title: t.templateName, matched: isTemplateMatched(t, ctx.cond) })).sort((a, b) => Number(b.matched) - Number(a.matched)),
    { value: PLAN_NONE, title: '不帶入', matched: true },
  ];
  return { options, choice: hasContract ? PLAN_CONTRACT : (matched?.id || PLAN_NONE) };
}

/** 依選擇算出各期 { period, amount（元） }；範本不完整算不出來時回傳空陣列，不影響其他戶 */
export function estimatePlan(unit, choice, templates, project) {
  if (choice === PLAN_NONE) return [];
  try { return calculatePlan(unit, choice, templates, project); } catch (error) {
    console.warn(`[payments] ${unit.unitId} 期款試算失敗:`, error);
    return [];
  }
}

function calculatePlan(unit, choice, templates, project) {
  const ctx = unitContext(unit, project);
  if (choice === PLAN_CONTRACT) return plansOf(ctx, unit.contractDocData?.manualRows, unit.contractDocData?.decorationManualRows);
  const decoration = ctx.isPackage ? selectCategoryTemplate((templates || []).filter(t => t.paymentCategory === PACKAGE_CATEGORY), PACKAGE_CATEGORY, ctx.cond) : null;
  return plansOf(ctx, buildRowsFromTemplate((templates || []).find(t => t.id === choice), ctx.mainBase), buildRowsFromTemplate(decoration, ctx.decorationBase, '配套金額'));
}
