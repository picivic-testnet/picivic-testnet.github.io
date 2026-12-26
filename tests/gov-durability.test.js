'use strict';
/* 3D durability: government receiver, transfer and rate are stored before success is reported,
   money is never sent twice, and transfers recover after a restart. Pi and database are fakes. */
const test = require('node:test');
const assert = require('node:assert');

process.env.ADMIN_PI_USERNAMES = 'user_admin';
const Module = require('module');
const { loadServer } = require('../testlib/pi-fake');
/* Fake Stellar library below: completing a payment that already has a txid only needs a keypair. */
const row = (kind, id, data) => ({ kind, id, data });
const transferRow = (id, extra) => row('transfer', id, Object.assign({ id, projectId: 'x_' + id, orgId: 'o', amount: 5, status: 'sending', txid: null, createdAt: 1 }, extra));
const payoutRow = (id, related, extra) => row('payout', id, Object.assign({ id, kind: 'gov-transfer', uid: 'r1', amount: 5, relatedPaymentId: related, status: 'completed', txid: 'tx_old', attempts: 1, createdAt: 1 }, extra));
const t = loadServer({ network: 'testnet', database: true, catalog: [], seed: 'SFAKE', dbRows: [
  transferRow('never_sent', { savedFirst: true }),
  transferRow('was_paid', { savedFirst: true }),
  payoutRow('po_paid', 'was_paid'),
  transferRow('unknown_old', {})
] });
const fakeSdk = { Keypair: { fromSecret: () => ({ publicKey: () => 'GFAKE' }) } };
const chained = Module._load;
Module._load = function (request) {
  if (request === 'stellar-sdk' || request === '@stellar/stellar-sdk') return fakeSdk;
  return chained.apply(this, arguments);
};
test.before(() => t.ready());

const post = (route, uid, body) => t.call('POST', route, { uid, body });
const admin = body => post('/api/admin/gov', 'admin', body);
const sent = [];
let next = 'completed';
t.server.testHooks.payoutsEnabled = () => true;
t.server.testHooks.runPayout = async record => {
  const outcome = record.txid ? 'completed' : next;
  next = 'completed';
  if (outcome === 'completed') { sent.push(record.id); record.txid = record.txid || 'tx_' + sent.length; }
  record.status = outcome;
  return record;
};
let orgId;
async function fundedTransfer(title) {
  const id = (await post('/api/gov/project', 'g1', { title, target: 100, minStake: 10, maxCap: 25 })).body.project.id;
  await post('/api/gov/project/submit', 'g2', { id });
  await admin({ action: 'approve_project', projectId: id });
  await admin({ action: 'open_funding', projectId: id });
  const entry = t.server.projectCatalog.get(id); entry.raised = entry.target; t.server.syncGovCatalog();
  return (await post('/api/gov/transfer', 'g1', { projectId: id })).body.transfer.id;
}
const status = id => t.server.govTransfers.get(id).status;
const failing = async fn => { t.db.failWrites = true; try { return await fn(); } finally { t.db.failWrites = false; await t.server.dbFlush(); } };

test('restart: unsent transfer can be retried, paid stays paid, unknown stays under review', () => {
  assert.strictEqual(status('never_sent'), 'failed');
  assert.strictEqual(status('was_paid'), 'paid');
  assert.strictEqual(status('unknown_old'), 'needs_review');
});

test('rate and receiver report success only after they are stored', async () => {
  orgId = (await admin({ action: 'create_org', name: 'Ministry', country: 'Rwanda' })).body.org.id;
  await admin({ action: 'add_member', orgId, username: 'user_g1', role: 'staff' });
  await admin({ action: 'add_member', orgId, username: 'user_g2', role: 'admin' });
  await admin({ action: 'record_agreement', orgId, agreementRef: 'A1', signedOn: '2027-01-01' });
  await post('/api/gov/agreement/accept', 'g2', { agreementRef: 'A1' });
  const rate = { action: 'set_rate', currency: 'RWF', localPerPi: 10, asOf: '2027-01-01' };
  assert.strictEqual((await failing(() => admin(rate))).statusCode, 503);
  assert.strictEqual((await admin(rate)).statusCode, 200);
  await post('/api/gov/me', 'r1', {});
  const submit = () => post('/api/gov/receiver', 'g2', { username: 'user_r1' });
  assert.strictEqual((await failing(submit)).statusCode, 503);
  assert.strictEqual((await submit()).statusCode, 200);
  assert.strictEqual((await failing(() => admin({ action: 'approve_receiver', orgId }))).statusCode, 503);
  assert.strictEqual(t.server.govOrgs ? t.server.govOrgs.get(orgId).receiver.status : 'pending', 'pending', 'a decision that was not stored is rolled back');
  assert.strictEqual((await admin({ action: 'approve_receiver', orgId })).statusCode, 200);
  assert.ok(t.db.writes.some(w => w.kind === 'rate'));
});

test('nothing is sent when the approval cannot be stored', async () => {
  const id = await fundedTransfer('One');
  const before = sent.length;
  const r = await failing(() => admin({ action: 'approve_transfer', transferId: id }));
  assert.strictEqual(r.statusCode, 503);
  assert.strictEqual(sent.length, before);
  assert.strictEqual(status(id), 'requested');
});

test('an old failed payout cannot be retried after the transfer was paid again', async () => {
  const id = await fundedTransfer('Two');
  const before = sent.length;
  next = 'failed';
  await admin({ action: 'approve_transfer', transferId: id });
  const failedPayout = t.server.govTransfers.get(id).payoutId;
  await admin({ action: 'approve_transfer', transferId: id });
  assert.strictEqual(status(id), 'paid');
  const r = await post('/api/admin/payout/retry', 'admin', { id: failedPayout });
  assert.strictEqual(r.statusCode, 409);
  assert.strictEqual(sent.length, before + 1, 'exactly one payment');
});

test('retrying or resolving a payout updates the transfer', async () => {
  const a = await fundedTransfer('Three');
  next = 'needs_completion';
  await admin({ action: 'approve_transfer', transferId: a });
  const pa = t.server.payoutRecords.get(t.server.govTransfers.get(a).payoutId);
  /* The retry route runs the real payout code: give the fake Pi the payment to complete. */
  pa.txid = 'tx_chain'; pa.paymentIdentifier = t.addPayment({ approved: true });
  assert.strictEqual((await post('/api/admin/payout/retry', 'admin', { id: pa.id })).statusCode, 200);
  assert.strictEqual(status(a), 'paid');

  const b = await fundedTransfer('Four');
  next = 'needs_review';
  await admin({ action: 'approve_transfer', transferId: b });
  const pb = t.server.payoutRecords.get(t.server.govTransfers.get(b).payoutId);
  pb.createdAt = Date.now() - 10 * 60 * 1000;
  assert.strictEqual((await post('/api/admin/payout/resolve', 'admin', { id: pb.id, outcome: 'not_sent' })).statusCode, 200);
  assert.strictEqual(status(b), 'failed');
});
