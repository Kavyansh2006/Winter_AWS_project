import test from "node:test";
import assert from "node:assert/strict";
import { assess, example, risk, scenario, time } from "./rail.ts";
import { api } from "./server.ts";
test("risk thresholds", () =>
  assert.deepEqual(
    [-1, 0, 9, 10, 29, 30].map((x) => risk(x)),
    ["High", "High", "High", "Medium", "Medium", "Low"],
  ));
test("walk plus boarding", () => {
  const r = assess(example);
  assert.equal(r.margin, -4);
  assert.equal(r.alternatives[0].id, "F505");
  assert.ok(!r.alternatives.some((x) => x.id === "F303"));
  assert.equal(assess({ ...example, walk: 8 }).margin, 0);
});
test("delayed departure changes margin", () =>
  assert.equal(assess(scenario(example, "Both delayed")).margin, 26));
test("outages, missing data and cancellation", () => {
  assert.equal(assess(scenario(example, "Stale report")).state, "Uncertain");
  assert.equal(assess(scenario(example, "Schedule only")).margin, 20);
  assert.equal(assess(scenario(example, "Cancelled")).state, "Cancelled");
  assert.deepEqual(assess(scenario(example, "Severe delay")).alternatives, []);
});
test("overnight", () => {
  const r = assess({ ...example, first: "F104", next: "F808", delay: 0 });
  assert.equal(r.margin, 10);
  assert.equal(time(r.departure), "00:20 +1");
});
test("invalid inputs", () => {
  for (const bad of [
    { first: "x" },
    { next: "F606" },
    { date: "2026-02-30" },
    { walk: 0 },
    { delay: -1 },
  ])
    assert.throws(() => assess({ ...example, ...bad }));
});
test("watch isolation, replay and delete", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const call = (method, token = "") =>
    api("/api/watch", method, token, JSON.stringify(example));
  const { token } = JSON.parse((await call("POST")).body);
  assert.equal((await call("GET", "other")).statusCode, 404);
  for (const mode of [
    "On time",
    "Light fog",
    "Dense fog",
    "Stale report",
    "Both delayed",
    "On time",
    "On time",
  ]) {
    const r = JSON.parse((await call("GET", token)).body);
    assert.equal(r.trip.mode, mode);
    t.mock.timers.tick(60000);
  }
  await call("DELETE", token);
  assert.equal((await call("GET", token)).statusCode, 404);
});
