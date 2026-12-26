'use strict';
/* 3A: government registry. Roles are decided by the server; Pioneers can never edit. */
const test = require('node:test');
const assert = require('node:assert');

process.env.ADMIN_PI_USERNAMES = 'user_admin';
const { loadServer } = require('../testlib/pi-fake');
const t = loadServer({ network: 'mainnet', database: true });
test.before(() => t.ready());

const post = (route, uid, body) => t.call('POST', route, { uid, body });
const admin = (body) => post('/api/admin/gov', 'admin', body);
let orgId, projectId, milestoneId, spendingId;

test('a plain Pioneer is not a government member and cannot edit anything', async () => {
  assert.deepStrictEqual((await post('/api/gov/me', 'p1', {})).body, { member: false });
  for (const [route, body] of [['/api/gov/project', { title: 'x', target: 100, minStake: 1, maxCap: 10 }], ['/api/gov/milestone', {}], ['/api/gov/spending', {}], ['/api/gov/project/submit', {}]]) {
    const r = await post(route, 'p1', body);
    assert.strictEqual(r.statusCode, 403, route);
  }
  assert.strictEqual((await post('/api/admin/gov', 'p1', { action: 'create_org', name: 'X', country: 'Y' })).statusCode, 403);
  assert.strictEqual((await t.call('POST', '/api/gov/me', {})).statusCode, 401);
});

test('Mainnet starts with no projects at all (no sample data)', async () => {
  assert.strictEqual(t.server.projectCatalog.size, 0);
  const r = await t.call('GET', '/api/tracker');
  assert.strictEqual(r.body.network, 'mainnet');
  assert.deepStrictEqual(r.body.projects, []);
});

test('platform admin enrols an organisation; it is NOT active until an agreement is recorded', async () => {
  const r = await admin({ action: 'create_org', name: 'Sample Ministry of Water', country: 'Rwanda' });
  assert.strictEqual(r.statusCode, 200);
  orgId = r.body.org.id;
  assert.strictEqual(r.body.org.status, 'applied');
  await admin({ action: 'add_member', orgId, username: '@user_g1', role: 'staff' });
  await admin({ action: 'add_member', orgId, username: 'user_g2', role: 'admin' });
  assert.strictEqual((await admin({ action: 'add_member', orgId, username: 'user_g1', role: 'staff' })).statusCode, 409);
  const early = await post('/api/gov/project', 'g1', { title: 'T', target: 100, minStake: 1, maxCap: 10 });
  assert.strictEqual(early.statusCode, 403, 'enrolled but agreement not recorded');
  assert.strictEqual((await admin({ action: 'record_agreement', orgId, agreementRef: '', signedOn: '2027-01-31' })).statusCode, 400);
  assert.strictEqual((await admin({ action: 'record_agreement', orgId, agreementRef: 'AGR-1', signedOn: '2027-02-31' })).statusCode, 400);
  const ok = await admin({ action: 'record_agreement', orgId, agreementRef: 'AGR-1', signedOn: '2027-01-31' });
  assert.strictEqual(ok.body.org.status, 'active');
});

test('government staff register a project; the Pi uid is bound on first sign-in', async () => {
  const me = await post('/api/gov/me', 'g1', {});
  assert.strictEqual(me.body.member, true);
  assert.strictEqual(me.body.role, 'staff');
  assert.strictEqual(t.server.govOrgs.get(orgId).members[0].uid, 'g1');
  assert.strictEqual((await post('/api/gov/project', 'g1', { title: 'Well', target: 1000, minStake: 10, maxCap: 300 })).statusCode, 400, 'cap above 25%');
  assert.strictEqual((await post('/api/gov/project', 'g1', { title: '', target: 1000, minStake: 10, maxCap: 250 })).statusCode, 400);
  const r = await post('/api/gov/project', 'g1', { title: 'Village <b>well</b>', sector: 'Water', description: 'd', target: 1000, minStake: 10, maxCap: 250 });
  assert.strictEqual(r.statusCode, 200);
  projectId = r.body.project.id;
  assert.strictEqual(r.body.project.status, 'draft');
  assert.ok(!/[<>]/.test(r.body.project.title), 'markup characters are stripped');
});

test('two-person rule: staff cannot submit, the government admin can; a submitted project is locked', async () => {
  assert.strictEqual((await post('/api/gov/project/submit', 'g1', { id: projectId })).statusCode, 403);
  const s = await post('/api/gov/project/submit', 'g2', { id: projectId });
  assert.strictEqual(s.body.project.status, 'submitted');
  assert.strictEqual((await post('/api/gov/project', 'g1', { id: projectId, title: 'Z', target: 1000, minStake: 10, maxCap: 250 })).statusCode, 409);
  assert.deepStrictEqual((await t.call('GET', '/api/tracker')).body.projects, [], 'not public before approval');
});

test('only the platform admin approves; then the tracker shows it, without account names', async () => {
  assert.strictEqual((await post('/api/admin/gov', 'g2', { action: 'approve_project', projectId })).statusCode, 403);
  const a = await admin({ action: 'approve_project', projectId });
  assert.strictEqual(a.body.project.status, 'approved');
  const tr = (await t.call('GET', '/api/tracker')).body;
  assert.strictEqual(tr.projects.length, 1);
  const p = tr.projects[0];
  assert.strictEqual(p.org.agreementSigned, true);
  assert.match(p.org.checkedBy, /Not verified by Pi Network/);
  assert.ok(p.history.length >= 3);
  assert.ok(!/user_/.test(JSON.stringify(tr)), 'no Pioneer account names are public');
});

test('milestones: validated, logged, and completed needs an actual date', async () => {
  assert.strictEqual((await post('/api/gov/milestone', 'g1', { projectId, title: 'Drill', planned: '2027-03-15', status: 'Completed' })).statusCode, 400);
  assert.strictEqual((await post('/api/gov/milestone', 'g1', { projectId, title: 'Drill', planned: '15/03/2027', status: 'Not started' })).statusCode, 400);
  assert.strictEqual((await post('/api/gov/milestone', 'g1', { projectId, title: 'Drill', planned: '2027-03-15', status: 'Bogus' })).statusCode, 400);
  const r = await post('/api/gov/milestone', 'g1', { projectId, title: 'Drill', planned: '2027-03-15', status: 'In progress' });
  milestoneId = r.body.project.milestones[0].id;
  const e = await post('/api/gov/milestone', 'g1', { projectId, id: milestoneId, title: 'Drill', planned: '2027-03-15', actual: '2027-03-20', status: 'Completed' });
  assert.strictEqual(e.body.project.milestones[0].actual, '2027-03-20');
  const edits = Array.from(t.server.changeLog.values()).filter(c => c.entity === 'milestone');
  assert.strictEqual(edits.length, 2);
  assert.strictEqual(edits[1].before.status, 'In progress');
  assert.strictEqual(edits[1].after.status, 'Completed');
});

test('spending: validated; platform admin verifies; a verified row is frozen', async () => {
  assert.strictEqual((await post('/api/gov/spending', 'g1', { projectId, date: '2027-03-01', amount: -5, purpose: 'x' })).statusCode, 400);
  const r = await post('/api/gov/spending', 'g1', { projectId, date: '2027-03-01', amount: 12.5, purpose: 'Survey', evidence: 'receipt-1' });
  spendingId = r.body.project.spending[0].id;
  assert.strictEqual(r.body.project.spending[0].verification, null);
  assert.strictEqual((await post('/api/admin/gov', 'g2', { action: 'verify_spending', projectId, spendingId, by: 'Me' })).statusCode, 403);
  assert.strictEqual((await admin({ action: 'verify_spending', projectId, spendingId, by: '' })).statusCode, 400);
  const v = await admin({ action: 'verify_spending', projectId, spendingId, by: 'Auditor A', org: 'Audit Co', note: 'checked receipt' });
  assert.strictEqual(v.body.project.spending[0].verification.by, 'Auditor A');
  assert.match(v.body.project.spending[0].verification.date, /^\d{4}-\d{2}-\d{2}$/);
  assert.strictEqual((await post('/api/gov/spending', 'g1', { projectId, id: spendingId, date: '2027-03-01', amount: 1, purpose: 'changed' })).statusCode, 409);
});

test('approved project: money terms are frozen, wording can change', async () => {
  const body = { id: projectId, title: 'Village well v2', target: 5000, minStake: 1, maxCap: 1000 };
  assert.strictEqual((await post('/api/gov/project', 'g1', body)).statusCode, 403, 'staff cannot reword an approved project');
  const r = await post('/api/gov/project', 'g2', body);
  assert.strictEqual(r.statusCode, 200);
  assert.strictEqual(r.body.project.title, 'Village well v2');
  assert.strictEqual(r.body.project.target, 1000);
});

test('another organisation cannot touch this project', async () => {
  const o2 = (await admin({ action: 'create_org', name: 'Other', country: 'Kenya' })).body.org.id;
  await admin({ action: 'add_member', orgId: o2, username: 'user_k1', role: 'admin' });
  await admin({ action: 'record_agreement', orgId: o2, agreementRef: 'AGR-2', signedOn: '2027-01-31' });
  assert.strictEqual((await post('/api/gov/milestone', 'k1', { projectId, title: 'x', planned: '2027-01-01', status: 'Not started' })).statusCode, 404);
  assert.strictEqual((await post('/api/gov/project/submit', 'k1', { id: projectId })).statusCode, 404);
});

test('a suspended organisation loses access and its project leaves the public tracker', async () => {
  await admin({ action: 'suspend', orgId, reason: 'test' });
  assert.strictEqual((await post('/api/gov/spending', 'g1', { projectId, date: '2027-03-01', amount: 1, purpose: 'x' })).statusCode, 403);
  assert.deepStrictEqual((await t.call('GET', '/api/tracker')).body.projects, []);
  await admin({ action: 'reactivate', orgId });
  assert.strictEqual((await t.call('GET', '/api/tracker')).body.projects.length, 1);
});

test('everything is written to the database (orgs, projects, history)', async () => {
  assert.ok(await t.server.persistNow());
  const kinds = new Set(t.db.writes.map(w => w.kind));
  for (const k of ['gov', 'govproject', 'change']) assert.ok(kinds.has(k), k);
  const list = await admin({ action: 'list' });
  assert.ok(list.body.orgs.length >= 2 && list.body.changes.length > 5);
  assert.strictEqual((await post('/api/admin/gov', 'p1', { action: 'list' })).statusCode, 403);
});
