// 測試共用工具：在 jsdom 裡載入 index.html（跟瀏覽器一樣執行裡面的 <script>）。
// 只用示範資料與測試自製的假資料，絕不碰使用者的真實資料。
// jsdom 沒有版面引擎（getBoundingClientRect 都是 0、沒有 ResizeObserver），
// 所以版面正確性不在這裡驗證，要用真的瀏覽器截圖檢查（見 docs/development.md）。
"use strict";
const fs = require("fs");
const path = require("path");
const { JSDOM, VirtualConsole } = require("jsdom");

const ROOT = path.join(__dirname, "..", "..");
const INDEX_HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const CLOUD_MOCK = fs.readFileSync(path.join(ROOT, "tools", "cloud-mock.js"), "utf8");

// 把一段 script 插到主程式 <script> 之前（跟 tools/make-cloud-test.js 同一種做法）
function injectBeforeMain(html, code) {
  const i = html.indexOf('<script>\n"use strict";');
  if (i < 0) throw new Error("找不到主程式的 <script>");
  return html.slice(0, i) + "<script>\n" + code + "\n</script>\n" + html.slice(i);
}

/**
 * 載入 app。
 * options.storage：開機前先寫進 localStorage 的 {key: 字串}（模擬已有存檔／讀不出來的原文）
 * options.cloudMock：true 時注入 tools/cloud-mock.js（假的 Google 登入與 Drive/Sheets API）
 * options.confirm：window.confirm 的回傳值（預設 true）
 * options.url：預設用線上版網址，讓 cloudEnabled 為 true（跟正式環境一致）
 */
function loadApp(options = {}) {
  let html = INDEX_HTML;
  if (options.cloudMock) html = injectBeforeMain(html, CLOUD_MOCK);
  if (options.storage) {
    const seed = Object.entries(options.storage)
      .map(([k, v]) => `localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(v)});`)
      .join("\n");
    html = injectBeforeMain(html, seed);
  }

  const pageErrors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", (e) => pageErrors.push(String(e && e.message || e)));
  virtualConsole.on("error", (m) => pageErrors.push(String(m)));

  const dom = new JSDOM(html, {
    url: options.url || "https://rabbit99.github.io/grind-log/",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      // jsdom 缺的瀏覽器 API：只補測試需要的最小替身，不改變 app 行為
      window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      window.scrollTo = () => {};
      window.HTMLElement.prototype.scrollIntoView = function () {};
      window.confirm = () => options.confirm !== false;
      // cloud-mock 用 new Response(...) 回應假 API；jsdom 沒有 Response，借 Node 的
      window.Response = Response;
      window.Request = Request;
      window.Headers = Headers;
      // 攔截 download()：記下 Blob 與檔名，不真的觸發瀏覽器下載
      window.__downloads = [];
      const blobs = new Map();
      window.URL.createObjectURL = (blob) => {
        const u = "blob:test-" + blobs.size;
        blobs.set(u, blob);
        return u;
      };
      window.URL.revokeObjectURL = () => {};
      window.HTMLAnchorElement.prototype.click = function () {
        window.__downloads.push({ name: this.download, blob: blobs.get(this.href) || null });
      };
    },
  });

  const { window } = dom;
  // 在頁面全域執行運算式；回傳值經 JSON 轉換，避免跨 realm 物件讓 deepStrictEqual 誤判
  const ev = (expr) => window.eval(expr);
  const evj = (expr) => JSON.parse(JSON.stringify(window.eval(expr)));
  // 把整份資料換成測試 fixture 並重畫（db 是 let 宣告的全域變數，eval 裡可以重新賦值）
  const setDb = (fixture) => {
    window.eval(`db = normalize(${JSON.stringify(fixture)}); render();`);
  };
  const readDownload = async (index = 0) => {
    const d = window.__downloads[index];
    if (!d || !d.blob) throw new Error("沒有攔截到下載");
    const text = await new Promise((resolve, reject) => {
      const r = new window.FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsText(d.blob);
    });
    // FileReader.readAsText 會吃掉 BOM，另外讀原始 bytes 才能驗證 BOM 真的存在
    const buf = await new Promise((resolve, reject) => {
      const r = new window.FileReader();
      r.onload = () => resolve(new Uint8Array(r.result));
      r.onerror = reject;
      r.readAsArrayBuffer(d.blob);
    });
    return { name: d.name, text, bytes: buf };
  };
  const waitFor = async (fn, timeoutMs = 3000) => {
    const t0 = Date.now();
    for (;;) {
      if (fn()) return;
      if (Date.now() - t0 > timeoutMs) throw new Error("等候逾時");
      await new Promise((r) => setTimeout(r, 20));
    }
  };

  return {
    dom, window, document: window.document, ev, evj, setDb, readDownload, waitFor,
    pageErrors,
    close: () => window.close(),
  };
}

// 測試用的假資料：兩位人員（一計費、一不計費）、兩級等級、三筆記錄（含跨午夜與停用）
function fixtureDb() {
  return {
    schema: "grind-log/v1",
    meta: { title: "測試記錄", unit: "exp", currency: "TWD", updatedAt: "2026-01-01T00:00:00.000Z" },
    levels: [
      { level: 51, required: 55348837, confidence: "measured", note: "" },
      { level: 52, required: 61025641, confidence: "measured", note: "" },
    ],
    workers: [
      { id: "me", name: "我", hourlyRate: 0, billable: false, note: "" },
      { id: "hire", name: "計費人員", hourlyRate: 200, billable: true, note: "" },
    ],
    sessions: [
      { id: "a1", date: "2026-09-01", start: 10, end: 18, workerId: "hire", level: 51, gainedPct: 10, billableHours: 7, enabled: true, note: "" },
      { id: "a2", date: "2026-09-01", start: 23, end: 5, workerId: "me", level: 51, gainedPct: 4, billableHours: null, enabled: true, note: "跨午夜" },
      { id: "a3", date: "2026-09-02", start: 7, end: 10, workerId: "me", level: 51, gainedPct: 2, billableHours: null, enabled: false, note: "停用" },
    ],
  };
}

module.exports = { loadApp, fixtureDb, ROOT, INDEX_HTML };
