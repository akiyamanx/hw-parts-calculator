#!/usr/bin/env node
// 本番パス相当(接頭辞なし)で、今までの保存データが読めて消えないこと。橙帯が出ないこと。架空データのみ。
// Run: NODE_PATH=... node tests/prod-profile.js   (puppeteer-core と Chrome が必要)
"use strict";
const puppeteer = require("puppeteer-core");
const skipOpeningOnLoad = require("./lib/skip-opening");
const path = require("path");
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const FILE = process.env.U || ("file://" + path.resolve(__dirname, "../hw-parts-calculator.html"));
const HW = { v: 3, priceRev: "2026-10-25", savedAt: "2026-11-01T00:00:00.000Z", taxRate: 10, nextId: 900, catMig: 1,
  materials: [{ id: 801, cat: "テスト", name: "架空エルボ", size: "20A", mode: "piece", price: 11, packLen: 0, qty: 7, stock: 3, cnu: "個" }],
  jobs: [{ id: "job-fic", site: "架空現場A", date: "2026-11-01", items: [], total: 0 }], history: [] };
const PP = { title: "架空の集計タイトル", to: "架空の宛先", fromName: "架空の発行元", fromAddr: "架空の住所" };
const DOCS = [{ id: "d-fic", kind: "estimate", fromId: null, savedAt: "2026-11-01T00:00:00.000Z", title: "架空見積", issueDate: "2026-11-01", validUntil: "", dueDate: "", client: { name: "架空商店", honorific: "様", contact: "", address: "" }, lines: [], note: "", round: "floor" }];
const SEED = { "hwParts.workState.v1": JSON.stringify(HW), "hwParts.printParties.v1": JSON.stringify(PP), "genParts.docs.v1": JSON.stringify(DOCS), "hw_price_table_v1": "DUMMY_NOT_A_REAL_TABLE" };
const failures = [];
const check = (n, c, d) => { if (c) console.log("  OK  " + n); else { failures.push(n + (d ? " :: " + d : "")); console.log("  NG  " + n + (d ? " :: " + d : "")); } };
(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, args: ["--no-sandbox", "--disable-gpu"], headless: "new" });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const ctx = await browser.createBrowserContext(); const page = await ctx.newPage(); await skipOpeningOnLoad(page);
  const errs = []; page.on("pageerror", e => errs.push(String(e)));
  await page.goto(FILE); await wait(200);
  await page.evaluate(s => { Object.keys(s).forEach(k => localStorage.setItem(k, s[k])); }, SEED);
  await page.reload({ waitUntil: "domcontentloaded" }); await wait(500);
  const prof = await page.evaluate(() => ({ staging: AppProfile.staging, prefix: AppProfile.storagePrefix, channel: AppProfile.channel,
    banner: !!document.getElementById("stagingBanner"), title: document.title, ver: (document.getElementById("appVer") || {}).textContent, btn: (document.getElementById("dataSyncBtn") || {}).textContent }));
  check("本番扱い: 接頭辞なし・channel hw-parts-main", prof.staging === false && prof.prefix === "" && prof.channel === "hw-parts-main", JSON.stringify(prof));
  check("橙帯・お試し版タイトルなし", !prof.banner && prof.title.indexOf("お試し") === -1, prof.title);
  check("版表示は v2.4（stg なし）", prof.ver === "v2.4" && prof.ver.indexOf("stg") === -1, prof.ver);
  check("「接続して同期」がある（パネル内ボタン）", prof.btn === "接続して同期", prof.btn);
  const ui = await page.evaluate(() => ({
    bar: !!document.getElementById("dataSyncBar"),
    pill: !!document.querySelector(".dataSyncPill"),
    pillText: (document.querySelector(".dataSyncPill .dsLabel") || {}).textContent,
    top: (getComputedStyle(document.documentElement).getPropertyValue("--hw-sync-top") || "0px").trim() || "0px"
  }));
  check("同期の帯(#dataSyncBar)は無い", !ui.bar);
  check("小さな同期ボタンがあり、未接続時は「接続して同期」", ui.pill && ui.pillText === "接続して同期", JSON.stringify(ui));
  check("本番は橙帯なしで --hw-sync-top は 0px", ui.top === "0px", ui.top);
  await page.click("#mgHw"); await wait(500);
  const shown = await page.evaluate(() => document.body.innerText.indexOf("架空エルボ") !== -1 || document.body.innerText.indexOf("テスト") !== -1);
  check("HWモードで今までの部材が表示される", shown);
  await wait(3500); // 同期UIの定期チェックを一巡させる(未接続)
  const after = await page.evaluate(() => { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return o; });
  for (const k of Object.keys(SEED)) check("キー不変: " + k, after[k] === SEED[k]);
  check("stgHw: キーを作っていない", Object.keys(after).every(k => k.indexOf("stgHw:") !== 0));
  check("未接続で Drive 送信キー(トークン)を保存していない", Object.keys(after).every(k => !/token|access/i.test(k)));
  check("page error なし", errs.length === 0, errs.join(" | "));
  await ctx.close(); await browser.close();
  if (failures.length) { console.log("\nFAILED " + failures.length); failures.forEach(f => console.log(" - " + f)); process.exit(1); }
  console.log("\nALL PASSED");
})();
