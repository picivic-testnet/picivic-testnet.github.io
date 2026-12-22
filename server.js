'use strict';

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const axios = require('axios');
const cors = require('cors');

const app = express();

const PI_API_BASE = 'https://api.minepi.com/v2';
const PI_API_KEY = process.env.PI_API_KEY;

/*
  NETWORK selects which Pi network this server instance talks to. Set it on Render:
    NETWORK=mainnet   (default)  -> use the Mainnet app's PI_API_KEY and Mainnet wallet seed
    NETWORK=testnet              -> use the Testnet app's PI_API_KEY and Testnet wallet seed
  Run Mainnet and Testnet as TWO separate Render services; never mix keys or seeds.
*/
const NETWORK =
  String(process.env.NETWORK || 'mainnet').trim().toLowerCase() === 'testnet'
    ? 'testnet'
    : 'mainnet';

const BASE_ALLOWED_ORIGINS = NETWORK === 'testnet'
  ? ['https://picivic-testnet.github.io']
  : [
      'https://appciviclegacy0989.pinet.com',
      'https://apppiciviclegacy0989.pinet.com',
      'https://apppiciviclegacy0618.pinet.com',
      'https://dusengimana.github.io',
      'https://dusengimana-github-io.onrender.com'
    ];

/*
  Extra origins can be added WITHOUT editing code: set the ALLOWED_ORIGINS
  environment variable on Render to a comma-separated list of https origins.
  The built-in origins above are always kept, so the live app cannot be locked out.
*/
const EXTRA_ORIGINS = String(process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map(origin => origin.trim().replace(/\/+$/, ''))
  .filter(origin => /^https:\/\/[^\s/]+$/.test(origin));

const ALLOWED_ORIGINS = Array.from(
  new Set(BASE_ALLOWED_ORIGINS.concat(EXTRA_ORIGINS))
);

const MAX_BODY_BYTES = '64kb';
const API_TIMEOUT_MS = 15000;

/*
  OUTGOING WALLET (App-to-User, "A2U") SETTINGS - all secrets come from the
  environment (Render -> Environment). NEVER write the wallet seed in code.
    PI_WALLET_SEED         secret seed (starts with S) of the app wallet registered in the Pi Developer Portal
    ADMIN_PI_USERNAMES     comma-separated Pi usernames allowed to send payouts (default: duseismael)
    PILOT_AUTO_REFUND      "true" = pilot phase: every verified contribution is returned automatically
    MAX_PAYOUT_PI          largest single manual payout (default 10)
    DAILY_PAYOUT_CAP_PI    largest total of manual bonus payouts per UTC day (default 50)
*/
const PI_WALLET_SEED = process.env.PI_WALLET_SEED || '';
const PI_HORIZON_URL = NETWORK === 'testnet'
  ? 'https://api.testnet.minepi.com'
  : 'https://api.mainnet.minepi.com';
const PI_NETWORK_PASSPHRASE = NETWORK === 'testnet'
  ? 'Pi Testnet'
  : 'Pi Network';
const ADMIN_USERNAMES = String(process.env.ADMIN_PI_USERNAMES || 'duseismael')
  .split(',')
  .map(name => name.trim().replace(/^@/, '').toLowerCase())
  .filter(Boolean);
/*
  STAFF_PI_USERNAMES: comma-separated Pi usernames that may VIEW the operator console
  (members, contributions, payouts) but can NOT send Pi. ADMIN_PI_USERNAMES can send.
*/
const STAFF_USERNAMES = String(process.env.STAFF_PI_USERNAMES || '')
  .split(',')
  .map(name => name.trim().replace(/^@/, '').toLowerCase())
  .filter(Boolean);
/* The Developer Portal asks for A2U payments to this many different Pioneers on the Testnet app. */
const A2U_UNIQUE_TARGET = 5;
const PILOT_AUTO_REFUND =
  String(process.env.PILOT_AUTO_REFUND || '').toLowerCase() === 'true';
const MAX_PAYOUT_PI = Number(process.env.MAX_PAYOUT_PI) > 0
  ? Number(process.env.MAX_PAYOUT_PI)
  : 10;
const DAILY_PAYOUT_CAP_PI = Number(process.env.DAILY_PAYOUT_CAP_PI) > 0
  ? Number(process.env.DAILY_PAYOUT_CAP_PI)
  : 50;
const MIN_PAYOUT_PI = 0.01;

function r7(value) {
  return Math.round(Number(value) * 1e7) / 1e7;
}

const DEFAULT_PROJECTS = [
  { id: 'a1', target: 500, raised: 385.5, minStake: 5, maxCap: 50, status: 'FUNDING' },
  { id: 'a2', target: 300, raised: 210, minStake: 4, maxCap: 40, status: 'FUNDING' },
  { id: 'a3', target: 400, raised: 400, minStake: 3, maxCap: 30, status: 'OPERATIONAL' },
  { id: 'a4', target: 85000, raised: 1200, minStake: 10, maxCap: 850, status: 'FUNDING' }
];

function normalizeProject(value) {
  if (!value || typeof value !== 'object') return null;

  const project = {
    id: String(value.id || '').trim(),
    target: Number(value.target),
    raised: Number(value.raised || 0),
    minStake: Number(value.minStake),
    maxCap: Number(value.maxCap),
    status: value.status === 'OPERATIONAL'
      ? 'OPERATIONAL'
      : 'FUNDING'
  };

  if (
    !project.id ||
    project.id.length > 150 ||
    !Number.isFinite(project.target) ||
    project.target <= 0 ||
    !Number.isFinite(project.raised) ||
    project.raised < 0 ||
    !Number.isFinite(project.minStake) ||
    project.minStake <= 0 ||
    !Number.isFinite(project.maxCap) ||
    project.maxCap < project.minStake ||
    project.maxCap > project.target * 0.25 + 1e-9 ||
    project.raised > project.target + 1e-9
  ) {
    return null;
  }

  return project;
}

function loadProjectCatalog() {
  const raw = process.env.PROJECT_CATALOG_JSON;

  if (!raw) {
    return DEFAULT_PROJECTS
      .map(normalizeProject)
      .filter(Boolean);
  }

  try {
    const parsed = JSON.parse(raw);
    const source = Array.isArray(parsed)
      ? parsed
      : parsed && Array.isArray(parsed.projects)
        ? parsed.projects
        : null;

    if (!source) {
      throw new Error(
        'Expected a JSON array or an object with a projects array.'
      );
    }

    const projects = source.map(normalizeProject);

    if (projects.some(project => !project)) {
      throw new Error(
        'Every project must contain valid id, target, raised, minStake, and maxCap fields.'
      );
    }

    return projects;
  } catch (error) {
    console.error(
      '[PROJECT_CATALOG_JSON] Invalid catalog; using built-in fallback:',
      error.message
    );

    return DEFAULT_PROJECTS
      .map(normalizeProject)
      .filter(Boolean);
  }
}

const projectCatalog = new Map(
  loadProjectCatalog().map(project => [project.id, project])
);

const paymentRecords = new Map();
const paymentLocks = new Map();

/*
  FIX 2 - authoritative "raised" totals.
  The catalog value is only the BASELINE declared by the operator. The real total is
  always baseline + every completed, non-pilot payment held in paymentRecords, so the
  100% lock and the per-project capacity are identical before and after a restart.
*/
for (const project of projectCatalog.values()) {
  project.baseRaised = project.raised;
  project.baseStatus = project.status;
}

function verifiedTotals(projectId) {
  let amount = 0;
  let pilotCount = 0;
  const contributors = new Set();

  for (const record of paymentRecords.values()) {
    if (record.projectId !== projectId || record.status !== 'completed') continue;
    if (record.pilot) { pilotCount += 1; continue; }
    amount += Number(record.amount) || 0;
    contributors.add(record.uid);
  }

  return { amount: r7(amount), contributors: contributors.size, pilotCount };
}

function recomputeProjectTotals() {
  for (const project of projectCatalog.values()) {
    const verified = verifiedTotals(project.id).amount;

    project.raised = r7(Math.min(project.target, project.baseRaised + verified));
    project.status =
      project.baseStatus === 'OPERATIONAL' ||
      project.raised >= project.target - 1e-9
        ? 'OPERATIONAL'
        : 'FUNDING';
  }
}

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: MAX_BODY_BYTES }));

/* Testnet only: the Testnet app's own Pi Browser link (…1588.pinet.com). */
const TESTNET_ORIGIN_PATTERN = /^https:\/\/[a-z0-9-]+1588\.pinet\.com$/;

const corsOptions = {
  origin(origin, callback) {
    if (
      !origin ||
      ALLOWED_ORIGINS.includes(origin) ||
      (NETWORK === 'testnet' && TESTNET_ORIGIN_PATTERN.test(origin))
    ) {
      return callback(null, origin || true);
    }

    return callback(null, false);
  },
  methods: ['GET', 'POST', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

/*
  Small in-memory rate limiter for /api/* (no extra package needed).
  Protects the payment server from floods and repeated token guessing.
  Health checks are exempt so Render wake-up pings never get blocked.
*/
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = 120;
const rateBuckets = new Map();

function rateLimiter(req, res, next) {
  if (req.method === 'OPTIONS' || req.path === '/health') {
    return next();
  }

  const now = Date.now();
  const key = req.ip || 'unknown';
  let bucket = rateBuckets.get(key);

  if (!bucket || now - bucket.start >= RATE_WINDOW_MS) {
    bucket = { start: now, count: 0 };
    rateBuckets.set(key, bucket);
  }

  bucket.count += 1;

  if (bucket.count > RATE_MAX_REQUESTS) {
    res.set(
      'Retry-After',
      String(Math.ceil((bucket.start + RATE_WINDOW_MS - now) / 1000))
    );
    return res.status(429).json({
      error: 'Too many requests. Please wait a moment and try again.'
    });
  }

  return next();
}

setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of rateBuckets) {
    if (now - bucket.start >= RATE_WINDOW_MS) rateBuckets.delete(key);
  }
}, RATE_WINDOW_MS).unref();

app.use('/api', rateLimiter);

function bearerToken(req) {
  const header = req.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match && match[1].trim();
}

/*
  Confirms the Pioneer's identity with the Pi Platform (GET /v2/me).
  Retries once on network errors / 5xx (short blips), but never on 401/403,
  because an invalid or expired token will not improve on retry.
*/
async function getPiUser(accessToken) {
  let lastError = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await axios.get(`${PI_API_BASE}/me`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: API_TIMEOUT_MS
      });

      const user = response.data;

      if (!user || !user.uid || !user.username) {
        const error = new Error(
          'Pi Platform returned an incomplete Pioneer identity.'
        );
        error.status = 401;
        throw error;
      }

      return {
        uid: String(user.uid),
        username: String(user.username)
      };
    } catch (error) {
      lastError = error;
      const status = error.status || error.response?.status;

      if (status === 401 || status === 403) break;

      if (attempt < 2) {
        await new Promise(resolve => setTimeout(resolve, 800));
      }
    }
  }

  throw lastError;
}

async function requirePiUser(req, res) {
  const token = bearerToken(req);

  if (!token) {
    res.status(401).json({
      verified: false,
      error: 'Missing Bearer access token.'
    });
    return null;
  }

  try {
    const verified = await getPiUser(token);
    rememberUser(verified);
    return verified;
  } catch (error) {
    console.warn('[PI IDENTITY]', error.message);

    const invalidToken =
      error.status === 401 ||
      error.response?.status === 401 ||
      error.response?.status === 403;

    res.status(invalidToken ? 401 : 502).json({
      verified: false,
      error: invalidToken
        ? 'Pi Platform rejected this Pioneer session token.'
        : 'Pi Platform identity verification is temporarily unavailable.'
    });

    return null;
  }
}

function platformError(error) {
  try {
    const data = error && error.response && error.response.data;
    console.warn('[PI API ERROR]', JSON.stringify({
      status: error && error.response ? error.response.status : null,
      code: error && error.code ? error.code : null,
      message: data && (data.error_message || data.message || data.error)
        ? String(data.error_message || data.message || data.error).slice(0, 300)
        : (error && error.message ? String(error.message).slice(0, 200) : null)
    }));
  } catch (logError) { /* logging must never break a payment */ }
  const result = new Error('Pi Platform request failed.');
  try {
    const d = error && error.response && error.response.data;
    const m = d && (d.error_message || d.message || d.error);
    if (m) result.piMessage = String(m).slice(0, 300);
  } catch (e) { /* ignore */ }
  result.status =
    error.code === 'PI_API_KEY_MISSING'
      ? 503
      : 502;

  if (error.code === 'PI_API_KEY_MISSING') {
    result.message = error.message;
  }

  return result;
}

async function callPiApi(method, endpoint, payload) {
  if (!PI_API_KEY) {
    const error = new Error(
      'Pi payment operations require PI_API_KEY to be configured on the server.'
    );
    error.code = 'PI_API_KEY_MISSING';
    throw error;
  }

  const config = {
    headers: {
      Authorization: `Key ${PI_API_KEY}`,
      'Content-Type': 'application/json'
    },
    timeout: API_TIMEOUT_MS
  };

  try {
    if (method === 'GET') {
      return await axios.get(
        `${PI_API_BASE}${endpoint}`,
        config
      );
    }

    return await axios.post(
      `${PI_API_BASE}${endpoint}`,
      payload || {},
      config
    );
  } catch (error) {
    console.error(
      '[PI PLATFORM API]',
      method,
      endpoint,
      error.response?.status ||
        error.code ||
        error.message
    );
    throw platformError(error);
  }
}

function paymentStatus(payment, key) {
  return Boolean(
    payment &&
    payment.status &&
    typeof payment.status === 'object' &&
    payment.status[key]
  );
}

function paymentDetails(payment) {
  const metadata =
    payment &&
    payment.metadata &&
    typeof payment.metadata === 'object'
      ? payment.metadata
      : {};

  const transaction =
    payment &&
    payment.transaction &&
    typeof payment.transaction === 'object'
      ? payment.transaction
      : {};

  return {
    identifier: String(
      (payment && payment.identifier) || ''
    ),
    uid: String(
      (payment &&
        (payment.user_uid || payment.uid)) ||
      ''
    ),
    projectId: String(metadata.projectId || ''),
    amount: Number(payment && payment.amount),
    txid: String(
      transaction.txid ||
      (payment && payment.txid) ||
      ''
    ),
    status: payment && payment.status
  };
}

function validatePayment(
  payment,
  user,
  requestedProjectId,
  expectedPaymentId
) {
  const details = paymentDetails(payment);

  if (
    expectedPaymentId &&
    details.identifier !== expectedPaymentId
  ) {
    const error = new Error(
      'Pi Platform payment identifier does not match the requested payment.'
    );
    error.status = 502;
    throw error;
  }

  /*
    Network guard: if the Pi Platform reports which network the payment is on,
    it must match this server's NETWORK. (Never trusts a flag sent by the browser.)
  */
  if (
    payment &&
    typeof payment.network === 'string' &&
    payment.network !== PI_NETWORK_PASSPHRASE
  ) {
    const error = new Error(
      `This server accepts ${PI_NETWORK_PASSPHRASE} payments only.`
    );
    error.status = 409;
    throw error;
  }

  if (
    !details.identifier ||
    !details.uid ||
    details.uid !== user.uid
  ) {
    const error = new Error(
      'Payment does not belong to the authenticated Pioneer.'
    );
    error.status = 403;
    throw error;
  }

  if (
    requestedProjectId &&
    requestedProjectId !== details.projectId
  ) {
    const error = new Error(
      'Payment project does not match the requested project.'
    );
    error.status = 400;
    throw error;
  }

  const project = projectCatalog.get(details.projectId);

  if (!project) {
    const error = new Error(
      'This project is not present in the server payment catalog.'
    );
    error.status = 400;
    throw error;
  }

  if (project.status !== 'FUNDING') {
    const error = new Error(
      'This project is not accepting contributions.'
    );
    error.status = 409;
    throw error;
  }

  if (
    !Number.isFinite(details.amount) ||
    details.amount <= 0
  ) {
    const error = new Error(
      'Pi Platform returned an invalid payment amount.'
    );
    error.status = 400;
    throw error;
  }

  return { details, project };
}

function reservedAmounts(projectId, uid, exceptPaymentId) {
  let projectReserved = 0;
  let userReserved = 0;

  for (const [id, record] of paymentRecords) {
    if (
      id === exceptPaymentId ||
      record.projectId !== projectId
    ) {
      continue;
    }

    if (record.status === 'completed') {
      if (record.pilot) continue;

      if (record.uid === uid) {
        userReserved += record.amount;
      }
      continue;
    }

    projectReserved += record.amount;

    if (record.uid === uid) {
      userReserved += record.amount;
    }
  }

  return { projectReserved, userReserved };
}

function reservePayment(details, project) {
  const existing = paymentRecords.get(details.identifier);

  if (existing && existing.status === 'completed') {
    return existing;
  }

  const reserved = reservedAmounts(
    project.id,
    details.uid,
    details.identifier
  );

  const remaining = Math.max(
    0,
    project.target -
      project.raised -
      reserved.projectReserved
  );

  const capLeft = Math.max(
    0,
    project.maxCap -
      reserved.userReserved
  );

  const maxAllowed = Math.min(
    remaining,
    capLeft
  );

  const minAllowed = Math.min(
    project.minStake,
    maxAllowed
  );

  if (
    maxAllowed <= 1e-9 ||
    details.amount < minAllowed - 1e-9 ||
    details.amount > maxAllowed + 1e-9
  ) {
    const error = new Error(
      `Payment amount is outside the permitted range (${minAllowed}-${maxAllowed} Pi).`
    );
    error.status = 409;
    throw error;
  }

  const record = {
    identifier: details.identifier,
    uid: details.uid,
    projectId: project.id,
    amount: details.amount,
    txid: details.txid,
    status: 'approving',
    createdAt: Date.now()
  };

  paymentRecords.set(
    details.identifier,
    record
  );

  return record;
}

async function withPaymentLock(paymentId, callback) {
  const prior =
    paymentLocks.get(paymentId) ||
    Promise.resolve();

  let release;

  const gate = new Promise(resolve => {
    release = resolve;
  });

  const tail = prior
    .catch(() => {})
    .then(() => gate);

  paymentLocks.set(paymentId, tail);
  await prior.catch(() => {});

  try {
    return await callback();
  } finally {
    release();

    if (paymentLocks.get(paymentId) === tail) {
      paymentLocks.delete(paymentId);
    }
  }
}

async function fetchPayment(paymentId) {
  const response = await callPiApi(
    'GET',
    `/payments/${encodeURIComponent(paymentId)}`
  );

  return response.data;
}

/*
  An unfinished payment that has NO blockchain transaction yet (it expired, or the
  Pioneer closed the wallet) moved no funds. Pi blocks every new payment for that
  Pioneer until it is cancelled, so the recovery route cancels it - but only after
  it is at least STALE_PAYMENT_MS old, so a payment that is being signed right now
  is never cancelled.
*/
const STALE_PAYMENT_MS = 2 * 60 * 1000;

async function finishPayment(
  paymentId,
  callbackTxid,
  user,
  requestedProjectId,
  options
) {
  const allowCancel = Boolean(options && options.allowCancel);
  const existing =
    paymentRecords.get(paymentId);

  if (
    existing &&
    existing.status === 'completed'
  ) {
    if (
      existing.uid !== user.uid ||
      (
        requestedProjectId &&
        existing.projectId !== requestedProjectId
      )
    ) {
      const error = new Error(
        'Payment does not belong to this Pioneer or project.'
      );
      error.status = 403;
      throw error;
    }

    return {
      record: existing,
      duplicate: true
    };
  }

  const payment = await fetchPayment(paymentId);
  const details = paymentDetails(payment);

  if (allowCancel) {
    if (details.uid !== user.uid) {
      const error = new Error(
        'Payment does not belong to the authenticated Pioneer.'
      );
      error.status = 403;
      throw error;
    }

    const alreadyCancelled =
      paymentStatus(payment, 'cancelled') ||
      paymentStatus(payment, 'user_cancelled');

    if (
      alreadyCancelled ||
      (
        !details.txid &&
        !callbackTxid &&
        !paymentStatus(payment, 'developer_completed')
      )
    ) {
      const createdAt = Date.parse(
        (payment && payment.created_at) || ''
      );

      if (
        !alreadyCancelled &&
        Number.isFinite(createdAt) &&
        Date.now() - createdAt < STALE_PAYMENT_MS
      ) {
        return {
          pending: true,
          message:
            'The payment is still in progress. It will be checked again later.'
        };
      }

      if (!alreadyCancelled) {
        await callPiApi(
          'POST',
          `/payments/${encodeURIComponent(paymentId)}/cancel`,
          {}
        );
      }

      const held = paymentRecords.get(paymentId);
      if (held && held.status !== 'completed') {
        paymentRecords.delete(paymentId);
      }

      return {
        cancelled: true,
        message:
          'The unfinished payment moved no funds and was cancelled.'
      };
    }
  }

  /*
    FIX 1 - read ONCE, before anything is changed, whether the Pi Platform already
    holds this payment as completed. It decides below whether an automatic pilot
    return may be queued.
  */
  const wasCompleted = paymentStatus(payment, 'developer_completed');

  let project;

  if (wasCompleted) {
    /*
      Already completed on the Pi Platform: only ownership and the catalog entry are
      checked. The "is the project still FUNDING" rule must not block bookkeeping for
      money that has already been received.
    */
    project = projectCatalog.get(details.projectId);

    if (
      !details.identifier ||
      details.identifier !== paymentId ||
      details.uid !== user.uid ||
      (requestedProjectId && requestedProjectId !== details.projectId) ||
      !project ||
      !Number.isFinite(details.amount) ||
      details.amount <= 0
    ) {
      const error = new Error(
        'Payment does not belong to this Pioneer or project.'
      );
      error.status = 403;
      throw error;
    }
  } else {
    project = validatePayment(
      payment,
      user,
      requestedProjectId,
      paymentId
    ).project;
  }

  if (
    callbackTxid &&
    details.txid &&
    callbackTxid !== details.txid
  ) {
    const error = new Error(
      'The blockchain transaction ID does not match the Pi Platform payment.'
    );
    error.status = 409;
    throw error;
  }

  const txid =
    details.txid ||
    callbackTxid;

  if (!txid) {
    return {
      pending: true,
      message:
        'The payment has no verified blockchain transaction yet.'
    };
  }

  if (
    payment.status &&
    !paymentStatus(
      payment,
      'transaction_verified'
    ) &&
    !paymentStatus(
      payment,
      'developer_completed'
    )
  ) {
    return {
      pending: true,
      message:
        'The Pi Platform has not verified the blockchain transaction yet.'
    };
  }

  if (
    !paymentStatus(
      payment,
      'developer_approved'
    ) &&
    (
      !existing ||
      existing.status !== 'approved'
    )
  ) {
    return {
      pending: true,
      message:
        'The payment is not yet approved by the Pi Platform.'
    };
  }

  let record;

  if (existing && existing.status === 'approved') {
    record = existing;
  } else if (wasCompleted) {
    /* The funds are already in the app wallet: record them, never reject them on a cap. */
    record = existing || {
      identifier: details.identifier,
      uid: details.uid,
      projectId: project.id,
      amount: details.amount,
      txid: details.txid,
      status: 'approving',
      createdAt: Date.now()
    };
    paymentRecords.set(details.identifier, record);
  } else {
    record = reservePayment(details, project);
  }

  record.status = 'completing';
  record.txid = txid;

  try {
    if (!wasCompleted) {
      await callPiApi(
        'POST',
        `/payments/${encodeURIComponent(paymentId)}/complete`,
        { txid }
      );
    }

    if (PILOT_AUTO_REFUND) {
      /*
        Pilot phase: the contribution is returned to the Pioneer, so it is
        recorded as a pilot participation and is NOT counted as real funding.
      */
      record.pilot = true;
    } else {
      project.raised = Math.min(
        project.target,
        project.raised +
          record.amount
      );

      project.status =
        project.raised >=
        project.target - 1e-9
          ? 'OPERATIONAL'
          : project.status;
    }

    record.status = 'completed';
    record.completedAt = Date.now();
    logActivity(
      'contribution',
      record.uid,
      usernameOf(record.uid),
      `${record.amount} ${NETWORK === 'testnet' ? 'Test-Pi' : 'Pi'} to ${record.projectId}`
    );

    if (record.pilot && !record.refundQueued) {
      if (wasCompleted && !existing) {
        /*
          FIX 1: the Pi Platform says this payment was ALREADY completed, but this
          server has no record of it (restart without a database, or lost state).
          A return may already have been sent, so it is NEVER sent automatically:
          it is held for the operator, who checks the app wallet first.
        */
        record.refundHeld = true;
        record.refundHeldReason =
          'Payment was already completed on the Pi Platform and the server had no record of it.';
        console.warn('[A2U]', JSON.stringify({
          event: 'pilot_refund_held',
          paymentId: record.identifier,
          uid: record.uid,
          amount: record.amount
        }));
        logActivity(
          'pilot_refund_held',
          record.uid,
          usernameOf(record.uid),
          `${record.amount} ${NETWORK === 'testnet' ? 'Test-Pi' : 'Pi'} (${record.projectId}) - check the app wallet before returning`
        );
      } else {
        record.refundQueued = true;
        queuePilotRefund(record);
      }
    }

    /* Save the completed payment at once instead of waiting for the next timed save. */
    await dbSaveNow('payment', record.identifier, record);

    return {
      record,
      duplicate: false
    };
  } catch (error) {
    record.status = 'approved';
    throw error;
  }
}

function respondPaymentError(res, error, action) {
  console.error(
    `[PAYMENT ${action}]`,
    error.message
  );

  res.status(error.status || 500).json({
    [action]: false,
    error:
      error.message ||
      'Payment operation failed.'
  });
}

app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'online',
    service: 'Civic Legacy Pi Payment API',
    financialOperationsEnabled:
      Boolean(PI_API_KEY),
    paymentApiKeyConfigured:
      Boolean(PI_API_KEY),
    storageMode: dbState.loaded ? 'postgres' : 'in-memory',
    database: databaseStatus(),
    network: NETWORK,
    payoutsEnabled: payoutsEnabled(),
    a2u: a2uDiagnostics(),
    pilotAutoRefund: PILOT_AUTO_REFUND,
    settlement:
      'User-to-app payments settle to the app wallet registered in the Pi Developer Portal; ' +
      'release to project recipients is a separate, documented disbursement.',
    projectCatalogSize:
      projectCatalog.size,
    timestamp:
      new Date().toISOString()
  });
});

/*
  POST /api/verify
  Authorization: Bearer <Pi accessToken>
  -> asks the Pi Platform (GET /v2/me) who the token belongs to
  -> { verified: true, uid, username }
*/
app.post('/api/verify', async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const user =
    await requirePiUser(
      req,
      res
    );

  if (!user) return;

  res.status(200).json({
    verified: true,
    uid: user.uid,
    username: user.username
  });
});

app.post('/api/payments/approve', async (req, res) => {
  const user =
    await requirePiUser(
      req,
      res
    );

  if (!user) return;

  const paymentId =
    typeof req.body?.paymentId === 'string'
      ? req.body.paymentId.trim()
      : '';

  const requestedProjectId =
    typeof req.body?.projectId === 'string'
      ? req.body.projectId.trim()
      : '';

  if (
    !paymentId ||
    paymentId.length > 150
  ) {
    return res.status(400).json({
      approved: false,
      error:
        'A valid paymentId is required.'
    });
  }

  if (PILOT_AUTO_REFUND && !payoutsEnabled()) {
    return res.status(503).json({
      approved: false,
      error:
        'The pilot return wallet is not ready yet, so new contributions are paused. Please try again later.'
    });
  }

  try {
    const result =
      await withPaymentLock(
        paymentId,
        async () => {
          const existing =
            paymentRecords.get(paymentId);

          if (
            existing &&
            (
              existing.status ===
                'approved' ||
              existing.status ===
                'completed'
            )
          ) {
            if (
              existing.uid !== user.uid ||
              (
                requestedProjectId &&
                existing.projectId !==
                  requestedProjectId
              )
            ) {
              const error = new Error(
                'Payment does not belong to this Pioneer or project.'
              );
              error.status = 403;
              throw error;
            }

            return {
              duplicate: true
            };
          }

          const payment =
            await fetchPayment(
              paymentId
            );

          const {
            details,
            project
          } = validatePayment(
            payment,
            user,
            requestedProjectId,
            paymentId
          );

          const record =
            reservePayment(
              details,
              project
            );

          try {
            if (
              !paymentStatus(
                payment,
                'developer_approved'
              ) &&
              !paymentStatus(
                payment,
                'developer_completed'
              )
            ) {
              await callPiApi(
                'POST',
                `/payments/${encodeURIComponent(paymentId)}/approve`,
                {}
              );
            }

            record.status =
              'approved';

            return {
              duplicate: false
            };
          } catch (error) {
            paymentRecords.delete(
              paymentId
            );
            throw error;
          }
        }
      );

    res.status(200).json({
      approved: true,
      duplicate:
        result.duplicate === true
    });
  } catch (error) {
    respondPaymentError(
      res,
      error,
      'approved'
    );
  }
});

app.post('/api/payments/complete', async (req, res) => {
  const user =
    await requirePiUser(
      req,
      res
    );

  if (!user) return;

  const paymentId =
    typeof req.body?.paymentId === 'string'
      ? req.body.paymentId.trim()
      : '';

  const txid =
    typeof req.body?.txid === 'string'
      ? req.body.txid.trim()
      : '';

  const projectId =
    typeof req.body?.projectId === 'string'
      ? req.body.projectId.trim()
      : '';

  if (
    !paymentId ||
    paymentId.length > 150 ||
    !txid ||
    txid.length > 200
  ) {
    return res.status(400).json({
      completed: false,
      error:
        'A valid paymentId and txid are required.'
    });
  }

  try {
    const result =
      await withPaymentLock(
        paymentId,
        async () =>
          finishPayment(
            paymentId,
            txid,
            user,
            projectId
          )
      );

    if (result.pending) {
      return res.status(202).json({
        completed: false,
        pending: true,
        message:
          result.message
      });
    }

    const record =
      result.record;

    res.status(200).json({
      completed: true,
      duplicate:
        result.duplicate === true,
      txid:
        record.txid,
      payment: {
        identifier:
          record.identifier,
        uid:
          record.uid,
        projectId:
          record.projectId,
        amount:
          record.amount,
        txid:
          record.txid,
        developerCompleted:
          true,
        pilot:
          record.pilot === true
      }
    });
  } catch (error) {
    respondPaymentError(
      res,
      error,
      'completed'
    );
  }
});

app.post('/api/payments/incomplete', async (req, res) => {
  const user =
    await requirePiUser(
      req,
      res
    );

  if (!user) return;

  const paymentId =
    typeof req.body?.paymentId === 'string'
      ? req.body.paymentId.trim()
      : '';

  if (
    !paymentId ||
    paymentId.length > 150
  ) {
    return res.status(400).json({
      completed: false,
      error:
        'A valid paymentId is required.'
    });
  }

  try {
    const result =
      await withPaymentLock(
        paymentId,
        async () =>
          finishPayment(
            paymentId,
            '',
            user,
            '',
            { allowCancel: true }
          )
      );

    if (result.cancelled) {
      return res.status(200).json({
        completed: false,
        cancelled: true,
        message:
          result.message
      });
    }

    if (result.pending) {
      return res.status(200).json({
        completed: false,
        pending: true,
        message:
          result.message
      });
    }

    const record =
      result.record;

    res.status(200).json({
      completed: true,
      duplicate:
        result.duplicate === true,
      payment: {
        identifier:
          record.identifier,
        uid:
          record.uid,
        projectId:
          record.projectId,
        amount:
          record.amount,
        txid:
          record.txid,
        developerCompleted:
          true,
        pilot:
          record.pilot === true
      }
    });
  } catch (error) {
    respondPaymentError(
      res,
      error,
      'completed'
    );
  }
});

/* ======================================================================
   OUTGOING WALLET (App-to-User, A2U)
   ----------------------------------------------------------------------
   Incoming: Pioneer -> app wallet   (the /api/payments/* routes above)
   Outgoing: app wallet -> Pioneer   (this section)

   Flow for every payout (Pi Platform A2U):
     1. POST /v2/payments            (server API key)  -> payment identifier + recipient address
     2. Build, sign (wallet seed) and submit the blockchain transaction
     3. POST /v2/payments/{id}/complete with the txid
   The Pi blockchain accepts one A2U transaction at a time from the app
   wallet, so every payout goes through a single serial queue.
   ====================================================================== */
const payoutRecords = new Map();
const knownUsers = new Map();
const activityLog = [];          /* newest first, in memory (last 300) */
const activityPending = [];      /* waiting to be written to the database */
const SIGNIN_LOG_GAP_MS = 10 * 60 * 1000;
let payoutQueue = Promise.resolve();
let stellarChecked = false;
let stellarLib = null;

function stellarLibrary() {
  if (stellarLib || stellarChecked) return stellarLib;
  stellarChecked = true;

  for (const name of ['@stellar/stellar-sdk', 'stellar-sdk']) {
    try {
      stellarLib = require(name);
      break;
    } catch (error) {
      stellarLib = null;
    }
  }

  if (!stellarLib) {
    console.warn(
      '[A2U] No Stellar package installed. Add "stellar-sdk" to package.json to enable outgoing payments.'
    );
  }

  return stellarLib;
}

function walletPublicKey() {
  const sdk = stellarLibrary();
  if (!sdk || !PI_WALLET_SEED) return null;

  try {
    return sdk.Keypair.fromSecret(PI_WALLET_SEED).publicKey();
  } catch (error) {
    return null;
  }
}

function payoutsEnabled() {
  return Boolean(PI_API_KEY && PI_WALLET_SEED && walletPublicKey());
}

function isStaffUser(user) {
  return Boolean(
    user &&
    STAFF_USERNAMES.includes(
      String(user.username || '').toLowerCase()
    )
  );
}

/* Safe diagnostics (public information only): tells the operator WHY payouts are not ready. */
function a2uDiagnostics() {
  return {
    apiKeyConfigured: Boolean(PI_API_KEY),
    seedConfigured: Boolean(PI_WALLET_SEED),
    stellarPackageInstalled: Boolean(stellarLibrary()),
    seedValid: Boolean(walletPublicKey()),
    walletPublicKey: walletPublicKey()
  };
}

function isAdminUser(user) {
  return Boolean(
    user &&
    ADMIN_USERNAMES.includes(
      String(user.username || '').toLowerCase()
    )
  );
}

function rememberUser(user) {
  if (!user || !user.uid) return;

  const previous = knownUsers.get(user.uid);
  const now = Date.now();

  knownUsers.set(user.uid, {
    uid: user.uid,
    username: user.username,
    firstSeen: (previous && previous.firstSeen) || now,
    lastSeen: now,
    signIns: ((previous && previous.signIns) || 0) + 1
  });

  if (!previous || now - (previous.lastSeen || 0) > SIGNIN_LOG_GAP_MS) {
    logActivity(previous ? 'signin' : 'first_signin', user.uid, user.username, '');
  }

  if (knownUsers.size > 5000) {
    const oldest = knownUsers.keys().next().value;
    knownUsers.delete(oldest);
  }
}

function logActivity(event, uid, username, detail) {
  try {
    const entry = {
      at: Date.now(),
      event: String(event).slice(0, 40),
      uid: uid ? String(uid).slice(0, 100) : null,
      username: username ? String(username).slice(0, 100) : null,
      detail: detail ? String(detail).slice(0, 200) : ''
    };
    activityLog.unshift(entry);
    if (activityLog.length > 300) activityLog.length = 300;
    activityPending.push(entry);
    if (activityPending.length > 2000) activityPending.shift();
  } catch (error) { /* activity logging must never break a request */ }
}

function usernameOf(uid) {
  const known = knownUsers.get(uid);
  return known ? known.username : null;
}

function utcDay(ts) {
  return new Date(ts || Date.now()).toISOString().slice(0, 10);
}

function auditPayout(event, record) {
  console.log('[A2U]', JSON.stringify({
    event,
    id: record.id,
    kind: record.kind,
    uid: record.uid,
    amount: record.amount,
    status: record.status,
    txid: record.txid || null,
    by: record.requestedBy,
    at: new Date().toISOString()
  }));

  if (event === 'completed' || event === 'failed' || event === 'needs_review' || event === 'needs_completion' || event === 'blocked_duplicate') {
    logActivity(
      'payout_' + event,
      record.uid,
      usernameOf(record.uid),
      `${record.amount} ${NETWORK === 'testnet' ? 'Test-Pi' : 'Pi'} (${record.kind})`
    );
  }
}

function shortError(error) {
  if (error && error.piMessage && /wallet_address/i.test(error.piMessage)) {
    return 'This Pioneer has not allowed payouts yet. Ask them to open Tab 5 in the app and tap "Allow payouts to my wallet", then press Retry.';
  }
  if (error && error.piMessage) {
    return ('Pi Platform: ' + error.piMessage).slice(0, 240);
  }
  const codes =
    error &&
    error.response &&
    error.response.data &&
    error.response.data.extras &&
    error.response.data.extras.result_codes;

  const text = codes
    ? JSON.stringify(codes)
    : (error && error.message) || 'Payout failed.';

  return String(text).slice(0, 240);
}

function publicPayout(record) {
  return {
    id: record.id,
    kind: record.kind,
    amount: record.amount,
    memo: record.memo,
    status: record.status,
    txid: record.txid || null,
    createdAt: record.createdAt,
    completedAt: record.completedAt || null
  };
}

function adminPayout(record) {
  return Object.assign(publicPayout(record), {
    uid: record.uid,
    username: record.username || null,
    requestedBy: record.requestedBy,
    relatedPaymentId: record.relatedPaymentId || null,
    attempts: record.attempts,
    error: record.error || null
  });
}

function enqueuePayout(job) {
  const run = payoutQueue.catch(() => {}).then(job);
  payoutQueue = run.catch(() => {});
  return run;
}

/*
  Before a new A2U payment can be created, Pi requires any unfinished
  server payment to be completed (it has a txid) or cancelled (it has none).
*/
async function settleIncompleteServerPayments() {
  let list = [];

  try {
    const response = await callPiApi(
      'GET',
      '/payments/incomplete_server_payments'
    );
    list =
      (response.data && response.data.incomplete_server_payments) || [];
  } catch (error) {
    return;
  }

  for (const payment of list) {
    const id = payment && payment.identifier;
    if (!id) continue;

    const txid =
      payment.transaction && payment.transaction.txid;

    try {
      if (txid) {
        await callPiApi(
          'POST',
          `/payments/${encodeURIComponent(id)}/complete`,
          { txid }
        );
      } else {
        await callPiApi(
          'POST',
          `/payments/${encodeURIComponent(id)}/cancel`,
          {}
        );
      }
    } catch (error) {
      console.error('[A2U] could not settle incomplete payment', id);
    }
  }
}

async function runPayout(record) {
  record.status = 'sending';
  record.attempts += 1;
  record.error = null;
  auditPayout('sending', record);

  try {
    if (!payoutsEnabled()) {
      const error = new Error(
        'Outgoing wallet is not configured on the server (PI_API_KEY, PI_WALLET_SEED and the Stellar package are required).'
      );
      error.notSent = true;
      throw error;
    }

    const sdk = stellarLibrary();
    const keypair = sdk.Keypair.fromSecret(PI_WALLET_SEED);

    if (!record.txid) {
      /*
        FIX 1 - idempotency for pilot returns: one database row per contribution.
        Whoever inserts it first owns the return; any other attempt for the same
        contribution is blocked before a single Pi call is made.
      */
      if (record.kind === 'pilot-refund' && record.relatedPaymentId) {
        const claim = await claimPilotRefund(record);

        if (!claim.ok) {
          const error = new Error(claim.reason);
          error.notSent = true;
          error.duplicate = claim.duplicate === true;
          throw error;
        }
      }

      /* Write the payout record before any Pi is sent, so a restart shows it as needs_review. */
      await dbSaveNow('payout', record.id, record);

      await settleIncompleteServerPayments();

      const created = (await callPiApi(
        'POST',
        '/payments',
        {
          payment: {
            amount: r7(record.amount),
            memo: record.memo,
            metadata: {
              kind: record.kind,
              payoutId: record.id,
              v: 2
            },
            uid: record.uid
          }
        }
      )).data;

      const identifier = created && created.identifier;
      const destination =
        created && (created.to_address || created.recipient);

      if (!identifier || !destination) {
        const error = new Error(
          'Pi Platform did not return a payment identifier and recipient address.'
        );
        error.notSent = true;
        throw error;
      }

      record.paymentIdentifier = identifier;

      try {
        const ServerClass =
          (sdk.Horizon && sdk.Horizon.Server) || sdk.Server;
        const horizon = new ServerClass(PI_HORIZON_URL);
        const account = await horizon.loadAccount(
          keypair.publicKey()
        );
        const baseFee = await horizon.fetchBaseFee();
        const timebounds = await horizon.fetchTimebounds(180);

        const transaction = new sdk.TransactionBuilder(account, {
          fee: String(baseFee),
          networkPassphrase: PI_NETWORK_PASSPHRASE,
          timebounds
        })
          .addOperation(
            sdk.Operation.payment({
              destination,
              asset: sdk.Asset.native(),
              amount: r7(record.amount).toFixed(7)
            })
          )
          .addMemo(sdk.Memo.text(identifier))
          .build();

        transaction.sign(keypair);

        const result = await horizon.submitTransaction(transaction);
        record.txid = result.id || result.hash;
      } catch (error) {
        /*
          Horizon answered with a rejection -> nothing was sent: cancel the Pi
          payment so the payout can be retried safely.
          No answer at all (timeout/network) -> the transaction MAY have been
          sent, so we never retry or cancel automatically: needs_review.
        */
        if (error && error.response) {
          try {
            await callPiApi(
              'POST',
              `/payments/${encodeURIComponent(identifier)}/cancel`,
              {}
            );
          } catch (cancelError) {
            console.error('[A2U] cancel after rejection failed');
          }
          record.paymentIdentifier = null;
          error.notSent = true;
        } else {
          error.uncertain = true;
        }
        throw error;
      }
    }

    await callPiApi(
      'POST',
      `/payments/${encodeURIComponent(record.paymentIdentifier)}/complete`,
      { txid: record.txid }
    );

    record.status = 'completed';
    record.completedAt = Date.now();
    auditPayout('completed', record);
  } catch (error) {
    record.error = shortError(error);

    if (record.txid) record.status = 'needs_completion';
    else if (error && error.duplicate) record.status = 'blocked_duplicate';
    else if (error && error.uncertain) record.status = 'needs_review';
    else record.status = 'failed';

    auditPayout(record.status, record);
  }

  return record;
}

function requestPayout(options) {
  const uid = String(options.uid || '').trim();
  const amount = r7(Number(options.amount));
  const kind = options.kind === 'pilot-refund' ? 'pilot-refund' : 'bonus';

  if (!uid || uid.length > 100) {
    const error = new Error('A valid recipient uid is required.');
    error.status = 400;
    throw error;
  }

  if (!Number.isFinite(amount) || amount < MIN_PAYOUT_PI) {
    const error = new Error(
      `Amount must be at least ${MIN_PAYOUT_PI} Pi.`
    );
    error.status = 400;
    throw error;
  }

  if (kind === 'bonus') {
    if (amount > MAX_PAYOUT_PI + 1e-9) {
      const error = new Error(
        `Amount is above the maximum single payout (${MAX_PAYOUT_PI} Pi).`
      );
      error.status = 400;
      throw error;
    }

    const today = utcDay();
    let sentToday = 0;

    for (const record of payoutRecords.values()) {
      if (
        record.kind === 'bonus' &&
        record.status !== 'failed' &&
        utcDay(record.createdAt) === today
      ) {
        sentToday += record.amount;
      }
    }

    if (sentToday + amount > DAILY_PAYOUT_CAP_PI + 1e-9) {
      const error = new Error(
        `Daily payout limit reached (${DAILY_PAYOUT_CAP_PI} Pi per UTC day).`
      );
      error.status = 429;
      throw error;
    }
  }

  if (kind === 'pilot-refund' && options.relatedPaymentId) {
    for (const record of payoutRecords.values()) {
      if (
        record.kind === 'pilot-refund' &&
        record.relatedPaymentId === options.relatedPaymentId &&
        record.status !== 'failed'
      ) {
        return { record, done: Promise.resolve(record) };
      }
    }
  }

  const record = {
    id: 'po_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    kind,
    uid,
    username: options.username || null,
    amount,
    memo: String(options.memo || 'Civic Legacy payout').slice(0, 100),
    relatedPaymentId: options.relatedPaymentId || null,
    requestedBy: options.requestedBy || 'system',
    status: 'queued',
    txid: null,
    paymentIdentifier: null,
    attempts: 0,
    error: null,
    createdAt: Date.now(),
    completedAt: null
  };

  payoutRecords.set(record.id, record);
  auditPayout('queued', record);

  const done = enqueuePayout(() => runPayout(record));
  done.catch(() => {});

  return { record, done };
}

function queuePilotRefund(paymentRecord) {
  try {
    const known = knownUsers.get(paymentRecord.uid);

    requestPayout({
      uid: paymentRecord.uid,
      username: known && known.username,
      amount: paymentRecord.amount,
      kind: 'pilot-refund',
      memo: `Civic Legacy pilot-phase return (${paymentRecord.projectId})`,
      relatedPaymentId: paymentRecord.identifier,
      requestedBy: 'system'
    });
  } catch (error) {
    console.error('[A2U] pilot return could not be queued:', error.message);
  }
}

async function walletBalance() {
  try {
    const sdk = stellarLibrary();
    const publicKey = walletPublicKey();
    if (!sdk || !publicKey) return null;

    const ServerClass =
      (sdk.Horizon && sdk.Horizon.Server) || sdk.Server;
    const account = await new ServerClass(PI_HORIZON_URL)
      .loadAccount(publicKey);
    const native = (account.balances || [])
      .find(item => item.asset_type === 'native');

    return native ? Number(native.balance) : null;
  } catch (error) {
    return null;
  }
}

app.get('/api/config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(200).json({
    network: NETWORK,
    pilotAutoRefund: PILOT_AUTO_REFUND,
    payoutsEnabled: payoutsEnabled(),
    maxPayoutPi: MAX_PAYOUT_PI,
    civic: {
      votes: true,
      checkins: true,
      heirs: heirStorageEnabled(),
      storage: civicStorageMode()
    }
  });
});

/* Any signed-in Pioneer: payouts that were sent to THEM. */
app.get('/api/payouts/mine', async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const user = await requirePiUser(req, res);
  if (!user) return;

  const mine = Array.from(payoutRecords.values())
    .filter(record => record.uid === user.uid)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 50)
    .map(publicPayout);

  res.status(200).json({ payouts: mine });
});

/*
  Operator / staff console status.
  - ADMIN_PI_USERNAMES  -> { admin: true,  canSend: true }
  - STAFF_PI_USERNAMES  -> { admin: false, staff: true, canSend: false }  (read-only)
  - everybody else      -> { admin: false }
*/
function buildMembers() {
  const byUid = new Map();

  function row(uid) {
    if (!byUid.has(uid)) {
      byUid.set(uid, {
        uid,
        username: null,
        lastSeen: null,
        type: NETWORK === 'testnet' ? 'Testnet' : 'Mainnet',
        contributedPi: 0,
        pilotPi: 0,
        payments: 0,
        projects: {},
        lastTxid: null,
        lastPaymentAt: null
      });
    }
    return byUid.get(uid);
  }

  for (const known of knownUsers.values()) {
    const r = row(known.uid);
    r.username = known.username;
    r.lastSeen = known.lastSeen;
    r.firstSeen = known.firstSeen || known.lastSeen;
    r.signIns = known.signIns || 0;
  }

  for (const record of paymentRecords.values()) {
    if (record.status !== 'completed') continue;
    const r = row(record.uid);
    r.payments += 1;
    if (record.pilot) r.pilotPi = r7(r.pilotPi + record.amount);
    else r.contributedPi = r7(r.contributedPi + record.amount);
    r.projects[record.projectId] = r7(
      (r.projects[record.projectId] || 0) + record.amount
    );
    if (!r.lastPaymentAt || (record.completedAt || 0) >= r.lastPaymentAt) {
      r.lastPaymentAt = record.completedAt || r.lastPaymentAt;
      r.lastTxid = record.txid || r.lastTxid;
    }
  }

  return Array.from(byUid.values())
    .sort((a, b) =>
      (b.contributedPi - a.contributedPi) ||
      ((b.lastSeen || 0) - (a.lastSeen || 0)))
    .slice(0, 500);
}

app.post('/api/admin/status', async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const user = await requirePiUser(req, res);
  if (!user) return;

  const admin = isAdminUser(user);
  const staff = !admin && isStaffUser(user);

  if (!admin && !staff) {
    return res.status(200).json({ admin: false });
  }

  const allPayouts = Array.from(payoutRecords.values());

  const recent = allPayouts
    .slice()
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 30)
    .map(adminPayout);

  const users = Array.from(knownUsers.values())
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .slice(0, 200)
    .map(item => ({ uid: item.uid, username: item.username }));

  const paidUids = new Set(
    allPayouts
      .filter(item => item.status === 'completed')
      .map(item => item.uid)
  );

  res.status(200).json({
    admin,
    staff,
    canSend: admin,
    network: NETWORK,
    payoutsEnabled: payoutsEnabled(),
    a2u: a2uDiagnostics(),
    a2uProgress: {
      uniqueRecipients: paidUids.size,
      target: A2U_UNIQUE_TARGET
    },
    pilotAutoRefund: PILOT_AUTO_REFUND,
    maxPayoutPi: MAX_PAYOUT_PI,
    dailyCapPi: DAILY_PAYOUT_CAP_PI,
    walletPublicKey: walletPublicKey(),
    walletBalance: await walletBalance(),
    users,
    members: buildMembers(),
    payouts: recent,
    database: databaseStatus(),
    heldRefunds: Array.from(paymentRecords.values())
      .filter(item => item.refundHeld === true)
      .map(item => ({
        paymentId: item.identifier,
        uid: item.uid,
        username: usernameOf(item.uid),
        projectId: item.projectId,
        amount: item.amount,
        txid: item.txid || null,
        reason: item.refundHeldReason || null
      })),
    civic: civicAdminSummary(),
    activity: activityLog.slice(0, 300)
  });
});

/* Operator sends Pi from the app wallet to one Pioneer. */
app.post('/api/admin/payout', async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const admin = await requirePiUser(req, res);
  if (!admin) return;

  if (!isAdminUser(admin)) {
    return res.status(403).json({
      sent: false,
      error: 'Operator access only.'
    });
  }

  if (!payoutsEnabled()) {
    return res.status(503).json({
      sent: false,
      error:
        'Outgoing wallet is not ready: set PI_API_KEY and PI_WALLET_SEED on the server and install the Stellar package.'
    });
  }

  const uid =
    typeof req.body?.uid === 'string'
      ? req.body.uid.trim()
      : '';
  const memo =
    typeof req.body?.memo === 'string'
      ? req.body.memo.trim()
      : '';

  try {
    const known = knownUsers.get(uid);

    const { record, done } = requestPayout({
      uid,
      username: known && known.username,
      amount: req.body && req.body.amount,
      kind: 'bonus',
      memo: memo || 'Civic Legacy bonus',
      requestedBy: admin.username
    });

    await done;

    res.status(record.status === 'completed' ? 200 : 502).json({
      sent: record.status === 'completed',
      payout: adminPayout(record),
      error: record.status === 'completed' ? undefined : record.error
    });
  } catch (error) {
    console.error('[A2U PAYOUT]', error.message);
    res.status(error.status || 500).json({
      sent: false,
      error: error.message || 'Payout failed.'
    });
  }
});

/* Operator retries a payout that failed before sending, or only needs its final "complete". */
app.post('/api/admin/payout/retry', async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const admin = await requirePiUser(req, res);
  if (!admin) return;

  if (!isAdminUser(admin)) {
    return res.status(403).json({
      sent: false,
      error: 'Operator access only.'
    });
  }

  const id =
    typeof req.body?.id === 'string'
      ? req.body.id.trim()
      : '';
  const record = payoutRecords.get(id);

  if (!record) {
    return res.status(404).json({ sent: false, error: 'Payout not found.' });
  }

  if (
    record.status !== 'failed' &&
    record.status !== 'needs_completion'
  ) {
    return res.status(409).json({
      sent: false,
      error:
        'Only failed or needs_completion payouts can be retried. A needs_review payout must be checked in the app wallet first.'
    });
  }

  const done = enqueuePayout(() => runPayout(record));
  await done.catch(() => {});

  res.status(record.status === 'completed' ? 200 : 502).json({
    sent: record.status === 'completed',
    payout: adminPayout(record)
  });
});

/* ======================================================================
   FIX 3 - CIVIC RECORDS ON THE SERVER (votes, daily check-ins, heirs)
   ----------------------------------------------------------------------
   Every route below needs a Pi access token that the Pi Platform confirms
   (requirePiUser), so a record always belongs to a real, signed-in Pioneer.
     - votes      one Pioneer = one vote per budget line
     - check-ins  one per Pioneer, per project, per UTC day
     - heirs      readable ONLY by the Pioneer who registered them; the name,
                  skills and receiving-account text are encrypted at rest
   With DATABASE_URL the records are saved in PostgreSQL; without it they are
   kept in memory and the API says so ("storage": "memory").
   ====================================================================== */
const HEIR_ENCRYPTION_KEY = process.env.HEIR_ENCRYPTION_KEY || '';
const MAX_HEIRS_PER_PIONEER = 10;
const HEIR_ACCOUNT_TYPES = ['pi_wallet', 'bank', 'card', 'digital', 'other'];

/*
  Budget lines that accept votes. Override without editing code:
    BALLOT_CATALOG_JSON=[{"id":"b1","closesAt":"2027-01-05T00:00:00Z"},{"id":"b3","open":false}]
*/
const DEFAULT_BALLOTS = [
  { id: 'b1', open: true },
  { id: 'b2', open: true },
  { id: 'b3', open: false },
  { id: 'b4', open: false },
  { id: 'b5', open: false }
];

function loadBallotCatalog() {
  const raw = process.env.BALLOT_CATALOG_JSON;
  let source = DEFAULT_BALLOTS;

  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error('Expected a JSON array.');
      source = parsed;
    } catch (error) {
      console.error('[BALLOT_CATALOG_JSON] Invalid catalog; using built-in fallback:', error.message);
    }
  }

  const catalog = new Map();

  for (const item of source) {
    const id = String((item && item.id) || '').trim();
    if (!/^[A-Za-z0-9_.-]{1,60}$/.test(id)) continue;

    const closesAt = item.closesAt == null
      ? null
      : (Number.isFinite(Number(item.closesAt)) ? Number(item.closesAt) : Date.parse(item.closesAt));

    catalog.set(id, {
      id,
      open: item.open !== false,
      closesAt: Number.isFinite(closesAt) ? closesAt : null
    });
  }

  return catalog;
}

const ballotCatalog = loadBallotCatalog();
const civic = {
  votes: new Map(),      /* ballotId -> Map(uid -> { choice, at }) */
  checkins: new Map(),   /* projectId|day -> Set(uid) */
  heirs: new Map(),      /* uid -> [ stored heir ] */
  ballotCatalog
};

function civicStorageMode() {
  return dbState.loaded ? 'postgres' : 'memory';
}

/* While a configured database is still starting, writes wait instead of going to memory only. */
function civicWritable(res) {
  if (DATABASE_URL && !dbState.loaded) {
    res.status(503).json({
      saved: false,
      error: 'Storage is starting. Please try again in a moment.'
    });
    return false;
  }
  return true;
}

function heirStorageEnabled() {
  return Boolean(HEIR_ENCRYPTION_KEY);
}

function heirKey() {
  return crypto.createHash('sha256').update(HEIR_ENCRYPTION_KEY).digest();
}

function sealHeir(fields) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', heirKey(), iv);
  const body = Buffer.concat([
    cipher.update(JSON.stringify(fields), 'utf8'),
    cipher.final()
  ]);

  return [iv, cipher.getAuthTag(), body]
    .map(part => part.toString('base64'))
    .join('.');
}

function openHeir(sealed) {
  try {
    const [iv, tag, body] = String(sealed).split('.').map(part => Buffer.from(part, 'base64'));
    const decipher = crypto.createDecipheriv('aes-256-gcm', heirKey(), iv);
    decipher.setAuthTag(tag);

    return JSON.parse(
      Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8')
    );
  } catch (error) {
    return null;
  }
}

function publicHeir(stored) {
  const fields = openHeir(stored.sealed) || {};

  return {
    id: stored.id,
    rel: stored.rel,
    share: stored.share,
    accType: stored.accType,
    name: fields.name || '',
    qual: fields.qual || '',
    accAddr: fields.accAddr || '',
    at: stored.at
  };
}

function ballotCounts(ballotId) {
  let citizen = 0;
  let state = 0;

  for (const vote of (civic.votes.get(ballotId) || new Map()).values()) {
    if (vote.choice === 'CITIZEN') citizen += 1;
    else state += 1;
  }

  return { citizen, state };
}

function ballotOpen(ballot) {
  return Boolean(
    ballot &&
    ballot.open &&
    (ballot.closesAt == null || Date.now() < ballot.closesAt)
  );
}

function checkinSet(projectId, day) {
  const key = projectId + '|' + day;
  if (!civic.checkins.has(key)) civic.checkins.set(key, new Set());
  return civic.checkins.get(key);
}

function civicAdminSummary() {
  let votes = 0;
  let heirRecords = 0;
  let checkinsToday = 0;
  const today = utcDay();

  for (const map of civic.votes.values()) votes += map.size;
  for (const list of civic.heirs.values()) heirRecords += list.length;
  for (const [key, set] of civic.checkins) {
    if (key.endsWith('|' + today)) checkinsToday += set.size;
  }

  return {
    storage: civicStorageMode(),
    votes,
    checkinsToday,
    heirRecords,
    heirStorageEnabled: heirStorageEnabled()
  };
}

async function civicLoad() {
  const votes = await dbPool.query(
    'SELECT ballot_id, uid, choice, at FROM picivic_votes WHERE network = $1',
    [NETWORK]
  );
  for (const row of votes.rows) {
    if (!civic.votes.has(row.ballot_id)) civic.votes.set(row.ballot_id, new Map());
    civic.votes.get(row.ballot_id).set(row.uid, { choice: row.choice, at: Number(row.at) });
  }

  /* Only recent days are needed in memory; older check-ins stay in the database. */
  const since = utcDay(Date.now() - 2 * 24 * 60 * 60 * 1000);
  const checkins = await dbPool.query(
    'SELECT project_id, uid, day FROM picivic_checkins WHERE network = $1 AND day >= $2',
    [NETWORK, since]
  );
  for (const row of checkins.rows) checkinSet(row.project_id, row.day).add(row.uid);

  const heirs = await dbPool.query(
    'SELECT uid, data FROM picivic_heirs WHERE network = $1 ORDER BY at ASC',
    [NETWORK]
  );
  for (const row of heirs.rows) {
    const data = parseJsonb(row.data);
    if (!data || !data.id) continue;
    if (!civic.heirs.has(row.uid)) civic.heirs.set(row.uid, []);
    civic.heirs.get(row.uid).push(data);
  }
}

/* Public, read-only: what the server can actually vouch for. No personal data. */
app.get('/api/civic/state', (req, res) => {
  res.set('Cache-Control', 'no-store');

  const today = utcDay();

  res.status(200).json({
    network: NETWORK,
    storage: civicStorageMode(),
    pilotAutoRefund: PILOT_AUTO_REFUND,
    projects: Array.from(projectCatalog.values()).map(project => {
      const verified = verifiedTotals(project.id);

      return {
        id: project.id,
        target: project.target,
        minStake: project.minStake,
        maxCap: project.maxCap,
        status: project.status,
        raised: project.raised,
        baselineRaised: project.baseRaised,
        verifiedRaised: verified.amount,
        verifiedContributors: verified.contributors,
        pilotParticipations: verified.pilotCount,
        checkinsToday: checkinSet(project.id, today).size
      };
    }),
    ballots: Array.from(ballotCatalog.values()).map(ballot =>
      Object.assign(
        { id: ballot.id, open: ballotOpen(ballot), closesAt: ballot.closesAt },
        ballotCounts(ballot.id)
      )
    )
  });
});

/* The signed-in Pioneer's own civic records. */
app.get('/api/civic/me', async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const user = await requirePiUser(req, res);
  if (!user) return;

  const votes = {};
  for (const [ballotId, map] of civic.votes) {
    const vote = map.get(user.uid);
    if (vote) votes[ballotId] = vote.choice;
  }

  const today = utcDay();
  const checkins = {};
  for (const project of projectCatalog.values()) {
    if (checkinSet(project.id, today).has(user.uid)) checkins[project.id] = today;
  }

  res.status(200).json({
    storage: civicStorageMode(),
    votes,
    checkins,
    heirStorageEnabled: heirStorageEnabled(),
    heirs: heirStorageEnabled()
      ? (civic.heirs.get(user.uid) || []).map(publicHeir)
      : []
  });
});

app.post('/api/civic/vote', async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const user = await requirePiUser(req, res);
  if (!user) return;

  const ballotId =
    typeof req.body?.ballotId === 'string' ? req.body.ballotId.trim() : '';
  const choice = req.body?.choice;
  const ballot = ballotCatalog.get(ballotId);

  if (!ballot) {
    return res.status(404).json({ saved: false, error: 'This budget line is not in the server ballot catalog.' });
  }
  if (choice !== 'CITIZEN' && choice !== 'STATE') {
    return res.status(400).json({ saved: false, error: 'Choice must be CITIZEN or STATE.' });
  }
  if (!ballotOpen(ballot)) {
    return res.status(409).json({ saved: false, closed: true, error: 'Voting on this budget line is closed.' });
  }
  if (!civicWritable(res)) return;

  if (!civic.votes.has(ballotId)) civic.votes.set(ballotId, new Map());
  const votes = civic.votes.get(ballotId);
  const previous = votes.get(user.uid);

  if (previous) {
    return res.status(409).json({
      saved: false,
      alreadyVoted: true,
      choice: previous.choice,
      counts: ballotCounts(ballotId),
      error: 'You have already voted on this budget line.'
    });
  }

  const vote = { choice, at: Date.now() };
  /* Reserved in memory first, so two simultaneous requests cannot both pass. */
  votes.set(user.uid, vote);

  if (dbState.loaded) {
    try {
      const inserted = await dbPool.query(
        'INSERT INTO picivic_votes (network, ballot_id, uid, choice, at) VALUES ($1, $2, $3, $4, $5) ' +
        'ON CONFLICT (network, ballot_id, uid) DO NOTHING RETURNING uid',
        [NETWORK, ballotId, user.uid, choice, vote.at]
      );

      if (inserted.rows.length !== 1) {
        return res.status(409).json({
          saved: false,
          alreadyVoted: true,
          counts: ballotCounts(ballotId),
          error: 'You have already voted on this budget line.'
        });
      }
    } catch (error) {
      votes.delete(user.uid);
      console.error('[CIVIC] vote save failed:', dbShortError(error));
      return res.status(503).json({ saved: false, error: 'The vote could not be saved. Please try again.' });
    }
  }

  logActivity('vote', user.uid, user.username, `${ballotId}: ${choice}`);

  return res.status(200).json({
    saved: true,
    storage: civicStorageMode(),
    ballotId,
    choice,
    counts: ballotCounts(ballotId)
  });
});

app.post('/api/civic/checkin', async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const user = await requirePiUser(req, res);
  if (!user) return;

  const projectId =
    typeof req.body?.projectId === 'string' ? req.body.projectId.trim() : '';
  const project = projectCatalog.get(projectId);

  if (!project) {
    return res.status(404).json({ saved: false, error: 'This project is not in the server catalog.' });
  }
  if (project.status !== 'FUNDING') {
    return res.status(409).json({ saved: false, closed: true, error: 'This project is fully funded; its broadcast is no longer active.' });
  }
  if (!civicWritable(res)) return;

  const day = utcDay();
  const set = checkinSet(projectId, day);

  if (set.has(user.uid)) {
    return res.status(409).json({
      saved: false,
      alreadyCheckedIn: true,
      day,
      checkinsToday: set.size,
      error: 'You already checked in on this project today.'
    });
  }

  set.add(user.uid);

  if (dbState.loaded) {
    try {
      const inserted = await dbPool.query(
        'INSERT INTO picivic_checkins (network, project_id, uid, day, at) VALUES ($1, $2, $3, $4, $5) ' +
        'ON CONFLICT (network, project_id, uid, day) DO NOTHING RETURNING uid',
        [NETWORK, projectId, user.uid, day, Date.now()]
      );

      if (inserted.rows.length !== 1) {
        return res.status(409).json({
          saved: false,
          alreadyCheckedIn: true,
          day,
          checkinsToday: set.size,
          error: 'You already checked in on this project today.'
        });
      }
    } catch (error) {
      set.delete(user.uid);
      console.error('[CIVIC] check-in save failed:', dbShortError(error));
      return res.status(503).json({ saved: false, error: 'The check-in could not be saved. Please try again.' });
    }
  }

  logActivity('checkin', user.uid, user.username, projectId);

  /* A check-in is a participation record only: it never creates a payout or a balance. */
  return res.status(200).json({
    saved: true,
    storage: civicStorageMode(),
    projectId,
    day,
    checkinsToday: set.size,
    rewardPaid: false
  });
});

function heirInput(body) {
  const text = (value, max) =>
    typeof value === 'string' ? value.trim().slice(0, max + 1) : '';

  const heir = {
    id: text(body && body.id, 60),
    name: text(body && body.name, 80),
    rel: text(body && body.rel, 40),
    qual: text(body && body.qual, 120),
    share: Math.round(Number(body && body.share) * 100) / 100,
    accType: HEIR_ACCOUNT_TYPES.includes(body && body.accType) ? body.accType : 'pi_wallet',
    accAddr: text(body && body.accAddr, 120)
  };

  if (!/^h_[A-Za-z0-9_]{3,56}$/.test(heir.id)) return { error: 'A valid heir id is required.' };
  if (!heir.name || heir.name.length > 80) return { error: 'Enter a beneficiary name (up to 80 characters).' };
  if (!heir.qual || heir.qual.length > 120) return { error: 'Enter skills / qualification (up to 120 characters).' };
  if (!heir.rel || heir.rel.length > 40) return { error: 'Enter the relationship.' };
  if (!Number.isFinite(heir.share) || heir.share <= 0 || heir.share > 100) {
    return { error: 'Inheritance share must be between 0 and 100%.' };
  }
  if (heir.accAddr.length > 120) return { error: 'The account text is too long.' };

  const flat = heir.accAddr.replace(/[\s-]/g, '');
  if (heir.accAddr) {
    if (heir.accType === 'pi_wallet' && !/^G[A-Z2-7]{55}$/.test(flat)) {
      return { error: 'A Pi wallet address starts with G and has 56 characters.' };
    }
    if (heir.accType === 'card' && !/^\d{4}$/.test(flat)) {
      return { error: 'For a card enter only the last 4 digits. Never enter a full card number.' };
    }
    if (heir.accType !== 'pi_wallet' && /\d{13,19}/.test(flat)) {
      return { error: 'This looks like a full card number and is not accepted.' };
    }
  }

  return { heir };
}

app.post('/api/civic/heirs', async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const user = await requirePiUser(req, res);
  if (!user) return;

  if (!heirStorageEnabled()) {
    return res.status(503).json({
      saved: false,
      heirStorageEnabled: false,
      error: 'Protected heir storage is not switched on for this server (HEIR_ENCRYPTION_KEY). The record stays on your device only.'
    });
  }

  const { heir, error } = heirInput(req.body);
  if (error) return res.status(400).json({ saved: false, error });
  if (!civicWritable(res)) return;

  const list = civic.heirs.get(user.uid) || [];
  const existing = list.find(item => item.id === heir.id);
  const others = list.filter(item => item.id !== heir.id);

  if (!existing && list.length >= MAX_HEIRS_PER_PIONEER) {
    return res.status(409).json({ saved: false, error: `At most ${MAX_HEIRS_PER_PIONEER} beneficiaries can be registered.` });
  }

  const allocated = others.reduce((sum, item) => sum + item.share, 0);
  if (r7(allocated + heir.share) > 100) {
    return res.status(409).json({
      saved: false,
      error: `Total inheritance cannot exceed 100%. Already allocated ${r7(allocated)}%.`
    });
  }

  const stored = {
    id: heir.id,
    rel: heir.rel,
    share: heir.share,
    accType: heir.accType,
    sealed: sealHeir({ name: heir.name, qual: heir.qual, accAddr: heir.accAddr }),
    at: (existing && existing.at) || Date.now()
  };

  if (dbState.loaded) {
    try {
      await dbPool.query(
        'INSERT INTO picivic_heirs (network, uid, id, data, at) VALUES ($1, $2, $3, $4::jsonb, $5) ' +
        'ON CONFLICT (network, uid, id) DO UPDATE SET data = EXCLUDED.data',
        [NETWORK, user.uid, stored.id, JSON.stringify(stored), stored.at]
      );
    } catch (dbError) {
      console.error('[CIVIC] heir save failed:', dbShortError(dbError));
      return res.status(503).json({ saved: false, error: 'The beneficiary could not be saved. Please try again.' });
    }
  }

  civic.heirs.set(user.uid, others.concat(stored));
  /* The activity log records only THAT a record changed - never the heir's name or account. */
  logActivity('heir_saved', user.uid, user.username, `${stored.share}% share`);

  return res.status(200).json({
    saved: true,
    storage: civicStorageMode(),
    heirs: civic.heirs.get(user.uid).map(publicHeir)
  });
});

app.post('/api/civic/heirs/remove', async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const user = await requirePiUser(req, res);
  if (!user) return;

  const id = typeof req.body?.id === 'string' ? req.body.id.trim() : '';
  const list = civic.heirs.get(user.uid) || [];

  if (!id || !list.some(item => item.id === id)) {
    return res.status(404).json({ removed: false, error: 'Beneficiary not found.' });
  }
  if (!civicWritable(res)) return;

  if (dbState.loaded) {
    try {
      await dbPool.query(
        'DELETE FROM picivic_heirs WHERE network = $1 AND uid = $2 AND id = $3',
        [NETWORK, user.uid, id]
      );
    } catch (dbError) {
      console.error('[CIVIC] heir delete failed:', dbShortError(dbError));
      return res.status(503).json({ removed: false, error: 'The beneficiary could not be removed. Please try again.' });
    }
  }

  civic.heirs.set(user.uid, list.filter(item => item.id !== id));
  logActivity('heir_removed', user.uid, user.username, '');

  return res.status(200).json({
    removed: true,
    heirs: civic.heirs.get(user.uid).map(publicHeir)
  });
});

/*
  The folder is served as the web app, so server-side files are never sent to a browser.
*/
const PRIVATE_FILE_PATTERN =
  /^\/(server\.js|package(-lock)?\.json|dockerfile.*|.*\.md|node_modules(\/.*)?|test(\/.*)?|.*\.test\.js)$/i;

app.use((req, res, next) => {
  if (PRIVATE_FILE_PATTERN.test(req.path)) {
    return res.status(404).json({ error: 'Not found.' });
  }
  return next();
});

app.use(express.static(__dirname));

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({
      error:
        'API endpoint not found.'
    });
  }

  return res.sendFile(
    path.join(
      __dirname,
      'index.html'
    ),
    error => {
      if (error && !res.headersSent) {
        res.status(404).json({
          error: 'Not found. This server only provides the Civic Legacy API.'
        });
      }
    }
  );
});

process.on('unhandledRejection', reason => {
  console.error(
    '[UNHANDLED REJECTION]',
    reason && reason.message ? reason.message : reason
  );
});

/* ------------------------------------------------------------------
   Optional PostgreSQL persistence.
   Set DATABASE_URL on the service to keep Pioneers, contributions,
   payouts and the activity log across restarts. Without it the server
   keeps working in memory exactly as before. Rows are separated by
   NETWORK, so Testnet and Mainnet can never read each other's data.
------------------------------------------------------------------- */
const DATABASE_URL = process.env.DATABASE_URL || '';
const DB_FLUSH_MS = 2000;
const dbState = {
  configured: Boolean(DATABASE_URL),
  connected: false,
  loaded: false,
  error: null,
  lastSavedAt: null
};
let dbPool = null;
let dbFlushing = false;
let dbStarting = false;
const dbSaved = { payment: new Map(), payout: new Map(), user: new Map() };

function databaseStatus() {
  return {
    configured: dbState.configured,
    connected: dbState.connected,
    loaded: dbState.loaded,
    lastSavedAt: dbState.lastSavedAt,
    error: dbState.error
  };
}

function dbShortError(error) {
  return String((error && error.message) || error || 'unknown error')
    .replace(/postgres(ql)?:\/\/[^\s]+/gi, 'postgres://…')
    .slice(0, 160);
}

function dbSslOption() {
  if (process.env.DATABASE_SSL === 'false') return false;
  if (/@(localhost|127\.0\.0\.1)[:/]/.test(DATABASE_URL)) return false;
  return { rejectUnauthorized: false };
}

async function dbInit() {
  if (!DATABASE_URL) return false;

  try {
    if (!dbPool) {
      const { Pool } = require('pg');
      dbPool = new Pool({
        connectionString: DATABASE_URL,
        ssl: dbSslOption(),
        max: 4,
        connectionTimeoutMillis: 10000
      });
      dbPool.on('error', error => {
        console.error('[DB] pool error:', dbShortError(error));
      });
    }

    await dbPool.query(
      'CREATE TABLE IF NOT EXISTS picivic_records (' +
      'network text NOT NULL, kind text NOT NULL, id text NOT NULL, ' +
      'data jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), ' +
      'PRIMARY KEY (network, kind, id))'
    );
    await dbPool.query(
      'CREATE TABLE IF NOT EXISTS picivic_activity (' +
      'id bigserial PRIMARY KEY, network text NOT NULL, at bigint NOT NULL, ' +
      'event text NOT NULL, uid text, username text, detail text)'
    );
    await dbPool.query(
      'CREATE INDEX IF NOT EXISTS picivic_activity_idx ON picivic_activity (network, at DESC)'
    );
    /* One row per contribution that has a pilot return: the primary key makes a second return impossible. */
    await dbPool.query(
      'CREATE TABLE IF NOT EXISTS picivic_refund_claims (' +
      'network text NOT NULL, payment_id text NOT NULL, payout_id text NOT NULL, ' +
      'at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (network, payment_id))'
    );
    /* One Pioneer = one vote per budget line (enforced by the primary key). */
    await dbPool.query(
      'CREATE TABLE IF NOT EXISTS picivic_votes (' +
      'network text NOT NULL, ballot_id text NOT NULL, uid text NOT NULL, ' +
      'choice text NOT NULL, at bigint NOT NULL, PRIMARY KEY (network, ballot_id, uid))'
    );
    /* One check-in per Pioneer, per project, per UTC day (enforced by the primary key). */
    await dbPool.query(
      'CREATE TABLE IF NOT EXISTS picivic_checkins (' +
      'network text NOT NULL, project_id text NOT NULL, uid text NOT NULL, ' +
      'day text NOT NULL, at bigint NOT NULL, PRIMARY KEY (network, project_id, uid, day))'
    );
    /* Heir records: personal fields are stored encrypted (see HEIR_ENCRYPTION_KEY). */
    await dbPool.query(
      'CREATE TABLE IF NOT EXISTS picivic_heirs (' +
      'network text NOT NULL, uid text NOT NULL, id text NOT NULL, ' +
      'data jsonb NOT NULL, at bigint NOT NULL, PRIMARY KEY (network, uid, id))'
    );

    dbState.connected = true;
    dbState.error = null;
    return true;
  } catch (error) {
    dbState.connected = false;
    dbState.error = dbShortError(error);
    console.error('[DB] could not connect:', dbState.error);
    return false;
  }
}

function parseJsonb(value) {
  return typeof value === 'string' ? JSON.parse(value) : value;
}

async function dbLoad() {
  const records = await dbPool.query(
    'SELECT kind, id, data FROM picivic_records WHERE network = $1',
    [NETWORK]
  );

  for (const row of records.rows) {
    const data = parseJsonb(row.data);
    if (!data || typeof data !== 'object') continue;

    if (row.kind === 'payment') {
      /* A completion that was interrupted by the restart goes back to "approved" so it can be finished. */
      if (data.status === 'completing') data.status = 'approved';
      paymentRecords.set(row.id, data);
    } else if (row.kind === 'payout') {
      if (data.status === 'sending' || data.status === 'queued') {
        data.status = 'needs_review';
        data.error =
          'The server restarted while this payout was in progress. ' +
          'Check the app wallet before retrying.';
      }
      payoutRecords.set(row.id, data);
    } else if (row.kind === 'user') knownUsers.set(row.id, data);
    else continue;

    if (dbSaved[row.kind]) {
      dbSaved[row.kind].set(row.id, JSON.stringify(data));
    }
  }

  const activity = await dbPool.query(
    'SELECT at, event, uid, username, detail FROM picivic_activity ' +
    'WHERE network = $1 ORDER BY at DESC LIMIT 200',
    [NETWORK]
  );

  for (const row of activity.rows) {
    activityLog.push({
      at: Number(row.at),
      event: row.event,
      uid: row.uid,
      username: row.username,
      detail: row.detail || ''
    });
  }

  /* FIX 2: rebuild every project's raised total and 100% lock from the saved payments. */
  recomputeProjectTotals();

  await civicLoad();

  console.log(
    `[DB] loaded ${paymentRecords.size} payments, ${payoutRecords.size} payouts, ` +
    `${knownUsers.size} Pioneers, ${activityLog.length} activity entries`
  );
}

async function dbFlush() {
  if (!dbPool || !dbState.connected || !dbState.loaded || dbFlushing) return;
  dbFlushing = true;

  try {
    const groups = [
      ['payment', paymentRecords],
      ['payout', payoutRecords],
      ['user', knownUsers]
    ];

    for (const [kind, map] of groups) {
      const saved = dbSaved[kind];

      for (const [id, record] of map) {
        const signature = JSON.stringify(record);
        if (saved.get(id) === signature) continue;

        await dbPool.query(
          'INSERT INTO picivic_records (network, kind, id, data, updated_at) ' +
          'VALUES ($1, $2, $3, $4::jsonb, now()) ' +
          'ON CONFLICT (network, kind, id) DO UPDATE ' +
          'SET data = EXCLUDED.data, updated_at = now()',
          [NETWORK, kind, String(id), signature]
        );
        saved.set(id, signature);
      }

      for (const id of Array.from(saved.keys())) {
        if (map.has(id)) continue;
        await dbPool.query(
          'DELETE FROM picivic_records WHERE network = $1 AND kind = $2 AND id = $3',
          [NETWORK, kind, String(id)]
        );
        saved.delete(id);
      }
    }

    while (activityPending.length) {
      const entry = activityPending[0];
      await dbPool.query(
        'INSERT INTO picivic_activity (network, at, event, uid, username, detail) ' +
        'VALUES ($1, $2, $3, $4, $5, $6)',
        [NETWORK, entry.at, entry.event, entry.uid, entry.username, entry.detail]
      );
      activityPending.shift();
    }

    dbState.lastSavedAt = Date.now();
    dbState.error = null;
  } catch (error) {
    dbState.error = dbShortError(error);
    console.error('[DB] save failed:', dbState.error);
  } finally {
    dbFlushing = false;
  }
}

/*
  Saves ONE record immediately (payments that just completed, payouts about to be sent)
  instead of waiting for the timed save. Never throws: the timed save remains the fallback.
*/
async function dbSaveNow(kind, id, record) {
  if (!dbPool || !dbState.connected || !dbState.loaded || !dbSaved[kind]) return false;

  try {
    const signature = JSON.stringify(record);

    await dbPool.query(
      'INSERT INTO picivic_records (network, kind, id, data, updated_at) ' +
      'VALUES ($1, $2, $3, $4::jsonb, now()) ' +
      'ON CONFLICT (network, kind, id) DO UPDATE ' +
      'SET data = EXCLUDED.data, updated_at = now()',
      [NETWORK, kind, String(id), signature]
    );
    dbSaved[kind].set(String(id), signature);
    return true;
  } catch (error) {
    dbState.error = dbShortError(error);
    console.error('[DB] immediate save failed:', dbState.error);
    return false;
  }
}

/*
  Reserves the single allowed pilot return for a contribution.
  - no database configured  -> the in-memory check in requestPayout is the only guard
  - database not ready      -> NOT sent (the operator can retry once it is back)
  - row already owned by another payout -> blocked as a duplicate
*/
async function claimPilotRefund(record) {
  if (!DATABASE_URL) return { ok: true };

  if (!dbPool || !dbState.connected || !dbState.loaded) {
    return {
      ok: false,
      reason: 'The database is not ready, so the pilot return was not sent. Retry when storage is back.'
    };
  }

  try {
    await dbPool.query(
      'INSERT INTO picivic_refund_claims (network, payment_id, payout_id) ' +
      'VALUES ($1, $2, $3) ON CONFLICT (network, payment_id) DO NOTHING',
      [NETWORK, String(record.relatedPaymentId), String(record.id)]
    );

    /* Read back who owns the row: only that payout may send the return. */
    const owner = await dbPool.query(
      'SELECT payout_id FROM picivic_refund_claims WHERE network = $1 AND payment_id = $2',
      [NETWORK, String(record.relatedPaymentId)]
    );

    if (owner.rows[0] && owner.rows[0].payout_id === record.id) return { ok: true };

    return {
      ok: false,
      duplicate: true,
      reason: 'A pilot return for this contribution already exists. Duplicate blocked.'
    };
  } catch (error) {
    return {
      ok: false,
      reason: 'The pilot return could not be reserved in the database, so it was not sent.'
    };
  }
}

async function startPersistence() {
  if (!DATABASE_URL || dbStarting || dbState.loaded) return dbState.loaded;
  dbStarting = true;

  try {
    if (await dbInit()) {
      try {
        await dbLoad();
        dbState.loaded = true;
      } catch (error) {
        dbState.error = dbShortError(error);
        console.error('[DB] could not load saved data:', dbState.error);
      }
    }
  } finally {
    dbStarting = false;
  }

  return dbState.loaded;
}

const PORT =
  process.env.PORT ||
  3000;

if (require.main === module) {
  (async () => {
    await startPersistence();

    app.listen(
      PORT,
      '0.0.0.0',
      () => {
        console.log(
          `Civic Legacy Server listening on port ${PORT} ` +
          `(network: ${NETWORK}; Pi API: ${PI_API_BASE}; ` +
          `storage: ${dbState.loaded ? 'postgres' : 'in-memory'})`
        );
      }
    );

    if (DATABASE_URL) {
      setInterval(() => {
        if (dbState.loaded) dbFlush();
        else startPersistence();
      }, DB_FLUSH_MS);
    }

    process.on('SIGTERM', async () => {
      try {
        await Promise.race([
          dbFlush(),
          new Promise(resolve => setTimeout(resolve, 4000))
        ]);
      } finally {
        process.exit(0);
      }
    });
  })();
}

module.exports = {
  app,
  NETWORK,
  PI_API_BASE,
  ALLOWED_ORIGINS,
  projectCatalog,
  paymentRecords,
  payoutRecords,
  knownUsers,
  activityLog,
  requestPayout,
  finishPayment,
  recomputeProjectTotals,
  verifiedTotals,
  claimPilotRefund,
  civic,
  startPersistence,
  dbFlush,
  dbState
};
