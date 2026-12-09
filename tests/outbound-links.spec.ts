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

test("monorepo packages link to their GitHub directory and canary-only dist-tags render", async ({
  page,
}) => {
  await page.goto("/package/typescript");
  await expect(
    page
      .getByRole("navigation", { name: "Package resources" })
      .getByRole("link", { name: "GitHub repository" }),
  ).toHaveAttribute(
    "href",
    "https://github.com/demo/project/tree/HEAD/packages/compiler",
  );

  const response = await page.goto("/package/canary-only");
  expect(response?.status()).toBe(200);
  await expect(page.locator(".version-badge")).toHaveText("v2.0.0-canary.1");
  await expect(
    page
      .getByRole("navigation", { name: "Package resources" })
      .getByRole("link", { name: "GitHub repository" }),
  ).toHaveAttribute("href", "https://github.com/demo/canary-pkg");
});

test("navigation shows the Sponsor link only on the home and about pages", async ({
  page,
}, info) => {
  const nav = page.getByRole("navigation", {
    name: info.project.name === "mobile" ? "Mobile" : "Main",
    exact: true,
  });
  for (const route of ["/", "/about"]) {
    await page.goto(route);
    if (info.project.name === "mobile")
      await page.locator("details.mobile summary").click();
    await expect(
      nav.getByRole("link", { name: "Sponsor", exact: true }),
    ).toBeVisible();
  }
  for (const route of ["/package/demo", "/user/owner", "/compare", "/search"]) {
    await page.goto(route);
    await expect(
      page.locator("header").getByRole("link", { name: "Sponsor", exact: true }),
    ).toHaveCount(0);
  }
});

test("README fallback discovers lowercase filenames on jsDelivr and recovers via unpkg on CDN outages", async ({
  page,
}) => {
  await page.goto("/package/lowercase-readme");
  await expect(page.locator("#readme")).toContainText("Lowercase Readme");
  await expect(page.locator("#readme")).toContainText(
    "Loaded via jsDelivr flat index.",
  );

  await page.goto("/package/jsdelivr-down-readme");
  await expect(page.locator("#readme")).toContainText("Unpkg Fallback");
  await expect(page.locator("#readme")).toContainText(
    "Recovered when jsDelivr failed.",
  );
});
