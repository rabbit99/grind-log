// Google 試算表同步：用 tools/cloud-mock.js 的假 Google API 測，絕不登入真的 Google。
// 測不了的：真的 OAuth 彈窗、真的 Drive/Sheets API 行為（見 docs/development.md）。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, fixtureDb } = require("./helpers/load-app");

test("toSheets → fromSheets round-trip：四個工作表、資料完整", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  const r = app.evj(`(()=>{
    const tabs = toSheets();
    const back = normalize(fromSheets(tabs), []);
    return { tabNames: Object.keys(tabs), problem: sheetProblem(tabs),
             sessions: back.sessions, workers: back.workers, levels: back.levels };
  })()`);
  assert.deepEqual(r.tabNames, ["記錄", "人員", "等級", "設定"]);
  assert.equal(r.problem, "");
  assert.equal(r.sessions.length, 3);
  assert.equal(r.sessions[0].billableHours, 7);
  assert.equal(r.sessions[2].enabled, false);
  assert.equal(r.workers[1].billable, true);
  assert.equal(r.levels[0].confidence, "measured");
});

test("sheetProblem：缺工作表或欄位被改名時回報原因（不能拿來取代這台）", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  const missing = app.ev(`(()=>{ const tabs = toSheets(); delete tabs["人員"]; return sheetProblem(tabs); })()`);
  assert.match(missing, /少了「人員」工作表/);
  const renamed = app.ev(`(()=>{ const tabs = toSheets(); tabs["記錄"][0][3] = "改掉的名字"; return sheetProblem(tabs); })()`);
  assert.match(renamed, /缺少欄位/);
});

test("第一次連結（mock）：建立試算表並上傳，狀態存進 localStorage", async (t) => {
  const app = loadApp({ cloudMock: true }); t.after(() => app.close());
  app.setDb(fixtureDb());
  app.document.getElementById("btnCloudSync").click();
  await app.waitFor(() => app.ev("cloud !== null && cloud.dirty === false"));
  assert.match(app.document.getElementById("cloudMsg").textContent, /建立試算表並上傳/);
  assert.equal(app.document.getElementById("btnCloudSync").textContent, "同步");
  const store = app.window.__cloudStore;
  const files = Object.values(store.files);
  assert.equal(files.length, 1);
  assert.deepEqual(Array.from(files[0].sheets, (s) => s.title), ["記錄", "人員", "等級", "設定"]);
  assert.equal(files[0].sheets[0].cells.length, 1 + 3);   // 表頭 + 3 筆記錄
  const saved = JSON.parse(app.window.localStorage.getItem("grind-log/v1:sync"));
  assert.equal(saved.fileId, app.ev("cloud.fileId"));
});

test("連結後本機修改再同步：上傳新內容、dirty 清除", async (t) => {
  const app = loadApp({ cloudMock: true }); t.after(() => app.close());
  app.setDb(fixtureDb());
  app.document.getElementById("btnCloudSync").click();
  await app.waitFor(() => app.ev("cloud !== null && cloud.dirty === false"));

  app.ev(`db.sessions.push({id:"new1",date:"2026-09-04",start:19,end:23,workerId:"me",level:51,gainedPct:3,billableHours:null,enabled:true,note:"同步測試"}); persist(); render();`);
  assert.equal(app.ev("cloud.dirty"), true);
  app.document.getElementById("btnCloudSync").click();
  await app.waitFor(() => app.ev("cloud.dirty === false"));
  const f = Object.values(app.window.__cloudStore.files)[0];
  assert.equal(f.sheets[0].cells.length, 1 + 4);
});

test("登入視窗被關掉（mock denyToken）：顯示錯誤、不建立連結", async (t) => {
  const app = loadApp({ cloudMock: true }); t.after(() => app.close());
  app.window.__cloudStore.denyToken = true;
  app.document.getElementById("btnCloudSync").click();
  await app.waitFor(() => /登入視窗被關掉了/.test(app.document.getElementById("cloudMsg").textContent));
  assert.equal(app.ev("cloud"), null);
});

test("API 回 500（mock failNext）：顯示同步失敗、本機資料不受影響", async (t) => {
  const app = loadApp({ cloudMock: true }); t.after(() => app.close());
  app.setDb(fixtureDb());
  app.window.__cloudStore.failNext = /drive\/v3\/files/;
  app.document.getElementById("btnCloudSync").click();
  await app.waitFor(() => /同步失敗/.test(app.document.getElementById("cloudMsg").textContent));
  assert.equal(app.ev("db.sessions.length"), 3);
  assert.equal(app.ev("cloud"), null);
});
