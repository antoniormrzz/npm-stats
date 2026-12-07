import { test, expect } from "@playwright/test";

for (const failure of ["timeout", "busy"]) {
  test(
    `monthly profile shows the total on the first visit after a transient npm failure (${failure})`,
    async ({ page, request }, info) => {
      const owner = "first-load-" + failure + "-" + info.project.name;
      await page.goto("/user/" + owner);
      await expect(page.locator(".metric")).toHaveText("1,620");
      await expect(
        page.getByText(/27 measured · 102 scoped excluded · 0 unavailable/),
      ).toBeVisible();
      await expect(
        page.getByRole("link", { name: "Export top 27 CSV" }),
      ).toBeVisible();
      const reads = await (
        await request.get("http://127.0.0.1:4391/requests")
      ).json();
      const group = Array.from({ length: 27 }, (_, i) => owner + "-" + i).join(
        ",",
      );
      expect(reads["/downloads/point/last-month/" + group]).toBe(
        failure === "timeout" ? 2 : 3,
      );
    },
  );
}

test("top 50 exports survive one failed group and use a fixed comparison cohort", async ({
  page,
  request,
}, info) => {
  const owner = "cohort-" + info.project.name;
  const logs = async () =>
    (await (
      await request.get("http://127.0.0.1:4391/requests")
    ).json()) as Record<string, number>;
  for (const [period, days] of [
    ["last-day", 1],
    ["last-week", 7],
    ["last-month", 30],
    ["last-year", 365],
  ] as const) {
    const url = "/user/" + owner + "?period=" + period + "&sort=downloads";
    await page.goto(url);
    const expected = Array.from({ length: 130 }, (_, i) => ({
      name: owner + "-" + i,
      rate: i + 1,
      total: days * (i + 1) + (i === 0 ? 1200 : 0),
    })).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
    const all = expected.reduce((n, row) => n + row.total, 0);
    const top = expected.slice(0, 50);
    const previous = top.reduce((n, row) => n + row.rate * 28, 0);
    const change = top.some((row) => row.rate === 1) ? 1200 : 0;
    const start = new Date(Date.UTC(2026, 11, 32 - days))
      .toISOString()
      .slice(0, 10);
    const link = page.getByRole("link", { name: "Export top 50 CSV" });
    const csv = decodeURIComponent(
      (await link.getAttribute("href"))!.split(",").slice(1).join(","),
    );
    expect(csv.trimEnd().split("\r\n").slice(1)).toEqual(
      top.map((row, i) =>
        [i + 1, row.name, start, "2026-12-31", row.total].join(","),
      ),
    );
    await expect(page.locator(".metric")).toHaveText(
      all.toLocaleString("en-US"),
    );
    await expect(page.locator(".market-change strong")).toHaveText(
      (change ? "↑ +" : "") + ((100 * change) / previous).toFixed(1) + "%",
    );
    const plot = page.locator(".stock-plot");
    await expect(plot.locator("svg g rect")).toHaveCount(
      period === "last-year" ? 12 : days,
    );
    const cursor = plot.getByRole("slider");
    await cursor.focus();
    await page.keyboard.press("End");
    await expect(cursor).toHaveAttribute(
      "aria-valuetext",
      /2026-12-31.*downloads/,
    );
    await expect(page.locator(".leaders tbody tr").first()).toContainText(
      Intl.NumberFormat("en-US", {
        style: "percent",
        maximumFractionDigits: 2,
      }).format(top[0].total / all),
    );
    const prefix = "/downloads/point/" + period + "/" + owner + "-";
    const groupReads = async () =>
      Object.entries(await logs())
        .filter(([path]) => path.startsWith(prefix))
        .map(([, count]) => count);
    expect(await groupReads()).toEqual([1, 2]);
    await Promise.all([page.waitForEvent("download"), link.click()]);
    await page.getByRole("link", { name: "Next page" }).click();
    await page.getByLabel("Package order").selectOption("registry");
    await expect(page).toHaveURL(/sort=registry/);
    expect(await groupReads()).toEqual([1, 2]);
  }
  const interruptedOwner = "cohort-failed-" + info.project.name;
  await page.goto("/user/" + interruptedOwner);
  await expect(page.getByRole("link", { name: "Retry counts" })).toBeVisible();
  await expect(page.locator("a[download]")).toHaveCount(0);
  await page.getByRole("link", { name: "Retry counts" }).click();
  await expect(
    page.getByRole("link", { name: "Export top 50 CSV" }),
  ).toBeVisible();
  await expect(page.locator(".stock-plot svg g rect")).toHaveCount(30);
  const recovered = Object.entries(await logs()).filter(([path]) =>
    path.startsWith("/downloads/point/last-month/" + interruptedOwner + "-"),
  );
  expect(recovered.map(([, calls]) => calls)).toEqual([1, 4]);
});

test("scrolling to a ranked package reuses the aggregate chart's daily rows", async ({
  page,
}, info) => {
  const owner = "cohort-card-cache-" + info.project.name;
  const singles: string[] = [];
  await page.setViewportSize({ width: 390, height: 600 });
  page.on("request", (req) => {
    const path = decodeURIComponent(new URL(req.url()).pathname);
    if (
      path.includes("/downloads/range/") &&
      path.includes(owner) &&
      !path.includes(",")
    )
      singles.push(path);
  });
  await page.goto("/user/" + owner + "?period=last-month&sort=downloads");
  await expect(page.locator(".market .stock-plot")).toBeVisible();
  const card = page.locator(".listing li").first();
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator(".card-stock-plot")).toBeVisible();
  expect(singles).toEqual([]);
});
