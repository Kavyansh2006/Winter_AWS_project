import assert from "node:assert/strict";
import { today } from "./rail.ts";

if (!process.argv[2])
  throw Error("Pass the ApiEndpoint URL from CloudFormation Outputs.");
const root = new URL(process.argv[2]);
assert(
  root.pathname === "/" &&
    !root.search &&
    !root.hash &&
    !root.username &&
    !root.password,
  "Use the base URL only.",
);
assert(
  root.protocol === "https:" || ["localhost", "127.0.0.1"].includes(root.hostname),
  "Use HTTPS for a hosted site.",
);
async function get(path, options = {}) {
  const response = await fetch(new URL(path, root), {
    ...options,
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  assert.equal(response.status, 200, path + " returned " + response.status);
  return response;
}
const html = await (await get("/")).text();
assert.match(html, /FogRoute/i);
const assets = [...html.matchAll(/(?:src|href)="\.?(\/assets\/[^"]+)"/g)].map(
  (m) => m[1],
);
if (assets.length || root.protocol === "https:") {
  for (const type of ["js", "css"]) {
    const path = assets.find((p) => p.endsWith("." + type));
    assert(path, "Missing " + type + " asset");
    const asset = await get(path);
    assert.match(
      asset.headers.get("content-type") || "",
      type === "js" ? /javascript/ : /css/,
    );
    assert((await asset.text()).length > 100);
  }
}
const health = await (await get("/api/v1/health")).json();
assert.equal(health.status, "ok");
assert.equal(health.isDemo, true);
const trip = {
  first: "F101",
  next: "F202",
  date: today(),
  walk: 12,
  delay: 24,
  hold: 0,
  mode: "Dense fog",
};
async function preview(changes) {
  return (
    await get("/api/v1/journeys/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...trip, ...changes }),
    })
  ).json();
}
const result = await preview({});
assert.equal(result.risk, "HIGH");
assert.equal(result.bufferMinutes, -4);
assert.equal(result.alternatives[0]?.id, "F404");
assert.equal((await preview({ mode: "Stale report" })).bufferMinutes, null);
assert.equal(
  (await preview({ first: "F104", next: "F808", delay: 0, mode: "On time" }))
    .bufferMinutes,
  10,
);
console.log(
  "PASS",
  root.origin,
  "web, API, dense fog, alternative F404, stale report and overnight journey. No subscriptions created.",
);
