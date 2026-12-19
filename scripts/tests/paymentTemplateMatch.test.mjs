import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { withAvailablePayments } from '../../src/utils/quotePlanUtils.js';
import {
  buildTemplateOptionList,
  templateBuyerTypes,
  formatTemplateBuyerType,
  matchingPaymentTemplates,
  paymentTemplatesOverlap,
  selectCategoryTemplate,
  isPaymentTemplateEnabled,
  isPreferredPaymentOptionEnabled,
  isUnitPreferredPayment,
  preferredPaymentCategory,
  resolveSavedContractTemplateId,
  resolveUnitPreferredPayment,
  selectAutoPaymentTemplate,
} from '../../src/utils/paymentTemplateMatch.js';

// unitDocContext.js 用 @/ 路徑，這裡比照 vite 別名解析，才能測到真正的模組
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith('@/')) return nextResolve(specifier, context);
    return nextResolve(new URL(`../../src/${specifier.slice(2)}.js`, import.meta.url).href, context);
  },
});
const { buildUnitDocContext } = await import('../../src/utils/unitDocContext.js');

const cond = { propertyType: '住家', totalPrice: 2000, buyerType: '首購' };
const template = (id, paymentCategory, extra = {}) => ({
  id, paymentCategory, propertyType: '住家', buyerType: '首購', minPrice: 1000, maxPrice: 3000, ...extra,
});
const general = template('general', '一般期款');
const preferred = template('preferred', '優付期款');
const both = template('both', '一般期款', { buyerType: ['非首購', '首購'], minPrice: null, maxPrice: null });
const repeat = { ...cond, buyerType: '非首購' };

test('買家單選沿用舊資料，複選顯示通用，首購與非首購精確比對', () => {
  assert.deepEqual(templateBuyerTypes({}), ['非首購']);
  assert.deepEqual(templateBuyerTypes(general), ['首購']);
  assert.deepEqual(templateBuyerTypes(both), ['首購', '非首購']);
  assert.equal(formatTemplateBuyerType(both), '通用');
  assert.equal(formatTemplateBuyerType({ buyerType: ['非首購'] }), '非首購');
  assert.deepEqual(matchingPaymentTemplates([general, both], repeat), [both]);
  assert.deepEqual(matchingPaymentTemplates([{ buyerType: '非首購' }, { buyerType: [] }, {}], cond), []);
});

test('自動選擇先檢查條件，再按專屬、通用排序，同順位保持順序，手動仍可選通用', () => {
  const second = { ...general, id: 'second' };
  const list = [both, general, second];
  assert.equal(selectAutoPaymentTemplate(list, false, cond), general);
  assert.deepEqual(matchingPaymentTemplates(list, cond), [general, second, both]);
  assert.equal(selectAutoPaymentTemplate(list, false, repeat), both);
  assert.equal(selectAutoPaymentTemplate(list, false, { ...cond, totalPrice: 3001 }), both);
  assert.equal(selectAutoPaymentTemplate(list, false, { ...cond, propertyType: '店面' }), null);
  assert.equal(selectAutoPaymentTemplate(list, true, cond), null);
  assert.equal(selectAutoPaymentTemplate([{ ...general, enabled: false }, both], false, cond), both);
  const items = buildTemplateOptionList(list, { ...cond, autoTemplateId: general.id }).filter(t => t.id);
  assert.deepEqual(items.map(t => t.id), ['general', 'second', 'both']);
  assert.equal(items[0].isAuto, true);
  assert.equal(items[2].buyerType, '通用');
  assert.equal(items[2].disabled, false);
  assert.equal(resolveSavedContractTemplateId({ paymentTemplateId: 'both' }, list, false), 'both');
  assert.equal(list[0], both);
});

test('各類別各自找專屬與通用，優付配套名稱不得覆蓋買家、總價或物件條件', () => {
  for (const category of ['優付期款', '配套期款', '自訂期款']) {
    const universal = { ...both, paymentCategory: category, templateName: '優付通用' };
    const specific = template('repeat', category, { buyerType: '非首購' });
    const list = [general, universal, specific];
    assert.equal(selectCategoryTemplate(list, category, repeat, true), specific);
    assert.equal(selectCategoryTemplate(list, category, cond, true), universal);
    assert.equal(selectCategoryTemplate(list, category, { ...repeat, totalPrice: 4000 }, true), universal);
    assert.equal(selectCategoryTemplate([specific], category, cond), null);
    assert.equal(selectCategoryTemplate(list, category, { ...repeat, propertyType: '店面' }), null);
  }
  const pkg = template('pkg', '配套期款');
  const special = { ...pkg, id: 'special', templateName: '優付配套' };
  assert.equal(selectCategoryTemplate([pkg, special], '配套期款', cond, true), special);
});

test('重疊提醒須同類別、同物件、買家和總價都有交集，停用範本不提醒', () => {
  assert.equal(paymentTemplatesOverlap(general, both), true);
  assert.equal(paymentTemplatesOverlap(both, { ...general, buyerType: '非首購' }), true);
  assert.equal(paymentTemplatesOverlap(general, { ...general, buyerType: '非首購' }), false);
  assert.equal(paymentTemplatesOverlap(general, { ...general, minPrice: 3000 }), true);
  assert.equal(paymentTemplatesOverlap(general, { ...general, minPrice: 3001, maxPrice: 0 }), false);
  assert.equal(paymentTemplatesOverlap(both, preferred), false);
  assert.equal(paymentTemplatesOverlap(both, { ...general, propertyType: '店面' }), false);
  assert.equal(paymentTemplatesOverlap({ ...both, enabled: false }, general), false);
});

test('舊範本預設啟用，停用後自動判斷與已存的指定皆不能選回，重新啟用即恢復', () => {
  const first = template('first', '一般期款', { enabled: false });
  const list = [first, general];
  const saved = { paymentTemplateId: first.id, manualRowsTemplateId: first.id };
  assert.equal(isPaymentTemplateEnabled(general), true);
  assert.equal(selectAutoPaymentTemplate(list, false, cond), general);
  assert.equal(resolveSavedContractTemplateId(saved, list, true), null);
  first.enabled = true;
  assert.equal(selectAutoPaymentTemplate(list, false, cond), first);
  assert.equal(resolveSavedContractTemplateId(saved, list, true), first.id);
});

test('期款選單完全排除停用範本，解鎖也不顯示，且不計入分組筆數', () => {
  for (const paymentCategory of ['一般期款', '優付期款', '配套期款', '自訂期款']) {
    const hidden = template('hidden', paymentCategory, { enabled: false });
    const mismatch = { ...hidden, id: 'mismatch', propertyType: '店面' };
    const visible = template('visible', paymentCategory, { enabled: true });
    for (const unlocked of [false, true]) {
      const opts = { ...cond, unlocked, autoTemplateId: 'hidden' };
      assert.deepEqual(buildTemplateOptionList([hidden, mismatch], opts), []);
      const list = buildTemplateOptionList([hidden, visible, mismatch], opts);
      assert.equal(list.length, 2);
      assert.equal(list[0].templateName, '符合此戶條件（1）');
      assert.equal(list[1].id, 'visible');
      assert.equal(list[1].isAuto, false);
    }
  }
});

test('方案只列可用期款，不改寫原始關聯，所有期款都停用時不拆開套用議價', () => {
  const plan = { paymentTemplateIds: ['hidden', 'general'], adjustments: [{ value: -10 }] };
  const available = new Map([[general.id, general]]);
  assert.deepEqual(withAvailablePayments(plan, available).paymentTemplateIds, ['general']);
  assert.deepEqual(plan.paymentTemplateIds, ['hidden', 'general']);
  assert.equal(withAvailablePayments(plan, new Map()), null);
  const note = { paymentTemplateIds: [], note: '備註' };
  assert.equal(withAvailablePayments(note, new Map()), note);
});

test('優付開關有值時一律以開關為準', () => {
  assert.equal(isUnitPreferredPayment({ isPreferredPayment: true }), true);
  assert.equal(isUnitPreferredPayment({ isPreferredPayment: false }), false);
  // 開關是唯一能改的地方：usePreferredPayment 不可蓋過，否則關掉開關也改不回來
  assert.equal(isUnitPreferredPayment({ isPreferredPayment: false, usePreferredPayment: true }), false);
  assert.equal(isUnitPreferredPayment({ isPreferredPayment: true, usePreferredPayment: false }), true);
});

test('舊資料沒有開關值時才參考 usePreferredPayment', () => {
  assert.equal(isUnitPreferredPayment({ usePreferredPayment: true }), true);
  assert.equal(isUnitPreferredPayment({ usePreferredPayment: false }), false);
  assert.equal(isUnitPreferredPayment({ isPreferredPayment: null, usePreferredPayment: true }), true);
  assert.equal(isUnitPreferredPayment({}), false);
  assert.equal(isUnitPreferredPayment(null), false);
  assert.equal(isUnitPreferredPayment(undefined), false);
});

test('類別對應', () => {
  assert.equal(preferredPaymentCategory(true), '優付期款');
  assert.equal(preferredPaymentCategory(false), '一般期款');
  assert.equal(preferredPaymentCategory(undefined), '一般期款');
});

test('優付戶自動選優付期款範本，一般戶選一般期款範本', () => {
  const templates = [general, preferred];
  assert.equal(selectAutoPaymentTemplate(templates, true, cond), preferred);
  assert.equal(selectAutoPaymentTemplate(templates, false, cond), general);
});

test('優付戶沒有符合條件的優付範本：不預選，不退回一般期款', () => {
  assert.equal(selectAutoPaymentTemplate([general], true, cond), null);
  const outOfRange = template('out', '優付期款', { minPrice: 5000, maxPrice: 6000 });
  assert.equal(selectAutoPaymentTemplate([general, outOfRange], true, cond), null);
  const wrongBuyer = template('buyer', '優付期款', { buyerType: '非首購' });
  assert.equal(selectAutoPaymentTemplate([general, wrongBuyer], true, cond), null);
  const wrongType = template('type', '優付期款', { propertyType: '店面' });
  assert.equal(selectAutoPaymentTemplate([general, wrongType], true, cond), null);
});

test('一般戶沒有一般期款範本：不預選，不跨類別', () => {
  assert.equal(selectAutoPaymentTemplate([preferred], false, cond), null);
});

test('同類別多筆取第一個符合條件的範本，配套期款不參與', () => {
  const skipped = template('skipped', '一般期款', { minPrice: 5000, maxPrice: 6000 });
  const second = template('second', '一般期款');
  assert.equal(selectAutoPaymentTemplate([skipped, general, second], false, cond), general);
  assert.equal(selectAutoPaymentTemplate([template('pkg', '配套期款')], true, cond), null);
  assert.equal(selectAutoPaymentTemplate([template('pkg', '配套期款')], false, cond), null);
});

test('沒有範本時回傳 null', () => {
  assert.equal(selectAutoPaymentTemplate([], true, cond), null);
  assert.equal(selectAutoPaymentTemplate(undefined, false, cond), null);
});

const SHOWN = { quoteFieldDefaults: { preferredPayment: true } };
const HIDDEN = { quoteFieldDefaults: { preferredPayment: false } };

test('建案優付選項：沿用報價可見欄位的設定，舊欄位是後備，沒設定過預設隱藏', () => {
  assert.equal(isPreferredPaymentOptionEnabled(SHOWN), true);
  assert.equal(isPreferredPaymentOptionEnabled(HIDDEN), false);
  assert.equal(isPreferredPaymentOptionEnabled({ showPreferredPaymentInQuote: true }), true);
  assert.equal(isPreferredPaymentOptionEnabled({ showPreferredPaymentInQuote: false }), false);
  assert.equal(isPreferredPaymentOptionEnabled({ showPreferredPaymentInQuote: true, ...HIDDEN }), false);
  assert.equal(isPreferredPaymentOptionEnabled({}), false);
  assert.equal(isPreferredPaymentOptionEnabled(null), false);
  assert.equal(isPreferredPaymentOptionEnabled(undefined), false);
});

test('建案隱藏優付選項：一律視為非優付；開放時依戶別開關', () => {
  const prefUnit = { isPreferredPayment: true };
  const legacyUnit = { usePreferredPayment: true };
  assert.equal(resolveUnitPreferredPayment(prefUnit, SHOWN), true);
  assert.equal(resolveUnitPreferredPayment(legacyUnit, SHOWN), true);
  assert.equal(resolveUnitPreferredPayment({ isPreferredPayment: false, usePreferredPayment: true }, SHOWN), false);
  assert.equal(resolveUnitPreferredPayment({}, SHOWN), false);
  assert.equal(resolveUnitPreferredPayment(prefUnit, HIDDEN), false);
  assert.equal(resolveUnitPreferredPayment(legacyUnit, HIDDEN), false);
  // 拿不到建案設定：比照勾選框視為隱藏
  assert.equal(resolveUnitPreferredPayment(prefUnit, null), false);
  assert.equal(resolveUnitPreferredPayment(prefUnit, undefined), false);
  assert.equal(resolveUnitPreferredPayment(null, SHOWN), false);
});

test('建案隱藏優付選項：優付戶自動選到一般期款範本', () => {
  const templates = [general, preferred];
  const pick = project => selectAutoPaymentTemplate(templates, resolveUnitPreferredPayment({ isPreferredPayment: true }, project), cond);
  assert.equal(pick(SHOWN), preferred);
  assert.equal(pick(HIDDEN), general);
});

test('合約製作 context：優付判斷與付款表同規則，不再讀 usePreferredPayment 舊值', () => {
  const ctx = (unit, project) => buildUnitDocContext(unit, { project }).usePreferredPayment;
  assert.equal(ctx({ isPreferredPayment: true }, SHOWN), true);
  assert.equal(ctx({ isPreferredPayment: false, usePreferredPayment: true }, SHOWN), false);
  assert.equal(ctx({ usePreferredPayment: true }, SHOWN), true);
  assert.equal(ctx({ isPreferredPayment: true }, HIDDEN), false);
  assert.equal(ctx({ isPreferredPayment: true }, undefined), false);
  assert.equal(buildUnitDocContext(null, {}).usePreferredPayment, false);
});

test('已存合約：手動指定過的範本照舊還原，範本已刪除回到自動判斷', () => {
  const templates = [general, preferred];
  assert.equal(resolveSavedContractTemplateId({ paymentTemplateId: 'preferred', manualRowsTemplateId: 'preferred' }, templates, false), 'preferred');
  assert.equal(resolveSavedContractTemplateId({ paymentTemplateId: 'general', manualRowsTemplateId: 'general' }, templates, true), 'general');
  assert.equal(resolveSavedContractTemplateId({ paymentTemplateId: 'gone', manualRowsTemplateId: 'gone' }, templates, true), null);
});

test('已存合約：當時自動判斷的範本，類別與現在不同時留在當時的範本，只有新製作才套新規則', () => {
  const templates = [general, preferred];
  // 舊版一律自動選到一般期款，優付戶改規則後不可悄悄換成優付期款
  assert.equal(resolveSavedContractTemplateId({ paymentTemplateId: null, manualRowsTemplateId: 'general' }, templates, true), 'general');
  // 反過來：存檔時是優付，現在建案隱藏優付選項
  assert.equal(resolveSavedContractTemplateId({ paymentTemplateId: null, manualRowsTemplateId: 'preferred' }, templates, false), 'preferred');
});

test('已存合約：類別沒變就照舊跟著自動判斷，總價變動仍可換同類別範本', () => {
  const higher = template('higher', '一般期款', { minPrice: 5000, maxPrice: 6000 });
  const templates = [general, higher, preferred];
  assert.equal(resolveSavedContractTemplateId({ paymentTemplateId: null, manualRowsTemplateId: 'general' }, templates, false), null);
  assert.equal(resolveSavedContractTemplateId({ paymentTemplateId: null, manualRowsTemplateId: 'preferred' }, templates, true), null);
});

test('已存合約：沒有存檔或當時沒有範本時走自動判斷，也就是新製作', () => {
  const templates = [general, preferred];
  assert.equal(resolveSavedContractTemplateId({}, templates, true), null);
  assert.equal(resolveSavedContractTemplateId(null, templates, true), null);
  assert.equal(resolveSavedContractTemplateId({ paymentTemplateId: null, manualRowsTemplateId: null }, templates, true), null);
  assert.equal(resolveSavedContractTemplateId({ paymentTemplateId: null, manualRowsTemplateId: 'gone' }, templates, true), null);
  assert.equal(resolveSavedContractTemplateId({ paymentTemplateId: null, manualRowsTemplateId: 'general' }, undefined, true), null);
});

test('付款表、合約製作都走共用規則，不各自判斷；帶入合約期款只讀合約資料', async () => {
  const read = file => readFile(new URL(`../../src/${file}`, import.meta.url), 'utf8');
  const [settings, schedule, importDialog, contractDialog] = await Promise.all([
    read('views/PaymentSettings.vue'),
    read('components/PaymentSchedulePreviewDialog.vue'),
    read('components/payment/PaymentContractImportDialog.vue'),
    read('components/contractDoc/ContractDocDialog.vue'),
  ]);
  assert.match(settings, /usePreferredPayment = resolveUnitPreferredPayment\(props\.unitData, paymentProject\.value\)/);
  assert.match(settings, /showPreferredPaymentOption = computed\(\(\) => isPreferredPaymentOptionEnabled\(paymentProject\.value\)\)/);
  assert.match(schedule, /selectAutoPaymentTemplate\(templates\.value, c\.usePreferredPayment,/);
  assert.match(importDialog, /fetchContractDocData\(householdDocId\.value\)/);
  assert.doesNotMatch(importDialog, /fetchPaymentTermTemplates|runNewCalculationEngine|selectAutoPaymentTemplate/);
  assert.match(contractDialog, /project: projectStore\.getProjectById\(props\.projectId\)/);
  assert.match(contractDialog, /selectAutoPaymentTemplate\(templates\.value, c\.usePreferredPayment, cond\)/);
  assert.doesNotMatch(contractDialog, /base <= t\.maxPrice/);
  assert.match(contractDialog, /manualTemplateId\.value = resolveSavedContractTemplateId\(saved, templates\.value, unitCtx\.value\.usePreferredPayment\)/);
  for (const source of [settings, schedule]) {
    assert.doesNotMatch(source, /isUnitPreferredPayment\(/);
    assert.doesNotMatch(source, /\?\s*'優付期款'\s*:\s*'一般期款'/);
  }
});
