// 語法檢查：跟 docs/development.md「語法檢查」同一套做法，自動化。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const { ROOT, INDEX_HTML } = require("./helpers/load-app");

test("index.html 的主程式 <script> 語法正確", () => {
  const m = INDEX_HTML.match(/<script>\n"use strict";([\s\S]*?)<\/script>/);
  assert.ok(m, "找不到主程式 script 區段");
  assert.doesNotThrow(() => new Function(m[1]));
});

for (const f of ["main.js", "preload.js", "tools/make-cloud-test.js", "tools/cloud-mock.js"]) {
  test(`${f} 語法正確（node --check）`, () => {
    execFileSync(process.execPath, ["--check", path.join(ROOT, f)], { stdio: "pipe" });
  });
}

test("index.html 沒有載入外部 script（只有 Google 登入元件是執行時動態載入）", () => {
  const srcs = [...INDEX_HTML.matchAll(/<script[^>]+src=/g)];
  assert.equal(srcs.length, 0);
});

test("程式裡沒有用戶端密鑰字樣（只有公開的用戶端 ID）", () => {
  assert.ok(!/client_secret|CLIENT_SECRET/.test(INDEX_HTML));
  assert.ok(fs.existsSync(path.join(ROOT, "privacy.html")));
});
