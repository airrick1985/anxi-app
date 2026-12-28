import test from 'node:test';
import assert from 'node:assert/strict';
import { batchOpenAt, blockedBatchesReason, systemClosedReason, toMs } from '../../src/utils/bookingSystemStatus.js';

const now = Date.parse('2026-12-28T10:00:00+08:00');
const at = text => new Date(`${text}+08:00`);
const on = { isPublished: true, enableScheduledPublish: false };
const off = { isPublished: false };
const live = { applicationStart: at('2026-12-28T09:00:00'), applicationEnd: at('2027-01-10T18:00:00') };
const upcoming = { ...live, applicationStart: at('2026-12-30T10:00:00') };
const ended = { ...live, applicationStart: at('2026-12-01T10:00:00'), applicationEnd: at('2026-12-20T18:00:00') };

test('各種時間格式', () => {
  const seconds = now / 1000;
  for (const value of [new Date(now), { seconds }, { _seconds: seconds }, { toDate: () => new Date(now) }, new Date(now).toISOString()]) {
    assert.equal(toMs(value), now);
  }
  for (const value of [null, '', 'bad']) assert.equal(toMs(value), null);
});

test('系統狀態：尚未讀到不判斷、總開關、定時開關', () => {
  assert.equal(systemClosedReason(null, now), null);
  assert.equal(systemClosedReason(on, now), null);
  assert.equal(systemClosedReason(off, now), 'off');
  assert.equal(systemClosedReason({}, now), 'off');
  const scheduled = { isPublished: true, enableScheduledPublish: true, publishStartTime: at('2026-12-29T00:00:00'), publishEndTime: at('2026-12-31T00:00:00') };
  assert.equal(systemClosedReason(scheduled, now), 'schedule');
  assert.equal(systemClosedReason(scheduled, at('2026-12-30T00:00:00').getTime()), null);
  assert.equal(systemClosedReason(scheduled, at('2027-01-01T00:00:00').getTime()), 'schedule');
  assert.equal(systemClosedReason({ ...scheduled, enableScheduledPublish: false }, now), null);
  assert.equal(systemClosedReason({ ...scheduled, isPublished: false }, now), 'off');
});

test('批次可預約的時間', () => {
  assert.equal(batchOpenAt(live, now), now);
  assert.equal(batchOpenAt(upcoming, now), upcoming.applicationStart.getTime());
  assert.equal(batchOpenAt(ended, now), null);
  assert.equal(batchOpenAt({ ...ended, openOverride: 'open' }, now), now);
  assert.equal(batchOpenAt({ ...live, openOverride: 'closed' }, now), null);
  assert.equal(batchOpenAt({}, now), null);
});

test('橫條只在有開放中或未開始的批次時出現', () => {
  assert.equal(blockedBatchesReason([], off, now), null);
  assert.equal(blockedBatchesReason([ended], off, now), null);
  assert.equal(blockedBatchesReason([ended, live], off, now), 'off');
  assert.equal(blockedBatchesReason([upcoming], off, now), 'off');
  assert.equal(blockedBatchesReason([live, upcoming], on, now), null);
  assert.equal(blockedBatchesReason([live], null, now), null);
  // 定時開關在批次開放前就會打開：不提示
  const opensInTime = { isPublished: true, enableScheduledPublish: true, publishStartTime: upcoming.applicationStart };
  assert.equal(blockedBatchesReason([upcoming], opensInTime, now), null);
  assert.equal(blockedBatchesReason([live], opensInTime, now), 'schedule');
});
