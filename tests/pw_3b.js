const { chromium } = require("playwright");
const fs = require("fs");
const html = fs.readFileSync(process.env.INDEX_FILE, "utf8");
const PIUA = "Mozilla/5.0 (Linux; Android 13) PiBrowser/1.0 Chrome/120 Mobile";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const sdk = `window.Pi={init(){},authenticate:async()=>({accessToken:"tok",user:{uid:"u1",username:"alice"}}),createPayment(){}};`;
const HOST = "apppiciviclegacy1588.pinet.com", BACK = "picivic-testnet-backend.onrender.com";
const PROJ = { id: "gp_1", orgId: "go_1", title: "Village <b>well</b>", sector: "Water", description: "d", target: 1000, minStake: 10, maxCap: 250, status: "draft", rejectReason: "",
  milestones: [{ id: "m1", title: "Survey", planned: "2027-02-01", actual: null, status: "In progress" }],
  spending: [{ id: "s1", date: "2027-02-02", amount: 5, purpose: "Survey", evidence: "ref-1", verification: null }, { id: "s2", date: "2027-02-03", amount: 6, purpose: "Pump", evidence: "ref-2", verification: { by: "Auditor", org: "AC", date: "2027-02-04" } }] };
const ORG = { id: "go_1", name: "Ministry of Water", country: "Rwanda", status: "active", agreement: { ref: "AGR-1", signedOn: "2027-01-31" } };
async function mk(browser, cfg) {
  const ctx = await browser.newContext({ userAgent: PIUA, viewport: { width: 390, height: 800 } }); const page = await ctx.newPage();
  const errs = []; page.on("pageerror", e => errs.push(e.message)); const reqs = [];
  await page.route("**/*", async r => {
    const u = new URL(r.request().url()); const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (u.hostname === "sdk.minepi.com") return r.fulfill({ contentType: "application/javascript", body: sdk });
    if (u.hostname === BACK) {
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      const j = (b, st = 200) => r.fulfill({ status: st, contentType: "application/json", headers: cors, body: JSON.stringify(b) });
      if (r.request().method() === "POST") reqs.push({ path: u.pathname, body: JSON.parse(r.request().postData() || "{}") });
      if (u.pathname === "/api/verify") return j({ verified: true, uid: "u1", username: "alice" });
      if (u.pathname === "/api/config") return j({ contributionsEnabled: true, paymentsStorageReady: true });
      if (u.pathname === "/api/tracker") return j({ network: "testnet", projects: [] });
      if (u.pathname === "/api/gov/me") return j(cfg.me);
      if (u.pathname === "/api/admin/status") return j(cfg.adminStatus || { admin: false });
      if (u.pathname === "/api/admin/gov") { const b = JSON.parse(r.request().postData() || "{}"); return b.action === "list" ? j(cfg.adminList || {}) : j({ ok: true }); }
      if (u.pathname.startsWith("/api/gov/")) return cfg.fail ? j({ error: "Nope." }, 400) : j({ project: PROJ });
      return j({}, 404);
    }
    if (u.pathname.endsWith("documents.js")) return r.fulfill({ contentType: "application/javascript", body: "window.PICIVIC_DOCS=[];" });
    if (u.pathname.endsWith("privacy.html")) return r.fulfill({ body: "x" });
    if (u.hostname === HOST) return r.fulfill({ contentType: "text/html", body: html });
    return r.abort();
  });
  await page.goto("https://" + HOST + "/"); await page.waitForTimeout(700);
  return { page, errs, reqs };
}
const open = async (p, signin) => { if (signin) { await p.click("#authBtn"); await p.waitForTimeout(900); } await p.selectOption("#portalSel", "gov"); await p.waitForTimeout(500); };
const gtxt = p => p.textContent("main");
const tab = async (p, n) => { await p.click('.tab[data-tab="t' + n + '"]'); await p.waitForTimeout(250); };
(async () => {
  const browser = await chromium.launch();
  // 1 not signed in
  let t = await mk(browser, { me: { member: false } });
  await open(t.page, false);
  ok(/Connect your Pi wallet/.test(await gtxt(t.page)), "A1 not signed in: asked to connect");
  ok(/TESTNET DEMO/.test(await gtxt(t.page)) && /PROPOSALS/.test(await gtxt(t.page)), "A2 Testnet banner: demo, agreements are PROPOSALS");
  ok(/not a verification by Pi Network/.test(await gtxt(t.page)), "A3 'not verified by Pi Network' note");
  // 2 signed in, not enrolled
  t = await mk(browser, { me: { member: false } });
  await open(t.page, true);
  ok(/not enrolled/.test(await gtxt(t.page)) && !(await t.page.$("main [data-action='govSaveProject']")), "B1 not enrolled: message, no project form");
  ok(!(await t.page.$("main [data-action='govCreateOrg']")), "B2 plain Pioneer: no admin console");
  // 3 staff
  t = await mk(browser, { me: { member: true, role: "staff", active: true, org: ORG, projects: [PROJ] } });
  await open(t.page, true);
  let g = await gtxt(t.page);
  ok(/Ministry of Water/.test(g) && /Government staff/.test(g) && /AGR-1/.test(g), "C1 staff sees organisation, role and agreement");
  ok(/Village <b>well<\/b>/.test(g) && (await t.page.$$("main [data-gp] b")).length === 0, "C2 project title is escaped (no injected element)");
  ok(!(await t.page.$("main [data-action='govSubmit']")) && /Only a government admin can submit/.test(g), "C3 staff cannot submit (message shown, no button)");
  ok(/Independently verified by/.test(g) && /locked/.test(g) && /Not independently verified/.test(g), "C4 verified row shows verifier and is locked; unverified shows plainly");
  ok((await t.page.$$("main [data-action='govEditSpending']")).length === 1, "C5 only the unverified spending row can be edited");
  ok((await t.page.$$("#t8 a[href], #t9 a[href], #t10 a[href], #t11 a[href], #t12 a[href], #govWelcome a[href]")).length === 0, "C6 no clickable links");
  await tab(t.page, 8);
  await t.page.locator('main [data-form] [data-f="title"]').first().fill("New well");
  await t.page.locator('main [data-f="target"]').first().fill("500"); await t.page.locator('main [data-f="minStake"]').first().fill("5"); await t.page.locator('main [data-f="maxCap"]').first().fill("100");
  await t.page.locator("main [data-action='govSaveProject']").first().click(); await t.page.waitForTimeout(400);
  const pr = t.reqs.find(r => r.path === "/api/gov/project");
  ok(pr && pr.body.title === "New well" && pr.body.target === "500" && pr.body.maxCap === "100" && !pr.body.id, "C7 new project is sent with the typed values");
  await tab(t.page, 9);
  const card = 'main [data-gp="gp_1"] ';
  await t.page.fill(card + '[data-f="title"]', "Drill"); await t.page.fill(card + '[data-f="planned"]', "2027-03-15"); await t.page.selectOption(card + '[data-f="status"]', "In progress");
  await t.page.click(card + "[data-action='govSaveMilestone']"); await t.page.waitForTimeout(400);
  const mr = t.reqs.find(r => r.path === "/api/gov/milestone");
  ok(mr && mr.body.projectId === "gp_1" && mr.body.title === "Drill" && mr.body.planned === "2027-03-15" && mr.body.status === "In progress", "C8 milestone payload is right");
  const spForm = (await t.page.$$(card + "[data-form]"))[1];
  await spForm.$eval('[data-f="date"]', (e) => { e.value = "2027-03-01"; }); await spForm.$eval('[data-f="amount"]', e => { e.value = "12.5"; });
  await spForm.$eval('[data-f="purpose"]', e => { e.value = "Cement"; }); await spForm.$eval('[data-f="evidence"]', e => { e.value = "inv-9"; });
  await spForm.$eval("[data-action='govSaveSpending']", e => e.click()); await t.page.waitForTimeout(400);
  const sr = t.reqs.find(r => r.path === "/api/gov/spending");
  ok(sr && sr.body.projectId === "gp_1" && sr.body.amount === "12.5" && sr.body.purpose === "Cement" && sr.body.evidence === "inv-9", "C9 spending payload is right");
  // server error is shown, nothing crashes
  t = await mk(browser, { fail: true, me: { member: true, role: "staff", active: true, org: ORG, projects: [] } });
  await open(t.page, true); await tab(t.page, 8); await t.page.locator('main [data-f="title"]').first().fill("X"); await t.page.locator("main [data-action='govSaveProject']").first().click(); await t.page.waitForTimeout(400);
  ok(/Not done: Nope\./.test(await t.page.textContent("#toast")), "C10 server refusal is shown to the user");
  // 4 gov admin
  t = await mk(browser, { me: { member: true, role: "admin", active: true, org: ORG, projects: [PROJ] } });
  await open(t.page, true);
  await tab(t.page, 9);
  ok(!!(await t.page.$("main [data-action='govSubmit']")), "D1 government admin sees Submit for review");
  await t.page.locator("main [data-action='govSubmit']").first().click(); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.path === "/api/gov/project/submit" && r.body.id === "gp_1"), "D2 submit is sent");
  // 5 inactive org
  t = await mk(browser, { me: { member: true, role: "staff", active: false, org: Object.assign({}, ORG, { status: "suspended" }), projects: [] } });
  await open(t.page, true);
  ok(/not active/.test(await gtxt(t.page)) && !(await t.page.$("main [data-action='govSaveProject']")), "E1 suspended organisation: no forms");
  // 6 platform admin
  const ADM = { orgs: [Object.assign({}, ORG, { status: "applied", agreement: null, members: [{ username: "g1", role: "staff", uid: null }] })], projects: [Object.assign({}, PROJ, { status: "submitted" }), Object.assign({}, PROJ, { id: "gp_2", status: "approved" })], changes: [{ at: 1800000000000, action: "org_created", by: { role: "platform_admin" } }] };
  t = await mk(browser, { me: { member: false }, adminStatus: { admin: true, canSend: true, network: "testnet", a2u: {} }, adminList: ADM });
  await open(t.page, true);
  g = await gtxt(t.page);
  ok(/Platform admin console/.test(g) && /waiting for first sign-in/.test(g) && /Projects waiting for review/.test(g) && /Recent changes/.test(g), "F1 platform admin sees the console, members, review queue and history");
  ok(/only use this when someone really checked/i.test(g), "F2 verification warning shown");
  await tab(t.page, 12);
  const orgBox = 'main [data-org="go_1"] ';
  await t.page.locator('main [data-f="name"]').first().fill("Ministry Z"); await t.page.locator('main [data-f="country"]').first().fill("Kenya");
  await t.page.click("main [data-action='govCreateOrg']"); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.path === "/api/admin/gov" && r.body.action === "create_org" && r.body.name === "Ministry Z" && r.body.country === "Kenya"), "F3 create_org sent");
  const forms = await t.page.$$(orgBox + "[data-form]");
  await forms[0].$eval('[data-f="agreementRef"]', e => { e.value = "AGR-9"; }); await forms[0].$eval('[data-f="signedOn"]', e => { e.value = "2027-02-01"; });
  await forms[0].$eval("[data-action='govRecordAgreement']", e => e.click()); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.body.action === "record_agreement" && r.body.orgId === "go_1" && r.body.agreementRef === "AGR-9" && r.body.signedOn === "2027-02-01"), "F4 record_agreement sent with ref and date");
  await t.page.waitForTimeout(300);
  const forms2 = await t.page.$$(orgBox + "[data-form]");
  await forms2[1].$eval('[data-f="username"]', e => { e.value = "@boss"; }); await forms2[1].$eval('[data-f="role"]', e => { e.value = "admin"; });
  await forms2[1].$eval("[data-action='govAddMember']", e => e.click()); await t.page.waitForTimeout(300);
  ok(t.reqs.some(r => r.body.action === "add_member" && r.body.username === "@boss" && r.body.role === "admin"), "F5 add_member sent");
  await t.page.locator("main [data-action='govApprove']").first().click(); await t.page.waitForTimeout(300);
  await t.page.click("#cfOk"); await t.page.waitForTimeout(400);
  ok(t.reqs.some(r => r.body.action === "approve_project" && r.body.projectId === "gp_1"), "F6 approve needs a confirmation, then is sent");
  ok(!!(await t.page.$("main [data-action='govVerify']")), "F7 an unverified spending row of an approved project can be verified (admin only)");
  // 7 Kinyarwanda toggle
  await t.page.selectOption("#langSel", "rw"); await t.page.waitForTimeout(150);
  g = await gtxt(t.page);
  ok(/Murakaza neza/.test(g) && /Konsole y'umuyobozi/.test(g) && /Si ugenzura rya Pi Network/.test(g), "G1 Kinyarwanda labels and the 'not Pi verification' note");
  ok(t.errs.length === 0, "G2 no page errors " + t.errs.join("|"));
  console.log(fails ? "FAILURES: " + fails : "ALL PASS"); await browser.close(); process.exit(fails ? 1 : 0);
})();
