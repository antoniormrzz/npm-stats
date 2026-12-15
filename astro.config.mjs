import { defineConfig } from "astro/config";
import { satteri } from "@astrojs/markdown-satteri";
import node from "@astrojs/node";
import react from "@astrojs/react";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { loadBlogManifest } from "./scripts/lib/blog-files.mjs";
import { imageSize } from "./scripts/lib/image-size.mjs";

const blogContentDir = fileURLToPath(
  new URL("./src/content/blog", import.meta.url),
);
const publicDir = fileURLToPath(new URL("./public", import.meta.url));
const imageSizes = new Map();

// Build-time only: runs while prerendering Markdown, never inside the Worker.
const satteriBlogEnhancements = {
  name: "blog-enhancements",
  element: {
    filter: ["a", "img"],
    visit(node, ctx) {
      const props = node.properties ?? {};
      if (node.tagName === "a" && typeof props.href === "string") {
        if (
          /^https?:\/\//i.test(props.href) &&
          !/^https?:\/\/(?:www\.)?npmstats\.info(?:\/|$)/i.test(props.href)
        ) {
          ctx.setProperty(node, "target", "_blank");
          ctx.setProperty(node, "rel", "noopener");
          // Matches newTabDescriptionId in src/domain/links.ts (rendered by Layout).
          ctx.setProperty(node, "ariaDescribedBy", "opens-in-new-tab");
        }
      } else if (node.tagName === "img") {
        if (!props.loading) ctx.setProperty(node, "loading", "lazy");
        if (!props.decoding) ctx.setProperty(node, "decoding", "async");
        const src = typeof props.src === "string" ? props.src : "";
        if (src.startsWith("/blog-assets/") && !props.width && !props.height) {
          if (!imageSizes.has(src)) {
            const file = publicDir + src;
            imageSizes.set(src, existsSync(file) ? imageSize(file) : undefined);
          }
          const size = imageSizes.get(src);
          if (size) {
            ctx.setProperty(node, "width", String(size.width));
            ctx.setProperty(node, "height", String(size.height));
          }
        }
      }
    },
  },
};

function blogManifestPlugin() {
  const virtualId = "virtual:blog-manifest";
  const resolvedId = "\0" + virtualId;
  return {
    name: "blog-manifest-virtual",
    resolveId(id) {
      if (id === virtualId) return resolvedId;
    },
    load(id) {
      if (id === resolvedId) {
        const posts = loadBlogManifest(blogContentDir);
        return `export const blogPosts = ${JSON.stringify(posts)};`;
      }
    },
    configureServer(server) {
      server.watcher.add(blogContentDir);
      const reload = (file) => {
        if (!file.startsWith(blogContentDir)) return;
        const mod = server.moduleGraph.getModuleById(resolvedId);
        if (mod) server.moduleGraph.invalidateModule(mod);
      };
      server.watcher.on("add", reload);
      server.watcher.on("change", reload);
      server.watcher.on("unlink", reload);
    },
  };
}

export default defineConfig({
  site: "https://www.npmstats.info",
  output: "server",
  adapter: node({ mode: "standalone" }),
  session: false,
  markdown: {
    processor: satteri({
      features: { smartPunctuation: false },
      hastPlugins: [satteriBlogEnhancements],
    }),
    syntaxHighlight: "prism",
  },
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
          // Cloudflare injects its Web Analytics beacon at the edge, sometimes with a versioned path.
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
      name: "blog-manifest",
      hooks: {
        "astro:config:setup": ({ updateConfig }) => {
          updateConfig({
            vite: {
              plugins: [blogManifestPlugin()],
            },
          });
        },
      },
    },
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
