import { expect, test } from "@playwright/test";

const examples = [
  { name: "@babel/preset-env", branch: "runtime", visible: 18, more: 45 },
  { name: "express", branch: "runtime", visible: 19, more: 9 },
  { name: "@angular/material", branch: "peers", visible: 6, more: 0 },
  {
    name: "@stdlib/math-base-special",
    branch: "runtime",
    visible: 19,
    more: 328,
  },
];
for (const { name, branch, visible, more } of examples) {
  test(
    name + " renders a bounded, responsive dependency graph",
    async ({ page }) => {
      test.setTimeout(10000);
      const errors: string[] = [];
      page.on("pageerror", (err) => errors.push(err.message));
      const res = await page.goto("/package/" + encodeURIComponent(name), {
        waitUntil: "domcontentloaded",
        timeout: 5000,
      });
      expect(res?.status()).toBe(200);
      const widget = page.locator(".dependency-view");
      await widget.scrollIntoViewIfNeeded();
      const group = widget.locator(".dep-node." + branch);
      await expect(group.getByRole("link")).toHaveCount(visible);
      const toggle = group.getByRole("button");
      const requests: string[] = [];
      page.on("request", (req) => {
        if (
          req.url().includes("/package/") &&
          req.resourceType() === "document"
        )
          requests.push(req.url());
      });
      if (more) {
        await widget.getByRole("button", { name: "Fit graph" }).click();
        await expect(toggle).toHaveAccessibleName(
          new RegExp("^" + more + " more"),
        );
        await toggle.click({ timeout: 2000 });
        const overflow = page.getByRole("dialog");
        await expect(overflow).toBeVisible({ timeout: 2000 });
        await expect(overflow.getByRole("link")).toHaveCount(
          Math.min(200, more),
        );
        if (more > 200)
          await expect(overflow).toContainText(
            more - 200 + " additional dependencies",
          );
        await page.keyboard.press("Escape");
        await expect(toggle).toBeFocused();
      } else {
        await expect(toggle).toHaveCount(0);
      }
      await widget
        .getByRole("button", { name: "List" })
        .click({ timeout: 2000 });
      await expect(widget).toHaveAttribute("data-layout", "list");
      expect(requests).toEqual([]);
      expect(errors).toEqual([]);
    },
  );
}

for (const [name, change] of [
  ["phantomjs", "15.7"],
  ["bower", "3.1"],
]) {
  test(name + " shows its measured four-week decline", async ({ page }) => {
    test.setTimeout(8000);
    const res = await page.goto("/package/" + name, {
      waitUntil: "domcontentloaded",
      timeout: 4000,
    });
    expect(res?.status()).toBe(200);
    await expect(page.locator(".market-change .loss")).toHaveText(
      "↓ −" + change + "%",
      { timeout: 3000 },
    );
  });
}

for (const path of ["/package/bower", "/user/annual-example"]) {
  test(
    path + " keeps incomplete months out of annual trend lines and candles",
    async ({ page }) => {
      test.setTimeout(10000);
      await page.goto(path + "?period=last-year", {
        waitUntil: "domcontentloaded",
        timeout: 5000,
      });
      const chart = page.locator(".stock-plot");
      await expect(chart.locator(".partial-month")).toContainText(
        "Month to date 2026-12-01 – 2026-12-03",
      );
      await expect(chart.locator(".plot-frame g")).toHaveCount(3);
      await expect(chart.locator(".plot-dates")).toHaveText(
        "2026-09-012026-11-30",
      );
      const slider = chart.getByRole("slider");
      await slider.focus();
      await page.keyboard.press("End");
      await expect(slider).toHaveAttribute(
        "aria-valuetext",
        /2026-11-01 – 2026-11-30/,
      );
      if (path.startsWith("/package")) {
        await page.getByRole("button", { name: "View counts" }).click();
        await expect(page.locator(".data-table tbody tr").last()).toContainText(
          "Dec 2026 (partial month)",
        );
        expect(
          decodeURIComponent(
            (await page.locator("[download]").getAttribute("href"))!,
          ),
        ).toContain("2026-12,2026-12-01,2026-12-03,");
      } else {
        await chart.getByRole("button", { name: "View counts" }).click();
        await expect(chart.locator("tbody tr").last()).toContainText(
          "2026-12-03 (partial month)",
        );
      }
    },
  );
}
