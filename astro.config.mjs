import { defineConfig } from "astro/config";
import node from "@astrojs/node";
import react from "@astrojs/react";

export default defineConfig({
  site: "https://www.npmstats.info",
  output: "server",
  adapter: node({ mode: "standalone" }),
  integrations: [react()],
  // npm ci replaces node_modules. Keep the running dev server's browser modules.
  vite: { cacheDir: ".astro/vite" },
  devToolbar: { enabled: false },
});
