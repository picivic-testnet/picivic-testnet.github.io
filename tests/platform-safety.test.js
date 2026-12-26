'use strict';
/* Agreement acceptance, no self-approval, and the restored civic records. Run: node --test tests/platform-safety.test.js */
const test = require('node:test');
const assert = require('node:assert');
process.env.HEIR_ENCRYPTION_KEY = 'test-only-key-0123456789abcdef0123456789';
process.env.ADMIN_PI_USERNAMES = 'user_admin';
const { loadServer } = require('../testlib/pi-fake');
const t = loadServer({ network: 'mainnet', database: true });
test.before(() => t.ready());

const post = (route, uid, body) => t.call('POST', route, { uid, body });
const admin = body => post('/api/admin/gov', 'admin', body);
let orgId;

test('a receiving account needs the government admin to accept the agreement first', async () => {
  orgId = (await admin({ action: 'create_org', name: 'Ministry', country: 'Rwanda' })).body.org.id;
  await admin({ action: 'add_member', orgId, username: 'user_g1', role: 'staff' });
  await admin({ action: 'add_member', orgId, username: 'user_g2', role: 'admin' });
  await admin({ action: 'record_agreement', orgId, agreementRef: 'AGR-1', signedOn: '2027-01-01' });
  assert.strictEqual((await post('/api/gov/receiver', 'g2', { username: 'user_r1' })).statusCode, 409);
  assert.strictEqual((await post('/api/gov/agreement/accept', 'g1', { agreementRef: 'AGR-1' })).statusCode, 403, 'staff cannot');
  assert.strictEqual((await post('/api/gov/agreement/accept', 'g2', { agreementRef: 'OTHER' })).statusCode, 409);
  const ok = await post('/api/gov/agreement/accept', 'g2', { agreementRef: 'AGR-1' });
  assert.strictEqual(ok.statusCode, 200);
  assert.strictEqual(ok.body.org.agreement.acceptedBy, 'user_g2');
  assert.strictEqual((await post('/api/gov/receiver', 'g2', { username: 'user_r1' })).statusCode, 200);
});

test('a platform admin who belongs to the organisation cannot approve its account', async () => {
  await admin({ action: 'add_member', orgId, username: 'user_admin', role: 'staff' });
  await post('/api/verify', 'r1', {});
  assert.strictEqual((await admin({ action: 'approve_receiver', orgId })).statusCode, 403);
  await admin({ action: 'remove_member', orgId, username: 'user_admin' });
  assert.strictEqual((await admin({ action: 'approve_receiver', orgId })).statusCode, 200);
});

test('the organisation sees its own history, without Pi user IDs', async () => {
  const me = (await post('/api/gov/me', 'g1', {})).body;
  assert.ok(me.activity.some(a => a.action === 'agreement_accepted'));
  assert.ok(me.activity.every(a => !('uid' in a) && !('username' in a)));
});

test('a vote is counted once per Pioneer and is not reported saved when the database fails', async () => {
  t.db.failWrites = true;
  assert.strictEqual((await post('/api/civic/vote', 'p1', { ballotId: 'b1', choice: 'CITIZEN' })).statusCode, 503);
  t.db.failWrites = false;
  const first = await post('/api/civic/vote', 'p1', { ballotId: 'b1', choice: 'CITIZEN' });
  assert.strictEqual(first.statusCode, 200);
  assert.strictEqual(first.body.saved, true);
  assert.strictEqual((await post('/api/civic/vote', 'p1', { ballotId: 'b1', choice: 'STATE' })).statusCode, 409);
});

test('family records stay closed on Mainnet', async () => {
  const r = await post('/api/civic/heirs', 'p1', { name: 'A', rel: 'Child', share: 10 });
  assert.notStrictEqual(r.statusCode, 200);
});
