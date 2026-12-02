#!/usr/bin/env node
// アイコン生成(再生成用)。使い方: NODE_PATH=... node tools/make-icons.js staging|prod
// staging は下に橙の帯を付けて、本番のアイコンと見分けがつくようにする。
"use strict";
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const path = require("path");
const variant = process.argv[2] === "prod" ? "prod" : "staging";
const out = process.argv[3] || path.resolve(__dirname, "../icons");
const CHROME = process.env.CHROME || "/usr/bin/google-chrome";
const DROP = "M12 2.5C12 2.5 5 10 5 14.5C5 18.5 8.13 21.5 12 21.5C15.87 21.5 19 18.5 19 14.5C19 10 12 2.5 12 2.5Z";
const HL = "M9 14.5C9 16.16 10.34 17.5 12 17.5";
function svg(kind) {
  const maskable = kind !== "any";
  const stg = variant === "staging";
  const s = maskable ? (stg ? 12 : 13.2) : (stg ? 14.5 : 16.4);
  const dy = stg ? (maskable ? -34 : -41) : (maskable ? 0 : -6);
  const band = variant === "staging" ? (maskable ? '<rect x="0" y="388" width="512" height="124" fill="#c2410c"/>' : '<rect x="0" y="392" width="512" height="120" fill="#c2410c"/>') : "";
  const body = `
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0fb3b6"/><stop offset="1" stop-color="#067074"/></linearGradient>
    <clipPath id="c"><rect width="512" height="512" rx="${maskable ? 0 : 112}"/></clipPath></defs>
    <g clip-path="url(#c)"><rect width="512" height="512" fill="url(#g)"/>${band}
    <g transform="translate(${256 - 12 * s} ${256 - 12 * s + dy}) scale(${s})"><path d="${DROP}" fill="#fff"/><path d="${HL}" stroke="#0a9396" stroke-width="1.6" stroke-linecap="round" fill="none"/></g></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${body}</svg>`;
}
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const browser = await puppeteer.launch({ executablePath: CHROME, args: ["--no-sandbox", "--disable-gpu"], headless: "new" });
  const page = await browser.newPage();
  async function render(kind, size, file, transparent) {
    await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
    await page.setContent(`<html><body style="margin:0;background:transparent">${svg(kind).replace('width="512" height="512"', `width="${size}" height="${size}"`)}</body></html>`);
    await page.screenshot({ path: path.join(out, file), omitBackground: transparent, clip: { x: 0, y: 0, width: size, height: size } });
  }
  await render("any", 192, "icon-192.png", true);
  await render("any", 512, "icon-512.png", true);
  await render("maskable", 192, "icon-maskable-192.png", false);
  await render("maskable", 512, "icon-maskable-512.png", false);
  await render("maskable", 180, "apple-touch-icon.png", false);
  await browser.close();
  console.log("icons:", variant, out);
})();
