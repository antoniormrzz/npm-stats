import { test, expect } from "@playwright/test";
import sharp from "sharp";

test("a 99.97% share stays smooth on both sides of the doughnut seam", async ({
  page,
}) => {
  await page.goto("/user/twig-example");
  const chart = page.getByRole("img", { name: /Top 5 account for 99.99%/ });
  await expect(chart.locator("title").filter({ hasText: "twig" })).toHaveText(
    "twig · 99.97% · 2,170,086 downloads",
  );
  const { data, info } = await sharp(await chart.screenshot())
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  // The minor shares occupy less than one pixel at twelve o'clock.
  for (let y = 9; y < 30; y++) {
    for (const x of [95, 96, 97, 103, 104, 105]) {
      const pixel =
        (Math.floor((y * info.height) / 200) * info.width +
          Math.floor((x * info.width) / 200)) *
        info.channels;
      expect([...data.subarray(pixel, pixel + 3)]).toEqual([129, 180, 238]);
    }
  }
});

test("sort the entire maintainer listing and retain the order across pages and periods", async ({
  page,
}, info) => {
  await page.goto("/user/many?period=last-week");
  const order = page.getByLabel("Package order");
  await expect(order).toHaveValue("recent");
  const leaders = page.getByRole("region", {
    name: "Top packages by downloads",
  });
  const chart = leaders.getByRole("img", { name: /Top 5 account for 1.99%/ });
  await expect(chart).toBeVisible();
  await expect(chart.locator("g > * > title")).toHaveCount(6);
  await expect(leaders.locator("tbody tr")).toHaveCount(6);
  await expect(leaders.locator("tbody tr").last()).toContainText("98.01%");
  await expect(
    leaders.getByRole("rowheader", { name: "Others" }),
  ).toBeVisible();
  await expect(leaders).toContainText("Scoped packages are excluded");
  const plot = (await chart.boundingBox())!;
  const table = (await leaders.getByRole("table").boundingBox())!;
  if (info.project.name === "mobile") {
    expect(plot.y + plot.height).toBeLessThanOrEqual(table.y);
    await expect(
      leaders.getByRole("columnheader", { name: "Downloads" }),
    ).toHaveCount(0);
  } else {
    expect(Math.abs(plot.y - table.y)).toBeLessThanOrEqual(1);
    expect(plot.x).toBeGreaterThanOrEqual(table.x + table.width);
    await expect(
      leaders.getByRole("columnheader", { name: "Downloads" }),
    ).toBeVisible();
  }
  await expect(leaders.locator("tbody tr").first()).toContainText("0.4%");
  await order.selectOption("downloads");
  await expect(page.locator(".listing li").nth(2)).toContainText("item-10");
  const pager = page.getByRole("navigation", { name: "Pagination" });
  await expect(pager.getByRole("button")).toHaveCount(0);
  const pageNumber = pager.getByLabel("Page number");
  await expect(pageNumber).toHaveAttribute("enterkeyhint", "go");
  await pageNumber.fill("2");
  await pageNumber.press("Enter");
  await expect(page).toHaveURL(/sort=downloads.*page=2/);
  await expect(page.locator(".listing li").first()).toContainText("item-107");
  await page.getByRole("link", { name: "Yearly", exact: true }).click();
  await expect(page).toHaveURL(/period=last-year&page=2&sort=downloads/);
  for (const mode of ["registry", "name"]) {
    await order.selectOption(mode);
    await expect(page).toHaveURL(new RegExp("sort=" + mode));
    await expect(leaders.getByRole("table")).toBeVisible();
    await expect(chart).toBeVisible();
  }
  await page.goto("/");
  await expect(
    page.getByRole("link", { name: "Evan You's Profile", exact: true }),
  ).toHaveAttribute("href", "/user/yyx990803?period=last-month&sort=downloads");
  await expect(
    page.getByRole("link", {
      name: "Fastest growing test runner",
      exact: true,
    }),
  ).toHaveAttribute(
    "href",
    "/compare?a=jest&b=vitest&c=mocha&period=last-year&mode=growth",
  );
});

test("a single measured package fills the chart and unmeasured profiles have no slices", async ({
  page,
}) => {
  await page.goto("/user/owner?sort=downloads");
  const ranking = page.getByRole("region", {
    name: "Top packages by downloads",
  });
  await expect(
    ranking.getByRole("img", { name: /Top package accounts for 100%/ }),
  ).toBeVisible();
  await expect(ranking.locator("circle")).toHaveCount(1);
  await expect(ranking.getByRole("rowheader", { name: "Others" })).toHaveCount(
    0,
  );
  await page.goto("/user/scoped?sort=downloads");
  await expect(ranking).toHaveCount(0);
});
