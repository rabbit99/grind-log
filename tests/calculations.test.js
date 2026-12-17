// 核心計算：docs/calculations.md 的規則。分母一律是計費時數，不是時段長度。
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, fixtureDb } = require("./helpers/load-app");

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps * Math.max(1, Math.abs(b));

test("時數：一般時段、跨午夜、剛好午夜結束、認不得的值", (t) => {
  const app = loadApp(); t.after(() => app.close());
  assert.equal(app.ev("hoursOf({start:10,end:18})"), 8);
  assert.equal(app.ev("hoursOf({start:23,end:5})"), 6);      // 跨午夜 +24
  assert.equal(app.ev("hoursOf({start:18,end:0})"), 6);      // 剛好在 0 點結束
  assert.equal(app.ev("hoursOf({start:10.5,end:12.25})"), 1.75);
  assert.equal(app.ev("hoursOf({start:'x',end:5})"), 0);
  assert.equal(app.ev("hoursOf({})"), 0);
});

test("計費時數：沒填等於時段長度，填了就用填的值", (t) => {
  const app = loadApp(); t.after(() => app.close());
  assert.equal(app.ev("billHoursOf({start:10,end:18,billableHours:null})"), 8);
  assert.equal(app.ev("billHoursOf({start:10,end:18,billableHours:''})"), 8);
  assert.equal(app.ev("billHoursOf({start:10,end:18,billableHours:7})"), 7);
  assert.equal(app.ev("billHoursOf({start:23,end:5})"), 6);
});

test("derive：每小時經驗與每百萬經驗成本的分母是計費時數", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  // a1：10–18 共 8 小時、計費 7 小時、Lv51 獲得 10%、時薪 200
  const d = app.evj("derive(db.sessions.find(s=>s.id==='a1'))");
  const units = 0.10 * 55348837;
  assert.equal(d.hours, 8);
  assert.equal(d.billHours, 7);
  assert.equal(d.adjusted, true);
  assert.ok(near(d.units, units), `units ${d.units} != ${units}`);
  assert.ok(near(d.unitsPerHour, units / 7), "每小時經驗要除以計費時數 7，不是時段 8");
  assert.ok(near(d.pctPerHour, 10 / 7));
  assert.equal(d.cost, 7 * 200);
  assert.ok(near(d.costPerMUnit, 1400 / (units / 1e6)));
});

test("derive：不計費人員費用為 0；跨午夜記錄時數正確", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  const d = app.evj("derive(db.sessions.find(s=>s.id==='a2'))");
  assert.equal(d.hours, 6);
  assert.equal(d.cost, 0);
  assert.equal(d.costPerMUnit, 0);
  assert.ok(near(d.units, 0.04 * 55348837));
});

test("derive：等級表沒有的等級，經驗算 0 不拋例外", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  const d = app.evj("derive({start:10,end:12,workerId:'me',level:99,gainedPct:5,billableHours:null})");
  assert.equal(d.required, 0);
  assert.equal(d.units, 0);
  assert.equal(d.unitsPerHour, 0);
});

test("pctOf / lvOf：認不得的值不讓累計變 NaN；等級空白是「沒有等級」不是 0 級", (t) => {
  const app = loadApp(); t.after(() => app.close());
  assert.equal(app.ev("pctOf({gainedPct:'5%'})"), 0);
  assert.equal(app.ev("pctOf({gainedPct:-2.5})"), -2.5);   // 死亡掉經驗，負值照算
  assert.ok(Number.isNaN(app.ev("lvOf({level:null})")));
  assert.ok(Number.isNaN(app.ev("lvOf({level:'  '})")));
  assert.equal(app.ev("lvOf({level:'51'})"), 51);
});

test("sorted 永遠舊到新；activeSorted 排除停用記錄", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  assert.deepEqual(app.evj("sorted().map(s=>s.id)"), ["a1", "a2", "a3"]);
  assert.deepEqual(app.evj("activeSorted().map(s=>s.id)"), ["a1", "a2"]);
});

test("格式化：hhmm、weekday、normDate（含不存在的日期）", (t) => {
  const app = loadApp(); t.after(() => app.close());
  assert.equal(app.ev("hhmm(10.5)"), "10:30");
  assert.equal(app.ev("hhmm(10)"), "10");
  assert.equal(app.ev("hhmm('x')"), "");
  assert.equal(app.ev("normDate('2026-9-5')"), "2026-09-05");
  assert.equal(app.ev("normDate('2026-02-30')"), null);
  assert.equal(app.ev("weekday('2026-02-30')"), "");
  assert.equal(app.ev("weekday('2026-09-01')"), "週二");
});

test("esc：使用者文字進 innerHTML 前跳脫", (t) => {
  const app = loadApp(); t.after(() => app.close());
  assert.equal(app.ev(`esc('<img src=x onerror="1">')`), "&lt;img src=x onerror=&quot;1&quot;&gt;");
});

test("練功計畫 planCalc：總經驗、需要時速、最後一時段落在目標", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  // Lv51 0% → Lv52 0%，2026-09-07（週一）起一週、每天 19–23（4 小時 × 7 天 = 28 小時）
  const plan = {
    v: 1, start: "2026-09-07", end: "2026-09-13",
    from: { level: 51, pct: 0 }, to: { level: 52, pct: 0 },
    weekly: [{ days: [0, 1, 2, 3, 4, 5, 6], start: 19, end: 23 }],
    rate: null, marks: {},
  };
  const r = app.evj(`planCalc(${JSON.stringify(plan)})`);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.total, 55348837);
  assert.equal(r.totalHours, 28);
  assert.ok(near(r.needRate, 55348837 / 28));
  assert.equal(r.slots.length, 7);
  const last = r.slots[r.slots.length - 1];
  assert.deepEqual(last.pos, { level: 52, pct: 0 });
  assert.equal(r.feas.kind, "none");
});

test("練功計畫 planCalc：缺等級經驗時回報缺哪一級，不拋例外", (t) => {
  const app = loadApp(); t.after(() => app.close());
  app.setDb(fixtureDb());
  const plan = {
    v: 1, start: "2026-09-07", end: "2026-09-13",
    from: { level: 51, pct: 0 }, to: { level: 60, pct: 0 },
    weekly: [{ days: [1], start: 19, end: 23 }], rate: null, marks: {},
  };
  const r = app.evj(`planCalc(${JSON.stringify(plan)})`);
  assert.equal(r.ok, false);
  assert.match(r.error, /53/);
});
