// 客戶資料卡（自訂表單）→ 銷控買方欄位
// 欄位對應規則與前端 src/utils/customerCardImport.js 相同，修改時兩邊都要改（functions/tests/customerLineCard.test.cjs 會比對兩邊結果）。
// 自動帶入只處理能確定的格式：文字地址無法可靠拆成縣市／區，留給「客資卡導入」由人確認。

const CARD_KEYWORDS = ['客戶資料卡', '客資卡', '客戶資料', '客戶基本資料'];
const NON_INPUT_TYPES = ['header', 'description', 'divider', 'link'];
const TARGET_RULES = {
  name: { systemKey: 'buyerName', keywords: ['買方姓名', '客戶姓名', '姓名'], exclude: ['代理', '緊急', '介紹', '銷售', '監護'] },
  phone: { systemKey: 'buyerPhone', keywords: ['聯絡電話', '手機', '電話'], exclude: ['代理', '緊急', '介紹', '公司'] },
  idNumber: { systemKey: 'buyerIdNumber', keywords: ['身分證'], exclude: ['代理', '監護'] },
  email: { systemKey: 'buyerEmail', keywords: ['email', 'e-mail', '電子郵件', '電子信箱', '信箱'], exclude: ['代理', '公司'] },
  dateOfBirth: { systemKey: 'buyerDateOfBirth', keywords: ['出生', '生日'], exclude: [] },
  mailingAddress: { systemKey: 'buyerMailingAddress', keywords: ['通訊地址', '聯絡地址', '地址'], exclude: ['戶籍', '公司'], fallbackSystemKey: 'buyerAddress' },
};

const text = v => (v === null || v === undefined ? '' : String(v).trim());
const compact = v => text(v).replace(/\s+/g, '');

function isCustomerDataCardForm(form) {
  if (!form) return false;
  if (typeof form.isCustomerDataCard === 'boolean') return form.isCustomerDataCard;
  return CARD_KEYWORDS.some(kw => text(form.title).includes(kw));
}

function flattenFields(fields) {
  return (fields || []).flatMap(f => [f, ...(f.options || []).flatMap(o => o.subFields || [])]);
}

function matchField(fields, rule) {
  const bySystem = key => fields.find(f => f.type === 'system' && f.systemKey === key);
  const exact = bySystem(rule.systemKey);
  if (exact) return exact;
  for (const kw of rule.keywords) {
    const hit = fields.find(f => !NON_INPUT_TYPES.includes(f.type) && f.type !== 'system'
      && text(f.label).toLowerCase().includes(kw)
      && !rule.exclude.some(ex => text(f.label).includes(ex)));
    if (hit) return hit;
  }
  return rule.fallbackSystemKey ? bySystem(rule.fallbackSystemKey) || null : null;
}

function readValue(submission, field) {
  if (!field) return null;
  const candidates = [submission?.data?.[field.id], submission?.readableSnapshot?.[field.label]];
  return candidates.find(v => v !== undefined && v !== null && v !== '') ?? null;
}

function rocDate(year, month, day) {
  if (!year || !month || !day || year < 1 || year > 200) return null;
  const d = new Date(year + 1911, month - 1, day);
  return d.getMonth() === month - 1 && d.getDate() === day ? { year, month, day } : null;
}

/** 日期 → 民國 { year, month, day }；無法解析回 null */
function parseRocDate(value) {
  if (!value) return null;
  if (typeof value === 'object') {
    return 'year' in value && 'month' in value ? rocDate(Number(value.year), Number(value.month), Number(value.day)) : null;
  }
  const m = text(value).replace(/^民國/, '').match(/^(\d{1,4})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})\s*日?$/);
  if (!m) return null;
  const year = Number(m[1]);
  return rocDate(year >= 1000 ? year - 1911 : year, Number(m[2]), Number(m[3]));
}

function extractBuyer(form, submission) {
  const fields = flattenFields(form?.fields);
  const read = key => readValue(submission, matchField(fields, TARGET_RULES[key]));
  const phone = read('phone');
  const address = read('mailingAddress');
  return {
    name: text(read('name')),
    phone: Array.isArray(phone) ? phone.map(text).filter(Boolean).join(',') : text(phone),
    idNumber: text(read('idNumber')),
    email: text(read('email')),
    dateOfBirth: parseRocDate(read('dateOfBirth')),
    mailingAddress: address && typeof address === 'object' && !Array.isArray(address)
      ? { city: text(address.city), district: text(address.district), detail: text(address.detail) } : null,
  };
}

const digits = v => text(v).replace(/\D/g, '');
const dobKey = v => { const d = parseRocDate(v); return d ? `${d.year}/${d.month}/${d.day}` : ''; };
const addressOf = h => compact(`${h.buyerMailingAddressCity || ''}${h.buyerMailingAddressDistrict || ''}${h.buyerMailingAddressDetail || ''}`).replace(/台/g, '臺');

// incoming／current：比對用的正規化值；updates：空白時要寫入的欄位
const FIELDS = [
  { key: 'name', label: '姓名', incoming: b => compact(b.name), current: h => compact(h.buyerName), updates: b => ({ buyerName: b.name }) },
  { key: 'phone', label: '電話', incoming: b => digits(b.phone), current: h => digits(h.buyerPhone), updates: b => ({ buyerPhone: b.phone }) },
  { key: 'idNumber', label: '身分證字號', incoming: b => compact(b.idNumber).toUpperCase(), current: h => compact(h.buyerIdNumber).toUpperCase(), updates: b => ({ buyerIdNumber: b.idNumber }) },
  { key: 'email', label: 'EMAIL', incoming: b => compact(b.email).toLowerCase(), current: h => compact(h.buyerEmail).toLowerCase(), updates: b => ({ buyerEmail: b.email }) },
  // 銷控的生日可能是舊格式（Timestamp）：無法比對時只要有值就視為已填，不覆蓋也不標示差異
  { key: 'dateOfBirth', label: '出生年月日', incoming: b => dobKey(b.dateOfBirth), current: h => dobKey(h.buyerDateOfBirth) || (h.buyerDateOfBirth ? null : ''), updates: b => ({ buyerDateOfBirth: b.dateOfBirth }) },
  {
    key: 'mailingAddress', label: '通訊地址',
    incoming: b => (b.mailingAddress ? compact(`${b.mailingAddress.city}${b.mailingAddress.district}${b.mailingAddress.detail}`).replace(/台/g, '臺') : ''),
    current: addressOf,
    updates: b => ({ buyerMailingAddressCity: b.mailingAddress.city, buyerMailingAddressDistrict: b.mailingAddress.district, buyerMailingAddressDetail: b.mailingAddress.detail }),
  },
];

/**
 * 比對客資卡與銷控買方資料
 * - 銷控已有買方且姓名不同：可能是配偶或共同買方填的，一律不帶入，只標示差異
 * @returns {{ updates: object, filled: string[], diff: string[], samePerson: boolean }}
 */
function compareBuyer(buyer, household) {
  const h = household || {};
  const name = compact(buyer.name);
  const currentName = compact(h.buyerName);
  const samePerson = !currentName || !name || currentName === name;
  const updates = {};
  const filled = [];
  const diff = [];
  for (const f of FIELDS) {
    const incoming = f.incoming(buyer);
    if (!incoming) continue;
    const current = f.current(h);
    if (current === '') {
      if (!samePerson) continue;
      Object.assign(updates, f.updates(buyer));
      filled.push(f.label);
    } else if (current !== null && current !== incoming) {
      diff.push(f.label);
    }
  }
  return { updates, filled, diff, samePerson };
}

/** 王小明 → 王○明；王明 → 王○；John Smith → J○○ */
function maskName(name) {
  const chars = [...compact(name)];
  if (!chars.length) return '';
  if (/^[\x20-\x7e]+$/.test(chars.join(''))) return `${chars[0]}○○`;
  if (chars.length === 1) return chars[0];
  if (chars.length === 2) return `${chars[0]}○`;
  return `${chars[0]}${'○'.repeat(chars.length - 2)}${chars[chars.length - 1]}`;
}

module.exports = { isCustomerDataCardForm, extractBuyer, compareBuyer, maskName, text, compact };
