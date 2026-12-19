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
import {
  DemoTrainDataProvider,
  ProviderError,
  makeJourneyId,
  parseJourneyId,
  resolveProvider,
  validateTrainStatusPayload,
} from "./providers/index.ts";
import { api, createApiHandler, handler } from "./server.ts";
import { createLogger } from "./backend/logger.ts";
import {
  MAX_BODY_BYTES,
  SimpleRateLimiter,
  extractBearerToken,
} from "./backend/http.ts";
import { evaluateAlertSubscriptions } from "./backend/alertMonitor.ts";
import { DynamoAlertStore, MemoryAlertStore } from "./backend/alertStore.ts";
import {
  maskEmail,
  normalizeEmail,
  shouldTriggerAlert,
  verifySecretHash,
  hashSecret,
} from "./backend/alertTypes.ts";
import { MockAlertNotifier, resolveNotifier } from "./backend/notifier.ts";
import { apiHandler, monitorHandler } from "./backend/lambda.ts";
import {
  classifyFogSeverity,
  createWeatherService,
  describeWeatherCode,
} from "./providers/weatherProvider.ts";
import {
  findConnectingPairs,
  formatMinutesDelta,
  getAvailableOrigins,
  getDestinationsForOrigin,
} from "./shared/routes.ts";
import {
  decodeTripFromSearch,
  encodeTripToSearch,
} from "./shared/tripUrl.ts";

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

test("DemoTrainDataProvider catalogue, journey and train status", async () => {
  const provider = resolveProvider("demo");
  assert.equal(provider.isDemo, true);

  const cat = await provider.getCatalogue();
  assert.equal(cat.isDemo, true);
  assert.ok(cat.inbound.length >= 4 && cat.outgoing.length >= 8);

  const nowMs = Date.parse("2026-12-19T07:00:00.000Z");
  const updatedAt = "2026-12-19T06:58:00.000Z";
  const journey = await provider.getJourney({ trip: example, updatedAt, nowMs });
  assert.equal(journey.journeyId, makeJourneyId(example.first, example.next, example.date));
  assert.equal(journey.isDemo, true);
  assert.equal(journey.assessment.risk, "HIGH");
  assert.equal(journey.alternatives[0].id, "F404");

  const status = await provider.getTrainStatus("f101", {
    mode: "Dense fog",
    updatedAt,
    nowMs,
  });
  assert.equal(status.trainId, "F101");
  assert.equal(status.status, "delayed");
  assert.equal(status.delayMinutes, 24);
  assert.equal(status.isDemo, true);

  const sched = await provider.getTrainStatus("F101", {
    mode: "Schedule only",
    updatedAt,
    nowMs,
  });
  assert.equal(sched.status, "schedule_only");
  assert.equal(sched.estimatedEnd, null);

  const missing = await provider.getTrainStatus("F101", {
    mode: "Insufficient data",
    updatedAt,
    nowMs,
  });
  assert.equal(missing.status, "missing");
  assert.equal(missing.dataQuality, "missing");

  const agedStale = await provider.getTrainStatus("F101", {
    mode: "Dense fog",
    updatedAt: "2026-12-19T06:40:00.000Z",
    nowMs,
  });
  assert.equal(agedStale.status, "stale");
  assert.equal(agedStale.dataQuality, "stale");

  await assert.rejects(
    () => provider.getTrainStatus("NOPE"),
    (err) => err instanceof ProviderError && err.code === "NOT_FOUND" && err.statusCode === 404,
  );
});

test("DemoTrainDataProvider alternatives and journeyId parsing", async () => {
  const provider = new DemoTrainDataProvider();
  const id = makeJourneyId("F101", "F202", example.date);
  assert.deepEqual(parseJourneyId(id), {
    first: "F101",
    next: "F202",
    date: example.date,
  });
  assert.equal(parseJourneyId("bad-id"), null);
  assert.equal(parseJourneyId("F101-F202-2026-02-30"), null);

  const alts = await provider.getAlternatives(id, { mode: "Dense fog" });
  assert.equal(alts.verified, true);
  assert.equal(alts.options[0].id, "F404");

  const staleAlts = await provider.getAlternatives(id, {
    mode: "Stale report",
    delayMinutes: 150,
  });
  assert.equal(staleAlts.verified, false);
  assert.ok(staleAlts.options.length > 0);

  const missingAlts = await provider.getAlternatives(id, {
    mode: "Insufficient data",
  });
  assert.equal(missingAlts.verified, false);
  assert.deepEqual(missingAlts.options, []);

  await assert.rejects(
    () => provider.getAlternatives("bad-id"),
    (err) => err instanceof ProviderError && err.code === "INVALID_INPUT" && err.statusCode === 422,
  );
});

test("provider fault simulation, malformed validation and misconfiguration", async () => {
  const provider = new DemoTrainDataProvider();

  await assert.rejects(
    () => provider.getTrainStatus("F101", { fault: "unavailable" }),
    (err) => err instanceof ProviderError && err.code === "UNAVAILABLE" && err.statusCode === 503 && err.retryable,
  );
  await assert.rejects(
    () => provider.getTrainStatus("F101", { fault: "rate_limited" }),
    (err) => err instanceof ProviderError && err.code === "RATE_LIMITED" && err.statusCode === 429 && err.retryAfterSeconds === 60,
  );
  await assert.rejects(
    () => provider.getTrainStatus("F101", { fault: "timeout" }),
    (err) => err instanceof ProviderError && err.code === "TIMEOUT" && err.statusCode === 504 && err.retryable,
  );
  await assert.rejects(
    () => provider.getTrainStatus("F101", { fault: "malformed" }),
    (err) => err instanceof ProviderError && err.code === "MALFORMED_RESPONSE" && err.statusCode === 502,
  );
  await assert.rejects(
    () => provider.getJourney({ trip: example, fault: "malformed" }),
    (err) => err instanceof ProviderError && err.code === "MALFORMED_RESPONSE" && err.statusCode === 502,
  );

  assert.throws(
    () => validateTrainStatusPayload(null, "demo"),
    (err) => err instanceof ProviderError && err.code === "MALFORMED_RESPONSE",
  );
  assert.throws(
    () =>
      validateTrainStatusPayload(
        {
          trainId: "F101",
          name: "Test",
          from: "A",
          to: "B",
          platform: 0,
          scheduledStart: 100,
          scheduledEnd: 200,
          estimatedStart: 100,
          estimatedEnd: 200,
          delayMinutes: 0,
          status: "on_time",
          source: "demo",
          updatedAt: "2026-12-19T00:00:00.000Z",
          dataQuality: "demo",
          isDemo: true,
        },
        "demo",
      ),
    (err) => err instanceof ProviderError && err.code === "MALFORMED_RESPONSE",
  );

  assert.throws(
    () => resolveProvider("unconfigured-live-api"),
    (err) => err instanceof ProviderError && err.code === "MISCONFIGURED" && err.statusCode === 503,
  );
});

test("API v1 health, preview, train status, alternatives and legacy endpoints", async () => {
  const logs = [];
  const testApi = createApiHandler({
    logger: createLogger((entry) => logs.push(entry)),
    allowedOrigin: "https://fogroute.example",
  });

  // GET /api/v1/health
  const healthRes = await testApi("/api/v1/health", "GET", "", "");
  assert.equal(healthRes.statusCode, 200);
  assert.equal(healthRes.headers["x-content-type-options"], "nosniff");
  assert.equal(healthRes.headers["cache-control"], "no-store");
  assert.equal(
    healthRes.headers["access-control-allow-origin"],
    "https://fogroute.example",
  );
  const health = JSON.parse(healthRes.body);
  assert.equal(health.status, "ok");
  assert.equal(health.provider, "demo");
  assert.equal(health.isDemo, true);

  // Method check -> 405
  assert.equal((await testApi("/api/v1/health", "POST", "", "")).statusCode, 405);

  // CORS preflight -> 204
  assert.equal(
    (await testApi("/api/v1/journeys/preview", "OPTIONS", "", "")).statusCode,
    204,
  );

  // POST /api/v1/journeys/preview (PRD §8 response shape)
  const previewRes = await testApi(
    "/api/v1/journeys/preview",
    "POST",
    "",
    JSON.stringify({ ...example, useDefaultTransfer: true }),
  );
  assert.equal(previewRes.statusCode, 200);
  const preview = JSON.parse(previewRes.body);
  assert.equal(preview.risk, "HIGH");
  assert.equal(preview.bufferMinutes, -4);
  assert.equal(preview.requiredTransferMinutes, 15);
  assert.equal(preview.transferBufferSource, "default_unknown_station");
  assert.equal(preview.alternatives[0].id, "F404");
  assert.ok(preview.updatedAt && preview.explanation);

  // Invalid JSON -> 400, invalid trip -> 422, oversized -> 413
  assert.equal(
    (await testApi("/api/v1/journeys/preview", "POST", "", "{bad")).statusCode,
    400,
  );
  assert.equal(
    (
      await testApi(
        "/api/v1/journeys/preview",
        "POST",
        "",
        JSON.stringify({ first: "F101" }),
      )
    ).statusCode,
    422,
  );
  assert.equal(
    (
      await testApi(
        "/api/v1/journeys/preview",
        "POST",
        "",
        "x".repeat(MAX_BODY_BYTES + 10),
      )
    ).statusCode,
    413,
  );

  // GET /api/v1/trains/{trainId}/status
  const statusRes = await testApi(
    "/api/v1/trains/F101/status?mode=Dense%20fog&delayMinutes=18",
    "GET",
    "",
    "",
  );
  assert.equal(statusRes.statusCode, 200);
  const status = JSON.parse(statusRes.body);
  assert.equal(status.trainId, "F101");
  assert.equal(status.delayMinutes, 18);

  assert.equal(
    (await testApi("/api/v1/trains/UNKNOWN/status", "GET", "", "")).statusCode,
    404,
  );
  assert.equal(
    (await testApi("/api/v1/trains/F101/status?fault=rate_limited", "GET", "", ""))
      .statusCode,
    429,
  );
  assert.equal(
    (await testApi("/api/v1/trains/F101/status?fault=malformed", "GET", "", ""))
      .statusCode,
    502,
  );

  // GET /api/v1/journeys/{journeyId}/alternatives
  const jId = makeJourneyId("F101", "F202", example.date);
  const altRes = await testApi(
    `/api/v1/journeys/${jId}/alternatives?mode=Stale%20report&delayMinutes=150`,
    "GET",
    "",
    "",
  );
  assert.equal(altRes.statusCode, 200);
  const alts = JSON.parse(altRes.body);
  assert.equal(alts.verified, false);
  assert.ok(alts.options.length > 0);

  // Legacy /api/trains with query string & /api/assess
  assert.equal(
    (await testApi("/api/trains?foo=bar", "GET", "", "")).statusCode,
    200,
  );
  assert.equal(
    (await testApi("/api/assess", "POST", "", JSON.stringify(example)))
      .statusCode,
    200,
  );
  assert.ok(logs.length > 0);
});

test("logger redaction, bearer parsing, rate limiting and Lambda events", async () => {
  const captured = [];
  const logger = createLogger((e) => captured.push(e));
  logger.info("test.event", {
    email: "user@example.com",
    authorization: "Bearer secret-value",
    token: "abc",
    nested: { apiKey: "k-123", note: "sent to rider@example.com" },
  });
  assert.equal(captured[0].email, "[REDACTED]");
  assert.equal(captured[0].authorization, "[REDACTED]");
  assert.equal(captured[0].token, "[REDACTED]");
  assert.equal(captured[0].nested.apiKey, "[REDACTED]");
  assert.equal(captured[0].nested.note, "sent to [EMAIL_REDACTED]");

  assert.equal(extractBearerToken({ authorization: "bearer my-tok" }), "my-tok");
  assert.equal(extractBearerToken({ Authorization: "Bearer XYZ" }), "XYZ");
  assert.equal(extractBearerToken({ Authorization: "Basic abc" }), "");

  const limitedApi = createApiHandler({
    rateLimiter: new SimpleRateLimiter(2, 60_000),
    logger: createLogger(() => {}),
  });
  assert.equal((await limitedApi("/api/v1/health", "GET", "", "", "ip1")).statusCode, 200);
  assert.equal((await limitedApi("/api/v1/health", "GET", "", "", "ip1")).statusCode, 200);
  const blocked = await limitedApi("/api/v1/health", "GET", "", "", "ip1");
  assert.equal(blocked.statusCode, 429);
  assert.ok(Number(blocked.headers["retry-after"]) >= 1);

  // Lambda API Gateway v2 & v1 (base64 body) + EventBridge monitor without TABLE
  const v2 = await handler({
    rawPath: "/api/v1/health",
    requestContext: { http: { method: "GET", sourceIp: "127.0.0.1" } },
  });
  assert.equal(v2.statusCode, 200);

  const v1 = await handler({
    path: "/api/v1/journeys/preview",
    httpMethod: "POST",
    isBase64Encoded: true,
    headers: { Authorization: "Bearer unused" },
    body: Buffer.from(JSON.stringify(example), "utf8").toString("base64"),
  });
  assert.equal(v1.statusCode, 200);

  const mon = await handler({ source: "aws.events" });
  assert.deepEqual(mon, { checked: 0, advanced: 0, failed: 0 });
});

test("alert subscriptions API, unsubscribe auth and PII-safe logs", async () => {
  const logs = [];
  const logger = createLogger((entry) => logs.push(entry));
  const store = new MemoryAlertStore();
  const notifier = new MockAlertNotifier(logger);
  const testApi = createApiHandler({ logger, alertStore: store, notifier });

  // Invalid email and threshold -> 422
  assert.equal(
    (
      await testApi(
        "/api/v1/alerts/subscriptions",
        "POST",
        "",
        JSON.stringify({ email: "bad-email", threshold: "HIGH", journey: example }),
      )
    ).statusCode,
    422,
  );
  assert.equal(
    (
      await testApi(
        "/api/v1/alerts/subscriptions",
        "POST",
        "",
        JSON.stringify({ email: "rider@example.com", threshold: "LOW", journey: example }),
      )
    ).statusCode,
    422,
  );

  // Create valid subscription -> 201
  const createRes = await testApi(
    "/api/v1/alerts/subscriptions",
    "POST",
    "",
    JSON.stringify({
      email: "  Rider.One@Example.com ",
      threshold: "HIGH",
      journey: example,
    }),
  );
  assert.equal(createRes.statusCode, 201);
  const created = JSON.parse(createRes.body);
  assert.equal(created.maskedEmail, "r***@example.com");
  assert.equal(created.active, true);
  assert.equal(created.deliveryMode, "mock");
  assert.ok(created.subscriptionId && created.unsubscribeToken);

  // Ensure raw email and plaintext unsubscribe token never appear in logs.
  const serializedLogs = JSON.stringify(logs);
  assert.ok(!serializedLogs.includes("rider.one@example.com"));
  assert.ok(!serializedLogs.includes(created.unsubscribeToken));

  // Unsubscribe auth checks: missing -> 401, wrong -> 403, missing id -> 404
  assert.equal(
    (
      await testApi(
        `/api/v1/alerts/subscriptions/${created.subscriptionId}`,
        "DELETE",
        "",
        "",
      )
    ).statusCode,
    401,
  );
  assert.equal(
    (
      await testApi(
        `/api/v1/alerts/subscriptions/${created.subscriptionId}`,
        "DELETE",
        "wrong-token",
        "",
      )
    ).statusCode,
    403,
  );
  assert.equal(
    (
      await testApi(
        "/api/v1/alerts/subscriptions/nonexistent",
        "DELETE",
        "any-token",
        "",
      )
    ).statusCode,
    404,
  );

  // Valid unsubscribe via query token -> 200 and drops from active list
  const delRes = await testApi(
    created.unsubscribeUrl,
    "DELETE",
    "",
    "",
  );
  assert.equal(delRes.statusCode, 200);
  assert.equal(JSON.parse(delRes.body).active, false);
  assert.equal((await store.listActiveSubscriptions()).length, 0);

  // Helpers sanity check
  assert.equal(normalizeEmail("  USER@Example.COM "), "user@example.com");
  assert.equal(maskEmail("alice@example.com"), "a***@example.com");
  assert.equal(verifySecretHash("tok", hashSecret("tok")), true);
  assert.equal(verifySecretHash("other", hashSecret("tok")), false);
  assert.equal(shouldTriggerAlert("HIGH", "MEDIUM", "demo"), false);
  assert.equal(shouldTriggerAlert("MEDIUM", "MEDIUM", "demo"), true);
  assert.equal(shouldTriggerAlert("HIGH", "HIGH", "stale"), false);
  assert.equal(shouldTriggerAlert("HIGH", "INSUFFICIENT_DATA", "missing"), false);
  assert.throws(() => resolveNotifier("ses"), /SES delivery requires/);
});

test("alert monitor snapshots, duplicate suppression and error isolation", async () => {
  const logger = createLogger(() => {});
  const store = new MemoryAlertStore();
  const notifier = new MockAlertNotifier(logger);
  const provider = new DemoTrainDataProvider();

  await store.createSubscription({
    subscriptionId: "sub-high",
    email: "a@example.com",
    journeyKey: makeJourneyId(example.first, example.next, example.date),
    trip: example, // Dense fog -> HIGH
    threshold: "HIGH",
    active: true,
    activeCheck: "1",
    unsubscribeTokenHash: hashSecret("t1"),
    createdAt: "2026-12-19T07:00:00.000Z",
    lastAlertKey: null,
    lastCheckedAt: null,
  });

  await store.createSubscription({
    subscriptionId: "sub-stale",
    email: "b@example.com",
    journeyKey: makeJourneyId(example.first, example.next, example.date),
    trip: scenario(example, "Stale report"),
    threshold: "MEDIUM",
    active: true,
    activeCheck: "1",
    unsubscribeTokenHash: hashSecret("t2"),
    createdAt: "2026-12-19T07:00:00.000Z",
    lastAlertKey: null,
    lastCheckedAt: null,
  });

  // First pass triggers HIGH once and ignores STALE.
  const first = await evaluateAlertSubscriptions({
    store,
    provider,
    notifier,
    logger,
    nowMs: Date.parse("2026-12-19T07:10:00.000Z"),
  });
  assert.deepEqual(first, {
    checked: 2,
    snapshotsSaved: 2,
    triggered: 1,
    suppressed: 0,
    failed: 0,
  });
  assert.equal(notifier.sent.length, 1);
  assert.ok(await store.getJourneyStatus(makeJourneyId(example.first, example.next, example.date)));

  // Second pass suppresses duplicate HIGH alert.
  const second = await evaluateAlertSubscriptions({
    store,
    provider,
    notifier,
    logger,
    nowMs: Date.parse("2026-12-19T07:15:00.000Z"),
  });
  assert.equal(second.triggered, 0);
  assert.equal(second.suppressed, 1);
  assert.equal(notifier.sent.length, 1);

  // One failing send must not abort other subscriptions.
  await store.createSubscription({
    subscriptionId: "sub-med",
    email: "c@example.com",
    journeyKey: makeJourneyId("F101", "F202", example.date),
    trip: scenario(example, "Light fog"), // MEDIUM
    threshold: "MEDIUM",
    active: true,
    activeCheck: "1",
    unsubscribeTokenHash: hashSecret("t3"),
    createdAt: "2026-12-19T07:00:00.000Z",
    lastAlertKey: null,
    lastCheckedAt: null,
  });
  const flakyNotifier = {
    mode: "mock",
    sent: [],
    async send(payload) {
      this.sent.push(payload);
      throw new Error("simulated send outage");
    },
  };
  const third = await evaluateAlertSubscriptions({
    store,
    provider,
    notifier: flakyNotifier,
    logger,
    nowMs: Date.parse("2026-12-19T07:20:00.000Z"),
  });
  assert.equal(third.failed, 1);
  const failedEvent = await store.getAlertEvent(
    `sub-med#${makeJourneyId("F101", "F202", example.date)}#MEDIUM`,
  );
  assert.equal(failedEvent?.deliveryStatus, "FAILED");
});

test("DynamoAlertStore uses indexed GSI Query (no Scan) and conditional dedupe", async () => {
  const sentCommands = [];
  const fakeClient = {
    async send(cmd) {
      sentCommands.push(cmd);
      const name = cmd.constructor.name;
      if (name === "QueryCommand") {
        return {
          Items: [
            {
              subscriptionId: "sub-1",
              active: true,
              activeCheck: "1",
              email: "a@example.com",
              journeyKey: "F101-F202-2026-12-19",
              trip: example,
              threshold: "HIGH",
              unsubscribeTokenHash: "hash",
              createdAt: "2026-12-19T07:00:00.000Z",
              lastAlertKey: null,
              lastCheckedAt: null,
            },
          ],
        };
      }
      if (name === "PutCommand") {
        const err = new Error("duplicate");
        err.name = "ConditionalCheckFailedException";
        throw err;
      }
      return {};
    },
  };

  const dynamo = new DynamoAlertStore({
    journeyStatusTable: "JourneyStatus",
    subscriptionsTable: "AlertSubscriptions",
    alertEventsTable: "AlertEvents",
    client: fakeClient,
  });

  const active = await dynamo.listActiveSubscriptions();
  assert.equal(active.length, 1);
  assert.equal(sentCommands[0].constructor.name, "QueryCommand");
  assert.equal(sentCommands[0].input.IndexName, "ActiveAlertsIndex");

  const inserted = await dynamo.recordAlertEventIfNew({
    eventKey: "evt-1",
    subscriptionId: "sub-1",
    eventType: "RISK_HIGH",
    sentAt: "2026-12-19T07:00:00.000Z",
    deliveryStatus: "PENDING",
    expiryTime: 9999999999,
  });
  assert.equal(inserted, false);
  assert.equal(
    sentCommands[1].input.ConditionExpression,
    "attribute_not_exists(eventKey)",
  );
});

test("split Lambda entry points respond without frontend bundle bloat", async () => {
  const health = await apiHandler({
    rawPath: "/api/v1/health",
    requestContext: { http: { method: "GET", sourceIp: "127.0.0.1" } },
  });
  assert.equal(health.statusCode, 200);
  assert.equal(JSON.parse(health.body).provider, "demo");

  const summary = await monitorHandler();
  assert.deepEqual(summary, {
    checked: 0,
    snapshotsSaved: 0,
    triggered: 0,
    suppressed: 0,
    failed: 0,
  });
});

test("live station weather provider caches, validates, and falls back honestly", async () => {
  let calls = 0;
  const service = createWeatherService({
    fetchImpl: async () => {
      calls += 1;
      return new Response(
        JSON.stringify({
          current: {
            time: "2026-12-19T19:00",
            temperature_2m: 11.4,
            relative_humidity_2m: 92,
            weather_code: 45,
            visibility: 180,
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    },
  });

  const first = await service.getStationWeather("Kanpur Central");
  assert.equal(first?.available, true);
  assert.equal(first?.isLive, true);
  assert.equal(first?.fogSeverity, "Dense fog");
  assert.equal(first?.conditionLabel, "Fog");
  assert.equal(first?.visibilityMeters, 180);

  // Cached hit avoids duplicate upstream call
  const second = await service.getStationWeather("kanpur central");
  assert.equal(second?.station, "Kanpur Central");
  assert.equal(calls, 1);

  assert.equal(await service.getStationWeather("Unknown Station"), null);
  assert.equal(classifyFogSeverity(700, 3), "Fog");
  assert.equal(classifyFogSeverity(2500, 1), "Light mist");
  assert.equal(classifyFogSeverity(8000, 0), "Clear");
  assert.equal(describeWeatherCode(48), "Freezing fog");

  // Upstream outage returns honest unavailable response
  const downService = createWeatherService({
    fetchImpl: async () => {
      throw new Error("network down");
    },
  });
  const testApi = createApiHandler({
    logger: createLogger(() => {}),
    weatherService: downService,
  });
  const res = await testApi(
    "/api/v1/stations/Kanpur%20Central/weather",
    "GET",
    "",
    "",
  );
  assert.equal(res.statusCode, 200);
  const body = JSON.parse(res.body);
  assert.equal(body.available, false);
  assert.equal(body.isLive, false);
  assert.equal(body.fogSeverity, "Unknown");
  assert.equal(
    (await testApi("/api/v1/stations/Nowhere/weather", "GET", "", "")).statusCode,
    404,
  );
});

test("shareable trip URL codec round-trips valid trips and rejects bad input", () => {
  const trip = { ...example, useDefaultTransfer: true };
  const query = encodeTripToSearch(trip);
  assert.deepEqual(decodeTripFromSearch(query), trip);

  assert.equal(decodeTripFromSearch(""), null);
  assert.equal(decodeTripFromSearch("?first=F101"), null);
  assert.equal(
    decodeTripFromSearch(
      "?first=F101&next=F606&date=2026-12-19&walk=12&delay=24&hold=0&mode=Dense+fog",
    ),
    null,
  );
  assert.equal(
    decodeTripFromSearch(
      "?first=F101&next=F202&date=2026-12-19&walk=abc&delay=0&hold=0&mode=On+time",
    ),
    null,
  );
  assert.equal(
    decodeTripFromSearch(
      "?first=F101&next=F202&date=2026-12-19&walk=12&delay=0&hold=0&mode=FakeMode",
    ),
    null,
  );
});

test("origin-destination route finder and arrival delta formatting", () => {
  const origins = getAvailableOrigins();
  assert.ok(origins.includes("Prayagraj") && origins.includes("New Delhi"));
  assert.deepEqual(getDestinationsForOrigin("Prayagraj"), ["Lucknow"]);
  assert.ok(getDestinationsForOrigin("New Delhi").includes("Kanpur Central"));

  const pairs = findConnectingPairs("Prayagraj", "Lucknow");
  assert.ok(pairs.some((p) => p.first.id === "F101" && p.next.id === "F202"));
  assert.ok(pairs.some((p) => p.first.id === "F104" && p.next.id === "F808"));
  assert.ok(!pairs.some((p) => p.first.id === "F101" && p.next.id === "F909"));

  assert.equal(formatMinutesDelta(0), "Same time");
  assert.equal(formatMinutesDelta(25), "+25 min later");
  assert.equal(formatMinutesDelta(70), "+1h 10m later");
  assert.equal(formatMinutesDelta(-15), "15 min earlier");
});
