const { chromium } = require("playwright");
const fs = require("fs");
const html = fs.readFileSync(process.env.INDEX_FILE, "utf8");
const PIUA = "Mozilla/5.0 (Linux; Android 13) PiBrowser/1.0 Chrome/120 Mobile";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const sdk = `window.Pi={init(o){window.__init=o},authenticate:async(s,cb)=>({accessToken:"tok",user:{uid:"u1",username:"alice"}}),createPayment(){}};`;
const BACK = "dusengimana-github-io.onrender.com";

async function mk(browser, url, { ua, storage } = {}) {
  const ctx = await browser.newContext({ userAgent: ua });
  if (storage) await ctx.addInitScript(s => { try { for (const k in s) localStorage.setItem(k, s[k]); } catch (e) {} }, storage);
  const page = await ctx.newPage();
  const errs = []; page.on("pageerror", e => errs.push(e.message));
  const posts = [];
  await page.route("**/*", async r => {
    const u = new URL(r.request().url());
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (u.hostname === "sdk.minepi.com") return r.fulfill({ contentType: "application/javascript", body: sdk });
    if (u.hostname === BACK) {
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      const j = (b, status = 200) => r.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(b) });
      if (r.request().method() === "POST") posts.push({ path: u.pathname, body: r.request().postData() });
      if (u.pathname === "/api/verify") return j({ verified: true, uid: "u1", username: "alice" });
      if (u.pathname === "/api/civic/me") return j({ votes: {}, checkins: {}, heirStorageEnabled: true,
        heirs: [{ id: "h_old", name: "Old Heir", rel: "Son", share: 20, qual: "Civil Eng", accType: "bank", accAddr: "BK-123456" }] });
      if (u.pathname === "/api/civic/heirs") return j({ saved: true });
      return j({}, 404);
    }
    if (u.pathname.endsWith("documents.js")) return r.fulfill({ contentType: "application/javascript", body: "window.PICIVIC_DOCS=[];" });
    if (u.pathname.endsWith("privacy.html")) return r.fulfill({ body: "x" });
    if (u.hostname === "example.test" || u.hostname.endsWith("pinet.com") || u.hostname === "dusengimana.github.io") return r.fulfill({ contentType: "text/html", body: html });
    return r.abort();
  });
  await page.goto(url); await page.waitForTimeout(500);
  return { page, errs, posts, ctx };
}
const openT6 = async page => { await page.click('.tab[data-tab="t6"]'); await page.waitForTimeout(150); };

(async () => {
  const browser = await chromium.launch();

  // ---- A: Demo (unknown host) ----
  let { page, errs } = await mk(browser, "https://example.test/");
  ok((await page.textContent("#envBadge")).toLowerCase().includes("demo"), "A0 unknown host = Demo");
  await page.click("#authBtn"); await page.waitForTimeout(400);
  await openT6(page);
  for (const id of ["bQual", "bAccType", "bAccAddr"]) ok((await page.$("#" + id)) === null, "A1 field #" + id + " is gone");
  ok((await page.$("#bName")) && (await page.$("#bRel")) && (await page.$("#bShare")), "A2 name, relationship and share fields remain");
  const bodyText = await page.textContent("body");
  ok(!/Receiving account|Visa|Mastercard|Bank account|Skills \/ Academic/i.test(bodyText), "A3 no bank/card/skills text anywhere in the page");
  ok((await page.textContent('[data-action="addHeir"]')).trim() === "Register Heir", "A4 button says 'Register Heir'");

  await page.fill("#bName", "Keza <img src=x onerror=alert(1)>"); await page.fill("#bShare", "60");
  await page.click('[data-action="addHeir"]'); await page.waitForTimeout(200);
  const list1 = await page.textContent("#bList");
  ok(/Keza/.test(list1) && /60%/.test(list1), "A5 heir added with name and 60% share");
  ok(!/Skill:|Receiving/.test(list1), "A6 heir row has no skill/account text");
  ok((await page.$("#bList img")) === null, "A7 name is escaped (no injected element)");
  await page.fill("#bName", "Second"); await page.fill("#bShare", "50");
  await page.click('[data-action="addHeir"]'); await page.waitForTimeout(200);
  ok(/Second/.test(await page.textContent("#bList")) === false, "A8 share above 100% in total is refused");
  await page.fill("#bShare", "40"); await page.click('[data-action="addHeir"]'); await page.waitForTimeout(200);
  ok(/Second/.test(await page.textContent("#bList")), "A9 exactly 100% in total is accepted");
  await page.fill("#bName", ""); await page.fill("#bShare", "1"); await page.click('[data-action="addHeir"]'); await page.waitForTimeout(100);
  ok(true, "A10 empty name does not throw"); 

  // stored heirs contain only 4 keys; no shortlist entry created for them
  const stored = await page.evaluate(() => {
    const k = Object.keys(localStorage).find(x => x.startsWith("picivic_state_v"));
    const s = JSON.parse(localStorage.getItem(k));
    const heirs = [].concat(...Object.values(s.userData).map(u => u.heirs || []));
    return { keys: [...new Set(heirs.flatMap(h => Object.keys(h)))].sort(), heirShortlist: s.shortlistRecords.filter(r => r.heirId).length };
  });
  ok(JSON.stringify(stored.keys) === JSON.stringify(["id", "name", "rel", "share"].sort()), "A11 stored heir keys = id,name,rel,share only (" + stored.keys + ")");
  ok(stored.heirShortlist === 0, "A12 no job-shortlist entry is auto-created for heirs");

  // certificates
  await page.evaluate(() => { window.__docs = []; window.docShow = (h) => window.__docs.push(h); });
  await page.evaluate(() => { const u = ud(); certHeir(u.heirs[0].id); certOwner && certOwner(); });
  const docs = await page.evaluate(() => window.__docs);
  ok(docs.length >= 1, "A13 certificates still build (" + docs.length + ")");
  ok(docs.every(d => !/Receiving account|Visa|Bank account/i.test(d)), "A14 certificates have no account column");
  ok(docs.every(d => !/undefined|NaN/.test(d)), "A15 certificates have no 'undefined'/'NaN'");
  ok(errs.length === 0, "A16 no page errors" + (errs.length ? ": " + errs.join(" | ") : ""));

  // ---- B: old saved data on this device is scrubbed ----
  const old = {
    ballots: null, assets: null, registeredCountries: null,
    shortlistRecords: [{ name: "Sample", country: "Rwanda", project: "p", skill: "x", role: "r", status: "s" },
                       { heirId: "h_x", owner: "demo:alice", name: "Heir (Son)", skill: "Civil Eng", role: "Priority Project Specialist (Civil Eng)", status: "s" }],
    portfolioStore: {},
    userData: { "demo:duseismael_demo": { votes: {}, checkins: {}, heirs: [{ id: "h_x", name: "Old", rel: "Son", qual: "Civil Eng", share: 30, accType: "card", accAddr: "1234" }] } },
    credited: []
  };
  const oldStr = JSON.stringify(old, (k, v) => v === null ? undefined : v);
  const b = await mk(browser, "https://example.test/", {});
  // find the real key then preload and reload
  const key = await b.page.evaluate(() => stateKey());
  await b.page.evaluate(([k, v]) => localStorage.setItem(k, v), [key, oldStr]);
  await b.page.reload(); await b.page.waitForTimeout(500);
  const after = await b.page.evaluate(k => JSON.parse(localStorage.getItem(k)), key);
  const h0 = [].concat(...Object.values(after.userData).map(u => u.heirs));
  ok(h0.length === 1 && !("qual" in h0[0]) && !("accType" in h0[0]) && !("accAddr" in h0[0]) && h0[0].name === "Old" && h0[0].share === 30, "B1 old heir keeps name/rel/share, loses qual/account");
  ok(after.shortlistRecords.every(r => !r.heirId), "B2 old auto-created heir shortlist entries removed");
  ok(b.errs.length === 0, "B3 no page errors" + (b.errs.length ? ": " + b.errs.join(" | ") : ""));

  // ---- C: Mainnet host in Pi Browser, mocked server ----
  const c = await mk(browser, "https://apppiciviclegacy0989.pinet.com/", { ua: PIUA });
  ok((await c.page.textContent("#envBadge")).toLowerCase().includes("mainnet"), "C0 pinet host = Mainnet");
  await c.page.click("#authBtn"); await c.page.waitForTimeout(900);
  await openT6(c.page);
  const listC = await c.page.textContent("#bList");
  ok(/Old Heir/.test(listC) && /20%/.test(listC), "C1 heir from the server is shown");
  ok(!/Civil Eng|BK-123456|Receiving|Skill:/.test(listC), "C2 server-sent skill/account text is NOT shown");
  await c.page.fill("#bName", "Mugabo"); await c.page.fill("#bShare", "30");
  await c.page.click('[data-action="addHeir"]'); await c.page.waitForTimeout(500);
  const hp = c.posts.filter(p => p.path === "/api/civic/heirs").map(p => JSON.parse(p.body));
  const mine = hp.find(x => x.name === "Mugabo");
  ok(!!mine, "C3 heir is sent to the server");
  ok(mine && JSON.stringify(Object.keys(mine).sort()) === JSON.stringify(["id", "name", "rel", "share"]), "C4 payload keys are exactly id,name,rel,share (" + (mine && Object.keys(mine)) + ")");
  ok(hp.every(x => !("qual" in x) && !("accType" in x) && !("accAddr" in x)), "C5 no request ever carries qual/account fields");
  ok(c.errs.length === 0, "C6 no page errors" + (c.errs.length ? ": " + c.errs.join(" | ") : ""));

  await browser.close();
  console.log(fails === 0 ? "\nALL PASS" : "\nFAILS: " + fails);
  process.exit(fails ? 1 : 0);
})();
