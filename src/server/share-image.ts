import bold from "../assets/preview/inter-bold.ttf?inline";
import brand from "../../public/mark.svg?raw";
import { periods, type Kind, type Period } from "../domain/packages";
import { createCache } from "./cache";
import { getDownloads, getPreviewVersion, getUser, Missing } from "./npm";

const fontBuffers = [Buffer.from(bold.slice(bold.indexOf(",") + 1), "base64")];
const images = createCache<Uint8Array>({
  capacity: 64,
  ttl: (_v, key) =>
    key.startsWith("compare/") ? 7 * 24 * 3_600_000 : 24 * 3_600_000,
  staleFor: 0,
  bytes: { max: 2 * 1024 * 1024, size: (v) => v.byteLength },
  invalidateOn: (error) => error instanceof Missing,
});
const compact = new Intl.NumberFormat("en-US", {
  notation: "compact",
  maximumFractionDigits: 1,
});

function escape(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
}
function shorten(value: string, limit: number) {
  return value.length <= limit ? value : value.slice(0, limit - 1) + "…";
}
function label(
  value: string,
  x: number,
  y: number,
  size: number,
  color: string,
  weight = 500,
) {
  return `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" font-weight="${weight}">${escape(value)}</text>`;
}
const ink = "#eef2fa",
  muted = "#a4b3c8",
  blue = "#8ebaf1";
function logo(x: number, y: number, size: number) {
  return brand.replace(
    "<svg ",
    `<svg x="${x}" y="${y}" width="${size}" height="${size}" `,
  );
}
function trend(values: number[]) {
  if (!values.length) return "";
  const max = Math.max(...values, 1);
  const x = (i: number) =>
    658 + (values.length === 1 ? 235 : (470 * i) / (values.length - 1));
  const y = (v: number) => 460 - (120 * v) / max;
  const path = values
    .map((v, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(v).toFixed(1))
    .join(" ");
  return (
    label("DAILY DOWNLOADS", 658, 305, 18, muted, 650) +
    [340, 400, 460]
      .map(
        (row) =>
          `<path d="M658 ${row}h470" stroke="#334050" stroke-dasharray="4 8"/>`,
      )
      .join("") +
    `<path d="${path} L${x(values.length - 1)} 460 L${x(0)} 460 Z" fill="url(#area)"/>
    <path d="${path}" stroke="${blue}" stroke-linejoin="round" stroke-width="4" fill="none"/>
    <circle cx="${x(values.length - 1)}" cy="${y(values[values.length - 1])}" r="5" fill="${blue}"/>`
  );
}

async function card(kind: Kind, name: string, period: Period) {
  if (kind === "package") {
    const [version, history] = await Promise.all([
      getPreviewVersion(name),
      getDownloads(name, period).catch(() => undefined),
    ]);
    if (history?.total == null) return;
    return {
      total: history.total,
      info: "Version " + shorten(version, 48),
      end: history.range.end,
      graphic: trend(history.series.map((row) => row.downloads)),
    };
  }
  const user = await getUser(name, period, 1);
  if (!user.stats?.ranked.length) return;
  const ranked = user.stats.ranked;
  const top = ranked.slice(0, 3);
  const graphic =
    label("TOP PACKAGES", 658, 302, 18, muted, 650) +
    top
      .map((p, i) => {
        const y = 345 + 57 * i;
        const width = (470 * p.downloads) / (top[0].downloads || 1);
        return (
          label(shorten(p.name, 25), 658, y, 21, ink, 600) +
          `<text x="1128" y="${y}" font-size="20" text-anchor="end" fill="${muted}">${compact.format(p.downloads)}</text>
      <rect x="658" y="${y + 10}" width="470" height="5" rx="2.5" fill="#283344"/>
      <rect x="658" y="${y + 10}" width="${width}" height="5" rx="2.5" fill="${blue}"/>`
        );
      })
      .join("");
  return {
    total: user.stats.total,
    info:
      user.count.toLocaleString("en-US") +
      " maintained · " +
      ranked.length.toLocaleString("en-US") +
      " measured",
    end: user.stats.range?.end,
    graphic,
  };
}

export function shareImage(kind: Kind, name: string, period: Period) {
  return images(kind + "/" + name + "/" + period, async () => {
    const stats = await card(kind, name, period).catch((error) => {
      if (error instanceof Missing) throw error;
      return undefined;
    });
    const handle = (kind === "user" ? "@" : "") + name;
    const display = shorten(handle, 36);
    const size = Math.min(80, Math.floor(1040 / (display.length * 0.85)));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="504" viewBox="0 0 1200 630" font-family="Inter, sans-serif">
      <defs>
        <linearGradient id="bg" x2="1" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#1b283b"/><stop offset="1" stop-color="#0a0f17"/></linearGradient>
        <linearGradient id="area" x2="0%" y2="100%"><stop stop-color="#709fd0" stop-opacity=".35"/><stop offset="1" stop-color="#709fd0" stop-opacity=".03"/></linearGradient>
      </defs>
      <rect width="1200" height="630" fill="url(#bg)"/>
      ${logo(64, 48, 50)}
      ${label("npmstats", 128, 86, 36, ink, 700)}
      <text x="1136" y="80" text-anchor="end" font-size="22" font-weight="600" fill="${muted}">${kind === "user" ? "MAINTAINER" : "PACKAGE"}</text>
      ${label(display, 64, 211, size, ink, 700)}
      <path d="M64 251h1072M64 513h1072" stroke="#364252"/>
      ${
        stats
          ? label(
              periods[period].toUpperCase() + " NPM DOWNLOADS",
              64,
              311,
              20,
              muted,
              650,
            ) +
            label(compact.format(stats.total), 60, 425, 92, ink, 700) +
            stats.graphic
          : label("Explore package", 64, 363, 64, ink, 700) +
            label("download trends.", 64, 438, 64, ink, 700) +
            logo(828, 286, 190)
      }
      ${label(stats?.info ?? "Compare npm packages and follow maintainers.", 64, 574, 24, muted)}
      <text x="1136" y="574" text-anchor="end" font-size="22" fill="${muted}">${stats?.end ? "Through " + escape(stats.end) : "npmstats.info"}</text>
    </svg>`;
    return renderSvg(svg);
  });
}

async function renderSvg(svg: string) {
  const { Resvg } = await import("@cf-wasm/resvg");
  const renderer = await Resvg.async(svg, {
    font: { fontBuffers, defaultFontFamily: "Inter" },
  });
  try {
    const pixels = renderer.render();
    try {
      return pixels.asPng();
    } finally {
      pixels.free();
    }
  } finally {
    renderer.free();
  }
}

const compareColors = ["#93c2ed", "#dbb989", "#b2a5e4", "#81ceb9", "#ed9fba"];

export function compareShareImage(
  names: string[],
  period: Period,
  growth: boolean,
) {
  const key =
    "compare/" + names.join(",") + "/" + period + "/" + (growth ? "growth" : "downloads");
  return images(key, async () => {
    const headline = shorten(
      "Compare " + names.map((n) => shorten(n, 20)).join(" vs "),
      46,
    );
    const size = Math.min(62, Math.max(36, Math.floor(1040 / (headline.length * 0.72))));
    const items = names
      .slice(0, 5)
      .map((name, i) => {
        const y = 342 + i * 36;
        return `<circle cx="74" cy="${y - 8}" r="7" fill="${compareColors[i]}"/>${label(shorten(name, 34), 96, y, 24, ink, 600)}`;
      })
      .join("");
    const metric =
      periods[period].toUpperCase() +
      " NPM " +
      (growth ? "GROWTH" : "DOWNLOADS");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="504" viewBox="0 0 1200 630" font-family="Inter, sans-serif">
      <defs>
        <linearGradient id="bg" x2="1" y2="1" gradientUnits="objectBoundingBox"><stop stop-color="#1b283b"/><stop offset="1" stop-color="#0a0f17"/></linearGradient>
      </defs>
      <rect width="1200" height="630" fill="url(#bg)"/>
      ${logo(64, 48, 50)}
      ${label("npmstats", 128, 86, 36, ink, 700)}
      <text x="1136" y="80" text-anchor="end" font-size="22" font-weight="600" fill="${muted}">COMPARISON</text>
      ${label(headline, 64, 206, size, ink, 700)}
      <path d="M64 251h1072M64 513h1072" stroke="#364252"/>
      ${label(metric, 64, 298, 20, muted, 650)}
      ${items}
      ${logo(860, 286, 190)}
      ${label("Compare npm download trends side by side.", 64, 574, 24, muted)}
      <text x="1136" y="574" text-anchor="end" font-size="22" fill="${muted}">npmstats.info</text>
    </svg>`;
    return renderSvg(svg);
  });
}
