import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("large package documentation uses a literal preview and a link to the full README", async ({
  page,
}) => {
  await page.goto("/package/large-readme-preview");
  const readme = page.locator("#readme");
  await expect(readme.locator("pre")).toContainText("<em>Preview</em>");
  await expect(readme.locator("em")).toHaveCount(0);
  await expect(
    readme.getByRole("link", { name: "Read the full README on npm" }),
  ).toHaveAttribute(
    "href",
    "https://www.npmjs.com/package/large-readme-preview?activeTab=readme",
  );
});

test("built server, metadata, sitemap, caching and registry errors", async ({
  page,
  request,
}, info) => {
  const pkg = "cache-" + info.project.name;
  for (let i = 0; i < 2; i++) {
    const response = await request.get("/package/" + pkg);
    expect(response.status()).toBe(200);
    const html = await response.text();
    for (const part of [
      "npm Download Statistics for " + pkg,
      "readme-usage",
      'rel="canonical" href="https://www.npmstats.info/package/' + pkg + '"',
      '"@type":"SoftwareSourceCode"',
      '"@type":"BreadcrumbList"',
      "language-js",
      "raw.githubusercontent.com/demo/project/HEAD/media/demo.png",
      "npm install " + pkg,
    ])
      expect(html).toContain(part);
  }
  await page.goto("/package/" + pkg);
  await expect(page.locator("#readme code.language-js .token.keyword").first()).toBeVisible();
  const log = await (
    await request.get("http://127.0.0.1:4391/requests")
  ).json();
  expect(log["/" + pkg]).toBe(1);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("https://www.npmstats.info/package/lodash");
  expect(sitemap).toContain("https://www.npmstats.info/package/@");
  expect(sitemap).toContain("https://www.npmstats.info/compare?a=react");
  expect(sitemap).not.toContain("/sponsor</loc>");
  expect(sitemap).not.toContain("/search</loc>");
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("https://www.npmstats.info/sitemap.xml");
  expect(robots).toContain("Disallow: /api/");
  expect(robots).not.toContain("Disallow: /share/");
  for (const [url, code, message] of [
    ["/package/absent", 404, "Package Not Found"],
    ["/user/none", 404, "User Not Found"],
    ["/user/many?page=27", 404, "User Not Found"],
    ["/package/unavailable", 502, "temporarily unavailable"],
    ["/user/scoped", 200, "@demo/tool"],
  ] as const) {
    const response = await request.get(url);
    expect(response.status()).toBe(code);
    const html = await response.text();
    expect(html).toContain(message);
    if (code >= 400) expect(html).toMatch(/name="robots" content="noindex"/);
  }
});
test("lookup, period navigation, chart, install controls and clipboard", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByRole("searchbox").fill("@demo/tool");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/\/package\/@demo\/tool$/);
  await expect(page.getByRole("heading", { name: "@demo/tool" })).toBeVisible();
  await expect(page.locator(".stock-plot svg").first()).toBeVisible();
  await page.getByRole("link", { name: "Daily", exact: true }).click();
  await expect(page.locator(".stock-plot")).toBeVisible();
  await page.getByLabel("Install method").selectOption("yarn");
  await page.getByLabel("Workspace").check();
  await expect(page.locator(".command code")).toContainText(
    "yarn workspace <workspace-name> add @demo/tool",
  );
  await page.getByLabel("Location").selectOption("global");
  await expect(page.getByLabel("Workspace")).toBeDisabled();
  await page.getByRole("button", { name: "Copy" }).click();
  await expect(page.getByRole("status")).toHaveText("Copied to clipboard!");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    "yarn global add @demo/tool",
  );
  await page.reload();
  await expect(page.getByLabel("Install method")).toHaveValue("yarn");
});
test("maintainer batches, pagination and browser-loaded cards", async ({
  page,
  request,
}) => {
  await page.setViewportSize({
    width: page.viewportSize()!.width,
    height: 460,
  });
  let cardRequests = 0;
  const end = "2026-01-03";
  const start = "2026-01-01";
  await page.route(
    "**/downloads/range/" + start + ":" + end + "/item-0",
    async (route) => {
      cardRequests++;
      const downloads = [10, 20, 30].map((downloads, i) => ({
        day: "2026-01-0" + (i + 1),
        downloads,
      }));
      await route.fulfill({ json: { start, end, downloads } });
    },
  );
  await page.goto("/user/many?period=last-week");
  await expect(page.locator(".metric")).toHaveText("15,060");
  await expect(page.locator(".listing li")).toHaveCount(10);
  const card = page.locator(".listing li").first();
  await expect(card.locator(".card-downloads")).toHaveText(
    "Weekly downloads: 60",
  );
  expect(cardRequests).toBe(0);
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator(".card-stock-plot svg g rect")).toHaveCount(3);
  await expect(card.locator(".plot-cursor")).toContainText(
    "2026-01-03 · 30 downloads",
  );
  await card.getByRole("slider").focus();
  await card.getByRole("slider").press("ArrowLeft");
  await expect(card.locator(".plot-cursor")).toContainText(
    "2026-01-02 · 20 downloads",
  );
  expect(cardRequests).toBe(1);
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page).toHaveURL(/period=last-week&page=2/);
  await page.route(
    "**/downloads/range/" + end + ":" + end + "/item-10",
    (route) =>
      route.fulfill({
        json: { start: end, end, downloads: [{ day: end, downloads: 60 }] },
      }),
  );
  await page.getByRole("link", { name: "Daily", exact: true }).click();
  await expect(page).toHaveURL(/period=last-day&page=2/);
  await expect(page.locator(".listing li").first()).toContainText("item-10");
  const daily = page.locator(".listing li").first();
  await daily.scrollIntoViewIfNeeded();
  await expect(daily.locator(".card-downloads")).toHaveText(
    "Daily downloads: 60",
  );
  await expect(daily.locator(".card-stock-plot svg circle")).toHaveCount(1);
  await expect(daily.getByRole("slider")).toHaveCount(0);
  const keys = Object.keys(
    await (await request.get("http://127.0.0.1:4391/requests")).json(),
  );
  expect(keys.some((k) => k.includes("from=250"))).toBe(true);
  expect(
    keys.some(
      (k) =>
        k.startsWith("/downloads/point/") &&
        k.split("/").pop()!.split(",").length === 128,
    ),
  ).toBe(true);
});
test("scoped package cards chart only the selected monthly or yearly window", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route(
    /\/downloads\/range\/last-(?:month|year)\/%40demo%2Ftool$/i,
    async (route) => {
      const period = new URL(route.request().url()).pathname.split("/")[3];
      requests.push(period);
      const start = "2025-01-01";
      const samples = period === "last-month" ? 30 : 365;
      const downloads = Array.from({ length: samples }, (_, i) => ({
        day: new Date(Date.parse(start) + i * 86400000)
          .toISOString()
          .slice(0, 10),
        downloads: 10,
      }));
      await route.fulfill({
        json: { start, end: downloads.at(-1)!.day, downloads },
      });
    },
  );
  for (const { period, label, total, points } of [
    { period: "last-month", label: "Monthly", total: 300, points: 30 },
    { period: "last-year", label: "Yearly", total: 3650, points: 12 },
  ]) {
    await page.goto("/user/scoped?period=" + period);
    const card = page.locator(".listing li");
    await card.scrollIntoViewIfNeeded();
    await expect(card.locator(".card-downloads")).toHaveText(
      label + " downloads: " + total.toLocaleString("en-US"),
    );
    await expect(card.locator(".card-stock-plot svg g rect")).toHaveCount(
      points,
    );
  }
  expect(requests).toEqual(["last-month", "last-year"]);
});

test("server-rendered links and form work without JavaScript", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL });
  await page.goto("/");
  await page.getByRole("searchbox").fill("@owner");
  await page.getByRole("button", { name: "Search" }).click();
  await page.getByRole("link", { name: "@owner User" }).click();
  await page.getByRole("link", { name: "@demo/tool", exact: true }).click();
  await expect(page.locator(".command code")).toContainText(
    "npm install @demo/tool",
  );
  await expect(page.locator(".markdown-body")).toContainText(
    "Package documentation",
  );
  await page.close();
});
test("accessible pages and responsive navigation", async ({ page }, info) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByText("Skip to content")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
  if (info.project.name === "mobile")
    await page.getByText("Menu", { exact: true }).click();
  const nav = page.getByRole("navigation", {
    name: info.project.name === "mobile" ? "Mobile" : "Main",
    exact: true,
  });
  await expect(page.getByRole("link", { name: "Search", exact: true })).toBeVisible();
  await expect(
    nav.getByRole("link", { name: "GitHub repository" }),
  ).toBeVisible();
  if (info.project.name === "mobile") {
    const github = nav.getByRole("link", { name: "GitHub repository" });
    await expect(github.getByText("GitHub")).toBeVisible();
    const positions = await nav.locator("a svg").evaluateAll(icons => icons.map(icon => icon.getBoundingClientRect().left));
    expect(new Set(positions).size).toBe(1);
  }
  const searchControlHeights = await page
    .locator("main registry-search :is(input, button)")
    .evaluateAll((controls) =>
      controls.map((control) => control.getBoundingClientRect().height),
    );
  expect(new Set(searchControlHeights).size).toBe(1);
  await page.getByRole("link", { name: "About", exact: true }).click();
  await expect(page.getByRole("heading", { name: "About" })).toBeVisible();
  const about = page.locator(".article");
  await expect(about).toContainText("The second version moved to Next.js.");
  await expect(about).toContainText(
    "This is the third version, rebuilt with Astro",
  );
  await expect(about).toContainText("The source code is available on GitHub");
  await expect(about).toContainText("on the sponsor page");
  await expect(about).toContainText("see my work on GitHub and Upwork.");
  for (const route of [
    "/",
    "/package/demo",
    "/user/owner",
    "/about",
    "/sponsor",
    "/package/absent",
  ]) {
    await page.goto(route);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(violations.map((v) => [v.id, v.nodes.map((n) => n.target)])).toEqual(
      [],
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBe(true);
  }
});

test("published README fallback, rich text and yearly summaries", async ({
  page,
}) => {
  await page.route("https://raw.githubusercontent.com/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>',
    }),
  );
  await page.goto("/package/typescript?period=last-year");
  const readme = page.locator(".markdown-body");
  await expect(
    readme.getByRole("heading", { name: "TypeScript" }),
  ).toBeVisible();
  await expect(readme.getByRole("link", { name: "Usage" })).toHaveAttribute(
    "href",
    "#readme-usage",
  );
  await expect(readme.locator("#readme-usage")).toBeVisible();
  await readme.getByText("Example", { exact: true }).click();
  await expect(readme.getByRole("img", { name: "Demo" })).toHaveAttribute(
    "width",
    "32",
  );
  await expect(readme.getByRole("table")).toBeVisible();
  const logo = readme.getByRole("img", { name: "Theme logo" });
  await logo.scrollIntoViewIfNeeded();
  for (const theme of ["dark", "light"] as const) {
    await page.emulateMedia({ colorScheme: theme });
    await expect
      .poll(() => logo.evaluate((el) => (el as HTMLImageElement).currentSrc))
      .toBe(
        "https://raw.githubusercontent.com/demo/project/HEAD/packages/compiler/media/" +
          theme +
          ".png",
      );
  }
  await expect(logo).toHaveAttribute(
    "srcset",
    /https:\/\/example.org\/light-large.png 2x/,
  );
  await expect(readme.locator("form")).toHaveCount(0);
  await page.getByRole("button", { name: "View counts" }).click();
  await expect(page.locator(".data-table tbody tr")).toHaveCount(1);
  await expect(page.locator(".data-table tbody")).toContainText("Jan 2026");
  await expect(page.locator(".data-table tbody")).toContainText("60");
  await page.emulateMedia({ colorScheme: "dark" });
  const darkBackground = await readme.evaluate(
    (el) => getComputedStyle(el).backgroundColor,
  );
  await page.emulateMedia({ colorScheme: "light" });
  expect(
    await readme.evaluate((el) => getComputedStyle(el).backgroundColor),
  ).toEqual(darkBackground);
  await page.goto("/package/missing-readme");
  await expect(
    page.getByRole("link", { name: "Visit homepage" }),
  ).toBeVisible();
});

test("package content remains indexable through download outages and recovers", async ({
  page,
}, info) => {
  for (const failure of ["404", "503", "429", "timeout", "invalid"]) {
    const name = "outage-" + failure + "-" + info.project.name;
    const path = "/package/" + name + "?period=last-month";
    expect((await page.goto(path))?.status()).toBe(200);
    await expect(page.locator("h1").first()).toHaveText(name);
    await expect(page.locator("link[rel=canonical]")).toHaveAttribute(
      "href",
      "https://www.npmstats.info/package/" + name,
    );
    await expect(page.locator("meta[name=robots]")).toHaveCount(0);
    await expect(page.locator(".markdown-body")).toContainText(
      "Package documentation",
    );
    await expect(page.locator(".command")).toContainText(name);
    await expect(
      page.getByRole("link", { name: "tslib", exact: true }),
    ).toHaveAttribute("href", /package\/tslib/);
    await expect(page.locator(".metric")).toHaveText("Unavailable");
    await expect(page.locator("a[download]")).toHaveCount(0);
    await page.getByRole("link", { name: "Retry counts" }).click();
    await expect(page.locator(".metric")).toHaveText("60");
    await expect(page.locator("a[download]")).toHaveCount(1);
  }
});

test("package exports agree with incomplete and duplicate daily counts", async ({
  page,
}) => {
  for (const [pkg, total, middle] of [
    ["gap", "Unavailable", ""],
    ["duplicate", "60", "20"],
  ]) {
    await page.goto("/package/" + pkg);
    await expect(page.locator(".metric")).toHaveText(total);
    const table = page.locator(".data-table");
    await page.getByRole("button", { name: "View counts" }).click();
    await expect(table.locator("tbody tr").nth(1)).toContainText(
      middle || "Unavailable",
    );
    const csv = decodeURIComponent(
      (await page.locator("a[download]").getAttribute("href"))!,
    );
    expect(csv).toContain("2026-01-02," + middle + "\r\n");
  }
});

test("sitemap contains distinct canonical locations and no synthetic last-modified dates", async ({
  page,
  request,
}) => {
  const xml = await (await request.get("/sitemap.xml")).text();
  const result = await page.evaluate((xml) => {
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    const nonBlogLastmod = [...doc.querySelectorAll("url")].filter((url) => {
      if (!url.querySelector("lastmod")) return false;
      const loc = url.querySelector("loc")?.textContent ?? "";
      const pathname = loc ? new URL(loc).pathname : "";
      return pathname !== "/blog" && !pathname.startsWith("/blog/");
    }).length;
    return {
      urls: [...doc.querySelectorAll("loc")].map((el) => el.textContent),
      unexpected: doc.querySelectorAll("parsererror").length + nonBlogLastmod,
    };
  }, xml);
  expect(result.unexpected).toBe(0);
  expect(result.urls.length).toBe(new Set(result.urls).size);
  expect(
    result.urls.every(
      (s) => s && new URL(s).origin === "https://www.npmstats.info",
    ),
  ).toBe(true);
  expect(result.urls.some((s) => s?.includes("/package/@"))).toBe(true);
  expect(result.urls.some((s) => s?.includes("period=last-month"))).toBe(false);
  expect(result.urls).toEqual(
    expect.arrayContaining(
      ["/about", "/privacy", "/user/antoniormrzz"].map(
        (p) => "https://www.npmstats.info" + p,
      ),
    ),
  );
});

test("the package and mobile menu fit at high zoom", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 850 });
  await page.addInitScript(() =>
    localStorage.setItem("dependencies-layout", "list"),
  );
  await page.goto("/package/%40stdlib%2Fmath-base-special");
  await page.evaluate(() => {
    document.documentElement.style.setProperty("zoom", "200%");
  });
  await page.getByText("Menu", { exact: true }).click();
  const nav = page.getByRole("navigation", { name: "Mobile" });
  await expect(
    nav.getByRole("link", { name: "About", exact: true }),
  ).toBeVisible();
  const bounds = await nav.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await page.keyboard.press("Escape");
  await expect(page.getByText("Menu", { exact: true })).toBeFocused();
  await page.locator(".license").focus();
  await expect(page.getByRole("tooltip")).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
});
