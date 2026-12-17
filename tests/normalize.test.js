// 資料整理：docs/format.md「讀入時的整理」。
// 鐵律：載入（無 issues）一列都不刪；匯入（有 issues）可以略過，但要回報。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, fixtureDb } = require("./helpers/load-app");

test("乾淨的資料經過 normalize 不變（round-trip 前提）", (t) => {
  const app = loadApp(); t.after(() => app.close());
  const fx = fixtureDb();
  const out = app.evj(`normalize(JSON.parse(${JSON.stringify(JSON.stringify(fx))}))`);
  assert.deepEqual(out, fx);
});

test("數字字串轉數字、日期補零、空字串數值當空值", (t) => {
  const app = loadApp(); t.after(() => app.close());
  const d = {
    levels: [{ level: "51", required: "55348837", confidence: "measured", note: "" }],
    workers: [{ id: "me", name: "我", hourlyRate: "0", billable: false, note: "" }],
    sessions: [{ id: "x", date: "2026-9-5", start: "10", end: "18.5", workerId: "me", level: "51", gainedPct: "4.5", billableHours: "", note: "" }],
  };
  const out = app.evj(`normalize(${JSON.stringify(d)})`);
  assert.equal(out.levels[0].level, 51);
  assert.equal(out.sessions[0].date, "2026-09-05");
  assert.equal(out.sessions[0].start, 10);
  assert.equal(out.sessions[0].end, 18.5);
  assert.equal(out.sessions[0].billableHours, null);
  assert.equal(out.sessions[0].enabled, true);   // 缺 enabled 視為啟用
});

test("認不得的數值保留原樣；物件／布林塞進數值欄位被拿掉", (t) => {
  const app = loadApp(); t.after(() => app.close());
  const d = {
    levels: [], workers: [],
    sessions: [{ id: "x", date: "2026-09-01", start: { a: 1 }, end: true, workerId: "me", level: "5%", gainedPct: "5%", note: { b: 2 } }],
  };
  const out = app.evj(`normalize(${JSON.stringify(d)})`);
  assert.equal(out.sessions[0].start, null);
  assert.equal(out.sessions[0].end, null);
  assert.equal(out.sessions[0].level, "5%");
  assert.equal(out.sessions[0].gainedPct, "5%");
  assert.equal(out.sessions[0].note, "");
});

test("載入時不刪列：重複等級、無效等級都保留；匯入時略過並回報", (t) => {
  const app = loadApp(); t.after(() => app.close());
  const d = {
    levels: [
      { level: 51, required: 100, confidence: "measured", note: "" },
      { level: 51, required: 200, confidence: "measured", note: "重複" },
      { level: "x", required: 300, confidence: "measured", note: "無效" },
    ],
    workers: [], sessions: [],
  };
  const loaded = app.evj(`normalize(JSON.parse(${JSON.stringify(JSON.stringify(d))})).levels.length`);
  assert.equal(loaded, 3, "載入時一列都不刪");

  const imported = app.evj(`(()=>{ const issues=[]; const o=normalize(JSON.parse(${JSON.stringify(JSON.stringify(d))}), issues); return {n:o.levels.length, issues}; })()`);
  assert.equal(imported.n, 1);
  assert.ok(imported.issues.some((i) => /重複的等級/.test(i.msg)));
  assert.ok(imported.issues.some((i) => /沒有有效等級/.test(i.msg)));
});

test("記錄 id 缺漏／重複時自動重新編號且不撞號", (t) => {
  const app = loadApp(); t.after(() => app.close());
  const d = {
    levels: [], workers: [],
    sessions: [
      { date: "2026-09-01", start: 1, end: 2, workerId: "me", level: 51, gainedPct: 1 },
      { id: "dup", date: "2026-09-01", start: 2, end: 3, workerId: "me", level: 51, gainedPct: 1 },
      { id: "dup", date: "2026-09-01", start: 3, end: 4, workerId: "me", level: 51, gainedPct: 1 },
    ],
  };
  const ids = app.evj(`normalize(${JSON.stringify(d)}).sessions.map(s=>s.id)`);
  assert.equal(new Set(ids).size, 3);
  assert.ok(ids.every((id) => typeof id === "string" && id.length > 0));
});

test("人員沒有 id 時自動編號，記錄的 workerId 跟著換", (t) => {
  const app = loadApp(); t.after(() => app.close());
  const d = {
    levels: [],
    workers: [{ name: "無 id 的人", hourlyRate: 0, billable: false, note: "" }],
    sessions: [{ id: "x", date: "2026-09-01", start: 1, end: 2, workerId: "", level: 51, gainedPct: 1 }],
  };
  const out = app.evj(`normalize(${JSON.stringify(d)})`);
  assert.match(out.workers[0].id, /^w-noid-/);
  assert.equal(out.sessions[0].workerId, out.workers[0].id);
});

test("計費時數認不得或負數時改成 null（等同時段長度）", (t) => {
  const app = loadApp(); t.after(() => app.close());
  const d = {
    levels: [], workers: [],
    sessions: [
      { id: "a", date: "2026-09-01", start: 1, end: 2, workerId: "me", level: 51, gainedPct: 1, billableHours: -3 },
      { id: "b", date: "2026-09-01", start: 1, end: 2, workerId: "me", level: 51, gainedPct: 1, billableHours: "x" },
      { id: "c", date: "2026-09-01", start: 1, end: 2, workerId: "me", level: 51, gainedPct: 1, billableHours: 0.5 },
    ],
  };
  const out = app.evj(`normalize(${JSON.stringify(d)}).sessions.map(s=>s.billableHours)`);
  assert.deepEqual(out, [null, null, 0.5]);
});

test("未知欄位保留不刪（相容性）", (t) => {
  const app = loadApp(); t.after(() => app.close());
  const d = fixtureDb();
  d.futureField = { hello: "world" };
  d.sessions[0].futureNote = "保留我";
  const out = app.evj(`normalize(${JSON.stringify(d)})`);
  assert.deepEqual(out.futureField, { hello: "world" });
  assert.equal(out.sessions[0].futureNote, "保留我");
});

test("plan 形狀不對：載入保留原樣、匯入拿掉並回報", (t) => {
  const app = loadApp(); t.after(() => app.close());
  const d = Object.assign(fixtureDb(), { plan: "壞掉的計畫" });
  const loaded = app.evj(`normalize(JSON.parse(${JSON.stringify(JSON.stringify(d))})).plan`);
  assert.equal(loaded, "壞掉的計畫");
  const imported = app.evj(`(()=>{ const issues=[]; const o=normalize(JSON.parse(${JSON.stringify(JSON.stringify(d))}), issues); return {has:"plan" in o, issues}; })()`);
  assert.equal(imported.has, false);
  assert.ok(imported.issues.some((i) => /練功計畫格式不對/.test(i.msg)));
});

test("localStorage 裡是壞 JSON：不換成示範資料、原文備份、暫停自動儲存", (t) => {
  const app = loadApp({ storage: { "grind-log/v1": "{壞掉的 JSON" } });
  t.after(() => app.close());
  assert.equal(app.ev("db.sessions.length"), 0, "不能默默換成示範資料");
  assert.ok(app.ev("loadProblem !== null"));
  assert.equal(app.window.localStorage.getItem("grind-log/v1:unreadable"), "{壞掉的 JSON");
  assert.equal(app.document.getElementById("loadBanner").hidden, false);
  assert.equal(app.ev("persist()"), false, "loadProblem 期間暫停自動儲存");
  // 原文還在，沒有被蓋掉
  assert.equal(app.window.localStorage.getItem("grind-log/v1"), "{壞掉的 JSON");
});

test("localStorage 有正常存檔時載入它，不用示範資料", (t) => {
  const fx = fixtureDb();
  const app = loadApp({ storage: { "grind-log/v1": JSON.stringify(fx) } });
  t.after(() => app.close());
  assert.equal(app.ev("db.sessions.length"), 3);
  assert.equal(app.document.getElementById("docTitle").textContent, "測試記錄");
});
