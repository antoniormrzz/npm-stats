import { expect, test } from "@playwright/test";

test.use({ javaScriptEnabled: false });

test("HTML allows Cloudflare's injected performance beacon at its published paths", async ({
  request,
}) => {
  const response = await request.get("/");
  const policy = response.headers()["content-security-policy"] ?? "";
  const scripts = policy.match(/\bscript-src ([^;,]+)/)?.[1].split(/\s+/) ?? [];
  expect(scripts).toContain(
    "https://static.cloudflareinsights.com/beacon.min.js",
  );
  expect(scripts).toContain(
    "https://static.cloudflareinsights.com/beacon.min.js/",
  );
  expect(scripts).not.toContain("https://static.cloudflareinsights.com");
});

test("search, comparisons and API responses give crawlers the intended signals", async ({
  page,
  request,
}) => {
  await page.goto("/search?q=react");
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex",
  );
  await expect(
    page.getByRole("link", { name: "keyword-0", exact: true }),
  ).toBeVisible();
  await page.goto("/search");
  await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://www.npmstats.info/search",
  );
  await page.goto("/compare?utm_source=test&b=vue&a=react&mode=growth");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    "https://www.npmstats.info/compare?a=react&b=vue&mode=growth",
  );
  expect(
    (await request.get("/api/search?q=react")).headers()["x-robots-tag"],
  ).toBe("noindex");
  const missing = await page.goto("/no-such-page");
  expect(missing?.status()).toBe(404);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    "content",
    "noindex",
  );
});

test("both app cards and footer links fit the homepage without hiding overflow", async ({
  page,
}, info) => {
  await page.goto("/");
  for (const [width, height] of info.project.name === "desktop"
    ? [
        [1280, 720],
        [1366, 768],
        [1440, 900],
        [1920, 1080],
      ]
    : [
        [320, 568],
        [390, 844],
      ]) {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => document.fonts.ready);
    const cards = page.getByRole("complementary");
    for (const name of ["Electremote", "Givetron"]) {
      const href = "https://" + name.toLowerCase() + ".netlify.app/";
      const card = cards.getByRole("link", { name: new RegExp(name) });
      await expect(card).toHaveAttribute("href", href);
      await expect(card).toHaveAccessibleDescription("Opens in a new tab.");
      await expect(
        page.getByRole("contentinfo").getByRole("link", { name }),
      ).toHaveAttribute("href", href);
    }
    const dimensions = await page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      height: document.documentElement.scrollHeight,
      searchBottom: document
        .querySelector(".search-panel")!
        .getBoundingClientRect().bottom,
      cardsTop: document.querySelector(".app-cards")!.getBoundingClientRect()
        .top,
      footerBottom: document.querySelector("footer")!.getBoundingClientRect()
        .bottom,
    }));
    expect(dimensions.width).toBeLessThanOrEqual(width);
    expect(dimensions.cardsTop).toBeGreaterThanOrEqual(dimensions.searchBottom);
    if (width >= 1280) {
      expect(dimensions.height).toBeLessThanOrEqual(height);
      expect(dimensions.footerBottom).toBeLessThanOrEqual(height + 1);
    }
  }
});

test("only successful public representations can enter a shared response cache", async ({
  request,
}) => {
  const path = "/package/demo?period=last-month";
  expect((await request.get(path)).headers()["cache-control"]).toMatch(
    /s-maxage=[1-9]/,
  );
  for (const response of [
    await request.get(path, { headers: { Cookie: "session=test" } }),
    await request.get(path + "&noise=test"),
    await request.get(path + "&period=last-week"),
    await request.get("/package/absent"),
    await request.get("/api/search?q=demo"),
  ])
    expect(response.headers()["cache-control"]).toContain("no-store");
});
