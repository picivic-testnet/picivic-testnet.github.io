'use strict';
/* v3: representative changes, own organisation account, recommendation letters, completion and certificates, documents flag. */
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
const form = { signatoryName: 'A B', signatoryTitle: 'Minister', officialEmail: 'a@b.rw', phone: '+250', address: 'Kigali', receivingPiUsername: 'user_g2', supportingDocuments: 'Letter', declarations: { signed: true, authority: true, accurate: true } };
const pdf = Buffer.from('%PDF-1.4 signed').toString('base64');
let orgId, pid, letterId;

test('set up an active organisation with an approved project', async () => {
  orgId = (await admin({ action: 'create_org', name: 'Ministry of Water', country: 'Rwanda' })).body.org.id;
  await admin({ action: 'add_member', orgId, username: 'user_g2', role: 'admin' });
  const ref = (await admin(Object.assign({ action: 'contract_send', orgId }, terms))).body.contract.ref;
  await post('/api/gov/contract/receive', 'g2', { ref });
  await post('/api/gov/contract/submit', 'g2', { ref, form, fileName: 's.pdf', fileBase64: pdf });
  assert.strictEqual((await admin({ action: 'contract_approve', orgId, ref })).statusCode, 200);
  const created = await post('/api/gov/project', 'g2', { title: 'Well', target: 100, minStake: 5, maxCap: 25 });
  assert.strictEqual(created.statusCode, 200, JSON.stringify(created.body));
  pid = created.body.project.id;
  await post('/api/gov/project/submit', 'g2', { id: pid });
  assert.strictEqual((await admin({ action: 'approve_project', projectId: pid })).statusCode, 200);
});

test('recommendation letters: only the government admin asks; only the platform admin decides', async () => {
  assert.strictEqual((await post('/api/gov/letter/request', 'p1', { purpose: 'Bank visit' })).statusCode, 403);
  assert.strictEqual((await post('/api/gov/letter/request', 'g2', { purpose: 'x' })).statusCode, 400);
  const asked = await post('/api/gov/letter/request', 'g2', { purpose: 'To show I represent the Ministry in this project' });
  assert.strictEqual(asked.statusCode, 200);
  letterId = asked.body.letter.id;
  assert.strictEqual((await post('/api/gov/mydocs', 'g2', {})).body.letters.length, 0, 'nothing to print before approval');
  assert.strictEqual((await post('/api/admin/gov', 'g2', { action: 'letter_decide', orgId, letterId, approve: true })).statusCode, 403);
  assert.strictEqual((await admin({ action: 'letter_decide', orgId, letterId, approve: false })).statusCode, 400, 'a reason is needed to decline');
  const ok = await admin({ action: 'letter_decide', orgId, letterId, approve: true });
  assert.strictEqual(ok.statusCode, 200);
  assert.match(ok.body.letter.no, /^CL-REC-/);
  assert.strictEqual((await admin({ action: 'letter_decide', orgId, letterId, approve: true })).statusCode, 409, 'decided only once');
  const mine = (await post('/api/gov/mydocs', 'g2', {})).body.letters;
  assert.strictEqual(mine.length, 1);
  assert.ok(mine[0].since, 'the date the person started representing the organisation is recorded');
  assert.strictEqual((await post('/api/gov/mydocs', 'p9', {})).body.letters.length, 0, 'others see nothing');
});

test('a project cannot be completed until the funding was paid with a transaction id', async () => {
  assert.strictEqual((await post('/api/admin/gov', 'g2', { action: 'complete_project', projectId: pid })).statusCode, 403);
  assert.strictEqual((await admin({ action: 'complete_project', projectId: pid })).statusCode, 409);
  t.server.govTransfers.set('tr_1', { id: 'tr_1', projectId: pid, orgId, status: 'sending', amount: 100, createdAt: Date.now() });
  assert.strictEqual((await admin({ action: 'complete_project', projectId: pid })).statusCode, 409, 'sending is not paid');
  t.server.govTransfers.set('tr_1', { id: 'tr_1', projectId: pid, orgId, status: 'paid', txid: 'tx_abc', amount: 100, createdAt: Date.now() });
  const done = await admin({ action: 'complete_project', projectId: pid, note: 'Handed over' });
  assert.strictEqual(done.statusCode, 200, JSON.stringify(done.body));
  assert.match(done.body.project.completion.no, /^CL-COOP-/);
  assert.strictEqual(done.body.project.completion.representatives[0].username, 'user_g2');
  assert.strictEqual((await admin({ action: 'complete_project', projectId: pid })).statusCode, 409, 'only once');
});

test('the representative at completion gets the certificate at once, even after being replaced', async () => {
  assert.strictEqual((await post('/api/gov/mydocs', 'g2', {})).body.certificates.length, 1);
  assert.strictEqual((await admin({ action: 'replace_member', orgId, oldUsername: 'user_g2', newUsername: 'user_g3', reason: 'x' })).statusCode, 400);
  assert.strictEqual((await post('/api/admin/gov', 'g2', { action: 'replace_member', orgId, oldUsername: 'user_g2', newUsername: 'user_g3', reason: 'Posted elsewhere' })).statusCode, 403);
  const r = await admin({ action: 'replace_member', orgId, oldUsername: 'user_g2', newUsername: 'user_g3', reason: 'Posted elsewhere' });
  assert.strictEqual(r.statusCode, 200, JSON.stringify(r.body));
  assert.strictEqual((await post('/api/gov/me', 'g2', {})).body.member, false, 'the old account loses the government portal');
  const me3 = (await post('/api/gov/me', 'g3', {})).body;
  assert.strictEqual(me3.member, true);
  assert.strictEqual(me3.role, 'admin');
  assert.strictEqual(me3.org.pastMembers[0].username, 'user_g2');
  assert.strictEqual(me3.org.pastMembers[0].reason, 'Posted elsewhere');
  const old = await post('/api/gov/mydocs', 'g2', {});
  assert.strictEqual(old.body.certificates.length, 1, 'the former representative keeps the certificate');
  assert.strictEqual(old.body.letters.length, 1, 'and the letter that was issued to them');
  assert.strictEqual((await post('/api/gov/mydocs', 'g3', {})).body.certificates.length, 0, 'the new representative did not represent at completion');
  assert.strictEqual((await admin({ action: 'replace_member', orgId, oldUsername: 'user_g3', newUsername: 'user_g2', reason: 'Back again' })).statusCode, 200);
});

test('an organisation with its own Pi account can represent itself', async () => {
  const r = await admin({ action: 'set_org_account', orgId, username: 'user_ministry_water', note: 'Pi account verified by Pi Network (as shown to the admin)' });
  assert.strictEqual(r.statusCode, 200);
  const me = (await post('/api/gov/me', 'ministry_water', {})).body;
  assert.strictEqual(me.member, true);
  assert.strictEqual(me.role, 'admin');
  assert.match(me.org.orgAccount.statement, /cannot see Pi verification/);
  assert.strictEqual((await post('/api/admin/gov', 'g2', { action: 'set_org_account', orgId, username: 'x' })).statusCode, 403);
  const other = (await admin({ action: 'create_org', name: 'Other', country: 'Kenya' })).body.org.id;
  assert.strictEqual((await admin({ action: 'set_org_account', orgId: other, username: 'user_ministry_water' })).statusCode, 409, 'one account, one organisation');
});

test('documents are public on Testnet; the flag is reported by /api/config', async () => {
  assert.strictEqual((await t.call('GET', '/api/config', {})).body.documentsPublic, true);
});

/* ---- v4: identity of the organisation, signatures ---- */
const PNG = 'data:image/png;base64,' + Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40, 1)]).toString('base64');
test('organisation identity and logo are validated', async () => {
  const bad = await admin({ action: 'create_org', name: 'Bad Logo Org', country: 'Kenya', logo: 'data:image/png;base64,AAAA' });
  assert.strictEqual(bad.statusCode, 400, 'a logo that is not a real PNG is refused');
  assert.strictEqual((await admin({ action: 'create_org', name: 'Bad Logo Org', country: 'Kenya', logo: 'https://evil.example/x.png' })).statusCode, 400, 'no external image links');
  assert.strictEqual((await admin({ action: 'create_org', name: 'Huge', country: 'Kenya', logo: 'data:image/png;base64,' + 'A'.repeat(170000) })).statusCode, 400);
  const ok = await admin({ action: 'create_org', name: 'Good Org', country: 'Kenya', address: 'Nairobi', email: 'x@y.ke', phone: '+254', logo: PNG });
  assert.strictEqual(ok.statusCode, 200, JSON.stringify(ok.body));
  assert.strictEqual(ok.body.org.profile.address, 'Nairobi');
  assert.strictEqual(ok.body.org.profile.logo, PNG);
  const upd = await admin({ action: 'update_org_profile', orgId: ok.body.org.id, address: 'Mombasa' });
  assert.strictEqual(upd.body.org.profile.address, 'Mombasa');
  assert.strictEqual(upd.body.org.profile.logo, PNG, 'the logo stays when only the address changes');
  assert.strictEqual((await post('/api/admin/gov', 'g2', { action: 'update_org_profile', orgId: ok.body.org.id, address: 'x' })).statusCode, 403);
});

test('Civic Legacy signs first, section 12 exists, the government sees the profile and its last login', async () => {
  const org = (await admin({ action: 'create_org', name: 'Signing Org', country: 'Ghana', address: 'Accra' })).body.org.id;
  await admin({ action: 'add_member', orgId: org, username: 'user_s1', role: 'admin' });
  const sent = await admin(Object.assign({ action: 'contract_send', orgId: org }, terms));
  assert.strictEqual(sent.statusCode, 200);
  const c = sent.body.contract;
  assert.ok(c.platformSigned && c.platformSigned.name === 'Founder' && c.platformSigned.at, 'Civic Legacy signs when it sends');
  assert.match(c.sections[c.sections.length - 1].title, /^1[12]\. Signatures$/);
  const me1 = (await post('/api/gov/me', 's1', {})).body;
  assert.strictEqual(me1.org.profile.address, 'Accra');
  assert.strictEqual(me1.lastLogin, null, 'first sign-in has no earlier login');
  const me2 = (await post('/api/gov/me', 's1', {})).body;
  assert.ok(me2.lastLogin > 0, 'the next sign-in shows the previous one');
});
