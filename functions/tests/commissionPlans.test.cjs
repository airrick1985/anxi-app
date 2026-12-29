const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const calc = require('../utils/commissionCalculation');
const { DEFAULT_PLANS, computePlanFinance, defaultManualFloor, planIdOf, planDocumentId, commissionLedgerId } = require('../utils/commissionPlans');

const projectId = 'fuyu1750';
const unitId = 'C-15';
// 3849 = 房屋 3649 + 車位 200；3750 已含車位，配套為 99。
const unit = { projectId, unitId, contractType: '毛胚合約', price_transaction_house: 3649, price_package_deal: 3750, price_floor_house_total: 3400, buyerName: '測試買方' };
const parking = { projectId, buyerUnitId: unitId, status_backend: '簽約', spotId: 'P1', price_transaction: 200, price_floor: 180 };

test('房屋只取代房屋底價；配套排除車位，價格不重複計入', () => {
  const house = computePlanFinance(unit, [parking], DEFAULT_PLANS[0], { manualFloor: 3300 });
  assert.deepEqual(house.errors, []);
  assert.equal(house.houseDeal, 3550);
  assert.equal(house.dealTotal, 3750);
  assert.equal(house.houseFloor, 3300);
  assert.equal(house.parkFloor, 180);
  assert.equal(house.totalFloor, 3480);
  const pkg = computePlanFinance(unit, [parking], DEFAULT_PLANS[1], { manualFloor: 80 });
  assert.deepEqual(pkg.errors, []);
  assert.equal(pkg.dealTotal, 99);
  assert.equal(pkg.totalFloor, 80);
  assert.equal(pkg.parkFloor, 0);
  assert.equal(pkg.parkDeal, 0);
  assert.equal(pkg.parkingSpots, '');
  assert.equal(calc.calcClaim(house, { commPct: 2.2 }).realClaim, 765600);
  assert.equal(calc.calcClaim(pkg, { commPct: 3 }).realClaim, 24000);
});

test('請佣／獎金基準法：墊低、墊高、一律成交價、一律底價；介紹費 B 先扣再比或比完再扣', () => {
  // dealTotal 3750、totalFloor 3480、介紹費 B 100 萬（feeWan=100）
  const house = computePlanFinance(unit, [parking], DEFAULT_PLANS[0], { manualFloor: 3300 });
  const run = (extra) => calc.calcClaim(house, { commPct: 2, partyBFee: 1000000, ...extra });
  assert.equal(run({}).baseWan, 3480);                                               // 預設墊低法＝min(3650, 3480)
  assert.equal(run({ claimBasisMethod: 'higher' }).baseWan, 3650);                   // max(3650, 3480)
  assert.equal(run({ claimBasisMethod: 'deal' }).baseWan, 3650);                     // 成交價扣 B
  assert.equal(run({ claimBasisMethod: 'floor' }).baseWan, 3480);                    // 底價不扣 B
  assert.equal(run({ claimBasisMethod: 'higher', partyBFeeTiming: 'after' }).baseWan, 3650);   // max(3750,3480)−100
  assert.equal(run({ claimBasisMethod: 'lower', partyBFeeTiming: 'after' }).baseWan, 3380);    // min(3750,3480)−100
  assert.equal(run({ claimBasisMethod: 'floor', partyBFeeTiming: 'after' }).baseWan, 3480);
  assert.equal(run({ claimBasisMethod: 'higher' }).realClaim, 730000);
  // 獎金基準：折數與折數後總價皆以基準價計
  const deal = run({ partyAFee: 75000 });                       // base = 3750×2%×10000 = 750000 → 折數 0.9
  assert.equal(deal.bonusBasisWan, 3750);
  assert.equal(deal.discount, 0.9);
  assert.equal(deal.dealAfter, 3375);
  const floor = run({ partyAFee: 69600, bonusBasisMethod: 'floor' });   // base = 3480×2%×10000 = 696000 → 折數 0.9
  assert.equal(floor.bonusBasisWan, 3480);
  assert.equal(floor.discount, 0.9);
  assert.equal(floor.dealAfter, 3132);
  assert.equal(run({ bonusBasisMethod: 'higher' }).bonusBasisWan, 3750);
  assert.equal(run({ bonusBasisMethod: 'lower' }).bonusBasisWan, 3480);
  // 無效值回到預設
  assert.equal(run({ claimBasisMethod: 'x', bonusBasisMethod: 'y', partyBFeeTiming: 'z' }).claimBasisMethod, 'lower');
  assert.equal(calc.basisMethodOf('deal'), 'deal');
  assert.equal(calc.basisMethodOf('nope'), '');
  assert.equal(calc.feeTimingOf('after'), 'after');
});

test('房屋底價預設為配套房屋總價減車位底價；其他來源不預設', () => {
  assert.equal(defaultManualFloor(unit, 180, 'splitHouse'), 3570);
  assert.equal(defaultManualFloor(unit, 0, 'splitHouse'), 3750);
  assert.equal(defaultManualFloor(unit, 4000, 'splitHouse'), 0);
  assert.equal(defaultManualFloor({ ...unit, price_package_deal: null }, 180, 'splitHouse'), null);
  assert.equal(defaultManualFloor(unit, 180, 'package'), null);
  assert.equal(defaultManualFloor(unit, 180, 'transaction'), null);
  assert.equal(computePlanFinance(unit, [parking], DEFAULT_PLANS[0], { manualFloor: defaultManualFloor(unit, 180, 'splitHouse') }).totalFloor, 3750);
});

test('一般合約維持既有金額；非一般合約可手動選用原成交價', () => {
  for (const sample of [{ ...unit, contractType: '一般合約' }, unit]) {
    const f = computePlanFinance(sample, [parking], DEFAULT_PLANS[0], { priceSource: 'transaction' });
    assert.equal(f.dealTotal, 3849);
    assert.equal(f.totalFloor, 3580);
    assert.equal(f.manualFloorRequired, false);
    assert.deepEqual(f.errors, []);
  }
});

test('手填底價必填且有限非負；不完整拆價和偽造來源會被拒絕', () => {
  for (const manualFloor of [null, undefined, '', '  ', -1, NaN, Infinity, 'abc']) {
    assert.ok(computePlanFinance(unit, [parking], DEFAULT_PLANS[1], { manualFloor }).errors.length);
  }
  assert.deepEqual(computePlanFinance(unit, [parking], DEFAULT_PLANS[1], { manualFloor: 0 }).errors, []);
  for (const price_package_deal of [null, 0, 5000]) {
    assert.ok(computePlanFinance({ ...unit, price_package_deal }, [parking], DEFAULT_PLANS[1], { manualFloor: 80 }).errors.length);
  }
  assert.ok(computePlanFinance(unit, [parking], DEFAULT_PLANS[1], { priceSource: 'transaction' }).errors.length);
  assert.ok(computePlanFinance({ ...unit, contractType: '一般合約' }, [parking], DEFAULT_PLANS[1], { manualFloor: 80 }).errors.length);
});

test('無方案歷史資料及舊 ledger ID 仍屬一般；前後端方案計算原始碼一致', () => {
  assert.equal(planIdOf({}), 'general');
  assert.equal(commissionLedgerId(projectId, unitId, 'general'), 'fuyu1750_C-15');
  assert.notEqual(commissionLedgerId(projectId, unitId, 'general'), commissionLedgerId(projectId, unitId, 'package'));
  const body = file => fs.readFileSync(file, 'utf8').split('// 無方案欄位')[1].split(/\n(?:export|module.exports)/)[0];
  assert.equal(body(path.join(__dirname, '../utils/commissionPlans.js')), body(path.join(__dirname, '../../src/utils/commissionPlans.js')));
});

// In-memory Firestore double: run real callable handlers and calculations without writing production data.
function harness() {
  const rows = new Map();
  let auto = 0;
  const DELETE = Symbol('delete');
  const check = obj => {
    if (obj && typeof obj === 'object') for (const value of Object.values(obj)) { assert.notEqual(value, undefined, 'Firestore rejects undefined values'); check(value); }
  };
  const apply = (ref, data, merge) => {
    check(data);
    const next = merge ? { ...rows.get(ref.path), ...data } : { ...data };
    for (const key of Object.keys(next)) if (next[key] === DELETE) delete next[key];
    rows.set(ref.path, next);
  };
  const ref = p => ({ path: p, id: p.split('/').pop(), get: async () => snap(p) });
  const snap = p => ({ id: p.split('/').pop(), ref: ref(p), exists: rows.has(p), data: () => structuredClone(rows.get(p)) });
  const query = (collection, filters = []) => ({
    doc: id => ref(`${collection}/${id}`),
    where: (key, op, value) => query(collection, [...filters, [key, op, value]]),
    get: async () => {
      const docs = [...rows.keys()].filter(p => p.startsWith(`${collection}/`)).filter(p => filters.every(([key, op, value]) => op === 'array-contains' ? rows.get(p)[key]?.includes(value) : rows.get(p)[key] === value)).map(snap);
      return { docs, size: docs.length, empty: !docs.length };
    },
    add: async data => { const r = ref(`${collection}/auto${auto++}`); apply(r, data, false); return r; },
  });
  const batch = () => {
    const pending = [];
    return {
      get: r => r.get(),
      set: (r, d, o) => pending.push(() => apply(r, d, o?.merge)),
      update: (r, d) => pending.push(() => apply(r, d, true)),
      delete: r => pending.push(() => rows.delete(r.path)),
      commit: async () => pending.forEach(fn => fn()),
    };
  };
  const db = { collection: name => query(name), batch, getAll: (...refs) => Promise.all(refs.map(r => r.get())), runTransaction: async fn => { const tx = batch(); const result = await fn(tx); await tx.commit(); return result; } };
  class HttpsError extends Error { constructor(code, message) { super(message); this.code = code; } }
  const filename = path.join(__dirname, '../commissionClaims.js');
  const realRequire = createRequire(filename);
  const exports = {};
  const requireMock = id => {
    if (id === 'firebase-functions/v2/https') return { onCall: (_, handler) => handler, HttpsError };
    // onCall 改由帳號停用守衛提供（utils/accountGuard），測試直接取 handler
    if (id === './utils/accountGuard') return { onCall: (_, handler) => handler };
    if (id === '@google-cloud/firestore') return { Firestore: function () { return db; }, FieldValue: { serverTimestamp: () => ({ seconds: 1000 + auto++ }), delete: () => DELETE } };
    if (id === 'date-fns-tz') return { formatInTimeZone: () => '20260919000000' };
    if (id === 'nodemailer') return {};
    return realRequire(id);
  };
  vm.runInNewContext(fs.readFileSync(filename, 'utf8'), { require: requireMock, exports, console, Date, Math, Set, Map }, { filename });
  rows.set(`salesHouseholds/${projectId}_${unitId}`, unit);
  rows.set('salesParkings/P1', parking);
  rows.set('users/admin', { roles: ['系統管理員'] });
  rows.set(`commissionSettings/${planDocumentId(projectId, 'package')}`, { defaultCommissionPct: 3 });
  const entry = { unitId, period: 1, ratioPct: 100, manualFloor: 80, categories: { indiv: { ratePct: 1, allocations: [{ personKey: 'p1', name: '業務', sharePct: 100, mode: 'percent' }] } }, personProfiles: { p1: { name: '業務', role: '銷售', keepPct: 0, taxPct: 0, nhiPct: 0 } } };
  const call = async (name, data) => structuredClone(await exports[name]({ data: { projectId, operatorKey: 'admin', createdBy: '測試', ...data } }));
  const submit = (planId, overrides = {}) => call('submitCommissionEntries', { planId, entries: [{ ...entry, ...overrides }] });
  const ledger = planId => rows.get(`commissionUnitLedgers/${commissionLedgerId(projectId, unitId, planId)}`)?.claimedRatioPct;
  return { rows, call, submit, ledger, entry };
}

test('同戶一般、配套、自訂各請100%；各自佣金設定、紀錄及獎金，超額被拒絕', async () => {
  const h = harness();
  h.rows.set(`commissionPlans/${planDocumentId(projectId, 'decor')}`, { projectId, planId: 'decor', name: '裝修請佣', priceBasis: 'package' });
  // 內建方案改名只覆寫名稱，價格來源不受定義文件影響。
  h.rows.set(`commissionPlans/${planDocumentId(projectId, 'general')}`, { projectId, planId: 'general', name: '一般請佣（房屋）', priceBasis: 'package' });
  const house = await h.submit('general', { manualFloor: 3300, note: '  毛胚合約  ' });
  const pkg = await h.submit('package');
  await h.submit('decor');
  assert.equal(h.ledger('general'), 100);
  assert.equal(h.ledger('package'), 100);
  assert.equal(h.ledger('decor'), 100);
  const hr = h.rows.get(`commissionRecords/${house.results[0].recordId}`);
  const pr = h.rows.get(`commissionRecords/${pkg.results[0].recordId}`);
  assert.equal(hr.snapshot.dealTotal, 3750);
  assert.equal(hr.planName, '一般請佣（房屋）');
  assert.equal(hr.note, '毛胚合約');
  assert.equal(pr.note, '');
  assert.equal(hr.snapshot.priceBasis, 'house');
  assert.equal(pr.snapshot.dealTotal, 99);
  assert.equal(hr.commPct, 2.2);
  assert.equal(pr.commPct, 3);
  const bonuses = [...h.rows.entries()].filter(([k]) => k.startsWith('bonusRecords/')).map(([, v]) => v);
  assert.equal(bonuses.length, 3);
  assert.equal(bonuses.find(b => b.planId === 'general').subtotal, 375000);
  assert.equal(bonuses.find(b => b.planId === 'package').subtotal, 9900);
  await assert.rejects(h.submit('package', { ratioPct: 1 }), /超過 100%/);
  await assert.rejects(h.submit('missing'), /找不到.*方案/);
  await assert.rejects(h.submit('../bad'), /識別不正確/);
});

test('底價更新不改寫前期快照；後端拒絕未填底價', async () => {
  const h = harness();
  await assert.rejects(h.submit('package', { manualFloor: null }), /配套底價/);
  const first = await h.submit('package', { ratioPct: 50, manualFloor: 80 });
  await h.submit('package', { ratioPct: 50, manualFloor: 85, period: 2 });
  assert.equal(h.rows.get(`commissionRecords/${first.results[0].recordId}`).snapshot.manualFloor, 80);
  assert.equal(h.ledger('package'), 100);
});

test('退佣及作廢退佣只回溯本方案；跨方案來源被拒絕', async () => {
  const h = harness();
  const general = await h.submit('general', { manualFloor: 3300 });
  const pkg = await h.submit('package');
  const refund = { unitId, period: 2, sourceRecordIds: [pkg.results[0].recordId], includeKeep: true, refundBonus: true };
  await assert.rejects(h.call('submitCommissionEntries', { planId: 'general', refunds: [refund] }), /不屬於/);
  const result = await h.call('submitCommissionEntries', { planId: 'package', refunds: [refund] });
  assert.equal(h.ledger('package'), 0);
  assert.equal(h.ledger('general'), 100);
  const packageBonus = [...h.rows.entries()].filter(([k,v]) => k.startsWith('bonusRecords/') && v.planId === 'package').map(([,v]) => v);
  assert.equal(packageBonus.reduce((n,b) => n + b.subtotal, 0), 0);
  await h.call('voidCommissionRecord', { planId: 'package', recordId: result.results[0].recordId });
  assert.equal(h.ledger('package'), 100);
  await assert.rejects(h.call('voidCommissionRecord', { planId: 'package', recordId: general.results[0].recordId }), /不屬於/);
});

test('退佣拉回編輯：覆寫原退佣，增減來源與比例同步已請額度與已退佣標記', async () => {
  const h = harness();
  const [id1, id2] = [(await h.submit('package', { ratioPct: 40 })).results[0].recordId, (await h.submit('package', { ratioPct: 60, period: 2 })).results[0].recordId];
  const send = (refunds, submissionType = 'claim') => h.call('submitCommissionEntries', { planId: 'package', submissionType, refunds });
  const refundId = (await send([{ unitId, period: 3, requestDate: '2026/10/01', sourceRecordIds: [id1], reason: '買方解約' }])).results[0].recordId;
  assert.equal(h.ledger('package'), 60);
  const createdAt = h.rows.get(`commissionRecords/${refundId}`).createdAt;

  // 加入第 2 期並部分退回 80%：原紀錄編號不變、不留作廢列
  const res = await send([{ unitId, period: 4, requestDate: '2026/10/20', sourceRecordIds: [id1, id2], refundRatioPct: 80, note: '改', replaceRecordId: refundId }]);
  assert.equal(res.results[0].recordId, refundId);
  assert.equal(res.results[0].replaced, true);
  const doc = h.rows.get(`commissionRecords/${refundId}`);
  assert.equal(doc.status, 'active');
  assert.equal(doc.period, 4);
  assert.equal(doc.ratioPct, -80);
  assert.deepEqual([...doc.sourceRecordIds], [id1, id2]);
  assert.equal(doc.createdAt.seconds, createdAt.seconds);
  assert.equal(doc.editedBy, '測試');
  assert.equal(h.ledger('package'), 20);
  assert.equal(h.rows.get(`commissionRecords/${id2}`).refundedBy, refundId);
  assert.equal(h.rows.get(`commissionRecords/${id2}`).refundPeriod, 4);
  assert.equal([...h.rows.keys()].filter(k => k.startsWith('commissionRecords/') && h.rows.get(k).type === 'refund').length, 1);

  // 只留第 2 期：第 1 期移除已退佣標記、比例加回
  await send([{ unitId, period: 4, sourceRecordIds: [id2], replaceRecordId: refundId }]);
  assert.equal(h.rows.get(`commissionRecords/${id1}`).refundedBy, undefined);
  assert.equal(h.ledger('package'), 40);
  const audits = [...h.rows.entries()].filter(([k, v]) => k.startsWith('commissionAuditLogs/') && v.action === 'refundRewrite').map(([, v]) => v);
  assert.equal(audits.length, 2);
  assert.ok(audits[0].changes.some(c => c.field === 'ratioPct' && c.before === -40 && c.after === -80));

  // 來源已被其他退佣退回、同一來源重複、退獎金、含追回獎金明細者皆不可覆寫
  await send([{ unitId, period: 5, sourceRecordIds: [id1] }]);
  await assert.rejects(send([{ unitId, period: 4, sourceRecordIds: [id1, id2], replaceRecordId: refundId }]), /已退佣/);
  await assert.rejects(send([{ unitId, period: 4, sourceRecordIds: [id2], replaceRecordId: refundId }, { unitId, period: 4, sourceRecordIds: [id2] }]), /重複退回/);
  await assert.rejects(send([{ unitId, period: 4, sourceRecordIds: [id2], replaceRecordId: refundId }], 'bonus'), /只有請佣/);
  assert.equal(h.ledger('package'), 0);

  // 作廢覆寫後的退佣：來源恢復、已請比例加回
  await h.call('voidCommissionRecord', { planId: 'package', recordId: refundId });
  assert.equal(h.rows.get(`commissionRecords/${id2}`).refundedBy, undefined);
  assert.equal(h.ledger('package'), 60);
});

test('含追回獎金明細的舊退佣不可拉回覆寫', async () => {
  const h = harness();
  const sourceId = (await h.submit('package')).results[0].recordId;
  const refundId = (await h.call('submitCommissionEntries', { planId: 'package', refunds: [{ unitId, period: 2, sourceRecordIds: [sourceId], refundBonus: true }] })).results[0].recordId;
  await assert.rejects(h.call('submitCommissionEntries', { planId: 'package', submissionType: 'claim', refunds: [{ unitId, period: 2, sourceRecordIds: [sourceId], replaceRecordId: refundId }] }), /追回獎金/);
});

test('退獎金：只追回獎金明細、標記 bonusRefundedBy 與退佣獨立；作廢退獎金還原', async () => {
  const h = harness();
  const bonus = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', entries: [h.entry] });
  const sourceId = bonus.results[0].recordId;
  const refund = { unitId, period: 2, sourceRecordIds: [sourceId], includeKeep: false, refundBonus: false };
  // 請佣模式找不到獎金紀錄；獎金模式可退
  await assert.rejects(h.call('submitCommissionEntries', { planId: 'package', submissionType: 'claim', refunds: [refund] }), /找不到/);
  const result = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', refunds: [refund] });
  const refundId = result.results[0].recordId;
  const source = h.rows.get(`bonusEntries/${sourceId}`);
  assert.equal(source.bonusRefundedBy, refundId);
  assert.equal(source.refundedBy, undefined);
  const refundDoc = h.rows.get(`bonusEntries/${refundId}`);
  assert.equal(refundDoc.type, 'refund');
  assert.equal(refundDoc.ratioPct, -100);
  assert.equal(refundDoc.refundBonus, true);
  const rows = [...h.rows.entries()].filter(([k, v]) => k.startsWith('bonusRecords/') && v.planId === 'package').map(([, v]) => v);
  assert.equal(rows.length, 2);
  assert.equal(rows.reduce((n, b) => n + b.subtotal, 0), 0);
  assert.equal(rows.find(b => b.type === 'refund').commissionRecordId, refundId);
  // 已退獎金不可重複退、不可拉回；比例已回溯可再送獎金
  await assert.rejects(h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', refunds: [refund] }), /已退獎金/);
  await assert.rejects(h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', entries: [{ ...h.entry, replaceRecordId: sourceId }] }), /已退獎金/);
  const again = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', entries: [{ ...h.entry, period: 3 }] });
  assert.ok(again.ok);
  // 已重新送獎金時作廢退獎金會超過 100%；作廢新獎金後可作廢退獎金並還原標記
  await assert.rejects(h.call('voidCommissionRecord', { planId: 'package', recordId: refundId, submissionType: 'bonus' }), /超過 100%/);
  await h.call('voidCommissionRecord', { planId: 'package', recordId: again.results[0].recordId, submissionType: 'bonus' });
  await h.call('voidCommissionRecord', { planId: 'package', recordId: refundId, submissionType: 'bonus' });
  assert.equal(h.rows.get(`bonusEntries/${sourceId}`).bonusRefundedBy, undefined);
  assert.equal(h.rows.get(`bonusEntries/${refundId}`).status, 'voided');
  assert.equal(rows.length, 2);
  await assert.rejects(h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', entries: [{ ...h.entry, period: 4 }] }), /超過 100%/);
});

test('獎金整期作廢與清除：只作用於獨立獎金紀錄，退獎金來源標記還原，不動請佣', async () => {
  const h = harness();
  const claim = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'claim', entries: [h.entry] });
  const bonus = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', entries: [{ ...h.entry, period: 2 }] });
  const sourceId = bonus.results[0].recordId;
  await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', refunds: [{ unitId, period: 3, sourceRecordIds: [sourceId] }] });
  assert.equal(h.rows.get(`bonusEntries/${sourceId}`).bonusRefundedBy !== undefined, true);
  // 第 2 期原獎金已於第 3 期退獎金 → 先擋
  await assert.rejects(h.call('voidCommissionPeriod', { planId: 'package', period: 2, voidReason: '測試', submissionType: 'bonus' }), /退獎金/);
  // 作廢第 3 期（退獎金）→ 原獎金標記還原
  const r3 = await h.call('voidCommissionPeriod', { planId: 'package', period: 3, voidReason: '測試', submissionType: 'bonus' });
  assert.equal(r3.records, 1);
  assert.equal(h.rows.get(`bonusEntries/${sourceId}`).bonusRefundedBy, undefined);
  const r2 = await h.call('voidCommissionPeriod', { planId: 'package', period: 2, voidReason: '測試', submissionType: 'bonus' });
  assert.equal(r2.records, 1);
  assert.equal(r2.bonuses, 1);
  assert.equal(h.rows.get(`bonusEntries/${sourceId}`).status, 'voided');
  assert.equal(h.rows.get(`commissionRecords/${claim.results[0].recordId}`).status, 'active');
  assert.equal(h.ledger('package'), 100);
  // 沒有獨立獎金的期別不可作廢；清除只刪獎金紀錄
  await assert.rejects(h.call('voidCommissionPeriod', { planId: 'package', period: 1, voidReason: '測試', submissionType: 'bonus' }), /沒有有效的獎金/);
  const purge = await h.call('purgeVoidedCommissionPeriod', { planId: 'package', period: 2, submissionType: 'bonus' });
  assert.equal(purge.records, 1);
  assert.equal(h.rows.has(`bonusEntries/${sourceId}`), false);
  assert.equal(h.rows.has(`commissionRecords/${claim.results[0].recordId}`), true);
  const bonusAgain = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', entries: [{ ...h.entry, period: 4 }] });
  assert.ok(bonusAgain.ok);
});

test('整期作廢、清除及保留款檢查只作用於該方案；舊紀錄仍算一般', async () => {
  const h = harness();
  const general = await h.submit('general', { manualFloor: 3300 });
  const pkg = await h.submit('package');
  // Simulate legacy untagged records and ledgers.
  for (const [key, row] of h.rows) if (row.planId === 'general') { delete row.planId; h.rows.set(key, row); }
  h.rows.set('retentionPayouts/legacy', { projectId, periods: [1], amount: 1 });
  await h.call('voidCommissionPeriod', { planId: 'package', period: 1, voidReason: '測試' });
  assert.equal(h.ledger('package'), 0);
  assert.equal(h.ledger('general'), 100);
  assert.equal(h.rows.get(`commissionRecords/${general.results[0].recordId}`).status, 'active');
  // 請佣作廢不連動獎金明細：附帶獎金仍有效，請佣清除保留被引用的紀錄；獎金側整期作廢後才可清除
  const pkgBonusKey = [...h.rows.keys()].find(k => k.startsWith('bonusRecords/') && h.rows.get(k).planId === 'package');
  assert.equal(h.rows.get(pkgBonusKey).status, 'active');
  await h.call('purgeVoidedCommissionPeriod', { planId: 'package', period: 1 });
  assert.equal(h.rows.has(`commissionRecords/${pkg.results[0].recordId}`), true);
  const bv = await h.call('voidCommissionPeriod', { planId: 'package', period: 1, voidReason: '測試', submissionType: 'bonus' });
  assert.equal(bv.records, 0);
  assert.equal(bv.bonuses, 1);
  assert.equal(h.rows.get(pkgBonusKey).status, 'voided');
  await h.call('purgeVoidedCommissionPeriod', { planId: 'package', period: 1 });
  assert.equal(h.rows.has(`commissionRecords/${pkg.results[0].recordId}`), false);
  await assert.rejects(h.call('voidCommissionPeriod', { period: 1, voidReason: '測試' }), /保留款/);
  h.rows.delete('retentionPayouts/legacy');
  await h.call('voidCommissionPeriod', { period: 1, voidReason: '測試' });
  assert.equal(h.ledger('general'), 0);
});

test('歷史匯入同一期別不跨方案衝突；撤銷只刪本方案批次', async () => {
  const h = harness();
  await h.submit('general', { manualFloor: 3300 });
  const data = { planId: 'package', claims: [{ unitId, period: 1, ratioPct: 100 }], bonuses: [] };
  const result = await h.call('importCommissionHistory', data);
  assert.equal(h.ledger('package'), 100);
  assert.equal(h.ledger('general'), 100);
  await assert.rejects(h.call('undoCommissionImport', { planId: 'general', importBatchId: result.importBatchId }), /找不到/);
  await h.call('undoCommissionImport', { planId: 'package', importBatchId: result.importBatchId });
  assert.equal(h.ledger('package'), 0);
  assert.equal(h.ledger('general'), 100);
});

test('方案 CRUD：新增、更新、刪除與已刪方案阻擋，保留設定及版型', async () => {
  const h = harness();
  const planId = 'renovation';
  await h.call('manageCommissionPlan', { operation: 'create', planId, name: '裝修', priceBasis: 'package' });
  await h.call('manageCommissionPlan', { operation: 'update', planId, name: '裝修改名', priceBasis: 'house' });
  const ref = `commissionPlans/${planDocumentId(projectId, planId)}`;
  assert.equal(h.rows.get(ref).name, '裝修改名');
  assert.equal(h.rows.get(ref).priceBasis, 'house');
  const settingsRef = `commissionSettings/${planDocumentId(projectId, planId)}`;
  h.rows.set(settingsRef, { defaultCommissionPct: 3 });
  await h.call('manageCommissionPlan', { operation: 'delete', planId });
  assert.ok(h.rows.get(ref).deletedAt);
  assert.equal(h.rows.get(settingsRef).defaultCommissionPct, 3);
  await assert.rejects(h.submit(planId), /已刪除/);
  await assert.rejects(h.call('manageCommissionPlan', { operation: 'update', planId, name: '復活', priceBasis: 'house' }), /已刪除/);
});

test('內建方案僅可改名；使用過的自訂方案禁止改價格來源或刪除', async () => {
  const h = harness();
  await h.call('manageCommissionPlan', { operation: 'update', planId: 'general', name: '房屋請佣', priceBasis: 'house' });
  await assert.rejects(h.call('manageCommissionPlan', { operation: 'delete', planId: 'general' }), /內建/);
  await assert.rejects(h.call('manageCommissionPlan', { operation: 'update', planId: 'package', name: '配套請佣', priceBasis: 'house' }), /內建/);
  await h.call('manageCommissionPlan', { operation: 'create', planId: 'renovation', name: '裝修', priceBasis: 'package' });
  const result = await h.submit('renovation');
  await h.call('manageCommissionPlan', { operation: 'update', planId: 'renovation', name: '裝修改名', priceBasis: 'package' });
  assert.equal(h.rows.get(`commissionRecords/${result.results[0].recordId}`).planName, '裝修');
  await assert.rejects(h.call('manageCommissionPlan', { operation: 'delete', planId: 'renovation' }), /已有請佣/);
  await assert.rejects(h.call('manageCommissionPlan', { operation: 'update', planId: 'renovation', name: '裝修改名', priceBasis: 'house' }), /已有請佣/);
});

test('方案管理檢查名稱、權限，並保護未標記 used 的歷史紀錄', async () => {
  const h = harness();
  await assert.rejects(h.call('manageCommissionPlan', { operation: 'create', planId: 'bad', name: '', priceBasis: 'house' }), /方案名稱/);
  await assert.rejects(h.call('manageCommissionPlan', { operation: 'create', planId: 'bad', name: '一般請佣', priceBasis: 'house' }), /同名/);
  await assert.rejects(h.call('manageCommissionPlan', { operation: 'create', planId: 'bad', name: '新方案', priceBasis: 'house', operatorKey: '' }), /操作者/);
  h.rows.set(`commissionPlans/${planDocumentId(projectId, 'legacy')}`, { projectId, planId: 'legacy', name: '舊裝修', priceBasis: 'package' });
  h.rows.set('bonusRecords/old', { projectId, planId: 'legacy', status: 'voided' });
  await assert.rejects(h.call('manageCommissionPlan', { operation: 'delete', planId: 'legacy' }), /已有請佣/);
});

test('一般及配套可重複改名：隔離建案、保留全部歷史帳務並繼續原方案請佣', async () => {
  const h = harness();
  for (const planId of ['general', 'package']) {
    await h.submit(planId, { ratioPct: 40 });
    const otherProjectRef = `commissionPlans/${planDocumentId('other-project', planId)}`;
    h.rows.set(otherProjectRef, { projectId: 'other-project', planId, name: '其他建案名稱', priceBasis: planId === 'general' ? 'house' : 'package' });
    const protectedRows = [...h.rows].filter(([key]) => /^(commissionRecords|bonusRecords|commissionUnitLedgers|commissionSettings|commissionExportConfigs|retentionPayouts)\//.test(key));
    const before = JSON.stringify(protectedRows);
    for (const name of ['首次改名', '再次改名']) {
      await h.call('manageCommissionPlan', { operation: 'update', planId, name: `${planId}-${name}`, priceBasis: planId === 'general' ? 'house' : 'package' });
      assert.equal(h.rows.get(`commissionPlans/${planDocumentId(projectId, planId)}`).name, `${planId}-${name}`);
      assert.equal(h.rows.get(otherProjectRef).name, '其他建案名稱');
      assert.equal(JSON.stringify(protectedRows.map(([key]) => [key, h.rows.get(key)])), before);
      assert.equal(h.ledger(planId), 40);
    }
    const next = await h.submit(planId, { period: 2, ratioPct: 60 });
    const record = h.rows.get(`commissionRecords/${next.results[0].recordId}`);
    assert.equal(record.planId, planId);
    assert.equal(record.planName, `${planId}-再次改名`);
    assert.equal(h.ledger(planId), 100);
    await assert.rejects(h.submit(planId, { period: 3, ratioPct: 1 }), /100/);
  }
});

test('同批請佣各戶採用個別佣金比例，未指定者沿用方案預設，且不改寫設定', async () => {
  const h = harness();
  const settingsPath = `commissionSettings/${planDocumentId(projectId, 'package')}`;
  const before = JSON.stringify(h.rows.get(settingsPath));
  for (const id of ['A-1', 'A-2', 'A-3']) {
    h.rows.set(`salesHouseholds/${projectId}_${id}`, { ...unit, unitId: id });
    h.rows.set(`salesParkings/${id}`, { ...parking, buyerUnitId: id });
  }
  const response = await h.call('submitCommissionEntries', {
    planId: 'package',
    entries: ['A-1', 'A-2', 'A-3'].map((unitId, index) => ({
      unitId, period: 1, ratioPct: 100, manualFloor: 80, categories: {},
      ...(index < 2 ? { commPct: [1.25, 4.5][index] } : {}),
    })),
  });
  const records = response.results.map(r => h.rows.get(`commissionRecords/${r.recordId}`));
  assert.deepEqual(records.map(r => r.commPct), [1.25, 4.5, 3]);
  assert.deepEqual(records.map(r => r.calc.realClaim), [10000, 36000, 24000]);
  assert.equal(JSON.stringify(h.rows.get(settingsPath)), before);
});


test('獎金可先獨立送出，再請佣100%，兩者額度及明細互不混用', async () => {
  const h = harness();
  const bonus = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', entries: [{ ...h.entry, commPct: 99, keepPct: 88, partyAFee: 12345, partyBFee: 6789 }] });
  assert.equal(h.ledger('package'), undefined);
  assert.equal([...h.rows.keys()].filter(k => k.startsWith('commissionRecords/')).length, 0);
  const source = h.rows.get(`bonusEntries/${bonus.results[0].recordId}`);
  assert.equal(source.commPct, 3, 'bonus input cannot override commission rate');
  assert.equal(source.keepPct, 10, 'bonus input cannot override commission keep rate');
  assert.equal(source.partyBFee, 0, 'bonus input cannot override commission fee B');
  // 介紹費 A 計入獎金折數，獎金編輯可逐戶修改（v1.0.766 起）
  assert.equal(source.partyAFee, 12345, 'bonus input may set fee A');
  const before = [...h.rows.entries()].filter(([k]) => k.startsWith('bonusRecords/'));
  const claim = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'claim', entries: [h.entry] });
  assert.equal(h.ledger('package'), 100);
  assert.equal(h.rows.get(`commissionRecords/${claim.results[0].recordId}`).partyAFee, 0, 'bonus fee A does not leak into the claim');
  assert.deepEqual([...h.rows.entries()].filter(([k]) => k.startsWith('bonusRecords/')), before);
  await assert.rejects(h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', entries: [h.entry] }), /超過 100%/);
  const notes = Array.from({ length: 75 }, (_, i) => `備註 ${i + 1}`);
  await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', entries: [{ ...h.entry, replaceRecordId: bonus.results[0].recordId, ratioPct: 50 }], periodNotes: [{ period: 1, personKey: 'p1', notes }] });
  assert.equal(h.ledger('package'), 100);
  assert.equal(h.rows.get(`bonusEntries/${bonus.results[0].recordId}`).status, 'voided');
  assert.equal([...h.rows.values()].filter(v => v.commissionRecordId === bonus.results[0].recordId && v.status === 'active').length, 0);
  assert.deepEqual(h.rows.get(`commissionSettings/${projectId}__bonusNotes_1_p1`).notes, notes);
});

test('獎金未傳介紹費 A 時沿用請佣紀錄；有傳值（含 0）即採用，且不改寫請佣紀錄', async () => {
  for (const [fee, expected] of [[{}, 5000], [{ partyAFee: '' }, 5000], [{ partyAFee: 0 }, 0], [{ partyAFee: 800 }, 800]]) {
    const h = harness();
    const claim = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'claim', entries: [{ ...h.entry, partyAFee: 5000 }] });
    const bonus = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', entries: [{ ...h.entry, ...fee }] });
    assert.equal(h.rows.get(`bonusEntries/${bonus.results[0].recordId}`).partyAFee, expected);
    assert.equal(h.rows.get(`commissionRecords/${claim.results[0].recordId}`).partyAFee, 5000);
  }
});

test('獨立修改舊獎金不作廢原請佣；獨立修改舊請佣保留原獎金', async () => {
  for (const mode of ['bonus', 'claim']) {
    const h = harness();
    const old = await h.submit('package');
    const id = old.results[0].recordId;
    const beforeClaim = structuredClone(h.rows.get(`commissionRecords/${id}`));
    const oldBonusKey = [...h.rows.keys()].find(k => k.startsWith('bonusRecords/'));
    await h.call('submitCommissionEntries', { planId: 'package', submissionType: mode,
      entries: [{ ...h.entry, replaceRecordId: id, replaceLegacyBonus: mode === 'bonus' }] });
    assert.equal(h.ledger('package'), 100);
    if (mode === 'bonus') {
      assert.deepEqual(structuredClone(h.rows.get(`commissionRecords/${id}`)), beforeClaim);
      assert.equal(h.rows.get(oldBonusKey).status, 'voided');
      await assert.rejects(h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', entries: [{ ...h.entry, replaceRecordId: id, replaceLegacyBonus: true }] }), /已修改/);
    } else assert.equal(h.rows.get(oldBonusKey).status, 'active');
  }
});


test('請佣整期作廢與清除不會動到獨立獎金', async () => {
  const h = harness();
  const bonus = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', entries: [h.entry] });
  await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'claim', entries: [h.entry] });
  await h.call('voidCommissionPeriod', { planId: 'package', period: 1, voidReason: '測試', voidedBy: '測試' });
  await h.call('purgeVoidedCommissionPeriod', { planId: 'package', period: 1, purgedBy: '測試' });
  assert.equal(h.rows.get(`bonusEntries/${bonus.results[0].recordId}`).status, 'active');
  assert.equal([...h.rows.values()].filter(r => r.commissionRecordId === bonus.results[0].recordId && r.status === 'active').length, 1);
});

test('同一戶同期多筆紀錄可於同批各自拉回取代：原紀錄全部作廢、比例不重複計入', async () => {
  const h = harness();
  const a = await h.submit('package', { ratioPct: 50 });
  const b = await h.submit('package', { ratioPct: 50 });
  const [idA, idB] = [a.results[0].recordId, b.results[0].recordId];
  assert.equal(h.ledger('package'), 100);
  const res = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'claim', entries: [
    { ...h.entry, ratioPct: 50, replaceRecordId: idA },
    { ...h.entry, ratioPct: 50, replaceRecordId: idB },
  ] });
  assert.equal(h.ledger('package'), 100);
  assert.equal(h.rows.get(`commissionRecords/${idA}`).status, 'voided');
  assert.equal(h.rows.get(`commissionRecords/${idB}`).status, 'voided');
  const active = [...h.rows.entries()].filter(([k, v]) => k.startsWith('commissionRecords/') && v.status === 'active');
  assert.equal(active.length, 2);
  assert.deepEqual(active.map(([, v]) => v.replaces).sort(), [idA, idB].sort());
  assert.equal(res.results.length, 2);
});

test('請佣與獎金作廢各自獨立：作廢請佣不動獎金明細；獎金側可單獨作廢舊版請佣附帶獎金', async () => {
  const h = harness();
  const both = await h.submit('package');
  const id = both.results[0].recordId;
  const bonusKey = [...h.rows.keys()].find(k => k.startsWith('bonusRecords/') && h.rows.get(k).commissionRecordId === id);
  const res = await h.call('voidCommissionRecord', { planId: 'package', recordId: id, voidReason: '測試' });
  assert.equal(res.bonusVoided, 0);
  assert.equal(h.rows.get(`commissionRecords/${id}`).status, 'voided');
  assert.equal(h.rows.get(bonusKey).status, 'active');
  assert.equal(h.ledger('package'), 0);
  const legacy = await h.call('voidCommissionRecord', { planId: 'package', recordId: id, voidReason: '測試', submissionType: 'bonus' });
  assert.equal(legacy.bonusVoided, 1);
  assert.equal(legacy.legacy, true);
  assert.equal(h.rows.get(bonusKey).status, 'voided');
  await assert.rejects(h.call('voidCommissionRecord', { planId: 'package', recordId: id, voidReason: '測試', submissionType: 'bonus' }), /沒有有效的獎金明細/);
  // 獨立獎金作廢不動請佣
  const claim = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'claim', entries: [h.entry] });
  const bonus = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'bonus', entries: [h.entry] });
  const bres = await h.call('voidCommissionRecord', { planId: 'package', recordId: bonus.results[0].recordId, voidReason: '測試', submissionType: 'bonus' });
  assert.equal(bres.bonusVoided, 1);
  assert.equal(h.rows.get(`commissionRecords/${claim.results[0].recordId}`).status, 'active');
  assert.equal(h.ledger('package'), 100);
});

test('同批退佣＋重新請佣同一戶：先回溯再驗證，已請畢戶別可再請', async () => {
  const h = harness();
  const first = await h.submit('package');
  assert.equal(h.ledger('package'), 100);
  const res = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'claim',
    refunds: [{ unitId, period: 2, sourceRecordIds: [first.results[0].recordId], includeKeep: true }],
    entries: [{ ...h.entry, period: 2 }] });
  assert.ok(res.ok);
  assert.equal(h.ledger('package'), 100);
  assert.equal(h.rows.get(`commissionRecords/${first.results[0].recordId}`).refundedBy !== undefined, true);
});

test('已請比例以有效紀錄重算：先作廢原請佣期再作廢匯入退佣期，ledger 歸零且可重新匯入', async () => {
  const h = harness();
  const data = { planId: 'package', claims: [
    { unitId, period: 5, ratioPct: 100 },
    { unitId, period: 7, ratioPct: -100, type: 'refund', refundRatioPct: 100 },
  ], bonuses: [] };
  await h.call('importCommissionHistory', data);
  assert.equal(h.ledger('package'), 0);
  await h.call('voidCommissionPeriod', { planId: 'package', period: 5, voidReason: '測試' });
  assert.equal(h.ledger('package'), 0);
  // 舊邏輯：作廢退佣期會把 100% 加回 ledger，實際上已無有效紀錄 → 重新匯入被擋「超過 100%」
  await h.call('voidCommissionPeriod', { planId: 'package', period: 7, voidReason: '測試' });
  assert.equal(h.ledger('package'), 0);
  const again = await h.call('importCommissionHistory', { planId: 'package', claims: [{ unitId, period: 5, ratioPct: 100 }], bonuses: [] });
  assert.ok(again.ok);
  assert.equal(h.ledger('package'), 100);
});

test('部分退佣：退回比例可小於來源合計，金額與獎金按比例縮減，比例回溯後可再請剩餘', async () => {
  const h = harness();
  const first = await h.submit('package');
  const src = h.rows.get(`commissionRecords/${first.results[0].recordId}`);
  const res = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'claim',
    refunds: [{ unitId, period: 2, sourceRecordIds: [first.results[0].recordId], includeKeep: true, refundRatioPct: 40 }] });
  assert.ok(res.ok);
  assert.equal(h.ledger('package'), 60);
  const refund = h.rows.get(`commissionRecords/${res.results[0].recordId}`);
  assert.equal(refund.ratioPct, -40);
  assert.equal(refund.refundRatioPct, 40);
  assert.equal(refund.calc.realClaim, -Math.round(src.calc.realClaim * 0.4));
  assert.equal(refund.snapshot.dealTotal, -Math.round(src.snapshot.dealTotal * 0.4 * 10000) / 10000);
  // 超過來源合計 → 擋下；剩餘 40% 可再請
  await assert.rejects(h.call('submitCommissionEntries', { planId: 'package', submissionType: 'claim',
    refunds: [{ unitId, period: 3, sourceRecordIds: [first.results[0].recordId], refundRatioPct: 70 }] }), /退回比例|已退佣/);
  const again = await h.call('submitCommissionEntries', { planId: 'package', submissionType: 'claim', entries: [{ ...h.entry, period: 3, ratioPct: 40 }] });
  assert.ok(again.ok);
  assert.equal(h.ledger('package'), 100);
});

test('獎金類別分配方式：單獨＝每人各得比例（池＝比例×人數）；均分＝人員平分整個比例', () => {
  const finance = computePlanFinance(unit, [parking], DEFAULT_PLANS[0], { manualFloor: 3300 });
  const people = [
    { personKey: 'p1', name: '甲', mode: 'pct', sharePct: 50, lockedAmount: null },
    { personKey: 'p2', name: '乙', mode: 'pct', sharePct: 50, lockedAmount: null },
  ];
  const base = { ratioPct: 100, commPct: 2.2, partyAFee: 0, partyBFee: 0, keepPct: 10 };
  const run = allocMode => calc.calcUnitBonus(finance, {
    ...base,
    categories: { chairman: { ratePct: 0.1, mode: 'role', allocMode, allocations: people.map(p => ({ ...p })) } },
  }, {});
  const even = run('even');
  const each = run('each');
  assert.equal(calc.poolMultiplier({ allocMode: 'each', allocations: people }), 2);
  assert.equal(calc.poolMultiplier({ allocMode: 'even', allocations: people }), 1);
  assert.equal(calc.poolMultiplier({ allocMode: 'each', allocations: [] }), 1);
  assert.ok(even.pools.chairman > 0);
  assert.equal(each.pools.chairman, even.pools.chairman * 2);
  const evenPer = even.categoryResults.chairman.amounts.p1;
  assert.equal(each.categoryResults.chairman.amounts.p1, Math.round(even.pools.chairman));
  assert.equal(each.categoryResults.chairman.amounts.p2, Math.round(even.pools.chairman));
  assert.equal(evenPer, Math.round(even.pools.chairman * 0.5));
  // 未設定 allocMode 的舊紀錄維持均分
  const legacy = calc.calcUnitBonus(finance, { ...base, categories: { chairman: { ratePct: 0.1, mode: 'role', allocations: people.map(p => ({ ...p })) } } }, {});
  assert.equal(legacy.pools.chairman, even.pools.chairman);
});
