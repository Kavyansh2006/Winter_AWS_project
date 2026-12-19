import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { pathToFileURL } from "node:url";
const button = (p, name) =>
  p.getByRole("button", { name, exact: typeof name === "string" });
const choose = (p, name) =>
  p.getByLabel("Scenario", { exact: true }).selectOption(name);
const check = (p, risk) => expect(p.locator(".risk-heading")).toHaveText(risk);
const open = async (p) => {
  await p.goto("/");
  await expect(p.locator(".controls-meta")).toContainText("API synced");
};
test.afterEach(async ({ page }) => {
  expect((await page.pageErrors()).map((e) => e.message)).toEqual([]);
});
test("dense fog, feasible alternative, save, reload and remove", async ({
  page: p,
}) => {
  await open(p);
  await check(p, "High risk");
  await expect(p.locator(".metric-list")).toContainText("-4 min");
  await expect(p.locator(".alt-row").first()).toContainText("F404");
  await expect(p.locator(".alt-row").filter({ hasText: "F303" })).toHaveCount(0);
  await button(p, "Review").first().click();
  await button(p, "Check connection").click();
  await check(p, "Low risk");
  await button(p, "Save journey").click();
  await p.reload();
  await button(p, /^Saved journeys/).click();
  await button(p, /Remove saved journey F101 to F404/).click();
  await p.keyboard.press("Escape");
  await expect(p.getByRole("dialog")).toHaveCount(0);
});
test("manual search, validation and midnight transfer", async ({ page: p }) => {
  await open(p);
  await button(p, "Edit").click();
  const q = p.getByRole("textbox", { name: "First train" });
  await q.fill("none");
  await expect(p.getByText(/No matching demo train/)).toBeVisible();
  await q.fill("F104");
  await p.getByRole("option", { name: /F104/ }).click();
  await p.getByLabel("First delay (min)").fill("0");
  await p.getByLabel("Walk (min)").fill("65");
  await button(p, "Check connection").click();
  await expect(p.getByRole("dialog")).toBeVisible();
  await p.getByLabel("Walk (min)").fill("12");
  await button(p, "Check connection").click();
  await expect(p.getByText("00:20 +1", { exact: true })).toBeVisible();
  await check(p, "Medium risk");
  await expect(p.locator(".metric-list")).toContainText("10 min");
});
test("no stale confidence, cancellation, missing data and recovery", async ({
  page: p,
}) => {
  await open(p);
  for (const [s, label] of Object.entries({
    "On time": "Low risk",
    "Light fog": "Medium risk",
    "Both delayed": "Low risk",
    "Schedule only": "Low risk",
    Cancelled: "Cancelled",
    "Insufficient data": "Insufficient data",
    "Severe delay": "High risk",
    "Stale report": "Uncertain",
  })) {
    await choose(p, s);
    await check(p, label);
    if (s === "Severe delay" || s === "Insufficient data")
      await expect(p.locator(".alt-row")).toHaveCount(0);
  }
  await expect(p.locator(".risk-chip").first()).toHaveText("Unverified");
  await button(p, "Refresh").click();
  await check(p, "High risk");
});
test("replay persists and unlocks on stop", async ({ page: p }) => {
  await open(p);
  await button(p, "Run replay").click();
  await check(p, "Low risk");
  await p.reload();
  await expect(button(p, "Edit")).toBeDisabled();
  await button(p, "Stop replay").click();
  await expect(button(p, "Edit")).toBeEnabled();
});
test("mock subscription lifecycle and invalid input", async ({ page: p }) => {
  await open(p);
  await button(p.getByRole("navigation"), "Alerts").click();
  const email = p.locator("input[type=email]");
  await email.fill("invalid");
  await button(p, "Subscribe to alerts").click();
  await expect(p.getByText(/Enter a valid email/)).toBeVisible();
  await email.fill("passenger@example.test");
  await button(p, "Subscribe to alerts").click();
  await expect(button(p, /^Unsubscribe /)).toHaveCount(1);
  await expect(p.getByText(/Simulated alert sent/)).toBeVisible();
  await p.reload();
  await button(p.getByRole("navigation"), "Alerts").click();
  await expect(p.getByText(/Duplicate alert suppressed/)).toBeVisible();
  await button(p, "Dashboard").click();
  await choose(p, "On time");
  await button(p.getByRole("navigation"), /^Alerts/).click();
  await expect(p.getByText(/Below your alert threshold/)).toBeVisible();
  await button(p, "Dashboard").click();
  await choose(p, "Dense fog");
  await button(p.getByRole("navigation"), /^Alerts/).click();
  await expect(p.getByText(/Simulated alert sent/)).toBeVisible();
  await button(p, /^Unsubscribe /).click();
  await expect(button(p, /^Unsubscribe /)).toHaveCount(0);
});
test("API outage recovers with refresh", async ({ page: p }) => {
  await p.route("**/journeys/preview", (r) => r.abort());
  await p.goto("/");
  await expect(p.locator(".controls-meta")).toContainText("Local fallback");
  await check(p, "High risk");
  await p.unroute("**/journeys/preview");
  await button(p, "Refresh").click();
  await expect(p.locator(".controls-meta")).toContainText("API synced");
});
test("standalone artifact, offline replay", async ({ page: p }) => {
  await p.context().setOffline(true);
  await p.goto(pathToFileURL("FogRoute.html").href);
  await check(p, "High risk");
  await button(p, "Run replay").click();
  await check(p, "Low risk");
  await button(p, "Stop replay").click();
});
test("phone width, keyboard and accessibility", async ({ page: p }) => {
  await p.setViewportSize({ width: 360, height: 800 });
  await open(p);
  for (const screen of [
    "Dashboard",
    "Home",
    "Data status",
    "Alerts",
    "Plan a new journey",
  ]) {
    await button(p, screen).first().click();
    expect
      .soft(await p.evaluate(() => document.documentElement.scrollWidth), screen)
      .toBeLessThanOrEqual(360);
    const { violations } = await new AxeBuilder({ page: p })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect
      .soft(
        violations.map((v) => [v.id, v.nodes[0].target, v.nodes[0].failureSummary]),
        screen,
      )
      .toEqual([]);
  }
  await p.keyboard.press("Escape");
  await expect(p.getByRole("dialog")).toHaveCount(0);
});

test("dismissed search does not hide trains or reuse a stale estimate", async ({
  page: p,
}) => {
  await open(p);
  await button(p, "Edit").click();
  await p.getByRole("textbox", { name: "First train" }).fill("not a train");
  await p.keyboard.press("Escape");
  await button(p, "Edit").click();
  await expect(p.getByRole("option", { name: /F101/ })).toBeVisible();
  await p.keyboard.press("Escape");
  await choose(p, "Stale report");
  await button(p, "Review").first().click();
  await button(p, "Check connection").click();
  await expect(p.getByLabel("Scenario", { exact: true })).toHaveValue("Schedule only");
});
test("malformed preview and corrupt local data never crash the dashboard", async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    localStorage.setItem("trip", "{");
    localStorage.setItem("saved", "[null]");
  });
  await p.route("**/journeys/preview", (r) =>
    r.fulfill({ json: { assessment: null } }),
  );
  await p.goto("/");
  await expect(p.locator(".controls-meta")).toContainText("Local fallback");
  await check(p, "High risk");
});
test("configured station allowance stays consistent", async ({ page: p }) => {
  await p.route("**/journeys/preview", async (r) => {
    const res = await r.fetch(),
      data = await res.json();
    if (data.assessment.transferBufferSource === "default_unknown_station") {
      data.requiredTransferMinutes = data.assessment.requiredTransferMinutes = 8;
      data.bufferMinutes = data.assessment.bufferMinutes = 3;
      data.summary.state = "Medium";
      data.assessment.risk = "MEDIUM";
    }
    await r.fulfill({ json: data });
  });
  await open(p);
  await button(p, "Edit").click();
  await p.getByRole("checkbox").check();
  await button(p, "Check connection").click();
  await check(p, "Medium risk");
  await expect(p.locator(".metric-row--total")).toContainText("3 min");
});
