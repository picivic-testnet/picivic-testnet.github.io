'use strict';
/* Mainnet with the operator's explicit switch: contributions open, still no automatic refund. */
const test = require('node:test');
const assert = require('node:assert');
const { loadServer } = require('../testlib/pi-fake');

const t = loadServer({ network: 'mainnet', pilot: true, contributions: true, database: true , catalog: [{ id: 'a1', target: 500, raised: 0, minStake: 5, maxCap: 50, status: 'FUNDING' }] });
test.before(() => t.ready());

test('with MAINNET_CONTRIBUTIONS_ENABLED=true the payment is approved, and refunds stay off', async () => {
  const cfg = await t.call('GET', '/api/config');
  assert.strictEqual(cfg.body.contributionsEnabled, true);
  assert.strictEqual(cfg.body.pilotAutoRefund, false);

  const id = t.addPayment({ uid: 'uid-1', amount: 5 });
  const res = await t.call('POST', '/api/payments/approve', { uid: 'uid-1', body: { paymentId: id, projectId: 'a1' } });
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.approved, true);
  assert.ok(t.piCalls.some(c => c.url.endsWith('/approve')));
});
