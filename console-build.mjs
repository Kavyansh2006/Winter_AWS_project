// Generate one self-contained SAM template for the CloudFormation console.
// Uses the same HTTP API for static files and API calls. No cross-origin setup.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");
const files = Object.fromEntries(
  ["index.html", ...readdirSync("dist/assets").map((name) => "assets/" + name)].map(
    (path) => [
      path === "index.html" ? "/" : "/" + path,
      readFileSync("dist/" + path, "base64"),
    ],
  ),
);
const api =
  "const FILES = " + JSON.stringify(files) + ";\n" + read("dist-lambda/api/index.js");
const monitor = read("dist-lambda/monitor/index.js");
const inline = (code) =>
  "InlineCode: |\n" +
  code
    .split("\n")
    .map((line) => "        " + line)
    .join("\n");
let template = read("infra/template.yaml")
  .replaceAll("\r\n", "\n")
  // The inline package serves the UI at the API endpoint. No empty CDN.
  .replace(
    /  # --- Private S3 bucket[\s\S]*?\n  ApiEndpoint:/,
    "\nOutputs:\n  ApiEndpoint:",
  )
  .replace("CodeUri: ../dist-lambda/api/", () => inline(api))
  .replace("CodeUri: ../dist-lambda/monitor/", () => inline(monitor));
template = template.replace(
  "        Health:",
  `        WebIndex:
          Type: HttpApi
          Properties:
            ApiId: !Ref FogRouteHttpApi
            Path: /
            Method: GET
        WebAssets:
          Type: HttpApi
          Properties:
            ApiId: !Ref FogRouteHttpApi
            Path: /assets/{asset}
            Method: GET
        Health:`,
);
assert(!template.includes("CodeUri:"));
assert(!template.includes("WebDistribution"));
assert(template.includes("WebAssets:") && template.includes("ApiEndpoint:"));
assert(Buffer.byteLength(template) < 1048576);
for (const code of [api, monitor]) assert(gzipSync(code).length < 4000000);
const mod = { exports: {} };
new Function("module", "exports", "require", api)(
  mod,
  mod.exports,
  createRequire(import.meta.url),
);
for (const [path, body] of Object.entries(files)) {
  const response = await mod.exports.apiHandler({
    rawPath: path,
    requestContext: { http: { method: "GET" } },
  });
  assert.equal(response.statusCode, 200);
  assert(response.body === body);
}
const health = await mod.exports.apiHandler({
  rawPath: "/api/v1/health",
  requestContext: { http: { method: "GET" } },
});
assert.equal(JSON.parse(health.body).status, "ok");
writeFileSync("FogRoute-Sydney.yaml", template);
console.log("Verified embedded web files and API health. Output FogRoute-Sydney.yaml");
