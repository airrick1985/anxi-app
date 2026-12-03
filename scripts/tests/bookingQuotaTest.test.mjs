import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSlotCases, displayedRemaining, expectedForSlot, judgeSlotCase, parseSlotLabel,
  runQuotaTest, slotRule, summarize, totalQuotaFor,
} from '../../src/utils/bookingQuotaTest.js';

// fuyu110 對保批次 1 的設定（2026-12 讀自資料庫）
const slot4 = { capacity: 4, methods: ['需貸款'], methodLimits: {}, subOptionLimits: { 第一銀行: 0 } };
const slotBothClosed = { capacity: 4, methods: ['需貸款'], methodLimits: {}, subOptionLimits: { 第一銀行: 0, 土地銀行: 0 } };
const slotBank2 = { capacity: 2, methods: ['需貸款'], methodLimits: {}, subOptionLimits: { 第一銀行: 2, 土地銀行: 0 } };
const times = ['09:00', '10:00', '11:00', '13:00', '14:00', '15:00'];
const daySlots = slot => Object.fromEntries(times.map(t => [t, { ...slot }]));
const RULES = {
  '2027-01-11': { slots: daySlots(slot4) },
  '2027-01-13': { slots: { '09:00': { ...slotBothClosed }, '10:00': { ...slotBothClosed } } },
  '2027-01-14': { slots: daySlots(slotBank2) },
  '2027-01-15': { slots: daySlots(slotBank2) },
};
const BATCH = {
  id: 'b1', projectId: 'fuyu110', batchCode: '1', bookingType: '對保', quotaMode: 'shared',
  subOptionTotalLimits: [{ method: '需貸款', subOption: '第一銀行', limit: 15 }],
};
const MENU = [{ method: '需貸款', subOptions: ['土地銀行', '第一銀行'] }];

// 假後端：名額邏輯與 saveBooking／getAvailableSlots 相同；mode 可模擬超賣、同時送出沒鎖、前台顯示錯
function fakeBackend({ rules = RULES, batch = BATCH, batches = [BATCH], groups = [], real = [], mode = 'correct' } = {}) {
  const booked = [];
  const calls = { cleanup: 0, save: 0 };
  const remainingFor = (c, list) => {
    const slot = rules[c.date].slots[c.time];
    const own = expectedForSlot({ slot, method: c.method, subOption: c.subOption, date: c.date, time: c.time, batch, groups, appointments: list });
    const total = totalQuotaFor({ candidate: { projectId: batch.projectId, bookingType: batch.bookingType, batchCode: batch.batchCode, method: c.method, subOption: c.subOption }, batches, groups, appointments: list });
    return Math.min(own.expected, total.remaining);
  };
  const record = c => booked.push({ date: c.date, timeSlot: c.time, bookingType: batch.bookingType, batchCode: batch.batchCode, method: c.method, subOption: c.subOption });
  const api = {
    async appointments() { return [...real, ...booked]; },
    async cleanup() { calls.cleanup++; booked.length = 0; },
    async token() { return 'tk'; },
    async slots({ method, subOption }) {
      const out = {};
      for (const date of Object.keys(rules)) {
        for (const time of Object.keys(rules[date].slots)) {
          if (!rules[date].slots[time].methods.includes(method)) continue;
          let rem = remainingFor({ date, time, method, subOption }, [...real, ...booked]);
          if (mode === 'staleDisplay') rem = remainingFor({ date, time, method, subOption }, real);
          (out[date] ||= []).push(rem > 0 ? `${time} (尚餘 ${rem} 位)` : `${time} (已額滿)`);
        }
      }
      return out;
    },
    async save(c) {
      calls.save++;
      const rem = remainingFor(c, [...real, ...booked]);
      if (mode === 'racy') await new Promise(r => setTimeout(r, 1));
      if (mode !== 'oversell' && rem <= 0) return { ok: false, quota: true, message: 'SLOT_FULL: 此時段名額剛好額滿' };
      record(c);
      return { ok: true };
    },
  };
  return { api, booked, calls };
}

const run = async (backend, extra = {}) => {
  const report = {};
  await runQuotaTest({ batch: BATCH, batches: [BATCH], groups: [], rules: RULES, menuMethods: MENU, api: backend.api, report, ...extra });
  return report;
};

test('時段字串解析', () => {
  assert.deepEqual(parseSlotLabel('09:00 (尚餘 2 位)'), { time: '09:00', remaining: 2 });
  assert.deepEqual(parseSlotLabel('13:00 (已額滿)'), { time: '13:00', remaining: 0 });
  assert.deepEqual(displayedRemaining({ '2027-01-11': ['09:00 (尚餘 4 位)', '10:00 (已額滿)'] }),
    { '2027-01-11': { '09:00': 4, '10:00': 0 } });
});

test('名額依據：子選項 > 方式 > 時段，0 為不開放', () => {
  assert.deepEqual(slotRule(slot4, '需貸款', '第一銀行'), { basis: 'sub', limit: 0 });
  assert.deepEqual(slotRule(slot4, '需貸款', '土地銀行'), { basis: 'slot', limit: 4 });
  assert.deepEqual(slotRule({ capacity: 5, methodLimits: { 自辦: 2 } }, '自辦', ''), { basis: 'method', limit: 2 });
  assert.deepEqual(slotRule({ capacity: 5, methodLimits: { 自辦: 0 } }, '自辦', ''), { basis: 'method', limit: 0 });
});

test('時段可約數：共用名額算同項目全部批次、獨立名額只算本批次、時段總名額上限', () => {
  const appts = [
    { date: 'd', timeSlot: '09:00', bookingType: '對保', batchCode: '2', method: '需貸款', subOption: '土地銀行' },
    { date: 'd', timeSlot: '09:00', bookingType: '初驗', batchCode: '1', method: '需貸款', subOption: '土地銀行' },
  ];
  const base = { slot: slot4, method: '需貸款', subOption: '土地銀行', date: 'd', time: '09:00', appointments: appts };
  assert.equal(expectedForSlot({ ...base, batch: BATCH, groups: [] }).expected, 3);
  assert.equal(expectedForSlot({ ...base, batch: BATCH, groups: [{ types: ['對保', '初驗'] }] }).expected, 2);
  assert.equal(expectedForSlot({ ...base, batch: { ...BATCH, quotaMode: 'isolated' }, groups: [] }).expected, 4);
  const capped = { ...base, slot: { capacity: 4, maxCapacity: 3, methods: ['需貸款'], methodLimits: { 需貸款: 3 } }, batch: BATCH, groups: [] };
  assert.equal(expectedForSlot(capped).expected, 2);
});

test('跨日期總名額取各批次最低剩餘', () => {
  const other = { ...BATCH, id: 'b2', batchCode: '2', subOptionTotalLimits: [{ method: '需貸款', subOption: '第一銀行', limit: 3 }] };
  const appts = [{ bookingType: '對保', batchCode: '2', method: '需貸款', subOption: '第一銀行' }];
  const candidate = { projectId: 'fuyu110', bookingType: '對保', batchCode: '1', method: '需貸款', subOption: '第一銀行' };
  assert.deepEqual(totalQuotaFor({ candidate, batches: [BATCH, other], groups: [], appointments: appts }), { remaining: 2, limit: 3, used: 1 });
  assert.equal(totalQuotaFor({ candidate: { ...candidate, subOption: '土地銀行' }, batches: [BATCH], groups: [], appointments: [] }).remaining, Infinity);
});

test('建立案例：每個日期×時段×子選項', () => {
  const cases = buildSlotCases({ rules: RULES, menuMethods: MENU });
  assert.equal(cases.length, (6 + 2 + 6 + 6) * 2);
  assert.equal(cases[0].key, '2027-01-11|09:00|需貸款|土地銀行');
});

test('判定：前台顯示不符、超賣、提早被擋、額滿後仍顯示可約', () => {
  assert.equal(judgeSlotCase({ expected: 2, displayed: 2, accepted: 2, displayAfter: 0 }).status, 'pass');
  assert.match(judgeSlotCase({ expected: 2, displayed: 3, accepted: 2, displayAfter: 0 }).reasons[0], /前台顯示尚餘 3/);
  assert.match(judgeSlotCase({ expected: 2, displayed: 2, accepted: 3, displayAfter: 0 }).reasons[0], /超賣/);
  assert.match(judgeSlotCase({ expected: 2, displayed: 2, accepted: 1, displayAfter: 0 }).reasons[0], /第 2 筆就被擋/);
  assert.match(judgeSlotCase({ expected: 2, displayed: 2, accepted: 2, displayAfter: 1 }).reasons[0], /額滿後前台仍顯示/);
  assert.equal(judgeSlotCase({ expected: 0, displayed: 0, accepted: 0 }).status, 'pass');
  assert.equal(judgeSlotCase({ error: '網路錯誤' }).status, 'error');
});

test('名額正確的後端：全部通過，每項測完都清除', async () => {
  const backend = fakeBackend();
  const report = await run(backend);
  const s = summarize(report);
  assert.equal(s.fail + s.error, 0, JSON.stringify([...report.slotCases, ...report.totalCases, ...report.raceCases].filter(x => x.status !== 'pass')));
  assert.equal(report.slotCases.length, 40);
  const lb = report.slotCases.find(c => c.key === '2027-01-11|09:00|需貸款|土地銀行');
  assert.equal(lb.accepted, 4);
  assert.equal(lb.displayAfter, 0);
  assert.deepEqual(report.totalCases.map(t => [t.status, t.accepted, t.expected]), [['pass', 15, 15]]);
  assert.deepEqual(report.raceCases.map(r => [r.basis, r.status, r.accepted]), [['slot', 'pass', 1], ['sub', 'pass', 1]]);
  assert.equal(backend.booked.length, 0);
});

test('會超賣的後端：時段、總名額、同時送出都抓得到', async () => {
  const report = await run(fakeBackend({ mode: 'oversell' }));
  const lb = report.slotCases.find(c => c.key === '2027-01-14|09:00|需貸款|第一銀行');
  assert.equal(lb.status, 'fail');
  assert.equal(lb.accepted, 3);
  const closed = report.slotCases.find(c => c.key === '2027-01-11|09:00|需貸款|第一銀行');
  assert.equal(closed.status, 'fail');
  assert.equal(report.totalCases[0].status, 'fail');
  assert.ok(report.raceCases.every(r => r.status === 'fail' && r.accepted === 3));
});

test('同時送出沒鎖住的後端：同時搶最後一個名額會失敗', async () => {
  const report = await run(fakeBackend({ mode: 'racy' }));
  assert.ok(report.raceCases.length > 0);
  assert.ok(report.raceCases.every(r => r.status === 'fail' && r.accepted > 1));
});

test('前台顯示沒扣掉已約：額滿後仍顯示可約', async () => {
  const report = await run(fakeBackend({ mode: 'staleDisplay' }));
  const c = report.slotCases.find(x => x.key === '2027-01-11|09:00|需貸款|土地銀行');
  assert.equal(c.status, 'fail');
  assert.match(c.reasons.join(), /額滿後前台仍顯示尚餘 4/);
});

test('已有正式預約：預期可約扣掉已約', async () => {
  const real = [{ date: '2027-01-14', timeSlot: '09:00', bookingType: '對保', batchCode: '1', method: '需貸款', subOption: '第一銀行' }];
  const report = await run(fakeBackend({ real }), {});
  const c = report.slotCases.find(x => x.key === '2027-01-14|09:00|需貸款|第一銀行');
  assert.deepEqual([c.status, c.expected, c.accepted], ['pass', 1, 1]);
  assert.equal(report.totalCases[0].expected, 14);
});

test('中途停止：其餘標為略過並清除', async () => {
  const backend = fakeBackend();
  let n = 0;
  const report = await run(backend, { shouldStop: () => ++n > 20 });
  assert.ok(report.slotCases.some(c => c.status === 'skip'));
  assert.ok(report.totalCases.every(t => t.status === 'skip'));
  assert.equal(backend.booked.length, 0);
});

test('每個案例前延長執行鎖；鎖被搶走就中止', async () => {
  const backend = fakeBackend();
  let beats = 0;
  backend.api.heartbeat = async () => { beats++; };
  await run(backend);
  assert.equal(beats, 1 + 40 + 1 + 2);

  const lost = fakeBackend();
  let n = 0;
  lost.api.heartbeat = async () => { if (++n > 5) throw new Error('QUOTA_TEST_BUSY'); };
  await assert.rejects(run(lost), /QUOTA_TEST_BUSY/);
});
