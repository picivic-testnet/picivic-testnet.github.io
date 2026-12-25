'use strict';
/* Registry survives a restart: records are loaded back from PostgreSQL. */
const test = require('node:test');
const assert = require('node:assert');
const { loadServer } = require('../testlib/pi-fake');

const org = { id: 'go_1', name: 'Ministry', country: 'Rwanda', status: 'active', agreement: { ref: 'A', signedOn: '2027-01-01' }, members: [{ username: 'user_g1', role: 'staff', uid: 'g1' }] };
const project = { id: 'gp_1', orgId: 'go_1', title: 'Well', sector: '', description: '', target: 100, minStake: 1, maxCap: 25, status: 'approved', milestones: [], spending: [], createdAt: 1, updatedAt: 1 };
const change = { id: 'c000000007', seq: 7, at: 1, by: { role: 'staff' }, action: 'project_created', entity: 'project', entityId: 'gp_1', before: null, after: null };
const t = loadServer({ network: 'testnet', database: true, dbRows: [
  { kind: 'gov', id: 'go_1', data: org }, { kind: 'govproject', id: 'gp_1', data: project }, { kind: 'change', id: change.id, data: change }
] });
test.before(() => t.ready());

test('after a restart the tracker, the member role and the history counter are back', async () => {
  const tr = (await t.call('GET', '/api/tracker')).body;
  assert.strictEqual(tr.network, 'testnet');
  assert.strictEqual(tr.projects[0].title, 'Well');
  const me = await t.call('POST', '/api/gov/me', { uid: 'g1', body: {} });
  assert.strictEqual(me.body.role, 'staff');
  const add = await t.call('POST', '/api/gov/milestone', { uid: 'g1', body: { projectId: 'gp_1', title: 'M', planned: '2027-05-01', status: 'Not started' } });
  assert.strictEqual(add.statusCode, 200);
  const ids = Array.from(t.server.changeLog.keys());
  assert.ok(ids.includes('c000000008'), 'new history entries continue after the highest saved number');
});
