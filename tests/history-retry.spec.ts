import { expect, test } from "@playwright/test";

const scopedRange = /\/downloads\/range\/last-month\/%40demo%2Ftool$/i;
const day = "2026-01-03";
const history = { start: day, end: day, downloads: [{ day, downloads: 17 }] };

test("a scoped maintainer card recovers from a dropped connection and a short provider cooldown", async ({
  page,
}) => {
  const calls: number[] = [];
  await page.route(scopedRange, async (route) => {
    calls.push(Date.now());
    if (calls.length === 1) return route.abort("connectionreset");
    if (calls.length === 2)
      return route.fulfill({
        status: 429,
        headers: {
          "Retry-After": "2",
          "Access-Control-Expose-Headers": "Retry-After",
          "Access-Control-Allow-Origin": "*",
        },
        body: "",
      });
    return route.fulfill({ json: history });
  });
  await page.goto("/user/scoped");
  const card = page.locator(".listing li");
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator(".card-downloads")).toHaveText(
    "Monthly downloads: 17",
    { timeout: 8000 },
  );
  await expect(card.locator(".card-stock-plot")).toBeVisible();
  expect(calls).toHaveLength(3);
  expect(calls[2] - calls[1]).toBeGreaterThanOrEqual(1950);
});

test("card retries stop on exhaustion, missing packages, or a long cooldown", async ({
  page,
}) => {
  for (const [status, attempts] of [
    [503, 3],
    [404, 1],
    [429, 1],
  ]) {
    let calls = 0;
    await page.route(scopedRange, (route) => {
      calls++;
      return route.fulfill({
        status,
        headers: {
          "Retry-After": status === 429 ? "300" : "0",
          "Access-Control-Expose-Headers": "Retry-After",
          "Access-Control-Allow-Origin": "*",
        },
        body: "",
      });
    });
    await page.goto("/user/scoped");
    const card = page.locator(".listing li");
    await card.scrollIntoViewIfNeeded();
    await expect(card.getByText("Download history unavailable.")).toBeVisible({
      timeout: 7000,
    });
    expect(calls).toBe(attempts);
    await page.unroute(scopedRange);
  }
});

test("a server-rendered card count stays visible while history retries", async ({
  page,
}) => {
  const cardRequest = /\/downloads\/range\/2026-01-01:2026-01-03\/item-0$/;
  let calls = 0;
  await page.route(cardRequest, (route) => {
    calls++;
    return calls === 1
      ? route.fulfill({ status: 502, body: "" })
      : route.fulfill({ json: history });
  });
  // This card must exercise its own retry even when the cohort chart loads first.
  await page.route(/\/downloads\/range\/[^/]+\/item-[^/]*,/, async (route) => {
    const response = await route.fetch();
    const series = await response.json();
    delete series["item-0"];
    await route.fulfill({ json: series });
  });
  await page.goto("/user/many?period=last-week");
  const card = page.locator(".listing li").first();
  await expect(card.locator(".card-downloads")).toHaveText(
    "Weekly downloads: 60",
  );
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator(".card-stock-plot")).toBeVisible();
  await expect(card.locator(".card-downloads")).toHaveText(
    "Weekly downloads: 60",
  );
  expect(calls).toBe(2);
});

test("switching chart sources cancels the pending retry", async ({ page }) => {
  let calls = 0;
  await page.route("https://data.jsdelivr.com/**", (route) => {
    calls++;
    return route.fulfill({
      status: 503,
      headers: {
        "Retry-After": "5",
        "Access-Control-Expose-Headers": "Retry-After",
        "Access-Control-Allow-Origin": "*",
      },
      body: "",
    });
  });
  await page.goto("/package/demo");
  await page.clock.install();
  const response = page.waitForResponse("https://data.jsdelivr.com/**");
  await page.getByRole("button", { name: "jsDelivr CDN hits" }).click();
  await response;
  await page.getByRole("button", { name: "npm downloads" }).click();
  await page.clock.fastForward(10000);
  await expect(page.locator(".metric")).toHaveText("60");
  expect(calls).toBe(1);
});
