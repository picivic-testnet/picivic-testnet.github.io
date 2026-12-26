'use strict';
/* Regression tests for the December 2026 audit (H2-H6, M1-M4, L1, L2). Fake Pi, Stellar and database. */
const test = require('node:test');
const assert = require('node:assert');
const Module = require('module');

process.env.ADMIN_PI_USERNAMES = 'user_admin';
process.env.ADMIN_PI_UIDS = 'admin';
process.env.DAILY_PAYOUT_CAP_PI = '15';
const { loadServer } = require('../testlib/pi-fake');
const t = loadServer({ network: 'testnet', database: true, catalog: [], seed: 'SFAKE' });

/* Fake Stellar: mode 'reject' = Horizon says no, 'timeout' = no answer, 'ok' = accepted. */
const chain = { mode: 'ok', submits: 0, savedBeforeSubmit: null };
class Server {
  loadAccount() { return { balances: [] }; }
  fetchBaseFee() { return 100; }
  fetchTimebounds() { return {}; }
  async submitTransaction() {
    chain.submits++;
    chain.savedBeforeSubmit = t.db.writes.some(w => w.kind === 'payout' && w.data.status === 'sending' && w.data.paymentIdentifier);
    if (chain.mode === 'reject') throw Object.assign(new Error('rejected'), { response: { data: {} } });
    if (chain.mode === 'timeout') throw new Error('timeout');
    return { id: 'chain_tx_' + chain.submits };
  }
}
class Builder { addOperation() { return this; } addMemo() { return this; } build() { return { sign() {} }; } }
const sdk = {
  Keypair: { fromSecret: () => ({ publicKey: () => 'GFAKE' }) }, Server, TransactionBuilder: Builder,
  Operation: { payment: x => x }, Asset: { native: () => 'XLM' }, Memo: { text: x => x }
};
const load = Module._load;
Module._load = function (request) {
  if (request === 'stellar-sdk' || request === '@stellar/stellar-sdk') return sdk;
  return load.apply(this, arguments);
};
const axios = require('axios');
const fakePost = axios.post;
let a2u = 0;
axios.post = (url, body) => {
  if (/\/payments$/.test(url)) return Promise.resolve({ data: { identifier: 'a2u_' + (++a2u), to_address: 'GDEST' } });
  if (/\/payments\/a2u_[^/]+\/(cancel|complete)$/.test(url)) return Promise.resolve({ data: {} });
  return fakePost(url, body);
};

test.before(() => t.ready());

const post = (route, uid, body) => t.call('POST', route, { uid, body });
const admin = body => post('/api/admin/gov', 'admin', body);
const funding = async id => (await t.call('GET', '/api/tracker')).body.projects.find(p => p.id === id).funding;

async function openProject() {
  const orgId = (await admin({ action: 'create_org', name: 'M' + Math.random(), country: 'Rwanda' })).body.org.id;
  await admin({ action: 'add_member', orgId, username: 'user_s' + orgId, role: 'staff' });
  await admin({ action: 'add_member', orgId, username: 'user_g' + orgId, role: 'admin' });
  await admin({ action: 'record_agreement', orgId, agreementRef: 'A', signedOn: '2027-01-01' });
  const id = (await post('/api/gov/project', 's' + orgId, { title: 'Well', target: 100, minStake: 1, maxCap: 25 })).body.project.id;
  await post('/api/gov/project/submit', 'g' + orgId, { id });
  await admin({ action: 'approve_project', projectId: id });
  await admin({ action: 'open_funding', projectId: id });
  return { orgId, id };
}
function sign(pay) {
  const p = t.piPayments.get(pay);
  p.status.transaction_verified = true;
  p.transaction = { txid: 'tx_' + pay, verified: true };
}
async function approve(uid, projectId, amount) {
  const pay = t.addPayment({ uid, amount, projectId });
  const res = await post('/api/payments/approve', uid, { paymentId: pay, projectId });
  return { pay, res };
}

test('H2: a signed payment is still recorded after funding closes', async () => {
  const { id } = await openProject();
  const { pay } = await approve('p1', id, 20);
  sign(pay);
  await admin({ action: 'close_funding', projectId: id });
  const done = await post('/api/payments/complete', 'p1', { paymentId: pay, txid: 'tx_' + pay, projectId: id });
  assert.strictEqual(done.statusCode, 200);
  assert.strictEqual((await funding(id)).raised, 20);
  assert.strictEqual((await funding(id)).state, 'closed');
  assert.notStrictEqual((await approve('p2', id, 10)).res.statusCode, 200, 'closed projects still refuse new money');
});

test('H3: a closed project keeps its totals when the catalog is rebuilt', async () => {
  const { id } = await openProject();
  const { pay } = await approve('p1', id, 25);
  sign(pay);
  await post('/api/payments/complete', 'p1', { paymentId: pay, txid: 'tx_' + pay, projectId: id });
  await admin({ action: 'close_funding', projectId: id });
  t.server.projectCatalog.delete(id); /* what a restart does */
  t.server.syncGovCatalog();
  assert.strictEqual((await funding(id)).raised, 25);
  await admin({ action: 'open_funding', projectId: id });
  assert.strictEqual((await funding(id)).raised, 25);
});

test('H6: old unsigned approvals are cancelled and free the project', async () => {
  const { id } = await openProject();
  const held = [];
  for (const uid of ['a', 'b', 'c', 'd']) held.push((await approve(uid, id, 25)).pay);
  assert.strictEqual((await approve('real', id, 25)).res.statusCode, 409, 'fresh reservations hold');
  for (const pay of held) t.server.paymentRecords.get(pay).reservedAt -= 31 * 60 * 1000;
  assert.strictEqual((await approve('real', id, 25)).res.statusCode, 200);
  assert.strictEqual(t.piPayments.get(held[0]).status.cancelled, true);
});

test('H4 and M4: saved before sending, and overlapping retries broadcast once', async () => {
  chain.mode = 'reject';
  const first = await post('/api/admin/payout', 'admin', { uid: 'z', amount: 10 });
  assert.strictEqual(first.body.payout.status, 'failed');
  assert.strictEqual(chain.savedBeforeSubmit, true);
  chain.mode = 'timeout';
  const before = chain.submits;
  const id = first.body.payout.id;
  const both = await Promise.all([post('/api/admin/payout/retry', 'admin', { id }), post('/api/admin/payout/retry', 'admin', { id })]);
  assert.strictEqual(chain.submits - before, 1);
  assert.deepStrictEqual(both.map(r => r.statusCode).sort(), [409, 502]);

  const early = await post('/api/admin/payout/resolve', 'admin', { id, outcome: 'not_sent' });
  assert.strictEqual(early.statusCode, 409, 'too soon to decide');
  t.server.payoutRecords.get(id).sentAt -= 6 * 60 * 1000;
  const late = await post('/api/admin/payout/resolve', 'admin', { id, outcome: 'not_sent' });
  assert.strictEqual(late.body.payout.status, 'failed');
});

test('L2: retrying cannot pass the daily limit', async () => {
  chain.mode = 'ok';
  const failed = Array.from(t.server.payoutRecords.values()).find(r => r.status === 'failed');
  assert.strictEqual((await post('/api/admin/payout', 'admin', { uid: 'y', amount: 10 })).statusCode, 200);
  assert.strictEqual((await post('/api/admin/payout/retry', 'admin', { id: failed.id })).statusCode, 429);
});

test('M1: the admin username with another uid is refused', async () => {
  const res = await t.call('POST', '/api/admin/gov', { uid: 'admin', body: { action: 'list' } });
  assert.strictEqual(res.statusCode, 200);
  const known = t.server.knownUsers;
  assert.ok(known.has('admin'));
  /* The fake Pi builds the username from the uid, so a different uid needs its own /me answer. */
  const get = axios.get;
  axios.get = (url, cfg) => /\/me$/.test(url) ? Promise.resolve({ data: { uid: 'intruder', username: 'user_admin' } }) : get(url, cfg);
  const other = await post('/api/admin/payout', 'x', { uid: 'y', amount: 1 });
  axios.get = get;
  assert.strictEqual(other.statusCode, 403);
});

test('M2, M3, L1: verified rows are final and the admin name is not public', async () => {
  const { orgId, id } = await openProject();
  assert.strictEqual((await post('/api/gov/project', 's' + orgId, { id, title: 'Other' })).statusCode, 403);
  const row = (await post('/api/gov/spending', 's' + orgId, { projectId: id, date: '2027-03-01', amount: 5, purpose: 'x' })).body.project.spending[0];
  const verify = by => admin({ action: 'verify_spending', projectId: id, spendingId: row.id, by });
  assert.strictEqual((await verify('Auditor')).statusCode, 200);
  assert.strictEqual((await verify('Someone else')).statusCode, 409);
  const pub = (await t.call('GET', '/api/tracker')).body.projects.find(p => p.id === id);
  assert.strictEqual(pub.spending[0].verification.by, 'Auditor');
  assert.strictEqual(JSON.stringify(pub).includes('user_admin'), false);
});

test('H5: with the database failing, nothing is reported as saved', async () => {
  t.db.failWrites = true;
  const res = await admin({ action: 'create_org', name: 'Z', country: 'Kenya' });
  assert.strictEqual(res.statusCode, 503);
  const next = await admin({ action: 'create_org', name: 'Z2', country: 'Kenya' });
  assert.strictEqual(next.body.code, 'STORAGE_UNAVAILABLE');
});
