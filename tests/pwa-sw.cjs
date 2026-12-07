// サービスワーカー(sw.js)の約束を、偽のブラウザ環境で確かめる。node --test tests/pwa-sw.cjs
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const SRC = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
const ORIGIN = "https://akiyamanx.github.io";
const SCOPE = ORIGIN + "/hw-parts-calculator/";

function makeEnv(opt) {
    opt = opt || {};
    const listeners = {};
    const stores = new Map(); // cacheName -> Map(url -> Response-like)
    for (const n of opt.existingCaches || []) stores.set(n, new Map());
    let online = opt.online !== false;
    const fetched = [];
    function mkRes(body, init) { init = init || {}; return { ok: init.status ? init.status < 400 : true, status: init.status || 200, type: "basic", redirected: false, body, clone() { return this; } }; }
    const cachesApi = {
        async open(name) { if (!stores.has(name)) stores.set(name, new Map()); const m = stores.get(name); return {
            async put(k, v) { m.set(typeof k === "string" ? k : k.url, v); },
            async match(k) { return m.get(typeof k === "string" ? k : k.url) || (k.url && [...m.keys()].find((x) => x.split("?")[0] === k.url.split("?")[0]) && m.get([...m.keys()].find((x) => x.split("?")[0] === k.url.split("?")[0]))) || undefined; }
        }; },
        async keys() { return [...stores.keys()]; },
        async delete(n) { return stores.delete(n); }
    };
    class FakeRequest { constructor(input, init) { const r = typeof input === "string" ? { url: input, method: "GET", mode: "cors", headers: new Map() } : input; this.url = r.url; this.method = r.method || "GET"; this.mode = r.mode; this.headers = r.headers || new Map(); this.cacheMode = (init && init.cache) || r.cacheMode; } }
    const self = {
        location: new URL(SCOPE + "sw.js"),
        registration: { scope: SCOPE },
        clients: { claim: async () => { self._claimed = true; } },
        skipWaiting: async () => { self._skipped = true; },
        addEventListener(t, f) { listeners[t] = f; },
        _claimed: false, _skipped: false
    };
    const ctx = vm.createContext({
        self, caches: cachesApi, URL, Request: FakeRequest, Promise, console,
        fetch: async (req) => { fetched.push({ url: req.url, cache: req.cacheMode }); if (!online) throw new TypeError("offline"); const body = (opt.bodies && opt.bodies[req.url]) || "NET:" + req.url; return mkRes(body, { status: (opt.statuses && opt.statuses[req.url]) || 200 }); }
    });
    vm.runInContext(SRC, ctx);
    return {
        self, stores, fetched, setOnline(v) { online = v; },
        async fire(type) { let p; listeners[type]({ waitUntil(x) { p = x; } }); await p; },
        fetchEvent(url, extra) {
            const req = Object.assign({ url, method: "GET", mode: "cors", headers: new Map() }, extra || {});
            let responded = null;
            listeners.fetch({ request: req, respondWith(p) { responded = p; } });
            return responded;
        }
    };
}

test("別オリジン(Google認証・Drive等)は respondWith しない", () => {
    const e = makeEnv();
    for (const u of ["https://accounts.google.com/gsi/client", "https://www.googleapis.com/drive/v3/files", "https://oauth2.googleapis.com/token", "https://akiyamanx.github.io.evil.example/hw-parts-calculator/x"]) {
        assert.strictEqual(e.fetchEvent(u), null, u);
    }
});

test("POSTなど GET 以外・Rangeは扱わない", () => {
    const e = makeEnv();
    assert.strictEqual(e.fetchEvent(SCOPE + "hw-parts-calculator.html", { method: "POST" }), null);
    assert.strictEqual(e.fetchEvent(SCOPE + "x.png", { headers: new Map([["range", "bytes=0-1"]]) }), null);
});

test("同じオリジンでも、このフォルダの外(HW現調図・業務Pro など)は扱わない", () => {
    const e = makeEnv();
    for (const u of [ORIGIN + "/hw-parts-calculator-staging/hw-parts-calculator.html", ORIGIN + "/", ORIGIN + "/culochan-pro/index.html", ORIGIN + "/hw-parts-calculator-staging/", ORIGIN + "/hw-genchozu/"]) {
        assert.strictEqual(e.fetchEvent(u), null, u);
    }
});

test("フォルダの中の GET はネット優先で、毎回サーバーに確認(no-cache)する", async () => {
    const e = makeEnv();
    const p = e.fetchEvent(SCOPE + "hw-parts-calculator.html", { mode: "navigate" });
    assert.ok(p);
    const res = await p;
    assert.strictEqual(res.body, "NET:" + SCOPE + "hw-parts-calculator.html");
    assert.ok(e.fetched.length >= 1 && e.fetched[e.fetched.length - 1].cache === "no-cache");
});

test("ネットが返す新しい中身を、控えの古い中身より優先する(古い画面を出さない)", async () => {
    const url = SCOPE + "js/hw-data-sync-ui.js";
    const e = makeEnv({ bodies: { [url]: "NEW" } });
    const c = e.stores.get("hwpc-main-v2.5") || new Map();
    e.stores.set("hwpc-main-v2.5", c); c.set(url, { ok: true, status: 200, body: "OLD" });
    const res = await e.fetchEvent(url);
    assert.strictEqual(res.body, "NEW");
});

test("圏外のときだけ控えを返す。画面遷移は本体HTMLの控えにする", async () => {
    const e = makeEnv();
    await e.fire("install"); // オンラインで控えを作る
    e.setOnline(false);
    const js = await e.fetchEvent(SCOPE + "js/app-profile.js");
    assert.strictEqual(js.body, "NET:" + SCOPE + "js/app-profile.js");
    const nav = await e.fetchEvent(SCOPE + "something-new.html", { mode: "navigate" });
    assert.strictEqual(nav.body, "NET:" + SCOPE + "hw-parts-calculator.html");
    await assert.rejects(() => e.fetchEvent(SCOPE + "not-cached.json"));
});

test("サーバーエラー(5xx)のときは控えがあれば控え、404はそのまま", async () => {
    const u5 = SCOPE + "hw-parts-calculator.html", u4 = SCOPE + "nope.html";
    const e = makeEnv({ statuses: { [u5]: 503, [u4]: 404 } });
    const c = new Map(); e.stores.set("hwpc-main-v2.5", c); c.set(u5, { ok: true, status: 200, body: "CACHED" });
    assert.strictEqual((await e.fetchEvent(u5)).body, "CACHED");
    assert.strictEqual((await e.fetchEvent(u4)).status, 404);
});

test("起動時に、このアプリの古い版の控えだけ消す。ほかのアプリの控えは残す", async () => {
    const e = makeEnv({ existingCaches: ["hwpc-staging-v2.1-stg", "hwpc-staging-v2.2-stg", "hwpc-main-v2.1", "hwpc-main-v2.2", "hwpc-main-v2.3", "hwpc-main-v2.4", "hwpc-main-v2.5", "genchozu-v1", "culochan-pro-cache", "workbox-precache"] });
    await e.fire("activate");
    const keys = [...e.stores.keys()].sort();
    assert.deepStrictEqual(keys, ["culochan-pro-cache", "genchozu-v1", "hwpc-main-v2.5", "hwpc-staging-v2.1-stg", "hwpc-staging-v2.2-stg", "workbox-precache"]);
    assert.ok(e.self._claimed);
});

test("控えの名前に版が入り、画面の版表示と一致する", () => {
    const html = fs.readFileSync(path.join(ROOT, "hw-parts-calculator.html"), "utf8");
    const ver = /id="appVer"[^>]*>([^<]+)</.exec(html)[1].trim();
    const m = /const VERSION = "([^"]+)"/.exec(SRC);
    assert.strictEqual(m[1], ver);
    assert.ok(/const CACHE = CACHE_PREFIX \+ VERSION/.test(SRC));
});

test("sw.js は保存データ(localStorage等)・Googleのホストを参照しない", () => {
    assert.ok(!/localStorage|indexedDB|googleapis|accounts\.google|oauth/i.test(SRC.replace(/\/\/.*$/gm, "")));
});

test("manifest: 名前・id・scope・start_url・アイコン(192/512/maskable)", () => {
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8"));
    assert.strictEqual(m.name, "COCOMI見積り・請求書");
    assert.strictEqual(m.short_name, "COCOMI見積");
    assert.ok(m.name.indexOf("お試し") === -1 && m.id.indexOf("staging") === -1);
    assert.strictEqual(m.id, "/hw-parts-calculator/");
    assert.strictEqual(m.scope, "/hw-parts-calculator/");
    assert.ok(m.start_url.indexOf(m.scope) === 0);
    assert.strictEqual(m.display, "standalone");
    const has = (sz, purpose) => m.icons.some((i) => i.sizes === sz && i.purpose === purpose && fs.existsSync(path.join(ROOT, i.src)));
    assert.ok(has("192x192", "any") && has("512x512", "any") && has("512x512", "maskable") && has("192x192", "maskable"));
    assert.ok(!/[0-9a-z-]+\.apps\.googleusercontent\.com/i.test(JSON.stringify(m)));
});

test("index.html の転送(search/hash引き継ぎ)は変えていない", () => {
    const idx = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    assert.ok(idx.includes("location.replace('./hw-parts-calculator.html' + location.search + location.hash)"));
    assert.strictEqual(Buffer.byteLength(idx), 1598);
});
