'use strict';
/* Government agreement (send, sign, scan, approve), help desk and notices. */
const test = require('node:test');
const assert = require('node:assert');
process.env.ADMIN_PI_USERNAMES = 'user_admin';
const { loadServer } = require('../testlib/pi-fake');
const t = loadServer({ network: 'testnet', database: true, catalog: [] });
t.server.testHooks.legacyAgreement = false;
test.before(() => t.ready());

const post = (route, uid, body) => t.call('POST', route, { uid, body });
const admin = body => post('/api/admin/gov', 'admin', body);
const terms = { effectiveDate: '2027-01-01', termMonths: 24, platformRep: 'Founder', governingLaw: 'the laws of Rwanda' };
const form = { signatoryName: 'A B', signatoryTitle: 'Minister', officialEmail: 'a@b.rw', phone: '+250', address: 'Kigali', receivingPiUsername: 'user_g2', supportingDocuments: 'Letter of authority; ID of signatory', declarations: { signed: true, authority: true, accurate: true } };
const pdf = Buffer.from('%PDF-1.4 signed').toString('base64');
const project = { title: 'Well', target: 100, minStake: 5, maxCap: 25 };
let orgId, ref;

test('the old shortcut that activated an organisation without a signed scan is closed', async () => {
  orgId = (await admin({ action: 'create_org', name: 'Ministry', country: 'Rwanda' })).body.org.id;
  assert.strictEqual((await admin({ action: 'record_agreement', orgId, agreementRef: 'X', signedOn: '2027-01-01' })).statusCode, 410);
});

test('only the platform admin sends; a government admin account must exist', async () => {
  assert.strictEqual((await admin(Object.assign({ action: 'contract_send', orgId }, terms))).statusCode, 409);
  await admin({ action: 'add_member', orgId, username: 'user_g1', role: 'staff' });
  await admin({ action: 'add_member', orgId, username: 'user_g2', role: 'admin' });
  assert.strictEqual((await post('/api/admin/gov', 'g2', Object.assign({ action: 'contract_send', orgId }, terms))).statusCode, 403);
  const sent = await admin(Object.assign({ action: 'contract_send', orgId }, terms));
  assert.strictEqual(sent.statusCode, 200, JSON.stringify(sent.body));
  ref = sent.body.contract.ref;
});

test('no project can be registered before approval', async () => {
  assert.strictEqual((await post('/api/gov/project', 'g2', project)).statusCode, 403);
});

test('the scan must come from the government admin, with a full form and a real PDF or image', async () => {
  const good = { ref, form, fileName: 's.pdf', fileBase64: pdf };
  assert.strictEqual((await post('/api/gov/contract/submit', 'g1', good)).statusCode, 403);
  assert.strictEqual((await post('/api/gov/contract/submit', 'g2', good)).statusCode, 409, 'cannot submit before confirming receipt');
  assert.strictEqual((await post('/api/gov/contract/receive', 'g1', { ref })).statusCode, 403, 'staff cannot confirm receipt');
  assert.strictEqual((await post('/api/gov/contract/receive', 'g2', { ref: 'wrong' })).statusCode, 409);
  const rec = await post('/api/gov/contract/receive', 'g2', { ref });
  assert.strictEqual(rec.statusCode, 200);
  assert.strictEqual(rec.body.contract.status, 'received');
  assert.ok(rec.body.contract.receivedAt && rec.body.contract.receivedBy === 'user_g2');
  assert.strictEqual((await post('/api/gov/contract/submit', 'g2', Object.assign({}, good, { form: {} }))).statusCode, 400);
  assert.strictEqual((await post('/api/gov/contract/submit', 'g2', Object.assign({}, good, { fileBase64: Buffer.from('<html>hello</html>').toString('base64') }))).statusCode, 400);
  assert.strictEqual((await post('/api/gov/contract/submit', 'g2', Object.assign({}, good, { form: Object.assign({}, form, { declarations: { signed: true, authority: true, accurate: false } }) }))).statusCode, 400, 'all declarations required');
  assert.strictEqual((await post('/api/gov/contract/submit', 'g2', Object.assign({}, good, { form: Object.assign({}, form, { receivingPiUsername: '' }) }))).statusCode, 400);
  t.db.failWrites = true;
  assert.strictEqual((await post('/api/gov/contract/submit', 'g2', good)).statusCode, 503);
  t.db.failWrites = false;
  assert.strictEqual((await post('/api/gov/contract/submit', 'g2', good)).statusCode, 200);
  assert.strictEqual((await post('/api/gov/project', 'g2', project)).statusCode, 403, 'still not active');
});

test('the admin can read the scan, return it, and approve the corrected one', async () => {
  assert.strictEqual((await admin({ action: 'contract_file', orgId })).body.base64, pdf);
  assert.strictEqual((await admin({ action: 'contract_return', orgId, ref })).statusCode, 400, 'reason required');
  assert.strictEqual((await admin({ action: 'contract_return', orgId, ref, reason: 'No stamp' })).statusCode, 200);
  assert.strictEqual((await post('/api/gov/contract/submit', 'g2', { ref, form, fileName: 's.pdf', fileBase64: pdf })).statusCode, 409, 'a returned agreement must be received again');
  await post('/api/gov/contract/receive', 'g2', { ref });
  await post('/api/gov/contract/submit', 'g2', { ref, form, fileName: 's.pdf', fileBase64: pdf });
  assert.strictEqual((await post('/api/admin/gov', 'g2', { action: 'contract_approve', orgId, ref })).statusCode, 403);
  const ok = await admin({ action: 'contract_approve', orgId, ref });
  assert.strictEqual(ok.statusCode, 200, JSON.stringify(ok.body));
  assert.strictEqual(ok.body.org.status, 'active');
  assert.ok(ok.body.org.contract.approvedAt && /^CL-AGR-/.test(ok.body.org.contract.docNo), 'approval date and document number are recorded');
  assert.strictEqual((await post('/api/gov/project', 'g2', project)).statusCode, 200);
});

test('a platform admin who belongs to the organisation cannot approve its agreement', async () => {
  const id = (await admin({ action: 'create_org', name: 'Other', country: 'Kenya' })).body.org.id;
  await admin({ action: 'add_member', orgId: id, username: 'user_admin', role: 'admin' });
  const r = (await admin(Object.assign({ action: 'contract_send', orgId: id }, terms))).body.contract.ref;
  await post('/api/gov/contract/receive', 'admin', { ref: r });
  await post('/api/gov/contract/submit', 'admin', { ref: r, form, fileName: 's.pdf', fileBase64: pdf });
  assert.strictEqual((await admin({ action: 'contract_approve', orgId: id, ref: r })).statusCode, 403);
});

test('help desk: only the sender sees the request; only the admin replies', async () => {
  const sent = await post('/api/support/send', 'p1', { subject: 'Help', message: 'Question' });
  assert.strictEqual(sent.statusCode, 200);
  assert.strictEqual((await post('/api/support/mine', 'p2', {})).body.tickets.length, 0);
  assert.strictEqual((await post('/api/admin/gov', 'p1', { action: 'ticket_reply', ticketId: sent.body.ticket.id, reply: 'x' })).statusCode, 403);
  await admin({ action: 'ticket_reply', ticketId: sent.body.ticket.id, reply: 'Answer' });
  assert.strictEqual((await post('/api/support/mine', 'p1', {})).body.tickets[0].reply, 'Answer');
});

test('notices reach only their audience', async () => {
  await admin({ action: 'publish_notice', title: 'G', body: 'for governments', audience: 'governments' });
  await admin({ action: 'publish_notice', title: 'A', body: 'for all', audience: 'all' });
  assert.deepStrictEqual((await t.call('GET', '/api/notices', {})).body.notices.map(n => n.title), ['A']);
  assert.strictEqual((await post('/api/gov/me', 'g2', {})).body.notices.length, 2);
});
