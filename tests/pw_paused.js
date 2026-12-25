const { chromium } = require("playwright");
const fs = require("fs");
const html = fs.readFileSync(process.env.INDEX_FILE, "utf8");
const PIUA = "Mozilla/5.0 (Linux; Android 13) PiBrowser/1.0 Chrome/120 Mobile";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const sdk = `window.Pi={init(o){window.__init=o},authenticate:async(s,cb)=>({accessToken:"tok",user:{uid:"u1",username:"alice"}}),
 createPayment(d,cb){window.__created=(window.__created||0)+1;return Promise.resolve(cb.onReadyForServerApproval("pay_1")).catch(()=>{});}};`;
const BACK = "dusengimana-github-io.onrender.com";

async function mk(browser, config, approve) {
  const ctx = await browser.newContext({ userAgent: PIUA });
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", e => errs.push(e.message));
  const calls = [];
  await page.route("**/*", async r => {
    const u = new URL(r.request().url());
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (u.hostname === "sdk.minepi.com") return r.fulfill({ contentType: "application/javascript", body: sdk });
    if (u.hostname === BACK) {
      calls.push(r.request().method() + " " + u.pathname);
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      const j = (b, status = 200) => r.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(b) });
      if (u.pathname === "/api/verify") return j({ verified: true, uid: "u1", username: "alice" });
      if (u.pathname === "/api/config") return j(config);
      if (u.pathname === "/api/payments/approve") return j(approve.body, approve.status);
      return j({}, 404);
    }
    if (u.pathname.endsWith("documents.js")) return r.fulfill({ contentType: "application/javascript", body: "window.PICIVIC_DOCS=[];" });
    if (u.pathname.endsWith("privacy.html")) return r.fulfill({ body: "x" });
    if (u.hostname.endsWith("pinet.com")) return r.fulfill({ contentType: "text/html", body: html });
    return r.abort();
  });
  await page.goto("https://apppiciviclegacy0989.pinet.com/");
  await page.waitForTimeout(900);
  /* Mainnet starts with NO projects; add one registered project and one open vote so the screens can be checked. */
  await page.evaluate(() => { registeredCountries.push({ country: "Testland", ministry: "Ministry", status: "Active", announcedCount: 1, projects: ["Well"] });
    assets.push({ id: "gp_test", country: "Testland", sector: "Water", title: "Well", apyPct: 0, minStake: 5, maxCap: 50, raised: 0, target: 200, status: "FUNDING", investors: 0, ad: { title: "t", text: "t", pool: 0 } });
    ballots.push({ id: "gb_test", country: "Testland", sector: "Water", title: "Well", budget: "200 Pi", targetPi: 200, minStake: 5, maxCap: 50, apyPct: 0, status: "VOTING", citizenVotes: 0, stateVotes: 0, closesAt: Date.now() + 3 * 86400000, ad: { title: "t", text: "t", pool: 0 } });
    activeCountry = "Testland"; renderAll(); });
  return { page, errs, calls };
}
const vis = (page, sel) => page.evaluate(s => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== "none"; }, sel);
const RW = "Gutanga Pi byahagaritswe", EN = "Contributions are temporarily paused";

(async () => {
  const browser = await chromium.launch();

  // P: server says paused
  let t = await mk(browser, { network: "mainnet", contributionsEnabled: false, paymentsStorageReady: true, pilotAutoRefund: false }, { status: 503, body: {} });
  await t.page.click("#authBtn"); await t.page.waitForTimeout(700);
  await t.page.click('.tab[data-tab="t3"]'); await t.page.waitForTimeout(200);
  ok(await vis(t.page, "#pausedBanner"), "P1 paused banner is visible on Tab 3");
  const btxt = await t.page.textContent("#pausedBanner");
  ok(btxt.includes(RW) && btxt.includes(EN), "P2 banner has BOTH the Kinyarwanda and the English message");
  const cards = await t.page.$$("#assetList .card");
  const openBtns = await t.page.$$('#assetList [data-action="openPay"]');
  const pausedBtns = await t.page.$$("#assetList button[disabled]");
  ok(cards.length > 0 && openBtns.length === 0 && pausedBtns.length === cards.length, "P3 every project card shows a disabled 'Paused' button (" + pausedBtns.length + "/" + cards.length + ")");
  await t.page.evaluate(() => { const a = assets.find(x => x.status === "FUNDING"); openPayModal(a.id); });
  await t.page.waitForTimeout(150);
  ok((await t.page.evaluate(() => $("payModal").style.display)) !== "flex", "P4 the payment window does not open");
  const toast = await t.page.textContent("#toast");
  ok(toast.includes(RW) && toast.includes(EN), "P5 a bilingual message is shown instead");
  ok(!(await t.page.evaluate(() => window.__created)), "P6 Pi.createPayment is never called");
  ok(await vis(t.page, '.tab[data-tab="t2"]'), "P7 voting tab is still available");
  await t.page.click('.tab[data-tab="t2"]'); await t.page.waitForTimeout(150);
  ok((await t.page.$$('[data-action="vote"]')).length > 0, "P8 vote buttons are still there");
  ok(t.errs.length === 0, "P9 no page errors" + (t.errs.length ? ": " + t.errs.join(" | ") : ""));

  // Q: contributions enabled -> normal
  t = await mk(browser, { network: "mainnet", contributionsEnabled: true, paymentsStorageReady: true }, { status: 200, body: { approved: true } });
  await t.page.click("#authBtn"); await t.page.waitForTimeout(700);
  await t.page.click('.tab[data-tab="t3"]'); await t.page.waitForTimeout(200);
  ok(!(await vis(t.page, "#pausedBanner")), "Q1 enabled: no banner");
  const inv = await t.page.$$('#assetList [data-action="openPay"]');
  ok(inv.length > 0, "Q2 enabled: Invest buttons are present");
  await t.page.evaluate(() => { const a = assets.find(x => x.status === "FUNDING"); openPayModal(a.id); });
  await t.page.waitForTimeout(150);
  ok((await t.page.evaluate(() => $("payModal").style.display)) === "flex", "Q3 enabled: payment window opens");

  // R: older server without the new fields -> not paused
  t = await mk(browser, { network: "mainnet", pilotAutoRefund: false }, { status: 200, body: { approved: true } });
  await t.page.click('.tab[data-tab="t3"]'); await t.page.waitForTimeout(200);
  ok(!(await vis(t.page, "#pausedBanner")), "R1 older server: no banner, nothing is wrongly paused");

  // S: config OK but the server refuses at approval time (race) -> clear message, no scary error
  t = await mk(browser, { network: "mainnet", contributionsEnabled: true, paymentsStorageReady: true },
    { status: 503, body: { approved: false, code: "CONTRIBUTIONS_PAUSED", error: "paused" } });
  await t.page.click("#authBtn"); await t.page.waitForTimeout(700);
  await t.page.click('.tab[data-tab="t3"]'); await t.page.waitForTimeout(200);
  await t.page.evaluate(() => { const a = assets.find(x => x.status === "FUNDING"); openPayModal(a.id); $("piAmt").value = assetInfo(a).minAllowed; const k = $("ackRisk"); if (k) k.checked = true; });
  await t.page.evaluate(() => confirmStake());
  await t.page.waitForTimeout(600);
  const toast2 = await t.page.textContent("#toast");
  ok(toast2.includes(RW) && toast2.includes(EN), "S1 refused at approval: bilingual paused message");
  ok(!/Payment approval error/.test(toast2), "S2 no 'Payment approval error / do not start another payment' message");
  ok((await t.page.evaluate(() => $("payModal").style.display)) !== "flex", "S3 the payment window is closed");
  ok(await vis(t.page, "#pausedBanner"), "S4 the page now shows the paused banner");
  ok(t.errs.length === 0 || t.errs.every(e => /Contributions paused/.test(e)), "S5 no unexpected page errors" + (t.errs.length ? ": " + t.errs.join(" | ") : ""));

  await browser.close();
  console.log(fails === 0 ? "\nALL PASS" : "\nFAILS: " + fails);
  process.exit(fails ? 1 : 0);
})();
