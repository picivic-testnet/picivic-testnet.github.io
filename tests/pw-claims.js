const { chromium } = require("playwright");
const fs = require("fs");
const html = fs.readFileSync(process.env.INDEX_FILE, "utf8");
const PIUA = "Mozilla/5.0 (Linux; Android 13) PiBrowser/1.0 Chrome/120 Mobile";
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const sdk = `window.Pi={init(){},authenticate:async()=>({accessToken:"tok",user:{uid:"u1",username:"alice"}}),createPayment(){}};`;
async function mk(browser, host, back, cfg, ua) {
  const ctx = await browser.newContext({ userAgent: ua }); const page = await ctx.newPage(); const errs = []; page.on("pageerror", e => errs.push(e.message));
  await page.route("**/*", async r => {
    const u = new URL(r.request().url()); const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (u.hostname === "sdk.minepi.com") return r.fulfill({ contentType: "application/javascript", body: sdk });
    if (u.hostname === back) { if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      if (u.pathname === "/api/verify") return r.fulfill({ contentType: "application/json", headers: cors, body: JSON.stringify({ verified: true, uid: "u1", username: "alice" }) });
      if (u.pathname === "/api/config") return r.fulfill({ contentType: "application/json", headers: cors, body: JSON.stringify(cfg) });
      return r.fulfill({ status: 404, contentType: "application/json", headers: cors, body: "{}" }); }
    if (u.pathname.endsWith("documents.js")) return r.fulfill({ contentType: "application/javascript", body: "window.PICIVIC_DOCS=[];" });
    if (u.pathname.endsWith("privacy.html")) return r.fulfill({ body: "x" });
    if (u.hostname === host) return r.fulfill({ contentType: "text/html", body: html });
    return r.abort();
  });
  await page.goto("https://" + host + "/"); await page.waitForTimeout(800); return { page, errs };
}
const BAD = [/\bAPY\b/i, /\d(\.\d+)?\s*%\s*(Est\.\s*)?yield/i, /Declared yield/i, /lifelong|lifetime/i, /certificate of investment/i, /plus the yield/i, /shortlisted first/i, /Heritage Vault/i, /inherited (income|returns|yield)/i, /OFFICIAL APPLICATION RECORD/];
const allText = p => p.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll("script,style").forEach(x => x.remove()); return c.innerHTML.replace(/no inherited returns/g, "").replace(/data:image[^"')]+/g, "") + document.head.querySelector("title").textContent.replace(/Generational Wealth/g, ""); });
(async () => {
  const browser = await chromium.launch();
  for (const [name, host, back, cfg, ua] of [
    ["Demo", "example.test", "x", {}, "Mozilla/5.0 Chrome/120"],
    ["Testnet", "appciviclegacy1588.pinet.com", "picivic-testnet-backend.onrender.com", { contributionsEnabled: true, paymentsStorageReady: true }, PIUA],
    ["Mainnet", "appciviclegacy0989.pinet.com", "dusengimana-github-io.onrender.com", { contributionsEnabled: false, paymentsStorageReady: true }, PIUA]]) {
    const { page, errs } = await mk(browser, host, back, cfg, ua);
    await page.click("#authBtn").catch(() => {}); await page.waitForTimeout(600);
    const txt = await allText(page);
    for (const re of BAD) ok(!re.test(txt), name + ": page has no " + re);
    // visit every tab, check yield columns/cards are gone
    for (const t of ["t3", "t5", "t7"]) { await page.evaluate(id => openTab(id), t); await page.waitForTimeout(80); }
    ok(!/Est\. Yield|Pi \/ day|Pi \/ month|Yield \/ (day|month|year)/.test(await allText(page)), name + ": no yield columns");
    const hidden = await page.evaluate(() => getComputedStyle(document.querySelector('.tab[data-tab="t6"]')).display === "none");
    if (name === "Mainnet") {
      ok(hidden, "Mainnet: heirs tab hidden");
      await page.evaluate(() => openTab("t6"));
      ok(await page.evaluate(() => !document.querySelector("#t6").classList.contains("active")), "Mainnet: tab 6 cannot open");
      ok(await page.evaluate(() => { const b = document.getElementById("claimsBox"); return getComputedStyle(b.parentElement).display === "none"; }), "Mainnet: claims/heirs boxes hidden");
    } else {
      ok(!hidden, name + ": family records tab visible (research demo)");
      await page.evaluate(() => openTab("t6"));
      const t6 = await page.textContent("#t6");
      ok(/Research demo only/.test(t6) && /not a will/i.test(t6) && /no priority/i.test(t6), name + ": research-demo and no-job-priority wording");
    }
    ok(errs.length === 0, name + ": no page errors " + errs.join("|"));
    if (name !== "Mainnet") {
      // records
      await page.evaluate(() => { window.__d = []; window.docShow = h => window.__d.push(h); });
      const out = await page.evaluate(() => {
        const u = ud(); u.heirs.push({ id: "h1", name: "Kid", rel: "Son", share: 40 });
        const a = assets[0]; portfolio.positions.push({ assetId: a.id, title: a.title, staked: 10, pending: 0 });
        certInvest(a.id); certOwner(); certHeir("h1"); return window.__d;
      });
      ok(out.length === 3, name + ": 3 records build");
      const joined = out.join("\n").replace(/data:image[^"')]+/g, "");
      for (const re of [/yield/i, /CERTIFICATE/, /Heritage Vault/, /Declared yield/]) ok(!re.test(joined), name + ": records have no " + re);
      ok(/CONTRIBUTION RECORD/.test(joined) && /No return/i.test(joined) && /DEMONSTRATION: the signature and stamp show the design/.test(joined) && /NOT A(N OFFICIAL)? DOCUMENT/.test(joined), name + ": records say contribution record, no return, and that the stamp is a demonstration of an unofficial document");
      ok(!/undefined|NaN/.test(joined), name + ": records have no undefined/NaN");
    }
  }
  console.log(fails ? "FAILURES: " + fails : "ALL PASS"); await browser.close(); process.exit(fails ? 1 : 0);
})();
