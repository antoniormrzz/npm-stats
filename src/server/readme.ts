import { createHash } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { linkAttributes } from "../domain/links";
import Readme from "../components/Readme";
import { createCache } from "./cache";

const html = createCache<string>({
  ttl: 86_400_000,
  staleFor: 0,
  bytes: { max: 2 * 1024 * 1024, size: (value) => value.length * 2 },
});
export function renderReadme(
  name: string,
  version: string,
  text: string,
  repo: string,
  directory: string,
) {
  const digest = createHash("sha256").update(text).digest("hex");
  const key = JSON.stringify([name, version, repo, directory, digest]);
  return html(key, async () => {
    // The Markdown tree and syntax tokens can be much larger than their input.
    // Large or unrenderable documents retain an escaped preview and the full source link.
    const previewLength = 32 * 1024;
    if (text.length <= previewLength) {
      try {
        const highlight =
          text.length <= 8192 && /\x60{3}|~{3}| {4}|\t|</.test(text)
            ? (await import("rehype-prism-plus")).default
            : undefined;
        return renderToStaticMarkup(
          createElement(Readme, { name, text, repo, directory, highlight }),
        );
      } catch {
        // Malformed publisher Markdown must not take down the package page.
      }
    }
    return renderToStaticMarkup(
      createElement(
        "div",
        null,
        createElement("pre", null, text.slice(0, previewLength)),
        createElement(
          "a",
          {
            ...linkAttributes(
              "https://www.npmjs.com/package/" + name + "?activeTab=readme",
            ),
          },
          "Read the full README on npm",
        ),
      ),
    );
  });
}
