const { chromium } = require("playwright");
const fs = require("fs");
const html = fs.readFileSync(process.env.INDEX_FILE, "utf8");
const PIUA = "Mozilla/5.0 (Linux; Android 13) PiBrowser/1.0 Chrome/120 Mobile";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const sdk = `window.Pi={init(){},authenticate:async()=>({accessToken:"tok",user:{uid:"u1",username:"alice"}}),createPayment(){}};`;
const PROJ = { id: "gp_1", title: "Real Borehole", sector: "Water", target: 1000, minStake: 10, maxCap: 250,
  milestones: [{ id: "m1", title: "Survey", planned: "2027-02-01", actual: "2027-02-03", status: "Completed" }],
  spending: [{ id: "s1", date: "2027-02-02", amount: 20, purpose: "Survey", evidence: "receipt-77", verification: { by: "Auditor A", org: "Audit Co", date: "2027-02-10" } }],
  org: { name: "Ministry of Water", country: "Rwanda", agreementSigned: true, agreementSignedOn: "2027-01-31", checkedBy: "Civic Legacy, from a signed agreement. Not verified by Pi Network." },
  history: [{ at: 1800000000000, action: "project_created", by: "Government staff" }] };
async function mk(browser, host, back, tracker, trackerStatus, ua) {
  const ctx = await browser.newContext({ userAgent: ua || PIUA, viewport: { width: 390, height: 800 } }); const page = await ctx.newPage();
  const errs = []; page.on("pageerror", e => errs.push(e.message));
  await page.route("**/*", async r => {
    const u = new URL(r.request().url()); const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (u.hostname === "sdk.minepi.com") return r.fulfill({ contentType: "application/javascript", body: sdk });
    if (u.hostname === back) {
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      const j = (b, st = 200) => r.fulfill({ status: st, contentType: "application/json", headers: cors, body: JSON.stringify(b) });
      if (u.pathname === "/api/tracker") return j(tracker, trackerStatus || 200);
      if (u.pathname === "/api/config") return j({ contributionsEnabled: false, paymentsStorageReady: true });
      if (u.pathname === "/api/verify") return j({ verified: true, uid: "u1", username: "alice" });
      return j({}, 404);
    }
    if (u.pathname.endsWith("documents.js")) return r.fulfill({ contentType: "application/javascript", body: "window.PICIVIC_DOCS=[];" });
    if (u.pathname.endsWith("privacy.html")) return r.fulfill({ body: "x" });
    if (u.hostname === host) return r.fulfill({ contentType: "text/html", body: html });
    return r.abort();
  });
  await page.goto("https://" + host + "/"); await page.waitForTimeout(1200); return { page, errs };
}
const MAIN = ["apppiciviclegacy0989.pinet.com", "dusengimana-github-io.onrender.com"];
const TEST = ["apppiciviclegacy1588.pinet.com", "picivic-testnet-backend.onrender.com"];
async function walk(page) { for (const t of ["t0", "t1", "t2", "t3", "t4", "t5", "t7"]) { await page.evaluate(id => openTab(id), t); await page.waitForTimeout(60); } }
(async () => {
  const browser = await chromium.launch();
  // Mainnet, no projects
  let t = await mk(browser, MAIN[0], MAIN[1], { network: "mainnet", asOf: "2027-01-01", projects: [] });
  let txt = await t.page.textContent("#t0");
  ok(/No project yet/.test(txt) && /real projects only/.test(txt), "M1 Mainnet empty: clear 'no project yet' message");
  ok(!/SAMPLE DATA/.test(txt) && !/Community Clean Water Point/.test(txt), "M2 Mainnet shows NO sample data");
  ok(await t.page.evaluate(() => ballots.length === 0 && assets.length === 0 && registeredCountries.length === 0 && shortlistRecords.length === 0), "M3 Mainnet: no built-in countries, votes, projects or notices");
  ok(await t.page.evaluate(() => getComputedStyle(document.getElementById("regBox")).display === "none" && getComputedStyle(document.getElementById("mainnetGovNote")).display !== "none"), "M4 Mainnet: self-registration form hidden, 'How governments join' shown");
  await walk(t.page);
  ok(!/Nyamagabe|Morogoro|385\.5|Kigali Innovation/.test(await t.page.evaluate(() => document.body.innerText)), "M5 no sample project names or figures anywhere");
  ok(t.errs.length === 0, "M6 no page errors on any tab " + t.errs.join(" | "));
  // Mainnet, one real project
  t = await mk(browser, MAIN[0], MAIN[1], { network: "mainnet", asOf: "2027-02-11", projects: [PROJ] });
  txt = await t.page.textContent("#t0");
  ok(/Real Borehole/.test(txt) && /Ministry of Water/.test(txt) && /Agreement signed 2027-01-31/.test(txt) && /Not verified by Pi Network/.test(txt), "M7 real project shows government, agreement date and the 'not verified by Pi' note");
  ok(!/SAMPLE DATA|TESTNET DEMO/.test(txt), "M8 real Mainnet project has no sample or demo label");
  ok(/Independently verified/.test(txt) && /Auditor A/.test(txt), "M9 verified spending shows the verifier");
  ok(/Change history/.test(txt) && /project created/.test(txt), "M10 change history shown");
  ok((await t.page.$$("#t0 a[href]")).length === 0, "M11 no clickable links");
  // Mainnet, server error
  t = await mk(browser, MAIN[0], MAIN[1], {}, 500);
  txt = await t.page.textContent("#t0");
  ok(/could not be loaded/.test(txt) && !/SAMPLE DATA/.test(txt), "M12 Mainnet server error: message, never sample data");
  // Testnet, empty -> sample
  t = await mk(browser, TEST[0], TEST[1], { network: "testnet", projects: [] });
  txt = await t.page.textContent("#t0");
  ok(/SAMPLE DATA/.test(txt), "T1 Testnet with no registered project shows the sample");
  ok(await t.page.evaluate(() => assets.length > 0 && registeredCountries.length > 0), "T2 Testnet keeps its demo countries and projects");
  await walk(t.page); ok(t.errs.length === 0, "T3 Testnet: no page errors " + t.errs.join("|"));
  // Testnet, real registered project -> labelled demo
  t = await mk(browser, TEST[0], TEST[1], { network: "testnet", asOf: "2027-02-11", projects: [PROJ] });
  txt = await t.page.textContent("#t0");
  ok(/Real Borehole/.test(txt) && /TESTNET DEMO/.test(txt) && /Test-Pi/.test(txt) && !/SAMPLE DATA/.test(txt), "T4 Testnet project is labelled TESTNET DEMO (Test-Pi)");
  // Demo host: never calls backend, shows sample
  t = await mk(browser, "example.test", "x", {}, 200, "Mozilla/5.0 Chrome/120");
  ok(/SAMPLE DATA/.test(await t.page.textContent("#t0")), "D1 Demo shows the sample");
  console.log(fails ? "FAILURES: " + fails : "ALL PASS"); await browser.close(); process.exit(fails ? 1 : 0);
})();
