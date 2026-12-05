// node shots.js <baseUrl(…/hw-parts-calculator.html)> <outDir> <prefix> [--check]
// 架空データだけ。各画面で、固定/重ね表示が画面のボタン・入力欄を隠していないか確認し、スクリーンショットを撮る。
"use strict";
const puppeteer = require("puppeteer-core");
const skipOpeningOnLoad = require("../lib/skip-opening");
const fs = require("fs"), path = require("path");
const [BASE, OUT, PREFIX] = [process.argv[2], process.argv[3], process.argv[4] || "stg"];
fs.mkdirSync(OUT, { recursive: true });
const CHROME = process.env.CHROME || "/usr/bin/google-chrome-stable";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const HW = { v: 3, priceRev: "2026-10-25", savedAt: "2026-11-01T00:00:00.000Z", taxRate: 10, nextId: 900, catMig: 1,
  materials: [
    { id: 801, cat: "テスト", name: "架空エルボ", size: "20A", mode: "piece", price: 11, packLen: 0, qty: 7, stock: 3, cnu: "個" },
    { id: 802, cat: "テスト", name: "架空パイプ", size: "1m", mode: "length", price: 22, packLen: 10, qty: 1.5, cnu: "m" } ],
  jobs: [{ id: "job-fic", site: "架空現場A", date: "2026-11-01", items: [], total: 0 }], history: [] };
const results = [];
function rec(name, ok, detail) { results.push({ name, ok, detail }); console.log((ok ? "  OK  " : "  NG  ") + name + (detail ? " :: " + detail : "")); }

// 画面の中の、見えているボタン・入力欄が、別の要素(固定の帯・パネルなど)で隠れていないか
function coverCheck(page, scopeSel, oursOnly) {
  return page.evaluate((scopeSel, oursOnly) => {
    const scopes = [...document.querySelectorAll(scopeSel)].filter((e) => { const cs = getComputedStyle(e); return cs.display !== "none" && cs.visibility !== "hidden"; });
    const bad = []; let n = 0;
    const vw = innerWidth, vh = innerHeight;
    for (const sc of scopes) for (const el of sc.querySelectorAll("button,a[href],input:not([type=hidden]),select,textarea")) {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      const cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden") continue;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      if (cx < 0 || cy < 0 || cx > vw || cy > vh) continue;
      // 隠れた祖先(スクロール領域の外)は除く
      let clipped = false;
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p);
        if (/(auto|scroll|hidden)/.test(o.overflowY + o.overflowX)) { const pr = p.getBoundingClientRect(); if (cx < pr.left || cx > pr.right || cy < pr.top || cy > pr.bottom) { clipped = true; break; } }
      }
      if (clipped) continue;
      n++;
      const top = document.elementFromPoint(cx, cy);
      const ours = top && top.closest && top.closest("#dataSyncPanel,#dataSyncToast,.dataSyncPill,#stagingBanner");
      if (top && !(top === el || el.contains(top) || top.contains(el)) && (!oursOnly || ours)) bad.push((el.id || el.className || el.tagName).toString().slice(0, 30) + " ← " + ((top && (top.id || top.className || top.tagName)) + "").slice(0, 40));
    }
    return { n, bad: bad.slice(0, 8) };
  }, scopeSel, oursOnly);
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: CHROME, args: ["--no-sandbox", "--disable-gpu"], headless: "new" });
  for (const [vw, vh] of [[375, 812], [768, 1024]]) {
    console.log("# viewport " + vw);
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage(); await skipOpeningOnLoad(page);
    await page.setViewport({ width: vw, height: vh, deviceScaleFactor: 1 });
    const dialogs = []; page.on("dialog", (d) => { dialogs.push(d.message().slice(0, 60)); d.dismiss().catch(() => {}); });
    const errs = []; page.on("pageerror", (e) => errs.push(String(e)));
    // Google へは行かない(架空の環境): gsi は空のスクリプトで返す
    await page.setRequestInterception(true);
    page.on("request", (rq) => { const u = rq.url(); if (/^https?:\/\/(127\.0\.0\.1|localhost|akiyamanx\.github\.io)/.test(u)) rq.continue(); else if (u.startsWith("data:")) rq.continue(); else rq.respond({ status: 200, contentType: "text/javascript", body: "" }); });
    await page.goto(BASE); await wait(300);
    await page.evaluate((hw) => { localStorage.setItem("hwParts.workState.v1", JSON.stringify(hw)); localStorage.setItem("hwParts.printParties.v1", JSON.stringify({ title: "架空の集計タイトル", to: "架空の宛先", fromName: "架空の発行元", fromAddr: "架空の住所" })); }, HW);
    await page.reload({ waitUntil: "domcontentloaded" }); await wait(500);
    const shot = async (name) => { await page.screenshot({ path: path.join(OUT, `${PREFIX}-${vw}-${name}.png`) }); };
    const S = async (name, scope, fn, oursOnly) => { if (fn) await fn(); await wait(250); if (scope === "PANEL") { const r = await page.evaluate(() => { const e = document.getElementById("dataSyncPanel"); if (!e || e.hidden) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, vw: innerWidth, vh: innerHeight }; }); rec(`${vw} ${name}: パネルが画面の中に収まる`, !!r && r.l >= 0 && r.t >= 0 && r.r <= r.vw && r.b <= r.vh, JSON.stringify(r)); await shot(name); return; } const c = await coverCheck(page, scope, oursOnly); rec(`${vw} ${name}: ボタン${c.n}個が隠れていない`, c.n > 0 && c.bad.length === 0, c.bad.join(" | ")); await shot(name); };
    const noFixedPill = await page.evaluate(() => !document.getElementById("dataSyncBar") && [...document.querySelectorAll(".dataSyncPill")].every((p) => { for (let e = p; e && e !== document.documentElement; e = e.parentElement) if (/fixed|sticky/.test(getComputedStyle(e).position)) { if (e.id === "modeGate") continue; return false; } return true; }));
    rec(`${vw} 同期の帯(#dataSyncBar)は無く、同期ボタンは固定表示ではない`, noFixedPill);
    const banner = await page.evaluate(() => { const b = document.getElementById("stagingBanner"); return b ? b.offsetHeight : 0; });
    console.log("  (橙帯の高さ " + banner + "px)");

    await S("01-mode-gate", "#modeGate");
    await S("02-mode-gate-panel-off", "PANEL", async () => { await page.click("#dataSyncPillGate"); });
    await page.keyboard.press("Escape");
    // 接続済みの偽の Drive に切り替える（架空）
    await page.evaluate(() => {
      HwDriveAuth.state = () => ({ connected: true, email: "x", hasClientId: true });
      window.__failDrive = false;
      HwDriveAuth.appdataRequest = async (url, opt, consume) => {
        if (window.__failDrive) { const e = new Error("net"); e.code = "network"; throw e; }
        if (opt && (opt.method === "POST" || opt.method === "PATCH")) return consume(new Response(JSON.stringify({ id: "fakefile000001" })));
        return consume(new Response(JSON.stringify({ files: [] })));
      };
    });
    await page.click("#mgHw"); await wait(500);
    await S("03-hw-home", "header,.viewbar,.toolbar,#genDocs,.totalbar");
    await page.evaluate(() => HwDataSyncUI.syncNow()); await wait(600);
    await S("04-hw-home-synced", "header,.viewbar,.toolbar,#genDocs,.totalbar");
    await S("05-hw-home-panel-synced", "PANEL", async () => { await page.click("#dataSyncPillHdr"); });
    await page.keyboard.press("Escape");
    await page.evaluate(() => { window.__failDrive = true; return HwDataSyncUI.syncNow(); }); await wait(500);
    await S("06-hw-home-sync-error", "header,.viewbar,.toolbar,#genDocs,.totalbar");
    await S("07-hw-home-error-panel", "PANEL", async () => { await page.click("#dataSyncPillHdr"); });
    await page.keyboard.press("Escape");
    await page.evaluate(() => { window.__failDrive = false; return HwDataSyncUI.syncNow(); }); await wait(500);
    await S("08-hw-stock", "header,.viewbar,.toolbar,#genDocs,.totalbar", async () => { await page.click("#segStock"); });
    await S("09-hw-count-sheet", "#countView", async () => { await page.evaluate(() => document.getElementById("countSheetBtn").click()); });
    await page.click("#csClose"); await wait(200);
    await page.click("#segCollect"); await wait(200);
    await S("09b-hw-past-jobs", "#sheet", async () => { await page.evaluate(() => document.getElementById("jobsBtn").click()); });
    await page.evaluate(() => document.getElementById("sheetClose").click()); await wait(200);
    await S("10-hw-print-preview", "#printView", async () => { await page.evaluate(() => { const pv = document.getElementById("printView"); document.getElementById("makePvBtn").click(); if (!pv.classList.contains("open") && typeof buildPrintView === "function") { buildPrintView(); pv.classList.add("open"); pv.scrollTop = 0; } }); });
    await page.evaluate(() => document.getElementById("pvClose").click()); await wait(200);
    // 一般モード
    await page.click("#modeBackBtn"); await wait(300);
    await page.click("#mgGen"); await wait(600);
    await S("11-general-list", "header,.viewbar,.toolbar,#genDocs,.totalbar");
    await S("12-general-settings", "#genSet", async () => { await page.click("#genSetBtn"); });
    await page.click("#gsClose"); await wait(200);
    await page.evaluate(() => {
      const A = window.__HW_APP__;
      const est = A.blankDoc("estimate"); est.title = "架空現場の工事"; est.client = { name: "架空商店", honorific: "御中", contact: "架空花子", address: "架空町2-2" };
      est.lines = [ { id: "l1", type: "material", mid: 801, name: "架空エルボ", size: "20A", unit: "個", qty: 2, price: 11, taxRate: 10 }, { id: "l2", type: "labor", mid: null, name: "工事費", size: "", unit: "式", qty: 1, price: 100, taxRate: 10 } ];
      A.setCurrent(est); A.persistCurrentDoc(); window.__est = est;
    });
    await S("13-general-list-with-doc", "header,.viewbar,.toolbar,#genDocs,.totalbar");
    await S("14-general-doc-editor-top", "#docEd", async () => { await page.evaluate(() => window.__HW_APP__.openEditor(window.__est)); });
    await page.evaluate(() => { window.__failDrive = true; return HwDataSyncUI.syncNow(); }); await wait(400);
    await S("15-general-doc-editor-sync-error", "#docEd");
    await page.evaluate(() => { window.__failDrive = false; });
    await page.evaluate(() => { document.getElementById("docEd").scrollTop = 400; }); await wait(200);
    await S("16-general-doc-editor-scrolled", "#docEd", null, true);
    await S("17-general-doc-print-preview", "#docPv", async () => { await page.evaluate(() => window.__HW_APP__.openPrint(window.__est)); });
    rec(`${vw} ページエラーなし`, errs.length === 0, errs.join(" | "));
    console.log("  (ダイアログ: " + JSON.stringify(dialogs) + ")");
    // 印刷時に同期UIが出ない
    await page.emulateMediaType("print");
    const printHidden = await page.evaluate(() => ["dataSyncPanel", "dataSyncPillHdr", "dataSyncPillGate", "dataSyncToast", "stagingBanner", "syncSlotHdr"].every((id) => { const e = document.getElementById(id); return !e || getComputedStyle(e).display === "none" || e.offsetParent === null && getComputedStyle(e).position !== "fixed" || getComputedStyle(e).display === "none"; }));
    rec(`${vw} 印刷(@media print)では同期ボタン・パネル・橙帯が出ない`, printHidden);
    await page.emulateMediaType("screen");
    await ctx.close();
  }
  await browser.close();
  const ng = results.filter((r) => !r.ok);
  console.log("\n" + (results.length - ng.length) + "/" + results.length + " OK");
  fs.writeFileSync(path.join(OUT, "..", `${PREFIX}-layout-results.json`), JSON.stringify(results, null, 1));
  process.exit(ng.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
