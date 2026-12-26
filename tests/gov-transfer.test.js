'use strict';
/* 3D: national-currency terms, the government receiving account, and the transfer of a FULL project. Pi Platform is a fake. */
const test = require('node:test');
const assert = require('node:assert');

process.env.ADMIN_PI_USERNAMES = 'user_admin';
const { loadServer } = require('../testlib/pi-fake');
const t = loadServer({ network: 'testnet', database: true, catalog: [] });
test.before(() => t.ready());

const post = (route, uid, body) => t.call('POST', route, { uid, body });
const admin = (body) => post('/api/admin/gov', 'admin', body);
let orgId, pid, transferId, payoutCalls = [];

t.server.testHooks.payoutsEnabled = () => true;
t.server.testHooks.runPayout = async (record) => {
  payoutCalls.push(record.uid + ':' + record.amount);
  if (t.failNext) { t.failNext = false; record.status = 'failed'; record.error = 'wallet_address missing'; return record; }
  if (t.noTxidNext) { t.noTxidNext = false; record.status = 'completed'; record.txid = null; return record; }
  record.status = 'completed'; record.txid = 'tx_' + payoutCalls.length; record.attempts += 1; return record;
};

async function setup() {
  orgId = (await admin({ action: 'create_org', name: 'Ministry of Water', country: 'Rwanda' })).body.org.id;
  await admin({ action: 'add_member', orgId, username: 'user_g1', role: 'staff' });
  await admin({ action: 'add_member', orgId, username: 'user_g2', role: 'admin' });
  await admin({ action: 'record_agreement', orgId, agreementRef: 'A1', signedOn: '2027-01-01' });
  await post('/api/gov/agreement/accept', 'g2', { agreementRef: 'A1' });
}

test('only the platform admin sets an indicative rate; the input is checked', async () => {
  await setup();
  assert.strictEqual((await post('/api/admin/gov', 'g2', { action: 'set_rate', currency: 'RWF', localPerPi: 2500, asOf: '2027-01-01' })).statusCode, 403);
  assert.strictEqual((await admin({ action: 'set_rate', currency: 'R', localPerPi: 2500, asOf: '2027-01-01' })).statusCode, 400);
  assert.strictEqual((await admin({ action: 'set_rate', currency: 'RWF', localPerPi: 0, asOf: '2027-01-01' })).statusCode, 400);
  const ok = await admin({ action: 'set_rate', currency: 'rwf', localPerPi: 2500, asOf: '2027-01-01' });
  assert.strictEqual(ok.statusCode, 200);
  assert.strictEqual(ok.body.rate.source, 'indicative');
});

test('a project in national currency is converted to Pi; without a rate it is refused', async () => {
  const noRate = await post('/api/gov/project', 'g1', { title: 'X', currency: 'KES', targetLocal: 1000, minLocal: 10, maxLocal: 100 });
  assert.strictEqual(noRate.statusCode, 400);
  const r = await post('/api/gov/project', 'g1', { title: 'Well', currency: 'RWF', targetLocal: 250000, minLocal: 25000, maxLocal: 62500 });
  assert.strictEqual(r.statusCode, 200, JSON.stringify(r.body));
  const p = r.body.project;
  assert.strictEqual(p.target, 100); assert.strictEqual(p.minStake, 10); assert.strictEqual(p.maxCap, 25);
  assert.strictEqual(p.currency, 'RWF'); assert.strictEqual(p.rate.localPerPi, 2500);
  pid = p.id;
  /* the 25% rule still applies after conversion */
  const bad = await post('/api/gov/project', 'g1', { title: 'Y', currency: 'RWF', targetLocal: 250000, minLocal: 25000, maxLocal: 200000 });
  assert.strictEqual(bad.statusCode, 400);
});

test('approval fixes the Pi target with the rate of that day, then it is frozen', async () => {
  await post('/api/gov/project/submit', 'g2', { id: pid });
  await admin({ action: 'set_rate', currency: 'RWF', localPerPi: 5000, asOf: '2027-02-01', source: 'market' });
  const a = await admin({ action: 'approve_project', projectId: pid });
  assert.strictEqual(a.statusCode, 200);
  assert.strictEqual(a.body.project.target, 50);
  assert.strictEqual(a.body.project.rate.localPerPi, 5000);
  /* money terms stay frozen */
  const edit = await post('/api/gov/project', 'g2', { id: pid, title: 'Well 2', currency: 'RWF', targetLocal: 1, minLocal: 1, maxLocal: 1 });
  assert.strictEqual(edit.body.project.target, 50);
  const tr = (await t.call('GET', '/api/tracker')).body.projects[0];
  assert.strictEqual(tr.currency, 'RWF'); assert.strictEqual(tr.targetLocal, 250000); assert.strictEqual(tr.settlement.state, 'none');
});

test('receiving account: only a government admin submits it, only the platform admin approves it', async () => {
  assert.strictEqual((await post('/api/gov/receiver', 'g1', { username: 'rep_r1' })).statusCode, 403, 'staff cannot');
  assert.strictEqual((await post('/api/gov/receiver', 'g2', { username: 'bad name!' })).statusCode, 400);
  assert.strictEqual((await post('/api/gov/receiver', 'g2', { username: '@user_r1' })).statusCode, 200);
  assert.strictEqual((await post('/api/admin/gov', 'g2', { action: 'approve_receiver', orgId })).statusCode, 403, 'a government cannot approve its own account');
  assert.strictEqual((await admin({ action: 'approve_receiver', orgId })).statusCode, 409, 'the Pioneer has not signed in yet');
  await post('/api/gov/me', 'r1', {});
  const ok = await admin({ action: 'approve_receiver', orgId });
  assert.strictEqual(ok.statusCode, 200);
  assert.strictEqual(ok.body.receiver.status, 'approved');
  assert.ok(!('uid' in ok.body.receiver), 'uid is not exposed');
});

test('no transfer before the project is FULL; then staff request, only the platform admin approves', async () => {
  assert.strictEqual((await post('/api/gov/transfer', 'g1', { projectId: pid })).statusCode, 409, 'approved but not full');
  await admin({ action: 'open_funding', projectId: pid });
  const entry = t.server.projectCatalog.get(pid);
  entry.raised = entry.target; t.server.syncGovCatalog();
  const req = await post('/api/gov/transfer', 'g1', { projectId: pid });
  assert.strictEqual(req.statusCode, 200, JSON.stringify(req.body));
  assert.strictEqual(req.body.transfer.amount, 50);
  transferId = req.body.transfer.id;
  assert.strictEqual((await post('/api/gov/transfer', 'g1', { projectId: pid })).statusCode, 409, 'no second request');
  assert.strictEqual((await post('/api/admin/gov', 'g2', { action: 'approve_transfer', transferId })).statusCode, 403);
  assert.strictEqual(payoutCalls.length, 0, 'nothing is sent before approval');
  assert.strictEqual((await t.call('GET', '/api/tracker')).body.projects[0].settlement.state, 'requested');
});

test('a failed payment is NOT marked paid; a retry pays once and records the txid', async () => {
  t.failNext = true;
  const f = await admin({ action: 'approve_transfer', transferId });
  assert.strictEqual(f.statusCode, 502);
  assert.strictEqual(f.body.transfer.status, 'failed');
  assert.strictEqual(f.body.transfer.txid, null);
  const ok = await admin({ action: 'approve_transfer', transferId });
  assert.strictEqual(ok.statusCode, 200);
  assert.strictEqual(ok.body.transfer.status, 'paid');
  assert.ok(ok.body.transfer.txid);
  assert.strictEqual(payoutCalls.filter(c => c === 'r1:50').length, 2, 'one failed attempt and one completed');
  const again = await admin({ action: 'approve_transfer', transferId });
  assert.strictEqual(again.statusCode, 409, 'paid transfers cannot be approved again');
  assert.strictEqual(payoutCalls.length, 2);
  const tr = (await t.call('GET', '/api/tracker')).body.projects[0];
  assert.strictEqual(tr.settlement.state, 'paid');
  assert.ok(tr.settlement.txid);
});

test('the changes are in the history and survive a database round trip', async () => {
  const actions = Array.from(t.server.changeLog.values()).map(c => c.action);
  for (const a of ['rate_set', 'receiver_submitted', 'approve_receiver', 'transfer_requested', 'approve_transfer']) assert.ok(actions.includes(a), a);
  await t.server.dbFlush();
  const kinds = new Set(t.db.writes.map(w => w.kind));
  assert.ok(kinds.has('transfer') && kinds.has('rate'));
});

test('a "completed" payment WITHOUT a transaction id is never shown as paid', async () => {
  const id = (await post('/api/gov/project', 'g1', { title: 'Second', target: 100, minStake: 10, maxCap: 25 })).body.project.id;
  await post('/api/gov/project/submit', 'g2', { id });
  await admin({ action: 'approve_project', projectId: id });
  await admin({ action: 'open_funding', projectId: id });
  const e = t.server.projectCatalog.get(id); e.raised = e.target; t.server.syncGovCatalog();
  const tr = (await post('/api/gov/transfer', 'g1', { projectId: id })).body.transfer;
  t.noTxidNext = true;
  const r = await admin({ action: 'approve_transfer', transferId: tr.id });
  assert.notStrictEqual(r.body.transfer.status, 'paid');
  assert.strictEqual(r.body.transfer.status, 'needs_review');
  assert.strictEqual((await admin({ action: 'approve_transfer', transferId: tr.id })).statusCode, 409, 'under review: not approvable again');
});
