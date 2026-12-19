/**
 * 期款方式範本條件比對（報價單設定 QuoteItem、製作付款表 PaymentSchedulePreviewDialog、合約製作 ContractDocDialog 共用）
 *
 * 比對規則對齊 api.selectApplicableTemplates：
 *  - 物件類型須相同（範本/戶別缺欄位皆視為「住家」）
 *  - minPrice 空/0 視為無下限、maxPrice 空/0 視為無上限
 *  - buyerType 單選沿用原字串，複選存陣列。缺欄位沿用「非首購」。
 */

import { getProjectQuoteDefaults } from './quoteFieldVisibility.js';

/** 既有範本沒有 enabled 欄位，只有明確停用才從選單及自動判斷排除。 */
export function isPaymentTemplateEnabled(template) {
    return !!template && template.enabled !== false;
}

export const BUYER_TYPES = Object.freeze(['首購', '非首購']);

/** 回傳獨立的勾選清單，避免編輯時改到原範本。 */
export function templateBuyerTypes(template) {
    const raw = template?.buyerType || '非首購';
    const values = Array.isArray(raw) ? raw : [raw];
    return BUYER_TYPES.filter(type => values.includes(type));
}

export function formatTemplateBuyerType(template) {
    const types = templateBuyerTypes(template);
    return types.length === BUYER_TYPES.length ? '通用' : types[0] || '未設定';
}

/** 同物件、同類別，且至少一種買家與總價區間有交集。上下限均含端點。 */
export function paymentTemplatesOverlap(a, b) {
    if (!isPaymentTemplateEnabled(a) || !isPaymentTemplateEnabled(b)) return false;
    if ((a.propertyType || '住家') !== (b.propertyType || '住家') || a.paymentCategory !== b.paymentCategory) return false;
    const types = templateBuyerTypes(b);
    return templateBuyerTypes(a).some(type => types.includes(type))
        && (Number(a.minPrice) || 0) <= (Number(b.maxPrice) || Infinity)
        && (Number(b.minPrice) || 0) <= (Number(a.maxPrice) || Infinity);
}

/**
 * @typedef {Object} MatchCondition
 * @property {string} propertyType 此戶物件類型（住家/店面…）
 * @property {number} totalPrice   比對基準金額（萬）
 * @property {string} buyerType    '首購' | '非首購'
 */

/**
 * 回傳範本不符合條件的原因清單（空陣列 = 符合條件）
 * @param {Object} template
 * @param {MatchCondition} cond
 * @returns {{ key: 'propertyType'|'price'|'buyerType', text: string }[]}
 */
export function getTemplateMismatchReasons(template, cond) {
    if (!template) return [];
    const reasons = [];
    const propertyType = cond.propertyType || '住家';
    const templatePropType = template.propertyType || '住家';
    if (templatePropType !== propertyType) {
        reasons.push({ key: 'propertyType', text: `物件類型不符（此戶：${propertyType}）` });
    }
    const min = Number(template.minPrice) || 0;
    const max = Number(template.maxPrice) || Infinity;
    const totalPrice = Number(cond.totalPrice) || 0;
    if (totalPrice < min || totalPrice > max) {
        reasons.push({ key: 'price', text: `總價不符（此戶：${totalPrice.toLocaleString()}萬）` });
    }
    const buyerType = cond.buyerType || '非首購';
    const types = templateBuyerTypes(template);
    if (!types.includes(buyerType)) {
        reasons.push({ key: 'buyerType', text: `${types.length ? '限' + types.join('、') : '未設定買家類型'}（此戶：${buyerType}）` });
    }
    return reasons;
}

/** 範本是否符合條件 */
export function isTemplateMatched(template, cond) {
    return isPaymentTemplateEnabled(template) && getTemplateMismatchReasons(template, cond).length === 0;
}

/** 專屬範本排在通用範本前面，同順位沿用原順序。 */
export function compareBuyerSpecificity(a, b) {
    return templateBuyerTypes(a).length - templateBuyerTypes(b).length;
}

export function matchingPaymentTemplates(templates, cond) {
    return (templates || []).filter(t => isTemplateMatched(t, cond)).sort(compareBuyerSpecificity);
}

/** 報價單的優付配套只在相同買家順位內優先採用名稱含「優付」的範本。 */
export function selectCategoryTemplate(templates, category, cond, preferPackage = false) {
    const matches = matchingPaymentTemplates((templates || []).filter(t => t.paymentCategory === category), cond);
    const first = matches[0];
    if (first && category === '配套期款' && preferPackage) {
        return matches.find(t => compareBuyerSpecificity(t, first) === 0 && t.templateName?.includes('優付')) || first;
    }
    return first || null;
}

/**
 * 戶別是否為優付戶。
 * 優付開關存在 isPreferredPayment（銷控列表與修改銷控寫入，請佣與報價單資格也讀它）；
 * usePreferredPayment 不會寫入戶別，是報價單、付款表「這次要不要用優付」的畫面狀態，
 * 所以開關有值時一律以開關為準，只有舊資料沒有開關值時才參考。
 */
export function isUnitPreferredPayment(unit) {
    if (typeof unit?.isPreferredPayment === 'boolean') return unit.isPreferredPayment;
    return unit?.usePreferredPayment === true;
}

/** 建案是否開放優付選項（付款表的優付勾選框也依此顯示） */
export function isPreferredPaymentOptionEnabled(project) {
    return getProjectQuoteDefaults(project).preferredPayment === true;
}

/**
 * 付款表、合約製作共用：這戶預設是否用優付期款。
 * 建案隱藏優付選項時沒有勾選框可取消，一律視為非優付；
 * 拿不到建案設定時比照勾選框視為隱藏，仍可手動選範本。
 * @param {Object} unit
 * @param {Object|null} [project] projects/{id} 文件
 */
export function resolveUnitPreferredPayment(unit, project) {
    return isPreferredPaymentOptionEnabled(project) && isUnitPreferredPayment(unit);
}

/** 依是否優付決定總價期款類別 */
export function preferredPaymentCategory(usePreferredPayment) {
    return usePreferredPayment ? '優付期款' : '一般期款';
}

/**
 * 已存合約要還原的期款範本 id，null 表示走自動判斷。
 * - 手動指定過：還原指定的範本；範本已刪除時回到自動判斷
 * - 存檔時是自動判斷：照常跟著自動判斷（總價變動換範本），但當時的範本與現在判斷的類別不同時要留在當時的範本，
 *   否則優付規則或開關改動會悄悄換掉已存合約的期款
 * @param {{ paymentTemplateId?: string|null, manualRowsTemplateId?: string|null }} saved 戶別 contractDocData
 * @param {Object[]} templates
 * @param {boolean} usePreferredPayment 目前的優付判斷
 * @returns {string|null}
 */
export function resolveSavedContractTemplateId(saved, templates, usePreferredPayment) {
    const findTemplate = id => (id ? (templates || []).find(t => t.id === id && isPaymentTemplateEnabled(t)) : null);
    const manual = findTemplate(saved?.paymentTemplateId);
    if (manual) return manual.id;
    const lastUsed = findTemplate(saved?.manualRowsTemplateId);
    return lastUsed && lastUsed.paymentCategory !== preferredPaymentCategory(usePreferredPayment) ? lastUsed.id : null;
}

/**
 * 自動判斷總價期款範本（付款表第 1 頁、合約製作共用）：
 * 依是否優付決定類別，該類別沒有適用的專屬範本時才使用通用範本。
 * 找不到回傳 null，不退回其他類別，由呼叫端提示並讓使用者手動選。
 * @param {Object[]} templates
 * @param {boolean} usePreferredPayment
 * @param {MatchCondition} cond
 * @returns {Object|null}
 */
export function selectAutoPaymentTemplate(templates, usePreferredPayment, cond) {
    return selectCategoryTemplate(templates, preferredPaymentCategory(usePreferredPayment), cond);
}

/** 原因清單 → 顯示文字 */
export function joinReasonTexts(reasons) {
    return (reasons || []).map(r => r.text).join('、');
}

/** 範本的總價區間顯示文字 */
export function formatTemplatePriceRange(t) {
    if (!t.minPrice && !t.maxPrice) return '不限總價';
    const min = t.minPrice ? `${Number(t.minPrice).toLocaleString()}萬` : '0';
    const max = t.maxPrice ? `${Number(t.maxPrice).toLocaleString()}萬` : '無上限';
    return `${min}~${max}`;
}

/**
 * 建立期款方式選單項目：依「符合條件 / 條件外」分兩組（各附小標題），
 * 每個選項帶結構化資料供 PaymentTemplateOptionItem 呈現。
 *
 * 注意：呼叫端 v-select 需設 item-title="templateName" item-value="id"；
 * 分組標題項目同時提供 templateName 與 props.title，否則 Vuetify 會顯示 [object Object]。
 *
 * @param {Object[]} templates 該類別下的範本
 * @param {MatchCondition & { unlocked?: boolean, autoTemplateId?: string|null }} opts
 * @returns {Object[]} v-select items（含 subheader / divider）
 */
export function buildTemplateOptionList(templates, opts) {
    const unlocked = !!opts.unlocked;
    const autoTemplateId = opts.autoTemplateId || null;

    const toOption = (t) => {
        const reasons = getTemplateMismatchReasons(t, opts);
        const disabled = reasons.length > 0 && !unlocked;
        return {
            id: t.id,
            templateName: t.templateName,
            propertyType: t.propertyType || '住家',
            buyerType: formatTemplateBuyerType(t),
            priceRange: formatTemplatePriceRange(t),
            itemCount: Array.isArray(t.items) ? t.items.length : 0,
            reasons,
            reasonText: joinReasonTexts(reasons),
            badKeys: reasons.map(r => r.key),
            disabled,
            isAuto: !!autoTemplateId && t.id === autoTemplateId,
            props: { disabled }
        };
    };

    const eligible = [];
    const mismatched = [];
    (templates || []).filter(isPaymentTemplateEnabled).sort(compareBuyerSpecificity).forEach(t => {
        const option = toOption(t);
        (option.reasons.length === 0 ? eligible : mismatched).push(option);
    });

    const subheader = (title, cls) => ({
        type: 'subheader',
        templateName: title,
        props: { title, class: `tpl-group-header ${cls}` }
    });

    const list = [];
    if (eligible.length) {
        list.push(subheader(`符合此戶條件（${eligible.length}）`, 'tpl-group-ok'));
        list.push(...eligible);
    }
    if (mismatched.length) {
        if (eligible.length) list.push({ type: 'divider' });
        list.push(unlocked
            ? subheader(`條件外・已解鎖可選（${mismatched.length}）`, 'tpl-group-unlocked')
            : subheader(`條件外・不可選（${mismatched.length}）`, 'tpl-group-bad'));
        list.push(...mismatched);
    }
    return list;
}

/** 期款方式 v-select 建議的 menu-props（加高、掛上 .tpl-menu 供全域樣式） */
export const TEMPLATE_MENU_PROPS = Object.freeze({ maxHeight: 420, contentClass: 'tpl-menu' });
