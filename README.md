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

## Design and rendering

- Keep the UI simple. Put the primary information and action first, and reveal secondary details on demand. Use the shared layout, color tokens, typography, spacing, forms, and panels across routes. Keep reading order, keyboard focus, labels, contrast, and narrow-screen layout part of feature acceptance.
- Put indexable content and links in the initial HTML. Preserve existing package and maintainer URLs, including encoded scoped names, period links, and the published sitemap. Provide numeric text alongside charts.
- Keep parsing, URL construction, aggregation, and command generation in the pure TypeScript domain module. The server shares concurrent npm requests and caches successful reads for ten minutes. During refresh, it can serve a dated snapshot for up to one additional hour. Failed refreshes back off for 30 seconds. A confirmed registry removal invalidates cached package metadata. Package pages keep their metadata and README when download counts are unavailable. Maintainer cards reuse measured totals and fetch missing counts on demand. The dependency graph loads when visible and supports dragging nodes, panning and zooming. The server-rendered list also works without JavaScript. The install widget owns local storage and clipboard access.
- For local testing, set `NPMSTATS_REGISTRY`, `NPMSTATS_DOWNLOADS`, `NPMSTATS_FILE_INDEX` (UNPKG metadata), and `NPMSTATS_PACKAGE_CDN` (published README) to alternate origins. The package chart offers npm downloads and opt-in jsDelivr CDN hits. The browser fetches one quarter of daily CDN data for the shorter periods, or one year for the yearly view. The downloads origin is also used by the browser and must be publicly readable with CORS enabled. Use origins without a trailing slash.

## Discovery and package evidence

- The home search resolves exact names and sends keyword searches to the public npm registry. Maintainers can be looked up directly with `/~username`. Package and version links copied from npm resolve to the existing package route.
- Compare two packages at `/compare`. Both series use the overlapping UTC dates. Growth starts at their first shared observation. Annual comparisons use complete calendar months.
- The dependency timeline shows the latest 30 releases by publish date in each view (stable by default, prereleases optional). An older pinned URL keeps its release alongside 29 recent stops. The server builds the catalog from the parent registry response already used by the package page and retains one predecessor per view for comparisons. The browser loads the catalog when the graph enters the viewport. Up to 512 KiB of deduplicated declarations can be explored locally with a 100 ms debounce. Larger catalogs send only version names and dates. A new selection then waits for pointer release and a 250 ms pause before making one app request, which can read up to two parent manifests when the shared server cache is cold. No dependency packages are fetched.
- The type badge starts with the manifest declaration. The server can then verify published paths using the installed TypeScript resolver, or look up the corresponding DefinitelyTyped package. This checks public entry points and never loads package code. A lookup that exceeds the file or time budget can produce an unknown result. Verified results are shared within a server process for six hours, or thirty minutes for confirmed misses.
