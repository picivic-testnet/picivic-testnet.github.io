'use strict';
/* 3C: an approved government project is payable only after the platform admin opens funding. */
const test = require('node:test');
const assert = require('node:assert');

process.env.ADMIN_PI_USERNAMES = 'user_admin';
const { loadServer } = require('../testlib/pi-fake');
const t = loadServer({ network: 'testnet', database: true, catalog: [] });
test.before(() => t.ready());

const post = (route, uid, body) => t.call('POST', route, { uid, body });
const admin = (body) => post('/api/admin/gov', 'admin', body);
let orgId, pid;

async function approvedProject() {
  const org = (await admin({ action: 'create_org', name: 'Ministry', country: 'Rwanda' })).body.org.id;
  await admin({ action: 'add_member', orgId: org, username: 'user_g1', role: 'staff' });
  await admin({ action: 'add_member', orgId: org, username: 'user_g2', role: 'admin' });
  await admin({ action: 'record_agreement', orgId: org, agreementRef: 'A1', signedOn: '2027-01-01' });
  const id = (await post('/api/gov/project', 'g1', { title: 'Well', target: 100, minStake: 10, maxCap: 25 })).body.project.id;
  await post('/api/gov/project/submit', 'g2', { id });
  await admin({ action: 'approve_project', projectId: id });
  return { org, id };
}

test('approved but funding not opened: contributions are refused', async () => {
  ({ org: orgId, id: pid } = await approvedProject());
  const before = (await t.call('GET', '/api/tracker')).body.projects[0];
  assert.strictEqual(before.funding.state, 'none');
  const pay = t.addPayment({ uid: 'p1', amount: 10, projectId: pid });
  const r = await post('/api/payments/approve', 'p1', { paymentId: pay, projectId: pid });
  assert.notStrictEqual(r.statusCode, 200);
  assert.strictEqual(r.body.approved, false);
});

test('only the platform admin opens funding, and only for an approved project', async () => {
  assert.strictEqual((await post('/api/admin/gov', 'g2', { action: 'open_funding', projectId: pid })).statusCode, 403);
  assert.strictEqual((await admin({ action: 'open_funding', projectId: 'nope' })).statusCode, 404);
  const draft = (await post('/api/gov/project', 'g1', { title: 'Draft', target: 100, minStake: 10, maxCap: 25 })).body.project.id;
  assert.strictEqual((await admin({ action: 'open_funding', projectId: draft })).statusCode, 409);
  const ok = await admin({ action: 'open_funding', projectId: pid });
  assert.strictEqual(ok.statusCode, 200);
  assert.strictEqual(ok.body.funding.state, 'open');
});

test('once open, the normal payment checks apply: minimum, per-person cap, approval', async () => {
  const low = t.addPayment({ uid: 'p1', amount: 5, projectId: pid });
  assert.notStrictEqual((await post('/api/payments/approve', 'p1', { paymentId: low, projectId: pid })).statusCode, 200, 'below minimum');
  const high = t.addPayment({ uid: 'p1', amount: 30, projectId: pid });
  assert.notStrictEqual((await post('/api/payments/approve', 'p1', { paymentId: high, projectId: pid })).statusCode, 200, 'above per-person cap (25% of target)');
  const good = t.addPayment({ uid: 'p1', amount: 20, projectId: pid });
  const r = await post('/api/payments/approve', 'p1', { paymentId: good, projectId: pid });
  assert.strictEqual(r.statusCode, 200);
  assert.strictEqual(r.body.approved, true);
  const pp = t.piPayments.get(good);
  pp.status.developer_approved = true; pp.status.transaction_verified = true; pp.transaction = { txid: 'tx1', verified: true };
  await t.server.finishPayment(good, 'tx1', { uid: 'p1', username: 'user_p1' }, pid);
  const view = (await t.call('GET', '/api/tracker')).body.projects[0];
  assert.strictEqual(view.funding.raised, 20);
  assert.strictEqual(view.funding.state, 'open');
});

test('closing funding or suspending the organisation stops new contributions at once', async () => {
  await admin({ action: 'close_funding', projectId: pid });
  const p2 = t.addPayment({ uid: 'p2', amount: 10, projectId: pid });
  assert.notStrictEqual((await post('/api/payments/approve', 'p2', { paymentId: p2, projectId: pid })).statusCode, 200);
  assert.strictEqual((await t.call('GET', '/api/tracker')).body.projects[0].funding.state, 'closed');
  await admin({ action: 'open_funding', projectId: pid });
  await admin({ action: 'suspend', orgId, reason: 't' });
  const p3 = t.addPayment({ uid: 'p3', amount: 10, projectId: pid });
  assert.notStrictEqual((await post('/api/payments/approve', 'p3', { paymentId: p3, projectId: pid })).statusCode, 200, 'suspended organisation');
  await admin({ action: 'reactivate', orgId });
  const p4 = t.addPayment({ uid: 'p4', amount: 10, projectId: pid });
  assert.strictEqual((await post('/api/payments/approve', 'p4', { paymentId: p4, projectId: pid })).statusCode, 200, 'reactivated: open again');
});

test('opening and closing are written to the change history', async () => {
  const actions = Array.from(t.server.changeLog.values()).map(c => c.action);
  assert.ok(actions.includes('open_funding') && actions.includes('close_funding'));
});

test('a government member sees the funding state of their own projects', async () => {
  const me = (await post('/api/gov/me', 'g1', {})).body;
  const p = me.projects.find(x => x.id === pid);
  assert.ok(p.funding && ['none', 'open', 'closed', 'full'].includes(p.funding.state));
  assert.strictEqual(p.funding.target, 100);
});
