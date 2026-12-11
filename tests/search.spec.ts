import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("immediate Enter beats the timer and the package wins a name collision", async ({
  page,
}, info) => {
  let suggestions = 0;
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === "/api/search") suggestions++;
  });
  await page.goto("/");
  await page.clock.install({ time: new Date("2026-01-01T12:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T12:01:00Z"));
  const q = "collision-enter-" + info.project.name;
  const input = page.getByRole("searchbox");
  await input.fill(q);
  await input.press("Enter");
  await expect(page).toHaveURL(new RegExp("/package/" + q + "$"));
  expect(suggestions).toBe(0);
});

test("typing debounces, ranks a verified user first, and shares the results cache", async ({
  page,
  request,
}, info) => {
  const q = "collision-dropdown-" + info.project.name;
  await page.goto("/");
  await page.clock.install({ time: new Date("2026-01-01T12:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T12:01:00Z"));
  const input = page.getByRole("searchbox");
  const queries: string[] = [];
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (u.pathname === "/api/search") queries.push(u.searchParams.get("q")!);
  });
  const examples = page.locator(".examples");
  const before = await examples.boundingBox();
  await input.fill("coll");
  await page.clock.fastForward(250);
  await input.fill(q);
  await page.clock.fastForward(299);
  expect(queries).toEqual([]);
  await page.clock.fastForward(1);
  const popup = page.locator("main .search-popup");
  const links = popup.getByRole("link");
  await expect(links).toHaveCount(8);
  await expect(links.nth(0)).toHaveAccessibleName("@" + q + " User");
  await expect(links.first().locator("img")).toHaveAttribute(
    "src",
    /thumbs\/png\?seed=collision-dropdown-/,
  );
  await expect(links.last()).toHaveCSS("border-top-left-radius", "0px");
  await expect(links.nth(1)).toHaveText(q);
  await expect(links.nth(2)).toHaveText(q + "-tools");
  expect(queries).toEqual([q]);
  expect((await examples.boundingBox())?.y).toBe(before?.y);
  await input.press("ArrowDown");
  await expect(links.first()).toBeFocused();
  await links.first().press("ArrowUp");
  await expect(input).toBeFocused();
  await links.last().click();
  await expect(page).toHaveURL(/\/search\?q=/);
  const match = page
    .getByRole("list", { name: "Matching user" })
    .getByRole("listitem")
    .getByRole("link");
  await expect(match).toHaveAccessibleName("@" + q + " User");
  await expect(match.locator("img")).toHaveCSS("width", "44px");
  const width = await page
    .locator(".search-results")
    .evaluate((el) => el.clientWidth);
  expect((await match.boundingBox())!.width).toBeCloseTo(width, 0);
  await expect(page.locator(".search-results a").first()).toHaveText(q);
  const resolve = await request.get("/search/resolve?q=" + q, {
    maxRedirects: 0,
  });
  expect(resolve.headers().location).toContain("/package/" + q);
  const counts = await (
    await request.get("http://127.0.0.1:4391/requests")
  ).json();
  const keys = Object.keys(counts).filter((k) =>
    decodeURIComponent(k).includes(q),
  );
  expect(keys).toHaveLength(2);
  expect(
    keys.every((k) => k.startsWith("/-/v1/search?") && counts[k] === 1),
  ).toBe(true);
});

test("header search cancels superseded and dismissed requests and restores focus", async ({
  page,
}) => {
  await page.goto("/about");
  const trigger = page.getByRole("link", { name: "Search", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog"),
    input = dialog.getByRole("searchbox");
  await expect(input).toBeFocused();
  // Delay completion of the first fetch even after abort, exercising the stale-result guard.
  await page.evaluate(() => {
    const native = window.fetch.bind(window);
    const state = window as typeof window & {
      oldAborted?: boolean;
      releaseOld?: () => void;
    };
    window.fetch = (url, init) => {
      if (!String(url).includes("/api/search?q=old-query"))
        return native(url, init);
      init?.signal?.addEventListener("abort", () => {
        state.oldAborted = true;
      });
      return new Promise<Response>((resolve) => {
        state.releaseOld = () =>
          resolve(
            Response.json({
              user: null,
              packages: ["old-query"],
              partial: false,
            }),
          );
      });
    };
  });
  await input.fill("old-query");
  await page.waitForFunction(() => "releaseOld" in window);
  await input.fill("demo");
  await page.waitForFunction(() => "oldAborted" in window);
  await expect(dialog.getByRole("link", { name: "@demo User" })).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { releaseOld: () => void }).releaseOld(),
  );
  await expect(dialog.getByRole("link", { name: "old-query" })).toHaveCount(0);
  const axe = await new AxeBuilder({ page })
    .include(".registry-dialog")
    .analyze();
  expect(axe.violations.map((v) => v.id)).toEqual([]);
  await input.press("Escape");
  await expect(dialog.locator(".search-popup")).toBeHidden();
  await expect(dialog).toBeVisible();
  await input.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("submit during pending suggestions and recover from independent upstream failures", async ({
  page,
  request,
}) => {
  await page.goto("/search");
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/search?*", async (route) => {
    await gate;
    await route.abort().catch(() => {});
  });
  const input = page.getByRole("searchbox");
  const started = page.waitForRequest("**/api/search?*");
  await input.fill("@owner");
  await started;
  await input.press("Enter");
  release();
  await expect(page.locator(".search-user")).toHaveAccessibleName(
    "@owner User",
  );
  await expect(page.locator(".search-results li")).toHaveCount(0);
  const partial = await (
    await request.get("/api/search?q=offline-user")
  ).json();
  expect(partial.partial).toBe(true);
  expect(partial.packages.length).toBeGreaterThan(0);
  const failure = await request.get("/search/resolve?q=unavailable-package", {
    maxRedirects: 0,
  });
  expect(failure.headers().location).toContain("lookup=unavailable");
  const one = await request.get("/search/resolve?q=x", { maxRedirects: 0 });
  expect(one.headers().location).toContain("/package/x");
});

test("a package omitted by keyword search appears in both views from one HEAD lookup", async ({
  page,
  request,
}, info) => {
  const q = "head-only-" + info.project.name;
  await page.goto("/");
  const input = page.getByRole("searchbox");
  await input.fill(q);
  const popup = page.locator("main .search-popup");
  await expect(popup.getByRole("link").first()).toHaveText(q);
  await popup.getByRole("link", { name: "All results" }).click();
  await expect(
    page.getByRole("link", { name: q + " Exact package" }),
  ).toHaveAttribute("href", "/package/" + q);
  const counts = await (
    await request.get("http://127.0.0.1:4391/requests")
  ).json();
  expect(counts["/" + q]).toBe(1);
});

test("short queries, IME composition and dismissed queries do not send stale searches", async ({
  page,
}) => {
  await page.goto("/");
  await page.clock.install({ time: new Date("2026-01-01T12:00:00Z") });
  await page.clock.pauseAt(new Date("2026-01-01T12:01:00Z"));
  const input = page.getByRole("searchbox");
  const queries: string[] = [];
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.pathname === "/api/search")
      queries.push(url.searchParams.get("q")!);
  });
  await input.fill("a");
  await page.clock.fastForward(500);
  await input.dispatchEvent("compositionstart");
  await input.fill("composing");
  await page.clock.fastForward(500);
  expect(queries).toEqual([]);
  await input.dispatchEvent("compositionend");
  await input.press("Escape");
  await page.clock.fastForward(500);
  expect(queries).toEqual([]);
  await input.fill("demo");
  await page.clock.fastForward(300);
  await expect(page.locator("main .search-popup")).toBeVisible();
  expect(queries).toEqual(["demo"]);
});

test("tap the verified user directly from the mobile header", async ({
  browser,
  baseURL,
}, info) => {
  test.skip(info.project.name !== "mobile", "Touch interaction");
  const context = await browser.newContext({
    baseURL,
    viewport: { width: 320, height: 720 },
    isMobile: true,
    hasTouch: true,
  });
  try {
    const page = await context.newPage();
    await page.goto("/about");
    await page.getByRole("link", { name: "Search", exact: true }).tap();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("searchbox").fill("demo");
    await dialog.getByRole("link", { name: "@demo User" }).tap();
    await expect(page).toHaveURL(/\/user\/demo$/);
  } finally {
    await context.close();
  }
});

test("new suggestions start at the top of the list, inline and in the header", async ({
  page,
}) => {
  await page.setViewportSize({ width: 540, height: 450 });
  await page.goto("/search?q=first");
  for (const surface of ["main", ".registry-dialog"]) {
    if (surface === ".registry-dialog")
      await page.getByRole("link", { name: "Search", exact: true }).click();
    const root = page.locator(surface);
    const input = root.getByRole("searchbox");
    const list = root.locator(".search-popup");
    await input.fill("collision-first");
    await expect(list.getByRole("link").first()).toHaveAccessibleName(
      "@collision-first User",
    );
    const bottom = await list.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
      return el.scrollTop;
    });
    expect(bottom).toBeGreaterThan(0);
    await input.fill("collision-second");
    await expect(list.getByRole("link").first()).toHaveAccessibleName(
      "@collision-second User",
    );
    expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
    await input.press("Escape");
  }
});

test("submitting new keywords opens the full results page at the top", async ({ page }) => {
  await page.goto("/search?q=start");
  const input = page.getByRole("main").getByRole("searchbox");
  await input.fill("new keywords");
  const before = await page.evaluate(() => {
    window.scrollTo(0, document.documentElement.scrollHeight);
    return window.scrollY;
  });
  expect(before).toBeGreaterThan(0);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/search\?q=new\+keywords$/);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("rate-limited search and release API responses show clear retry messages", async ({
  page,
}) => {
  await page.route("**/api/search?*", (route) =>
    route.fulfill({
      status: 429,
      headers: { "Retry-After": "60" },
      body: "Too many requests",
    }),
  );
  await page.goto("/");
  await page.getByRole("searchbox").fill("react");
  await expect(page.locator("main .search-popup")).toContainText(
    "Too many requests — wait a moment and try again.",
  );

  await page.route("**/api/releases?*", (route) =>
    route.fulfill({
      status: 429,
      headers: { "Retry-After": "60" },
      body: "Too many requests",
    }),
  );
  await page.goto("/package/react");
  await page.locator("#dependencies").scrollIntoViewIfNeeded();
  await expect(page.locator(".release-strip")).toContainText(
    "Too many requests — wait a moment and retry.",
  );
});
