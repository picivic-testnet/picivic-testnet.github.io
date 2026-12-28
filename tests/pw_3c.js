const { chromium } = require("playwright");
const fs = require("fs");
const html = fs.readFileSync(process.env.INDEX_FILE, "utf8");
const PIUA = "Mozilla/5.0 (Linux; Android 13) PiBrowser/1.0 Chrome/120 Mobile";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const sdk = `window.Pi={init(){},authenticate:async()=>({accessToken:"tok",user:{uid:"u1",username:"alice"}}),createPayment(){}};`;
const TEST = { host: "appciviclegacy1588.pinet.com", back: "picivic-testnet-backend.onrender.com", network: "testnet" };
const MAIN = { host: "appciviclegacy0989.pinet.com", back: "dusengimana-github-io.onrender.com", network: "mainnet" };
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
const vis = (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== "none"; }, sel);
(async () => {
  const browser = await chromium.launch();
  // 1 defaults + order
  let t = await mk(TEST, { browser });
  ok(await t.page.evaluate(() => document.documentElement.lang) === "en" && await t.page.inputValue("#langSel") === "en", "A1 default language is English (html lang=en)");
  ok(await t.page.evaluate(() => { const c = document.querySelector(".controls").children; const ids = [...c].map(x => x.id); return ids.indexOf("portalSel") >= 0 && ids.indexOf("portalSel") < ids.indexOf("envBadge"); }), "A2 portal dropdown is in the header BEFORE the environment badge");
  ok(await t.page.inputValue("#portalSel") === "pioneer", "A3 default portal = Pioneer");
  ok(/Project Tracker/.test(await t.page.textContent("#t0 h2")) && /Risks and how a project can fail/.test(await t.page.textContent("#trkRoot")), "A4 English text by default");
  ok(await t.page.$$eval("#langSel option", o => o.map(x => x.value).join(",")) === "en,fr,sw,rw", "A5 four languages offered");
  // 2 languages
  for (const [l, re] of [["rw", /Ingaruka|Imishinga/i], ["fr", /Suivi des projets/], ["sw", /Ufuatiliaji|miradi/i]]) {
    await t.page.selectOption("#langSel", l); await t.page.waitForTimeout(200);
    const txt = await t.page.textContent("#t0");
    ok(re.test(txt) && !/Risks and how a project can fail/.test(txt) && await t.page.evaluate(() => document.documentElement.lang) === l, "B " + l + ": tracker translated, html lang=" + l);
  }
  await t.page.selectOption("#langSel", "fr"); ok(await t.page.evaluate(() => localStorage.getItem("picivic_lang")) === "fr", "B4 language choice is remembered");
  await t.page.selectOption("#langSel", "en"); await t.page.waitForTimeout(150);
  ok(/Risks and how a project can fail/.test(await t.page.textContent("#trkRoot")), "B5 back to English");
  // 3 portals
  const tabs = async () => t.page.$$eval(".tab", ts => ts.filter(x => getComputedStyle(x).display !== "none").map(x => x.dataset.tab).join(","));
  ok(await tabs() === "t0,t1,t2,t3,t4,t5,t6,t7", "C1 Pioneer portal tabs: tracker, 1-6, rules (no government workspace) got " + await tabs());
  ok(await vis(t.page, ".metrics.pioneer-only"), "C2 pioneer summary strip visible");
  await t.page.selectOption("#portalSel", "gov"); await t.page.waitForTimeout(300);
  ok(await tabs() === "t0,t8,t9,t10,t11,t12,t7", "C3 Government portal tabs: tracker, 5 workspace sections, rules got " + await tabs());
  ok(!(await vis(t.page, ".metrics.pioneer-only")) && await t.page.evaluate(() => document.body.classList.contains("portal-gov")), "C4 gov portal hides pioneer strip, own look (portal-gov)");
  ok(await t.page.evaluate(() => document.querySelector(".panel.active").id) === "t0" && await vis(t.page, "#govWelcome"), "C5 switching opens the Project Tracker with the government welcome and statistics");
  const labels = await t.page.$$eval(".tab", ts => ts.filter(x => getComputedStyle(x).display !== "none").map(x => x.innerText.trim()));
  ok(labels.join("|") === "Project Tracker|Register Project|Project Management|Investment & Funding|Wallet Management|Government Administration|Whitepaper & Rules", "C5b government tabs are unnumbered and named: " + labels.join("|"));
  ok(await t.page.evaluate(() => getComputedStyle(document.querySelector("#govWelcome input[type=date], #actFrom")).backgroundColor) === "rgb(255, 255, 255)", "C5c date inputs are white (calendar button clearly visible)");
  await t.page.selectOption("#portalSel", "pioneer"); await t.page.waitForTimeout(300);
  ok(await t.page.evaluate(() => document.querySelector(".panel.active").id) === "t0" && await vis(t.page, ".metrics.pioneer-only"), "C6 back to Pioneer: tracker opens, strip back");
  ok(!(await t.page.$("#t1 #regBox")) && !/Register New Country/.test(await t.page.textContent("#t1")), "C6b Pioneer Registered Countries has no project-registration form");
  ok((await t.page.$$eval(".tab", ts => ts.filter(x => getComputedStyle(x).display !== "none").map(x => x.innerText.trim()))).join("|").includes("7. Whitepaper & Rules"), "C6c Pioneer keeps its numbering");
  await t.page.evaluate(() => openTab("t8"));
  ok(await t.page.evaluate(() => document.querySelector(".panel.active").id) !== "t8", "C7 a government tab cannot be opened from the Pioneer portal");
  ok(t.errs.length === 0, "C8 no page errors " + t.errs.join("|"));
  // 4 auto switch
  t = await mk(TEST, { browser, me: { member: true, role: "staff", active: true, org: ORG, projects: [] } });
  await t.page.click("#authBtn"); await t.page.waitForTimeout(1000);
  ok(await t.page.inputValue("#portalSel") === "gov", "D1 enrolled government member signing in switches to the Government portal automatically");
  t = await mk(TEST, { browser, me: { member: true, role: "staff", active: true, org: ORG, projects: [] } }, () => { localStorage.setItem("picivic_portal", "pioneer"); });
  await t.page.click("#authBtn"); await t.page.waitForTimeout(1000);
  ok(await t.page.inputValue("#portalSel") === "gov", "D2 a government member cannot switch to the Pioneer portal (role decides)");
  // 5 funding buttons
  const adm = { orgs: [ORG], projects: [mkProj("gp_1", "closed", { funding: { state: "closed", raised: 0, target: 1000 } }), mkProj("gp_2", "open")], changes: [] };
  t = await mk(TEST, { browser, adminStatus: { admin: true }, adminList: adm });
  await t.page.click("#authBtn"); await t.page.waitForTimeout(1000);
  await t.page.selectOption("#portalSel", "gov"); await t.page.waitForTimeout(300);
  await t.page.click('.tab[data-tab="t10"]'); await t.page.waitForTimeout(300);
  await t.page.click("[data-action='govOpenFunding'][data-id='gp_1']"); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.body.action === "open_funding" && r.body.projectId === "gp_1"), "E1 'Open funding' sends open_funding for the project");
  await t.page.click("[data-action='govCloseFunding'][data-id='gp_2']"); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.body.action === "close_funding" && r.body.projectId === "gp_2"), "E2 'Close funding' sends close_funding");
  ok(!(await t.page.$("[data-action='govCloseFunding'][data-id='gp_1']")) && !(await t.page.$("[data-action='govOpenFunding'][data-id='gp_2']")), "E3 each project shows only the button that fits its state");
  await t.page.selectOption("#langSel", "rw"); await t.page.waitForTimeout(200);
  ok(/Inkunga/.test(await t.page.textContent("#govRoot10")) && /Gucunga wallet/.test(await t.page.textContent("#govRoot11")), "E4 portal text follows the language dropdown");
  await t.page.selectOption("#langSel", "en");
  await t.page.click('.tab[data-tab="t8"]'); await t.page.waitForTimeout(200);
  ok(await vis(t.page, "#regBox"), "E5 the registration form (demo, Testnet) is in the Government portal");
  // 6 server project becomes payable (Testnet)
  t = await mk(TEST, { browser, tracker: [mkProj("gp_1", "open"), mkProj("gp_2", "closed", { funding: { state: "closed", raised: 0, target: 1000 } })] });
  ok(await t.page.evaluate(() => assets.some(a => a.id === "gp_1" && a.status === "FUNDING" && a.target === 1000 && a.minStake === 10 && a.maxCap === 250)), "F1 an OPEN government project becomes a payable asset");
  ok(await t.page.evaluate(() => !assets.some(a => a.id === "gp_2")), "F2 a CLOSED project is not payable");
  ok(await t.page.evaluate(() => registeredCountries.some(c => c.country === "Rwanda")), "F3 its country is registered");
  ok(/Open: 20 of 1000 Test-Pi raised/.test(await t.page.textContent("#trkRoot")) && /Not open for contributions/.test(await t.page.textContent("#trkRoot")), "F4 tracker shows the funding state of each project");
  await t.page.evaluate(() => openTab("t3")); await t.page.waitForTimeout(200);
  ok(/Well gp_1/.test(await t.page.textContent("#t3")), "F5 the project is listed in Tab 3");
  // 7 Mainnet paused
  t = await mk(MAIN, { browser, config: { contributionsEnabled: false }, tracker: [mkProj("gp_1", "open", { funding: { state: "open", raised: 20, target: 1000, acceptingNow: false } })] });
  const tt = await t.page.textContent("#trkRoot");
  ok(/paused on Mainnet/.test(tt) && /DISABLED on Mainnet/.test(tt) && !/SAMPLE DATA/.test(tt), "G1 Mainnet with the switch OFF: funding shown as paused, no sample data");
  ok(t.errs.length === 0, "G2 no page errors " + t.errs.join("|"));
  console.log(fails ? "FAILURES: " + fails : "ALL PASS"); await browser.close(); process.exit(fails ? 1 : 0);
})();
