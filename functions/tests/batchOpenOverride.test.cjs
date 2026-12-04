const test = require('node:test');
const assert = require('node:assert/strict');
const { getBatchOpenOverride } = require('../utils/batchOpenOverride');

test('只認 open／closed，其餘一律依時間', () => {
  assert.equal(getBatchOpenOverride({ openOverride: 'open' }), 'open');
  assert.equal(getBatchOpenOverride({ openOverride: 'closed' }), 'closed');
  for (const value of [undefined, null, '', 'auto', 'OPEN', true]) {
    assert.equal(getBatchOpenOverride({ openOverride: value }), null);
  }
  assert.equal(getBatchOpenOverride(null), null);
});
