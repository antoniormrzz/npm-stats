import { test, expect } from "@playwright/test";
test("sort the entire maintainer listing and retain the order across pages and periods", async ({
  page,
}) => {
  await page.goto("/user/many?period=last-week");
  await page.getByLabel("Package order").selectOption("downloads");
  const leaders = page.getByRole("region", {
    name: "Top packages by downloads",
  });
  await expect(leaders.locator("tbody tr")).toHaveCount(5);
  await expect(leaders.locator("tbody tr").first()).toContainText("0.4%");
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
  await page.getByLabel("Package order").selectOption("registry");
  await expect(leaders).toHaveCount(0);
  await page.goto("/");
  await expect(
    page.getByRole("link", { name: "Evan You’s most downloaded packages" }),
  ).toHaveAttribute("href", "/user/yyx990803?period=last-month&sort=downloads");
});
