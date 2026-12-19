import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_TRANSFER_BUFFER_MINUTES,
  assess,
  evaluateConnectionRisk,
  example,
  risk,
  scenario,
  time,
} from "./rail.ts";
import { api } from "./server.ts";

test("PRD §5 risk thresholds (<=0 High, 1–19 Medium, >=20 Low)", () => {
  assert.deepEqual(
    [-5, 0, 0.5, 1, 10, 19, 20, 30].map((x) => risk(x)),
    ["High", "High", "Medium", "Medium", "Medium", "Medium", "Low", "Low"],
  );
});

test("walk plus boarding and PRD alternative ranking", () => {
  const r = assess(example);
  assert.equal(r.margin, -4);
  assert.equal(r.state, "High");
  assert.equal(r.assessment.risk, "HIGH");
  assert.equal(r.assessment.bufferMinutes, -4);
  assert.equal(r.assessment.requiredTransferMinutes, 15);
  assert.equal(r.assessment.transferBufferSource, "user_walk_plus_boarding");
  // Under PRD §5 (>=20 min = Low), both F404 (26 min) and F505 (51 min) are Low;
  // F404 ranks first because it arrives earlier (20:20 vs 21:05).
  assert.equal(r.alternatives[0].id, "F404");
  assert.equal(r.alternatives[0].riskLabel, "Low");
  assert.equal(r.alternatives[1].id, "F505");
  assert.ok(r.alternatives[0].rankingReason.includes("Low risk"));
  assert.ok(!r.alternatives.some((x) => x.id === "F303"));
  // Zero buffer is High risk under PRD §5.
  const zeroBuffer = assess({ ...example, walk: 8 });
  assert.equal(zeroBuffer.margin, 0);
  assert.equal(zeroBuffer.state, "High");
});

test("delayed departure changes buffer and risk band", () => {
  const r = assess(scenario(example, "Both delayed"));
  assert.equal(r.margin, 26);
  assert.equal(r.state, "Low");
  assert.equal(r.assessment.risk, "LOW");
  const lightFog = assess(scenario(example, "Light fog"));
  assert.equal(lightFog.margin, 12);
  assert.equal(lightFog.state, "Medium");
  assert.equal(lightFog.assessment.risk, "MEDIUM");
});

test("schedule-based, stale, cancelled, severe delay and insufficient data", () => {
  const sched = assess(scenario(example, "Schedule only"));
  assert.equal(sched.margin, 20);
  assert.equal(sched.state, "Low");
  assert.equal(sched.assessment.arrivalBasis, "schedule_based");
  assert.equal(sched.assessment.dataQuality, "schedule_only");
  assert.match(sched.assessment.explanation, /Schedule-based estimate/);

  const stale = assess(scenario(example, "Stale report"));
  assert.equal(stale.state, "Uncertain");
  assert.equal(stale.assessment.risk, "INSUFFICIENT_DATA");
  assert.equal(stale.assessment.bufferMinutes, null);
  assert.ok(stale.alternatives.every((x) => x.verified === false));

  // Stale report with a severe delay must NOT hide scheduled timetable leads.
  const staleSevere = assess({ ...example, mode: "Stale report", delay: 150 });
  assert.equal(staleSevere.state, "Uncertain");
  assert.ok(staleSevere.alternatives.length > 0);
  assert.ok(staleSevere.alternatives.every((x) => !x.verified));

  const cancelled = assess(scenario(example, "Cancelled"));
  assert.equal(cancelled.state, "Cancelled");
  assert.equal(cancelled.assessment.dataQuality, "cancelled");
  assert.equal(cancelled.assessment.bufferMinutes, null);

  assert.deepEqual(assess(scenario(example, "Severe delay")).alternatives, []);

  const missing = assess(scenario(example, "Insufficient data"));
  assert.equal(missing.state, "Insufficient data");
  assert.equal(missing.assessment.risk, "INSUFFICIENT_DATA");
  assert.equal(missing.assessment.dataQuality, "missing");
  assert.equal(missing.assessment.bufferMinutes, null);
  assert.deepEqual(missing.alternatives, []);
});

test("disclosed default transfer buffer when station transfer time is unknown", () => {
  const r = assess({ ...example, walk: 30, useDefaultTransfer: true });
  assert.equal(r.need, DEFAULT_TRANSFER_BUFFER_MINUTES);
  assert.equal(r.assessment.transferBufferSource, "default_unknown_station");
  assert.match(r.assessment.explanation, /default 15 min transfer buffer/);

  const direct = evaluateConnectionRisk({
    scheduledArrival: 1000,
    estimatedArrival: 1000,
    connectingDeparture: 1035,
    dataQuality: "live",
    source: "test-provider",
    updatedAt: "2026-12-19T07:00:00.000Z",
  });
  assert.equal(direct.requiredTransferMinutes, 15);
  assert.equal(direct.bufferMinutes, 20);
  assert.equal(direct.risk, "LOW");
  assert.equal(direct.arrivalBasis, "provider_estimate");
  assert.equal(direct.updatedAt, "2026-12-19T07:00:00.000Z");
});

test("evaluateConnectionRisk handles missing arrival/departure and negative gap", () => {
  const missingBoth = evaluateConnectionRisk({
    scheduledArrival: null,
    estimatedArrival: null,
    connectingDeparture: 1100,
    dataQuality: "demo",
    source: "test",
  });
  assert.equal(missingBoth.risk, "INSUFFICIENT_DATA");
  assert.equal(missingBoth.bufferMinutes, null);

  const missingDep = evaluateConnectionRisk({
    scheduledArrival: 1000,
    estimatedArrival: 1010,
    connectingDeparture: null,
    dataQuality: "demo",
    source: "test",
  });
  assert.equal(missingDep.risk, "INSUFFICIENT_DATA");

  const missed = evaluateConnectionRisk({
    scheduledArrival: 1080,
    estimatedArrival: 1125,
    connectingDeparture: 1115,
    requiredTransferMinutes: 15,
    dataQuality: "live",
    source: "test",
  });
  assert.equal(missed.risk, "HIGH");
  assert.equal(missed.bufferMinutes, -25);
  assert.match(missed.explanation, /10 min after connecting departure/);
});

test("overnight and boundary validation", () => {
  const r = assess({ ...example, first: "F104", next: "F808", delay: 0 });
  assert.equal(r.margin, 10);
  assert.equal(r.state, "Medium");
  assert.equal(time(r.departure), "00:20 +1");

  assert.doesNotThrow(() => assess({ ...example, walk: 1, delay: 0, hold: 0 }));
  assert.doesNotThrow(() =>
    assess({ ...example, walk: 60, delay: 240, hold: 240 }),
  );
  assert.throws(() => assess({ ...example, first: "F101", next: "F909" }));
  assert.throws(() => scenario(example, "Nonexistent"));
});

test("invalid inputs", () => {
  for (const bad of [
    { first: "x" },
    { next: "F606" },
    { date: "2026-02-30" },
    { walk: 0 },
    { delay: -1 },
    { mode: "Bogus" },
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
