'use strict';
/*
  Test helper: loads server.js with a FAKE Pi Platform (no network, no real Pi).
  - axios is always faked.
  - express/cors are always replaced by a tiny recorder, so tests call the route
    handlers directly and need no installed packages.
  Each test file runs in its own process (node --test), so the environment set
  here cannot leak into another file.
*/
const Module = require('module');
const path = require('path');

function loadServer(opts) {
  const o = Object.assign({ network: 'mainnet', pilot: false, contributions: false, database: false, dbRows: [], catalog: null, publicDir: null }, opts || {});

  process.env.PI_API_KEY = 'test-key-not-real';
  process.env.NETWORK = o.network;
  if (o.database) process.env.DATABASE_URL = 'postgres://user:pw@localhost/fakedb'; else delete process.env.DATABASE_URL;
  if (o.seed) process.env.PI_WALLET_SEED = o.seed; else delete process.env.PI_WALLET_SEED;
  if (o.catalog) process.env.PROJECT_CATALOG_JSON = JSON.stringify(o.catalog); else delete process.env.PROJECT_CATALOG_JSON;
  if (o.publicDir) process.env.PUBLIC_DIR = o.publicDir; else delete process.env.PUBLIC_DIR;
  if (o.pilot) process.env.PILOT_AUTO_REFUND = 'true'; else delete process.env.PILOT_AUTO_REFUND;
  if (o.contributions) process.env.MAINNET_CONTRIBUTIONS_ENABLED = 'true';
  else delete process.env.MAINNET_CONTRIBUTIONS_ENABLED;

  const piPayments = new Map();
  const piCalls = [];
  const routes = new Map();
  let counter = 0;
  /* Fake PostgreSQL: rows to load at startup, every write recorded, writes can be made to fail. */
  const db = { rows: o.dbRows.slice(), writes: [], failWrites: false, queries: 0, files: new Map() };
  class FakePool {
    on() {}
    async query(sql, params) {
      db.queries++;
      if (/INSERT INTO picivic_records/.test(sql)) {
        if (db.failWrites) throw new Error('simulated database failure');
        db.writes.push({ kind: params[1], id: params[2], data: JSON.parse(params[3]) });
        return { rows: [] };
      }
      if (/INSERT INTO picivic_files/.test(sql)) {
        if (db.failWrites) throw new Error('simulated database failure');
        db.files.set(params[1], JSON.parse(params[3]));
        return { rows: [] };
      }
      if (/FROM picivic_files/.test(sql)) return { rows: db.files.has(params[1]) ? [{ data: db.files.get(params[1]) }] : [] };
      if (/FROM picivic_records/.test(sql)) return { rows: db.rows };
      if (/INSERT INTO picivic_(votes|checkins)/.test(sql)) {
        if (db.failWrites) throw new Error('simulated database failure');
        return { rows: [{ uid: params[2] }] };
      }
      return { rows: [] };
    }
  }

  const fakeAxios = {
    get(url, config) {
      piCalls.push({ method: 'GET', url });
      if (/\/me$/.test(url)) {
        const auth = (config && config.headers && config.headers.Authorization) || '';
        const m = auth.match(/^Bearer t-(.+)$/);
        if (!m) return Promise.reject(Object.assign(new Error('bad token'), { response: { status: 401 } }));
        return Promise.resolve({ data: { uid: m[1], username: 'user_' + m[1] } });
      }
      return paymentCall(url, 'GET');
    },
    post(url, body) {
      piCalls.push({ method: 'POST', url, body });
      if (url.startsWith('https://translation.googleapis.com/')) {
        return Promise.resolve({ data: { data: { translations: body.q.map(q => ({ translatedText: body.target + ':' + q })) } } });
      }
      return paymentCall(url, 'POST');
    }
  };

  function paymentCall(url, method) {
    const m = url.match(/\/payments\/([^/]+)(\/(approve|complete|cancel))?$/);
    const p = m && piPayments.get(decodeURIComponent(m[1]));
    if (!p) return Promise.reject(Object.assign(new Error('not found ' + url), { response: { status: 404 } }));
    if (method === 'POST' && m[3] === 'approve') p.status.developer_approved = true;
    if (method === 'POST' && m[3] === 'complete') p.status.developer_completed = true;
    if (method === 'POST' && m[3] === 'cancel') p.status.cancelled = true;
    return Promise.resolve({ data: JSON.parse(JSON.stringify(p)) });
  }

  function recorderApp() {
    const app = () => {};
    app.use = () => app;
    app.set = () => app;
    app.disable = () => app;
    app.listen = () => app;
    app.options = () => app;
    app.get = (p, ...h) => { routes.set('GET ' + p, h[h.length - 1]); return app; };
    app.post = (p, ...h) => { routes.set('POST ' + p, h[h.length - 1]); return app; };
    return app;
  }
  const expressStub = () => recorderApp();
  expressStub.json = () => () => {};
  expressStub.static = () => () => {};

  const realLoad = Module._load;
  Module._load = function (request) {
    if (request === 'axios') return fakeAxios;
    if (request === 'express') return expressStub;
    if (request === 'cors') return () => () => {};
    if (request === 'pg') return { Pool: FakePool };
    return realLoad.apply(this, arguments);
  };

  const serverFile = process.env.SERVER_FILE || 'server.js';
  const server = require(path.join(__dirname, '..', serverFile));
  server.testHooks.legacyAgreement = true; /* older tests record agreements directly */

  function addPayment(p) {
    const id = 'pay_' + (++counter);
    piPayments.set(id, {
      identifier: id,
      user_uid: p.uid || 'uid-1',
      amount: p.amount == null ? 5 : p.amount,
      memo: 'test',
      metadata: { projectId: p.projectId || 'a1' },
      created_at: new Date(Date.now() - 10 * 60 * 1000).toISOString(),
      status: {
        developer_approved: !!p.approved,
        transaction_verified: !!p.verified,
        developer_completed: !!p.completed,
        cancelled: false,
        user_cancelled: false
      },
      transaction: p.txid ? { txid: p.txid, verified: true } : null
    });
    return id;
  }

  async function call(method, route, opts) {
    const handler = routes.get(method + ' ' + route);
    if (!handler) throw new Error('route not registered: ' + method + ' ' + route);
    const headers = {};
    if (opts && opts.uid) headers.authorization = 'Bearer t-' + opts.uid;
    const req = {
      get: h => headers[String(h).toLowerCase()],
      body: (opts && opts.body) || {},
      ip: '10.0.0.1',
      path: (opts && opts.path) || route,
      method
    };
    const res = {
      statusCode: 200, body: undefined, headers: {}, headersSent: false, sentFile: null,
      sendFile(p, optsOrCb, maybeCb) {
        const cb = typeof optsOrCb === 'function' ? optsOrCb : maybeCb;
        this.sentFile = p;
        try { this.body = require('fs').readFileSync(p, 'utf8'); this.statusCode = 200; this.headersSent = true; }
        catch (e) { if (cb) cb(e); }
      },
      set(k, v) { this.headers[k] = v; return this; },
      status(c) { this.statusCode = c; return this; },
      json(b) { this.body = b; return this; }
    };
    await handler(req, res);
    return res;
  }

  const pilotRefunds = id =>
    Array.from(server.payoutRecords.values())
      .filter(r => r.kind === 'pilot-refund' && (!id || r.relatedPaymentId === id));

  /* Starts the (fake) database like the real server does at boot. */
  const ready = () => server.startPersistence();

  return { server, piPayments, piCalls, routes, addPayment, call, pilotRefunds, db, ready };
}

module.exports = { loadServer };
