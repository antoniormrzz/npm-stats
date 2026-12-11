import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("npm aliases resolve once and keyword search paginates without JavaScript", async ({
  browser,
  request,
  baseURL,
}) => {
  for (const [path, target] of [
    ["/~sort-example", "/user/sort-example"],
    ["/package/%40demo%2Ftool", "/package/@demo/tool"],
    [
      "/package/@demo/tool?activeTab=readme",
      "/package/@demo/tool#readme",
    ],
    [
      "/package/history-tool/v/1.0.0",
      "/package/history-tool?depVersion=1.0.0#dependencies",
    ],
  ]) {
    const r = await request.get(path, { maxRedirects: 0 });
    expect(r.status()).toBe(308);
    expect(
      new URL(r.headers().location, baseURL).pathname +
        new URL(r.headers().location, baseURL).search +
        new URL(r.headers().location, baseURL).hash,
    ).toBe(target);
    expect((await request.get(target, { maxRedirects: 0 })).status()).toBe(200);
  }
  const page = await browser.newPage({ baseURL, javaScriptEnabled: false });
  await page.goto("/");
  await page.getByRole("searchbox").fill("absent-search");
  await page.getByRole("button", { name: "Search" }).click();
  await expect(page.locator(".search-results li")).toHaveCount(20);
  await page.getByRole("link", { name: "Next page" }).click();
  await expect(page.locator(".search-results li")).toHaveCount(3);
  await page.goto("/search?q=react");
  await expect(page.locator(".search-results li")).toHaveCount(20);
  await page.goto("/package/history-tool?depVersion=1.0.0");
  await expect(page.locator("#dependencies")).toContainText("original");
  await page.getByText("View counts", { exact: true }).click();
  await expect(page.locator(".data-table table")).toBeVisible();
  await page.close();
});
test("scoped packages can read their published README from the CDN", async ({
  page,
}) => {
  await page.goto("/package/%40angular%2Fmaterial");
  await expect(page.locator("#readme")).toContainText("The sources are in");
  await expect(page.locator("#readme a")).toHaveAttribute(
    "href",
    "https://github.com/angular/components",
  );
});
test("shared type checks, accessible license and pinned release changes", async ({
  page,
  request,
}, info) => {
  const pkg = "history-tool-" + info.project.name;
  const graphRequests: string[] = [];
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.pathname === "/api/releases")
      graphRequests.push(url.searchParams.get("version") ?? "catalog");
  });
  await page.goto("/package/" + pkg);
  await expect(page.locator("package-types [data-evidence]")).toHaveText(
    "Bundled types",
  );
  await expect(page.locator(".ts-badge")).toHaveCSS(
    "color",
    "rgb(91, 158, 232)",
  );
  await page.getByLabel("License: Apache-2.0").click();
  await expect(page.getByRole("tooltip")).toContainText(
    "Preserve required notices",
  );
  await expect(page.locator(".release-dates")).toContainText("2020-01-01");
  await expect(
    page.getByText("Choose executable for npx", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Executable").selectOption("two");
  await expect(page.locator(".install")).toContainText(
    "npx --package=" + pkg + " -- two",
  );
  await page.locator("#dependencies").scrollIntoViewIfNeeded();
  const timeline = page.getByRole("slider", { name: "Release timeline" });
  await expect(timeline).toBeEnabled();
  const change = page.getByRole("button", { name: "Compare releases" });
  await change.click();
  await expect(page.getByRole("dialog")).toContainText("1.0.0 → 2.0.0");
  await page.keyboard.press("Escape");
  await page.getByRole("checkbox", { name: "Include prereleases" }).click();
  const card = page.locator("#dependencies"),
    canvas = card.locator(".react-flow");
  const dimensions = () =>
    card.evaluate((el) => [
      el.getBoundingClientRect().height,
      el.getBoundingClientRect().top + scrollY,
    ]);
  const initialSize = await dimensions();
  await canvas.evaluate((el) =>
    el.setAttribute("data-timeline-test", "mounted"),
  );
  await timeline.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator(".dep-node.peers")).toContainText("preview");
  await expect(canvas).toHaveAttribute("data-timeline-test", "mounted");
  expect(await dimensions()).toEqual(initialSize);
  await expect(page.getByLabel("Release timeline")).toHaveAttribute(
    "aria-valuetext",
    "1.1.0-beta.1",
  );
  await expect(page.getByRole("link", { name: "Permalink" })).toHaveAttribute(
    "href",
    /depVersion=1.1.0-beta.1/,
  );
  expect(graphRequests).toEqual(["catalog"]);
  await page.reload();
  await expect(page.locator("package-types [data-evidence]")).toHaveText(
    "Bundled types",
  );
  const log = await (
    await request.get("http://127.0.0.1:4391/requests")
  ).json();
  expect(log["/file-index/" + pkg + "@2.0.0/?meta"]).toBe(1);
  expect(log["/%40types%2F" + pkg + "/latest"]).toBeUndefined();
  for (const child of ["original", "preview", "replacement"])
    expect(log["/" + child]).toBeUndefined();
  await page.goto("/package/community-demo");
  await page.getByRole("button", { name: "TypeScript support" }).focus();
  await expect(page.getByRole("tooltip")).toContainText("Community types");
  await expect(page.locator(".ts-badge")).toHaveCSS(
    "color",
    "rgb(139, 200, 196)",
  );
  await expect(page.locator(".cli-command")).toHaveCount(0);
  await expect(page.locator("package-types a")).toHaveAttribute(
    "href",
    "/package/@types/community-demo",
  );
});
test("oversized and unavailable type indexes remain unknown and back off across readers", async ({
  page,
  request,
}, info) => {
  for (const name of ["limit-demo-", "type-outage-"].map(
    (prefix) => prefix + info.project.name,
  )) {
    expect((await request.get("/package/" + name)).status()).toBe(200);
    const url = "/api/types?name=" + name + "&version=1.0.0";
    for (const r of await Promise.all([request.get(url), request.get(url)]))
      expect(await r.json()).toEqual({ label: "Unknown" });
    await request.get(url);
    const log = await (
      await request.get("http://127.0.0.1:4391/requests")
    ).json();
    expect(log["/file-index/" + name + "@1.0.0/?meta"]).toBe(1);
    expect(log["/%40types%2F" + name + "/latest"]).toBe(1);
  }
  await page.goto("/package/type-outage-" + info.project.name);
  await expect(page.locator("package-types [data-evidence]")).toHaveText(
    "Types unconfirmed",
  );
  await expect(page.locator(".ts-badge")).toHaveCSS(
    "border-top-style",
    "dashed",
  );
  let declaredApiCalls = 0;
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === "/api/types") declaredApiCalls++;
  });
  await page.goto("/package/declared-unconfirmed");
  await expect(page.locator("package-types [data-evidence]")).toHaveText(
    "Declares bundled types",
  );
  await expect(page.locator(".ts-badge")).toHaveCSS(
    "color",
    "rgb(91, 158, 232)",
  );
  expect(declaredApiCalls).toBe(0);
  const afterDeclared = await (
    await request.get("http://127.0.0.1:4391/requests")
  ).json();
  expect(afterDeclared["/file-index/declared-unconfirmed@1.0.0/?meta"]).toBeUndefined();
});

test("oversized release archives support older exact versions and reuse predecessor reads", async ({
  page,
  request,
}, info) => {
  const name = "archive-fixture-" + info.project.name;
  const selected: string[] = [],
    catalogs: string[] = [];
  page.on("request", (req) => {
    const url = new URL(req.url());
    if (url.pathname !== "/api/releases") return;
    const version = url.searchParams.get("version");
    if (version) selected.push(version);
    else catalogs.push(url.href);
  });
  const registryLog = async () =>
    (await request.get("http://127.0.0.1:4391/requests")).json();
  await page.goto("/package/" + name);
  await page.locator("#dependencies").scrollIntoViewIfNeeded();
  const slider = page.getByRole("slider", { name: "Release timeline" });
  await expect(slider).toBeEnabled();
  await expect(slider).toHaveAttribute("max", "104");
  await expect(page.locator(".version-picker option")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Compare releases", exact: true }),
  ).toBeVisible();
  expect(catalogs).toHaveLength(1);
  expect(selected).toEqual([]);
  const initialLog = await registryLog();
  expect(initialLog["/" + name]).toBe(1);
  expect(
    Object.keys(initialLog).filter((k) => k.startsWith("/" + name + "/")),
  ).toEqual([]);

  await slider.focus();
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext", "1.2.0");
  await expect.poll(() => selected.slice()).toEqual(["1.2.0"]);
  const changes = page.getByRole("button", {
    name: "Compare releases",
    exact: true,
  });
  await changes.click();
  await expect(page.getByRole("dialog")).toContainText("1.1.0 → 1.2.0");
  await page.keyboard.press("Escape");

  await slider.scrollIntoViewIfNeeded();
  const rect = (await slider.boundingBox())!;
  const move = (fraction: number) =>
    page.mouse.move(rect.x + rect.width * fraction, rect.y + rect.height / 2);
  await move(0.08);
  await page.mouse.down();
  await move(0.35);
  await page.waitForTimeout(350);
  await move(0.65);
  await page.waitForTimeout(350);
  expect(selected).toEqual(["1.2.0"]);
  const finalVersion = await slider.getAttribute("aria-valuetext");
  expect(finalVersion).not.toBe("1.2.0");
  await page.mouse.up();
  await expect.poll(() => selected.slice()).toEqual(["1.2.0", finalVersion]);
  await changes.click();
  await expect(page.getByRole("dialog")).toContainText("→ " + finalVersion);
  await page.keyboard.press("Escape");
  await slider.focus();
  await slider.press("Home");
  await slider.press("ArrowRight");
  await slider.press("ArrowRight");
  await changes.click();
  await expect(page.getByRole("dialog")).toContainText("1.1.0 → 1.2.0");
  expect(selected).toHaveLength(2);

  // An independent reader uses the same two cached manifests.
  const r = await request.get("/api/releases?name=" + name + "&version=1.2.0");
  expect(r.status()).toBe(200);
  const log = await registryLog();
  for (const version of ["1.1.0", "1.2.0"])
    expect(log["/" + name + "/" + version]).toBe(1);
  expect(
    Object.keys(log).filter((k) => k.startsWith("/" + name + "/")),
  ).toHaveLength(4);
  expect(log["/old-lib"]).toBeUndefined();
  await page.goto("/package/" + name + "?depVersion=1.2.0#dependencies");
  await expect(slider).toBeEnabled();
  await expect(page.locator(".version-picker option")).toHaveCount(0);
  await changes.click();
  await expect(page.getByRole("dialog")).toContainText("1.1.0 → 1.2.0");
});
test("compare packages on shared dates, and sort the maintainer listing by published date or name", async ({
  page,
}) => {
  await page.goto("/package/demo");
  await page.getByRole("link", { name: "Compare packages" }).click();
  await page
    .getByRole("textbox", { name: "Second package", exact: true })
    .fill("gap");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await expect(page.getByRole("img", { name: /demo and gap/ })).toBeVisible();
  await page.getByLabel("Measure").selectOption("growth");
  await page.getByRole("button", { name: "Compare", exact: true }).click();
  await page.getByRole("button", { name: "Comparison values" }).click();
  await expect(page.locator("tbody tr").nth(1)).toContainText("Unavailable");
  await page.goto("/user/sort-example");
  const profile = page
    .locator(".maintainer")
    .getByRole("link", { name: "@sort-example on npm" });
  await expect(profile).toHaveAttribute(
    "href",
    "https://www.npmjs.com/~sort-example",
  );
  await expect(profile).toHaveText("@sort-example");
  const first = page.locator(".listing li").first();
  await expect(first).toContainText("middle");
  await expect(first).toContainText("2026-01-01");
  await page.getByLabel("Package order").selectOption("name");
  await expect(first).toContainText("alpha");
});
test("counts preserve the chart layout, scroll and keyboard focus", async ({
  page,
}, info) => {
  if (info.project.name === "mobile")
    await page.setViewportSize({ width: 320, height: 720 });
  let resume!: () => void;
  const paused = new Promise<void>((resolve) => {
    resume = resolve;
  });
  await page.route("**/downloads/range/**", async (r) => {
    await paused;
    await r.continue();
  });
  await page.goto("/user/annual-example?period=last-year");
  const listing = page.locator(".listing");
  const top = () =>
    listing.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
  const before = await top();
  await page.locator(".market").scrollIntoViewIfNeeded();
  resume();
  const button = page.getByRole("button", { name: "View counts" });
  await button.scrollIntoViewIfNeeded();
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
  await button.focus();
  const scroll = await page.evaluate(() => window.scrollY);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  expect(
    (
      await new AxeBuilder({ page })
        .include(".counts-dialog")
        .withTags(["wcag2a", "wcag2aa"])
        .analyze()
    ).violations.map((v) => v.id),
  ).toEqual([]);
  if (info.project.name === "mobile")
    expect((await dialog.boundingBox())?.height).toBe(720);
  await page.keyboard.press("Escape");
  await expect(button).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(scroll);
  expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(1);
});

test("the active maintainer tooltip paints over the resource icons", async ({
  page,
}) => {
  await page.goto("/package/vite");
  const avatar = page.locator(".person").first();
  await avatar.hover();
  const tip = avatar.locator("small");
  await expect(tip).toBeVisible();
  // Include the click-through tooltip in the browser's paint-order hit test.
  const topmost = await tip.evaluate((label) => {
    label.style.pointerEvents = "auto";
    const rect = label.getBoundingClientRect();
    for (const icon of document.querySelectorAll(".resource-links a")) {
      const bounds = icon.getBoundingClientRect();
      const left = Math.max(bounds.left, rect.left),
        right = Math.min(bounds.right, rect.right);
      const top = Math.max(bounds.top, rect.top),
        bottom = Math.min(bounds.bottom, rect.bottom);
      if (left < right && top < bottom) {
        return (
          document.elementFromPoint((left + right) / 2, (top + bottom) / 2) ===
          label
        );
      }
    }
    throw new Error("The fixture must overlap a resource icon");
  });
  expect(topmost).toBe(true);
});

test("linked author, five avatar overflow, resource icons and focusable license terms", async ({
  page,
}) => {
  await page.goto("/package/portrait-demo");
  const byline = page.locator(".byline");
  await expect(
    byline.getByRole("link", { name: "A. Publisher" }),
  ).toHaveAttribute("href", /user\/first/);
  await expect(byline).not.toContainText("Published by");
  await expect(page.locator(".person")).toHaveCount(5);
  await page.getByRole("button", { name: "Show 1 more maintainers" }).click();
  await expect(page.getByRole("link", { name: "@seventh" })).toBeVisible();
  await page.keyboard.press("Escape");
  const license = page.getByLabel("License: MIT");
  await license.focus();
  await expect(page.getByRole("tooltip")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toBeHidden();
  await byline.getByRole("link", { name: "A. Publisher" }).focus();
  await license.hover();
  await expect(page.getByRole("tooltip")).toBeVisible();
  const resources = page.getByRole("navigation", { name: "Package resources" });
  await expect(resources.getByRole("link", { name: "Socket" })).toHaveAttribute(
    "href",
    /socket.dev/,
  );
  const badges = page.locator(".meta-row .meta-badge");
  expect(
    await badges.evaluateAll((nodes) =>
      nodes.map((n) => n.getBoundingClientRect().height),
    ),
  ).toEqual([26, 26, 26]);
  const trigger = (await license.boundingBox())!;
  const surface = (await page.locator(".badge-surface:visible").boundingBox())!;
  expect(surface.y - trigger.y - trigger.height).toBeGreaterThanOrEqual(7);
  await expect(byline.locator(".identity-link .portrait")).toHaveCount(1);
  await expect(
    byline.getByRole("link", { name: "@first", exact: true }),
  ).toHaveCount(0);
  await expect(resources).not.toContainText("↗");
});

test("the profile header links the handle to npm and the rank to its guide", async ({
  page,
}) => {
  for (const period of ["last-day", "last-year"]) {
    await page.goto("/user/tier-demo?period=" + period);
    const header = page.locator(".maintainer");
    const badge = header.getByRole("link", {
      name: "Wood — about maintainer tiers",
    });
    const handle = header
      .getByRole("heading")
      .getByRole("link", { name: "@tier-demo on npm" });
    await expect(handle).toHaveAttribute(
      "href",
      "https://www.npmjs.com/~tier-demo",
    );
    await expect(handle).toHaveText("@tier-demo");
    await expect(badge).toHaveText("");
    await badge.focus();
    await badge.hover();
    await expect(header.getByRole("tooltip")).toHaveCount(0);
    await expect(badge).toHaveCSS("border-top-width", "0px");
    await expect(badge).toHaveAttribute("href", "/about#maintainer-tiers");
    await handle.hover();
    await expect(handle).toHaveCSS("text-decoration-line", "none");
    const bounds = await header.evaluate((el) => {
      const box = (s: string) => el.querySelector(s)!.getBoundingClientRect();
      const [avatar, shield, heading] = [".avatar", ".reach-shield", "h1"].map(
        box,
      );
      return {
        ordered: avatar.right <= heading.left && heading.right <= shield.left,
        trailingGap: shield.left - heading.right,
        offset: Math.abs(
          avatar.top + avatar.height / 2 - (shield.top + shield.height / 2),
        ),
        heightDifference: Math.abs(avatar.height - heading.height),
      };
    });
    expect(bounds.ordered).toBe(true);
    expect(bounds.trailingGap).toBeLessThan(18);
    expect(bounds.offset).toBeLessThanOrEqual(1);
    expect(bounds.heightDifference).toBeLessThanOrEqual(1);
  }
  await page.goto("/user/sort-example");
  const unknown = page.getByRole("link", {
    name: "Tier unavailable — about maintainer tiers",
  });
  await expect(unknown.locator("svg.unknown")).toBeVisible();
  await expect(unknown).toHaveText("");
  await unknown.focus();
  await unknown.press("Enter");
  await expect(page).toHaveURL(/\/about#maintainer-tiers$/);
  const key = page.locator(".tier-key li");
  await expect(key).toHaveCount(8);
  await expect(key.filter({ hasText: "Missing data" }).locator("svg.unknown")).toBeVisible();
});

test("a matched maintainer credit appears under the handle and is shared across periods", async ({
  page,
  request,
}) => {
  for (const period of ["last-month", "last-day"]) {
    await page.goto("/user/ai?period=" + period);
    const name = page.locator(".maintainer-name");
    await expect(name).toHaveText("Andrey Sitnik");
    const heading = (await page.locator(".maintainer h1").boundingBox())!;
    const subtitle = (await name.boundingBox())!;
    const avatar = (await page.locator(".maintainer .avatar").boundingBox())!;
    const badge = (await page
      .locator(".maintainer .reach-shield")
      .boundingBox())!;
    expect(Math.abs(avatar.y - heading.y)).toBeLessThan(1);
    expect(
      Math.abs(avatar.y + avatar.height - subtitle.y - subtitle.height),
    ).toBeLessThan(1);
    expect(
      Math.abs(badge.y + badge.height / 2 - heading.y - heading.height / 2),
    ).toBeLessThan(1);
    expect(subtitle.y).toBeGreaterThanOrEqual(heading.y + heading.height);
    expect(Math.abs(subtitle.x - heading.x)).toBeLessThan(1);
  }
  await page.goto("/user/co-maintainer");
  await expect(page.locator(".maintainer-name")).toHaveCount(0);
  const log = await (
    await request.get("http://127.0.0.1:4391/requests")
  ).json();
  expect(log["/postcss/8.5.34"]).toBe(1);
  expect(log["/other/2.0.0"]).toBeUndefined();
});

test("the docsify CLI byline is short plain text and its npx command is visible", async ({
  page,
  request,
}) => {
  await page.goto("/package/docsify-cli");
  const byline = page.locator(".byline");
  const author = "https://github.com/docsifyjs/docsify-cli/graphs/contributors";
  await expect(byline.locator(".author-credit")).toHaveText(
    "By " + author.slice(0, 31) + "…",
  );
  await expect(byline.locator(".author-credit")).toHaveAttribute(
    "title",
    author,
  );
  await expect(byline.getByRole("link", { name: /https:/ })).toHaveCount(0);
  await expect(
    byline.getByRole("link", { name: "@sy-records" }),
  ).toHaveAttribute("href", /user\/sy-records/);
  await expect(page.locator(".cli-command .command code")).toHaveText(
    "npx docsify-cli",
  );
  await expect(
    page.getByRole("button", { name: "Copy run command" }),
  ).toBeVisible();
  await page.locator(".ts-badge").focus();
  await expect(page.getByRole("tooltip")).toContainText(
    "No declarations found",
  );
  await expect(page.locator(".ts-badge")).toHaveCSS(
    "color",
    "rgb(235, 163, 166)",
  );
  const reads = await (
    await request.get("http://127.0.0.1:4391/requests")
  ).json();
  expect(reads["/%40types%2Fdocsify-cli/latest"]).toBeGreaterThan(0);
});

test("a reader can verify pinned types on a cold server without fetching the overview", async ({
  request,
}, info) => {
  const name = "history-tool-cold-types-" + info.project.name;
  const url = "/api/types?name=" + name + "&version=2.0.0";
  for (let i = 0; i < 2; i++)
    expect(await (await request.get(url)).json()).toEqual({
      label: "Bundled types",
    });
  const log = await (
    await request.get("http://127.0.0.1:4391/requests")
  ).json();
  expect(log["/" + name]).toBeUndefined();
  expect(log["/" + name + "/2.0.0"]).toBe(1);
});

test("an oversize full registry document falls back to bounded history and a pinned SEO overview", async ({
  request,
}) => {
  const html = await request.get("/package/huge-manifest");
  expect(html.ok()).toBe(true);
  expect(await html.text()).toContain(
    "Pinned overview survived the archive limit.",
  );
  const catalog = await (
    await request.get("/api/releases?name=huge-manifest")
  ).json();
  expect(catalog.releases.map((r: { version: string }) => r.version)).toEqual([
    "1.0.0",
    "2.0.0",
  ]);
});

test("react release slider starts at latest on the right end even when an older branch backport was published later", async ({
  page,
}) => {
  await page.goto("/package/react");
  await page.locator("#dependencies").scrollIntoViewIfNeeded();
  const slider = page.getByRole("slider", { name: "Release timeline" });
  await expect(slider).toBeEnabled();
  // Stable releases in SemVer order: 0.0.1, 18.3.1, 19.1.10, 19.3.0, 19.3.1 (indices 0..4).
  await expect(slider).toHaveAttribute("max", "4");
  await expect(slider).toHaveValue("4");
  await expect(slider).toHaveAttribute("aria-valuetext", "19.3.1");
  const ends = page.locator(".release-meta > span");
  await expect(ends.first()).toHaveText("0.0.1");
  await expect(ends.last()).toHaveText("19.3.1");

  // Enabling prereleases keeps 19.3.1 at the right end (indices 0..6) with rc.2 before rc.10.
  await page.getByLabel("Prereleases").check();
  await expect(slider).toHaveAttribute("max", "6");
  await expect(slider).toHaveValue("6");
  await expect(ends.last()).toHaveText("19.3.1");
  await slider.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuetext", "19.3.1-rc.10");
  await page.keyboard.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuetext", "19.3.1-rc.2");
});
