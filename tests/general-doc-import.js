#!/usr/bin/env node
// 一般書類の追加。既存の genParts.docs.v1 は消さず、同じ id は足さない。
// HWのバックアップ復元は使わない。キャンセルは localStorage を変えない。
"use strict";
const puppeteer = require("puppeteer-core");
const skipOpeningOnLoad = require("./lib/skip-opening");
const path = require("path");
const fs = require("fs");
const zlib = require("zlib");

const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const ROOT = path.resolve(__dirname, "..");
const HTML = path.join(ROOT, "hw-parts-calculator.html");
const INDEX = path.join(ROOT, "index.html");
const FILE = "file://" + HTML;
const INDEX_URL = "file://" + INDEX;
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/marfeed-estimate.json"), "utf8"));
const DOC = FIXTURE.doc;
const ART = process.env.ART || "/opt/cursor/artifacts";

function b64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}
const TOKEN = "0." + b64url(Buffer.from(JSON.stringify(DOC), "utf8"));
const TOKEN_WRAP = "0." + b64url(Buffer.from(JSON.stringify({ doc: DOC }), "utf8"));
const TOKEN_DEFLATE = "1." + b64url(zlib.deflateRawSync(Buffer.from(JSON.stringify(DOC), "utf8")));
const SHARE_URL = "https://akiyamanx.github.io/hw-parts-calculator/#gdoc=" + TOKEN;
const PRICES = [2498, 2998, 2698, 679, 9998, 16980];

const HW_DOC = {
  v: 3, priceRev: "2026-10-25", savedAt: "2026-11-01T00:00:00.000Z",
  taxRate: 10, nextId: 900, catMig: 1,
  materials: [
    { id: 801, cat: "テスト", name: "架空エルボ", size: "20A", mode: "piece", price: 11, packLen: 0, qty: 7, stock: 3, cnu: "個" }
  ],
  jobs: [{ id: "job-fic", site: "架空現場A", date: "2026-11-01", items: [], total: 0 }],
  history: []
};
const GEN_MASTER = {
  v: 1, kind: "general", savedAt: "2026-01-01T00:00:00.000Z", nextId: 810,
  materials: [
    { id: 801, cat: "テスト", name: "架空エルボ", size: "20A", mode: "piece", price: 11, packLen: 0, qty: 0, cu: 1 }
  ]
};
const SETTINGS = {
  v: 1,
  company: { name: "架空工業", person: "", postal: "", address: "", tel: "", fax: "", email: "", bank: "", logo: "" },
  invoiceReg: "",
  round: "ceil"
};
const OLD_DOC = {
  id: "d-existing-fic",
  kind: "invoice",
  fromId: null,
  savedAt: "2026-06-01T00:00:00.000Z",
  title: "架空の請求",
  issueDate: "2026-06-01",
  validUntil: "",
  dueDate: "2026-07-01",
  client: { name: "架空商店", honorific: "様", contact: "", address: "" },
  lines: [{ id: "l-old", type: "labor", mid: null, name: "架空工事", size: "", unit: "式", qty: 1, price: 100, taxRate: 10 }],
  note: "架空",
  round: "floor",
  keepMe: "残す"
};
const HW_KEYS = ["hwParts.workState.v1", "hwParts.printParties.v1", "hwParts.sizeOpen.v1", "hw_price_table_v1"];

const failures = [];
function check(name, cond, detail) {
  if (cond) console.log("  OK  " + name);
  else { failures.push(name + (detail ? " :: " + detail : "")); console.log("  NG  " + name + (detail ? " :: " + detail : "")); }
}
function deepEqual(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

(async () => {
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    args: ["--no-sandbox", "--disable-gpu"],
    headless: "new"
  });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  async function boot(hash, seed) {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage(); await skipOpeningOnLoad(page);
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    const errs = [];
    page.on("pageerror", (e) => errs.push(String(e)));
    const alerts = [];
    page.on("dialog", async (d) => { alerts.push(d.message()); await d.accept(); });
    const target = hash ? (FILE + hash) : FILE;
    await page.goto(FILE, { waitUntil: "domcontentloaded" });
    if (seed) {
      await page.evaluate((s) => {
        Object.keys(s).forEach((k) => {
          if (s[k] == null) localStorage.removeItem(k);
          else localStorage.setItem(k, s[k]);
        });
      }, seed);
    }
    if (hash) {
      await page.goto("about:blank");
      await page.goto(target, { waitUntil: "domcontentloaded" });
    }
    await wait(250);
    return { ctx, page, errs, alerts };
  }
  async function dump(page) {
    return page.evaluate(() => {
      const o = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        o[k] = localStorage.getItem(k);
      }
      return o;
    });
  }
  function docsOf(store) {
    try { return JSON.parse(store["genParts.docs.v1"] || "[]"); }
    catch (e) { return null; }
  }
  function hwSame(before, after) {
    return HW_KEYS.every((k) => (before[k] || null) === (after[k] || null));
  }
  async function dlg(page) {
    await page.waitForSelector("#dlg.open", { timeout: 5000 });
    return page.evaluate(() => ({
      title: document.getElementById("dlgTitle").textContent,
      body: document.getElementById("dlgBody").innerText,
      buttons: Array.from(document.querySelectorAll("#dlgBtns button")).map((b) => b.textContent)
    }));
  }
  async function clickBtn(page, label) {
    const ok = await page.evaluate((t) => {
      const b = Array.from(document.querySelectorAll("#dlgBtns button")).find((x) => x.textContent === t);
      if (!b) return false;
      b.click();
      return true;
    }, label);
    check("button " + label, ok);
    await wait(400);
  }
  function marfeedOk(d) {
    if (!d) return "missing";
    const prices = (d.lines || []).map((l) => l.price);
    const names = (d.lines || []).map((l) => l.name);
    if (!deepEqual(prices, PRICES)) return "prices";
    if ((d.lines || []).some((l) => l.qty !== 1)) return "qty";
    if (names[0] !== DOC.lines[0].name || names.length !== 6) return "names";
    if (d.client.name !== "マーフィード" || d.client.honorific !== "御中") return "client";
    if (d.title !== DOC.title || d.round !== "floor") return "title";
    if (d.issueDate !== "2026-12-01" || d.validUntil !== "2026-12-31") return "dates";
    if (d.note !== DOC.note) return "note";
    return "";
  }

  const seedHw = {
    "hwParts.workState.v1": JSON.stringify(HW_DOC),
    "hwParts.printParties.v1": JSON.stringify({ title: "HW", to: "架空", fromName: "架空", fromAddr: "架空" }),
    "hwParts.sizeOpen.v1": "{\"1\":1}",
    "hw_price_table_v1": "{\"v\":1,\"name\":\"架空表\",\"rows\":[]}"
  };

  console.log("# share url length", SHARE_URL.length, "(soft limit 4000)");
  check("share url under 4000", SHARE_URL.length <= 4000 && SHARE_URL.length > 100);

  console.log("# 0  encoder matches the page, deflate roundtrip");
  {
    const { ctx, page, errs } = await boot("");
    const enc = await page.evaluate(async (doc) => {
      const A = window.__HW_APP__;
      const t0 = A.encodeGdocToken(doc);
      const t1 = await A.encodeGdocTokenDeflate(doc);
      const back = await A.decodeGdocToken(t0);
      const tot = A.docTotals(back);
      return { t0, t1, id: back.id, lines: back.lines.length, tot };
    }, DOC);
    check("page token matches node", enc.t0 === TOKEN);
    check("deflate token decodes in page", !!enc.t1 && enc.t1.startsWith("1."));
    const back1 = await page.evaluate(async (t) => {
      const d = await window.__HW_APP__.decodeGdocToken(t);
      return window.__HW_APP__.docTotals(d);
    }, TOKEN_DEFLATE);
    check("node deflate token totals", back1.excl === 35851 && back1.tax === 3585 && back1.incl === 39436 && back1.mode === "floor");
    check("bare token totals", enc.tot.excl === 35851 && enc.tot.tax === 3585 && enc.tot.incl === 39436);
    check("no page errors", errs.length === 0, errs.join(" | "));
    await ctx.close();
  }

  console.log("# 1  empty docs: link via index asks, then adds once and opens");
  {
    const ctx = await browser.createBrowserContext();
    const page = await ctx.newPage(); await skipOpeningOnLoad(page);
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
    const errs = [];
    page.on("pageerror", (e) => errs.push(String(e)));
    await page.goto(FILE, { waitUntil: "domcontentloaded" });
    await page.evaluate((s) => {
      Object.keys(s).forEach((k) => localStorage.setItem(k, s[k]));
      localStorage.setItem("genParts.settings.v1", JSON.stringify({
        v: 1,
        company: { name: "", person: "", postal: "", address: "", tel: "", fax: "", email: "", bank: "", logo: "" },
        invoiceReg: "",
        round: "ceil"
      }));
    }, seedHw);
    const before = await dump(page);
    await page.goto(INDEX_URL + "#gdoc=" + TOKEN, { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => location.pathname.endsWith("hw-parts-calculator.html"));
    const d = await dlg(page);
    check("index forwarded hash", page.url().includes("gdoc="));
    check("confirm title", d.title === "この見積書を追加しますか？", d.title);
    check("confirm shows client title count", d.body.includes("マーフィード 御中") && d.body.includes(DOC.title) && d.body.includes("6行"));
    check("confirm totals floor not settings ceil", d.body.includes("35,851") && d.body.includes("3,585") && d.body.includes("39,436") && d.body.includes("切り捨て"));
    check("confirm buttons", d.buttons.join(",") === "キャンセル,追加する", d.buttons.join(","));
    check("still on mode pick before confirm", await page.evaluate(() => document.body.classList.contains("mode-pick")));
    fs.mkdirSync(ART, { recursive: true });
    await page.screenshot({ path: path.join(ART, "marfeed-confirm.png") });
    const mid = await dump(page);
    check("dialog alone writes nothing", hwSame(before, mid) && !mid["genParts.docs.v1"] && mid["genParts.settings.v1"] === before["genParts.settings.v1"] && !mid["genParts.workState.v1"]);
    await clickBtn(page, "追加する");
    await page.waitForSelector("#docEd.open", { timeout: 5000 });
    const ui = await page.evaluate(() => {
      const tot = document.getElementById("deTotals").innerText;
      const prices = Array.from(document.querySelectorAll("#deLines .l-price")).map((el) => el.value);
      const names = Array.from(document.querySelectorAll("#deLines .l-name")).map((el) => el.value);
      const hon = (document.querySelector("input[name='deHon']:checked") || {}).value;
      return {
        title: document.querySelector("#deBar b").textContent,
        client: document.getElementById("deClient").value,
        hon,
        subject: document.getElementById("deTitle").value,
        round: document.getElementById("deRound").value,
        note: document.getElementById("deNote").value,
        tot, prices, names,
        mode: document.body.classList.contains("mode-general")
      };
    });
    check("editor is estimate in general mode", ui.mode && ui.title === "見積書");
    check("editor client and title", ui.client === "マーフィード" && ui.hon === "御中" && ui.subject === DOC.title && ui.round === "floor");
    check("editor note kept", ui.note === DOC.note);
    check("editor prices kept", deepEqual(ui.prices, PRICES.map(String)), ui.prices.join(","));
    check("editor names kept", ui.names[0] === DOC.lines[0].name && ui.names.length === 6);
    check("editor totals", ui.tot.includes("35,851") && ui.tot.includes("3,585") && ui.tot.includes("39,436"), ui.tot.replace(/\s+/g, " "));
    await page.screenshot({ path: path.join(ART, "marfeed-draft-top.png") });
    await page.evaluate(() => document.getElementById("deTotals").scrollIntoView({ block: "end" }));
    await wait(200);
    await page.screenshot({ path: path.join(ART, "marfeed-draft-totals.png") });
    const after = await dump(page);
    const list = docsOf(after);
    const added = list.find((x) => x.id === DOC.id);
    check("one doc stored", list.length === 1 && !marfeedOk(added), marfeedOk(added));
    check("HW keys untouched", hwSame(before, after));
    check("settings untouched (still ceil)", after["genParts.settings.v1"] === before["genParts.settings.v1"]);
    const master = JSON.parse(after["genParts.workState.v1"]);
    check("general master kept the copied row and added hand lines",
      master.materials.some((m) => m.id === 801 && m.name === "架空エルボ" && m.price === 11) &&
      master.materials.some((m) => m.name === DOC.lines[0].name && m.price === PRICES[0]));
    check("new lines are not in HW storage", !after["hwParts.workState.v1"].includes("オンダ"));
    check("no page errors", errs.length === 0, errs.join(" | "));

    console.log("# 3  same link again does not duplicate");
    await page.goto("about:blank");
    await page.goto(FILE + "#gdoc=" + TOKEN, { waitUntil: "domcontentloaded" });
    const again = await dlg(page);
    check("duplicate title", again.title === "この見積書はもう入っています", again.title);
    check("no add button", again.buttons.indexOf("追加する") < 0 && again.buttons.indexOf("閉じる") >= 0, again.buttons.join(","));
    const beforeDup = await dump(page);
    await clickBtn(page, "閉じる");
    const afterClose = await dump(page);
    check("close writes nothing", afterClose["genParts.docs.v1"] === beforeDup["genParts.docs.v1"] && hwSame(beforeDup, afterClose) && afterClose["genParts.workState.v1"] === beforeDup["genParts.workState.v1"]);
    check("still one doc", docsOf(afterClose).length === 1);

    await page.goto("about:blank");
    await page.goto(FILE + "#gdoc=" + TOKEN_DEFLATE, { waitUntil: "domcontentloaded" });
    const def = await dlg(page);
    check("deflate link also seen as duplicate", def.title === "この見積書はもう入っています", def.title);
    const wsBefore = (await dump(page))["genParts.workState.v1"];
    await clickBtn(page, "開いて見る");
    await page.waitForSelector("#docEd.open");
    const afterOpen = await dump(page);
    check("open existing does not duplicate or rewrite", afterOpen["genParts.docs.v1"] === beforeDup["genParts.docs.v1"] && docsOf(afterOpen).length === 1);
    check("open existing does not touch HW or master", hwSame(before, afterOpen) && afterOpen["genParts.workState.v1"] === wsBefore);
    await ctx.close();
  }

  console.log("# 2  existing docs stay, marfeed appended once");
  {
    const seed = Object.assign({}, seedHw, {
      "genParts.workState.v1": JSON.stringify(GEN_MASTER),
      "genParts.settings.v1": JSON.stringify(SETTINGS),
      "genParts.docs.v1": JSON.stringify([OLD_DOC]),
      "hwParts.backup.beforeGeneral.v1": "{\"at\":\"2026-01-01T00:00:00.000Z\",\"keys\":{}}"
    });
    const { ctx, page, errs } = await boot("#gdoc=" + TOKEN_WRAP, seed);
    const before = await dump(page);
    const d = await dlg(page);
    check("wrapper doc still confirms", d.title === "この見積書を追加しますか？", d.title);
    await clickBtn(page, "追加する");
    await page.waitForSelector("#docEd.open");
    const after = await dump(page);
    const list = docsOf(after);
    const old = list.find((x) => x.id === OLD_DOC.id);
    const added = list.find((x) => x.id === DOC.id);
    check("both docs, marfeed first", list.length === 2 && list[0].id === DOC.id && list[1].id === OLD_DOC.id);
    check("old doc kept including extra field", deepEqual(old, OLD_DOC));
    check("marfeed prices unchanged", !marfeedOk(added), marfeedOk(added));
    check("HW and backup and settings untouched", hwSame(before, after) && after["hwParts.backup.beforeGeneral.v1"] === before["hwParts.backup.beforeGeneral.v1"] && after["genParts.settings.v1"] === before["genParts.settings.v1"]);
    const master = JSON.parse(after["genParts.workState.v1"]);
    const elbow = master.materials.find((m) => m.id === 801);
    check("existing general material unchanged", elbow && elbow.name === "架空エルボ" && elbow.price === 11 && elbow.qty === 0);
    check("no page errors", errs.length === 0, errs.join(" | "));
    await ctx.close();
  }

  console.log("# 4  cancel writes nothing");
  {
    const { ctx, page, errs } = await boot("#gdoc=" + TOKEN, seedHw);
    const before = await dump(page);
    const d = await dlg(page);
    check("cancel path shows confirm", d.title === "この見積書を追加しますか？");
    await clickBtn(page, "キャンセル");
    await wait(200);
    const after = await dump(page);
    check("cancel localStorage identical", deepEqual(before, after));
    check("still mode pick", await page.evaluate(() => document.body.classList.contains("mode-pick")));
    check("editor not opened", await page.evaluate(() => !document.getElementById("docEd").classList.contains("open")));
    check("no page errors", errs.length === 0, errs.join(" | "));
    await ctx.close();
  }

  console.log("# 5  invalid JSON, backup file, unexpected shape are rejected");
  {
    const { ctx, page, errs } = await boot("#gdoc=0.%%%%", seedHw);
    const before = await dump(page);
    const d = await dlg(page);
    check("bad token rejected", d.title === "追加できません" && d.body.includes("追加していません"), d.body);
    await clickBtn(page, "OK");
    check("bad token writes nothing", deepEqual(before, await dump(page)));
    await ctx.close();
  }
  {
    const { ctx, page } = await boot("#gdoc=" + encodeURIComponent("{"), seedHw);
    const before = await dump(page);
    const d = await dlg(page);
    check("broken json rejected", d.title === "追加できません");
    await clickBtn(page, "OK");
    check("broken json writes nothing", deepEqual(before, await dump(page)));
    await ctx.close();
  }
  {
    const { ctx, page, alerts } = await boot("", seedHw);
    await page.click("#mgHw");
    await wait(300);
    const before = await dump(page);
    const file = path.join(__dirname, "fixtures/marfeed-estimate.json");
    const input = await page.$("#importFile");
    await input.uploadFile(file);
    await page.evaluate(() => {
      const el = document.getElementById("importFile");
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await wait(300);
    const after = await dump(page);
    check("HW backup restore rejects the draft", alerts.some((m) => m.includes("部材データが見つかりません")));
    check("backup restore did not write docs or change HW", !after["genParts.docs.v1"] && after["hwParts.workState.v1"] === before["hwParts.workState.v1"]);
    await ctx.close();
  }
  {
    const { ctx, page } = await boot("", Object.assign({}, seedHw, { "genParts.docs.v1": JSON.stringify([OLD_DOC]), "genParts.workState.v1": JSON.stringify(GEN_MASTER), "genParts.settings.v1": JSON.stringify(SETTINGS) }));
    await page.click("#mgGen");
    await wait(400);
    const before = await dump(page);
    await page.click("#genImportBtn");
    await page.waitForSelector("#gdocPaste");
    await page.evaluate(() => {
      document.getElementById("gdocPaste").value = JSON.stringify({ v: 3, materials: [{ id: 1, name: "架空" }] });
      document.getElementById("gdocCheck").click();
    });
    const d = await dlg(page);
    check("pasted backup rejected", d.title === "追加できません" && d.body.includes("バックアップ"), d.body.slice(0, 80));
    await clickBtn(page, "OK");
    const after = await dump(page);
    check("pasted backup keeps docs and HW", after["genParts.docs.v1"] === before["genParts.docs.v1"] && hwSame(before, after));
    await page.click("#genImportBtn");
    await page.waitForSelector("#gdocPaste");
    await page.evaluate(() => {
      document.getElementById("gdocPaste").value = "{\"not\":\"a doc\"";
      document.getElementById("gdocCheck").click();
    });
    const bad = await dlg(page);
    check("bad paste rejected", bad.title === "追加できません" && bad.body.includes("JSON"));
    await clickBtn(page, "OK");
    check("bad paste writes nothing", (await dump(page))["genParts.docs.v1"] === before["genParts.docs.v1"]);
    await ctx.close();
  }

  console.log("# 6  paste cancel, then file adds beside an existing doc");
  {
    const seed = Object.assign({}, seedHw, {
      "genParts.docs.v1": JSON.stringify([OLD_DOC]),
      "genParts.workState.v1": JSON.stringify(GEN_MASTER),
      "genParts.settings.v1": JSON.stringify(SETTINGS)
    });
    const { ctx, page, errs } = await boot("", seed);
    await page.click("#mgGen");
    await wait(400);
    const before = await dump(page);
    await page.click("#genImportBtn");
    await page.waitForSelector("#gdocPaste");
    await page.evaluate((text) => {
      document.getElementById("gdocPaste").value = text;
      document.getElementById("gdocCheck").click();
    }, JSON.stringify({ docs: [DOC, DOC] }));
    const dup = await dlg(page);
    check("duplicate ids inside one file rejected", dup.title === "追加できません", dup.body.slice(0, 60));
    await clickBtn(page, "OK");
    check("rejected file writes nothing", (await dump(page))["genParts.docs.v1"] === before["genParts.docs.v1"]);

    await page.click("#genImportBtn");
    await page.waitForSelector("#gdocPaste");
    const link = SHARE_URL.slice(0, 48) + "\n" + SHARE_URL.slice(48);
    await page.evaluate((text) => {
      document.getElementById("gdocPaste").value = text;
      document.getElementById("gdocCheck").click();
    }, link);
    const preview = await dlg(page);
    check("pasted link previews", preview.title === "この見積書を追加しますか？" && preview.body.includes("6行"));
    await clickBtn(page, "キャンセル");
    check("paste cancel keeps the old doc only", deepEqual(docsOf(await dump(page)), [OLD_DOC]));

    await page.click("#genImportBtn");
    await page.waitForSelector("#gdocFile");
    const input = await page.$("#gdocFile");
    await input.uploadFile(path.join(__dirname, "fixtures/marfeed-estimate.json"));
    await page.evaluate(() => {
      const el = document.getElementById("gdocFile");
      el.dispatchEvent(new Event("change", { bubbles: true }));
    });
    const fromFile = await dlg(page);
    check("file preview", fromFile.title === "この見積書を追加しますか？" && fromFile.buttons.indexOf("追加する") >= 0);
    await clickBtn(page, "追加する");
    await page.waitForSelector("#docEd.open");
    const after = await dump(page);
    const list = docsOf(after);
    check("file appends beside old doc", list.length === 2 && deepEqual(list.find((d) => d.id === OLD_DOC.id), OLD_DOC) && !marfeedOk(list.find((d) => d.id === DOC.id)));
    check("HW untouched on file import", hwSame(before, after));
    check("no page errors", errs.length === 0, errs.join(" | "));
    await ctx.close();
  }

  console.log("# 7  300 docs are not dropped to make room");
  {
    const many = [];
    for (let i = 0; i < 300; i++) many.push({ id: "d-full-" + i, kind: "estimate", title: "満杯", lines: [], client: { name: "架空" } });
    const seed = Object.assign({}, seedHw, { "genParts.docs.v1": JSON.stringify(many) });
    const { ctx, page } = await boot("#gdoc=" + TOKEN, seed);
    const before = await dump(page);
    const d = await dlg(page);
    check("full library explains the cap", d.title === "追加できません" && d.body.includes("300") && d.buttons.indexOf("追加する") < 0, d.body.slice(0, 80));
    await clickBtn(page, "閉じる");
    const after = await dump(page);
    check("full library unchanged", after["genParts.docs.v1"] === before["genParts.docs.v1"] && hwSame(before, after));
    await ctx.close();
  }

  console.log("# 8  auto-opened HW mode is not rewritten");
  {
    const seed = Object.assign({}, seedHw, {
      "appSelect.v1": JSON.stringify({ last: "hw", auto: true, savedAt: "2026-01-01T00:00:00.000Z" }),
      "genParts.workState.v1": JSON.stringify(GEN_MASTER),
      "genParts.settings.v1": JSON.stringify(SETTINGS),
      "genParts.docs.v1": JSON.stringify([OLD_DOC])
    });
    const { ctx, page } = await boot("#gdoc=" + TOKEN, seed);
    await page.waitForSelector("#dlg.open");
    const before = await dump(page);
    check("booted into HW", await page.evaluate(() => document.body.classList.contains("mode-hw")));
    check("boot did not change the HW key", before["hwParts.workState.v1"] === seed["hwParts.workState.v1"]);
    await clickBtn(page, "追加する");
    await page.waitForSelector("#docEd.open");
    const after = await dump(page);
    check("confirm from HW mode leaves HW keys", hwSame(before, after) && after["hwParts.workState.v1"] === seed["hwParts.workState.v1"]);
    check("old invoice still there", docsOf(after).some((d) => d.id === OLD_DOC.id && d.keepMe === "残す"));
    check("now in general", await page.evaluate(() => document.body.classList.contains("mode-general")));
    await ctx.close();
  }

  await browser.close();
  fs.writeFileSync(path.join(ART, "marfeed-share-url.txt"), SHARE_URL + "\nlength " + SHARE_URL.length + "\n");
  console.log("");
  console.log("SHARE_URL_LENGTH " + SHARE_URL.length);
  if (failures.length) {
    console.log("FAILED", failures.length);
    failures.forEach((f) => console.log(" - " + f));
    process.exit(1);
  }
  console.log("ALL PASSED");
})().catch((e) => { console.error(e); process.exit(1); });
