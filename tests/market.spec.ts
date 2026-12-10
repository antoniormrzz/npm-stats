import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("trusted publisher, bounded dependency flow and persistent accessible list", async ({
  page,
  browser,
  baseURL,
}) => {
  await page.goto("/package/vite");
  const publisher = page.getByRole("button", {
    name: "Published via GitHub Actions",
  });
  await expect(publisher).toHaveText("");
  await publisher.focus();
  await expect(page.getByRole("tooltip")).toHaveText(
    "Published via GitHub Actions",
  );
  await page.keyboard.press("Escape");
  await expect(page.getByRole("link", { name: "GitHub Actions" })).toHaveCount(
    0,
  );
  await expect(page.getByRole("link", { name: "@vitebot" })).toHaveAttribute(
    "href",
    /\/user\/vitebot/,
  );
  const widget = page.locator(".dependency-view");
  await widget.scrollIntoViewIfNeeded();
  await expect(
    widget.getByRole("button", { name: "Graph", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  const runtime = widget.locator(".dep-node.runtime");
  await expect(runtime.getByRole("link")).toHaveCount(9);
  await widget.getByRole("button", { name: "Fit graph" }).click();
  const overflow = runtime.getByRole("button", {
    name: "216 more runtime dependencies",
  });
  const dialog = page.getByRole("dialog");
  await overflow.click();
  await expect(dialog.getByRole("link")).toHaveCount(200);
  await expect(
    dialog.getByText("16 additional dependencies beyond the display limit."),
  ).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(overflow).toBeFocused();
  const peers = widget.locator(".dep-node.peers");
  await expect(peers.getByRole("link")).toHaveCount(9);
  await expect(
    peers.getByRole("link", { name: /@demo\/tool/ }),
  ).toHaveAttribute("href", /\/package\/@demo\/tool/);
  await expect(peers.getByText(/optional/)).toBeVisible();
  await peers
    .getByRole("button", { name: "11 more peer dependencies" })
    .click();
  await expect(dialog.getByRole("link")).toHaveCount(11);
  const bounds = await dialog.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(
    page.viewportSize()!.width,
  );
  await dialog.getByRole("button", { name: "Close dependency list" }).click();
  await widget.getByRole("button", { name: "List" }).click();
  await page.reload();
  await expect(widget.getByRole("button", { name: "List" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const plain = await browser.newPage({ baseURL, javaScriptEnabled: false });
  await plain.goto("/package/vite");
  await plain.locator(".peers summary").click();
  await expect(plain.locator(".peers .overflow-links a")).toHaveCount(11);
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
  await page.getByRole("button", { name: "View counts" }).click();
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
      "/npm/@demo/tool?period=quarter",
    );
    cdn++;
    return route.fulfill({
      json: {
        hits: {
          total: 630,
          dates: Object.fromEntries(
            Array.from({ length: 90 }, (_, i) => [
              new Date(Date.UTC(2025, 10, 1 + i)).toISOString().slice(0, 10),
              i < 62 ? 5 : 10,
            ]),
          ),
        },
      },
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
  await page.getByRole("button", { name: "jsDelivr CDN hits" }).click();
  await expect(page.locator(".metric")).toHaveText("290");
  await expect(page.locator(".market-change strong")).toHaveText("↑ +100.0%");
  await page.getByRole("button", { name: "View counts" }).click();
  await expect(page.getByRole("dialog")).toContainText("CDN hits");
  await page.keyboard.press("Escape");
  await expect(
    page.getByRole("link", { name: "Download jsDelivr CSV" }),
  ).toHaveAttribute("href", /cdn_hits/);
  await page.getByRole("button", { name: "npm downloads" }).click();
  await expect(page.locator(".metric")).toHaveText("60");
  expect(cdn).toBe(1);
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/package/vite");
  await page.locator(".dependency-view").scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Fit graph" }).click();
  await page.getByRole("button", { name: "11 more peer dependencies" }).click();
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

test("full 21-node dependency canvas moves nodes and edges, pans, zooms, fits and resets", async ({
  page,
}) => {
  // D3 detects available touch input when it mounts the canvas.
  const cdp =
    test.info().project.name === "mobile"
      ? await page.context().newCDPSession(page)
      : undefined;
  if (cdp)
    await cdp.send("Emulation.setTouchEmulationEnabled", {
      enabled: true,
      maxTouchPoints: 2,
    });
  await page.goto("/package/%40antfu%2Feslint-config");
  const graph = page.locator(".dependency-view");
  await graph.scrollIntoViewIfNeeded();
  const pane = graph.locator(".react-flow__pane");
  const node = graph.locator('.react-flow__node[data-id="runtime-0"]');
  const link = node.getByRole("link", { name: "@antfu/install-pkg" });
  const edge = graph.locator(
    '[data-id="edge-runtime-0"] .react-flow__edge-path',
  );
  const viewport = graph.locator(".react-flow__viewport");
  await expect(edge).toHaveAttribute("d", /^M/);
  await expect(graph.locator(".react-flow__node")).toHaveCount(21);
  await expect(graph.locator(".react-flow__edge-path")).toHaveCount(20);
  const columns = graph.getByRole("checkbox", { name: "Four columns" });
  if (test.info().project.name === "desktop") {
    const columnCount = () =>
      graph
        .locator(".react-flow__node")
        .evaluateAll(
          (nodes) =>
            new Set(
              nodes.map(
                (n) => new DOMMatrix(getComputedStyle(n).transform).m41,
              ),
            ).size,
        );
    await expect(columns).toBeChecked();
    await expect.poll(columnCount).toBe(5);
    await columns.uncheck();
    await expect.poll(columnCount).toBe(3);
    await columns.check();
    await expect.poll(columnCount).toBe(5);
  } else {
    await expect(columns).toHaveCount(0);
  }
  const initialZoom = parseInt(
    (await graph.getByLabel("Zoom level").textContent())!,
  );
  expect(initialZoom).toBeGreaterThan(65);
  await graph.getByRole("button", { name: "Fit graph" }).click();
  for (const [kind, count] of [
    ["runtime", 27],
    ["peer", 13],
  ] as const) {
    await graph
      .getByRole("button", { name: count + " more " + kind + " dependencies" })
      .click();
    await expect(page.getByRole("dialog").getByRole("link")).toHaveCount(count);
    await page.keyboard.press("Escape");
  }
  const position = () =>
    node.evaluate((el) => (el as HTMLElement).style.transform);
  const start = await position();
  const originalPath = await edge.getAttribute("d");
  const center = await link.boundingBox();
  if (!center) throw Error("Missing canvas link");
  const drag = async (x: number, y: number, dx: number, dy: number) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 8 });
    await page.mouse.up();
  };
  await drag(center.x + center.width / 2, center.y + center.height / 2, 24, 20);
  await expect.poll(position).not.toBe(start);
  await expect(edge).not.toHaveAttribute("d", originalPath!);
  await expect(page).toHaveURL(/\/package\/@antfu\/eslint-config/i);
  const beforePan = await viewport.getAttribute("style");
  const bounds = await pane.boundingBox();
  if (!bounds) throw Error("Missing canvas");
  await drag(bounds.x + 12, bounds.y + 15, 26, 24);
  await expect(viewport).not.toHaveAttribute("style", beforePan!);
  const zoom = graph.getByLabel("Zoom level");
  const beforeWheel = parseInt((await zoom.textContent())!);
  await page.mouse.move(bounds.x + 45, bounds.y + 45);
  await page.mouse.wheel(0, -140);
  await expect
    .poll(async () => parseInt((await zoom.textContent())!))
    .toBeGreaterThan(beforeWheel);
  await graph.getByRole("button", { name: "Fit graph" }).click();
  const beforeZoom = parseInt((await zoom.textContent())!);
  await graph.getByRole("button", { name: "Zoom in" }).click();
  await expect
    .poll(async () => parseInt((await zoom.textContent())!))
    .toBeGreaterThan(beforeZoom);
  await graph.getByRole("button", { name: "Reset layout" }).click();
  await expect.poll(position).toBe(start);
  await node.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await expect.poll(position).not.toBe(start);
  const audit = await new AxeBuilder({ page })
    .include(".dependency-view")
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    audit.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
  ).toEqual([]);
  if (cdp) {
    const pinchStart = parseInt((await zoom.textContent())!);
    await pane.scrollIntoViewIfNeeded();
    // Use actual hit targets: the fitted nodes and viewport gutters move at different widths.
    const { x, y } = await pane.evaluate((el) => {
      const rect = el.getBoundingClientRect();
      for (
        let y = Math.max(4, rect.top + 8);
        y < Math.min(innerHeight - 4, rect.bottom - 8);
        y += 10
      )
        for (let x = rect.left + 56; x < rect.right - 56; x += 16)
          if (
            [-50, -20, 0, 20, 50].every(
              (dx) => document.elementFromPoint(x + dx, y) === el,
            )
          )
            return { x, y };
      throw Error("No exposed touch surface");
    });
    const fingers = (spread: number) => [
      { x: x - spread, y, id: 1 },
      { x: x + spread, y, id: 2 },
    ];
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: fingers(20),
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: fingers(36),
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: fingers(50),
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect
      .poll(async () => parseInt((await zoom.textContent())!))
      .toBeGreaterThan(pinchStart);
    await cdp.detach();
    await graph.getByRole("button", { name: "Fit graph" }).click();
  }
  await link.click();
  await expect(page).toHaveURL(/\/package\/@antfu\/install-pkg/i);
});
