// 客戶資料卡 → 銷控買方：後端與前端的欄位對應結果要一致，以及自動帶入的規則
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { isCustomerDataCardForm, extractBuyer, compareBuyer, maskName } = require('../customerLine/card');

const ROOT = path.resolve(__dirname, '../..');

async function loadFrontend() {
  const esbuild = require(require.resolve('esbuild', { paths: [ROOT] }));
  const out = await esbuild.build({
    entryPoints: [path.join(ROOT, 'src/utils/customerCardImport.js')], bundle: true, write: false, format: 'cjs', platform: 'node',
    alias: { '@': path.join(ROOT, 'src') },
  });
  const mod = { exports: {} };
  new Function('module', 'exports', out.outputFiles[0].text)(mod, mod.exports);
  return mod.exports;
}

// 富宇森之樹的欄位
const form = {
  title: '富宇森之樹-客戶資料卡',
  fields: [
    { id: 'u', type: 'system', systemKey: 'unitId', label: '戶別' },
    { id: 'n', type: 'system', systemKey: 'buyerName', label: '買方姓名' },
    { id: 'i', type: 'text', label: '身分證字號' },
    { id: 'd', type: 'date', label: '出生年月日' },
    { id: 'a', type: 'address', label: '通訊地址' },
    { id: 'b', type: 'address', label: '戶籍地址' },
    { id: 'p', type: 'text', label: '連絡電話' },
    { id: 'q', type: 'text', label: '連絡電話(備用)' },
    { id: 'e', type: 'text', label: 'EMAIL' },
    { id: 'x', type: 'text', label: '緊急聯絡人' },
    { id: 'y', type: 'text', label: '緊急聯絡人電話' },
  ],
};
const answer = {
  n: '王小明', i: 'A123456789', d: '1990-01-02', a: { city: '臺中市', district: '北屯區', detail: '文心路1號' }, b: { city: '台北市', district: '', detail: '' },
  p: '0912-345-678', q: '0400', e: 'A@b.com', x: '王大明', y: '0999',
};

test('前後端的欄位對應結果相同', async () => {
  const front = await loadFrontend();
  const cases = [
    [form, { data: answer }],
    [form, { data: {}, readableSnapshot: { 買方姓名: '李四', 連絡電話: '0911', EMAIL: 'x@y.z', 出生年月日: '79/1/1' } }],
    [{ title: '客資卡', fields: [{ id: 'n', type: 'text', label: '代理人姓名' }, { id: 'm', type: 'text', label: '客戶姓名' }, { id: 'p', type: 'text', label: '公司電話' }, { id: 'h', type: 'text', label: '手機' }] },
      { data: { n: '代理', m: '陳五', p: '04', h: '0988' } }],
    [{ title: 'x', fields: [{ id: 'r', type: 'radio', label: '其他', options: [{ value: 'v', subFields: [{ id: 's', type: 'text', label: '電子信箱' }] }] }, { id: 'd', type: 'text', label: '生日' }] },
      { data: { s: 'sub@x.y', d: '民國79年2月30日' } }],
  ];
  for (const [f, sub] of cases) {
    const a = front.extractBuyerFromSubmission(f, sub);
    delete a.unparsed;
    assert.deepEqual(extractBuyer(f, sub), a);
    assert.equal(isCustomerDataCardForm(f), front.isCustomerDataCardForm(f));
  }
  assert.equal(isCustomerDataCardForm({ title: '客戶資料卡', isCustomerDataCard: false }), false);
});

test('銷控全部空白：全部帶入', () => {
  const r = compareBuyer(extractBuyer(form, { data: answer }), { buyerName: null, buyerPhone: '' });
  assert.deepEqual(r.updates, {
    buyerName: '王小明', buyerPhone: '0912-345-678', buyerIdNumber: 'A123456789', buyerEmail: 'A@b.com', buyerDateOfBirth: { year: 79, month: 1, day: 2 },
    buyerMailingAddressCity: '臺中市', buyerMailingAddressDistrict: '北屯區', buyerMailingAddressDetail: '文心路1號',
  });
  assert.deepEqual(r.diff, []);
});

test('同一人：只補空白，不同的只標示；寫法不同但內容相同不算差異', () => {
  const r = compareBuyer(extractBuyer(form, { data: answer }), {
    buyerName: '王 小明', buyerPhone: '0912345678', buyerIdNumber: 'B1', buyerMailingAddressCity: '台中市', buyerMailingAddressDistrict: '北屯區', buyerMailingAddressDetail: '文心路1號',
  });
  assert.deepEqual(r.filled, ['EMAIL', '出生年月日']);
  assert.deepEqual(r.diff, ['身分證字號']);
});

test('姓名不同（配偶填寫）：完全不帶入，避免兩人的資料混在一起', () => {
  const r = compareBuyer(extractBuyer(form, { data: answer }), { buyerName: '林美麗' });
  assert.deepEqual(r.updates, {});
  assert.deepEqual(r.diff, ['姓名']);
  assert.equal(r.samePerson, false);
});

test('銷控生日是舊的時間格式：不覆蓋也不標示差異', () => {
  const r = compareBuyer(extractBuyer(form, { data: answer }), { buyerName: '王小明', buyerDateOfBirth: { toDate: () => new Date() } });
  assert.ok(!r.filled.includes('出生年月日') && !r.diff.includes('出生年月日'));
});

test('姓名遮罩', () => {
  assert.deepEqual(['王小明', '王明', '歐陽小明', '王', 'John Smith', ''].map(maskName), ['王○明', '王○', '歐○○明', '王', 'J○○', '']);
});
