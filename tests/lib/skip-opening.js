// 起動オープニングは画面を覆うので、他の確認(ボタンを押す等)では読み込み直後に閉じる。
// オープニング自体の確認は tests/e2e/opening-e2e.js が、これを使わずに行う。
"use strict";
module.exports = function skipOpeningOnLoad(page) {
  return page.evaluateOnNewDocument(() => {
    document.addEventListener("DOMContentLoaded", () => {
      try { if (window.__cocomiOpening) window.__cocomiOpening.skip(); } catch (e) { /* 無視 */ }
    });
  });
};
