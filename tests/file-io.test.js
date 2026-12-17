// 檔案進出：CSV 公式注入防護、匯出/匯入 round-trip。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, fixtureDb } = require("./helpers/load-app");

test("csvCell：公式開頭的文字加 ' 前綴，數字（含負數）原樣", (t) => {
  const app = loadApp(); t.after(() => app.close());
  const c = (expr) => app.ev(`csvCell(${expr})`);
  assert.equal(c(`"=2+2"`), `'=2+2`);
  assert.equal(c(`"+SUM(A1)"`), `'+SUM(A1)`);
  assert.equal(c(`"@cmd"`), `'@cmd`);
  assert.equal(c(`"-2+2"`), `'-2+2`);
  assert.equal(c(`"＝2+2"`), `'＝2+2`);          // 全形等號
  assert.equal(c(`"\\t=2+2"`), '"'+ "'" + "\t=2+2" + '"');    // Tab 開頭
  assert.equal(c(`-1.5`), `-1.5`);               // 數字型別原樣
  assert.equal(c(`"-1.5"`), `-1.5`);             // 數字字串不誤擋
  assert.equal(c(`"一般備註"`), `一般備註`);
  assert.equal(c(`"含,逗號"`), `"含,逗號"`);
  assert.equal(c(`'含"引號'`), `"含""引號"`);
});

test("匯出 CSV：BOM、表頭、推導欄位、惡意備註被防護", async (t) => {
  const app = loadApp(); t.after(() => app.close());
  const fx = fixtureDb();
  fx.sessions[0].note = "=HYPERLINK(\"http://example.invalid\")";
  app.setDb(fx);
  app.document.getElementById("btnCsv").click();
  const { name, text, bytes } = await app.readDownload(0);
  assert.match(name, /^grind-log-.*\.csv$/);
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], "CSV 要帶 BOM，Excel 中文才不亂碼");
  const lines = text.split("\n");
  assert.match(lines[0], /每百萬經驗成本/);
  assert.equal(lines.length, 1 + 3);
  assert.ok(text.includes(`"'=HYPERLINK`), "公式備註要被 ' 前綴擋下");
  assert.match(lines[1], /2026-09-01/);
});

test("匯出 JSON → 匯入 JSON round-trip：資料完整保留", async (t) => {
  const app = loadApp(); t.after(() => app.close());
  const fx = fixtureDb();
  fx.plan = {
    v: 1, start: "2026-09-07", end: "2026-09-13",
    from: { level: 51, pct: 14 }, to: { level: 52, pct: 0 },
    weekly: [{ days: [1, 2, 3], start: 19, end: 23 }],
    rate: null, rateSrc: "manual", rateWorker: "", marks: { "2026-09-07|19|23": "done" },
    created: "2026-09-06T00:00:00.000Z",
  };
  app.setDb(fx);
  app.document.getElementById("btnExport").click();
  const { name, text } = await app.readDownload(0);
  assert.match(name, /^grind-log-.*\.json$/);
  const exported = JSON.parse(text);
  assert.equal(exported.sessions.length, 3);
  assert.deepEqual(exported.plan.marks, { "2026-09-07|19|23": "done" });

  // 把匯出的內容再走一次匯入整理（normalize + issues），應該無整理訊息、內容不變
  const back = app.evj(`(()=>{ const issues=[]; const o=normalize(JSON.parse(${JSON.stringify(text)}), issues); return {o, issues}; })()`);
  assert.deepEqual(back.issues, []);
  assert.deepEqual(back.o.sessions, exported.sessions);
  assert.deepEqual(back.o.workers, exported.workers);
  assert.deepEqual(back.o.levels, exported.levels);
  assert.deepEqual(back.o.plan, exported.plan);
});

test("匯入 JSON 檔案：整份取代並顯示匯入訊息", async (t) => {
  const app = loadApp(); t.after(() => app.close());
  const fx = fixtureDb();
  fx.meta.title = "匯入的記錄";
  const file = new app.window.File([JSON.stringify(fx)], "in.json", { type: "application/json" });
  const input = app.document.getElementById("fileInput");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  input.dispatchEvent(new app.window.Event("change", { bubbles: true }));
  await app.waitFor(() => app.document.getElementById("docTitle").textContent === "匯入的記錄");
  assert.equal(app.ev("db.sessions.length"), 3);
  assert.match(app.document.getElementById("ioMsg").textContent, /已匯入 3 筆記錄/);
});

test("匯入壞檔案：退回原本資料，不取代", async (t) => {
  const app = loadApp(); t.after(() => app.close());
  const before = app.ev("db.sessions.length");   // 示範資料 8 筆
  const file = new app.window.File(["{不是 JSON"], "bad.json", { type: "application/json" });
  const input = app.document.getElementById("fileInput");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  input.dispatchEvent(new app.window.Event("change", { bubbles: true }));
  await app.waitFor(() => /讀不了這個檔案/.test(app.document.getElementById("ioMsg").textContent));
  assert.equal(app.ev("db.sessions.length"), before);
});
