'use strict';
/* A2: after a restart, project.raised and status are rebuilt from stored completed, non-pilot payments. */
const test = require('node:test');
const assert = require('node:assert');
const { loadServer } = require('../testlib/pi-fake');

const pay = (id, uid, projectId, amount, extra) => ({
  kind: 'payment', id,
  data: Object.assign({ identifier: id, uid, projectId, amount, txid: 'tx_' + id, status: 'completed' }, extra || {})
});

const t = loadServer({
  network: 'testnet',
  catalog: [
    { id: 'p1', target: 100, raised: 0, minStake: 5, maxCap: 25 },
    { id: 'p2', target: 500, raised: 100, minStake: 5, maxCap: 50 },
    { id: 'p3', target: 40, raised: 0, minStake: 5, maxCap: 10 }
  ],
  database: true,
  dbRows: [
    pay('a1', 'u1', 'p1', 25), pay('a2', 'u2', 'p1', 25), pay('a3', 'u3', 'p1', 20),
    pay('pilot', 'u4', 'p1', 25, { pilot: true }),                 /* refunded: never counts */
    pay('open', 'u5', 'p1', 25, { status: 'approved' }),           /* not completed: never counts */
    pay('b1', 'u1', 'p2', 10),                                     /* on top of the 100 baseline */
    pay('x1', 'u1', 'zz', 5),                                      /* unknown project: ignored */
    pay('c1', 'u1', 'p3', 10), pay('c2', 'u2', 'p3', 10), pay('c3', 'u3', 'p3', 10), pay('c4', 'u4', 'p3', 10)
  ]
});
const project = id => t.server.projectCatalog.get(id);

test.before(async () => {
  assert.strictEqual(project('p1').raised, 0, 'before the restore, a restart shows only the baseline');
  assert.strictEqual(await t.ready(), true);
});

test('raised is rebuilt from completed, non-pilot payments only', () => {
  assert.strictEqual(project('p1').raised, 70);
  assert.strictEqual(project('p1').status, 'FUNDING');
});

test('the baseline of the catalog is kept and real payments are added on top', () => {
  assert.strictEqual(project('p2').raised, 110);
});

test('a project that reached its target comes back OPERATIONAL and accepts nothing more', async () => {
  assert.strictEqual(project('p3').raised, 40);
  assert.strictEqual(project('p3').status, 'OPERATIONAL');

  const id = t.addPayment({ uid: 'u9', amount: 5, projectId: 'p3' });
  const res = await t.call('POST', '/api/payments/approve', { uid: 'u9', body: { paymentId: id, projectId: 'p3' } });
  assert.strictEqual(res.statusCode, 409);
  assert.ok(!t.piCalls.some(c => c.url.endsWith('/approve')), 'Pi approve is never called');
});

test('restoring twice never counts a payment twice', () => {
  t.server.restoreProjectTotals();
  t.server.restoreProjectTotals();
  assert.strictEqual(project('p1').raised, 70);
  assert.strictEqual(project('p2').raised, 110);
});

test('stored payments still count against each Pioneer cap after the restart', async () => {
  /* u1 already holds 25 of the 25 cap on p1 */
  const id = t.addPayment({ uid: 'u1', amount: 5, projectId: 'p1' });
  const res = await t.call('POST', '/api/payments/approve', { uid: 'u1', body: { paymentId: id, projectId: 'p1' } });
  assert.strictEqual(res.statusCode, 409);
});
