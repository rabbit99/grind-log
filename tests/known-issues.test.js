// 已知問題（docs/tech-debt.md）：用 characterization test 釘住「目前的行為」，
// 基線保持綠燈、債務保持可見。修好某一項時，對應的 characterization 會失敗，
// 提醒把這裡的斷言改成正確行為，並從 tech-debt.md 刪掉該項。
// test.todo 是「希望的行為」，還沒實作，不算失敗。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, fixtureDb } = require("./helpers/load-app");

test("[tech-debt #14] 目前行為：hhmm(10.9999) 顯示 10:60", (t) => {
  const app = loadApp(); t.after(() => app.close());
  assert.equal(app.ev("hhmm(10.9999)"), "10:60");
});
test.todo("[tech-debt #14] 希望：hhmm(10.9999) 顯示 11");

test("[tech-debt #15] 目前行為：起迄超出 0–24 不被 validate 擋下", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  const v = { date: "2026-09-03", start: -1, end: 25, workerId: "me", level: 51, gainedPct: 1, billableHours: null, note: "" };
  assert.equal(app.ev(`validate(${JSON.stringify(v)})`), null);
});
test.todo("[tech-debt #15] 希望：validate 要求 0 ≤ 起、迄 ≤ 24（載入舊資料時不刪）");

test("[tech-debt #12] 目前行為：stamp() 用 UTC 日期，表單預設日期也是", (t) => {
  const app = loadApp(); t.after(() => app.close());
  assert.equal(app.ev("stamp()"), new Date().toISOString().slice(0, 10));
  assert.equal(app.document.getElementById("f-date").value, new Date().toISOString().slice(0, 10));
});
test.todo("[tech-debt #12] 希望：預設日期與下載檔名用本地日期（台灣早上 8 點前不差一天）");

test("[tech-debt #13] 目前行為：頁尾公式寫「÷ 時數」而非「÷ 計費時數」", (t) => {
  const app = loadApp(); t.after(() => app.close());
  const foot = [...app.document.querySelectorAll(".foot")].map((e) => e.textContent).join("\n");
  assert.match(foot, /÷ 時數/);
});
test.todo("[tech-debt #13] 希望：頁尾公式寫「÷ 計費時數（沒填就是時段長度）」");

test("[tech-debt #17] 目前行為：等級 \"0x33\" 讀入保留原字串，計算時卻當成 51", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  const out = app.evj(`normalize({levels:[],workers:[],sessions:[{id:"x",date:"2026-09-01",start:1,end:2,workerId:"me",level:"0x33",gainedPct:1}]})`);
  assert.equal(out.sessions[0].level, "0x33");
  assert.equal(app.ev("levelInfo('0x33').level"), 51);
});
test.todo("[tech-debt #17] 希望：計算端與讀入端對非十進位寫法的認定一致（改之前先確認使用者資料）");

test.todo("[tech-debt #6] 希望：同時開兩個分頁時，另一分頁存檔要提示而不是被蓋掉");
test.todo("[tech-debt #8] 希望：讀不出來的原文備份有清單可下載／刪除");
test.todo("[tech-debt #3] 希望：一般訊息區有 live region，螢幕閱讀器聽得到");
test.todo("[tech-debt #1] 待環境驗證：Firefox／Safari 版面（375／1000／1280）");
test.todo("[tech-debt #2] 待環境驗證：macOS 版 Electron 選單與對話框");

test("[新發現 2026-12-13] 目前行為：planHm(19.9999) 顯示 19:60（跟 #14 同一種寫法）", (t) => {
  const app = loadApp(); t.after(() => app.close());
  assert.equal(app.ev("planHm(19.9999)"), "19:60");
  assert.equal(app.ev("planHm(19.25)"), "19:15");   // 計畫時間限定 0.25 倍數，正常輸入碰不到
});
test.todo("[新發現 2026-12-13] 希望：planHm 跟 hhmm 一起修，先換算成分鐘再拆時分");
