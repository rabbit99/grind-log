// 使用者流程：載入 → 三頁籤 → 新增一筆記錄 → 統計與存檔跟著更新。
// jsdom 沒有版面，這裡驗證的是 DOM 內容與狀態，不是外觀。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, fixtureDb } = require("./helpers/load-app");

test("首次開啟載入示範資料：8 筆記錄、2 位人員、經驗條在 Lv 51", (t) => {
  const app = loadApp(); t.after(() => app.close());
  assert.equal(app.ev("db.sessions.length"), 8);
  assert.equal(app.ev("db.workers.length"), 2);
  assert.equal(app.document.getElementById("heroLv").textContent, "Lv 51");
  assert.equal(app.document.querySelectorAll("#tblSessions tbody tr").length, 8);
  assert.deepEqual(app.pageErrors, []);
});

test("三頁籤切換：hidden 狀態與 aria-selected 正確", (t) => {
  const app = loadApp(); t.after(() => app.close());
  const $ = (id) => app.document.getElementById(id);
  assert.equal($("pageMain").hidden, false);
  assert.equal($("pageDaily").hidden, true);
  assert.equal($("pagePlan").hidden, true);

  app.document.querySelector('[data-tab="daily"]').click();
  assert.equal($("pageDaily").hidden, false);
  assert.equal($("pageMain").hidden, true);
  assert.equal($("tabDaily").getAttribute("aria-selected"), "true");

  app.document.querySelector('[data-tab="plan"]').click();
  assert.equal($("pagePlan").hidden, false);
  assert.equal($("pageDaily").hidden, true);

  app.document.querySelector('[data-tab="main"]').click();
  assert.equal($("pageMain").hidden, false);
  assert.deepEqual(app.pageErrors, []);
});

test("新增一筆記錄：表單 → 記錄表 → 經驗條統計 → localStorage 存檔", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  const $ = (id) => app.document.getElementById(id);
  const before = app.ev("db.sessions.length");

  $("f-date").value = "2026-09-03";
  $("f-start").value = "19";
  $("f-end").value = "23";
  $("f-worker").value = "me";
  $("f-level").value = "51";
  $("f-pct").value = "3.5";
  $("f-note").value = "測試新增";
  $("btnSave").click();

  assert.equal(app.ev("db.sessions.length"), before + 1);
  assert.equal($("formMsg").textContent, "已新增");
  assert.match($("tblSessions").textContent, /測試新增/);
  // 本級已累積：啟用記錄 10 + 4 + 3.5 = 17.5%（停用的 2% 不算）
  assert.match($("heroNote").textContent, /本級已累積 17\.5000%/);
  const saved = JSON.parse(app.window.localStorage.getItem("grind-log/v1"));
  assert.equal(saved.sessions.length, before + 1, "新增後要寫進 localStorage");
  assert.equal($("f-pct").value, "", "新增後獲得% 欄位清空");
});

test("表單驗證：起迄相同、沒填獲得% 都擋下並顯示訊息", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  const $ = (id) => app.document.getElementById(id);
  const before = app.ev("db.sessions.length");

  $("f-date").value = "2026-09-03";
  $("f-start").value = "19"; $("f-end").value = "19";
  $("f-worker").value = "me"; $("f-level").value = "51"; $("f-pct").value = "1";
  $("btnSave").click();
  assert.equal(app.ev("db.sessions.length"), before);
  assert.match($("formMsg").textContent, /起迄時間不能相同/);

  $("f-end").value = "23"; $("f-pct").value = "";
  $("btnSave").click();
  assert.equal(app.ev("db.sessions.length"), before);
  assert.match($("formMsg").textContent, /填獲得 %/);
});

test("每日進度頁：依日期分組顯示、無頁面錯誤", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  app.document.querySelector('[data-tab="daily"]').click();
  const rows = app.document.querySelectorAll("#tblDaily tbody tr");
  assert.equal(rows.length, 2);   // 2026-09-01、2026-09-02
  assert.match(app.document.getElementById("dailyBody").textContent, /09\/01/);
  assert.deepEqual(app.pageErrors, []);
});

test("練功計畫頁：沒有計畫顯示空狀態；有計畫畫出時段表", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  app.document.querySelector('[data-tab="plan"]').click();
  assert.equal(app.document.getElementById("planEmpty").hidden, false);

  const fx = fixtureDb();
  fx.plan = {
    v: 1, start: "2026-09-07", end: "2026-09-13",
    from: { level: 51, pct: 14 }, to: { level: 52, pct: 0 },
    weekly: [{ days: [0, 1, 2, 3, 4, 5, 6], start: 19, end: 23 }],
    rate: 400000, rateSrc: "manual", rateWorker: "", marks: {},
    created: "2026-09-06T00:00:00.000Z",
  };
  app.setDb(fx);
  app.ev("renderPlan()");
  assert.equal(app.document.getElementById("planEmpty").hidden, true);
  assert.ok(app.document.querySelector("#tblPlan"), "要畫出計畫時段表");
  assert.equal(app.document.querySelectorAll("#tblPlan tbody tr").length, 7);
  assert.deepEqual(app.pageErrors, []);
});

test("計費與成本模組：示範資料預設關閉；有計費人員的資料自動開啟", (t) => {
  const app = loadApp(); t.after(() => app.close());
  assert.equal(app.document.body.classList.contains("cost-off"), true);
  app.setDb(fixtureDb());   // fixture 有 billable 人員
  assert.equal(app.document.body.classList.contains("cost-off"), false);
});

test("人員效率表：計費人員的每百萬經驗成本有數字", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  const text = app.document.getElementById("tblWorkers").textContent;
  assert.match(text, /計費人員/);
  // 1400 元 / 5.5348837 百萬經驗 ≈ 253
  assert.match(text, /253/);
});
