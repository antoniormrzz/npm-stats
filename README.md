# npmstats

Browse npm packages and maintainers, compare download periods, read package documentation, and copy install commands. Astro renders public pages on the server. React handles the interactive charts and install controls.

## Local development

Use Node.js 24 and npm. From the repository root, run:

```sh
npm ci
npm run dev
```

Open the local URL printed by Astro (normally http://localhost:4321). The development server uses the public npm registry and downloads API. Package type verification reads a version-pinned UNPKG file listing. No account, service credentials, or deployment configuration is required.

## Production build and tests

```sh
npm run check
npm test
npm run build
npm start
```

The standalone Node server serves the production build on port 4321 by default. Set `HOST` and `PORT` to change the listen address. Set `GOOGLE_ANALYTICS_ID` at runtime to enable analytics for a production build.

```sh
npx playwright install chromium
npm run test:e2e
```

To use an installed Google Chrome, run `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`. The suite builds the app, starts a fixture registry on localhost:4391 and the production server on localhost:4390, and tests desktop and mobile layouts. It covers status codes, search with JavaScript disabled, cache reuse, clipboard commands, browser-loaded charts, pagination, keyboard navigation, and automated accessibility checks. Registry fixtures supply stable package data.

Run `npm run bench:cost` to measure cold and warm SSR, upstream bytes and browser requests against the local registry fixtures. Use `PLAYWRIGHT_CHANNEL=chrome` for installed Chrome and `BENCH_OUTPUT=/tmp/npmstats-cost.json` to keep the samples. Run `node tests/cost/model.mjs /tmp/npmstats-cost.json` to compare monthly traffic mixes using those samples. Each run shuts down its servers. CPU and high-water memory are measured in Node.

For builds with a known analytics setting, `NPMSTATS_PRERENDER_PUBLIC=1 npm run build` generates static HTML for home, about and sponsor. Supply `GOOGLE_ANALYTICS_ID` at build time for analytics on those three pages. The default build continues to support runtime analytics.

## Design and rendering

- Keep the UI simple. Put the primary information and action first, and reveal secondary details on demand. Use the shared layout, color tokens, typography, spacing, forms, and panels across routes. Keep reading order, keyboard focus, labels, contrast, and narrow-screen layout part of feature acceptance.
- Put indexable content and links in the initial HTML. Preserve existing package and maintainer URLs, including encoded scoped names, period links, and the published sitemap. Provide numeric text alongside charts.
- Keep parsing, URL construction, aggregation, and command generation in the pure TypeScript domain module. Latest package and maintainer data stays fresh for five minutes. Downloads stay fresh for one hour for daily and weekly periods or two hours for monthly and yearly periods. A dated download snapshot can survive refresh for one additional hour. Failed refreshes back off for 30 seconds. On Workers, completed data can serve another reader, while in-flight reads belong to the invocation. Eligible public HTML and preview images use the data-center cache for up to five minutes, bounded by the oldest source deadline. Maintainer listings and completed multi-batch totals have separate cache keys so another isolate can reuse them across page and sort changes. A confirmed registry removal invalidates cached package metadata. Package pages keep their metadata and README when download counts are unavailable. Maintainer cards reuse measured totals and fetch missing counts on demand. The dependency graph loads when visible and supports dragging nodes, panning and zooming. The server-rendered list also works without JavaScript. The install widget owns local storage and clipboard access.
- For local testing, set `NPMSTATS_REGISTRY`, `NPMSTATS_DOWNLOADS`, `NPMSTATS_FILE_INDEX` (UNPKG metadata), and `NPMSTATS_PACKAGE_CDN` (published README) to alternate origins. The package chart offers npm downloads and opt-in jsDelivr CDN hits. The browser fetches one quarter of daily CDN data for the shorter periods, or one year for the yearly view. The downloads origin is also used by the browser and must be publicly readable with CORS enabled. Use origins without a trailing slash.

## Discovery and package evidence

- The home search resolves exact names and sends keyword searches to the public npm registry. Maintainers can be looked up directly with `/~username`. Package and version links copied from npm resolve to the existing package route.
- Compare two packages at `/compare`. Both series use the overlapping UTC dates. Growth starts at their first shared observation. Annual comparisons use complete calendar months.
- The dependency timeline spans the full publish history. Stable releases are shown by default. The labeled prerelease checkbox preserves the selected stable version. Disabling it on a preview snaps to the nearest preceding stable release, or the earliest stable release if the preview predates it. The browser loads the catalog when the graph enters the viewport. Up to 512 KiB of deduplicated declarations can be explored locally with a 100 ms debounce. Larger catalogs send only version names and dates. A new selection then waits for pointer release and a 250 ms pause before making one app request, which can read up to two parent manifests when the shared server cache is cold. No dependency packages are fetched.
- The type badge starts with the manifest declaration. The server can then verify published paths using the installed TypeScript resolver, or look up the corresponding DefinitelyTyped package. This checks public entry points and never loads package code. A lookup that exceeds the file or time budget can produce an unknown result. Pinned bundled evidence is reused for 24 hours, community evidence for two hours, confirmed negative evidence for five minutes and inconclusive checks for one minute.

## Cloudflare Workers

Run `npm run test:worker` for a build and smoke test in local workerd. Use `npm run build:worker` for a build alone.
