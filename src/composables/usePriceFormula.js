// 房土比計算公式：token 表示 + 評估引擎
//
// 公式以「token 陣列」儲存，每個 token 可能是 ref / op / paren / number：
//   { type: 'ref',    key: 'total'|'parking'|'houseRatio'|'landRatio'|'housePrice'|'landPrice' }
//   { type: 'op',     op:  '+'|'-'|'*'|'/' }
//   { type: 'paren',  value: '('|')' }
//   { type: 'number', value: 123.45 }
//
// 進位：rounding = { mode: 'round'|'ceil'|'floor', decimals: 0..3 }

// ============ 常數：特殊合約 ============
// 特殊合約（毛胚/配套等）在房土比計算時，「成交總價」改用「配套房屋總價」(price_package_deal)
// 判定來源優先採建案設定 projects.packageContractTypes（第二參數傳入）；
// 未傳入時 fallback 此硬編碼集合（既有呼叫端行為不變）
export const SPECIAL_CONTRACT_TYPES = new Set(['毛胚合約', '配套合約']);

export function isSpecialContractType(contractType, packageTypes) {
  const type = String(contractType || '');
  if (Array.isArray(packageTypes)) return packageTypes.includes(type);
  return SPECIAL_CONTRACT_TYPES.has(type);
}

// ============ 成交總價（含車位） ============
// 一律以「房屋成交價 + 車位成交價合計」即時計算（同期款基準 unitDocContext、SalesInfoForm 存檔口徑）。
// 儲存的 price_transaction_total 僅在兩者皆無值時備援：批次匯入等路徑改了房屋成交價不會同步它，可能是舊值。
export function parkingTransactionTotal(unitData) {
  const spots = Array.isArray(unitData?.['持有車位']) ? unitData['持有車位'] : [];
  return spots.reduce((s, p) => s + (Number(p?.['車位成交價'] ?? p?.price_transaction) || 0), 0);
}

export function transactionTotalOf(unitData) {
  const house = Number(unitData?.price_transaction_house) || 0;
  const parking = parkingTransactionTotal(unitData);
  return house > 0 || parking > 0 ? house + parking : (Number(unitData?.price_transaction_total) || 0);
}

// ============ 常數：可用參照 ============

export const REF_DEFINITIONS = [
  { key: 'total',       label: '成交總價',       group: 'primary', unit: '萬' },
  { key: 'parking',     label: '車位總價',       group: 'primary', unit: '萬' },
  { key: 'houseRatio',  label: '房屋價款比例',   group: 'primary', unit: '%'  },
  { key: 'landRatio',   label: '土地價款比例',   group: 'primary', unit: '%'  },
  { key: 'housePrice',  label: '房屋價款 (結果)', group: 'result',  unit: '萬' },
  { key: 'landPrice',   label: '土地價款 (結果)', group: 'result',  unit: '萬' },
];

export const REF_MAP = Object.fromEntries(REF_DEFINITIONS.map(r => [r.key, r]));

export const OP_OPTIONS = [
  { op: '+', label: '+' },
  { op: '-', label: '−' },
  { op: '*', label: '×' },
  { op: '/', label: '÷' },
];

export const ROUNDING_MODES = [
  { value: 'round', label: '四捨五入' },
  { value: 'ceil',  label: '無條件進位' },
  { value: 'floor', label: '無條件捨去' },
];

// ============ 預設公式（使用者尚未設定時的 fallback） ============
// 預設：
//   土地價款 = (總價 - 車位) × 土地比例%，四捨五入(小數第1位)
//   房屋價款 = 總價 - 車位 - 土地價款
export function buildDefaultFormulas() {
  return {
    landPriceFormula: {
      tokens: [
        { type: 'paren', value: '(' },
        { type: 'ref', key: 'total' },
        { type: 'op', op: '-' },
        { type: 'ref', key: 'parking' },
        { type: 'paren', value: ')' },
        { type: 'op', op: '*' },
        { type: 'ref', key: 'landRatio' },
        { type: 'op', op: '/' },
        { type: 'number', value: 100 },
      ],
      rounding: { mode: 'round', decimals: 1 },
    },
    housePriceFormula: {
      tokens: [
        { type: 'ref', key: 'total' },
        { type: 'op', op: '-' },
        { type: 'ref', key: 'parking' },
        { type: 'op', op: '-' },
        { type: 'ref', key: 'landPrice' },
      ],
      rounding: { mode: 'round', decimals: 0 },
    },
  };
}

// ============ 顯示：token → 可讀字串 ============
// refMap 可選：合約製作等擴充情境傳入自訂參照表；不傳則沿用房土比的 REF_MAP
export function formulaToDisplayString(formula, refMap = REF_MAP) {
  if (!formula || !Array.isArray(formula.tokens) || formula.tokens.length === 0) return '(空)';
  const parts = formula.tokens.map(t => {
    if (t.type === 'ref') return `[${refMap[t.key]?.label || t.key}]`;
    if (t.type === 'op') {
      const o = OP_OPTIONS.find(o => o.op === t.op);
      return o ? o.label : t.op;
    }
    if (t.type === 'paren') return t.value;
    if (t.type === 'number') return String(t.value);
    return '?';
  });
  return parts.join(' ');
}

export function roundingToDisplayString(rounding) {
  if (!rounding) return '';
  const mode = ROUNDING_MODES.find(m => m.value === rounding.mode)?.label || rounding.mode;
  return `${mode}(小數第${rounding.decimals ?? 0}位)`;
}

// ============ 評估引擎 ============
// 採 shunting-yard + RPN 計算。只支援 + - * / 與 ( )。
// context: { total, parking, houseRatio, landRatio, housePrice, landPrice }

const PRECEDENCE = { '+': 1, '-': 1, '*': 2, '/': 2 };

function tokensToRpn(tokens) {
  const output = [];
  const ops = [];
  for (const t of tokens) {
    if (t.type === 'ref' || t.type === 'number') {
      output.push(t);
    } else if (t.type === 'op') {
      while (ops.length) {
        const top = ops[ops.length - 1];
        if (top.type === 'op' && PRECEDENCE[top.op] >= PRECEDENCE[t.op]) {
          output.push(ops.pop());
        } else break;
      }
      ops.push(t);
    } else if (t.type === 'paren' && t.value === '(') {
      ops.push(t);
    } else if (t.type === 'paren' && t.value === ')') {
      while (ops.length && !(ops[ops.length - 1].type === 'paren' && ops[ops.length - 1].value === '(')) {
        output.push(ops.pop());
      }
      if (!ops.length) throw new Error('括號不平衡：多出 )');
      ops.pop(); // 丟棄 '('
    }
  }
  while (ops.length) {
    const top = ops.pop();
    if (top.type === 'paren') throw new Error('括號不平衡：多出 (');
    output.push(top);
  }
  return output;
}

function evaluateRpn(rpn, context) {
  const stack = [];
  for (const t of rpn) {
    if (t.type === 'number') {
      stack.push(Number(t.value) || 0);
    } else if (t.type === 'ref') {
      const v = context[t.key];
      stack.push(Number.isFinite(v) ? Number(v) : 0);
    } else if (t.type === 'op') {
      const b = stack.pop();
      const a = stack.pop();
      if (a === undefined || b === undefined) throw new Error('運算元不足');
      switch (t.op) {
        case '+': stack.push(a + b); break;
        case '-': stack.push(a - b); break;
        case '*': stack.push(a * b); break;
        case '/': stack.push(b === 0 ? 0 : a / b); break;
        default: throw new Error(`未知運算子 ${t.op}`);
      }
    }
  }
  if (stack.length !== 1) throw new Error('公式結構不完整');
  return stack[0];
}

function applyRounding(value, rounding) {
  if (!rounding || !Number.isFinite(value)) return value;
  const d = Math.max(0, Math.min(6, Number(rounding.decimals) || 0));
  const factor = Math.pow(10, d);
  switch (rounding.mode) {
    case 'ceil':  return Math.ceil(value * factor) / factor;
    case 'floor': return Math.floor(value * factor) / factor;
    case 'round':
    default:      return Math.round(value * factor) / factor;
  }
}

// ============ 評估單支公式（給預覽/單獨測試用） ============
// 差別於 computeHouseLandPrices：直接以呼叫端提供的 context 計算，不做依賴順序推導、
// 也不會對參照值再做進位（避免預覽時「另一支公式的結果」被二次進位）。
export function evaluateFormulaWithContext(formula, context) {
  if (!formula || !Array.isArray(formula.tokens) || formula.tokens.length === 0) return 0;
  try {
    const rpn = tokensToRpn(formula.tokens);
    const raw = evaluateRpn(rpn, context || {});
    return applyRounding(raw, formula.rounding);
  } catch (e) {
    return NaN;
  }
}

// 驗證 tokens 結構合理性（未 commit 時前端也可呼叫以開關儲存鈕）
// 回傳 { valid: boolean, message: string }
export function validateFormula(formula) {
  if (!formula || !Array.isArray(formula.tokens)) return { valid: false, message: '公式為空' };
  if (formula.tokens.length === 0) return { valid: false, message: '公式為空' };
  try {
    const rpn = tokensToRpn(formula.tokens);
    // 用測試 context 跑一次，檢查結構
    evaluateRpn(rpn, { total: 1, parking: 1, houseRatio: 1, landRatio: 1, housePrice: 1, landPrice: 1 });
    return { valid: true, message: '' };
  } catch (e) {
    return { valid: false, message: e.message };
  }
}

// ============ 文字公式解析（AI 分身以文字輸入，存檔仍是 token） ============
const TEXT_REFS = REF_DEFINITIONS
  .flatMap(r => [r.label, r.label.replace(/\s*\(結果\)/, '')].map(label => ({ label: label.replace(/\s/g, ''), key: r.key })))
  .sort((a, b) => b.label.length - a.label.length);
const TEXT_OPS = { '+': '+', '＋': '+', '-': '-', '－': '-', '−': '-', '*': '*', '×': '*', '＊': '*', '/': '/', '÷': '/', '／': '/' };
const TEXT_PARENS = { '(': '(', '（': '(', ')': ')', '）': ')' };

export function parseFormulaText(text) {
  if (/\d\s+[\d.]/.test(String(text ?? ''))) throw new Error('公式裡的兩個數字之間缺少運算符號');
  let rest = String(text ?? '').replace(/[\s\[\]]/g, '').replace(/\(結果\)/g, '');
  const tokens = [];
  while (rest) {
    const ref = TEXT_REFS.find(r => rest.startsWith(r.label));
    const number = !ref && rest.match(/^\d+(\.\d+)?/);
    if (ref) tokens.push({ type: 'ref', key: ref.key });
    else if (number) tokens.push({ type: 'number', value: Number(number[0]) });
    else if (TEXT_OPS[rest[0]]) tokens.push({ type: 'op', op: TEXT_OPS[rest[0]] });
    else if (TEXT_PARENS[rest[0]]) tokens.push({ type: 'paren', value: TEXT_PARENS[rest[0]] });
    else throw new Error(`公式裡有無法辨識的內容「${rest.slice(0, 8)}」，可用：${REF_DEFINITIONS.map(r => r.label).join('、')}、數字與 + - × ÷ ( )`);
    rest = rest.slice(ref ? ref.label.length : number ? number[0].length : 1);
  }
  return tokens;
}

/** 兩支公式一起檢查，回傳錯誤訊息（空字串＝可儲存） */
export function checkPriceFormulas({ housePriceFormula: house, landPriceFormula: land }) {
  for (const [name, formula, own] of [['房屋價款', house, 'housePrice'], ['土地價款', land, 'landPrice']]) {
    const { valid, message } = validateFormula(formula);
    if (!valid) return `${name}公式：${message}`;
    if (usesRef(formula, own)) return `${name}公式不可參照自己`;
  }
  return usesRef(house, 'landPrice') && usesRef(land, 'housePrice') ? '房屋/土地公式互相參照，無法計算' : '';
}

/** 編輯視窗與 AI 預覽卡的試算範例：成交總價 1000 萬（房屋 850＋車位 150） */
export const PRICE_FORMULA_SAMPLE = {
  price_transaction_house: 850,
  '持有車位': [{ '車位成交價': 150 }],
  housePriceRatio: 59,
  landPriceRatio: 41,
};

// ============ 高階 API：計算戶別的房屋/土地價款（萬） ============
// unitData: 戶別資料（含 price_transaction_house / 持有車位 / housePriceRatio / landPriceRatio；成交總價見 transactionTotalOf）
// formulaSettings: { housePriceFormula, landPriceFormula }（無則採預設）
//
// 兩公式可能互相依賴。解法：先在不帶對方結果的情況下計算一次，
// 若某公式依賴對方結果，則先算不依賴的那支，再算另一支。
// 若兩者都相互依賴（循環），回傳 { housePrice: NaN, landPrice: NaN, error: '...' }。
export function computeHouseLandPrices(unitData, formulaSettings, options = {}) {
  const settings = formulaSettings && (formulaSettings.housePriceFormula || formulaSettings.landPriceFormula)
    ? formulaSettings
    : buildDefaultFormulas();

  const house = settings.housePriceFormula || buildDefaultFormulas().housePriceFormula;
  const land  = settings.landPriceFormula  || buildDefaultFormulas().landPriceFormula;

  // 基礎 context
  // 特殊合約（毛胚/配套）：total 改以「配套房屋總價」(price_package_deal) 作為房土比計算基礎
  const total       = isSpecialContractType(unitData?.contractType, options.packageTypes)
    ? (Number(unitData?.price_package_deal) || 0)
    : transactionTotalOf(unitData);
  const parking     = parkingTransactionTotal(unitData);
  const houseRatio  = Number(unitData?.housePriceRatio) || 0;
  const landRatio   = Number(unitData?.landPriceRatio)  || 0;

  const baseCtx = { total, parking, houseRatio, landRatio, housePrice: 0, landPrice: 0 };

  const housDep = usesRef(house, 'landPrice');
  const landDep = usesRef(land, 'housePrice');

  let housePrice = 0;
  let landPrice = 0;

  try {
    if (housDep && landDep) {
      return { housePrice: NaN, landPrice: NaN, error: '房屋/土地公式互相參照，無法計算' };
    } else if (housDep && !landDep) {
      // 先算 land，再算 house
      landPrice  = applyRounding(evaluateRpn(tokensToRpn(land.tokens), baseCtx), land.rounding);
      housePrice = applyRounding(evaluateRpn(tokensToRpn(house.tokens), { ...baseCtx, landPrice }), house.rounding);
    } else if (!housDep && landDep) {
      housePrice = applyRounding(evaluateRpn(tokensToRpn(house.tokens), baseCtx), house.rounding);
      landPrice  = applyRounding(evaluateRpn(tokensToRpn(land.tokens), { ...baseCtx, housePrice }), land.rounding);
    } else {
      housePrice = applyRounding(evaluateRpn(tokensToRpn(house.tokens), baseCtx), house.rounding);
      landPrice  = applyRounding(evaluateRpn(tokensToRpn(land.tokens), baseCtx), land.rounding);
    }
  } catch (e) {
    return { housePrice: NaN, landPrice: NaN, error: e.message };
  }

  return { housePrice, landPrice, error: '' };
}

function usesRef(formula, key) {
  if (!formula || !Array.isArray(formula.tokens)) return false;
  return formula.tokens.some(t => t.type === 'ref' && t.key === key);
}

// ============================================================
// 合約製作資料範本：價款公式擴充（見 docs/合約製作資料範本-spec.md §5）
// 沿用同一套 token 引擎，擴充可用參照（面積變數 + 依序定義的價款項目）。
// 既有房土比呼叫端（REF_DEFINITIONS / computeHouseLandPrices）行為不變。
// ============================================================

// 合約價款公式的基礎參照（房土比 6 個 + 配套 2 個 + 面積 6 個）
export const CONTRACT_BASE_REF_DEFINITIONS = [
  ...REF_DEFINITIONS,
  { key: 'packageDealPrice', label: '配套房屋總價',        group: 'primary', unit: '萬' },
  { key: 'packagePrice',     label: '配套價格',            group: 'primary', unit: '萬' },
  { key: 'houseAreaSqm',     label: '房屋總面積(㎡)',      group: 'area', unit: '㎡' },
  { key: 'houseAreaPing',    label: '房屋總面積(坪)',      group: 'area', unit: '坪' },
  { key: 'mainAreaSqm',      label: '主建物面積(㎡)',      group: 'area', unit: '㎡' },
  { key: 'ancillaryAreaSqm', label: '附屬建物(陽台)面積(㎡)', group: 'area', unit: '㎡' },
  { key: 'commonAreaSqm',    label: '共有部份面積(㎡)',    group: 'area', unit: '㎡' },
  { key: 'landShareSqm',     label: '土地持分面積(㎡)',    group: 'area', unit: '㎡' },
];

// 期款房/土拆分公式的額外參照
export const INSTALLMENT_SPLIT_REF_DEFINITIONS = [
  { key: 'installmentAmount', label: '期款金額(該期)', group: 'primary', unit: '萬' },
];

/**
 * 建立合約價款公式的完整參照定義清單。
 * @param {Array} priceFormulas 合約 config 的 priceFormulas（有序）
 * @param {number} uptoIndex 只納入此 index 之前（不含）的項目為可用參照；-1 或省略 = 全部納入
 * @param {Array} extraRefs 額外參照（如期款拆分的 installmentAmount）
 */
export function buildContractRefDefinitions(priceFormulas = [], uptoIndex = -1, extraRefs = []) {
  const fields = (uptoIndex >= 0 ? priceFormulas.slice(0, uptoIndex) : priceFormulas)
    .filter(f => f && f.key && f.label)
    .map(f => ({ key: f.key, label: f.label, group: 'field', unit: '萬' }));
  return [...CONTRACT_BASE_REF_DEFINITIONS, ...extraRefs, ...fields];
}

export function refDefinitionsToMap(refDefs) {
  return Object.fromEntries((refDefs || []).map(r => [r.key, r]));
}

/**
 * 建立合約價款計算的基礎 context（含房土比計算結果）。
 * @param {object} unitData 戶別資料（英文 key，含 持有車位）
 * @param {object} priceFormulaSettings projects.priceFormulaSettings（房土比公式）
 * @param {object} [options] { packageTypes: string[] } 建案設定的配套合約方式清單（未傳採硬編碼 fallback）
 * @returns {{ context: object, error: string }}
 */
export function buildContractBaseContext(unitData, priceFormulaSettings, options = {}) {
  const { housePrice, landPrice, error } = computeHouseLandPrices(unitData, priceFormulaSettings, options);
  const isPackage = isSpecialContractType(unitData?.contractType, options.packageTypes);
  const transactionTotal = transactionTotalOf(unitData);
  const packageDealPrice = Number(unitData?.price_package_deal) || 0;
  const total = isPackage ? packageDealPrice : transactionTotal;
  const parking = parkingTransactionTotal(unitData);
  const context = {
    total,
    parking,
    // 配套合約：配套價格 = 成交總價 − 配套房屋總價；非配套戶兩者皆 0
    packageDealPrice: isPackage ? packageDealPrice : 0,
    packagePrice: isPackage ? transactionTotal - packageDealPrice : 0,
    houseRatio: Number(unitData?.housePriceRatio) || 0,
    landRatio: Number(unitData?.landPriceRatio) || 0,
    housePrice: Number.isFinite(housePrice) ? housePrice : 0,
    landPrice: Number.isFinite(landPrice) ? landPrice : 0,
    houseAreaSqm: Number(unitData?.area_house_sqm) || 0,
    houseAreaPing: Number(unitData?.area_house_ping) || 0,
    mainAreaSqm: Number(unitData?.area_main_sqm) || 0,
    ancillaryAreaSqm: Number(unitData?.area_ancillary_sqm) || 0,
    commonAreaSqm: Number(unitData?.area_common_sqm) || 0,
    landShareSqm: Number(unitData?.land_share_sqm) || 0,
  };
  return { context, error: error || '' };
}

/**
 * 依序計算合約 config 的價款項目（前面項目結果自動成為後續可用參照）。
 * @param {Array} priceFormulas [{ key, label, tokens, rounding }]
 * @param {object} baseContext buildContractBaseContext 的 context
 * @returns {{ values: object, errors: object }} values[key] = 金額(萬)；errors[key] = 錯誤訊息
 */
export function computeContractPriceFields(priceFormulas = [], baseContext = {}) {
  const ctx = { ...baseContext };
  const values = {};
  const errors = {};
  for (const field of priceFormulas) {
    if (!field || !field.key) continue;
    const v = evaluateFormulaWithContext({ tokens: field.tokens, rounding: field.rounding }, ctx);
    if (Number.isFinite(v)) {
      values[field.key] = v;
      ctx[field.key] = v;
    } else {
      values[field.key] = NaN;
      ctx[field.key] = 0;
      errors[field.key] = '公式無效或參照缺值';
    }
  }
  return { values, errors };
}

/**
 * 計算各期款的房/土拆分。
 * @param {Array} rows 期款列（攤平後）：[{ name, amount }]（amount 單位萬，母項含子項時請傳子項列）
 * @param {object} splitRules { defaultLandTokens, rules: [{ itemName, landTokens }] }
 * @param {object} baseContext 基礎 context（含 landPrice / housePrice / 價款項目結果）
 * @returns {Array} [{ name, amount, landAmount, houseAmount }]
 */
export function computeInstallmentSplit(rows = [], splitRules = {}, baseContext = {}) {
  const defaultTokens = Array.isArray(splitRules?.defaultLandTokens) && splitRules.defaultLandTokens.length
    ? splitRules.defaultLandTokens
    : [{ type: 'number', value: 0 }];
  const rules = Array.isArray(splitRules?.rules) ? splitRules.rules : [];
  return rows.map(row => {
    const rule = rules.find(r => r.itemName === row.name);
    const tokens = rule?.landTokens?.length ? rule.landTokens : defaultTokens;
    const ctx = { ...baseContext, installmentAmount: Number(row.amount) || 0 };
    let landAmount = evaluateFormulaWithContext({ tokens, rounding: rule?.rounding || { mode: 'round', decimals: 1 } }, ctx);
    if (!Number.isFinite(landAmount)) landAmount = 0;
    const houseAmount = (Number(row.amount) || 0) - landAmount;
    return { ...row, landAmount, houseAmount };
  });
}

// 給前端偵錯：一次輸出 context + 結果（除錯時可用）
export function debugCompute(unitData, formulaSettings) {
  const r = computeHouseLandPrices(unitData, formulaSettings);
  const ctx = {
    total: isSpecialContractType(unitData?.contractType)
      ? (Number(unitData?.price_package_deal) || 0)
      : transactionTotalOf(unitData),
    parking: parkingTransactionTotal(unitData),
    houseRatio: Number(unitData?.housePriceRatio) || 0,
    landRatio:  Number(unitData?.landPriceRatio)  || 0,
    isSpecial: isSpecialContractType(unitData?.contractType),
  };
  return { context: ctx, result: r };
}
