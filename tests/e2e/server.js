// node server.js <rootDir> <port> <urlPrefix>   GitHub Pages に似せた静的サーバー(max-age=600 + ETag + 304)。localhost は https 扱いで SW が使える。
const http = require("http"), fs = require("fs"), path = require("path"), crypto = require("crypto");
const [root, port, prefix] = [process.argv[2], +process.argv[3], process.argv[4] || "/hw-parts-calculator/"];
const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".md": "text/plain; charset=utf-8" };
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === prefix.slice(0, -1)) { res.writeHead(301, { Location: prefix }); return res.end(); }
  if (u.pathname.indexOf("/other-app/") === 0) { res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "max-age=600" }); return res.end("<!doctype html><title>other</title><p>別アプリ(同じオリジン)"); }
  if (u.pathname.indexOf(prefix) !== 0) { res.writeHead(404); return res.end("nf"); }
  let rel = decodeURIComponent(u.pathname.slice(prefix.length)) || "index.html";
  if (rel.endsWith("/")) rel += "index.html";
  const f = path.join(root, rel);
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end("nf"); }
  const buf = fs.readFileSync(f);
  const etag = '"' + crypto.createHash("md5").update(buf).digest("hex") + '"';
  if (req.headers["if-none-match"] === etag) { res.writeHead(304, { ETag: etag }); return res.end(); }
  res.writeHead(200, { "Content-Type": types[path.extname(f)] || "application/octet-stream", "Cache-Control": "max-age=600", ETag: etag });
  res.end(buf);
}).listen(port, "127.0.0.1", () => console.log("serving", root, "on", port, prefix));
