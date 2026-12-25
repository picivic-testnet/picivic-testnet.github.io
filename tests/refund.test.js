'use strict';
/*
  A pilot refund is never queued twice (Testnet: the only network that has automatic refunds).
  Pi Platform is a fake: no network, no real Pi.
*/
const test = require('node:test');
const assert = require('node:assert');
const { loadServer } = require('../testlib/pi-fake');

const t = loadServer({ network: 'testnet', pilot: true });
const { finishPayment, paymentRecords, payoutRecords, projectCatalog } = t.server;
const USER = { uid: 'uid-1', username: 'tester' };

test('normal flow: exactly one refund is queued, and calling complete twice does not add a second', async () => {
  const id = t.addPayment({ uid: USER.uid, approved: true, verified: true, txid: 'tx1' });
  const r1 = await finishPayment(id, 'tx1', USER, 'a1');
  assert.strictEqual(r1.record.pilot, true);
  assert.strictEqual(t.pilotRefunds(id).length, 1);

  const r2 = await finishPayment(id, 'tx1', USER, 'a1');
  assert.strictEqual(r2.duplicate, true);
  assert.strictEqual(t.pilotRefunds(id).length, 1);
});

test('after a restart (records lost) a payment already developer_completed gets NO second refund', async () => {
  const id = t.addPayment({ uid: USER.uid, approved: true, verified: true, txid: 'tx2' });
  await finishPayment(id, 'tx2', USER, 'a1');
  assert.strictEqual(t.pilotRefunds(id).length, 1);

  /* simulate a restart without a database: memory is empty, Pi still shows developer_completed */
  paymentRecords.clear();
  payoutRecords.clear();
  assert.strictEqual(t.piPayments.get(id).status.developer_completed, true);

  const raisedBefore = projectCatalog.get('a1').raised;
  const completeCallsBefore = t.piCalls.filter(c => c.url.endsWith('/complete')).length;

  const r = await finishPayment(id, 'tx2', USER, 'a1');

  assert.strictEqual(t.pilotRefunds(id).length, 0, 'no second refund may be queued');
  assert.strictEqual(r.record.refundSkipped, 'already_developer_completed');
  assert.strictEqual(r.record.pilot, true, 'pilot payments are never counted as real funding');
  assert.strictEqual(projectCatalog.get('a1').raised, raisedBefore, 'raised must not change');
  assert.strictEqual(
    t.piCalls.filter(c => c.url.endsWith('/complete')).length,
    completeCallsBefore,
    'we must not call /complete again on Pi'
  );
});

test('the recovery route (incomplete) also never queues a refund for an already completed payment', async () => {
  const id = t.addPayment({ uid: USER.uid, approved: true, verified: true, completed: true, txid: 'tx3' });
  const r = await finishPayment(id, '', USER, '', { allowCancel: true });
  assert.ok(r.record, 'payment is recorded');
  assert.strictEqual(t.pilotRefunds(id).length, 0);
});
