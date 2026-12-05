// COCOMI見積り・請求書のサービスワーカー v2.4
// 方針: 「更新したのに古い画面が残る」を作らない。
//  - このフォルダ（登録 scope）の中の同じオリジンの GET だけを扱う。Google の認証・Drive など別オリジン、POST などは一切触らない。
//  - 画面（HTML・JS・manifest・アイコン）は常にネット優先（毎回サーバーに確認）。圏外などでネットに届かないときだけ控えを使う。
//  - 控えの名前に版を入れ、この版でない古い控え（このアプリの名前のものだけ）は起動時に消す。ほかのアプリの控えは触らない。
//  - 保存データ（localStorage 等）には触らない。
"use strict";
const VERSION = "v2.4";
const CACHE_PREFIX = "hwpc-main-";
const CACHE = CACHE_PREFIX + VERSION;
const SCOPE_URL = new URL(self.registration ? self.registration.scope : "./", self.location.href);
const PRECACHE = [
  "./", "./index.html", "./hw-parts-calculator.html", "./manifest.webmanifest",
  "./js/app-profile.js", "./js/app-storage.js", "./js/hw-drive-auth.js", "./js/hw-drive-adapter.js", "./js/hw-data-sync.js", "./js/hw-data-sync-ui.js", "./opening.css", "./opening.js", "./opening-scene.js", "./opening-audio.js",
  "./icons/icon-192.png", "./icons/icon-512.png"
];

function handles(req) {
    if (req.method !== "GET") return false;
    if (req.headers && req.headers.get && req.headers.get("range")) return false;
    let u;
    try { u = new URL(req.url); } catch (e) { return false; }
    if (u.origin !== self.location.origin) return false;
    if (u.pathname.indexOf(SCOPE_URL.pathname) !== 0) return false;
    return true;
}

self.addEventListener("install", (event) => {
    event.waitUntil((async () => {
        const cache = await caches.open(CACHE);
        // 控えに入れられなくても、インストール自体は失敗させない（入れられた分だけ使う）
        await Promise.all(PRECACHE.map(async (path) => {
            try {
                const res = await fetch(new Request(new URL(path, SCOPE_URL).href, { cache: "reload" }));
                if (res && res.ok && !res.redirected) await cache.put(new URL(path, SCOPE_URL).href, res);
            } catch (e) { /* 圏外など */ }
        }));
        await self.skipWaiting();
    })());
});

self.addEventListener("activate", (event) => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names.filter((n) => n.indexOf(CACHE_PREFIX) === 0 && n !== CACHE).map((n) => caches.delete(n)));
        await self.clients.claim();
    })());
});

async function networkFirst(request) {
    const cache = await caches.open(CACHE);
    try {
        // no-cache: ブラウザの10分キャッシュを使わず、毎回サーバーに「変わっていないか」を確認する
        const res = await fetch(new Request(request, { cache: "no-cache" }));
        if (res && res.ok && res.type === "basic" && !res.redirected) {
            try { await cache.put(request.url, res.clone()); } catch (e) { /* 容量など */ }
        }
        if (res && res.status >= 500) {
            const old = await cache.match(request, { ignoreSearch: true });
            if (old) return old;
        }
        return res;
    } catch (e) {
        const hit = await cache.match(request, { ignoreSearch: true });
        if (hit) return hit;
        if (request.mode === "navigate") {
            const shell = await cache.match(new URL("./hw-parts-calculator.html", SCOPE_URL).href);
            if (shell) return shell;
        }
        throw e;
    }
}

self.addEventListener("fetch", (event) => {
    if (!handles(event.request)) return; // respondWith しない = ブラウザにそのまま任せる
    event.respondWith(networkFirst(event.request));
});
