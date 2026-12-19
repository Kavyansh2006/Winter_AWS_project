import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";

test("built web assets communicate with packaged API and monitor locally", async ({
  page,
}) => {
  // Exercise actual build output with API Gateway v2 request envelopes.
  for (const key of [
    "TABLE",
    "TOPIC",
    "ALERT_SUBSCRIPTIONS_TABLE",
    "JOURNEY_STATUS_TABLE",
    "ALERT_EVENTS_TABLE",
    "SNS_TOPIC_ARN",
  ])
    delete process.env[key];
  process.env.DATA_PROVIDER = "demo";
  process.env.ALERT_SENDER_MODE = "mock";
  const require = createRequire(import.meta.url);
  const { apiHandler } = require("../dist-lambda/api/index.js");
  const { monitorHandler } = require("../dist-lambda/monitor/index.js");
  const calls = [];
  await page.route("**/*", async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname;
    if (url.hostname !== "fogroute.test") return route.abort();
    if (path.startsWith("/api/")) {
      const response = await apiHandler({
        version: "2.0",
        rawPath: path,
        headers: req.headers(),
        body: req.postData(),
        requestContext: { http: { method: req.method(), sourceIp: "127.0.0.1" } },
      });
      calls.push([path, response.statusCode]);
      return route.fulfill({
        status: response.statusCode,
        body: response.body,
        headers: response.headers,
      });
    }
    if (path !== "/" && !/^[/]assets[/][a-z0-9_.-]+[.](css|js)$/i.test(path))
      return route.fulfill({ status: 404 });
    await route.fulfill({
      body: await readFile(path === "/" ? "dist/index.html" : "dist" + path),
      contentType:
        path === "/"
          ? "text/html"
          : path.endsWith("js")
            ? "text/javascript"
            : "text/css",
    });
  });
  await page.goto("https://fogroute.test/");
  await expect(page.locator(".controls-meta")).toContainText("API synced");
  await expect(page.locator(".risk-heading")).toHaveText("High risk");
  await page.getByRole("button", { name: "Run replay" }).click();
  await expect(page.locator(".risk-heading")).toHaveText("Low risk");
  await page.getByRole("button", { name: "Stop replay" }).click();
  await expect(page.locator(".controls-meta")).toContainText("API synced");
  expect(calls).toContainEqual(["/api/v1/health", 200]);
  expect(calls).toContainEqual(["/api/v1/journeys/preview", 200]);
  expect(calls.some(([path]) => path === "/api/watch")).toBe(false);
  expect(await monitorHandler()).toMatchObject({ checked: 0, failed: 0 });
  expect(await page.pageErrors()).toEqual([]);
});
