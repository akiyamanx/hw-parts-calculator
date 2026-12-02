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

`prod-profile.js` は本番パス相当で、今までの保存キー（接頭辞なし・架空データ）がそのまま読めて消えないこと、橙帯が出ないこと、版表示 v2.1 を確認します。

```bash
NODE_PATH=/path/to/node_modules node tests/prod-profile.js
```
