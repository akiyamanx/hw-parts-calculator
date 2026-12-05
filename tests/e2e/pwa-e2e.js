// node pwa-e2e.js <origin+prefix e.g. http://127.0.0.1:8765/hw-parts-calculator/> [otherAppUrl] [--update <updOrigin+prefix> <updDir>]
"use strict";
const puppeteer = require("puppeteer-core");
const skipOpeningOnLoad = require("../lib/skip-opening");
const fs = require("fs");
const BASE = process.argv[2];
const OTHER = process.argv[3] && !process.argv[3].startsWith("--") ? process.argv[3] : null;
const CHROME = process.env.CHROME || "/usr/bin/google-chrome-stable";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const rec = (n, ok, d) => { results.push({ n, ok, d }); console.log((ok ? "  OK  " : "  NG  ") + n + (d ? " :: " + d : "")); };
(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, args: ["--no-sandbox", "--disable-gpu"], headless: "new" });
  const ctx = browser.defaultBrowserContext();
  const page = await ctx.newPage(); await skipOpeningOnLoad(page);
  const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
  await page.setRequestInterception(true);
  page.on("request", (rq) => { const u = rq.url(); if (/^https?:\/\/(127\.0\.0\.1|localhost|akiyamanx\.github\.io)/.test(u) || u.startsWith("data:")) rq.continue(); else rq.respond({ status: 200, contentType: "text/javascript", body: "" }); });
  // 1) index.html の転送と #gdoc= を保つ
  await page.goto(BASE + "index.html?x=1#gdoc=abc", { waitUntil: "load" }); await wait(800);
  const u1 = new URL(page.url());
  rec("index.html → hw-parts-calculator.html へ転送し、?x=1 と #gdoc=abc を保つ", u1.pathname.endsWith("/hw-parts-calculator.html") && u1.search === "?x=1" && u1.hash === "#gdoc=abc", page.url());
  // 保存データを入れる(架空)
  await page.evaluate(() => { localStorage.setItem("hwParts.workState.v1", JSON.stringify({ v: 3, materials: [], jobs: [{ id: "job-fic", site: "架空現場A" }], marker: "PWA-KEEP" })); localStorage.setItem("stgHw:genParts.docs.v1", JSON.stringify([{ id: "dfic", kind: "estimate", title: "架空" }])); });
  const before = await page.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)])));
  // 2) SW 登録・scope
  await page.goto(BASE + "hw-parts-calculator.html", { waitUntil: "load" });
  await page.evaluate(() => navigator.serviceWorker.ready); await wait(800);
  const sw = await page.evaluate(async () => { const regs = await navigator.serviceWorker.getRegistrations(); return regs.map((r) => ({ scope: r.scope, active: !!r.active, url: r.active && r.active.scriptURL })); });
  rec("サービスワーカーが有効で、scope はこのアプリのフォルダだけ", sw.length === 1 && sw[0].active && sw[0].scope === BASE && sw[0].url === BASE + "sw.js", JSON.stringify(sw));
  await page.reload({ waitUntil: "load" }); await wait(500);
  const ctl = await page.evaluate(() => !!navigator.serviceWorker.controller);
  rec("再読込後にこのページを SW が制御している", ctl);
  const cacheNames = await page.evaluate(() => caches.keys());
  rec("控え(キャッシュ)名に版が入っている", cacheNames.length === 1 && /^hwpc-main-v\d/.test(cacheNames[0]), JSON.stringify(cacheNames));
  const after = await page.evaluate(() => JSON.stringify(Object.keys(localStorage).sort().map((k) => [k, localStorage.getItem(k)])));
  rec("SW 登録・再読込のあとも保存データ(localStorage)がそのまま", before === after);
  // 3) installability
  const cdp = await page.createCDPSession();
  await cdp.send("Page.enable");
  const inst = await cdp.send("Page.getInstallabilityErrors");
  rec("Chrome のインストール可否判定: エラーなし(installable)", inst.installabilityErrors.length === 0, JSON.stringify(inst.installabilityErrors));
  const man = await cdp.send("Page.getAppManifest");
  const mj = JSON.parse(man.data || "{}");
  rec("manifest 取得・解析エラーなし", man.errors.length === 0 && !!man.data, JSON.stringify(man.errors));
  console.log("  manifest url:", man.url);
  console.log("  name:", mj.name, "| short_name:", mj.short_name, "| id:", mj.id, "| scope:", mj.scope, "| start_url:", mj.start_url, "| display:", mj.display, "| icons:", (mj.icons || []).map((i) => i.sizes + ":" + i.purpose).join(","));
  const appId = await cdp.send("Page.getAppId").catch((e) => ({ err: String(e.message || e) }));
  console.log("  appId:", JSON.stringify(appId));
  // 4) 別アプリ(同じオリジンの別フォルダ)は制御されない
  if (OTHER) {
    const p2 = await ctx.newPage(); await skipOpeningOnLoad(p2); await p2.goto(OTHER, { waitUntil: "load" }); await wait(500);
    const c2 = await p2.evaluate(async () => ({ controller: !!navigator.serviceWorker.controller, regs: (await navigator.serviceWorker.getRegistrations()).map((r) => r.scope) }));
    rec("同じオリジンの別アプリのページは、この SW に制御されない", !c2.controller && c2.regs.every((s) => s === BASE), JSON.stringify(c2));
    const keep = await p2.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((k) => k === "hwParts.workState.v1")));
    console.log("  (別アプリから同じオリジンの保存データが見える=ブラウザの仕様 / キー:", keep, ")");
    await p2.close();
  }
  // 5) 圏外: ネットを切って再読込 → 控えで起動、保存データも読める
  await page.setOfflineMode?.(true).catch(() => {});
  await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
  let offOk = false, offTitle = "";
  try { await page.reload({ waitUntil: "load", timeout: 15000 }); offTitle = await page.title(); offOk = /見積り|HW部材|お試し/.test(offTitle); } catch (e) { offTitle = "ERR " + e.message; }
  rec("圏外(オフライン)でも、控えから画面が開く", offOk, offTitle);
  const dataOff = await page.evaluate(() => (localStorage.getItem("hwParts.workState.v1") || "").includes("PWA-KEEP"));
  rec("圏外でも保存データが残っている", dataOff);
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  rec("ページエラーなし", errs.length === 0, errs.join(" | "));
  await browser.close();
  const ng = results.filter((r) => !r.ok);
  console.log("\n" + (results.length - ng.length) + "/" + results.length + " OK");
  process.exit(ng.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
