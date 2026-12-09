import { defineConfig } from "astro/config";
import node from "@astrojs/node";
import react from "@astrojs/react";

export default defineConfig({
  site: "https://www.npmstats.info",
  output: "server",
  adapter: node({ mode: "standalone" }),
  session: false,
  security: {
    csp: {
      directives: [
        "base-uri 'none'",
        "object-src 'none'",
        "frame-src 'none'",
        "form-action 'self'",
        "img-src 'self' data: https:",
        "font-src 'self'",
      ],
      scriptDirective: {
        resources: [
          "'self'",
          "https://www.googletagmanager.com/gtag/js",
          // Cloudflare injects its beacon at the edge, sometimes with a versioned path.
          "https://static.cloudflareinsights.com/beacon.min.js",
          "https://static.cloudflareinsights.com/beacon.min.js/",
          { resource: "'none'", kind: "attribute" },
        ],
      },
      styleDirective: {
        resources: [
          "'self'",
          { resource: "'unsafe-inline'", kind: "attribute" },
        ],
      },
    },
  },
  integrations: [
    react(),
    {
      name: "public-pages",
      hooks: {
        "astro:route:setup": ({ route }) => {
          if (
            process.env.NPMSTATS_PRERENDER_PUBLIC === "1" &&
            /^src\/pages\/(index|about|sponsor)\.astro$/.test(route.component)
          ) {
            route.prerender = true;
          }
        },
      },
    },
  ],
  // npm ci replaces node_modules. Keep the running dev server's browser modules.
  vite: { cacheDir: ".astro/vite" },
  devToolbar: { enabled: false },
});
