'use strict';
/* A3 (part 1): without PostgreSQL no payment route does anything. Fail closed. */
const test = require('node:test');
const assert = require('node:assert');
const { loadServer } = require('../testlib/pi-fake');

const t = loadServer({ network: 'testnet', database: false });

test('without DATABASE_URL the three payment routes answer 503 STORAGE_UNAVAILABLE and never touch Pi payments', async () => {
  const id = t.addPayment({ uid: 'uid-1', amount: 5, approved: true, verified: true, txid: 'tx_1' });

  for (const [route, body] of [
    ['/api/payments/approve', { paymentId: id, projectId: 'a1' }],
    ['/api/payments/complete', { paymentId: id, txid: 'tx_1', projectId: 'a1' }],
    ['/api/payments/incomplete', { paymentId: id }]
  ]) {
    const res = await t.call('POST', route, { uid: 'uid-1', body });
    assert.strictEqual(res.statusCode, 503, route);
    assert.strictEqual(res.body.code, 'STORAGE_UNAVAILABLE', route);
  }

  const paymentCalls = t.piCalls.filter(c => /\/payments\//.test(c.url));
  assert.strictEqual(paymentCalls.length, 0, 'no call to the Pi payments API at all');
  assert.strictEqual(t.server.paymentRecords.size, 0);
});

test('health and config say payments are not ready, and sign-in still works', async () => {
  const health = await t.call('GET', '/api/health');
  assert.strictEqual(health.body.paymentsStorageReady, false);
  const cfg = await t.call('GET', '/api/config');
  assert.strictEqual(cfg.body.paymentsStorageReady, false);

  const verify = await t.call('POST', '/api/verify', { uid: 'uid-1' });
  assert.strictEqual(verify.statusCode, 200);
  assert.strictEqual(verify.body.verified, true);
  assert.strictEqual(await t.ready(), false, 'startPersistence reports no database');
});
