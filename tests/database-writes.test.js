'use strict';
/* A3 (part 2): with PostgreSQL, "completed" is answered only after the record is stored. */
const test = require('node:test');
const assert = require('node:assert');
const { loadServer } = require('../testlib/pi-fake');

const t = loadServer({ network: 'testnet', database: true });
test.before(async () => { assert.strictEqual(await t.ready(), true); });

const complete = (uid, id, txid) =>
  t.call('POST', '/api/payments/complete', { uid, body: { paymentId: id, txid, projectId: 'a1' } });

test('the payment row is in the database before the server answers "completed"', async () => {
  const id = t.addPayment({ uid: 'uid-1', amount: 5, approved: true, verified: true, txid: 'tx_a' });
  const res = await complete('uid-1', id, 'tx_a');
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.completed, true);

  const row = t.db.writes.filter(w => w.kind === 'payment' && w.id === id).pop();
  assert.ok(row, 'the payment was written');
  assert.strictEqual(row.data.status, 'completed');
  assert.strictEqual(row.data.amount, 5);
});

test('if the database cannot save, the answer is 503 RECORD_NOT_SAVED and new payments are refused', async () => {
  const id = t.addPayment({ uid: 'uid-2', amount: 5, approved: true, verified: true, txid: 'tx_b' });
  t.db.failWrites = true;

  const res = await complete('uid-2', id, 'tx_b');
  assert.strictEqual(res.statusCode, 503);
  assert.strictEqual(res.body.code, 'RECORD_NOT_SAVED');
  assert.strictEqual(res.body.completed, false);
  assert.strictEqual(t.server.paymentsStorageReady(), false);

  const other = t.addPayment({ uid: 'uid-3', amount: 5 });
  const blocked = await t.call('POST', '/api/payments/approve', { uid: 'uid-3', body: { paymentId: other, projectId: 'a1' } });
  assert.strictEqual(blocked.statusCode, 503);
  assert.strictEqual(blocked.body.code, 'STORAGE_UNAVAILABLE');
  assert.ok(!t.piCalls.some(c => c.url.includes(other) && c.url.endsWith('/approve')), 'Pi approve not called');
});

test('when the database is back the same payment is confirmed (no double count, nothing lost)', async () => {
  t.db.failWrites = false;
  assert.strictEqual(await t.server.persistNow(), true);
  assert.strictEqual(t.server.paymentsStorageReady(), true);

  const id = Array.from(t.server.paymentRecords.keys()).find(k => t.server.paymentRecords.get(k).uid === 'uid-2');
  const raised = t.server.projectCatalog.get('a1').raised;
  const res = await complete('uid-2', id, 'tx_b');
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.duplicate, true);
  assert.strictEqual(t.server.projectCatalog.get('a1').raised, raised, 'raised is not counted twice');
  assert.ok(t.db.writes.some(w => w.kind === 'payment' && w.id === id), 'the record is now stored');
});
