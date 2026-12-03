const test = require('node:test');
const assert = require('node:assert/strict');
const { quotaRemaining, readTotalQuota, checkTotalQuota } = require('../bookingTotalQuota');
const candidate = { projectId: 'p', bookingType: '對保', batchCode: '1', inspectionMethod: '需貸款', bookingSubOption: '土地銀行' };
const batch = { projectId: 'p', bookingType: '對保', batchCode: '1', quotaMode: 'shared',
  subOptionTotalLimits: [{ method: '需貸款', subOption: '土地銀行', limit: 2 }] };
const booking = (extra = {}) => ({ ...candidate, status: '預約中', ...extra });

test('all dates and slots share a total; slot remaining is capped by total remaining', () => {
  const appointments = [booking({ appointmentDate: '2027-01-11', appointmentTimeSlot: '09:00' }),
    booking({ appointmentDate: '2027-01-15', appointmentTimeSlot: '15:00' })];
  assert.equal(quotaRemaining(candidate, [batch], appointments), 0);
  assert.equal(Math.min(5, quotaRemaining(candidate, [batch], appointments.slice(0, 1))), 1);
  assert.equal(Math.min(0, quotaRemaining(candidate, [batch], [])), 0);
});

test('cancellation releases quota; other methods, sub-options, projects and inactive bookings do not count', () => {
  const appointments = [booking({ status: '取消' }), booking({ status: '已完成' }), booking({ isDeleted: true }),
    booking({ inspectionMethod: '其他方式' }), booking({ bookingSubOption: '第一銀行' }), booking({ projectId: 'other' })];
  assert.equal(quotaRemaining(candidate, [batch], appointments), 2);
});

test('isolated batches do not share totals, including identical batch codes in another item', () => {
  const isolated = { ...batch, quotaMode: 'isolated' };
  assert.equal(quotaRemaining(candidate, [isolated], [booking({ batchCode: '2' }), booking({ bookingType: '初驗' })]), 2);
  assert.equal(quotaRemaining({ ...candidate, batchCode: '2' }, [isolated], []), Infinity);
});

test('shared totals apply across batches and capacity groups; smallest overlapping limit wins', () => {
  const groups = [{ types: ['對保', '簽約'] }];
  assert.equal(quotaRemaining(candidate, [batch], [booking({ batchCode: '2' }), booking({ bookingType: '簽約' })], groups), 0);
  const stricter = { ...batch, batchCode: '2', subOptionTotalLimits: [{ ...batch.subOptionTotalLimits[0], limit: 1 }] };
  assert.equal(quotaRemaining(candidate, [batch, stricter], [], groups), 1);
  assert.equal(quotaRemaining({ ...candidate, bookingType: '簽約' }, [batch], [booking()], groups), 1);
});

test('zero closes the sub-option, missing limits preserve old behavior, overbooking stays at zero', () => {
  assert.equal(quotaRemaining(candidate, [], []), Infinity);
  assert.equal(quotaRemaining(candidate, [{ ...batch, subOptionTotalLimits: [] }], []), Infinity);
  assert.equal(quotaRemaining(candidate, [{ ...batch, isDeleted: true }], []), Infinity);
  assert.equal(quotaRemaining(candidate, [{ ...batch, subOptionTotalLimits: [{ ...batch.subOptionTotalLimits[0], limit: 0 }] }], []), 0);
  assert.equal(quotaRemaining(candidate, [batch], [booking(), booking(), booking()]), 0);
});

test('changing a booking does not count itself twice; replacement excludes the cancelled booking', () => {
  const appointments = [booking({ id: 'a', bookingCode: 'OLD' }), booking({ id: 'b' })];
  assert.equal(quotaRemaining(candidate, [batch], appointments, [], { id: 'a' }), 1);
  assert.equal(quotaRemaining(candidate, [batch], appointments, [], { bookingCode: 'OLD' }), 1);
});

test('invalid negative, fractional, unsafe or non-numeric limits fail closed', () => {
  for (const limit of [-1, 1.5, NaN, Infinity, '2', null, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => quotaRemaining(candidate, [{ ...batch, subOptionTotalLimits: [{ ...batch.subOptionTotalLimits[0], limit }] }], []), /設定無效/);
  }
});

function fixture(appointments = [], batches = [batch]) {
  const events = [];
  const records = { projects: { bookingCapacityGroups: [] }, bookingBatches: batches, appointments, bookingQuotaLocks: {} };
  const read = async ref => {
    assert.ok(!events.some(e => e[0] === 'write'), 'all transaction reads precede writes');
    events.push(['read', ref.name]);
    const value = records[ref.name];
    return Array.isArray(value) ? { docs: value.map((data, id) => ({ id: String(id), data: () => data })) } : { data: () => value };
  };
  const db = { collection: name => {
    const ref = { name, where: () => ref, doc: () => ref, get: () => read(ref) };
    return ref;
  } };
  const transaction = { get: read, set: (ref, value) => events.push(['write', ref.name, value]) };
  return { db, transaction, events };
}

test('availability and submit use the same totals; submit locks before counting, writes after all reads', async () => {
  const f = fixture([booking()]);
  const result = await readTotalQuota(f.db, candidate, f.transaction);
  assert.equal(result.remaining, 1);
  assert.ok(f.events.findIndex(e => e[1] === 'bookingQuotaLocks') < f.events.findIndex(e => e[1] === 'appointments'));
  assert.equal(f.events.filter(e => e[0] === 'write').length, 0);
  result.commit();
  assert.equal(f.events.at(-1)[1], 'bookingQuotaLocks');
  const full = fixture([booking(), booking()]);
  await assert.rejects(checkTotalQuota(full.db, candidate, full.transaction), /SLOT_FULL.*跨日期總名額已滿/);
  assert.equal(full.events.filter(e => e[0] === 'write').length, 0);
});

test('legacy batches and bookings without sub-options avoid quota scans and lock writes', async () => {
  const f = fixture([], []);
  const commit = await checkTotalQuota(f.db, candidate, f.transaction);
  commit();
  assert.ok(!f.events.some(e => e[1] === 'appointments' || e[1] === 'bookingQuotaLocks'));
  const plain = fixture();
  assert.equal((await readTotalQuota(plain.db, { ...candidate, bookingSubOption: '' })).remaining, Infinity);
  assert.equal(plain.events.length, 0);
});
