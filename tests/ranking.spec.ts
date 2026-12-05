import { test, expect } from "@playwright/test";
test("sort the entire maintainer listing and retain the order across pages and periods", async ({
  page,
}) => {
  await page.goto("/user/many?period=last-week");
  await page.getByRole("link", { name: "Most downloaded" }).click();
  const leaders = page.getByRole("region", {
    name: "Top packages by downloads",
  });
  await expect(leaders.locator("tbody tr")).toHaveCount(5);
  await expect(leaders.locator("tbody tr").first()).toContainText("0.4%");
  await expect(page.locator(".listing li").nth(2)).toContainText("item-10");
  await page.getByRole("link", { name: "Next →" }).click();
  await expect(page).toHaveURL(/page=2&sort=downloads/);
  await expect(page.locator(".listing li").first()).toContainText("item-107");
  await page.getByRole("link", { name: "Yearly", exact: true }).click();
  await expect(page).toHaveURL(/period=last-year&page=2&sort=downloads/);
  await page.getByRole("link", { name: "Registry order" }).click();
  await expect(leaders).toHaveCount(0);
  await page.goto("/");
  await expect(
    page.getByRole("link", { name: /Sindre Sorhus/ }),
  ).toHaveAttribute("href", /sindresorhus.*sort=downloads/);
});
