import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("built server, metadata, sitemap, caching and registry errors", async ({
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
      'rel="canonical" href="https://www.npmstats.info/package/' +
        pkg +
        '?period=last-month"',
      "language-js",
      "raw.githubusercontent.com/demo/project/HEAD/media/demo.png",
      "npm install " + pkg,
    ])
      expect(html).toContain(part);
  }
  const log = await (
    await request.get("http://127.0.0.1:4391/requests")
  ).json();
  expect(log["/" + pkg]).toBe(1);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain(
    "https://www.npmstats.info/package/lodash?period=last-month",
  );
  expect(sitemap).toContain("%2F");
  expect(await (await request.get("/robots.txt")).text()).toContain(
    "https://www.npmstats.info/sitemap.xml",
  );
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
}, info) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/");
  await page.getByLabel("Search by").selectOption("package");
  await page.getByLabel("Name", { exact: true }).fill("@demo/tool");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page).toHaveURL(/%40demo%2Ftool\?period=last-month/i);
  await expect(page.getByRole("heading", { name: "@demo/tool" })).toBeVisible();
  await expect(page.locator(".chart svg").first()).toBeVisible();
  if (info.project.name === "desktop") {
    await page.locator(".chart svg").first().hover();
    await expect(page.locator(".MuiChartsTooltip-root")).toBeVisible();
  }
  await page.getByRole("link", { name: "Daily", exact: true }).click();
  await expect(page.locator(".chart")).toHaveCount(0);
  await page.getByLabel("Package manager").selectOption("yarn");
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
  await expect(page.getByLabel("Package manager")).toHaveValue("yarn");
});
test("maintainer batches, pagination and browser-loaded cards", async ({
  page,
  request,
}) => {
  await page.goto("/user/many?period=last-week");
  await expect(page.locator(".metric")).toHaveText("15,060");
  await expect(page.locator(".listing li")).toHaveCount(10);
  await expect(page.locator(".listing li").first()).toContainText(
    "Total downloads: 60",
  );
  await page.getByRole("link", { name: "Next →" }).click();
  await expect(page).toHaveURL(/period=last-week&page=2/);
  await page.getByRole("link", { name: "Daily", exact: true }).click();
  await expect(page).toHaveURL(/period=last-day&page=2/);
  await expect(page.locator(".listing li").first()).toContainText("item-10");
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
test("server-rendered links and form work without JavaScript", async ({
  browser,
  baseURL,
}) => {
  const page = await browser.newPage({ javaScriptEnabled: false, baseURL });
  await page.goto("/");
  await page.getByLabel("Name", { exact: true }).fill("owner");
  await page.getByRole("button", { name: "Search" }).click();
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
  await expect(nav.getByRole("link", { name: "Search" })).toBeVisible();
  await expect(
    nav.getByRole("link", { name: "GitHub repository" }),
  ).toBeVisible();
  const searchControlHeights = await page
    .locator(".search-form :is(input, select, button)")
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
  await page.getByText("View monthly counts").click();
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
  ).not.toEqual(darkBackground);
  await page.goto("/package/missing-readme");
  await expect(
    page.getByRole("link", { name: "Visit homepage" }),
  ).toBeVisible();
});
