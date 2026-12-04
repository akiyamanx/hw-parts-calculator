# テスト

`general-mode.js` はモードの分離とデータ移行の安全性、`general-docs.js` は見積書・請求書・税計算・設定の確認です。使う数字はすべて架空です。本物の単価は出力しません。

`general-doc-import.js` は、届いた見積書を `genParts.docs.v1` に足す確認（リンク・貼り付け・ファイル）です。`tests/fixtures/marfeed-estimate.json` は追加対象の下書きで、合計が切り捨てで税抜 35851 / 税 3585 / 税込 39436 になることだけを見ます。

```bash
# puppeteer-core と Chrome がある環境で
NODE_PATH=/path/to/node_modules node tests/general-mode.js
```

`data-sync.cjs` / `app-storage.cjs` / `drive-adapter.cjs` は Googleドライブ同期（架空データ・偽のDrive。本番の価格や実ログインは使いません）。

```bash
node --test tests/data-sync.cjs tests/app-storage.cjs tests/drive-adapter.cjs
```

`prod-profile.js` は本番パス相当で、今までの保存キー（接頭辞なし・架空データ）がそのまま読めて消えないこと、橙帯が出ないこと、版表示 v2.3 を確認します。

```bash
NODE_PATH=/path/to/node_modules node tests/prod-profile.js
```

`pwa-sw.cjs`（`node --test` に含まれる）は、インストール用のサービスワーカー（`sw.js`）と manifest の約束（別オリジン・フォルダ外は触らない／ネット優先／古い控えを消す／版の一致／お試し版のキャッシュは消さない）を確認します。

`tests/e2e/` は Chrome を使う確認です（puppeteer-core。`NODE_PATH` と `CHROME` を指定）。`server.js` は GitHub Pages に似せた静的サーバー（max-age=600）です。
```bash
node tests/e2e/server.js "$PWD" 8768 /hw-parts-calculator/ &
node tests/e2e/layout-shots.js http://127.0.0.1:8768/hw-parts-calculator/hw-parts-calculator.html /tmp/shots prod
node tests/e2e/pwa-e2e.js http://127.0.0.1:8768/hw-parts-calculator/ http://127.0.0.1:8768/other-app/
```
