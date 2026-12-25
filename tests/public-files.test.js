'use strict';
/*
  A1: the server serves an exact whitelist of public files and nothing else.
  A temporary folder copies the real repository layout, including decoys:
  server.js, package.json, Dockerfile, test/ and testlib/.
*/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadServer } = require('../testlib/pi-fake');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'picivic-public-'));
const write = (rel, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
  fs.writeFileSync(path.join(dir, rel), text);
};
write('index.html', '<html>INDEX PAGE</html>');
write('privacy.html', '<html>PRIVACY PAGE</html>');
write('documents.js', 'window.PICIVIC_DOCS=[]; // DOCS');
write('validation-key.txt', 'KEY-FOR-PI-DOMAIN-CHECK');
write('server.js', 'SECRET SERVER SOURCE');
write('package.json', '{"secret":"package"}');
write('Dockerfile', 'FROM node');
write('A2U_SETUP.md', 'notes');
write('server.orig.js', 'old server');
write('test/refund.test.js', 'TEST SOURCE');
write('testlib/pi-fake.js', 'TESTLIB SOURCE');

const t = loadServer({ network: 'testnet', publicDir: dir });

const get = p => t.call('GET', '*', { path: p });

test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

test('index.html, privacy.html and documents.js still load', async () => {
  for (const [url, needle] of [
    ['/', 'INDEX PAGE'], ['/index.html', 'INDEX PAGE'],
    ['/privacy.html', 'PRIVACY PAGE'], ['/documents.js', 'DOCS'],
    ['/validation-key.txt', 'KEY-FOR-PI-DOMAIN-CHECK']
  ]) {
    const res = await get(url);
    assert.strictEqual(res.statusCode, 200, url);
    assert.ok(String(res.body).includes(needle), url + ' has the right content');
  }
});

test('server.js, package.json, test/ and testlib/ (and other files) return 404 and are never read', async () => {
  const hidden = [
    '/server.js', '/package.json', '/Dockerfile', '/A2U_SETUP.md', '/server.orig.js',
    '/test/refund.test.js', '/test/', '/test', '/testlib/pi-fake.js', '/testlib',
    '/node_modules/express/index.js', '/.env', '/.git/config',
    '/../server.js', '/%2e%2e/server.js', '/..%2fserver.js', '/index.html/../server.js',
    '/INDEX.HTML', '/index.html%00.txt', '/privacy.html/', '/documents.js.map'
  ];
  for (const url of hidden) {
    const res = await get(url);
    assert.strictEqual(res.statusCode, 404, url + ' must be 404');
    assert.strictEqual(res.sentFile, null, url + ' must never reach the file system');
    assert.ok(!/SECRET|TEST SOURCE|TESTLIB/.test(JSON.stringify(res.body)), url + ' leaks nothing');
  }
});

test('unknown API paths are 404 JSON, and the whole folder is no longer served by express.static', async () => {
  const res = await get('/api/does-not-exist');
  assert.strictEqual(res.statusCode, 404);
  const source = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.ok(!/express\.static\(/.test(source), 'server.js must not call express.static');
});

test('a public file that does not exist is a clean 404, not a crash', async () => {
  fs.unlinkSync(path.join(dir, 'validation-key.txt'));
  const res = await get('/validation-key.txt');
  assert.strictEqual(res.statusCode, 404);
});
