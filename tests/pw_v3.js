/* v3: role-based portals, agreement receipt/submit flow, stamped documents, Mainnet document gating. Backend is a mock. */
const { chromium } = require("playwright");
const fs = require("fs");
const html = fs.readFileSync(process.env.INDEX_FILE, "utf8");
const PIUA = "Mozilla/5.0 (Linux; Android 13) PiBrowser/1.0 Chrome/120 Mobile";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const sdk = `window.Pi={init(){},authenticate:async()=>({accessToken:"tok",user:{uid:"u1",username:"alice"}}),createPayment(){}};`;
const ENV = {
  test: { host: "appciviclegacy1588.pinet.com", back: "picivic-testnet-backend.onrender.com" },
  main: { host: "apppiciviclegacy0989.pinet.com", back: "dusengimana-github-io.onrender.com" }
};
const ORG = { id: "go_1", name: "Ministry of Water", country: "Rwanda", status: "active", agreement: null, letters: [], pastMembers: [], orgAccount: null };
const contract = (status, extra) => Object.assign({ ref: "CL-TESTNET-ABC123-V1", version: 1, status, terms: { platformRep: "Founder", effectiveDate: "2027-01-01", termMonths: 24, governingLaw: "RW" }, sections: [{ title: "1. Parties", text: "Between X and Y" }], textSha256: "ab".repeat(32), sentAt: Date.now() }, extra || {});
async function mk(browser, envName, cfg) {
  const E = ENV[envName];
  const ctx = await browser.newContext({ userAgent: PIUA, viewport: { width: 1280, height: 900 } }); const page = await ctx.newPage();
  const errs = []; page.on("pageerror", e => errs.push(e.message)); const reqs = [];
  await page.route("**/*", async r => {
    const u = new URL(r.request().url()); const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (u.hostname === "sdk.minepi.com") return r.fulfill({ contentType: "application/javascript", body: sdk });
    if (u.hostname === E.back) {
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      const j = (b, st = 200) => r.fulfill({ status: st, contentType: "application/json", headers: cors, body: JSON.stringify(b) });
      const body = JSON.parse(r.request().postData() || "{}");
      if (r.request().method() === "POST") reqs.push({ path: u.pathname, body });
      if (u.pathname === "/api/verify") return j({ verified: true, uid: "u1", username: "alice" });
      if (u.pathname === "/api/config") return j({ contributionsEnabled: true, paymentsStorageReady: true, documentsPublic: !!cfg.docsPublic });
      if (u.pathname === "/api/tracker") return j({ projects: [] });
      if (u.pathname === "/api/gov/me") return j(cfg.me);
      if (u.pathname === "/api/gov/mydocs") return j(cfg.mydocs || { letters: [], certificates: [] });
      if (u.pathname === "/api/admin/status") return j(cfg.adminStatus || { admin: false });
      if (u.pathname === "/api/admin/gov") return body.action === "list" ? j(cfg.adminList || {}) : j({ ok: true });
      if (u.pathname.startsWith("/api/gov/")) return j({ contract: contract("received") });
      return j({}, 404);
    }
    if (u.pathname.endsWith("documents.js")) return r.fulfill({ contentType: "application/javascript", body: "window.PICIVIC_DOCS=[];" });
    if (u.pathname.endsWith("privacy.html")) return r.fulfill({ body: "x" });
    if (u.hostname === E.host) return r.fulfill({ contentType: "text/html", body: html });
    return r.abort();
  });
  await page.goto("https://" + E.host + "/"); await page.waitForTimeout(700);
  await page.click("#authBtn"); await page.waitForTimeout(1200);
  return { page, errs, reqs };
}
const vis = async (p, sel) => p.evaluate(s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== "none"; }, sel);
const opts = async p => p.evaluate(() => Array.from(document.querySelectorAll("#portalSel option")).filter(o => !o.hidden && !o.disabled).map(o => o.value));
const tab = async (p, n) => { await p.evaluate(n => openTab(n), "t" + n); await p.waitForTimeout(300); };
(async () => {
  const browser = await chromium.launch();
  // 1 plain Pioneer
  let t = await mk(browser, "test", { me: { member: false } });
  ok((await opts(t.page)).join() === "pioneer" && !(await vis(t.page, "#portalSel")), "A1 plain Pioneer sees the Pioneer portal only (no portal switch)");
  ok(await t.page.evaluate(() => document.body.classList.contains("portal-pioneer")), "A2 Pioneer portal is active");
  ok(t.errs.length === 0, "A3 no page errors " + t.errs.join("|"));
  // 2 government admin, agreement sent, not yet received
  t = await mk(browser, "test", { me: { member: true, role: "admin", active: false, org: Object.assign({}, ORG, { status: "pending", contract: contract("sent") }), projects: [] } });
  ok((await opts(t.page)).join() === "gov" && !(await vis(t.page, "#portalSel")), "B1 government representative sees the Government portal only");
  ok(await t.page.evaluate(() => document.body.classList.contains("portal-gov")), "B2 Government portal is active");
  await tab(t.page, 13);
  let g = await t.page.textContent("#root13");
  ok(/I received and read this agreement/.test(g), "B3 'I received and read' button is shown");
  await t.page.evaluate(() => { subSel["t13"] = "Status"; subApply(); });
  ok(!(await t.page.$("#root13 [data-action='govSubmitContract']")) && !(await t.page.$("#root13 input[type=file]")), "B4 no submit button and no upload before receipt");
  ok(!(await t.page.$("#root13 [data-action='govContractDoc']")), "B5 no printable copy before receipt");
  await t.page.click("#root13 [data-action='govReceiveContract']"); await t.page.waitForTimeout(500);
  ok(t.reqs.some(r => r.path === "/api/gov/contract/receive" && r.body.ref === "CL-TESTNET-ABC123-V1"), "B6 receipt is sent with the agreement reference");
  // 3 received: form + declarations
  t = await mk(browser, "test", { me: { member: true, role: "admin", active: false, org: Object.assign({}, ORG, { status: "pending", contract: contract("received", { receivedAt: Date.now(), receivedBy: "alice" }) }), projects: [] } });
  await tab(t.page, 13);
  await t.page.evaluate(() => { subSel["t13"] = "Sign and submit"; subApply(); });
  ok(!!(await t.page.$("#root13 [data-action='govSubmitContract']")) && !!(await t.page.$("#root13 [data-action='govContractDoc']")), "C1 after receipt: printable copy and submit button open");
  ok((await t.page.$$("#root13 input[data-decl]")).length === 3, "C2 three declarations");
  ok(!!(await t.page.$("#root13 [data-f='receivingPiUsername']")) && !!(await t.page.$("#root13 [data-f='supportingDocuments']")), "C3 form asks for the receiving Pi username and the supporting documents");
  for (const f of ["signatoryName", "signatoryTitle", "officialEmail", "phone", "address", "receivingPiUsername", "supportingDocuments"]) await t.page.fill("#root13 [data-f='" + f + "']", "x " + f);
  await t.page.setInputFiles("#root13 input[type=file]", { name: "s.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 x") });
  await t.page.click("#root13 [data-action='govSubmitContract']"); await t.page.waitForTimeout(400);
  ok(!t.reqs.some(r => r.path === "/api/gov/contract/submit"), "C4 submit is refused until all declarations are ticked");
  for (const i of await t.page.$$("#root13 input[data-decl]")) await i.check();
  await t.page.click("#root13 [data-action='govSubmitContract']"); await t.page.waitForTimeout(500);
  const sub = t.reqs.find(r => r.path === "/api/gov/contract/submit");
  ok(sub && sub.body.form.declarations.signed === true && sub.body.form.receivingPiUsername === "x receivingPiUsername", "C5 submit carries the form and the declarations");
  // 4 platform admin sees every portal
  t = await mk(browser, "test", { me: { member: false }, adminStatus: { admin: true, network: "testnet", database: { loaded: true } }, adminList: { orgs: [Object.assign({}, ORG, { members: [{ username: "rep1", role: "admin" }], letters: [{ id: "gl_1", username: "rep1", role: "admin", purpose: "Bank visit", status: "requested", requestedAt: Date.now(), since: Date.now() }], contract: contract("submitted", { submittedAt: Date.now(), receivedAt: Date.now(), receivedBy: "rep1", form: { signatoryName: "A", receivingPiUsername: "rep1", supportingDocuments: "Letter", declarations: { signed: true, authority: true, accurate: true } }, fileSha256: "cd".repeat(32) }) })], projects: [], changes: [], transfers: [], rates: [], tickets: [], notices: [] } });
  ok((await opts(t.page)).sort().join() === "admin,gov,pioneer", "D1 the platform admin can open all three portals");
  await tab(t.page, 21);
  const ap = await t.page.textContent("#root21");
  ok(/Bank visit/.test(ap) && /Issue the letter/.test(ap), "D2 admin sees the letter request");
  ok(/Received and read:/.test(ap) && /Declarations ticked: all three/.test(ap), "D3 admin sees the receipt time and declarations when reviewing a signed agreement");
  await tab(t.page, 22);
  ok(/Replace the representative/.test(await t.page.textContent("#root22")) && /organisation has its own Pi account/.test(await t.page.textContent("#root22")), "D4 admin can replace a representative and record an organisation account");
  ok(t.errs.length === 0, "D5 no page errors " + t.errs.join("|"));
  // 5 documents on Testnet: design restored
  const cArg = contract("approved", { platformSigned: { name: "Founder", at: Date.now() }, approvedAt: Date.now(), docNo: "CL-AGR-X", submittedAt: Date.now(), form: { signatoryName: "A B", signatoryTitle: "Minister" } });
  const docs = await t.page.evaluate((c) => {
    const org = { name: "Ministry of Water", country: "Rwanda" };
    return { contract: contractDocHtml(org, c), coop: govCoopDocHtml({ no: "CL-COOP-1", title: "Well", sector: "Water", orgName: "Ministry of Water", country: "Rwanda", completedAt: Date.now(), representative: "rep1", since: Date.now(), funded: 100 }), letter: govLetterDocHtml({ no: "CL-REC-1", username: "rep1", role: "admin", purpose: "Bank visit", orgName: "Ministry of Water", country: "Rwanda", decidedAt: Date.now(), since: Date.now() }) };
  }, cArg);
  for (const [k, v] of Object.entries(docs)) {
    const plain = v.replace(/data:image[^"')]+/g, "");
    ok(/class="stampimg"/.test(plain) && (k === "contract" ? /Signed and stamped on/.test(plain) : /Approved by: Ismaël Dusengimana/.test(plain)) && /NOT AN OFFICIAL DOCUMENT/.test(plain), "E " + k + ": stamp and signature image, signer, date and the 'not official' banner on Testnet");
    ok(/Pi Network Core Team/.test(plain) && !/yield|lifelong|guarantee(d)? (income|return)/i.test(plain.replace(/not an offer, a guarantee/g, "")), "E " + k + ": proposal wording, no promise of income");
  }
  ok(/CERTIFICATE OF COOPERATION/.test(docs.coop) && /RECOMMENDATION LETTER/.test(docs.letter) && /CL-AGR-X/.test(docs.contract), "E titles and numbers");
  // 6 Mainnet: documents hidden from everyone but the admin
  t = await mk(browser, "main", { me: { member: false } });
  const shown = await t.page.evaluate(() => { docShow("<p>x</p>", "x.html", "x"); return document.getElementById("stmtModal").style.display; });
  ok(shown !== "flex", "F1 Mainnet: a normal Pioneer cannot open a statement, certificate or letter");
  const core = await t.page.evaluate(() => { docShow("<p>x</p>", "x.html", "x", true); return document.getElementById("stmtModal").style.display; });
  ok(core === "flex", "F2 Mainnet: the agreement itself (needed to sign it) still opens");
  t = await mk(browser, "main", { me: { member: false }, adminStatus: { admin: true, network: "mainnet" }, adminList: { orgs: [], projects: [] } });
  const adm = await t.page.evaluate(() => { docShow("<p>x</p>", "x.html", "x"); return document.getElementById("stmtModal").style.display; });
  ok(adm === "flex", "F3 Mainnet: the platform admin can open every document");
  t = await mk(browser, "main", { me: { member: false }, docsPublic: true });
  ok(await t.page.evaluate(() => { docShow("<p>x</p>", "x.html", "x"); return document.getElementById("stmtModal").style.display === "flex"; }), "F4 Mainnet: documents open for everyone once the operator switches them on");
  // 7 v4: two parties, signatures, welcome, preview, dashboard
  const LOGO = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const ORG4 = Object.assign({}, ORG, { profile: { address: "KN 3 Ave, Kigali", email: "info@water.gov.rw", phone: "+250 788 000 000", logo: LOGO } });
  const approvedC = contract("approved", { sentAt: Date.now() - 9e6, platformSigned: { name: "Ismaël Dusengimana, Founder", at: Date.now() - 9e6 }, receivedAt: Date.now(), submittedAt: Date.now(), approvedAt: Date.now(), docNo: "CL-AGR-ABC123-V1", form: { signatoryName: "Jane Doe", signatoryTitle: "Minister" }, terms: { platformRep: "Ismaël Dusengimana, Founder" } });
  t = await mk(browser, "test", { me: { member: true, role: "admin", active: true, org: Object.assign({}, ORG4, { contract: approvedC }), projects: [{ id: "gp_1", title: "Village water", status: "approved", country: "Rwanda", funding: { state: "open", raised: 5, target: 100, contributors: 2 }, milestones: [], createdAt: Date.now(), updatedAt: Date.now() }], lastLogin: Date.now() - 86400000 } });
  await tab(t.page, 13);
  await t.page.evaluate(() => { subSel["t13"] = "Status"; subApply(); });
  let st = await t.page.textContent("#root13");
  ok(/Welcome\. Your organisation is approved/.test(st) && /CL-AGR-ABC123-V1/.test(st) && /Open the project guide/.test(st), "G1 approved government sees the welcome message, the approval number and the project guide");
  await t.page.evaluate(() => { subSel["t13"] = "Read the agreement"; subApply(); });
  ok((await t.page.$$("#root13 .party")).length === 2 && !!(await t.page.$("#root13 .party.r img.plogo[src^='data:image/png']")) && /Civic Legacy/.test(await t.page.textContent("#root13 .party.l")) && /KN 3 Ave/.test(await t.page.textContent("#root13 .party.r")), "G2 two parties: Civic Legacy and its logo on the left, the government identity and logo on the right");
  ok(!!(await t.page.$("#root13 .sigcell .stampimg")) && /Signed and stamped on/.test(await t.page.textContent("#root13 .sigs")) && /Accepted by Civic Legacy/.test(await t.page.textContent("#root13 .sigs")), "G3 Civic Legacy side is signed and stamped; the government side is accepted");
  await t.page.evaluate(() => { setPortal("gov", true); openTab("t0"); }); await t.page.waitForTimeout(300);
  ok((await t.page.$$("#govWelcome .gov-card")).length === 6 && !!(await t.page.$("#govWelcome .gov-dash .gov-sidecol")) && (await t.page.$$("#govWelcome .gov-stats .gov-stat")).length === 4, "G4 dashboard: six section cards, four statistic cards, wallet and key statistics column");
  ok(/Approval notification no\. CL-AGR-ABC123-V1/.test(await t.page.textContent("#govWelcome")) && !!(await t.page.$("#govWelcome .gov-emblem")), "G5 dashboard banner shows the emblem and the approval number");
  t = await mk(browser, "test", { me: { member: true, role: "admin", active: false, org: Object.assign({}, ORG4, { status: "pending", contract: contract("sent", { platformSigned: { name: "Founder", at: Date.now() } }) }), projects: [] } });
  await tab(t.page, 13);
  await t.page.evaluate(() => { subSel["t13"] = "Read the agreement"; subApply(); });
  ok(/Signature: …/.test(await t.page.textContent("#root13 .sigs")) && !!(await t.page.$("#root13 .sigcell .stampimg")), "G6 before the government signs: its side is blank, Civic Legacy's is already signed");
  t = await mk(browser, "test", { me: { member: false }, adminStatus: { admin: true, network: "testnet", database: { loaded: true } }, adminList: { orgs: [Object.assign({}, ORG4, { members: [], contract: contract("sent", { platformSigned: { name: "Founder", at: Date.now() } }) })], projects: [], changes: [], transfers: [], rates: [], tickets: [], notices: [] } });
  await t.page.evaluate(() => setPortal("gov", true)); await tab(t.page, 13);
  ok(/Admin preview/.test(await t.page.textContent("#root13")) && (await t.page.$$("#root13 .party")).length === 2, "G7 the platform admin can preview the government agreement screen");
  await tab(t.page, 22);
  ok(!!(await t.page.$("#root22 input[data-logo]")) && /Official address/.test(await t.page.textContent("#root22")), "G8 admin registers a government with address, email, phone and logo");
  console.log(fails ? "FAILURES: " + fails : "ALL PASS"); await browser.close(); process.exit(fails ? 1 : 0);
})();
