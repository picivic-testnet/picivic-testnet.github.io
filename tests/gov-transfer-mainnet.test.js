'use strict';
/* 3D: on Mainnet nothing is sent to a government unless MAINNET_TRANSFERS_ENABLED=true. */
const test = require('node:test');
const assert = require('node:assert');
process.env.ADMIN_PI_USERNAMES = 'user_admin';
delete process.env.MAINNET_TRANSFERS_ENABLED;
delete process.env.MAINNET_RETURNS_ENABLED;
const { loadServer } = require('../testlib/pi-fake');
const t = loadServer({ network: 'mainnet', database: true, catalog: [] });
test.before(() => t.ready());
const post = (route, uid, body) => t.call('POST', route, { uid, body });
const admin = (body) => post('/api/admin/gov', 'admin', body);
let sent = 0;
t.server.testHooks.payoutsEnabled = () => true;
t.server.testHooks.runPayout = async (r) => { sent++; r.status = 'completed'; r.txid = 'x'; return r; };

test('Mainnet: approving a transfer is refused while the switch is off, and nothing is sent', async () => {
  const orgId = (await admin({ action: 'create_org', name: 'M', country: 'Rwanda' })).body.org.id;
  await admin({ action: 'add_member', orgId, username: 'user_g2', role: 'admin' });
  await admin({ action: 'record_agreement', orgId, agreementRef: 'A', signedOn: '2027-01-01' });
  await post('/api/gov/agreement/accept', 'g2', { agreementRef: 'A' });
  const id = (await post('/api/gov/project', 'g2', { title: 'W', target: 100, minStake: 10, maxCap: 25 })).body.project.id;
  await post('/api/gov/project/submit', 'g2', { id });
  await admin({ action: 'approve_project', projectId: id });
  await admin({ action: 'open_funding', projectId: id });
  await post('/api/gov/receiver', 'g2', { username: 'user_r1' });
  await post('/api/gov/me', 'r1', {});
  await admin({ action: 'approve_receiver', orgId });
  const e = t.server.projectCatalog.get(id); e.raised = e.target; t.server.syncGovCatalog();
  const tr = (await post('/api/gov/transfer', 'g2', { projectId: id })).body.transfer;
  const r = await admin({ action: 'approve_transfer', transferId: tr.id });
  assert.strictEqual(r.statusCode, 403);
  assert.strictEqual(sent, 0);
});

test('Mainnet: sharing a confirmed return is refused while MAINNET_RETURNS_ENABLED is off', async () => {
  let n = 0; t.server.testHooks.runPayout = async (r) => { n++; r.status = 'completed'; r.txid = 'x'; return r; };
  t.server.govReturns.set('gr_x', { id: 'gr_x', projectId: 'p', orgId: 'o', amount: 10, period: '', report: 'long enough report', status: 'confirmed', shares: null, createdBy: 'x', createdAt: 1, updatedAt: 1 });
  const r = await admin({ action: 'distribute_return', returnId: 'gr_x' });
  assert.strictEqual(r.statusCode, 403);
  assert.strictEqual(n, 0);
});
