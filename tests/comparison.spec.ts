import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "@playwright/test";

test("Growth survives submission, replacing a package, reload and Back", async ({
  page,
}) => {
  await page.goto("/compare?a=demo&b=gap&period=last-week");
  const help = page.getByRole("button", { name: "How is growth calculated?" });
  await expect(help).toHaveCount(0);
  const measure = page.getByLabel("Measure");
  const submit = page.getByRole("button", { name: "Compare", exact: true });
  await measure.selectOption("growth");
  await submit.click();
  await expect(page).toHaveURL(/mode=growth/);
  await expect(measure).toHaveValue("growth");
  await help.hover();
  await expect(help).toHaveCSS("border-top-width", "0px");
  await expect(help).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("first day with data");
  await page.mouse.move(0, 0);
  await expect(tip).toBeHidden();
  await page.getByRole("link", { name: "Edit comparison" }).focus();
  await page.keyboard.press("Shift+Tab");
  await expect(help).toBeFocused();
  await expect(tip).toBeVisible();
  await expect(help).toHaveAccessibleDescription(/100 to 150 downloads is \+50%/);
  await page.keyboard.press("Escape");
  await expect(tip).toBeHidden();
  await expect(help).toBeFocused();
  await page
    .getByRole("textbox", { name: "Second package", exact: true })
    .fill("replacement");
  await submit.click();
  await expect(page).toHaveURL(/b=replacement/);
  await page.reload();
  await expect(page).toHaveURL(/b=replacement/);
  await expect(page).toHaveURL(/mode=growth/);
  await expect(measure).toHaveValue("growth");
  await page.goBack();
  await expect(page).toHaveURL(/b=gap/);
  await expect(measure).toHaveValue("growth");
});

test.describe("growth help on touchscreens", () => {
  test.use({ hasTouch: true, viewport: { width: 320, height: 640 } });
  test("tap to read the yearly baseline and tap outside to dismiss", async ({ page }) => {
    await page.goto("/compare?a=demo&b=gap&period=last-year&mode=growth");
    const help = page.getByRole("button", { name: "How is growth calculated?" });
    const target = (await help.boundingBox())!;
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(44);
    await help.tap();
    const tip = page.getByRole("tooltip");
    await expect(tip).toBeVisible();
    await expect(tip).toContainText("first full month with data");
    const box = (await tip.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
    await page.getByRole("heading", { name: "Compare packages", exact: true }).tap();
    await expect(tip).toBeHidden();
  });
});

test("five packages, shared URL, partial outage and removing a middle slot", async ({
  page,
  request,
}, info) => {
  const prefix = "comparison-" + info.project.name;
  await page.goto(
    "/compare?a=" + prefix + "1&b=" + prefix + "2&mode=growth&period=last-week",
  );
  const add = page.getByRole("button", { name: "Add package" });
  const compare = page.getByRole("button", { name: "Compare", exact: true });
  for (const [i, label] of ["Third", "Fourth", "Fifth"].entries()) {
    await add.click();
    const field = page.getByLabel(label + " package", { exact: true });
    await expect(field).toBeFocused();
    await field.fill(i === 1 ? "absent" : prefix + (i + 3));
  }
  const log = async () =>
    (await request.get("http://127.0.0.1:4391/requests")).json();
  expect(
    (await log())["/downloads/range/last-week/" + prefix + "3"],
  ).toBeUndefined();
  await expect(add).toBeHidden();
  await compare.click();
  await expect(page.getByRole("heading", { name: "Growth" })).toBeVisible();
  await expect(
    page.getByLabel("Fourth package", { exact: true }),
  ).toHaveAttribute("aria-invalid", "true");
  await expect(
    page.getByLabel("Fourth package", { exact: true }),
  ).toHaveAccessibleDescription("Download history not found.");
  await expect(page.locator(".compare-key a")).toHaveCount(4);
  await page.getByLabel("Fourth package", { exact: true }).fill(prefix + "4");
  await compare.click();
  const shared = page.url();
  await page.goto(shared);
  await expect(page.getByLabel("Measure")).toHaveValue("growth");
  await expect(page.locator(".compare-key a")).toHaveCount(5);
  await page.getByRole("button", { name: "Remove third package" }).click();
  await compare.click();
  await expect(page.getByLabel("Third package", { exact: true })).toHaveValue(
    prefix + "4",
  );
  await expect(page).toHaveURL(/mode=growth/);
  const requests = await log();
  for (let i = 1; i <= 5; i++)
    expect(requests["/downloads/range/last-week/" + prefix + i]).toBe(1);
});

test("compare nonadjacent and reversed releases with a shareable URL", async ({
  page,
}, info) => {
  const name = "history-tool-pair-" + info.project.name;
  const remote: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/releases?") && req.url().includes("version="))
      remote.push(req.url());
  });
  await page.goto("/package/" + name);
  const trigger = page.getByRole("button", { name: "Compare releases" });
  await trigger.scrollIntoViewIfNeeded();
  await trigger.click();
  const dialog = page.getByRole("dialog");
  const from = dialog.getByLabel("From", { exact: true });
  await expect(from).not.toHaveAttribute("list", /.+/);
  await from.fill("5.1.");
  await dialog.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(from).toHaveAttribute("aria-invalid", "true");
  await expect(from).toHaveAccessibleDescription(/full version/);
  await from.fill("9.8.7");
  await dialog.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(from).toHaveAccessibleDescription(/not published/);
  await from.fill("1.1.0-beta.1");
  await dialog.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(dialog).toContainText("preview (peer)");
  await expect(page).toHaveURL(/depFrom=1.1.0-beta.1/);
  await page.reload();
  await expect(dialog).toContainText("1.1.0-beta.1 → 2.0.0");
  await dialog.getByRole("button", { name: "Swap releases" }).click();
  await expect(dialog).toContainText("2.0.0 → 1.1.0-beta.1");
  await dialog.getByLabel("From", { exact: true }).fill("1.1.0-beta.1");
  await dialog.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(dialog).toContainText("Identical requirements");
  const audit = await new AxeBuilder({ page })
    .include(".changes-dialog")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(audit.violations.map((v) => v.id)).toEqual([]);
  await page.keyboard.press("Escape");
  expect(remote).toEqual([]);
});

test("raw HTML auto-descriptions are stripped on package and search pages", async ({
  page,
}) => {
  await page.goto("/package/@heroicons/react");
  await expect(page.locator("header.identity h1")).toHaveText(
    "@heroicons/react",
  );
  await expect(page.locator(".package-description")).toHaveCount(0);
  await expect(page.locator("meta[name=description]")).toHaveAttribute(
    "content",
    "View monthly npm downloads, release history, dependencies, and install commands for @heroicons/react.",
  );
  const jsonLd = await page
    .locator('script[type="application/ld+json"]')
    .textContent();
  expect(jsonLd).not.toContain("<p align");

  await page.goto("/search?q=heroicons-html");
  const items = page.locator(".search-results li");
  await expect(items).toHaveCount(2);
  await expect(items.nth(0).locator("a")).toHaveText("@heroicons/react");
  await expect(items.nth(0).locator("p")).toHaveCount(0);
  await expect(items.nth(1).locator("a")).toHaveText("heroicons-wrapped");
  await expect(items.nth(1).locator("p")).toHaveText(
    "Hand-crafted SVG & icon helpers",
  );
});

test("package description, funding, lifecycle and pinned browser imports", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/package/docsify-cli");
  await expect(page.locator("h1 + .package-description")).toHaveText(
    "Serve documentation from the command line.",
  );
  await expect(page.locator("meta[name=description]")).toHaveAttribute(
    "content",
    "Serve documentation from the command line.",
  );
  const fund = page.getByRole("button", { name: "Fund this package" });
  await fund.click();
  await expect(
    page.getByRole("link", { name: "opencollective.com/example" }),
  ).toHaveAttribute("href", "https://opencollective.com/example");
  await page.keyboard.press("Escape");
  await expect(page.locator(".install-hooks dt")).toHaveText([
    "preinstall",
    "postinstall",
  ]);
  await expect(page.locator(".cli-command")).toContainText(
    "Runs docsify with npx",
  );
  for (const [provider, host] of [
    ["jsDelivr", "cdn.jsdelivr.net/npm/docsify-cli@1.0.0/+esm"],
    ["esm.sh", "esm.sh/docsify-cli@1.0.0"],
    ["UNPKG", "esm.unpkg.com/docsify-cli@1.0.0"],
  ]) {
    await page.getByLabel("Install method").selectOption(provider);
    await expect(page.getByLabel("Location")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Copy command", exact: true })
      .click();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      'import * as pkg from "https://' + host + '";',
    );
  }
});

test("large histories fetch only the selected manifests and reuse them across readers", async ({
  request,
}, info) => {
  const name = "archive-fixture-diff-" + info.project.name;
  const compare = (from: string, to: string) =>
    request.get(
      "/api/releases?" + new URLSearchParams({ name, from, version: to }),
    );
  for (const [from, to] of [
    ["1.3.0", "1.52.0"],
    ["1.52.0", "1.3.0"],
  ]) {
    const response = await compare(from, to);
    expect(response.status()).toBe(200);
    expect((await response.json()).total).toBe(1);
  }
  expect((await compare("99.0.0", "1.52.0")).status()).toBe(404);
  const log = await (
    await request.get("http://127.0.0.1:4391/requests")
  ).json();
  expect(
    Object.keys(log)
      .filter((k) => k.startsWith("/" + name + "/"))
      .sort(),
  ).toEqual(["/" + name + "/1.3.0", "/" + name + "/1.52.0"]);
  expect(log["/" + name + "/1.3.0"]).toBe(1);
  expect(log["/" + name + "/1.52.0"]).toBe(1);
});

test("comparison controls reflow and remain accessible on narrow screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto("/compare?a=demo&b=gap&c=third&d=fourth&e=fifth&mode=growth");
  await page.getByRole("button", { name: "Comparison values" }).click();
  await expect(page.locator(".comparison-table")).toBeVisible();
  await page.evaluate(() =>
    document.documentElement.style.setProperty("zoom", "200%"),
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await expect(
    page.getByRole("dialog", { name: "Comparison values" }),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("button", { name: "Comparison values" }),
  ).toBeFocused();
  const audit = await new AxeBuilder({ page })
    .include(".comparison-form")
    .include(".comparison")
    .withTags(["wcag2a", "wcag2aa"])
    .analyze();
  expect(audit.violations.map((v) => v.id)).toEqual([]);
});

test("a slow release diff cannot replace a newer choice", async ({
  page,
}, info) => {
  const name = "archive-fixture-race-" + info.project.name;
  let resume!: () => void;
  const blocked = new Promise<void>((r) => {
    resume = r;
  });
  await page.route("**/api/releases?**from=1.7.0**", async (route) => {
    await blocked;
    await route
      .fulfill({
        json: { total: 1, entries: [{ name: "stale result", after: "old" }] },
      })
      .catch(() => {});
  });
  await page.goto("/package/" + name + "#dependencies");
  const trigger = page.getByRole("button", { name: "Compare releases" });
  await trigger.click();
  const dialog = page.getByRole("dialog");
  const choose = async (version: string) => {
    await dialog.getByLabel("From", { exact: true }).fill(version);
    await dialog.getByRole("button", { name: "Compare", exact: true }).click();
  };
  try {
    const started = page.waitForRequest(
      (r) => new URL(r.url()).searchParams.get("from") === "1.7.0",
    );
    await choose("1.7.0");
    await started;
    await choose("1.8.0");
    await expect(dialog).toContainText("1.8.0 → 1.104.0 · 1 change");
    resume();
    await expect(dialog).toContainText("old-lib (runtime)");
    await expect(dialog).not.toContainText("stale result");
    await page.keyboard.press("Escape");
    await expect(trigger).toBeFocused();
  } finally {
    resume();
  }
});

test("release comparison remains readable in the initial HTML", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  try {
    const page = await context.newPage();
    await page.goto(
      "http://127.0.0.1:4390/package/history-tool-static?depVersion=2.0.0&depFrom=1.1.0-beta.1#dependencies",
    );
    await expect(
      page.getByRole("heading", { name: "1.1.0-beta.1 → 2.0.0" }),
    ).toBeVisible();
    await expect(
      page.locator("noscript li").filter({ hasText: "preview (peer)" }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

test("row errors follow their package when a row is removed and clear as it is edited", async ({
  page,
}) => {
  await page.goto("/compare?a=demo&b=gap&c=absent");
  const third = page.getByRole("textbox", {
    name: "Third package",
    exact: true,
  });
  await expect(third).toBeFocused();
  await expect(third).toHaveAccessibleDescription(
    "Download history not found.",
  );
  await page.getByRole("button", { name: "Remove first package" }).click();
  const second = page.getByRole("textbox", {
    name: "Second package",
    exact: true,
  });
  await expect(second).toHaveValue("absent");
  await expect(second).toHaveAccessibleDescription(
    "Download history not found.",
  );
  await second.fill("demo");
  await expect(second).not.toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.locator(".compare-key a")).toHaveCount(2);
});

test("the comparison heading clears the first card in each view", async ({
  page,
}) => {
  for (const query of ["", "?a=demo&b=gap", "?a=demo&b=absent"]) {
    await page.goto("/compare" + query);
    const heading = await page
      .getByRole("heading", { name: "Compare packages" })
      .boundingBox();
    const card = await page.locator("main .panel").first().boundingBox();
    expect(card!.y - (heading!.y + heading!.height)).toBeGreaterThanOrEqual(16);
  }
});

test("direct funding and funding choices use the same yellow coin and dimensions", async ({
  page,
}) => {
  for (const [pkg, role] of [
    ["portrait-demo", "link"],
    ["docsify-cli", "button"],
  ] as const) {
    await page.goto("/package/" + pkg);
    const fund = page.getByRole(role, { name: "Fund this package" });
    await expect(fund).toBeVisible();
    expect(await fund.boundingBox()).toMatchObject({ width: 38, height: 38 });
    await expect(fund.locator("svg")).toHaveCSS("color", "rgb(242, 199, 92)");
  }
});
