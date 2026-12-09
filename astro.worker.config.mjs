import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import { fileURLToPath } from "node:url";
import base from "./astro.config.mjs";

export default defineConfig({
  ...base,
  integrations: [
    ...base.integrations,
    {
      name: "worker-rate-limit",
      hooks: {
        "astro:config:setup": ({ addMiddleware }) =>
          addMiddleware({
            entrypoint: fileURLToPath(
              new URL("./src/server/worker-rate-limit.js", import.meta.url),
            ),
            order: "post",
          }),
      },
    },
  ],
  vite: {
    ...base.vite,
    plugins: [
      {
        name: "typescript-virtual-filesystem",
        enforce: "pre",
        transform: {
          filter: { id: /\/typescript\/lib\/typescript\.js$/ },
          handler(code) {
            // The resolver receives a virtual file host. Let TypeScript use its
            // browser path even when Workers exposes Node's process global.
            return "const process = undefined;\n" + code;
          },
        },
      },
    ],
  },
  outDir: "./dist-worker",
  adapter: cloudflare({ imageService: "passthrough" }),
});
