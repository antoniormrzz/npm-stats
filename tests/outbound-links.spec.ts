import { test, expect } from "@playwright/test";

test.use({ javaScriptEnabled: false });

test("README navigation preserves its destination with JavaScript disabled", async ({
  page,
}) => {
  await page.goto("/package/docsify-cli");
  const readme = page.locator("#readme");
  const badge = readme.getByRole("link", { name: "Tool dependencies" });
  await expect(badge).toHaveAttribute(
    "href",
    "/package/%40demo%2Ftool?period=last-month#dependencies",
  );
  await expect(badge.getByAltText("Tool dependencies")).toBeVisible();
  await expect(
    readme.getByRole("link", { name: "Pinned release" }),
  ).toHaveAccessibleDescription("Opens in a new tab.");
  const npm = page
    .getByRole("navigation", { name: "Package resources" })
    .getByRole("link", { name: "npm", exact: true });
  await expect(npm).toHaveAttribute(
    "href",
    "https://www.npmjs.com/package/docsify-cli",
  );
  await expect(npm).toHaveAttribute("target", "_blank");
  await readme.getByRole("link", { name: "Usage" }).click();
  await expect(page).toHaveURL(/#readme-usage$/);
  const react = readme.getByRole("link", { name: "Read about React" });
  await expect(react.locator("strong")).toHaveText("React");
  await react.focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL("/package/react?period=last-month#readme");
});

test("repository navigation opens a separate tab with a keyboard on desktop and mobile", async ({
  page,
  context,
}) => {
  await page.goto("/about");
  const menu = page.locator("details.mobile summary");
  if (await menu.isVisible()) await menu.click();
  const repo = page.getByRole("link", { name: "GitHub repository" });
  await expect(repo).toHaveAccessibleDescription("Opens in a new tab.");
  await expect(repo).toHaveAttribute("rel", "noopener");
  const href = "https://github.com/antoniormrzz/npm-stats";
  await context.route(href, (route) => route.fulfill({ body: "Repository" }));
  await repo.focus();
  const popup = page.waitForEvent("popup");
  await page.keyboard.press("Enter");
  await expect(await popup).toHaveURL(href);
  await expect(page).toHaveURL("/about");
});

test("single and multiple funding destinations share external link behavior", async ({
  page,
}) => {
  await page.goto("/package/portrait-demo");
  await expect(
    page.getByRole("link", { name: "Fund this package" }),
  ).toHaveAccessibleDescription("Opens in a new tab.");
  await page.goto("/package/docsify-cli");
  await page.getByRole("button", { name: "Fund this package" }).click();
  const links = page.locator("#funding-options a");
  await expect(links).toHaveCount(2);
  for (const link of await links.all()) {
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAccessibleDescription("Opens in a new tab.");
  }
});
