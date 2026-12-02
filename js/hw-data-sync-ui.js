// [端末間の自動同期 画面] 画面を隠さない小さな「同期ボタン」（見出しの中・モード選択のカードの中）で状態を出し、押すとパネルが開く。自動で同期する。
//   いつ同期するか: Googleドライブにつないだとき・アプリに戻ったとき・変更の約2秒後・「今すぐ同期」。
//   つなぐ許可（トークン）はこの画面の中だけ。アプリを開くたびに「接続して同期」を1回押す。
//   v2.2: 画面の上に固定していた帯はやめた（書類の編集画面の上のボタンを隠していたため）。同期の中身は変えていない。
//   一度に多くの部材・集計・書類が消えたときは確認する。
// 失敗は同期ボタンを赤くして知らせる（画面の上にも下にも重ねない。ボタンのある画面に戻ると見える）。端末の保存データは消さない。ログにはコードだけ（中身・トークンは出さない）。
const HwDataSyncUI = (() => {
    function createPoller(o) {
        const base = o.baseMs || 20000, max = o.maxMs || 300000;
        let lastSig = null, pendingSig = null, interval = base, deferred = false, running = false;
        async function check() {
            if (running) return "busy";
            if (!o.isVisible() || !o.isConnected()) return "paused";
            if (o.isBusy && o.isBusy()) return "busy";
            running = true;
            try {
                if (deferred) { if (o.isEditing()) return "deferred"; lastSig = pendingSig; }
                else {
                    const r = await o.core.remoteSignature();
                    if (!r || !r.ok) { interval = Math.min(interval * 2, max); return "error"; }
                    interval = base;
                    if (r.sig === lastSig) return "same";
                    if (o.isEditing()) { deferred = true; pendingSig = r.sig; return "deferred"; }
                    lastSig = r.sig;
                }
                deferred = false;
                const res = await o.runSync();
                if (!res || !res.ok) { lastSig = null; if (res && /timeout|network|http_error|forbidden/.test(res.code || "")) interval = Math.min(interval * 2, max); return "sync_failed"; }
                return "synced";
            } finally { running = false; }
        }
        return { check, delay: () => interval, isDeferred: () => deferred, reset: () => { lastSig = null; interval = base; } };
    }

    let core = null, panel, textEl, btn, dlBtn, closeBtn, pills = [], lastFp = "", wasConnected = false, timer = null, debounce = null, lastMsg = "", lastKind = "", lastOk = "", busyNow = false;
    const MSG = {
        not_connected: "Googleドライブに未接続です。",
        local_corrupt: "この端末の保存データを読めないため、同期を止めています。",
        state_corrupt: "同期の記録を読めません。",
        backup_failed: "初回の控えを保存できないため、同期を止めています。",
        busy_local: "同期中に編集されたので、少し後でやり直します。",
        write_failed: "この端末へ書き込めませんでした（空き容量を確認）。",
        timeout: "通信に時間がかかっています。",
        auth_expired: "Googleの許可が切れました。もう一度接続してください。",
        forbidden: "Google Driveを利用できません。",
        network: "通信できませんでした。",
        http_error: "通信できませんでした。",
        unexpected: "同期できませんでした。",
        busy: ""
    };
    const WARN = {
        too_large: "データが大きすぎて、この端末の変更を送れません。",
        push_failed: "この端末の変更を送れませんでした（次に再送します）。",
        newer_version: "新しい版のアプリのデータがあります。アプリを更新してください。",
        file_invalid: "読めないファイルがありました（その分は使っていません）。",
        file_unreadable: "一部のファイルを読めませんでした。",
        records_dropped: "形式の正しくない記録を使いませんでした。"
    };
    const connected = () => { try { return typeof HwDriveAuth !== "undefined" && HwDriveAuth.state().connected; } catch (e) { return false; } };
    const hm = ms => { const d = new Date(ms); return String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0"); };
    // ---- 同期ボタン（見出しの中・モード選択のカードの中）と、押したときのパネル ----
    function pillState() {
        if (lastKind === "error") return "error";
        if (busyNow) return "busy";
        if (!connected()) return "off";
        return lastKind === "warn" ? "warn" : (lastOk ? "ok" : "wait");
    }
    function pillLabel(st) {
        if (st === "error") return "同期エラー";
        if (st === "busy") return "同期中…";
        if (st === "off") return "接続して同期";
        if (st === "warn") return "同期済み " + (lastOk || "") + " ⚠";
        if (st === "ok") return "同期済み " + lastOk;
        return "同期待ち";
    }
    function paintPills() {
        const st = pillState();
        for (const pl of pills) {
            pl.dataset.state = st;
            pl.querySelector(".dsLabel").textContent = pillLabel(st);
            pl.setAttribute("aria-label", "Googleドライブ同期: " + pillLabel(st));
        }
        if (btn) btn.textContent = connected() ? "今すぐ同期" : "接続して同期";
    }
    function placePanel(anchor) {
        if (!panel || !anchor) return;
        const vw = document.documentElement.clientWidth || window.innerWidth, vh = window.innerHeight;
        const w = Math.min(320, vw - 16);
        panel.style.width = w + "px";
        const r = anchor.getBoundingClientRect();
        let left = Math.min(Math.max(8, r.right - w), vw - w - 8);
        panel.style.left = left + "px";
        const h = panel.offsetHeight;
        let top = r.bottom + 6;
        if (top + h > vh - 8) top = Math.max(8, r.top - h - 6);
        panel.style.top = top + "px";
    }
    let panelAnchor = null;
    function openPanel(anchor) {
        if (!panel) return;
        panelAnchor = anchor || panelAnchor || pills[0] || null;
        panel.hidden = false;
        paintPills();
        placePanel(panelAnchor);
        for (const pl of pills) pl.setAttribute("aria-expanded", pl === panelAnchor ? "true" : "false");
    }
    function closePanel() {
        if (!panel || panel.hidden) return;
        panel.hidden = true;
        for (const pl of pills) pl.setAttribute("aria-expanded", "false");
    }
    function show(text, kind) {
        lastMsg = text;
        lastKind = kind || "";
        busyNow = !kind && /^同期中/.test(text);
        const m = /^同期済み (\d\d:\d\d)/.exec(text);
        if (m) lastOk = m[1];
        if (textEl) { textEl.textContent = text; textEl.dataset.kind = kind || ""; }
        if (panel) panel.dataset.kind = kind || "";
        paintPills();
        if (panel && !panel.hidden) placePanel(panelAnchor);
    }
    function isEditing() {
        if (typeof window !== "undefined" && window.HwApp && typeof window.HwApp.isEditing === "function") {
            try { if (window.HwApp.isEditing()) return true; } catch (e) { /* 下の判定へ */ }
        }
        if (typeof document === "undefined") return false;
        const a = document.activeElement;
        if (a && !(panel && panel.contains(a)) && !pills.some(pl => pl.contains(a))) {
            const tag = a.tagName;
            if (a.isContentEditable || tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && !/^(button|submit|checkbox|radio|range|file|reset|image)$/i.test(a.type || ""))) return true;
        }
        for (const id of ["dlg", "sheet", "cv", "genSet", "docEd", "docPv", "printView", "ptOv", "refPane"]) {
            const m = document.getElementById(id);
            if (m && m.classList && m.classList.contains("open")) return true;
            if (m && m.style && m.style.display && m.style.display !== "none" && id === "dlg") return true;
        }
        return false;
    }
    function keepScroll(fn) {
        const y = window.scrollY, saved = [];
        for (const el of document.querySelectorAll("body *")) if (el.scrollTop > 0) saved.push([el, el.scrollTop]);
        try { return fn(); } finally {
            const back = () => { window.scrollTo(0, y); for (const [el, t] of saved) if (el.isConnected) el.scrollTop = t; };
            back(); requestAnimationFrame(back);
        }
    }
    let toastEl = null, toastTimer = null;
    function toast(text) {
        if (!toastEl) {
            toastEl = document.createElement("div"); toastEl.id = "dataSyncToast"; toastEl.setAttribute("role", "status");
            toastEl.style.cssText = "position:fixed;left:50%;bottom:76px;transform:translateX(-50%);max-width:92vw;white-space:nowrap;padding:8px 14px;border-radius:18px;background:rgba(20,40,60,.88);color:#fff;font:13px/1.4 sans-serif;z-index:9500;pointer-events:none;transition:opacity .3s;opacity:0;";
            document.body.appendChild(toastEl);
        }
        toastEl.textContent = text; toastEl.style.opacity = "1";
        clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastEl.style.opacity = "0"; }, 2500);
    }
    function refreshApp() {
        keepScroll(() => {
            try {
                if (typeof window !== "undefined" && window.HwApp && typeof window.HwApp.refreshFromStorage === "function") window.HwApp.refreshFromStorage();
            } catch (e) { console.error("hwsync: refresh_failed"); }
        });
    }
    let deferredLocal = false;
    async function syncNow(opt, how) {
        if (!core) return null;
        if (how && how.auto && isEditing()) { deferredLocal = true; return { ok: false, code: "editing" }; }
        deferredLocal = false;
        if (!connected()) { show("自動同期: Googleドライブに未接続（この端末だけに保存中）", "warn"); return null; }
        show("同期中…", "");
        let r = await core.sync(opt);
        if (!r.ok && r.code === "mass_delete") {
            const yes = confirm("この端末で部材・集計・書類が" + r.count + "件まとめて消えています。\n\nOK: もう1台からも消す\nキャンセル: 消さずに、もう1台から戻す");
            r = await core.sync({ massDelete: yes ? "allow" : "restore" });
        }
        if (r.code === "busy_local") schedule();
        if (r.ok && poller) poller.reset();
        lastFp = core.fingerprint();
        if (r.ok) {
            const s = r.stats; const bits = [];
            if (s.first) bits.push("初回の突き合わせをしました（同期前の控えあり）");
            if (s.added) bits.push("他の端末から" + s.added + "件追加");
            if (s.changed) bits.push(s.changed + "件更新");
            if (s.conflicts) bits.push("食い違い" + s.conflicts + "項目は空欄でない方を採用");
            const w = (r.warnings || []).map(x => WARN[x]).filter(Boolean);
            show("同期済み " + hm(Date.now()) + (bits.length ? " — " + bits.join("・") : "") + (w.length ? " ⚠ " + w.join(" ") : ""), w.length ? "warn" : "ok");
            if (s.writes) { refreshApp(); if (how && how.auto && (s.added || s.changed || s.deletedHere)) toast("他の端末の変更を反映しました"); }
            if ((r.warnings || []).length) console.error("hwsync: " + (r.warnings || []).join(","));
        } else if (r.code !== "busy") {
            show("同期できませんでした: " + (MSG[r.code] || MSG.unexpected), "error");
            if (r.code) console.error("hwsync: " + r.code);
        }
        return r;
    }
    function askClientId() {
        const existing = typeof HwDriveAuth !== "undefined" && HwDriveAuth.configured();
        if (existing) return Promise.resolve(true);
        return new Promise((resolve) => {
            const v = window.prompt("Googleの接続用クライアントIDを貼ってください。\n業務Proで使っているものと同じで大丈夫です（末尾が .apps.googleusercontent.com）。\nパスワードやシークレットは不要です。空欄でやめる。", "");
            if (!v) { resolve(false); return; }
            try { HwDriveAuth.saveClientId(v); resolve(true); }
            catch (e) { show(String((e && e.message) || "保存できませんでした。").slice(0, 160), "error"); resolve(false); }
        });
    }
    async function onButton() {
        if (connected()) { syncNow(); return; }
        if (typeof HwDriveAuth === "undefined") return;
        const ok = await askClientId();
        if (!ok) { show("自動同期: 接続用IDがまだないので、この端末だけに保存中", "warn"); return; }
        try { await HwDriveAuth.prepare(); await HwDriveAuth.connect(); } catch (e) { show(String((e && e.message) || "接続できませんでした。").slice(0, 160), "error"); return; }
        wasConnected = true; syncNow();
    }
    function schedule() { clearTimeout(debounce); debounce = setTimeout(() => { debounce = null; syncNow(null, { auto: true }); }, 2000); }
    function tick() {
        if (!core) return;
        const c = connected();
        if (c && !wasConnected) { wasConnected = true; syncNow(null, { auto: true }); return; }
        if (deferredLocal && c && !isEditing()) { syncNow(null, { auto: true }); return; }
        if (poller && poller.isDeferred() && !isEditing()) { poller.check(); }
        if (!c && wasConnected) { wasConnected = false; show("自動同期: 接続が切れました（この端末だけに保存中）", "warn"); }
        const fp = core.fingerprint();
        if (fp === lastFp) return;
        lastFp = fp;
        const cp = core.checkpoint();
        if (cp && cp.code === "mass_delete" && !c) show("部材・集計・書類が" + cp.count + "件まとめて消えています。接続して同期するときに確認します。", "warn");
        if (c) schedule();
    }
    let poller = null, loopTimer = null;
    async function loop() {
        clearTimeout(loopTimer);
        try { await poller.check(); } catch (e) { /* 次の回で */ }
        loopTimer = setTimeout(loop, document.visibilityState === "visible" ? poller.delay() : 60000);
    }
    function kick() { if (poller) { clearTimeout(loopTimer); loopTimer = setTimeout(loop, 500); } }
    function afterRestore() { if (core) core.rebase(); }
    function downloadBeforeSync() {
        try {
            const b = core && core.exportBeforeSync ? core.exportBeforeSync() : null;
            if (!b) { alert("この端末には、初回同期の前の記録はまだありません。"); return; }
            const blob = new Blob([JSON.stringify(b)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a"); a.href = url; a.download = "HWParts-before-sync.json"; document.body.appendChild(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
        } catch (e) { alert("書き出せませんでした。"); }
    }
    function init() {
        if (typeof HwDataSync === "undefined" || typeof AppStorage === "undefined") return;
        try {
            const channel = (typeof AppProfile !== "undefined" && AppProfile.channel) || "hw-parts-main";
            const adapter = (typeof HwDriveAdapter !== "undefined" && typeof HwDriveAuth !== "undefined")
                ? HwDriveAdapter.create({ transport: HwDriveAuth, channel, app: HwDataSync.APP, prefix: "HWParts-data-", maxBytes: HwDataSync.MAX_FILE_BYTES }) : null;
            core = HwDataSync.create({ storage: AppStorage, adapter });
        } catch (e) { core = null; console.error("hwsync: init_failed"); return; }
        panel = document.createElement("div");
        panel.id = "dataSyncPanel"; panel.hidden = true;
        panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Googleドライブ同期");
        const ttl = document.createElement("div"); ttl.className = "dsTitle"; ttl.textContent = "Googleドライブ同期";
        textEl = document.createElement("div"); textEl.id = "dataSyncText"; textEl.setAttribute("role", "status");
        btn = document.createElement("button"); btn.type = "button"; btn.id = "dataSyncBtn"; btn.addEventListener("click", onButton);
        dlBtn = document.createElement("button"); dlBtn.type = "button"; dlBtn.id = "beforeSyncDownload"; dlBtn.textContent = "初回同期前の控えを書き出す";
        dlBtn.addEventListener("click", downloadBeforeSync);
        closeBtn = document.createElement("button"); closeBtn.type = "button"; closeBtn.id = "dataSyncClose"; closeBtn.textContent = "閉じる";
        closeBtn.addEventListener("click", closePanel);
        panel.appendChild(ttl); panel.appendChild(textEl); panel.appendChild(btn); panel.appendChild(dlBtn); panel.appendChild(closeBtn);
        document.body.appendChild(panel);
        // 同期ボタン: 見出しの中（ホーム画面）と、モード選択のカードの中。画面の上に重ねない。
        for (const [slotId, pid] of [["syncSlotHdr", "dataSyncPillHdr"], ["syncSlotGate", "dataSyncPillGate"]]) {
            const slot = document.getElementById(slotId);
            if (!slot) continue;
            const pl = document.createElement("button");
            pl.type = "button"; pl.id = pid; pl.className = "dataSyncPill"; pl.setAttribute("aria-haspopup", "dialog"); pl.setAttribute("aria-expanded", "false");
            const ic = document.createElement("span"); ic.className = "dsIcon"; ic.setAttribute("aria-hidden", "true"); ic.textContent = "☁";
            const lb = document.createElement("span"); lb.className = "dsLabel";
            pl.appendChild(ic); pl.appendChild(lb);
            pl.addEventListener("click", () => { if (!panel.hidden && panelAnchor === pl) closePanel(); else openPanel(pl); });
            slot.appendChild(pl);
            pills.push(pl);
        }
        document.addEventListener("pointerdown", (e) => {
            if (!panel.hidden && !panel.contains(e.target) && !pills.some(pl => pl.contains(e.target))) closePanel();
        }, true);
        document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePanel(); });
        const st = core.status();
        show(st.everSynced ? "自動同期: 接続すると、もう1台と自動で揃えます" : "自動同期: 接続すると、もう1台と部材・集計・書類・自社情報を自動で揃えます（初回は合わせる前に控えを取ります）", "warn");
        lastFp = "";
        timer = setInterval(tick, 3000);
        poller = createPoller({ core, isVisible: () => document.visibilityState === "visible", isConnected: connected, isEditing, runSync: () => syncNow(null, { auto: true }) });
        loop();
        window.addEventListener("resize", () => { if (panel && !panel.hidden) placePanel(panelAnchor); });
        document.addEventListener("focusout", () => setTimeout(() => { if (!isEditing()) { if (deferredLocal) syncNow(null, { auto: true }); else if (poller.isDeferred()) poller.check(); } }, 300));
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") { if (connected()) syncNow(null, { auto: true }); kick(); paintPills(); }
            else { try { core.checkpoint(); } catch (e) { /* 次で */ } }
        });
        if (typeof HwDriveAuth !== "undefined" && HwDriveAuth.configured()) HwDriveAuth.prepare().catch(() => {});
    }
    const start = () => setTimeout(init, 0);
    if (typeof document !== "undefined") {
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
        else start();
    }
    return { createPoller, syncNow, afterRestore, downloadBeforeSync, status: () => core ? core.status() : null, _core: () => core, _isEditing: () => isEditing() };
})();
if (typeof module !== "undefined" && module.exports) module.exports = HwDataSyncUI;
