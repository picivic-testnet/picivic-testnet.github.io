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
const PAID = { id: "gt_1", status: "paid", txid: "TX1", amount: 1000 };
const RET = { id: "gr_1", projectId: "gp_1", amount: 30, period: "2028", report: "Water fees collected, net of costs.", status: "declared", shareCount: 0, sentCount: 0, pendingCount: 0 };
const ME = (role, returns, enabled) => ({ member: true, role, active: true, rates: [], transfersEnabled: true, returnsEnabled: enabled !== false, org: Object.assign({}, ORG, { receiver: { username: "rep1", status: "approved" } }), projects: [Object.assign(mkProj("gp_1", "full", { funding: { state: "full", raised: 1000, target: 1000 } }), { transfer: PAID, returns: returns || [] })] });
(async () => {
  const browser = await chromium.launch();
  const go = async (cfg) => { const t = await mk(TEST, Object.assign({ browser }, cfg)); await t.page.click("#authBtn"); await t.page.waitForTimeout(1000); await t.page.selectOption("#portalSel", "gov"); await t.page.waitForTimeout(300); await tab(t.page, 10); return t; };
  let t = await go({ me: ME("admin") });
  ok(/may be zero and are not promised or guaranteed/.test(await t.page.textContent("#govRoot10")), "A1 the 'may be zero, not promised' notice is shown");
  await t.page.locator('#govRoot10 [data-f="amount"]').fill("0"); await t.page.locator('#govRoot10 [data-f="period"]').fill("2027");
  await t.page.locator('#govRoot10 [data-f="report"]').fill("No surplus this year."); await t.page.click("[data-action='govReportReturn'][data-id='gp_1']"); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.path === "/api/gov/return" && r.body.projectId === "gp_1" && r.body.amount === "0" && r.body.report === "No surplus this year."), "A2 a government admin can report a return of 0 with a report");
  t = await go({ me: ME("staff") });
  ok(!(await t.page.$("[data-action='govReportReturn']")), "A3 staff has no return form");
  t = await go({ me: { member: false }, adminStatus: { admin: true }, adminList: { orgs: [ORG], projects: [Object.assign(mkProj("gp_1", "full"), { orgId: "go_1" })], changes: [], rates: [], transfers: [], returnsEnabled: true, transfersEnabled: true, returns: [RET, Object.assign({}, RET, { id: "gr_2", status: "confirmed" }), Object.assign({}, RET, { id: "gr_3", status: "partial", shareCount: 3, sentCount: 2, pendingCount: 1 })] } });
  await t.page.click("[data-action='govConfirmReturn'][data-id='gr_1']"); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.body.action === "confirm_return" && r.body.returnId === "gr_1"), "B1 platform admin confirms a declared return");
  await t.page.click("[data-action='govRejectReturn'][data-id='gr_1']"); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.body.action === "reject_return" && r.body.returnId === "gr_1"), "B2 platform admin can reject");
  ok(!(await t.page.$("[data-action='govShareReturn'][data-id='gr_1']")) && !!(await t.page.$("[data-action='govShareReturn'][data-id='gr_2']")) && !!(await t.page.$("[data-action='govShareReturn'][data-id='gr_3']")), "B3 sharing is offered only for confirmed or partly shared returns");
  await t.page.click("[data-action='govShareReturn'][data-id='gr_2']"); await t.page.waitForTimeout(300);
  ok(!t.reqs.some(r => r.body.action === "distribute_return"), "B4 sharing asks for confirmation first");
  await t.page.click("#cfOk"); await t.page.waitForTimeout(400);
  ok(t.reqs.some(r => r.body.action === "distribute_return" && r.body.returnId === "gr_2"), "B5 after confirmation distribute_return is sent");
  ok(/2 of 3 shares sent, 1 pending/.test(await t.page.textContent("#govRoot10")), "B6 unreached Pioneers are shown as pending");
  t = await go({ me: { member: false }, adminStatus: { admin: true }, adminList: { orgs: [ORG], projects: [], changes: [], rates: [], transfers: [], returnsEnabled: false, transfersEnabled: true, returns: [] } });
  ok(/Sharing returns is switched off on Mainnet/.test(await t.page.textContent("#govRoot10")), "B7 the Mainnet switch state is shown");
  t = await mk(TEST, { browser, tracker: [mkProj("gp_1", "full", { funding: { state: "full", raised: 1000, target: 1000 }, returns: [{ id: "gr_0", amount: 0, period: "2027", report: "No surplus this year.", status: "zero", shareCount: 0, sentCount: 0, pendingCount: 0 }, { id: "gr_1", amount: 30, period: "2028", report: "Fees collected.", status: "partial", shareCount: 3, sentCount: 2, pendingCount: 1 }] })] });
  const tt = await t.page.textContent("#trkRoot");
  ok(/Reported returns/.test(tt) && /0 Test-Pi • 2027 • Reported: no return/.test(tt) && /No surplus this year/.test(tt) && /not promised or guaranteed/.test(tt), "C1 tracker shows a zero return honestly, with its report and the disclaimer");
  ok(/2 of 3 shares sent, 1 pending/.test(tt) && /Partly shared/.test(tt), "C2 tracker shows partial sharing");
  await t.page.selectOption("#langSel", "rw"); await t.page.waitForTimeout(200);
  ok(/Inyungu zatangajwe/.test(await t.page.textContent("#trkRoot")), "C3 follows the language");
  ok(t.errs.length === 0, "C4 no page errors " + t.errs.join("|"));
  console.log(fails ? "FAILURES: " + fails : "ALL PASS"); await browser.close(); process.exit(fails ? 1 : 0);
})();
