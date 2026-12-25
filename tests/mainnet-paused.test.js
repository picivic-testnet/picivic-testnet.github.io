'use strict';
/* Mainnet, default settings: contributions paused, automatic refund impossible. */
const test = require('node:test');
const assert = require('node:assert');
const { loadServer } = require('../testlib/pi-fake');

/* PILOT_AUTO_REFUND=true is set ON PURPOSE: on Mainnet it must be ignored. */
const t = loadServer({ network: 'mainnet', pilot: true, contributions: false, database: true , catalog: [{ id: 'a1', target: 500, raised: 0, minStake: 5, maxCap: 50, status: 'FUNDING' }] });
test.before(() => t.ready());

test('config and health report paused contributions and no automatic refund', async () => {
  const cfg = await t.call('GET', '/api/config');
  assert.strictEqual(cfg.body.network, 'mainnet');
  assert.strictEqual(cfg.body.contributionsEnabled, false);
  assert.strictEqual(cfg.body.pilotAutoRefund, false);

  const health = await t.call('GET', '/api/health');
  assert.strictEqual(health.body.contributionsEnabled, false);
  assert.strictEqual(health.body.pilotAutoRefund, false);
});

test('approve is refused with CONTRIBUTIONS_PAUSED, nothing is approved on Pi, the unapproved payment is cancelled', async () => {
  const id = t.addPayment({ uid: 'uid-1', amount: 5, approved: false });
  const before = t.piCalls.length;

  const res = await t.call('POST', '/api/payments/approve', {
    uid: 'uid-1', body: { paymentId: id, projectId: 'a1' }
  });

  assert.strictEqual(res.statusCode, 503);
  assert.strictEqual(res.body.approved, false);
  assert.strictEqual(res.body.code, 'CONTRIBUTIONS_PAUSED');

  const calls = t.piCalls.slice(before);
  assert.ok(!calls.some(c => c.url.endsWith('/approve')), 'must never call approve on Pi');
  assert.ok(calls.some(c => c.url.endsWith('/cancel')), 'the unapproved payment is cancelled (no funds moved)');
  assert.strictEqual(t.server.paymentRecords.has(id), false, 'nothing is recorded or reserved');
});

test('a payment that is already approved or has a txid is NEVER cancelled by the pause', async () => {
  const approved = t.addPayment({ uid: 'uid-1', approved: true });
  const paid = t.addPayment({ uid: 'uid-1', approved: false, txid: 'tx_paid' });
  const before = t.piCalls.length;

  await t.call('POST', '/api/payments/approve', { uid: 'uid-1', body: { paymentId: approved } });
  await t.call('POST', '/api/payments/approve', { uid: 'uid-1', body: { paymentId: paid } });

  assert.ok(!t.piCalls.slice(before).some(c => c.url.endsWith('/cancel')));
});

test("a payment of ANOTHER Pioneer is never cancelled", async () => {
  const other = t.addPayment({ uid: 'uid-2', approved: false });
  const before = t.piCalls.length;
  const res = await t.call('POST', '/api/payments/approve', { uid: 'uid-1', body: { paymentId: other } });
  assert.strictEqual(res.statusCode, 503);
  assert.ok(!t.piCalls.slice(before).some(c => c.url.endsWith('/cancel')));
});

test('approve without a valid Pi token is still rejected first (401)', async () => {
  const id = t.addPayment({ uid: 'uid-1' });
  const res = await t.call('POST', '/api/payments/approve', { body: { paymentId: id } });
  assert.strictEqual(res.statusCode, 401);
});

test('a payment that was paid BEFORE the pause can still complete, and never queues a refund', async () => {
  const id = t.addPayment({ uid: 'uid-3', amount: 5, approved: true, verified: true, txid: 'tx_inflight' });
  const raised = t.server.projectCatalog.get('a1').raised;

  const res = await t.call('POST', '/api/payments/complete', {
    uid: 'uid-3', body: { paymentId: id, txid: 'tx_inflight', projectId: 'a1' }
  });

  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.completed, true);
  assert.strictEqual(res.body.payment.pilot, false);
  assert.strictEqual(t.pilotRefunds().length, 0, 'no automatic refund on Mainnet');
  assert.strictEqual(t.server.projectCatalog.get('a1').raised, raised + 5, 'real in-flight money is counted, not lost');
});

test('requestPayout refuses a pilot-refund on Mainnet', () => {
  assert.throws(
    () => t.server.requestPayout({ uid: 'uid-1', amount: 1, kind: 'pilot-refund' }),
    /Testnet only/
  );
});
