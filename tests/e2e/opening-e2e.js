#!/usr/bin/env node
// 本番の起動オープニング（v2.5: はじめの画面→タップ）。起動毎・スキップ・失敗時は即アプリ・reduced-motion。音まわりの確認は opening-sound-e2e.js。データは触らない（架空値のみ）。
"use strict";
const puppeteer = require("puppeteer-core");
const http = require("http");
const fs = require("fs");
const path = require("path");
const CHROME = process.env.CHROME || "/usr/bin/google-chrome-stable";
const ROOT = path.resolve(__dirname, "../..");
const PORT = Number(process.env.PORT || 8789);
const PREFIX = "/hw-parts-calculator";
const URL_APP = "http://127.0.0.1:" + PORT + PREFIX + "/hw-parts-calculator.html";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (n, c, d) => { if (c) console.log("  OK  " + n); else { failures.push(n + (d ? " :: " + d : "")); console.log("  NG  " + n + (d ? " :: " + d : "")); } };
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png" };
function startServer() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1");
    let rel = decodeURIComponent(u.pathname);
    if (rel.indexOf(PREFIX + "/") === 0) rel = rel.slice(PREFIX.length); else if (rel === PREFIX) rel = "/index.html";
    if (rel.endsWith("/")) rel += "index.html";
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, data) => {
      if (err) { res.writeHead(404); return res.end("not found"); }
      res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-store" });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(PORT, "127.0.0.1", () => resolve(server)));
}

(async () => {
  const files = ["opening.js", "opening-scene.js", "opening-audio.js", "opening.css", "sw.js"];
  for (const f of files) check("ファイルがある: " + f, fs.existsSync(path.join(ROOT, f)));
  const joined = files.map((f) => fs.readFileSync(path.join(ROOT, f), "utf8")).join("\n");
  check("オープニング一式に CDN / 外部 URL が無い（SVG の名前空間だけ除く）", !/https?:\/\//.test(joined.split("http://www.w3.org/2000/svg").join("")));
  check("映像は Canvas 2D", fs.readFileSync(path.join(ROOT, "opening-scene.js"), "utf8").includes("getContext('2d')"));
  const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  for (const f of ["./opening.js", "./opening-scene.js", "./opening-audio.js", "./opening.css"]) check("SW の控えに " + f, sw.includes('"' + f + '"'));
  check("SW の版は v2.5", sw.includes('VERSION = "v2.5"'));
  const html = fs.readFileSync(path.join(ROOT, "hw-parts-calculator.html"), "utf8");
  check("scene→audio→opening の順で読む", (() => { const a = html.indexOf("opening-scene.js"), b = html.indexOf("opening-audio.js"), c = html.indexOf("opening.js"); return a > 0 && a < b && b < c; })());
  check("保存キー・同期の読み込みは変えていない", html.includes('src="js/app-storage.js"') && html.includes('src="js/hw-data-sync-ui.js"') && html.includes("hwParts.workState.v1"));

  const server = await startServer();
  const browser = await puppeteer.launch({ executablePath: CHROME, args: ["--no-sandbox", "--disable-gpu"], headless: "new" });
  const snapshot = (page) => page.evaluate(() => JSON.stringify(Object.keys(localStorage).filter((k) => k.indexOf("opening.sound") < 0).sort().map((k) => [k, localStorage.getItem(k)])));  // 音の記憶キー以外が変わらないことを見る

  // 1) 通常: オープニング → スキップ → モード選択で操作できる。音なし。保存データは変えない
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  page.on("pageerror", (e) => failures.push("pageerror " + e));
  await page.setViewport({ width: 412, height: 915, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument(() => {
    window.__audioCtxCount = 0;
    ["AudioContext", "webkitAudioContext"].forEach((n) => { const C = window[n]; if (C) window[n] = function () { window.__audioCtxCount++; return new C(...arguments); }; });
  });
  await page.goto(URL_APP, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#op-start", { timeout: 10000 });
  await page.evaluate(() => { localStorage.setItem("hwParts.workState.v1", JSON.stringify({ v: 3, materials: [], jobs: [{ id: "job-fic", site: "架空現場A" }] })); });
  const before = await snapshot(page);
  const mid = await page.evaluate(() => ({
    label: (document.getElementById("op-start-label") || {}).textContent,
    gateUnder: document.body.classList.contains("mode-pick") && !!document.getElementById("mgHw"),
    storage: typeof AppStorage !== "undefined", sync: typeof window.HwDataSync !== "undefined" || !!document.getElementById("dataSyncPanel") || typeof AppProfile !== "undefined",
    appMode: typeof appMode !== "undefined" ? appMode : null,
    z: getComputedStyle(document.getElementById("opening-overlay")).zIndex
  }));
  check("起動するとはじめの画面（タップしてはじめる）が出る", (mid.label || "").includes("タップしてはじめる"), JSON.stringify(mid));
  check("はじめの画面の間もアプリの土台（モード選択・保存・同期の部品）が裏で起動している", mid.gateUnder && mid.storage && mid.sync && mid.appMode === "pick", JSON.stringify(mid));
  check("タップするまで音を自動再生していない（AudioContext 未生成）", (await page.evaluate(() => window.__audioCtxCount)) === 0);
  await wait(1500);
  const playing = await page.evaluate(() => !!document.getElementById("op-start"));
  check("はじめの画面はそのまま表示され続ける（勝手に消えない）", playing);
  await page.click("#op-alt");
  await page.waitForFunction(() => document.getElementById("opening-overlay").classList.contains("op-playing"), { timeout: 4000 });
  await page.click("#op-skip");
  await page.waitForFunction(() => !document.getElementById("opening-overlay"), { timeout: 8000 });
  const after = await snapshot(page);
  check("オープニングは保存データ(localStorage)を一切変えない", before === after);
  check("音なしではじめたので AudioContext は未生成", (await page.evaluate(() => window.__audioCtxCount)) === 0);
  await page.click("#mgGen");
  await wait(300);
  check("スキップ後にモード選択のボタンが押せる", await page.evaluate(() => !document.body.classList.contains("mode-pick")));
  // 再読込でも毎回出る
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("#op-start", { timeout: 10000 });
  check("起動のたびに毎回出る（再読込でも出る）", true);
  await page.click("#op-skip");
  await page.waitForFunction(() => !document.getElementById("opening-overlay"), { timeout: 8000 });
  await ctx.close();

  // 2) Canvas 2D が使えない/描画に失敗 → オープニングなしで即アプリ
  const ctx2 = await browser.createBrowserContext();
  const p3 = await ctx2.newPage();
  p3.on("pageerror", (e) => failures.push("fail-case pageerror " + e));
  await p3.setViewport({ width: 412, height: 915, deviceScaleFactor: 1 });
  await p3.evaluateOnNewDocument(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t) { if (t === "2d") return null; return g.apply(this, arguments); }; });
  await p3.goto(URL_APP, { waitUntil: "domcontentloaded" });
  await wait(600);
  const fb = await p3.evaluate(() => ({ overlay: !!document.getElementById("opening-overlay"), gate: document.body.classList.contains("mode-pick") && !!document.getElementById("mgHw") }));
  check("Canvas 2D 不可ならオープニングなしで即アプリ（覆うものが残らない）", !fb.overlay && fb.gate, JSON.stringify(fb));
  await p3.click("#mgGen"); await wait(200);
  check("その場合もアプリは普通に使える", await p3.evaluate(() => !document.body.classList.contains("mode-pick")));
  await ctx2.close();
  const ctx3 = await browser.createBrowserContext();
  const p4 = await ctx3.newPage();
  p4.on("pageerror", (e) => failures.push("render-fail pageerror " + e));
  await p4.setViewport({ width: 412, height: 915, deviceScaleFactor: 1 });
  await p4.evaluateOnNewDocument(() => { let n = 0; const g = CanvasRenderingContext2D.prototype.fillRect; CanvasRenderingContext2D.prototype.fillRect = function () { if (++n > 3) throw new Error("fake render error"); return g.apply(this, arguments); }; });
  await p4.goto(URL_APP, { waitUntil: "domcontentloaded" });
  // 描画エラーは、はじめの画面の前に出ることも、はじめたあとに出ることもある。どちらでも最後はアプリに着く
  await p4.waitForFunction(() => !document.getElementById("opening-overlay") || document.getElementById("op-start"), { timeout: 8000 });
  if (await p4.$("#op-alt")) await p4.click("#op-alt");
  await p4.waitForFunction(() => !document.getElementById("opening-overlay"), { timeout: 8000 });
  check("描画中のエラーでもオーバーレイが消えてアプリに着く", await p4.evaluate(() => document.body.classList.contains("mode-pick") && !!document.getElementById("mgHw")));
  await ctx3.close();

  // 3) reduced-motion
  const ctx4 = await browser.createBrowserContext();
  const p2 = await ctx4.newPage();
  p2.on("pageerror", (e) => failures.push("reduced pageerror " + e));
  await p2.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  await p2.setViewport({ width: 412, height: 915, deviceScaleFactor: 1 });
  await p2.goto(URL_APP, { waitUntil: "domcontentloaded" });
  await p2.waitForSelector("#op-start", { timeout: 10000 });
  await p2.click("#op-alt");
  const t0 = Date.now();
  await p2.waitForFunction(() => !document.getElementById("opening-overlay"), { timeout: 8000 });
  check("prefers-reduced-motion では短い静止表示のあと自動で進む（5秒以内）", Date.now() - t0 < 5000, String(Date.now() - t0));
  await ctx4.close();

  // 4) Esc でもスキップ
  const ctx5 = await browser.createBrowserContext();
  const p5 = await ctx5.newPage();
  await p5.setViewport({ width: 412, height: 915, deviceScaleFactor: 1 });
  await p5.goto(URL_APP, { waitUntil: "domcontentloaded" });
  await p5.waitForSelector("#op-start", { timeout: 10000 });
  await p5.keyboard.press("Escape");
  await p5.waitForFunction(() => !document.getElementById("opening-overlay"), { timeout: 5000 });
  check("Esc キーでもスキップできる", true);
  await ctx5.close();

  await browser.close();
  server.close();
  if (failures.length) { console.log("\nFAILED " + failures.length); failures.forEach((f) => console.log(" - " + f)); process.exit(1); }
  console.log("\nALL PASSED");
})().catch((e) => { console.error(e); process.exit(2); });
