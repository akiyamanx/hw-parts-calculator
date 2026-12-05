// 更新しても古い画面が残らないか: サーバーの中身を書き換えて、普通の移動(goto)で新しい中身になるかを見る(max-age=600のサーバー)。
"use strict";
const puppeteer = require("puppeteer-core");
const skipOpeningOnLoad = require("../lib/skip-opening"); const fs = require("fs");
const BASE = process.argv[2], DIR = process.argv[3];
const CHROME = process.env.CHROME || "/usr/bin/google-chrome-stable";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rec = (n, ok, d) => console.log((ok ? "  OK  " : "  NG  ") + n + (d ? " :: " + d : ""));
let bad = 0; const R = (n, ok, d) => { if (!ok) bad++; rec(n, ok, d); };
(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, args: ["--no-sandbox", "--disable-gpu"], headless: "new" });
  let page;
  const open = async () => { if (page) await page.close(); page = await browser.newPage(); await skipOpeningOnLoad(page); await page.setRequestInterception(true);
    page.on("request", (rq) => { const u = rq.url(); if (/^https?:\/\/(127\.0\.0\.1|localhost|akiyamanx\.github\.io)/.test(u) || u.startsWith("data:")) rq.continue(); else rq.respond({ status: 200, contentType: "text/javascript", body: "" }); }); return page; };
  await open();
  const html = DIR + "/hw-parts-calculator.html", js = DIR + "/js/app-storage.js";
  const html0 = fs.readFileSync(html, "utf8"), js0 = fs.readFileSync(js, "utf8");
  try {
    await page.goto(BASE + "hw-parts-calculator.html", { waitUntil: "load" }); await page.evaluate(() => navigator.serviceWorker.ready); await wait(600);
    await page.goto(BASE + "hw-parts-calculator.html", { waitUntil: "load" });
    const mk = () => page.evaluate(() => (document.querySelector('meta[name="x-mark"]') || {}).content || "(なし)"); const t0 = await mk();
    // v2 を公開したことにする
    fs.writeFileSync(html, html0.replace("<title>COCOMI見積り・請求書</title>", "<meta name=\"x-mark\" content=\"UPDATED-A\"><title>COCOMI見積り・請求書</title>"));
    fs.writeFileSync(js, js0 + "\nwindow.__JS_MARK = 'UPDATED-A';\n");
    await open(); await page.goto(BASE + "hw-parts-calculator.html", { waitUntil: "load" }); await wait(300);
    const t1 = await mk(); const m1 = await page.evaluate(() => window.__JS_MARK || "");
    R("SWあり: 普通の移動で、すぐ新しい HTML が出る", t1.includes("UPDATED-A"), t0 + " → " + t1);
    R("SWあり: 新しい JS も出る", m1 === "UPDATED-A", m1);
    // 圏外 → 直前に見た(新しい)中身が控えから出る
    await open(); const cdp = await page.createCDPSession(); await cdp.send("Network.enable");
    await cdp.send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
    await page.goto(BASE + "hw-parts-calculator.html", { waitUntil: "load", timeout: 15000 }); const t2 = await mk();
    R("圏外: 控えは『最後に見えた新しい版』(古い版ではない)", t2.includes("UPDATED-A"), t2);
    await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    // 対照: SW を外して控えを消すと、同じサーバー(max-age=600)で古い画面が出ることがある
    await page.evaluate(async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); });
    fs.writeFileSync(html, html0.replace("<title>COCOMI見積り・請求書</title>", "<meta name=\"x-mark\" content=\"UPDATED-B\"><title>COCOMI見積り・請求書</title>"));
    await open(); await page.goto(BASE + "hw-parts-calculator.html", { waitUntil: "load" });
    const t3 = await mk();
    console.log("  (対照: SWを外し控えを消した普通の移動 → サーバーはB、画面は", t3, "。A=古い画面が残る/ B=新しい)");
  } finally { fs.writeFileSync(html, html0); fs.writeFileSync(js, js0); await browser.close(); }
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
