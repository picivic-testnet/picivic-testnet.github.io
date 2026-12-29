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
  NETWORK selects which Pi network this server instance talks to. It is REQUIRED on Render:
    NETWORK=mainnet   -> use the Mainnet app's PI_API_KEY and Mainnet wallet seed
    NETWORK=testnet   -> use the Testnet app's PI_API_KEY and Testnet wallet seed
  A missing or misspelled value never becomes Mainnet: the server starts in the
  "unconfigured" state, in which sign-in, payments, payouts, government actions and the
  database are all switched off, and /api/health says why.
  Run Mainnet and Testnet as TWO separate Render services; never mix keys, seeds or databases.
*/
const NETWORK_VALUE = String(process.env.NETWORK || '').trim().toLowerCase();
if (NETWORK_VALUE !== 'mainnet' && NETWORK_VALUE !== 'testnet') {
  throw new Error('NETWORK must be explicitly set to mainnet or testnet');
}
const NETWORK = NETWORK_VALUE;

const BASE_ALLOWED_ORIGINS = NETWORK === 'testnet'
  ? ['https://picivic-testnet.github.io', 'https://civiclegacy-testnet.github.io', 'https://appciviclegacy1588.pinet.com']
  : [
      'https://appciviclegacy0989.pinet.com',
      'https://apppiciviclegacy0989.pinet.com',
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
    MAX_PAYOUT_PI          largest single manual payout (default 10). Government transfers are NOT limited by it.
    MAINNET_RETURNS_ENABLED  'true' lets the platform admin share government-reported returns with contributors on Mainnet (default off; needs Pi review of revenue sharing first)
    MAINNET_TRANSFERS_ENABLED  'true' lets the platform admin send funded amounts to governments on Mainnet (default off)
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
const ADMIN_UIDS = new Set(String(process.env.ADMIN_PI_UIDS || '')
  .split(',')
  .map(uid => uid.trim())
  .filter(Boolean));
const STAFF_UIDS = new Set(String(process.env.STAFF_PI_UIDS || '')
  .split(',')
  .map(uid => uid.trim())
  .filter(Boolean));
const DEVELOPER_USERNAMES = String(process.env.DEVELOPER_PI_USERNAMES || '')
  .split(',')
  .map(name => name.trim().replace(/^@/, '').toLowerCase())
  .filter(Boolean);
const DEVELOPER_UIDS = new Set(String(process.env.DEVELOPER_PI_UIDS || '')
  .split(',')
  .map(uid => uid.trim())
  .filter(Boolean));
const COFOUNDER_USERNAMES = String(process.env.COFOUNDER_PI_USERNAMES || '')
  .split(',')
  .map(name => name.trim().replace(/^@/, '').toLowerCase())
  .filter(Boolean);
const COFOUNDER_UIDS = new Set(String(process.env.COFOUNDER_PI_UIDS || '')
  .split(',')
  .map(uid => uid.trim())
  .filter(Boolean));
/* The Developer Portal asks for A2U payments to this many different Pioneers on the Testnet app. */
const A2U_UNIQUE_TARGET = 5;
/*
  MAINNET SAFETY SWITCHES (decision: no Mainnet contributions and no automatic
  refunds until the outgoing wallet is approved by Pi).
    - Contributions are always allowed on Testnet (test-Pi has no value).
    - On Mainnet they are PAUSED unless MAINNET_CONTRIBUTIONS_ENABLED=true is set
      by the operator on purpose.
    - The automatic pilot refund exists on Testnet only. On Mainnet it is forced
      off, even if PILOT_AUTO_REFUND=true is set by mistake.
*/
const PILOT_AUTO_REFUND_REQUESTED =
  String(process.env.PILOT_AUTO_REFUND || '').toLowerCase() === 'true';
const PILOT_AUTO_REFUND = NETWORK === 'testnet' && PILOT_AUTO_REFUND_REQUESTED;
const CONTRIBUTIONS_ENABLED =
  NETWORK === 'testnet' ||
  String(process.env.MAINNET_CONTRIBUTIONS_ENABLED || '').toLowerCase() === 'true';

if (PILOT_AUTO_REFUND_REQUESTED && !PILOT_AUTO_REFUND) {
  console.warn(
    '[SAFETY] PILOT_AUTO_REFUND is ignored on Mainnet. Automatic refunds are Testnet-only.'
  );
}
if (!CONTRIBUTIONS_ENABLED) {
  console.warn(
    '[SAFETY] Mainnet contributions are PAUSED (set MAINNET_CONTRIBUTIONS_ENABLED=true to open them).'
  );
}
const MAINNET_TRANSFERS_ENABLED = process.env.MAINNET_TRANSFERS_ENABLED === 'true';
const TRANSFERS_ENABLED = NETWORK === 'testnet' || MAINNET_TRANSFERS_ENABLED;
const RETURNS_ENABLED = NETWORK === 'testnet' || process.env.MAINNET_RETURNS_ENABLED === 'true';
const testHooks = { runPayout: null, payoutsEnabled: null };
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

/* The built-in sample projects (with sample "raised" amounts) exist on TESTNET only.
   Mainnet starts with an empty catalog: it shows real projects only. */
function builtInProjects() {
  if (NETWORK !== 'testnet') return [];
  return DEFAULT_PROJECTS.map(normalizeProject).filter(Boolean);
}

function loadProjectCatalog() {
  const raw = process.env.PROJECT_CATALOG_JSON;

  if (!raw) return builtInProjects();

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

    return builtInProjects();
  }
}

const projectCatalog = new Map(
  loadProjectCatalog().map(project => [project.id, project])
);

/*
  The catalog "raised" value is only the BASELINE (a sample / opening amount set by the operator).
  Real contributions are added on top of it, and are restored from the stored payments at startup
  (restoreProjectTotals). So never edit "raised" in PROJECT_CATALOG_JSON to include real payments.
*/
for (const project of projectCatalog.values()) project.baseRaised = project.raised;

const paymentRecords = new Map();
const paymentLocks = new Map();

app.disable('x-powered-by');
app.set('trust proxy', 1);
/* The signed agreement scan is the only large request. Its route has its own parser, so the
   small limit skips it. That parser runs after CORS and the rate limiter, and only with a token. */
const SCAN_MAX_BYTES = 4 * 1024 * 1024;
const SCAN_PATH = '/api/gov/contract/submit';
const smallParser = express.json({ limit: MAX_BODY_BYTES });
const scanParser = express.json({ limit: '6mb' });
app.use((req, res, next) => (req.path === SCAN_PATH ? next() : smallParser(req, res, next)));
const scanBody = (req, res, next) =>
  bearerToken(req) ? scanParser(req, res, next) : res.status(401).json({ error: 'Sign in first.' });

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
  expectedPaymentId,
  options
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

  /* fundsMoved: we approved it and the chain verified it, so closing funding cannot undo it. */
  if (project.status !== 'FUNDING' && !(options && options.fundsMoved)) {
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
    reservedAt: Date.now()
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
  Best effort, never throws. Cancels a payment ONLY when it belongs to this Pioneer,
  was never approved, has no blockchain transaction and is not completed.
*/
async function cancelUnapprovedPayment(paymentId, user) {
  try {
    const payment = await fetchPayment(paymentId);
    const details = paymentDetails(payment);

    if (
      details.uid !== user.uid ||
      details.txid ||
      paymentStatus(payment, 'developer_approved') ||
      paymentStatus(payment, 'developer_completed') ||
      paymentStatus(payment, 'cancelled') ||
      paymentStatus(payment, 'user_cancelled')
    ) {
      return false;
    }

    await callPiApi(
      'POST',
      `/payments/${encodeURIComponent(paymentId)}/cancel`,
      {}
    );
    return true;
  } catch (error) {
    console.warn('[PAUSED] could not cancel the unapproved payment:', error.message);
    return false;
  }
}

/*
  An unfinished payment that has NO blockchain transaction yet (it expired, or the
  Pioneer closed the wallet) moved no funds. Pi blocks every new payment for that
  Pioneer until it is cancelled, so the recovery route cancels it - but only after
  it is at least STALE_PAYMENT_MS old, so a payment that is being signed right now
  is never cancelled.
*/
const STALE_PAYMENT_MS = 2 * 60 * 1000;


/*
  An approval that is never signed must not hold project capacity for ever. Before a new
  approval, old unsigned reservations are checked with Pi and cancelled.
*/
const RESERVATION_TTL_MS = 30 * 60 * 1000;

async function releaseStaleReservations(projectId, exceptPaymentId) {
  const stale = Array.from(paymentRecords.values())
    .filter(record =>
      record.projectId === projectId &&
      record.identifier !== exceptPaymentId &&
      (record.status === 'approved' || record.status === 'approving') &&
      Date.now() - (record.reservedAt || 0) >= RESERVATION_TTL_MS
    )
    .slice(0, 10);

  for (const record of stale) {
    await withPaymentLock(record.identifier, async () => {
      if (paymentRecords.get(record.identifier) !== record || record.status === 'completed') return;

      try {
        const payment = await fetchPayment(record.identifier);
        if (paymentDetails(payment).txid || paymentStatus(payment, 'developer_completed')) return;
        /* Records saved before reservedAt existed: use the age Pi reports. */
        if (!record.reservedAt && Date.now() - Date.parse(payment.created_at || '') < RESERVATION_TTL_MS) return;

        if (!paymentStatus(payment, 'cancelled') && !paymentStatus(payment, 'user_cancelled')) {
          await callPiApi('POST', `/payments/${encodeURIComponent(record.identifier)}/cancel`, {});
        }
        paymentRecords.delete(record.identifier);
      } catch (error) {
        console.warn('[RESERVATION] could not release', record.identifier, error.message);
      }
    });
  }
}

/*
  Record for a payment whose funds have ALREADY moved. It is never refused; if it no longer
  fits the limits (lost reservation, released reservation), it is flagged for the operator.
*/
function verifiedRecord(details, project) {
  const reserved = reservedAmounts(project.id, details.uid, details.identifier);
  const outsideLimits =
    details.amount > project.target - project.raised - reserved.projectReserved + 1e-9 ||
    details.amount > project.maxCap - reserved.userReserved + 1e-9;

  const record = {
    identifier: details.identifier,
    uid: details.uid,
    projectId: project.id,
    amount: details.amount,
    txid: details.txid,
    status: 'approved',
    reservedAt: Date.now()
  };

  if (outsideLimits) {
    record.outsideLimits = true;
    console.warn('[PAYMENT] verified payment outside the limits, operator must review:', record.identifier);
    logActivity('payment_outside_limits', record.uid, usernameOf(record.uid),
      `${record.amount} to ${record.projectId}`);
  }

  paymentRecords.set(record.identifier, record);
  return record;
}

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

  const fundsMoved =
    paymentStatus(payment, 'developer_completed') ||
    (
      paymentStatus(payment, 'transaction_verified') &&
      (
        paymentStatus(payment, 'developer_approved') ||
        Boolean(existing && existing.status === 'approved')
      )
    );

  const { project } = validatePayment(
    payment,
    user,
    requestedProjectId,
    paymentId,
    { fundsMoved }
  );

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

  const record =
    existing &&
    existing.status === 'approved'
      ? existing
      : fundsMoved
        ? verifiedRecord(details, project)
        : reservePayment(details, project);

  /* Read BEFORE we call /complete ourselves: tells us if Pi had already completed it. */
  const alreadyCompletedOnPi = paymentStatus(payment, 'developer_completed');

  record.status = 'completing';
  record.txid = txid;

  try {
    if (
      !paymentStatus(
        payment,
        'developer_completed'
      )
    ) {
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
      record.refundQueued = true;

      if (alreadyCompletedOnPi) {
        /*
          The Pi Platform already shows this payment as developer_completed before
          this request completed it (for example after a server restart, when the
          in-memory records were lost). A return may already have been sent, so a
          second one is never queued automatically. If a Pioneer really was not
          refunded, the operator can send it by hand (Tab 5, operator box).
        */
        record.refundSkipped = 'already_developer_completed';
        console.warn(
          '[A2U] pilot return NOT queued (payment was already developer_completed):',
          record.identifier
        );
        logActivity(
          'refund_skipped',
          record.uid,
          usernameOf(record.uid),
          `${record.amount} Pi (${record.projectId}) already completed before this request`
        );
      } else {
        queuePilotRefund(record);
      }
    }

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
    ...(error.code ? { code: error.code } : {}),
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
    networkConfigured: true,
    transfersEnabled: TRANSFERS_ENABLED,
    payoutsEnabled: payoutsEnabled(),
    a2u: a2uDiagnostics(),
    pilotAutoRefund: PILOT_AUTO_REFUND,
    contributionsEnabled: CONTRIBUTIONS_ENABLED,
    paymentsStorageReady: paymentsStorageReady(),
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

  if (!CONTRIBUTIONS_ENABLED) {
    /*
      Paused: nothing is approved. If the Pioneer has just created the payment in
      Pi Wallet, cancel it now (no funds have moved, because we never approved it)
      so Pi does not block their next payment as "pending".
    */
    await cancelUnapprovedPayment(paymentId, user);

    return res.status(503).json({
      approved: false,
      code: 'CONTRIBUTIONS_PAUSED',
      error:
        'Contributions are paused on Pi Mainnet. Voting, project status and reports remain available.'
    });
  }

  if (!paymentsStorageReady()) return storageUnavailable(res, 'approved');

  if (PILOT_AUTO_REFUND && !payoutsEnabled()) {
    return res.status(503).json({
      approved: false,
      error:
        'The pilot return wallet is not ready yet, so new contributions are paused. Please try again later.'
    });
  }


  try {
    if (requestedProjectId) {
      await releaseStaleReservations(requestedProjectId, paymentId);
    }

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
            record.status = 'approved';
            if (!(await persistNow())) {
              paymentRecords.delete(paymentId);
              const error = new Error('The approval intent could not be saved. No payment was approved.');
              error.status = 503;
              error.code = 'RECORD_NOT_SAVED';
              throw error;
            }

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

  if (!paymentsStorageReady()) return storageUnavailable(res, 'completed');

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

    /* Answer "completed" only after the payment record is safely stored. */
    if (!(await persistNow())) {
      return res.status(503).json({
        completed: false,
        code: 'RECORD_NOT_SAVED',
        error:
          'The payment is confirmed by Pi but could not be saved yet. Do not pay again: ' +
          'it is completed automatically when you sign in again.'
      });
    }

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

  if (!paymentsStorageReady()) return storageUnavailable(res, 'completed');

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

    /* Answer "completed" only after the payment record is safely stored. */
    if (!(await persistNow())) {
      return res.status(503).json({
        completed: false,
        code: 'RECORD_NOT_SAVED',
        error:
          'The payment is confirmed by Pi but could not be saved yet. Do not pay again: ' +
          'it is completed automatically when you sign in again.'
      });
    }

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
const govTransfers = new Map();   /* 3D: funded project -> government representative */
const govRates = new Map();
const govReturns = new Map();     /* 3E: returns reported by a government, shared by stake; may be zero */       /* 3D: currency -> indicative Pi rate, set by the platform admin */
const govTickets = new Map();
const govNotices = new Map();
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
  if (testHooks.payoutsEnabled) return testHooks.payoutsEnabled();
  return Boolean(PI_API_KEY && PI_WALLET_SEED && walletPublicKey());
}

function isStaffUser(user) {
  if (!user) return false;
  const username = String(user.username || '').toLowerCase();
  if (!STAFF_USERNAMES.includes(username)) return false;
  return STAFF_UIDS.size === 0 || STAFF_UIDS.has(String(user.uid || ''));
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
  if (!user) return false;
  const username = String(user.username || '').toLowerCase();
  if (!ADMIN_USERNAMES.includes(username)) return false;
  return ADMIN_UIDS.size === 0 || ADMIN_UIDS.has(String(user.uid || ''));
}

function isDeveloperUser(user) {
  if (!user) return false;
  const username = String(user.username || '').toLowerCase();
  if (!DEVELOPER_USERNAMES.includes(username)) return false;
  return DEVELOPER_UIDS.size === 0 || DEVELOPER_UIDS.has(String(user.uid || ''));
}

function isCoFounderUser(user) {
  if (!user) return false;
  const username = String(user.username || '').toLowerCase();
  if (!COFOUNDER_USERNAMES.includes(username)) return false;
  return COFOUNDER_UIDS.size === 0 || COFOUNDER_UIDS.has(String(user.uid || ''));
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

  if (event === 'completed' || event === 'failed' || event === 'needs_review' || event === 'needs_completion') {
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

function payoutQueueDepth() {
  return Array.from(payoutRecords.values()).filter(record =>
    record.status === 'queued' ||
    record.status === 'retrying' ||
    record.status === 'sending'
  ).length;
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
  record.sentAt = record.sentAt || Date.now();
  record.attempts += 1;
  record.error = null;
  auditPayout('sending', record);

  if (DATABASE_URL && !(await persistNow())) {
    record.status = 'failed';
    record.error = 'Payout intent could not be persisted. No external transfer was initiated.';
    auditPayout('failed', record);
    return record;
  }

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
              idempotencyKey: record.idempotencyKey || record.id,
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
      if (DATABASE_URL && !(await persistNow())) {
        const error = new Error('The external payment identifier could not be persisted. The operation will not be submitted.');
        error.notSent = true;
        throw error;
      }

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
    else if (error && error.uncertain) record.status = 'needs_review';
    else record.status = 'failed';

    auditPayout(record.status, record);
  }

  if (DATABASE_URL) await persistNow();
  return record;
}

function requestPayout(options) {
  const uid = String(options.uid || '').trim();
  const amount = r7(Number(options.amount));
  const kind = options.kind === 'pilot-refund' ? 'pilot-refund' : (options.kind === 'gov-transfer' ? 'gov-transfer' : (options.kind === 'gov-return' ? 'gov-return' : 'bonus'));

  if (kind === 'pilot-refund' && NETWORK !== 'testnet') {
    const error = new Error('Automatic refunds are available on Testnet only.');
    error.status = 403;
    throw error;
  }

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
        (record.status === 'completed' || record.status === 'needs_completion') &&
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

  if (kind === 'gov-transfer' || kind === 'gov-return') {
    if (!options.relatedPaymentId) {
      const error = new Error('A government transfer needs its transfer id.');
      error.status = 400;
      throw error;
    }
    for (const record of payoutRecords.values()) {
      if (record.kind === kind && record.relatedPaymentId === options.relatedPaymentId && record.status !== 'failed') {
        return { record, done: Promise.resolve(record) };
      }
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

  const payoutId = 'po_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const record = {
    id: payoutId,
    idempotencyKey: payoutId,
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

  const done = (async () => {
    if (DATABASE_URL && !(await persistNow())) {
      record.status = 'failed';
      record.error = 'Payout intent could not be persisted. No external transfer was initiated.';
      return record;
    }
    return enqueuePayout(() => (testHooks.runPayout ? testHooks.runPayout(record) : runPayout(record)));
  })();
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

/*
  OTHER LANGUAGES (optional): page text is machine-translated with the Google Cloud
  Translation API. Off until GOOGLE_TRANSLATE_API_KEY is set; the key stays on the server.
  It is a paid Google service, so the server limits the size of each request and the
  number of characters per day. Set a quota in Google Cloud as well.
*/
const TRANSLATE_KEY = process.env.GOOGLE_TRANSLATE_API_KEY || '';
const TRANSLATE_URL = 'https://translation.googleapis.com/language/translate/v2';
const TRANSLATE_DAILY_CHAR_CAP = Number(process.env.TRANSLATE_DAILY_CHAR_CAP) > 0
  ? Number(process.env.TRANSLATE_DAILY_CHAR_CAP)
  : 200000;
const translateCache = new Map();
let translateLanguages = null;
let translateDay = '';
let translateChars = 0;

const translateConfig = () => ({ headers: { 'X-goog-api-key': TRANSLATE_KEY }, timeout: API_TIMEOUT_MS });

app.get('/api/i18n/languages', async (req, res) => {
  if (!TRANSLATE_KEY) return res.status(200).json({ enabled: false, languages: [] });
  try {
    if (!translateLanguages) {
      const reply = await axios.get(TRANSLATE_URL + '/languages?target=en', translateConfig());
      translateLanguages = reply.data.data.languages.map(l => ({ code: l.language, name: l.name || l.language }));
    }
    return res.status(200).json({ enabled: true, languages: translateLanguages });
  } catch (error) {
    console.warn('[TRANSLATE] language list failed:', error.response?.status || error.message);
    return res.status(502).json({ enabled: false, languages: [], error: 'The language service is unavailable.' });
  }
});

app.post('/api/i18n/translate', async (req, res) => {
  if (!TRANSLATE_KEY) return res.status(503).json({ error: 'More languages are not switched on.' });

  const { target, texts } = req.body || {};
  if (typeof target !== 'string' || !/^[a-z]{2,3}(-[A-Za-z]{2,4})?$/.test(target)) {
    return res.status(400).json({ error: 'A valid language code is required.' });
  }
  if (!Array.isArray(texts) || !texts.length || texts.length > 100 ||
      texts.some(text => typeof text !== 'string' || !text || text.length > 500) ||
      texts.join('').length > 5000) {
    return res.status(400).json({ error: 'Send 1 to 100 short texts, up to 5000 characters in total.' });
  }

  const key = text => target + '\n' + text;
  const found = new Map();
  for (const text of texts) if (translateCache.has(key(text))) found.set(text, translateCache.get(key(text)));
  const missing = Array.from(new Set(texts.filter(text => !found.has(text))));

  if (missing.length) {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== translateDay) { translateDay = today; translateChars = 0; }
    const size = missing.join('').length;
    if (translateChars + size > TRANSLATE_DAILY_CHAR_CAP) {
      return res.status(429).json({ error: 'The daily translation limit has been reached. Please try again tomorrow.' });
    }
    translateChars += size;

    try {
      const reply = await axios.post(TRANSLATE_URL, { q: missing, target, source: 'en', format: 'text' }, translateConfig());
      reply.data.data.translations.forEach((item, i) => {
        found.set(missing[i], item.translatedText);
        if (translateCache.size >= 20000) translateCache.delete(translateCache.keys().next().value);
        translateCache.set(key(missing[i]), item.translatedText);
      });
    } catch (error) {
      console.warn('[TRANSLATE] request failed:', error.response?.status || error.message);
      return res.status(502).json({ error: 'Translation is unavailable.' });
    }
  }

  return res.status(200).json({ translations: texts.map(text => found.get(text)) });
});

/* Certificates and letters are shown to everyone on Testnet. On Mainnet they stay in the admin portal until the operator opens them. */
const DOCUMENTS_PUBLIC = NETWORK === 'testnet' || process.env.MAINNET_DOCUMENTS_PUBLIC === 'true';

app.get('/api/config', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.status(200).json({
    network: NETWORK,
    pilotAutoRefund: PILOT_AUTO_REFUND,
    contributionsEnabled: CONTRIBUTIONS_ENABLED,
    paymentsStorageReady: paymentsStorageReady(),
    payoutsEnabled: payoutsEnabled(),
    maxPayoutPi: MAX_PAYOUT_PI,
    transfersEnabled: TRANSFERS_ENABLED,
    documentsPublic: DOCUMENTS_PUBLIC,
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

app.post('/api/developer/status', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const user = await requirePiUser(req, res);
  if (!user) return;
  if (!isDeveloperUser(user)) return res.status(403).json({ developer: false, error: 'System Developer access only.' });
  return res.status(200).json({
    developer: true,
    network: NETWORK,
    applicationVersion: require('./package.json').version,
    database: {
      configured: dbState.configured,
      connected: dbState.connected,
      loaded: dbState.loaded
    },
    configuration: {
      pilotAutoRefund: PILOT_AUTO_REFUND,
      contributionsEnabled: CONTRIBUTIONS_ENABLED,
      transfersEnabled: TRANSFERS_ENABLED,
      returnsEnabled: RETURNS_ENABLED,
      payoutsEnabled: payoutsEnabled()
    },
    queueDepth: payoutQueueDepth(),
    serviceHealth: paymentsStorageReady() ? 'healthy' : 'degraded',
    migrationStatus: 'picivic_records_v1'
  });
});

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
    coFounder: isCoFounderUser(user),
    developer: isDeveloperUser(user),
    canSend: admin,
    network: NETWORK,
    payoutsEnabled: payoutsEnabled(),
    a2u: a2uDiagnostics(),
    a2uProgress: {
      uniqueRecipients: paidUids.size,
      target: A2U_UNIQUE_TARGET
    },
    pilotAutoRefund: PILOT_AUTO_REFUND,
    contributionsEnabled: CONTRIBUTIONS_ENABLED,
    paymentsStorageReady: paymentsStorageReady(),
    maxPayoutPi: MAX_PAYOUT_PI,
    dailyCapPi: DAILY_PAYOUT_CAP_PI,
    walletPublicKey: walletPublicKey(),
    walletBalance: await walletBalance(),
    users,
    members: buildMembers(),
    payouts: recent,
    database: databaseStatus(),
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

/*
  Operator closes a needs_review payout AFTER checking the app wallet on the Pi explorer.
    { id, outcome: 'sent', txid }   -> completed on Pi with that txid (Pi checks it)
    { id, outcome: 'not_sent' }     -> cancelled on Pi; it can then be retried
*/
app.post('/api/admin/payout/resolve', async (req, res) => {
  res.set('Cache-Control', 'no-store');

  const admin = await requirePiUser(req, res);
  if (!admin) return;
  if (!isAdminUser(admin)) return res.status(403).json({ resolved: false, error: 'Operator access only.' });
  if (!paymentsStorageReady()) return storageUnavailable(res, 'resolved');

  const record = payoutRecords.get(String(req.body?.id || ''));
  const outcome = req.body?.outcome;
  const txid = String(req.body?.txid || '').trim();

  if (!record) return res.status(404).json({ resolved: false, error: 'Payout not found.' });
  if (record.status !== 'needs_review') {
    return res.status(409).json({ resolved: false, error: 'Only a needs_review payout can be resolved.' });
  }

  if (outcome === 'sent' && txid && txid.length <= 200) {
    record.txid = txid;
    record.status = 'queued';
    await enqueuePayout(() => runPayout(record)).catch(() => {});
    /* If Pi refuses the txid, go back to review instead of keeping an unproven txid. */
    if (record.status !== 'completed') {
      record.txid = null;
      record.status = 'needs_review';
    }
  } else if (outcome === 'not_sent') {
    /* The signed transaction stays valid for 3 minutes; wait until it cannot land any more. */
    if (Date.now() - (record.sentAt || record.createdAt) < 5 * 60 * 1000) {
      return res.status(409).json({ resolved: false, error: 'Wait 5 minutes after sending before deciding it was not sent.' });
    }
    record.status = 'queued';
    try {
      if (record.paymentIdentifier) {
        await callPiApi('POST', `/payments/${encodeURIComponent(record.paymentIdentifier)}/cancel`, {});
      }
      record.paymentIdentifier = null;
      record.status = 'failed';
    } catch (error) {
      record.status = 'needs_review';
    }
  } else {
    return res.status(400).json({ resolved: false, error: "outcome must be 'sent' (with txid) or 'not_sent'." });
  }

  syncTransfer(record);
  auditPayout('resolved_by_' + admin.username, record);
  logActivity('payout_resolved', record.uid, admin.username, `${record.id} ${outcome} -> ${record.status}`);
  const saved = await persistNow();
  const resolved = record.status !== 'needs_review' && saved;
  res.status(resolved ? 200 : 502).json({ resolved, payout: adminPayout(record) });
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

  if (record.relatedPaymentId) {
    const transfer = govTransfers.get(record.relatedPaymentId);
    if (transfer && transfer.status === 'paid') {
      return res.status(409).json({ sent: false, error: 'This transfer has already been paid; the old payout cannot be retried.' });
    }
  }

  if (
    record.status !== 'failed' &&
    record.status !== 'needs_completion' &&
    record.status !== 'retrying'
  ) {
    return res.status(409).json({
      sent: false,
      error:
        'Only failed or needs_completion payouts can be retried. A needs_review payout must be checked in the app wallet first.'
    });
  }

  if (record.status === 'retrying') {
    return res.status(409).json({ sent: false, error: 'This payout retry is already in progress.' });
  }
  if (!paymentsStorageReady()) return storageUnavailable(res, 'sent');

  /* A failed government transfer is sent again only from the transfer itself, never twice. */
  if (record.kind === 'gov-transfer' && record.status === 'failed') {
    return res.status(409).json({ sent: false, error: 'Use "Approve and send" on the transfer in the Government portal.' });
  }


  if (record.kind === 'bonus' && record.status === 'failed') {
    const today = utcDay();
    const sentToday = Array.from(payoutRecords.values())
      .filter(item =>
        item.kind === 'bonus' &&
        item.status !== 'failed' &&
        utcDay(item.countedAt || item.createdAt) === today)
      .reduce((sum, item) => sum + item.amount, 0);
    if (sentToday + record.amount > DAILY_PAYOUT_CAP_PI + 1e-9) {
      return res.status(429).json({ sent: false, error: `Daily payout limit reached (${DAILY_PAYOUT_CAP_PI} Pi per UTC day).` });
    }
    record.countedAt = Date.now();
  }

  record.status = 'retrying';
  if (DATABASE_URL && !(await persistNow())) {
    record.status = 'failed';
    return res.status(503).json({ sent: false, code: 'STORAGE_UNAVAILABLE', error: 'The retry intent could not be persisted.' });
  }

  const done = enqueuePayout(() => runPayout(record));
  await done.catch(() => {});
  syncTransfer(record);
  if (!(await persistNow())) {
    return res.status(503).json({ sent: false, code: 'RECORD_NOT_SAVED', error: 'The result could not be saved. Check the app wallet.' });
  }

  if (record.status === 'completed' && record.relatedPaymentId) {
    const transfer = govTransfers.get(record.relatedPaymentId);
    if (transfer && transfer.status !== 'paid') {
      transfer.status = 'paid';
      transfer.txid = record.txid;
      transfer.updatedAt = Date.now();
      await persistNow();
    }
  }

  res.status(record.status === 'completed' ? 200 : 502).json({
    sent: record.status === 'completed',
    payout: adminPayout(record)
  });
});

/* =====================================================================
   GOVERNMENT PORTAL REGISTRY (3A)
   Governments are enrolled by the PLATFORM ADMIN after an agreement is signed OUTSIDE the app.
   Pi sign-in proves which Pioneer account is signing in; it does NOT prove that an organisation
   is real. The agreement record and the enrolled Pi account are what the platform relies on, and
   the app says so ("Checked by Civic Legacy from a signed agreement. Not verified by Pi Network").
   Roles are decided here, on the server. A Pioneer who is not enrolled can never edit anything.
   Works on Mainnet and Testnet. It holds REAL records only: no sample data is stored here.
   ===================================================================== */
const govOrgs = new Map();       /* id -> organisation */
const govProjects = new Map();   /* id -> project (milestones and spending inside) */
const changeLog = new Map();     /* id -> change history entry (append only) */
let changeSeq = 0;

const MILESTONE_STATUSES = ['Not started', 'In progress', 'Completed', 'Delayed', 'Cancelled'];
const PROJECT_STATUSES = ['draft', 'submitted', 'approved', 'rejected'];

function cleanText(value, max) {
  return String(value === undefined || value === null ? '' : value)
    .replace(/[\u0000-\u001f\u007f<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function cleanDate(value) {
  const text = String(value || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const parsed = new Date(text + 'T00:00:00Z');
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) return null;
  return text;
}

function newGovId(prefix) {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

function plainCopy(value) {
  return value === undefined ? null : JSON.parse(JSON.stringify(value));
}

/* Append-only history. before/after are small snapshots of the thing that changed. */
function recordChange(actor, action, entity, entityId, before, after) {
  changeSeq += 1;
  const entry = {
    id: 'c' + String(changeSeq).padStart(9, '0'),
    seq: changeSeq,
    at: Date.now(),
    by: {
      uid: actor.uid || null,
      username: actor.username || null,
      role: actor.role || 'unknown',
      orgId: actor.orgId || null
    },
    action,
    entity,
    entityId,
    before: plainCopy(before),
    after: plainCopy(after)
  };
  changeLog.set(entry.id, entry);
  logActivity('gov_' + action, actor.uid, actor.username, entity + ' ' + entityId);
  return entry;
}

function sameName(a, b) {
  return String(a || '').toLowerCase() === String(b || '').toLowerCase();
}

/*
  Finds the ACTIVE organisation this signed-in Pioneer belongs to.
  A member is enrolled by Pi username; the first time they sign in, their Pi uid is stored and
  from then on only that uid is accepted (a changed or re-used username cannot take the seat).
*/
function govMembership(user) {
  if (!user || !user.uid) return null;

  for (const org of govOrgs.values()) {
    for (const member of org.members) {
      const matches = member.uid
        ? member.uid === user.uid
        : sameName(member.username, user.username);
      if (!matches) continue;

      if (!member.uid) {
        member.uid = user.uid;
        member.boundAt = Date.now();
      }
      return { org, member, active: org.status === 'active' };
    }
  }
  return null;
}

/* A government never approves its own money, even if one of its members is also a platform admin. */
const SELF_APPROVAL_ERROR =
  'You are a member of this organisation. Another platform administrator must approve it.';

function isOrgMember(org, user) {
  return org.members.some(member =>
    member.uid ? member.uid === user.uid : sameName(member.username, user.username)
  );
}

function publicOrg(org) {
  return {
    id: org.id,
    name: org.name,
    country: org.country,
    status: org.status,
    agreement: org.agreement
      ? {
          ref: org.agreement.ref,
          signedOn: org.agreement.signedOn,
          acceptedBy: org.agreement.acceptedBy || null,
          acceptedAt: org.agreement.acceptedUid ? org.agreement.acceptedAt : null,
          version: org.agreement.version || 1,
          textReference: org.agreement.textReference || org.agreement.ref,
          textSha256: org.agreement.textSha256 || null,
          organizationId: org.agreement.organizationId || org.id,
          signatoryUsername: org.agreement.signatoryUsername || null,
          signatoryRole: org.agreement.signatoryRole || null,
          evidenceReference: org.agreement.evidenceReference || null,
          verificationStatus: org.agreement.verificationStatus || (org.agreement.status || 'pending_verification'),
          verifiedBy: org.agreement.verifiedBy || null,
          verifiedAt: org.agreement.verifiedAt || null,
          status: org.agreement.status || 'pending_verification',
          supersededHistory: org.agreementHistory || []
        }
      : null,
    receiver: publicReceiver(org),
    contract: publicContract(org),
    orgAccount: org.orgAccount || null,
    profile: org.profile || { address: '', email: '', phone: '', logo: '' },
    pastMembers: (org.pastMembers || []).map(m => ({ username: m.username, role: m.role, since: m.since || null, until: m.until || null, reason: m.reason || '' })),
    letters: (org.letters || []).map(publicLetter)
  };
}

function publicLetter(l) {
  return {
    id: l.id, username: l.username, role: l.role, purpose: l.purpose, status: l.status,
    requestedAt: l.requestedAt, since: l.since || null, no: l.no || null,
    decidedAt: l.decidedAt || null, decidedBy: l.decidedBy || null, note: l.note || ''
  };
}

function govProjectView(project) {
  return {
    id: project.id,
    orgId: project.orgId,
    title: project.title,
    sector: project.sector,
    description: project.description,
    target: project.target,
    minStake: project.minStake,
    maxCap: project.maxCap,
    status: project.status,
    rejectReason: project.rejectReason || '',
    currency: project.currency || null,
    targetLocal: project.targetLocal || null,
    minLocal: project.minLocal || null,
    maxLocal: project.maxLocal || null,
    rate: project.rate || null,
    milestones: project.milestones,
    spending: project.spending.map(row => ({
      id: row.id,
      date: row.date,
      amount: row.amount,
      purpose: row.purpose,
      evidence: row.evidence,
      verification: row.verification ? {
        by: row.verification.by,
        org: row.verification.org,
        note: row.verification.note,
        date: row.verification.date
      } : null
    })),
    completion: project.completion || null,
    createdAt: project.createdAt,
    updatedAt: project.updatedAt
  };
}

/* PUBLIC tracker view: only approved projects of ACTIVE organisations. No account names. */
function trackerProject(project) {
  const org = govOrgs.get(project.orgId);
  const roleLabel = role => (role === 'platform_admin' ? 'Civic Legacy admin' : 'Government ' + role);
  const history = Array.from(changeLog.values())
    .filter(item => item.entityId === project.id || item.projectId === project.id)
    .sort((a, b) => b.seq - a.seq)
    .slice(0, 50)
    .map(item => ({ at: item.at, action: item.action, by: roleLabel(item.by.role) }));

  return Object.assign(govProjectView(project), {
    rejectReason: undefined,
    funding: fundingInfo(project),
    returns: returnsFor(project.id).map(r => returnView(r, false)),
    settlement: (() => { const t = transferFor(project.id); return t ? { state: t.status, amount: t.amount, txid: t.status === 'paid' ? t.txid : null } : { state: 'none', amount: 0, txid: null }; })(),
    org: org
      ? {
          name: org.name,
          country: org.country,
          agreementSigned: Boolean(org.agreement),
          agreementSignedOn: org.agreement ? org.agreement.signedOn : null,
          checkedBy: 'Civic Legacy, from a signed agreement. Not verified by Pi Network.'
        }
      : null,
    history
  });
}

/* ---- 3D: national currency (indicative rate), receiver and transfers ---- */
const RATE_SOURCES = ['indicative', 'market'];
function cleanCurrency(value) {
  const code = String(value || '').trim().toUpperCase();
  return /^[A-Z]{3,5}$/.test(code) ? code : '';
}
function publicRate(rate) {
  return rate ? { currency: rate.currency, localPerPi: rate.localPerPi, asOf: rate.asOf, source: rate.source } : null;
}
/* Money terms in a national currency are converted with the CURRENT indicative rate. Pi amounts are what the payment checks use. */
function termsFromBody(body) {
  const currency = cleanCurrency(body.currency);
  if (!currency) return readProjectTerms(body);

  const rate = govRates.get(currency);
  if (!rate) return { error: 'No indicative rate for ' + currency + ' has been set by Civic Legacy yet.' };

  const targetLocal = Number(body.targetLocal);
  const minLocal = Number(body.minLocal);
  const maxLocal = Number(body.maxLocal);
  if (![targetLocal, minLocal, maxLocal].every(n => Number.isFinite(n) && n > 0)) {
    return { error: 'Target, minimum and maximum per person must be numbers above 0 in ' + currency + '.' };
  }

  const terms = readProjectTerms({
    target: targetLocal / rate.localPerPi,
    minStake: minLocal / rate.localPerPi,
    maxCap: maxLocal / rate.localPerPi
  });
  if (terms.error) return terms;

  return Object.assign(terms, { currency, targetLocal, minLocal, maxLocal, rate: publicRate(rate) });
}
function transferView(transfer) {
  return transfer ? {
    id: transfer.id, projectId: transfer.projectId, orgId: transfer.orgId, amount: transfer.amount, status: transfer.status,
    requestedBy: transfer.requestedBy, approvedBy: transfer.approvedBy || null, reason: transfer.reason || '',
    txid: transfer.status === 'paid' ? transfer.txid : null, error: transfer.error || null,
    createdAt: transfer.createdAt, updatedAt: transfer.updatedAt
  } : null;
}
/* Keeps a government transfer in step with the payout that carries it. */
function syncTransfer(record) {
  if (!record || record.kind !== 'gov-transfer') return;
  const transfer = govTransfers.get(record.relatedPaymentId);
  if (!transfer || transfer.status === 'paid' || transfer.status === 'rejected') return;

  if (record.status === 'completed' && record.txid) {
    transfer.status = 'paid';
    transfer.txid = record.txid;
    transfer.error = null;
  } else if (record.status === 'failed') {
    transfer.status = 'failed';
    transfer.error = record.error || 'The payment failed.';
  } else {
    transfer.status = 'needs_review';
  }
  transfer.payoutId = record.id;
  transfer.updatedAt = Date.now();
}

/* After a restart. A payout is stored before it is submitted, so no payout record means nothing was sent. */
function reconcileTransfers() {
  for (const transfer of govTransfers.values()) {
    if (transfer.status !== 'needs_review' && transfer.status !== 'sending') continue;

    const live = Array.from(payoutRecords.values()).find(record =>
      record.kind === 'gov-transfer' && record.relatedPaymentId === transfer.id && record.status !== 'failed');

    if (live) syncTransfer(live);
    else if (transfer.savedFirst) {
      transfer.status = 'failed';
      transfer.error = 'The server restarted before anything was sent. It can be approved again.';
    }
  }
}

function transferFor(projectId) {
  let found = null;
  for (const transfer of govTransfers.values()) {
    if (transfer.projectId === projectId && transfer.status !== 'rejected') {
      if (!found || transfer.createdAt > found.createdAt) found = transfer;
    }
  }
  return found;
}
function findUidByUsername(username) {
  const wanted = String(username || '').replace(/^@/, '').toLowerCase();
  for (const [uid, known] of knownUsers) {
    if (known && String(known.username || '').toLowerCase() === wanted) return uid;
  }
  return null;
}
function publicReceiver(org) {
  const r = org && org.receiver;
  return r ? { username: r.username, status: r.status, note: r.note || '', submittedAt: r.submittedAt, reviewedAt: r.reviewedAt || null } : null;
}

/* ---- 3E: returns. The government REPORTS a return (it may be zero). Nothing is promised or guaranteed. ---- */
function returnView(ret, withShares) {
  if (!ret) return null;
  const shares = ret.shares || [];
  const sent = shares.filter(x => x.status === 'sent');
  const view = {
    id: ret.id, projectId: ret.projectId, amount: ret.amount, period: ret.period, report: ret.report, evidence: ret.evidence || '',
    status: ret.status, createdBy: ret.createdBy, confirmedBy: ret.confirmedBy || null, createdAt: ret.createdAt, updatedAt: ret.updatedAt,
    shareCount: shares.length, sentCount: sent.length, sentTotal: r7(sent.reduce((a, x) => a + x.amount, 0)),
    pendingCount: shares.filter(x => x.status !== 'sent').length
  };
  if (withShares) view.shares = shares.map(x => ({ username: x.username, stake: x.stake, amount: x.amount, status: x.status, txid: x.status === 'sent' ? x.txid : null, error: x.error || null }));
  return view;
}
function returnsFor(projectId) {
  return Array.from(govReturns.values()).filter(r => r.projectId === projectId && r.status !== 'rejected').sort((a, b) => b.createdAt - a.createdAt);
}
/* Stake = verified, non-pilot, completed contributions to the project (the same records that built "raised"). */
function stakesFor(projectId) {
  const stakes = new Map();
  for (const p of paymentRecords.values()) {
    if (p.projectId === projectId && p.status === 'completed' && !p.pilot) stakes.set(p.uid, r7((stakes.get(p.uid) || 0) + p.amount));
  }
  return stakes;
}
function buildShares(ret) {
  const stakes = stakesFor(ret.projectId);
  let total = 0;
  stakes.forEach(v => { total += v; });
  const shares = [];
  stakes.forEach((stake, uid) => {
    const amount = total > 0 ? Math.floor((ret.amount * stake / total) * 1e7) / 1e7 : 0;
    shares.push({ uid, username: usernameOf(uid) || null, stake, amount, status: amount < MIN_PAYOUT_PI ? 'below_min' : 'pending', payoutId: null, txid: null, error: null });
  });
  return shares;
}
async function distributeReturn(ret, actorName) {
  if (!ret.shares) ret.shares = buildShares(ret);
  ret.status = 'distributing';
  for (const share of ret.shares) {
    if (share.status !== 'pending' && share.status !== 'failed') continue;
    share.status = 'sending';
    try {
      const { record, done } = requestPayout({
        uid: share.uid, username: share.username, amount: share.amount, kind: 'gov-return',
        memo: 'Civic Legacy reported return', relatedPaymentId: ret.id + ':' + share.uid, requestedBy: actorName
      });
      share.payoutId = record.id;
      await done;
      if (record.status === 'completed' && record.txid) { share.status = 'sent'; share.txid = record.txid; share.error = null; }
      else { share.status = 'failed'; share.error = String(record.error || 'Not sent yet.').slice(0, 200); }
    } catch (error) {
      share.status = 'failed';
      share.error = String(error.message || 'Not sent.').slice(0, 200);
    }
  }
  const open = ret.shares.filter(x => x.status === 'pending' || x.status === 'failed' || x.status === 'below_min');
  ret.status = open.length ? 'partial' : 'distributed';
  ret.updatedAt = Date.now();
}

function readProjectTerms(body) {
  const target = Number(body.target);
  const minStake = Number(body.minStake);
  const maxCap = Number(body.maxCap);

  if (!Number.isFinite(target) || target <= 0 || target > 1e9) return { error: 'Target must be a number above 0.' };
  if (!Number.isFinite(minStake) || minStake <= 0) return { error: 'Minimum contribution must be above 0.' };
  if (!Number.isFinite(maxCap) || maxCap < minStake) return { error: 'Maximum per person must be at least the minimum.' };
  if (maxCap > target * 0.25 + 1e-9) return { error: 'Maximum per person cannot be more than 25% of the target.' };

  return { target: r7(target), minStake: r7(minStake), maxCap: r7(maxCap) };
}

/*
  FUNDING (3C): an approved government project becomes payable only when the platform admin
  opens funding. It then joins the SAME payment catalog the payment checks already use
  (target, minimum, maximum per person (<= 25% of target), 100% lock). Closing funding or
  suspending the organisation stops new contributions at once. Real contributions are still
  gated by the Mainnet master switch (MAINNET_CONTRIBUTIONS_ENABLED) and by the database check.
*/
function syncGovCatalog() {
  for (const project of govProjects.values()) {
    const org = govOrgs.get(project.orgId);
    const shouldBeOpen =
      project.funding === 'open' && project.status === 'approved' && org && org.status === 'active';
    let entry = projectCatalog.get(project.id);

    if (!entry && project.status === 'approved') {
      entry = normalizeProject({
        id: project.id, target: project.target, raised: 0,
        minStake: project.minStake, maxCap: project.maxCap, status: 'FUNDING'
      });
      if (!entry) continue;
      let rebuiltRaised = 0;
      for (const payment of paymentRecords.values()) {
        if (
          payment.projectId === project.id &&
          payment.status === 'completed' &&
          !payment.pilot
        ) rebuiltRaised = r7(rebuiltRaised + Number(payment.amount || 0));
      }
      entry.raised = Math.min(entry.target, rebuiltRaised);
      entry.gov = true;
      entry.baseRaised = 0;
      projectCatalog.set(entry.id, entry);
    }

    if (!entry || !entry.gov) continue;

    if (entry.raised >= entry.target - 1e-9) entry.status = 'OPERATIONAL';
    else entry.status = shouldBeOpen ? 'FUNDING' : 'CLOSED';
  }
}

function fundingInfo(project) {
  const entry = projectCatalog.get(project.id);
  let state = 'none';

  if (entry && entry.gov) {
    state = entry.status === 'FUNDING' ? 'open' : entry.status === 'OPERATIONAL' ? 'full' : 'closed';
  }

  return {
    state,
    raised: entry && entry.gov ? entry.raised : 0,
    contributors: verifiedTotals(project.id).contributors,
    target: project.target,
    acceptingNow: state === 'open' && CONTRIBUTIONS_ENABLED && paymentsStorageReady()
  };
}

/* ---- PUBLIC: the project tracker (free to view, no sign-in) ---- */
app.get('/api/tracker', (req, res) => {
  res.set('Cache-Control', 'no-store');

  const projects = Array.from(govProjects.values())
    .filter(project => {
      const org = govOrgs.get(project.orgId);
      return project.status === 'approved' && org && org.status === 'active';
    })
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(trackerProject);

  res.status(200).json({
    network: NETWORK,
    asOf: new Date().toISOString().slice(0, 10),
    projects
  });
});

/* ---- GOVERNMENT members: who am I, and my organisation's projects ---- */
/* (A second, weaker copy of the payout-resolve route was removed in v3: Express only ever ran the first one, above.) */

app.post('/api/gov/me', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const user = await requirePiUser(req, res);
  if (!user) return;

  const found = govMembership(user);
  if (!found) return res.status(200).json({ member: false });
  const lastLogin = found.member.lastSeenAt || null;
  found.member.lastSeenAt = Date.now();

  res.status(200).json({
    member: true,
    lastLogin,
    role: found.member.role,
    active: found.active,
    org: publicOrg(found.org),
    notices: noticesFor('governments'),
    projects: found.active
      ? Array.from(govProjects.values()).filter(p => p.orgId === found.org.id).map(p => Object.assign(govProjectView(p), { funding: fundingInfo(p), transfer: transferView(transferFor(p.id)), returns: returnsFor(p.id).map(r => returnView(r, false)) }))
      : [],
    rates: Array.from(govRates.values()).map(publicRate),
    activity: found.active ? orgActivity(found.org.id) : [],
    returnsEnabled: RETURNS_ENABLED,
    transfersEnabled: TRANSFERS_ENABLED
  });
});

/* The organisation's own history: action, time and role. No Pi user IDs. */
function orgActivity(orgId) {
  const ids = new Set([orgId]);
  for (const project of govProjects.values()) if (project.orgId === orgId) ids.add(project.id);
  return Array.from(changeLog.values())
    .filter(change => ids.has(change.entityId) || change.by.orgId === orgId)
    .sort((a, b) => b.seq - a.seq)
    .slice(0, 50)
    .map(change => ({ at: change.at, action: change.action, role: change.by.role, entityId: change.entityId }));
}

async function requireGovMember(req, res, needAdmin) {
  const user = await requirePiUser(req, res);
  if (!user) return null;

  const found = govMembership(user);

  if (!found || !found.active) {
    res.status(403).json({
      error: found
        ? 'Your organisation is not active (agreement not recorded, or suspended).'
        : 'This account is not enrolled as a government member.'
    });
    return null;
  }

  if (needAdmin && found.member.role !== 'admin') {
    res.status(403).json({ error: 'Only a government admin can do this.' });
    return null;
  }

  return {
    user,
    org: found.org,
    actor: { uid: user.uid, username: user.username, role: found.member.role, orgId: found.org.id }
  };
}

function ownProject(ctx, id) {
  const project = govProjects.get(String(id || ''));
  return project && project.orgId === ctx.org.id ? project : null;
}

function govStorageBlocked(res) {
  if (paymentsStorageReady()) return false;
  res.status(503).json({
    code: 'STORAGE_UNAVAILABLE',
    error: 'The secure database is not ready. Nothing was changed. Please try again later.'
  });
  return true;
}

/* Answers success only after the record is stored. */
async function sendSaved(res, payload) {
  if (!(await persistNow())) {
    return res.status(503).json({
      code: 'RECORD_NOT_SAVED',
      error: 'The change could not be saved yet. Refresh and check before repeating it.'
    });
  }
  return res.status(200).json(payload);
}

/* Create or edit a project. Money terms are frozen once the platform has approved it. */
app.post('/api/gov/project', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const ctx = await requireGovMember(req, res, false);
  if (!ctx) return;
  if (govStorageBlocked(res)) return;

  const body = req.body || {};
  const title = cleanText(body.title, 120);
  const sector = cleanText(body.sector, 40);
  const description = cleanText(body.description, 1000);

  if (!title) return res.status(400).json({ error: 'A project title is required.' });

  if (body.id) {
    const project = ownProject(ctx, body.id);
    if (!project) return res.status(404).json({ error: 'Project not found in your organisation.' });
    if (project.status === 'submitted') {
      return res.status(409).json({ error: 'A submitted project is waiting for review and cannot be edited.' });
    }
    if (project.status === 'approved' && ctx.actor.role !== 'admin') {
      return res.status(403).json({ error: 'Only a government admin can change an approved project.' });
    }

    const snapshot = captureMutationState();
    const before = govProjectView(project);

    if (project.status === 'approved') {
      /* Approved: only title/description wording may change; money terms are frozen. */
      project.title = title;
      project.description = description;
    } else {
      const terms = termsFromBody(body);
      if (terms.error) return res.status(400).json({ error: terms.error });
      ['currency', 'targetLocal', 'minLocal', 'maxLocal', 'rate'].forEach(k => { delete project[k]; });
      Object.assign(project, terms, { title, sector, description });
      if (project.status === 'rejected') project.status = 'draft';
    }

    project.updatedAt = Date.now();
    recordChange(ctx.actor, 'project_edited', 'project', project.id, before, govProjectView(project));
    if (!(await persistMutationOr503(res, 'project_edited'))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', project: null, error: 'The project change could not be stored.' });
    }
    return res.status(200).json({ project: govProjectView(project) });
  }

  const terms = termsFromBody(body);
  if (terms.error) return res.status(400).json({ error: terms.error });

  const snapshot = captureMutationState();
  const project = {
    id: newGovId('gp_'),
    orgId: ctx.org.id,
    title,
    sector,
    description,
    target: terms.target,
    minStake: terms.minStake,
    maxCap: terms.maxCap,
    currency: terms.currency || null,
    targetLocal: terms.targetLocal || null,
    minLocal: terms.minLocal || null,
    maxLocal: terms.maxLocal || null,
    rate: terms.rate || null,
    status: 'draft',
    funding: 'closed',
    rejectReason: '',
    milestones: [],
    spending: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  govProjects.set(project.id, project);
  recordChange(ctx.actor, 'project_created', 'project', project.id, null, govProjectView(project));
  if (!(await persistMutationOr503(res, 'project_created'))) {
    restoreMutationState(snapshot);
    return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', project: null, error: 'The project could not be stored.' });
  }
  res.status(200).json({ project: govProjectView(project) });
});


/* 3D: the government admin names ONE Pioneer account that receives the funds. The platform admin must approve it. */
app.post('/api/gov/receiver', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const ctx = await requireGovMember(req, res, true);
  if (!ctx) return;
  if (govStorageBlocked(res)) return;

  const username = String((req.body || {}).username || '').trim().replace(/^@/, '');
  if (!/^[A-Za-z0-9_.-]{1,50}$/.test(username)) return res.status(400).json({ error: 'A valid Pi username is required.' });

  for (const transfer of govTransfers.values()) {
    if (transfer.orgId === ctx.org.id && (transfer.status === 'sending' || transfer.status === 'needs_review')) {
      return res.status(409).json({ error: 'A transfer is in progress. The receiving account cannot change now.' });
    }
  }

  if (!ctx.org.agreement || !ctx.org.agreement.acceptedUid) {
    return res.status(409).json({ error: 'Accept the recorded agreement before submitting a receiving account.' });
  }

  const snapshot = captureMutationState();
  const before = plainCopy(ctx.org.receiver || null);
  ctx.org.receiver = { username, uid: null, status: 'pending', submittedBy: ctx.actor.username, submittedAt: Date.now(), reviewedBy: null, reviewedAt: null, note: '' };
  recordChange(ctx.actor, 'receiver_submitted', 'org', ctx.org.id, before, ctx.org.receiver);
  if (!(await persistMutationOr503(res, 'receiver_submitted'))) {
    restoreMutationState(snapshot);
    return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', receiver: null, error: 'The receiving account could not be stored.' });
  }
  res.status(200).json({ receiver: publicReceiver(ctx.org) });
});

/*
  The government admin confirms, while signed in, the agreement the platform administrator
  recorded. A receiving account cannot be submitted or approved before this.
  Recording a new agreement clears the acceptance.
*/
app.post('/api/gov/agreement/accept', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const ctx = await requireGovMember(req, res, true);
  if (!ctx) return;
  if (govStorageBlocked(res)) return;

  const agreement = ctx.org.agreement;
  if (!agreement) return res.status(409).json({ error: 'No agreement is recorded.' });
  if (agreement.acceptedUid) return res.status(409).json({ error: 'This agreement is already accepted.' });
  if (cleanText((req.body || {}).agreementRef, 80) !== agreement.ref) {
    return res.status(409).json({ error: 'The agreement reference does not match. Refresh and read it again.' });
  }

  const before = plainCopy(agreement);
  agreement.acceptedBy = ctx.actor.username;
  agreement.acceptedUid = ctx.actor.uid;
  agreement.acceptedAt = Date.now();
  agreement.signatoryUid = ctx.actor.uid;
  agreement.signatoryUsername = ctx.actor.username;
  agreement.signatoryRole = 'admin';
  recordChange(ctx.actor, 'agreement_accepted', 'org', ctx.org.id, before, agreement);
  return sendSaved(res, { org: publicOrg(ctx.org) });
});

/* Staff or admin ask for the funded amount of a FULL project to be sent. Nothing is sent until the platform admin approves. */
app.post('/api/gov/transfer', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const ctx = await requireGovMember(req, res, false);
  if (!ctx) return;
  if (govStorageBlocked(res)) return;

  const project = ownProject(ctx, (req.body || {}).projectId);
  if (!project) return res.status(404).json({ error: 'Project not found in your organisation.' });
  if (project.status !== 'approved') return res.status(409).json({ error: 'Only an approved project can request a transfer.' });
  if (fundingInfo(project).state !== 'full') return res.status(409).json({ error: 'The funding target has not been reached.' });
  if (!ctx.org.receiver || ctx.org.receiver.status !== 'approved') return res.status(409).json({ error: 'The receiving account has not been approved yet.' });
  if (transferFor(project.id)) return res.status(409).json({ error: 'A transfer was already requested for this project.' });

  const snapshot = captureMutationState();
  const entry = projectCatalog.get(project.id);
  const transfer = {
    id: newGovId('gt_'), projectId: project.id, orgId: ctx.org.id, amount: r7(entry.raised), status: 'requested',
    requestedBy: ctx.actor.username, approvedBy: null, reason: '', txid: null, payoutId: null, error: null,
    createdAt: Date.now(), updatedAt: Date.now()
  };
  govTransfers.set(transfer.id, transfer);
  recordChange(ctx.actor, 'transfer_requested', 'project', project.id, null, transferView(transfer));
  if (!(await persistMutationOr503(res, 'transfer_requested'))) {
    restoreMutationState(snapshot);
    return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', transfer: null, error: 'The transfer request could not be stored.' });
  }
  res.status(200).json({ transfer: transferView(transfer) });
});


/* 3E: a government ADMIN reports a return with a written report. An amount of 0 is allowed and is shown publicly as 0. */
app.post('/api/gov/return', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const ctx = await requireGovMember(req, res, true);
  if (!ctx) return;
  if (govStorageBlocked(res)) return;

  const body = req.body || {};
  const project = ownProject(ctx, body.projectId);
  if (!project) return res.status(404).json({ error: 'Project not found in your organisation.' });
  if (project.status !== 'approved' || fundingInfo(project).state !== 'full') return res.status(409).json({ error: 'Returns can be reported only for a fully funded, approved project.' });
  const t = transferFor(project.id);
  if (!t || t.status !== 'paid') return res.status(409).json({ error: 'The project funds must be paid to the government first.' });

  const amount = Number(body.amount);
  const report = cleanText(body.report, 1500);
  const period = cleanText(body.period, 60);
  if (!Number.isFinite(amount) || amount < 0 || amount > 1e9) return res.status(400).json({ error: 'The amount must be 0 or more.' });
  if (report.length < 10) return res.status(400).json({ error: 'A written report is required (at least 10 characters), even when the return is 0.' });

  const snapshot = captureMutationState();
  const ret = {
    id: newGovId('gr_'), projectId: project.id, orgId: ctx.org.id, amount: r7(amount), period, report, evidence: cleanText(body.evidence, 200),
    status: amount === 0 ? 'zero' : 'declared', shares: null, createdBy: ctx.actor.username, confirmedBy: null, createdAt: Date.now(), updatedAt: Date.now()
  };
  govReturns.set(ret.id, ret);
  recordChange(ctx.actor, 'return_reported', 'project', project.id, null, returnView(ret, false));
  if (!(await persistMutationOr503(res, 'return_reported'))) {
    restoreMutationState(snapshot);
    return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', return: null, error: 'The return report could not be stored.' });
  }
  res.status(200).json({ return: returnView(ret, false) });
});

/* Two-person rule: staff prepare a project, only a government ADMIN submits it for review. */
app.post('/api/gov/project/submit', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const ctx = await requireGovMember(req, res, true);
  if (!ctx) return;
  if (govStorageBlocked(res)) return;

  const project = ownProject(ctx, (req.body || {}).id);
  if (!project) return res.status(404).json({ error: 'Project not found in your organisation.' });
  if (project.status !== 'draft' && project.status !== 'rejected') {
    return res.status(409).json({ error: 'Only a draft project can be submitted.' });
  }

  const snapshot = captureMutationState();
  const before = govProjectView(project);
  project.status = 'submitted';
  project.updatedAt = Date.now();
  recordChange(ctx.actor, 'project_submitted', 'project', project.id, before, govProjectView(project));
  if (!(await persistMutationOr503(res, 'project_submitted'))) {
    restoreMutationState(snapshot);
    return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', project: null, error: 'The project submission could not be stored.' });
  }
  res.status(200).json({ project: govProjectView(project) });
});

app.post('/api/gov/milestone', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const ctx = await requireGovMember(req, res, false);
  if (!ctx) return;
  if (govStorageBlocked(res)) return;

  const body = req.body || {};
  const project = ownProject(ctx, body.projectId);
  if (!project) return res.status(404).json({ error: 'Project not found in your organisation.' });

  const title = cleanText(body.title, 120);
  const planned = cleanDate(body.planned);
  const actual = body.actual ? cleanDate(body.actual) : null;
  const status = MILESTONE_STATUSES.includes(body.status) ? body.status : null;

  if (!title) return res.status(400).json({ error: 'A milestone title is required.' });
  if (!planned) return res.status(400).json({ error: 'Planned date must look like 2027-03-15.' });
  if (body.actual && !actual) return res.status(400).json({ error: 'Actual date must look like 2027-03-15.' });
  if (!status) return res.status(400).json({ error: 'Choose a valid milestone status.' });
  if (status === 'Completed' && !actual) return res.status(400).json({ error: 'A completed milestone needs its actual date.' });

  const snapshot = captureMutationState();
  let milestone = body.id ? project.milestones.find(item => item.id === body.id) : null;
  if (body.id && !milestone) return res.status(404).json({ error: 'Milestone not found.' });

  const before = milestone ? plainCopy(milestone) : null;
  if (!milestone) {
    if (project.milestones.length >= 40) return res.status(400).json({ error: 'Too many milestones.' });
    milestone = { id: newGovId('m_') };
    project.milestones.push(milestone);
  }
  Object.assign(milestone, { title, planned, actual, status });
  project.updatedAt = Date.now();

  const entry = recordChange(ctx.actor, before ? 'milestone_edited' : 'milestone_added', 'milestone', milestone.id, before, milestone);
  entry.projectId = project.id;
  if (!(await persistMutationOr503(res, 'milestone_change'))) {
    restoreMutationState(snapshot);
    return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', project: null, error: 'The milestone could not be stored.' });
  }
  res.status(200).json({ project: govProjectView(project) });
});

/* Spending is append-only: a row can be corrected until someone verifies it, never deleted. */
app.post('/api/gov/spending', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const ctx = await requireGovMember(req, res, false);
  if (!ctx) return;
  if (govStorageBlocked(res)) return;

  const body = req.body || {};
  const project = ownProject(ctx, body.projectId);
  if (!project) return res.status(404).json({ error: 'Project not found in your organisation.' });

  const date = cleanDate(body.date);
  const amount = Number(body.amount);
  const purpose = cleanText(body.purpose, 200);
  const evidence = cleanText(body.evidence, 300);

  if (!date) return res.status(400).json({ error: 'Date must look like 2027-03-15.' });
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1e9) return res.status(400).json({ error: 'Amount must be above 0.' });
  if (!purpose) return res.status(400).json({ error: 'The purpose is required.' });

  let row = body.id ? project.spending.find(item => item.id === body.id) : null;
  if (body.id && !row) return res.status(404).json({ error: 'Spending row not found.' });
  if (row && row.verification) {
    return res.status(409).json({ error: 'A verified spending row can no longer be changed.' });
  }

  const snapshot = captureMutationState();
  const before = row ? plainCopy(row) : null;
  if (!row) {
    if (project.spending.length >= 500) return res.status(400).json({ error: 'Too many spending rows.' });
    row = { id: newGovId('s_'), verification: null, addedBy: ctx.actor.role };
    project.spending.push(row);
  }
  Object.assign(row, { date, amount: r7(amount), purpose, evidence });
  project.updatedAt = Date.now();

  const entry = recordChange(ctx.actor, before ? 'spending_edited' : 'spending_added', 'spending', row.id, before, row);
  entry.projectId = project.id;
  if (!(await persistMutationOr503(res, 'spending_change'))) {
    restoreMutationState(snapshot);
    return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', project: null, error: 'The spending record could not be stored.' });
  }
  res.status(200).json({ project: govProjectView(project) });
});

/* ---- PLATFORM ADMIN: enrol governments, record agreements, approve projects, verify spending ---- */
/* ------------------------------------------------------------------
   Government agreement: sent by the platform admin, signed on paper by
   the government, uploaded as a scan, then approved by the platform admin.
   Only that approval activates a new organisation.
------------------------------------------------------------------- */
/* Identity of an organisation, given when it is registered: address, contact, and a small logo (PNG or JPEG). */
const MAX_LOGO_CHARS = 160000;
function cleanLogo(value) {
  const text = String(value || '');
  if (!text) return { logo: '' };
  const m = /^data:image\/(png|jpeg);base64,([A-Za-z0-9+/=]+)$/.exec(text);
  if (!m || text.length > MAX_LOGO_CHARS) return { error: 'The logo must be a PNG or JPEG image of at most about 120 KB.' };
  const bytes = Buffer.from(m[2], 'base64');
  const png = bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  const jpg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if ((m[1] === 'png' && !png) || (m[1] === 'jpeg' && !jpg)) return { error: 'The logo file is not a valid image.' };
  return { logo: text };
}
function cleanProfile(body, previous) {
  const profile = Object.assign({ address: '', email: '', phone: '', logo: '' }, previous || {});
  if (body.address !== undefined) profile.address = cleanText(body.address, 200);
  // Data minimisation (Mainnet Listing): the organisation profile keeps address and logo only. Email and telephone are not collected here.
  profile.email = ''; profile.phone = '';
  if (body.logo !== undefined) {
    const l = cleanLogo(body.logo);
    if (l.error) return { error: l.error };
    profile.logo = l.logo;
  }
  return { profile };
}

function contractSections(org, terms) {
  const gov = org.name + ' (' + org.country + ')';
  const list = [
    ['1. Parties', 'This agreement is made between Civic Legacy, the platform operator, represented by ' + terms.platformRep + ', and ' + gov + ' (the "Government").'],
    ['2. Purpose', 'The Government uses the Civic Legacy platform to register public projects, publish milestones and spending records, and receive funding recorded for approved projects.'],
    ['3. Term', 'This agreement takes effect on ' + terms.effectiveDate + ' and lasts ' + terms.termMonths + ' months from that date. It can be renewed only by a new signed agreement.'],
    ['4. Duties of the Government', 'Name its authorised Pi accounts and keep them current. Register only real projects within its legal powers. Report milestones and spending truthfully, with evidence. Use funds only for the approved project. Follow its own procurement, budget, audit and anti-corruption laws.'],
    ['5. Duties of Civic Legacy', 'Review registrations, projects and receiving accounts. Keep a history of decisions. Protect account data. Send funding only to a receiving account approved for the Government, after a transfer is requested and approved.'],
    ['6. Money', 'Contributions are paid to the application wallet and are not sent directly to a treasury. Civic Legacy does not promise returns, income or a funding target. A transfer that cannot be confirmed is checked before any retry.'],
    ['7. No endorsement', 'Pi Network does not guarantee or officially endorse Civic Legacy or this agreement. Nothing in this agreement grants ownership of public infrastructure.'],
    ['8. Data and confidentiality', 'Each party protects personal data under the applicable data protection law and uses it only for this agreement.'],
    ['9. Suspension and termination', 'Civic Legacy may suspend the Government account on breach or suspected fraud. Either party may end this agreement with 30 days written notice. Records already made are kept.'],
    ['10. Governing law and disputes', 'This agreement is governed by ' + terms.governingLaw + '. The parties first try to settle a dispute by good-faith discussion.']
  ];
  if (terms.extra) list.push(['11. Additional terms', terms.extra]);
  list.push([(terms.extra ? '12' : '11') + '. Signatures', 'The parties sign at the end of this agreement. Civic Legacy signs first, when it sends the agreement. The Government signs last, after it has read the agreement, and sends back the signed and stamped copy with the form. The agreement is in force from the date Civic Legacy approves that copy.']);
  return list.map(item => ({ title: item[0], text: item[1] }));
}

function contractTerms(body) {
  const terms = {
    effectiveDate: cleanDate(body.effectiveDate),
    termMonths: Math.floor(Number(body.termMonths)),
    platformRep: cleanText(body.platformRep, 100),
    governingLaw: cleanText(body.governingLaw, 120),
    extra: cleanText(body.extra, 2000)
  };
  if (!terms.effectiveDate || !(terms.termMonths >= 1 && terms.termMonths <= 120) || !terms.platformRep || !terms.governingLaw) {
    return { error: 'Effective date, term (1 to 120 months), Civic Legacy representative and governing law are required.' };
  }
  return { terms };
}

function publicContract(org) {
  const c = org.contract;
  if (!c) return null;
  return {
    ref: c.ref, version: c.version, status: c.status, terms: c.terms, sections: c.sections, textSha256: c.textSha256,
    sentAt: c.sentAt, form: c.form || null, fileName: c.fileName || null, fileSha256: c.fileSha256 || null,
    submittedBy: c.submittedBy || null, submittedAt: c.submittedAt || null,
    reviewedBy: c.reviewedBy || null, reviewedAt: c.reviewedAt || null, note: c.note || '',
    receivedBy: c.receivedBy || null, receivedAt: c.receivedAt || null,
    approvedAt: c.approvedAt || null, docNo: c.docNo || null,
    platformSigned: c.platformSigned || (c.sentAt ? { name: (c.terms || {}).platformRep || '', at: c.sentAt } : null)
  };
}

/* Accepts only a PDF, PNG or JPEG, recognised by its first bytes. */
function scanType(buffer) {
  if (buffer.length < 8) return null;
  if (buffer.slice(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buffer.slice(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  return null;
}

/* Scans are read from the database only when asked for; they are not kept in memory. */
async function saveScan(id, orgId, data) {
  try {
    await dbPool.query(
      'INSERT INTO picivic_files (network, id, org_id, data, at) VALUES ($1, $2, $3, $4::jsonb, $5)',
      [NETWORK, id, orgId, JSON.stringify(data), Date.now()]
    );
    return true;
  } catch (error) {
    console.error('[DB] scan not saved:', dbShortError(error));
    return false;
  }
}

async function sendScan(res, org, fileId) {
  const ids = [org.contract, ...(org.contractHistory || [])].filter(Boolean).map(c => c.fileId);
  if (!fileId || !ids.includes(fileId)) return res.status(404).json({ error: 'No signed scan is stored.' });
  try {
    const found = await dbPool.query('SELECT data FROM picivic_files WHERE network = $1 AND id = $2', [NETWORK, fileId]);
    if (!found.rows.length) return res.status(404).json({ error: 'No signed scan is stored.' });
    return res.status(200).json(parseJsonb(found.rows[0].data));
  } catch (error) {
    return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', error: 'The file could not be read.' });
  }
}

app.post(SCAN_PATH, scanBody, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const user = await requirePiUser(req, res);
  if (!user) return;
  const found = govMembership(user);
  if (!found || found.member.role !== 'admin') return res.status(403).json({ error: 'Only an enrolled government admin can submit the signed agreement.' });
  const org = found.org;
  if (org.status === 'suspended') return res.status(403).json({ error: 'This organisation is suspended.' });
  if (govStorageBlocked(res)) return;

  const body = req.body || {};
  const contract = org.contract;
  if (!contract || !['sent', 'returned', 'received'].includes(contract.status)) return res.status(409).json({ error: 'There is no agreement waiting for your signature.' });
  if (contract.status !== 'received') return res.status(409).json({ code: 'NOT_RECEIVED', error: 'Confirm that you received and read the agreement first. The submit step opens after that.' });
  if (body.ref !== contract.ref) return res.status(409).json({ error: 'The agreement reference does not match. Refresh and read it again.' });

  const form = {};
  for (const [key, max, optional] of [['signatoryName', 100], ['signatoryTitle', 100], ['officialEmail', 120, true], ['phone', 40, true], ['address', 200]]) {
    form[key] = cleanText((body.form || {})[key], max);
    if (!form[key] && !optional) return res.status(400).json({ error: 'Fill in every required field of the form.' });
  }
  form.receivingPiUsername = cleanText((body.form || {}).receivingPiUsername, 60).replace(/^@/, '');
  form.supportingDocuments = cleanText((body.form || {}).supportingDocuments, 300);
  if (!form.receivingPiUsername || !form.supportingDocuments) {
    return res.status(400).json({ error: 'Fill in every field of the form, including the Pi account that will receive funds and the list of supporting documents.' });
  }
  const declared = (body.form || {}).declarations || {};
  if (declared.signed !== true || declared.authority !== true || declared.accurate !== true) {
    return res.status(400).json({ error: 'Tick all three declarations before submitting.' });
  }
  form.declarations = { signed: true, authority: true, accurate: true, at: Date.now() };
  const base64 = String(body.fileBase64 || '');
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) return res.status(400).json({ error: 'Attach the scanned, signed agreement.' });
  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length > SCAN_MAX_BYTES) return res.status(413).json({ error: 'The file is larger than 4 MB.' });
  const type = scanType(buffer);
  if (!type) return res.status(400).json({ error: 'Only a PDF, PNG or JPEG scan is accepted.' });

  const fileId = newGovId('gf_');
  const fileName = cleanText(body.fileName, 120) || 'signed-agreement';
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  if (!(await saveScan(fileId, org.id, { fileName, type, base64, sha256 }))) {
    return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', error: 'The scan could not be stored. Please try again.' });
  }

  const snapshot = captureMutationState();
  const before = publicContract(org);
  Object.assign(contract, { status: 'submitted', form, fileId, fileName, fileSha256: sha256, submittedBy: user.username, submittedUid: user.uid, submittedAt: Date.now(), note: '' });
  recordChange({ uid: user.uid, username: user.username, role: 'admin', orgId: org.id }, 'agreement_submitted', 'org', org.id, { status: before.status }, { status: 'submitted', fileSha256: sha256 });
  if (!(await persistMutationOr503(res, 'agreement_submitted'))) {
    restoreMutationState(snapshot);
    return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', error: 'The submission could not be stored.' });
  }
  res.status(200).json({ contract: publicContract(govOrgs.get(org.id)) });
});

/* The government admin confirms that the agreement was received and read. Only then can it be submitted. */
app.post('/api/gov/contract/receive', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const user = await requirePiUser(req, res);
  if (!user) return;
  const found = govMembership(user);
  if (!found || found.member.role !== 'admin') return res.status(403).json({ error: 'Only an enrolled government admin can confirm receipt of the agreement.' });
  const org = found.org;
  if (org.status === 'suspended') return res.status(403).json({ error: 'This organisation is suspended.' });
  if (govStorageBlocked(res)) return;
  const contract = org.contract;
  if (!contract || !['sent', 'returned'].includes(contract.status)) return res.status(409).json({ error: 'There is no agreement waiting to be received.' });
  if ((req.body || {}).ref !== contract.ref) return res.status(409).json({ error: 'The agreement reference does not match. Refresh and read it again.' });
  const snapshot = captureMutationState();
  Object.assign(contract, { status: 'received', receivedBy: user.username, receivedUid: user.uid, receivedAt: Date.now() });
  recordChange({ uid: user.uid, username: user.username, role: 'admin', orgId: org.id }, 'agreement_received', 'org', org.id, { status: 'sent' }, { status: 'received', ref: contract.ref });
  if (!(await persistMutationOr503(res, 'agreement_received'))) {
    restoreMutationState(snapshot);
    return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', error: 'The confirmation could not be stored.' });
  }
  res.status(200).json({ contract: publicContract(govOrgs.get(org.id)) });
});

app.post('/api/gov/contract/file', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const user = await requirePiUser(req, res);
  if (!user) return;
  const found = govMembership(user);
  if (!found) return res.status(403).json({ error: 'This account is not enrolled as a government member.' });
  return sendScan(res, found.org, found.org.contract && found.org.contract.fileId);
});

/* ---------- Recommendation letters, certificates of cooperation ---------- */
const MAX_OPEN_LETTERS = 3;

app.post('/api/gov/letter/request', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const ctx = await requireGovMember(req, res, true);
  if (!ctx) return;
  if (govStorageBlocked(res)) return;
  const purpose = cleanText((req.body || {}).purpose, 200);
  if (purpose.length < 5) return res.status(400).json({ error: 'Say what the letter is for (at least 5 characters).' });
  const org = ctx.org;
  org.letters = org.letters || [];
  if (org.letters.filter(l => l.uid === ctx.user.uid && l.status === 'requested').length >= MAX_OPEN_LETTERS) {
    return res.status(409).json({ error: 'You already have ' + MAX_OPEN_LETTERS + ' requests waiting. Wait for a decision.' });
  }
  const member = org.members.find(m => m.uid === ctx.user.uid) || {};
  const snapshot = captureMutationState();
  const letter = { id: newGovId('gl_'), uid: ctx.user.uid, username: ctx.user.username, role: ctx.actor.role, purpose, status: 'requested', requestedAt: Date.now(), since: member.boundAt || member.addedAt || null };
  org.letters.push(letter);
  recordChange(ctx.actor, 'letter_requested', 'org', org.id, null, { id: letter.id });
  if (!(await persistMutationOr503(res, 'letter_requested'))) {
    restoreMutationState(snapshot);
    return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', error: 'The request could not be stored.' });
  }
  res.status(200).json({ letter: publicLetter(letter) });
});

/* What THIS person is entitled to print: their own issued letters and the cooperation certificates of
   projects completed while they represented the organisation. Works even after they were replaced. */
app.post('/api/gov/mydocs', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const user = await requirePiUser(req, res);
  if (!user) return;
  const mine = (name, uid) => (uid ? uid === user.uid : false) || sameName(name, user.username);
  const letters = [];
  const certificates = [];
  for (const org of govOrgs.values()) {
    for (const l of org.letters || []) {
      if (l.status === 'issued' && mine(l.username, l.uid)) letters.push(Object.assign(publicLetter(l), { orgName: org.name, country: org.country }));
    }
  }
  for (const project of govProjects.values()) {
    const c = project.completion;
    if (!c) continue;
    const rep = (c.representatives || []).find(r => mine(r.username, r.uid));
    if (!rep) continue;
    const org = govOrgs.get(project.orgId) || {};
    certificates.push({ no: c.no, projectId: project.id, title: project.title, sector: project.sector, orgName: org.name, country: org.country, completedAt: c.at, representative: rep.username, since: rep.since || null, funded: c.funded, currency: c.currency || null });
  }
  res.status(200).json({ letters, certificates });
});

/* ---------- Help desk and notices ---------- */
const MAX_OPEN_TICKETS = 5;

function publicTicket(t) {
  return { id: t.id, subject: t.subject, message: t.message, status: t.status, reply: t.reply || '', createdAt: t.createdAt, updatedAt: t.updatedAt };
}

function noticesFor(audience) {
  return Array.from(govNotices.values())
    .filter(n => !n.withdrawn && (n.audience === 'all' || n.audience === audience))
    .sort((a, b) => b.createdAt - a.createdAt).slice(0, 30)
    .map(n => ({ id: n.id, title: n.title, body: n.body, audience: n.audience, createdAt: n.createdAt }));
}

app.get('/api/notices', (req, res) => res.status(200).json({ notices: noticesFor('pioneers') }));

app.post('/api/support/mine', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const user = await requirePiUser(req, res);
  if (!user) return;
  res.status(200).json({ tickets: Array.from(govTickets.values()).filter(t => t.uid === user.uid).sort((a, b) => b.createdAt - a.createdAt).map(publicTicket) });
});

app.post('/api/support/send', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const user = await requirePiUser(req, res);
  if (!user) return;
  if (govStorageBlocked(res)) return;
  const subject = cleanText((req.body || {}).subject, 120);
  const message = cleanText((req.body || {}).message, 2000);
  if (!subject || !message) return res.status(400).json({ error: 'A subject and a message are required.' });
  const open = Array.from(govTickets.values()).filter(t => t.uid === user.uid && t.status !== 'closed').length;
  if (open >= MAX_OPEN_TICKETS) return res.status(429).json({ error: 'You already have 5 open requests. Wait for a reply.' });
  const found = govMembership(user);
  const ticket = { id: newGovId('tk_'), uid: user.uid, username: user.username, org: found ? found.org.name : '', subject, message, status: 'open', reply: '', createdAt: Date.now(), updatedAt: Date.now() };
  govTickets.set(ticket.id, ticket);
  if (!(await persistNow())) {
    govTickets.delete(ticket.id);
    return res.status(503).json({ code: 'RECORD_NOT_SAVED', error: 'Your request could not be saved. Please try again.' });
  }
  res.status(200).json({ ticket: publicTicket(ticket) });
});

function adminGovList() {
  return {
    tickets: Array.from(govTickets.values()).sort((a, b) => b.createdAt - a.createdAt).slice(0, 200).map(t => Object.assign(publicTicket(t), { username: t.username, org: t.org })),
    notices: Array.from(govNotices.values()).sort((a, b) => b.createdAt - a.createdAt).slice(0, 50),
    orgs: Array.from(govOrgs.values()),
    projects: Array.from(govProjects.values()).map(project => Object.assign(govProjectView(project), { orgId: project.orgId, funding: fundingInfo(project), fundingFlag: project.funding || 'closed' })),
    changes: Array.from(changeLog.values()).sort((a, b) => b.seq - a.seq).slice(0, 100),
    transfers: Array.from(govTransfers.values()).sort((a, b) => b.createdAt - a.createdAt).map(transferView),
    rates: Array.from(govRates.values()),
    returns: Array.from(govReturns.values()).sort((a, b) => b.createdAt - a.createdAt).map(r => returnView(r, true)),
    returnsEnabled: RETURNS_ENABLED,
    transfersEnabled: TRANSFERS_ENABLED
  };
}

app.post('/api/admin/gov', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const user = await requirePiUser(req, res);
  if (!user) return;

  const body = req.body || {};
  const action = String(body.action || '');

  if (action === 'list' && (isAdminUser(user) || isStaffUser(user))) {
    return res.status(200).json(adminGovList());
  }
  if (!isAdminUser(user)) {
    return res.status(403).json({ error: 'Only the platform admin can do this.' });
  }
  if (govStorageBlocked(res)) return;

  const actor = { uid: user.uid, username: user.username, role: 'platform_admin' };
  const org = body.orgId ? govOrgs.get(String(body.orgId)) : null;
  const needOrg = () => {
    if (org) return true;
    res.status(404).json({ error: 'Organisation not found.' });
    return false;
  };

  if (action === 'create_org') {
    const name = cleanText(body.name, 120);
    const country = cleanText(body.country, 60);
    if (!name || !country) return res.status(400).json({ error: 'Organisation name and country are required.' });
    const normalizedName = name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const normalizedCountry = country.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    for (const existing of govOrgs.values()) {
      const existingName = String(existing.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      const existingCountry = String(existing.country || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
      if (existingName === normalizedName && existingCountry === normalizedCountry) {
        return res.status(409).json({ error: 'An organisation with this normalized name and country already exists.' });
      }
    }

    const built = cleanProfile(body, null);
    if (built.error) return res.status(400).json({ error: built.error });
    const snapshot = captureMutationState();
    const created = { id: newGovId('go_'), name, country, status: 'applied', agreement: null, members: [], profile: built.profile, createdAt: Date.now() };
    govOrgs.set(created.id, created);
    recordChange(actor, 'org_created', 'org', created.id, null, created);
    if (!(await persistMutationOr503(res, 'create_org'))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', org: null, error: 'The organisation could not be stored. No registration was created.' });
    }
    return res.status(200).json({ org: created });
  }

  if (action === 'update_org_profile') {
    if (!needOrg()) return;
    const built = cleanProfile(body, org.profile);
    if (built.error) return res.status(400).json({ error: built.error });
    const snapshot = captureMutationState();
    org.profile = built.profile;
    recordChange(actor, 'org_profile_updated', 'org', org.id, null, { address: built.profile.address, hasLogo: !!built.profile.logo });
    if (!(await persistMutationOr503(res, action))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', error: 'The change could not be stored.' });
    }
    return res.status(200).json({ org: govOrgs.get(org.id) });
  }

  if (action === 'contract_preview' || action === 'contract_send') {
    if (!needOrg()) return;
    const built = contractTerms(body);
    if (built.error) return res.status(400).json({ error: built.error });
    const sections = contractSections(org, built.terms);
    if (action === 'contract_preview') return res.status(200).json({ sections });
    if (org.status === 'suspended') return res.status(409).json({ error: 'This organisation is suspended.' });
    if (!org.members.some(member => member.role === 'admin')) return res.status(409).json({ error: 'Add the government admin account first, so that someone can sign and submit.' });
    if (org.contract && org.contract.status === 'submitted') return res.status(409).json({ error: 'A signed agreement is waiting for your decision.' });
    const snapshot = captureMutationState();
    const version = ((org.contract && org.contract.version) || 0) + 1;
    if (org.contract) org.contractHistory = [...(org.contractHistory || []), org.contract];
    org.contract = {
      ref: 'CL-' + NETWORK.toUpperCase() + '-' + org.id.slice(-6).toUpperCase() + '-V' + version,
      version, status: 'sent', terms: built.terms, sections,
      textSha256: crypto.createHash('sha256').update(JSON.stringify(sections)).digest('hex'),
      sentBy: user.username, sentAt: Date.now()
    };
    org.contract.platformSigned = { name: built.terms.platformRep, at: org.contract.sentAt };
    recordChange(actor, 'agreement_sent', 'org', org.id, null, { ref: org.contract.ref });
    if (!(await persistMutationOr503(res, action))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', error: 'The agreement could not be stored.' });
    }
    return res.status(200).json({ contract: publicContract(org) });
  }

  if (action === 'contract_file') {
    if (!needOrg()) return;
    return sendScan(res, org, org.contract && org.contract.fileId);
  }

  if (action === 'contract_approve' || action === 'contract_return') {
    if (!needOrg()) return;
    const contract = org.contract;
    if (!contract || contract.status !== 'submitted') return res.status(409).json({ error: 'There is no signed agreement waiting for review.' });
    if (body.ref !== contract.ref) return res.status(409).json({ error: 'The agreement changed. Refresh and review it again.' });
    const note = cleanText(body.reason, 300);
    if (action === 'contract_return' && !note) return res.status(400).json({ error: 'Give the reason for returning it.' });
    if (action === 'contract_approve' && isOrgMember(org, user)) return res.status(403).json({ error: SELF_APPROVAL_ERROR });
    if (action === 'contract_approve' && org.status === 'suspended') return res.status(409).json({ error: 'Reactivate the organisation first.' });
    const snapshot = captureMutationState();
    Object.assign(contract, { status: action === 'contract_approve' ? 'approved' : 'returned', note, reviewedBy: user.username, reviewedAt: Date.now() });
    if (action === 'contract_approve') Object.assign(contract, { approvedAt: contract.reviewedAt, docNo: 'CL-AGR-' + contract.ref.replace(/^CL-/, '') });
    if (action === 'contract_approve') {
      if (org.agreement) org.agreementHistory = [...(org.agreementHistory || []), Object.assign(org.agreement, { supersededAt: Date.now(), supersededBy: user.uid })];
      org.agreement = {
        ref: contract.ref, signedOn: utcDay(contract.submittedAt), version: contract.version, organizationId: org.id,
        recordedBy: user.username, recordedByUid: user.uid, recordedAt: Date.now(),
        textReference: contract.ref, textSha256: contract.textSha256, evidenceReference: contract.fileSha256,
        acceptedBy: contract.submittedBy, acceptedUid: contract.submittedUid, acceptedAt: contract.submittedAt,
        signatoryUid: contract.submittedUid, signatoryUsername: contract.submittedBy, signatoryRole: contract.form.signatoryTitle,
        verificationStatus: 'verified', verifiedBy: user.username, verifiedAt: Date.now(), presented: true, status: 'verified'
      };
      org.status = 'active';
    }
    recordChange(actor, action === 'contract_approve' ? 'agreement_approved' : 'agreement_returned', 'org', org.id, { status: 'submitted' }, { status: contract.status, ref: contract.ref });
    syncGovCatalog();
    if (!(await persistMutationOr503(res, action))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', error: 'The decision could not be stored.' });
    }
    return res.status(200).json({ org });
  }

  if (action === 'ticket_reply') {
    const ticket = govTickets.get(String(body.ticketId || ''));
    if (!ticket) return res.status(404).json({ error: 'Request not found.' });
    const reply = cleanText(body.reply, 2000);
    if (!reply) return res.status(400).json({ error: 'Write a reply.' });
    Object.assign(ticket, { reply, status: body.close === false ? 'answered' : 'closed', repliedBy: user.username, updatedAt: Date.now() });
    return sendSaved(res, { ticket: publicTicket(ticket) });
  }

  if (action === 'publish_notice') {
    const title = cleanText(body.title, 120);
    const text = cleanText(body.body, 1500);
    const audience = ['all', 'governments', 'pioneers'].includes(body.audience) ? body.audience : null;
    if (!title || !text || !audience) return res.status(400).json({ error: 'Title, message and audience are required.' });
    const notice = { id: newGovId('nt_'), title, body: text, audience, createdBy: user.username, createdAt: Date.now() };
    govNotices.set(notice.id, notice);
    recordChange(actor, 'notice_published', 'notice', notice.id, null, notice);
    return sendSaved(res, { notice });
  }

  if (action === 'withdraw_notice') {
    const notice = govNotices.get(String(body.noticeId || ''));
    if (!notice) return res.status(404).json({ error: 'Notice not found.' });
    notice.withdrawn = true;
    recordChange(actor, 'notice_withdrawn', 'notice', notice.id, null, null);
    return sendSaved(res, { notice });
  }

  if (action === 'record_agreement') {
    /* Replaced by contract_send / contract_approve. Reachable only from the automated tests. */
    if (!testHooks.legacyAgreement) return res.status(410).json({ error: 'Send the agreement from the Admin portal and approve the signed scan.' });
    if (!needOrg()) return;
    const ref = cleanText(body.agreementRef, 80);
    const signedOn = cleanDate(body.signedOn);
    if (!ref || !signedOn) return res.status(400).json({ error: 'Agreement reference and signing date (2027-01-31) are required.' });

    const snapshot = captureMutationState();
    const before = plainCopy(org);
    const previous = org.agreement ? plainCopy(org.agreement) : null;
    if (previous) {
      org.agreementHistory = org.agreementHistory || [];
      org.agreementHistory.push(Object.assign(previous, { supersededAt: Date.now(), supersededBy: user.uid }));
    }
    org.agreement = {
      ref,
      signedOn,
      recordedBy: user.username,
      recordedByUid: user.uid,
      recordedAt: Date.now(),
      version: (previous && Number(previous.version) || 0) + 1,
      textReference: cleanText(body.agreementTextReference || ref, 200),
      textSha256: cleanText(body.agreementSha256, 64),
      organizationId: org.id,
      signatoryUid: cleanText(body.signatoryUid, 100),
      signatoryUsername: cleanText(body.signatoryUsername, 60),
      signatoryRole: cleanText(body.signatoryRole, 80),
      acceptedAt: body.acceptedAt ? cleanDate(body.acceptedAt) : null,
      evidenceReference: cleanText(body.evidenceReference, 200),
      verificationStatus: body.verificationStatus === 'verified' ? 'verified' : 'pending_verification',
      verifiedBy: body.verificationStatus === 'verified' ? cleanText(body.verifiedBy || user.username, 80) : null,
      verifiedAt: body.verificationStatus === 'verified' ? Date.now() : null,
      presented: true,
      status: body.verificationStatus === 'verified' ? 'verified' : 'pending_verification'
    };
    org.status = 'active';
    recordChange(actor, 'agreement_recorded', 'org', org.id, before, org);
    if (!(await persistMutationOr503(res, 'record_agreement'))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', agreement: null, error: 'The agreement could not be stored.' });
    }
    return res.status(200).json({ org });
  }

  if (action === 'suspend' || action === 'reactivate') {
    if (!needOrg()) return;
    if (action === 'reactivate' && !org.agreement) return res.status(409).json({ error: 'No agreement is recorded.' });
    const before = plainCopy(org);
    org.status = action === 'suspend' ? 'suspended' : 'active';
    org.statusReason = cleanText(body.reason, 200);
    syncGovCatalog();
    recordChange(actor, 'org_' + action, 'org', org.id, before, org);
    return sendSaved(res, { org });
  }

  /* The platform admin replaces the person who represents an organisation. The old record is kept. */
  if (action === 'replace_member') {
    if (!needOrg()) return;
    const oldName = cleanText(body.oldUsername, 60).replace(/^@/, '');
    const newName = cleanText(body.newUsername, 60).replace(/^@/, '');
    const reason = cleanText(body.reason, 200);
    if (!oldName || !newName || reason.length < 5) return res.status(400).json({ error: 'The current account, the new account and a reason (at least 5 characters) are required.' });
    const old = org.members.find(m => sameName(m.username, oldName));
    if (!old) return res.status(404).json({ error: 'The current account is not a member of this organisation.' });
    for (const other of govOrgs.values()) {
      if (other.members.some(m => sameName(m.username, newName))) return res.status(409).json({ error: 'The new account is already enrolled in an organisation.' });
    }
    const snapshot = captureMutationState();
    org.pastMembers = [...(org.pastMembers || []), { username: old.username, uid: old.uid || null, role: old.role, since: old.boundAt || old.addedAt || null, until: Date.now(), reason, replacedBy: newName, recordedBy: user.username }];
    org.members = org.members.map(m => m === old ? { username: newName, role: old.role, uid: null, addedAt: Date.now(), replaces: old.username } : m);
    if (org.orgAccount && sameName(org.orgAccount.username, old.username)) org.orgAccount = null;
    recordChange(actor, 'representative_replaced', 'org', org.id, { username: old.username }, { username: newName, reason });
    if (!(await persistMutationOr503(res, action))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', error: 'The change could not be stored.' });
    }
    return res.status(200).json({ org: govOrgs.get(org.id) });
  }

  /* An organisation that holds its own Pi account represents itself. The admin records it; Civic Legacy cannot read Pi verification. */
  if (action === 'set_org_account') {
    if (!needOrg()) return;
    const name = cleanText(body.username, 60).replace(/^@/, '');
    const note = cleanText(body.note, 200);
    if (!name) return res.status(400).json({ error: 'The organisation Pi username is required.' });
    for (const other of govOrgs.values()) {
      if (other.id !== org.id && other.members.some(m => sameName(m.username, name))) return res.status(409).json({ error: 'This account is already enrolled in another organisation.' });
    }
    const snapshot = captureMutationState();
    const existing = org.members.find(m => sameName(m.username, name));
    if (existing) existing.orgAccount = true; else org.members.push({ username: name, role: 'admin', uid: null, addedAt: Date.now(), orgAccount: true });
    org.orgAccount = { username: name, note, recordedBy: user.username, recordedAt: Date.now(), statement: 'Recorded by the platform admin. Civic Legacy cannot see Pi verification status.' };
    recordChange(actor, 'org_account_set', 'org', org.id, null, { username: name });
    if (!(await persistMutationOr503(res, action))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', error: 'The change could not be stored.' });
    }
    return res.status(200).json({ org: govOrgs.get(org.id) });
  }

  if (action === 'letter_decide') {
    if (!needOrg()) return;
    const letter = (org.letters || []).find(l => l.id === String(body.letterId || ''));
    if (!letter) return res.status(404).json({ error: 'Request not found.' });
    if (letter.status !== 'requested') return res.status(409).json({ error: 'This request was already decided.' });
    const approve = body.approve === true;
    const note = cleanText(body.reason, 200);
    if (!approve && note.length < 5) return res.status(400).json({ error: 'Give the reason for declining (at least 5 characters).' });
    const snapshot = captureMutationState();
    Object.assign(letter, { status: approve ? 'issued' : 'declined', decidedAt: Date.now(), decidedBy: user.username, note });
    if (approve) letter.no = 'CL-REC-' + utcDay(letter.decidedAt).replace(/-/g, '') + '-' + letter.id.slice(-5).toUpperCase();
    recordChange(actor, approve ? 'letter_issued' : 'letter_declined', 'org', org.id, null, { id: letter.id });
    if (!(await persistMutationOr503(res, action))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', error: 'The decision could not be stored.' });
    }
    return res.status(200).json({ letter: publicLetter(letter) });
  }

  /* A project is completed only after the funding really reached the government (a transfer with a txid). */
  if (action === 'complete_project') {
    const project = govProjects.get(String(body.projectId || ''));
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    const owner = govOrgs.get(project.orgId);
    if (project.completion) return res.status(409).json({ error: 'This project is already completed.' });
    if (project.status !== 'approved' || !owner) return res.status(409).json({ error: 'Only an approved project can be completed.' });
    const transfer = transferFor(project.id);
    if (!transfer || transfer.status !== 'paid') return res.status(409).json({ error: 'The funding must be paid to the government first (a transfer with a transaction ID).' });
    const reps = owner.members.filter(m => m.role === 'admin').map(m => ({ username: m.username, uid: m.uid || null, since: m.boundAt || m.addedAt || null }));
    const snapshot = captureMutationState();
    const at = Date.now();
    project.completion = {
      no: 'CL-COOP-' + utcDay(at).replace(/-/g, '') + '-' + project.id.slice(-5).toUpperCase(),
      at, by: user.username, note: cleanText(body.note, 300), representatives: reps,
      funded: transfer.amount || null, txid: transfer.txid || null
    };
    recordChange(actor, 'project_completed', 'project', project.id, null, { no: project.completion.no });
    if (!(await persistMutationOr503(res, action))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', error: 'The completion could not be stored.' });
    }
    return res.status(200).json({ project: govProjectView(project) });
  }

  if (action === 'add_member') {
    if (!needOrg()) return;
    const username = cleanText(body.username, 60).replace(/^@/, '');
    const role = body.role === 'admin' ? 'admin' : body.role === 'staff' ? 'staff' : null;
    if (!username || !role) return res.status(400).json({ error: 'A Pi username and a role (admin or staff) are required.' });
    if (org.members.some(member => sameName(member.username, username))) {
      return res.status(409).json({ error: 'This username is already a member.' });
    }
    const before = plainCopy(org);
    org.members.push({ username, role, uid: null, addedAt: Date.now() });
    recordChange(actor, 'member_added', 'org', org.id, before, org);
    return sendSaved(res, { org });
  }

  if (action === 'remove_member') {
    if (!needOrg()) return;
    const username = cleanText(body.username, 60).replace(/^@/, '');
    const before = plainCopy(org);
    const gone = org.members.find(member => sameName(member.username, username));
    if (gone) org.pastMembers = [...(org.pastMembers || []), { username: gone.username, uid: gone.uid || null, role: gone.role, since: gone.boundAt || gone.addedAt || null, until: Date.now(), reason: 'removed', recordedBy: user.username }];
    org.members = org.members.filter(member => !sameName(member.username, username));
    recordChange(actor, 'member_removed', 'org', org.id, before, org);
    return sendSaved(res, { org });
  }

  if (action === 'approve_project' || action === 'reject_project') {
    const project = govProjects.get(String(body.projectId || ''));
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    if (project.status !== 'submitted') return res.status(409).json({ error: 'Only a submitted project can be reviewed.' });
    const owner = govOrgs.get(project.orgId);
    if (action === 'approve_project' && (!owner || owner.status !== 'active')) {
      return res.status(409).json({ error: 'The organisation is not active.' });
    }
    const snapshot = captureMutationState();
    const before = govProjectView(project);
    if (action === 'approve_project' && project.currency) {
      /* The Pi target is fixed NOW from the current indicative rate, then frozen. */
      const fixed = termsFromBody({ currency: project.currency, targetLocal: project.targetLocal, minLocal: project.minLocal, maxLocal: project.maxLocal });
      if (fixed.error) return res.status(409).json({ error: fixed.error });
      Object.assign(project, fixed);
    }
    project.status = action === 'approve_project' ? 'approved' : 'rejected';
    project.rejectReason = action === 'reject_project' ? cleanText(body.reason, 300) : '';
    project.updatedAt = Date.now();
    recordChange(actor, action, 'project', project.id, before, govProjectView(project));
    if (!(await persistMutationOr503(res, action))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', project: null, error: 'The project decision could not be stored.' });
    }
    return res.status(200).json({ project: govProjectView(project) });
  }


  if (action === 'set_rate') {
    const currency = cleanCurrency(body.currency);
    const localPerPi = Number(body.localPerPi);
    const asOf = cleanDate(body.asOf);
    const source = RATE_SOURCES.includes(body.source) ? body.source : 'indicative';
    if (!currency || !Number.isFinite(localPerPi) || localPerPi <= 0 || localPerPi > 1e12 || !asOf) {
      return res.status(400).json({ error: 'Currency (e.g. RWF), a rate above 0 and a date (2027-01-31) are required.' });
    }
    const snapshot = captureMutationState();
    const before = plainCopy(govRates.get(currency) || null);
    const rate = { currency, localPerPi: r7(localPerPi), asOf, source, setBy: user.username, updatedAt: Date.now() };
    govRates.set(currency, rate);
    recordChange(actor, 'rate_set', 'rate', currency, before, rate);
    if (!(await persistMutationOr503(res, 'set_rate'))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', rate: null, error: 'The rate could not be stored.' });
    }
    return res.status(200).json({ rate });
  }

  if (action === 'approve_receiver' || action === 'reject_receiver') {
    if (!needOrg()) return;
    const receiver = org.receiver;
    if (!receiver || receiver.status !== 'pending') return res.status(409).json({ error: 'There is no receiving account waiting for review.' });
    if (action === 'approve_receiver' && sameName(receiver.submittedBy, user.username)) {
      return res.status(403).json({ error: 'The same administrator cannot submit and approve a receiving account.' });
    }
    const snapshot = captureMutationState();
    const before = plainCopy(receiver);
    if (action === 'approve_receiver') {
      if (org.status !== 'active') return res.status(409).json({ error: 'The organisation is not active (agreement not recorded, or suspended).' });
      if (!org.agreement || !org.agreement.acceptedUid) return res.status(409).json({ error: 'The government admin has not accepted the agreement yet.' });
      if (isOrgMember(org, user)) return res.status(403).json({ error: SELF_APPROVAL_ERROR });
      const uid = findUidByUsername(receiver.username);
      if (!uid) return res.status(409).json({ error: 'This Pioneer has not signed in to the app yet. Ask them to sign in once, then approve.' });
      receiver.uid = uid;
      receiver.status = 'approved';
    } else {
      receiver.status = 'rejected';
      receiver.note = cleanText(body.reason, 300);
    }
    receiver.reviewedBy = user.username;
    receiver.reviewedAt = Date.now();
    recordChange(actor, action, 'org', org.id, before, receiver);
    if (!(await persistMutationOr503(res, action))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', receiver: null, error: 'The receiving-account decision could not be stored.' });
    }
    return res.status(200).json({ receiver: publicReceiver(org) });
  }

  if (action === 'approve_transfer' || action === 'reject_transfer') {
    const transfer = govTransfers.get(String(body.transferId || ''));
    if (!transfer) return res.status(404).json({ error: 'Transfer not found.' });
    if (action === 'approve_transfer' && sameName(transfer.requestedBy, user.username)) {
      return res.status(403).json({ error: 'The transfer requester cannot approve their own operation.' });
    }

    if (action === 'reject_transfer') {
      if (transfer.status !== 'requested') return res.status(409).json({ error: 'Only a requested transfer can be rejected.' });
      const before = transferView(transfer);
      transfer.status = 'rejected';
      transfer.reason = cleanText(body.reason, 300);
      transfer.updatedAt = Date.now();
      recordChange(actor, action, 'project', transfer.projectId, before, transferView(transfer));
      return sendSaved(res, { transfer: transferView(transfer) });
    }

    if (transfer.status !== 'requested' && transfer.status !== 'failed') {
      return res.status(409).json({ error: 'Only a requested or failed transfer can be approved. A transfer under review must be checked in the app wallet first.' });
    }
    if (!TRANSFERS_ENABLED) return res.status(403).json({ error: 'Transfers to governments are switched off on Mainnet (MAINNET_TRANSFERS_ENABLED).' });
    if (!payoutsEnabled()) return res.status(503).json({ error: 'Outgoing wallet is not ready: set PI_API_KEY and PI_WALLET_SEED on the server and install the Stellar package.' });

    const owner = govOrgs.get(transfer.orgId);
    const project = govProjects.get(transfer.projectId);
    const entry = projectCatalog.get(transfer.projectId);
    if (!owner || owner.status !== 'active' || !project || project.status !== 'approved') return res.status(409).json({ error: 'The organisation or project is no longer active.' });
    if (!owner.receiver || owner.receiver.status !== 'approved' || !owner.receiver.uid) return res.status(409).json({ error: 'The receiving account is not approved.' });
    if (!entry || !(entry.raised >= entry.target - 1e-9) || Math.abs(entry.raised - transfer.amount) > 1e-6) {
      return res.status(409).json({ error: 'The funded amount does not match the transfer. Check the project funding first.' });
    }

    if (isOrgMember(owner, user)) return res.status(403).json({ error: SELF_APPROVAL_ERROR });

    const snapshot = captureMutationState();
    const before = transferView(transfer);
    transfer.status = 'sending';
    transfer.approvedBy = user.username;
    transfer.error = null;
    transfer.updatedAt = Date.now();
    transfer.savedFirst = true;

    /* Stored as "sending" BEFORE any money can move. */
    if (!(await persistNow())) {
      transfer.status = before.status;
      transfer.approvedBy = null;
      return res.status(503).json({ code: 'RECORD_NOT_SAVED', error: 'The approval could not be saved, so nothing was sent.' });
    }

    if (!(await persistMutationOr503(res, 'approve_transfer_intent'))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', transfer: null, error: 'The transfer approval could not be stored. No payout was sent.' });
    }

    try {
      const { record, done } = requestPayout({
        uid: owner.receiver.uid, username: owner.receiver.username, amount: transfer.amount, kind: 'gov-transfer',
        memo: ('Civic Legacy funding: ' + project.title).slice(0, 100), relatedPaymentId: transfer.id, requestedBy: user.username
      });
      transfer.payoutId = record.id;
      await done;
      transfer.updatedAt = Date.now();
      if (record.status === 'completed' && record.txid) {
        transfer.status = 'paid';
        transfer.txid = record.txid;
      } else if (record.status === 'failed') {
        transfer.status = 'failed';
        transfer.error = record.error || 'The payment failed.';
      } else {
        transfer.status = 'needs_review';
        transfer.error = record.error || 'The payment must be checked in the app wallet.';
      }
    } catch (error) {
      transfer.status = 'failed';
      transfer.error = String(error.message || 'Transfer failed.').slice(0, 240);
      transfer.updatedAt = Date.now();
    }

    recordChange(actor, action, 'project', transfer.projectId, before, transferView(transfer));
    if (!(await persistNow())) {
      return res.status(503).json({
        code: 'RECORD_NOT_SAVED',
        error: 'The result could not be saved. Check the app wallet before doing anything else.',
        transfer: transferView(transfer)
      });
    }
    return res.status(transfer.status === 'paid' ? 200 : 502).json({ transfer: transferView(transfer) });
  }

  if (action === 'confirm_return' || action === 'reject_return' || action === 'distribute_return') {
    const ret = govReturns.get(String(body.returnId || ''));
    if (!ret) return res.status(404).json({ error: 'Return not found.' });
    const before = returnView(ret, false);

    if (action === 'reject_return') {
      if (ret.status !== 'declared') return res.status(409).json({ error: 'Only a declared return can be rejected.' });
      ret.status = 'rejected'; ret.updatedAt = Date.now();
      recordChange(actor, action, 'project', ret.projectId, before, returnView(ret, false));
      return sendSaved(res, { return: returnView(ret, false) });
    }

    if (action === 'confirm_return') {
      if (ret.status !== 'declared') return res.status(409).json({ error: 'Only a declared return can be confirmed.' });
      ret.status = 'confirmed'; ret.confirmedBy = user.username; ret.updatedAt = Date.now();
      recordChange(actor, action, 'project', ret.projectId, before, returnView(ret, false));
      return sendSaved(res, { return: returnView(ret, false) });
    }

    /* distribute_return */
    if (!['confirmed', 'partial'].includes(ret.status)) return res.status(409).json({ error: 'Only a confirmed return (or one with unsent shares) can be shared.' });
    if (!RETURNS_ENABLED) return res.status(403).json({ error: 'Sharing returns is switched off on Mainnet (MAINNET_RETURNS_ENABLED).' });
    if (!payoutsEnabled()) return res.status(503).json({ error: 'Outgoing wallet is not ready: set PI_API_KEY and PI_WALLET_SEED on the server and install the Stellar package.' });
    if (ret.status === 'distributing') return res.status(409).json({ error: 'Already being shared.' });
    await distributeReturn(ret, user.username);
    recordChange(actor, action, 'project', ret.projectId, before, returnView(ret, false));
    return res.status(200).json({ return: returnView(ret, true) });
  }

  if (action === 'open_funding' || action === 'close_funding') {
    const project = govProjects.get(String(body.projectId || ''));
    if (!project) return res.status(404).json({ error: 'Project not found.' });
    const owner = govOrgs.get(project.orgId);
    if (action === 'open_funding' && (project.status !== 'approved' || !owner || owner.status !== 'active')) {
      return res.status(409).json({ error: 'Only an approved project of an active organisation can open funding.' });
    }
    const snapshot = captureMutationState();
    const before = govProjectView(project);
    before.funding = project.funding || 'closed';
    project.funding = action === 'open_funding' ? 'open' : 'closed';
    project.updatedAt = Date.now();
    syncGovCatalog();
    const after = govProjectView(project);
    after.funding = project.funding;
    recordChange(actor, action, 'project', project.id, before, after);
    if (!(await persistMutationOr503(res, action))) {
      restoreMutationState(snapshot);
      return res.status(503).json({ code: 'STORAGE_UNAVAILABLE', project: null, error: 'The funding state could not be stored.' });
    }
    return res.status(200).json({ project: govProjectView(project), funding: fundingInfo(project) });
  }

  if (action === 'verify_spending') {
    const project = govProjects.get(String(body.projectId || ''));
    const row = project && project.spending.find(item => item.id === body.spendingId);
    if (!row) return res.status(404).json({ error: 'Spending row not found.' });
    if (row.verification) return res.status(409).json({ error: 'This spending row has already been verified and is immutable.' });
    const by = cleanText(body.by, 80);
    if (!by) return res.status(400).json({ error: 'Name the person or organisation that really checked this row.' });
    const before = plainCopy(row);
    row.verification = { by, org: cleanText(body.org, 80), note: cleanText(body.note, 200), date: utcDay(), recordedBy: user.username };
    const entry = recordChange(actor, 'spending_verified', 'spending', row.id, before, row);
    entry.projectId = project.id;
    return sendSaved(res, { project: govProjectView(project) });
  }

  return res.status(400).json({ error: 'Unknown action.' });
});

/* Verified contributions for one project, taken from completed payment records. */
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

/* A record is only reported as saved when the database holds it. */
function civicWritable(res) {
  if (!paymentsStorageReady()) {
    res.status(503).json({
      saved: false,
      error: 'The secure database is not ready. Nothing was saved. Please try again later.'
    });
    return false;
  }
  return true;
}

/* Family records are a Testnet research demo: the website hides them on Mainnet. */
function heirStorageEnabled() {
  return NETWORK === 'testnet' && Boolean(HEIR_ENCRYPTION_KEY);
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

  logActivity('vote', user.uid, user.username, ballotId);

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
    return res.status(409).json({ saved: false, closed: true, error: 'This project is not open for funding; its broadcast is not active.' });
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
  if (heir.qual.length > 120) return { error: 'Skills / qualification is too long (up to 120 characters).' };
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
  PUBLIC FILES: an exact whitelist. Nothing else in this folder (server.js, package.json,
  Dockerfile, test/, testlib/, notes, ...) is ever served. Add another public file only by
  name through PUBLIC_EXTRA_FILES (comma separated, plain file names such as "robots.txt").
  validation-key.txt is the Pi Developer Portal domain-verification file.
*/
const PUBLIC_DIR = process.env.PUBLIC_DIR
  ? path.resolve(process.env.PUBLIC_DIR)
  : __dirname;

const PUBLIC_FILES = new Map([
  ['/', 'index.html'],
  ['/index.html', 'index.html'],
  ['/privacy.html', 'privacy.html'],
  ['/documents.js', 'documents.js'],
  ['/validation-key.txt', 'validation-key.txt']
]);

String(process.env.PUBLIC_EXTRA_FILES || '')
  .split(',')
  .map(name => name.trim())
  .filter(name => /^[A-Za-z0-9][A-Za-z0-9._-]{0,80}$/.test(name))
  .forEach(name => PUBLIC_FILES.set('/' + name, name));

app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({
      error:
        'API endpoint not found.'
    });
  }

  const file = PUBLIC_FILES.get(req.path);

  if (!file) {
    return res.status(404).json({ error: 'Not found.' });
  }

  return res.sendFile(
    path.join(PUBLIC_DIR, file),
    { dotfiles: 'deny' },
    error => {
      if (error && !res.headersSent) {
        res.status(404).json({ error: 'Not found.' });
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
const dbSaved = { payment: new Map(), payout: new Map(), user: new Map(), gov: new Map(), govproject: new Map(), change: new Map(), transfer: new Map(), rate: new Map(), ret: new Map(), ticket: new Map(), notice: new Map() };

function databaseStatus() {
  return {
    configured: dbState.configured,
    connected: dbState.connected,
    loaded: dbState.loaded,
    lastSavedAt: dbState.lastSavedAt,
    error: dbState.error
  };
}

/* Payments are accepted only while the PostgreSQL store is loaded and healthy (fail closed). */
function paymentsStorageReady() {
  return dbState.loaded === true && dbState.error === null;
}

function storageUnavailable(res, action) {
  return res.status(503).json({
    [action]: false,
    code: 'STORAGE_UNAVAILABLE',
    error:
      'Payments are temporarily unavailable because the secure database is not ready. ' +
      'Nothing was charged. Please try again later.'
  });
}

/* Waits for a running save, then saves again. true only if everything is written. */
async function persistNow() {
  if (!dbState.loaded) return false;

  for (let i = 0; i < 20 && dbFlushing; i++) {
    await new Promise(resolve => setTimeout(resolve, 100));
  }

  return dbFlush();
}

async function persistMutationOr503(res, action) {
  if (!(await persistNow())) {
    return false;
  }
  return true;
}

function captureMutationState() {
  const maps = [govOrgs, govProjects, govTransfers, govRates, govReturns, changeLog, govTickets, govNotices];
  return {
    maps: maps.map(map => Array.from(map.entries()).map(([id, value]) => [id, plainCopy(value)])),
    changeSeq,
    activityLength: activityLog.length,
    activityPendingLength: activityPending.length
  };
}

function restoreMutationState(snapshot) {
  const maps = [govOrgs, govProjects, govTransfers, govRates, govReturns, changeLog, govTickets, govNotices];
  snapshot.maps.forEach((entries, index) => {
    maps[index].clear();
    entries.forEach(([id, value]) => maps[index].set(id, value));
  });
  changeSeq = snapshot.changeSeq;
  activityLog.splice(snapshot.activityLength);
  activityPending.splice(snapshot.activityPendingLength);
}

/*
  Rebuilds project.raised and status from the stored COMPLETED, NON-pilot payments.
  Pilot (refunded) payments never count. Safe to call more than once: it always
  recomputes baseline + stored payments and never adds twice.
*/
function restoreProjectTotals() {
  const sums = new Map();

  for (const record of paymentRecords.values()) {
    if (!record || record.status !== 'completed' || record.pilot) continue;

    const amount = Number(record.amount);
    if (!Number.isFinite(amount) || amount <= 0) continue;

    if (!projectCatalog.has(record.projectId)) {
      console.warn('[RESTORE] payment for an unknown project ignored:', record.projectId);
      continue;
    }

    sums.set(record.projectId, r7((sums.get(record.projectId) || 0) + amount));
  }

  for (const project of projectCatalog.values()) {
    const base = Number.isFinite(project.baseRaised) ? project.baseRaised : 0;
    const restored = r7(Math.min(project.target, base + (sums.get(project.id) || 0)));

    project.raised = restored;

    if (restored >= project.target - 1e-9) project.status = 'OPERATIONAL';
  }

  console.log('[RESTORE] project totals rebuilt from', sums.size, 'project(s) with stored payments');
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

    /* Scanned signed agreements. */
    await dbPool.query(
      'CREATE TABLE IF NOT EXISTS picivic_files (' +
      'network text NOT NULL, id text NOT NULL, org_id text NOT NULL, ' +
      'data jsonb NOT NULL, at bigint NOT NULL, PRIMARY KEY (network, id))'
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

    if (row.kind === 'payment') paymentRecords.set(row.id, data);
    else if (row.kind === 'payout') {
      if (data.status === 'sending' || data.status === 'queued') {
        data.status = 'needs_review';
        data.error =
          'The server restarted while this payout was in progress. ' +
          'Check the app wallet before retrying.';
      }
      payoutRecords.set(row.id, data);
    } else if (row.kind === 'user') knownUsers.set(row.id, data);
    else if (row.kind === 'gov') govOrgs.set(row.id, data);
    else if (row.kind === 'govproject') govProjects.set(row.id, data);
    else if (row.kind === 'rate') govRates.set(row.id, data);
    else if (row.kind === 'ret') {
      if (data.status === 'distributing') data.status = 'needs_review';
      (data.shares || []).forEach(sh => { if (sh.status === 'sending') sh.status = 'failed'; });
      govReturns.set(row.id, data);
    }
    else if (row.kind === 'ticket') govTickets.set(row.id, data);
    else if (row.kind === 'notice') govNotices.set(row.id, data);
    else if (row.kind === 'transfer') {
      govTransfers.set(row.id, data);
    }
    else if (row.kind === 'change') {
      changeLog.set(row.id, data);
      if (Number(data.seq) > changeSeq) changeSeq = Number(data.seq);
    }
    else continue;

    if (dbSaved[row.kind]) {
      dbSaved[row.kind].set(row.id, JSON.stringify(data));
    }
  }

  for (const transfer of govTransfers.values()) {
    if (transfer.status !== 'sending') continue;
    const payout = Array.from(payoutRecords.values())
      .find(item => item.kind === 'gov-transfer' && item.relatedPaymentId === transfer.id);
    if (payout && payout.status === 'completed' && payout.txid) {
      transfer.status = 'paid';
      transfer.txid = payout.txid;
      transfer.payoutId = payout.id;
      transfer.error = null;
    } else if (payout) {
      if (payout.status === 'failed') {
        transfer.status = 'failed';
        transfer.error = payout.error || 'The payout failed.';
      } else {
        transfer.status = 'needs_review';
        transfer.error = 'The payout outcome is uncertain after restart.';
      }
    } else if (transfer.savedFirst) {
      transfer.status = 'failed';
      transfer.error = 'The server restarted before the payout completed. A safe retry is available.';
    } else {
      transfer.status = 'needs_review';
      transfer.error = 'The server restarted before the payout outcome was known.';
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

  reconcileTransfers();

  await civicLoad();

  console.log(
    `[DB] loaded ${paymentRecords.size} payments, ${payoutRecords.size} payouts, ` +
    `${knownUsers.size} Pioneers, ${activityLog.length} activity entries`
  );
}

async function dbFlush() {
  if (!dbPool || !dbState.connected || !dbState.loaded || dbFlushing) return false;
  dbFlushing = true;

  try {
    const groups = [
      ['payment', paymentRecords],
      ['payout', payoutRecords],
      ['user', knownUsers],
      ['gov', govOrgs],
      ['govproject', govProjects],
      ['change', changeLog],
      ['transfer', govTransfers],
      ['rate', govRates],
      ['ret', govReturns],
      ['ticket', govTickets],
      ['notice', govNotices]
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
    return true;
  } catch (error) {
    dbState.error = dbShortError(error);
    console.error('[DB] save failed:', dbState.error);
    return false;
  } finally {
    dbFlushing = false;
  }
}

async function startPersistence() {
  if (!DATABASE_URL || dbStarting || dbState.loaded) return dbState.loaded;
  dbStarting = true;

  try {
    if (await dbInit()) {
      try {
        await dbLoad();
        syncGovCatalog();
        restoreProjectTotals();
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

    if (!paymentsStorageReady()) {
      console.error(
        '[SAFETY] PostgreSQL is not ready (set DATABASE_URL). Payments are DISABLED until it is; ' +
        'everything else keeps working.'
      );
    }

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
  govTransfers,
  govRates,
  govReturns,
  testHooks,
  knownUsers,
  activityLog,
  requestPayout,
  finishPayment,
  syncGovCatalog,
  govOrgs,
  govProjects,
  govTickets,
  govNotices,
  changeLog,
  restoreProjectTotals,
  paymentsStorageReady,
  persistNow,
  startPersistence,
  dbFlush,
  dbState
};
