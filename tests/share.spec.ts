import { expect, test } from "@playwright/test";
import sharp from "sharp";

test("share images use a branded invitation when download data is missing", async ({
  request,
}) => {
  for (const path of [
    "/share/user.png?name=badcounts",
    "/share/user.png?name=scoped",
    "/share/package.png?name=gap",
    "/share/package.png?name=unavailable",
  ]) {
    const image = await request.get(path);
    expect(image.status(), path).toBe(200);
    const png = sharp(await image.body());
    expect(await png.metadata()).toMatchObject({
      width: 1200,
      height: 630,
      format: "png",
    });
    const pixels = await png
      .extract({ left: 600, top: 251, width: 600, height: 262 })
      .removeAlpha()
      .raw()
      .toBuffer();
    // Look for the light top face of the npmstats cube in the right panel.
    let logoPixels = 0;
    for (let i = 0; i < pixels.length; i += 3) {
      if (pixels[i] === 189 && pixels[i + 1] === 202 && pixels[i + 2] === 221)
        logoPixels++;
    }
    expect(logoPixels, path).toBeGreaterThan(1000);
  }
});

test("social crawlers find period-specific images in the initial HTML", async ({
  browser,
  baseURL,
  request,
}) => {
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
  });
  try {
    const page = await context.newPage();
    for (const [kind, name, period] of [
      ["package", "@demo/tool", "last-week"],
      ["user", "sort-example", "last-year"],
    ]) {
      const path =
        "/" + kind + "/" + encodeURIComponent(name) + "?period=" + period;
      await page.goto(path);
      const meta = (property: string) =>
        page.locator('meta[property="' + property + '"]');
      const expected = new URL(
        "/share/" + kind + ".png",
        "https://www.npmstats.info",
      );
      expected.search = new URLSearchParams({ name, period }).toString();
      await expect(meta("og:image")).toHaveAttribute("content", expected.href);
      await expect(meta("og:url")).toHaveAttribute(
        "content",
        "https://www.npmstats.info" + path,
      );
      await expect(meta("og:image:alt")).toHaveAttribute(
        "content",
        new RegExp(kind === "user" ? "measured npm downloads" : "Version"),
      );
      await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute(
        "content",
        "summary_large_image",
      );
      await expect(page.locator('meta[name="twitter:image"]')).toHaveAttribute(
        "content",
        expected.href,
      );
      const counterURL = "http://127.0.0.1:4391/requests";
      const before = await (await request.get(counterURL)).json();
      const imagePath = expected.pathname + expected.search;
      const image = await request.get(imagePath);
      expect(image.status()).toBe(200);
      expect(image.headers()["content-type"]).toBe("image/png");
      expect(image.headers()["cache-control"]).toContain("public");
      const bytes = await image.body();
      expect(await sharp(bytes).metadata()).toMatchObject({
        width: 1200,
        height: 630,
        format: "png",
      });
      expect((await (await request.get(imagePath)).body()).equals(bytes)).toBe(
        true,
      );
      expect(await (await request.get(counterURL)).json()).toEqual(before);
    }
    await page.goto("/package/absent");
    await expect(page.locator('meta[property="og:image"]')).toHaveCount(0);
    for (const path of [
      "/share/package.png?name=absent",
      "/share/user.png?name=none",
      "/share/user.png?name=%2F",
      "/share/package.png?name=x&period=bad",
    ]) {
      expect((await request.get(path)).status()).toBe(404);
    }
  } finally {
    await context.close();
  }
});
