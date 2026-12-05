# npmstats

Browse npm packages and maintainers, compare download periods, read package documentation, and copy install commands. Astro renders public pages on the server. React handles the interactive charts and install controls.

## Local development

Use Node.js 24 and npm. From the repository root, run:

```sh
npm ci
npm run dev
```

Open the local URL printed by Astro (normally http://localhost:4321). The development server uses the public npm registry and downloads API. No account, service credentials, or deployment configuration is required.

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

- Use the shared layout, color tokens, typography, spacing, forms, and panels across routes. Keep reading order, keyboard focus, labels, contrast, and narrow-screen layout part of feature acceptance.
- Put indexable content and links in the initial HTML. Preserve existing package and maintainer URLs, including encoded scoped names, period links, and the published sitemap. Provide numeric text alongside charts.
- Keep parsing, URL construction, aggregation, and command generation in the pure TypeScript domain module. The server shares concurrent npm requests and caches successful reads for ten minutes. During refresh, it can serve a dated snapshot for up to one additional hour. Failed refreshes back off for 30 seconds. A confirmed registry removal invalidates cached package metadata. Package pages keep their metadata and README when download counts are unavailable. Maintainer cards reuse measured totals and fetch missing counts on demand. The dependency graph loads when visible and supports dragging nodes, panning and zooming. The server-rendered list also works without JavaScript. The install widget owns local storage and clipboard access.
- For local testing, set `NPMSTATS_REGISTRY` and `NPMSTATS_DOWNLOADS` to alternate API origins. The downloads origin is also used by the browser and must be publicly readable with CORS enabled. Use origins without a trailing slash.
