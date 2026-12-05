import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("trusted publisher, bounded dependency flow and persistent accessible list", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto("/package/vite");
  await expect(page.getByText("Published via GitHub Actions")).toBeVisible();
  await expect(page.getByRole("link", { name: "GitHub Actions" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("link", { name: "@vitebot" })).toHaveAttribute(
    "href",
    /\/user\/vitebot/,
  );
  const widget = page.locator("dependency-view");
  await expect(widget.getByRole("button", { name: "Graph" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const runtime = widget.getByRole("region", { name: "Runtime dependencies" });
  await expect(runtime.locator("li > a")).toHaveCount(9);
  const overflow = runtime.locator("summary");
  await overflow.click();
  await expect(runtime.locator(".overflow-links a")).toHaveCount(200);
  await expect(
    runtime.getByText("6 additional dependencies beyond the display limit."),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(overflow).toBeFocused();
  const peers = widget.getByRole("region", { name: "Peer dependencies" });
  await expect(peers.locator("li > a")).toHaveCount(3);
  await expect(
    peers.getByRole("link", { name: /@demo\/tool/ }),
  ).toHaveAttribute("href", /%40demo%2Ftool/);
  await expect(peers.getByText(/optional/)).toBeVisible();
  await peers.locator("summary").click();
  await expect(peers.locator(".overflow-links a")).toBeVisible();
  const bounds = await peers.locator(".overflow-links").boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
  await widget.getByRole("button", { name: "List" }).click();
  await page.reload();
  await expect(widget.getByRole("button", { name: "List" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const plain = await browser.newPage({ baseURL, javaScriptEnabled: false });
  await plain.goto("/package/vite");
  await plain.locator(".peers summary").click();
  await expect(plain.locator(".peers .overflow-links a")).toBeVisible();
  await expect(
    plain.getByRole("heading", { name: "README", exact: true }),
  ).toHaveCount(0);
  await plain.close();
});

test("exports follow the displayed range, and missing upstream counts leave the listing usable", async ({
  page,
}) => {
  await page.goto("/user/many?period=last-week");
  const href = await page
    .getByRole("link", { name: "Export top 50 CSV" })
    .getAttribute("href");
  const rows = decodeURIComponent(href!.split(",").slice(1).join(","))
    .trim()
    .split("\r\n");
  expect(rows).toHaveLength(51);
  expect(rows[1]).toBe("1,item-0,2026-01-01,2026-01-03,60");
  await expect(page.locator(".stock-plot").first()).toBeVisible();
  await page.getByText("Compare line chart and counts").click();
  await expect(page.locator(".stock-plot tbody tr").last()).toContainText(
    "1,500",
  );
  await page.goto("/user/badcounts");
  await expect(page.getByRole("link", { name: "Retry counts" })).toBeVisible();
  await expect(page.locator(".listing")).toContainText("fail-point");
  await expect(page.locator("[download]")).toHaveCount(0);
  await page.goto("/user/scoped");
  await expect(page.getByText(/1 scoped excluded/)).toBeVisible();
  for (const [period, expected] of [
    ["last-month", "2026-01-03,30"],
    ["last-year", "2026-01,2026-01-01,2026-01-03,60"],
  ]) {
    await page.goto("/package/demo?period=" + period);
    expect(
      decodeURIComponent(
        (await page.locator("[download]").getAttribute("href"))!,
      ),
    ).toContain(expected);
  }
});

test("stock inspection, responsive layout and on-demand CDN usage", async ({
  page,
}) => {
  let cdn = 0;
  await page.route("https://data.jsdelivr.com/**", (route) => {
    expect(decodeURIComponent(route.request().url())).toContain(
      "/npm/@demo/tool?period=month",
    );
    cdn++;
    return route.fulfill({
      json: { hits: { total: 42, dates: { "2026-01-03": 42 } } },
    });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/package/%40demo%2Ftool");
  const slider = page.getByRole("slider", { name: "Inspect download count" });
  await slider.focus();
  await page.keyboard.press("Home");
  await expect(slider).toHaveAttribute(
    "aria-valuetext",
    /2026-01-01 · 10 downloads/,
  );
  expect(cdn).toBe(0);
  await page.getByText("jsDelivr CDN hits").click();
  await expect(page.getByText("42 CDN hits")).toBeVisible();
  expect(cdn).toBe(1);
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/package/vite");
  await page.locator(".peers summary").click();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    result.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
  ).toEqual([]);
});
