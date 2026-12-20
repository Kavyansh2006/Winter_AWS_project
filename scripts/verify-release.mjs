import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);

function assertFile(relPath, maxBytes) {
  assert.ok(existsSync(relPath), `Missing build artifact: ${relPath}`);
  const size = statSync(relPath).size;
  assert.ok(size > 0, `Empty build artifact: ${relPath}`);
  if (maxBytes) {
    assert.ok(
      size <= maxBytes,
      `Artifact ${relPath} (${size} B) exceeds budget (${maxBytes} B)`,
    );
  }
  return size;
}

// 1. Artifact existence & size budgets
const htmlSize = assertFile("dist/index.html", 20_000);
const offlineSize = assertFile("FogRoute.html", 1_500_000);
const apiBundleSize = assertFile("dist-lambda/api/index.js", 250_000);
const monBundleSize = assertFile("dist-lambda/monitor/index.js", 250_000);

// Ensure relative asset paths (safe for both GitHub Pages subpath and S3/CloudFront).
const indexHtml = readFileSync("dist/index.html", "utf8");
assert.ok(
  indexHtml.includes('src="./assets/') && indexHtml.includes('href="./assets/'),
  "dist/index.html must use relative ./assets/ URLs",
);
assert.ok(
  !readFileSync("FogRoute.html", "utf8").includes('src="./assets/'),
  "FogRoute.html must inline JS instead of referencing external ./assets/",
);

// 2. Frontend bundle secret / backend-env leak check
const forbiddenPatterns = [
  /SNS_TOPIC_ARN/,
  /JOURNEY_STATUS_TABLE/,
  /ALERT_SUBSCRIPTIONS_TABLE/,
  /ALERT_EVENTS_TABLE/,
  /RAIL_API_SECRET_ARN/,
  /SES_FROM_EMAIL/,
  /aws-sdk/,
  /AKIA[0-9A-Z]{16}/,
  /BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY/,
];

function walkFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

for (const file of walkFiles("dist")) {
  const content = readFileSync(file, "utf8");
  for (const pattern of forbiddenPatterns) {
    assert.ok(
      !pattern.test(content),
      `Forbidden backend/secret reference (${pattern}) found in ${file}`,
    );
  }
}

// 3. Smoke-test compiled CJS Lambda bundles end-to-end
const apiMod = require(path.resolve("dist-lambda/api/index.js"));
const monMod = require(path.resolve("dist-lambda/monitor/index.js"));
assert.equal(typeof apiMod.apiHandler, "function");
assert.equal(typeof monMod.monitorHandler, "function");

const healthRes = await apiMod.apiHandler({
  rawPath: "/api/v1/health",
  requestContext: { http: { method: "GET", sourceIp: "127.0.0.1" } },
});
assert.equal(healthRes.statusCode, 200);
assert.equal(JSON.parse(healthRes.body).provider, "demo");

const todayIst = new Date(Date.now() + 19_800_000).toISOString().slice(0, 10);
const previewRes = await apiMod.apiHandler({
  rawPath: "/api/v1/journeys/preview",
  requestContext: { http: { method: "POST", sourceIp: "127.0.0.1" } },
  body: JSON.stringify({
    first: "F101",
    next: "F202",
    date: todayIst,
    walk: 12,
    delay: 24,
    hold: 0,
    mode: "Dense fog",
  }),
});
assert.equal(previewRes.statusCode, 200);
const preview = JSON.parse(previewRes.body);
assert.equal(preview.risk, "HIGH");
assert.equal(preview.bufferMinutes, -4);
assert.equal(preview.alternatives[0].id, "F404");

const subRes = await apiMod.apiHandler({
  rawPath: "/api/v1/alerts/subscriptions",
  requestContext: { http: { method: "POST", sourceIp: "127.0.0.1" } },
  body: JSON.stringify({
    email: "smoke.check@example.com",
    threshold: "HIGH",
    journey: {
      first: "F101",
      next: "F202",
      date: todayIst,
      walk: 12,
      delay: 24,
      hold: 0,
      mode: "Dense fog",
    },
  }),
});
assert.equal(subRes.statusCode, 201);
const created = JSON.parse(subRes.body);
assert.equal(created.maskedEmail, "s***@example.com");

const delRes = await apiMod.apiHandler({
  rawPath: `/api/v1/alerts/subscriptions/${created.subscriptionId}`,
  requestContext: { http: { method: "DELETE", sourceIp: "127.0.0.1" } },
  headers: { Authorization: `Bearer ${created.unsubscribeToken}` },
});
assert.equal(delRes.statusCode, 200);
assert.equal(JSON.parse(delRes.body).active, false);

const monSummary = await monMod.monitorHandler();
assert.equal(monSummary.failed, 0);

console.log(
  `Release verification passed: dist/index.html=${htmlSize}B, FogRoute.html=${offlineSize}B, api=${apiBundleSize}B, monitor=${monBundleSize}B, leakChecks=0, lambdaSmoke=OK`,
);
