'use strict';
/* A1 again, on the REAL backend folder (no PUBLIC_DIR): the sensitive files are never served. */
const test = require('node:test');
const assert = require('node:assert');
const { loadServer } = require('../testlib/pi-fake');

const t = loadServer({ network: 'testnet' });

test('server.js, package.json, test/ and testlib/ of the real folder return 404', async () => {
  for (const url of ['/server.js', '/package.json', '/test/refund.test.js', '/testlib/pi-fake.js', '/Dockerfile', '/.env']) {
    const res = await t.call('GET', '*', { path: url });
    assert.strictEqual(res.statusCode, 404, url);
    assert.strictEqual(res.sentFile, null, url + ' was never opened');
  }
});

test('the three public pages are mapped to files inside the backend folder', async () => {
  for (const [url, name] of [['/', 'index.html'], ['/privacy.html', 'privacy.html'], ['/documents.js', 'documents.js']]) {
    const res = await t.call('GET', '*', { path: url });
    assert.ok(res.sentFile && res.sentFile.endsWith('/' + name), url + ' -> ' + name);
  }
});
