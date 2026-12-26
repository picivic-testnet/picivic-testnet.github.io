'use strict';
/* 3E: a government REPORTS a return (may be 0); the platform admin confirms; it is shared by stake. Pi Platform is a fake. */
const test = require('node:test');
const assert = require('node:assert');
process.env.ADMIN_PI_USERNAMES = 'user_admin';
const { loadServer } = require('../testlib/pi-fake');
const t = loadServer({ network: 'testnet', database: true, catalog: [] });
test.before(() => t.ready());
const post = (route, uid, body) => t.call('POST', route, { uid, body });
const admin = (body) => post('/api/admin/gov', 'admin', body);
let pid, orgId, retId; const sent = [];
t.server.testHooks.payoutsEnabled = () => true;
t.server.testHooks.runPayout = async (r) => {
  r.attempts += 1;
  if (r.kind === 'gov-return' && r.uid === 'p2' && t.failP2) { t.failP2 = false; r.status = 'failed'; r.error = 'wallet_address missing'; return r; }
  sent.push(r.kind + ':' + r.uid + ':' + r.amount); r.status = 'completed'; r.txid = 'tx' + sent.length; return r;
};
const stake = (uid, amount) => t.server.paymentRecords.set('pay_' + uid, { identifier: 'pay_' + uid, uid, projectId: pid, amount, status: 'completed' });

test('setup: a fully funded project whose funds were paid to the government', async () => {
  orgId = (await admin({ action: 'create_org', name: 'Ministry', country: 'Rwanda' })).body.org.id;
  await admin({ action: 'add_member', orgId, username: 'user_g1', role: 'staff' });
  await admin({ action: 'add_member', orgId, username: 'user_g2', role: 'admin' });
  await admin({ action: 'record_agreement', orgId, agreementRef: 'A', signedOn: '2027-01-01' });
  await post('/api/gov/agreement/accept', 'g2', { agreementRef: 'A' });
  pid = (await post('/api/gov/project', 'g1', { title: 'Well', target: 100, minStake: 10, maxCap: 25 })).body.project.id;
  await post('/api/gov/project/submit', 'g2', { id: pid });
  await admin({ action: 'approve_project', projectId: pid });
  await admin({ action: 'open_funding', projectId: pid });
  for (const u of ['p1', 'p2', 'p5']) await post('/api/gov/me', u, {});
  stake('p1', 60); stake('p2', 40); stake('p5', 0.0001);
  const e = t.server.projectCatalog.get(pid); e.raised = e.target; t.server.syncGovCatalog();
  const bad = await post('/api/gov/return', 'g2', { projectId: pid, amount: 5, report: 'First year report text' });
  assert.strictEqual(bad.statusCode, 409, 'funds not yet paid to the government');
  await post('/api/gov/receiver', 'g2', { username: 'user_r1' }); await post('/api/gov/me', 'r1', {});
  await admin({ action: 'approve_receiver', orgId });
  const tr = (await post('/api/gov/transfer', 'g1', { projectId: pid })).body.transfer;
  assert.strictEqual((await admin({ action: 'approve_transfer', transferId: tr.id })).body.transfer.status, 'paid');
});

test('only a government ADMIN reports; a report is required; zero is allowed and is public', async () => {
  assert.strictEqual((await post('/api/gov/return', 'g1', { projectId: pid, amount: 5, report: 'long enough report' })).statusCode, 403, 'staff cannot');
  assert.strictEqual((await post('/api/gov/return', 'g2', { projectId: pid, amount: -1, report: 'long enough report' })).statusCode, 400);
  assert.strictEqual((await post('/api/gov/return', 'g2', { projectId: pid, amount: 5, report: 'short' })).statusCode, 400);
  const z = await post('/api/gov/return', 'g2', { projectId: pid, amount: 0, period: '2027', report: 'No surplus this year: maintenance costs.' });
  assert.strictEqual(z.statusCode, 200);
  assert.strictEqual(z.body.return.status, 'zero');
  const pub = (await t.call('GET', '/api/tracker')).body.projects[0];
  assert.strictEqual(pub.returns[0].amount, 0);
  assert.match(pub.returns[0].report, /No surplus/);
  assert.strictEqual((await admin({ action: 'distribute_return', returnId: z.body.return.id })).statusCode, 409, 'a zero return is never shared');
});

test('sharing needs the platform admin, confirmation first, and goes by stake', async () => {
  const r = await post('/api/gov/return', 'g2', { projectId: pid, amount: 30, period: '2028', report: 'Water fees collected, net of costs.', evidence: 'txid-demo' });
  retId = r.body.return.id;
  assert.strictEqual(r.body.return.status, 'declared');
  assert.strictEqual((await admin({ action: 'distribute_return', returnId: retId })).statusCode, 409, 'not confirmed yet');
  assert.strictEqual((await post('/api/admin/gov', 'g2', { action: 'confirm_return', returnId: retId })).statusCode, 403);
  assert.strictEqual((await admin({ action: 'confirm_return', returnId: retId })).statusCode, 200);
  t.failP2 = true;
  const d = await admin({ action: 'distribute_return', returnId: retId });
  assert.strictEqual(d.statusCode, 200);
  const shares = Object.fromEntries(d.body.return.shares.map(x => [x.username, x]));
  assert.strictEqual(d.body.return.status, 'partial');
  assert.ok(Math.abs(shares.user_p1.amount - 18) < 0.001); assert.strictEqual(shares.user_p1.status, 'sent');
  assert.ok(Math.abs(shares.user_p2.amount - 12) < 0.001); assert.strictEqual(shares.user_p2.status, 'failed');
  assert.strictEqual(shares.user_p5.status, 'below_min');
  assert.ok(d.body.return.shares.reduce((a, x) => a + x.amount, 0) <= 30 + 1e-9, 'never more than the reported amount');
});

test('a retry sends ONLY the unsent share; nobody is paid twice; unreached users stay pending', async () => {
  const before = sent.length;
  const d = await admin({ action: 'distribute_return', returnId: retId });
  assert.strictEqual(sent.length, before + 1);
  assert.ok(sent[sent.length - 1].startsWith('gov-return:p2:11.99'));
  assert.strictEqual(sent.filter(x => x.startsWith('gov-return:p1')).length, 1);
  assert.strictEqual(d.body.return.sentCount, 2);
  assert.strictEqual(d.body.return.pendingCount, 1, 'the tiny share stays pending (below the minimum payout)');
  const again = await admin({ action: 'distribute_return', returnId: retId });
  assert.strictEqual(sent.length, before + 1, 'a third call sends nothing new');
  assert.ok(again.statusCode === 200 || again.statusCode === 409);
});

