const { chromium } = require("playwright");
const fs = require("fs");
const html = fs.readFileSync(process.env.INDEX_FILE, "utf8");
const PIUA = "Mozilla/5.0 (Linux; Android 13) PiBrowser/1.0 Chrome/120 Mobile";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const sdk = `window.Pi={init(){},authenticate:async()=>({accessToken:"tok",user:{uid:"u1",username:"alice"}}),createPayment(){}};`;
const TEST = { host: "apppiciviclegacy1588.pinet.com", back: "picivic-testnet-backend.onrender.com", network: "testnet" };
const MAIN = { host: "apppiciviclegacy0989.pinet.com", back: "dusengimana-github-io.onrender.com", network: "mainnet" };
const ORG = { id: "go_1", name: "Ministry of Water", country: "Rwanda", status: "active", agreement: { ref: "AGR-1", signedOn: "2027-01-31" } };
const mkProj = (id, state, extra) => Object.assign({ id, orgId: "go_1", title: "Well " + id, sector: "Water", description: "d", target: 1000, minStake: 10, maxCap: 250, status: "approved", milestones: [], spending: [], history: [],
  funding: { state, raised: 20, target: 1000, acceptingNow: state === "open" }, org: { name: "Ministry of Water", country: "Rwanda", agreementSignedOn: "2027-01-31", checkedBy: "Civic Legacy, from a signed agreement. Not verified by Pi Network." } }, extra || {});
async function mk(env, cfg, init) {
  const browser = cfg.browser;
  const ctx = await browser.newContext({ userAgent: PIUA, viewport: { width: 390, height: 800 } }); const page = await ctx.newPage();
  if (init) await page.addInitScript(init);
  const errs = []; page.on("pageerror", e => errs.push(e.message)); const reqs = [];
  await page.route("**/*", async r => {
    const u = new URL(r.request().url()); const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (u.hostname === "sdk.minepi.com") return r.fulfill({ contentType: "application/javascript", body: sdk });
    if (u.hostname === env.back) {
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      const j = (b, st = 200) => r.fulfill({ status: st, contentType: "application/json", headers: cors, body: JSON.stringify(b) });
      if (r.request().method() === "POST") reqs.push({ path: u.pathname, body: JSON.parse(r.request().postData() || "{}") });
      if (u.pathname === "/api/verify") return j({ verified: true, uid: "u1", username: "alice" });
      if (u.pathname === "/api/config") return j(Object.assign({ contributionsEnabled: true, paymentsStorageReady: true }, cfg.config || {}));
      if (u.pathname === "/api/tracker") return j({ network: env.network, asOf: "2027-01-02", projects: cfg.tracker || [] });
      if (u.pathname === "/api/gov/me") return j(cfg.me || { member: false });
      if (u.pathname.startsWith("/api/gov/")) return j({ ok: true });
      if (u.pathname === "/api/admin/status") return j(cfg.adminStatus || { admin: false });
      if (u.pathname === "/api/admin/gov") { const b = JSON.parse(r.request().postData() || "{}"); return b.action === "list" ? j(cfg.adminList || {}) : j({ ok: true }); }
      return j({}, 404);
    }
    if (u.pathname.endsWith("documents.js")) return r.fulfill({ contentType: "application/javascript", body: "window.PICIVIC_DOCS=[];" });
    if (u.pathname.endsWith("privacy.html")) return r.fulfill({ body: "x" });
    if (u.hostname === env.host) return r.fulfill({ contentType: "text/html", body: html });
    return r.abort();
  });
  await page.goto("https://" + env.host + "/"); await page.waitForTimeout(800);
  return { page, errs, reqs };
}

const tab = async (p, n) => { await p.click('.tab[data-tab="t' + n + '"]'); await p.waitForTimeout(250); };
const FULL = (extra) => mkProj("gp_1", "full", Object.assign({ funding: { state: "full", raised: 1000, target: 1000 } }, extra || {}));
const RATES = [{ currency: "RWF", localPerPi: 2500, asOf: "2027-01-01", source: "indicative" }];
const ME = (role, receiver, transfer, enabled) => ({ member: true, role, active: true, rates: RATES, transfersEnabled: enabled !== false, org: Object.assign({}, ORG, { receiver: receiver || null }), projects: [Object.assign(FULL(), { transfer: transfer || null })] });
(async () => {
  const browser = await chromium.launch();
  const go = async (cfg, signin = true) => { const t = await mk(TEST, Object.assign({ browser }, cfg)); if (signin) { await t.page.click("#authBtn"); await t.page.waitForTimeout(1000); } await t.page.selectOption("#portalSel", "gov"); await t.page.waitForTimeout(300); return t; };
  // 1 project form in national currency
  let t = await go({ me: ME("staff", null) });
  await tab(t.page, 8);
  ok(/1 Pi = 2500 RWF/.test(await t.page.textContent("#govRoot")) && /not an official price/i.test(await t.page.textContent("#govRoot")), "A1 the form shows the indicative rate and says it is not official");
  await t.page.locator('#govRoot [data-f="title"]').first().fill("Well"); await t.page.locator('#govRoot [data-f="currency"]').first().fill("RWF");
  await t.page.locator('#govRoot [data-f="targetLocal"]').first().fill("250000"); await t.page.locator('#govRoot [data-f="minLocal"]').first().fill("25000"); await t.page.locator('#govRoot [data-f="maxLocal"]').first().fill("62500");
  await t.page.locator("#govRoot [data-action='govSaveProject']").first().click(); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.path === "/api/gov/project" && r.body.currency === "RWF" && r.body.targetLocal === "250000" && r.body.minLocal === "25000" && r.body.maxLocal === "62500"), "A2 national-currency amounts are sent");
  // 2 wallet tab
  await tab(t.page, 11);
  ok(/Only a government admin can submit the receiving Pi account/.test(await t.page.textContent("#govRoot11")) && !(await t.page.$("[data-action='govSubmitReceiver']")), "B1 staff cannot submit the receiving account");
  t = await go({ me: ME("admin", null) }); await tab(t.page, 11);
  ok(/Not submitted/.test(await t.page.textContent("#govRoot11")), "B2 status: not submitted");
  await t.page.locator('#govRoot11 [data-f="username"]').fill("@rep1"); await t.page.click("[data-action='govSubmitReceiver']"); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.path === "/api/gov/receiver" && r.body.username === "@rep1"), "B3 receiving account is submitted by a government admin");
  ok(!/uid/i.test(await t.page.textContent("#govRoot11")), "B4 no uid shown");
  // 3 transfers: staff
  t = await go({ me: ME("staff", { username: "rep1", status: "approved" }) }); await tab(t.page, 10);
  await t.page.click("[data-action='govRequestTransfer'][data-id='gp_1']"); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.path === "/api/gov/transfer" && r.body.projectId === "gp_1"), "C1 staff can REQUEST a transfer (nothing is sent by this)");
  ok(!(await t.page.$("[data-action='govApproveTransfer']")), "C2 staff has no approve button");
  t = await go({ me: ME("staff", { username: "rep1", status: "pending" }) }); await tab(t.page, 10);
  ok(!(await t.page.$("[data-action='govRequestTransfer']")) && /receiving Pi account must be approved first/i.test(await t.page.textContent("#govRoot10")), "C3 no request while the receiving account is not approved");
  t = await go({ me: ME("staff", { username: "rep1", status: "approved" }, { id: "gt_1", status: "paid", txid: "TX123", amount: 1000 }) }); await tab(t.page, 10);
  ok(/Paid, transaction TX123/.test(await t.page.textContent("#govRoot10")), "C4 paid transfer shows its transaction id");
  t = await go({ me: ME("staff", { username: "rep1", status: "approved" }, null, false) }); await tab(t.page, 10);
  ok(/switched off on Mainnet/.test(await t.page.textContent("#govRoot10")), "C5 the Mainnet switch state is shown");
  // 4 platform admin
  const adm = { orgs: [Object.assign({}, ORG, { members: [], receiver: { username: "rep1", status: "pending", uid: "u9" } })], projects: [Object.assign(FULL(), { orgId: "go_1" })], changes: [], rates: RATES, transfersEnabled: true,
    transfers: [{ id: "gt_9", projectId: "gp_1", orgId: "go_1", amount: 1000, status: "requested", txid: null }] };
  t = await go({ me: { member: false }, adminStatus: { admin: true }, adminList: adm });
  await tab(t.page, 11);
  await t.page.click("[data-action='govApproveReceiver'][data-oid='go_1']"); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.body.action === "approve_receiver" && r.body.orgId === "go_1"), "D1 platform admin approves the receiving account");
  await tab(t.page, 10);
  await t.page.click("[data-action='govApproveTransfer'][data-id='gt_9']"); await t.page.waitForTimeout(300);
  ok(!t.reqs.some(r => r.body.action === "approve_transfer"), "D2 approving a transfer asks for a confirmation first (nothing sent yet)");
  await t.page.click("#cfOk"); await t.page.waitForTimeout(400);
  ok(t.reqs.some(r => r.body.action === "approve_transfer" && r.body.transferId === "gt_9"), "D3 after confirmation approve_transfer is sent");
  await t.page.click("[data-action='govRejectTransfer'][data-id='gt_9']"); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.body.action === "reject_transfer" && r.body.transferId === "gt_9"), "D4 reject_transfer is sent");
  await tab(t.page, 12);
  const f = t.page.locator("#govRoot12 [data-form]").first();
  await t.page.locator('#govRoot12 [data-f="currency"]').fill("RWF"); await t.page.locator('#govRoot12 [data-f="localPerPi"]').fill("2600"); await t.page.locator('#govRoot12 [data-f="asOf"]').fill("2027-02-01");
  await t.page.click("[data-action='govSetRate']"); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.body.action === "set_rate" && r.body.currency === "RWF" && r.body.localPerPi === "2600" && r.body.asOf === "2027-02-01" && r.body.source === "indicative"), "D5 the indicative rate is saved with a date and source");
  // 5 public tracker: national currency and settlement
  t = await mk(TEST, { browser, tracker: [mkProj("gp_1", "full", { currency: "RWF", targetLocal: 2500000, target: 1000, rate: { localPerPi: 2500, asOf: "2027-01-01", source: "indicative" }, settlement: { state: "paid", amount: 1000, txid: "TXPAID" }, funding: { state: "full", raised: 1000, target: 1000 } })] });
  const tt = await t.page.textContent("#trkRoot");
  ok(/2,500,000 RWF ≈ 1000 Test-Pi/.test(tt) && /1 Test-Pi = 2500 RWF on 2027-01-01/.test(tt) && /not an official price/.test(tt), "E1 tracker shows the national-currency target, the rate, its date and 'not official'");
  ok(/Transfer to the government: Paid, transaction TXPAID/.test(tt), "E2 tracker shows the settlement state and txid");
  await t.page.selectOption("#langSel", "rw"); await t.page.waitForTimeout(200);
  ok(/Kohereza kuri Leta: Byishyuwe, transaction TXPAID/.test(await t.page.textContent("#trkRoot")), "E3 settlement text follows the language");
  ok(t.errs.length === 0, "E4 no page errors " + t.errs.join("|"));
  console.log(fails ? "FAILURES: " + fails : "ALL PASS"); await browser.close(); process.exit(fails ? 1 : 0);
})();
