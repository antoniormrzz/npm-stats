import { createHash } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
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
    // Fences, indentation and raw HTML cover every way to introduce a Markdown code block.
    const highlight = /\x60{3}|~{3}| {4}|\t|</.test(text)
      ? (await import("rehype-prism-plus")).default
      : undefined;
    return renderToStaticMarkup(
      createElement(Readme, { name, text, repo, directory, highlight }),
    );
  });
}
