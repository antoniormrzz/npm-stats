import { refractor } from "refractor/lib/core.js";
import bash from "refractor/lang/bash.js";
import css from "refractor/lang/css.js";
import diff from "refractor/lang/diff.js";
import docker from "refractor/lang/docker.js";
import go from "refractor/lang/go.js";
import graphql from "refractor/lang/graphql.js";
import javascript from "refractor/lang/javascript.js";
import json from "refractor/lang/json.js";
import jsx from "refractor/lang/jsx.js";
import markdown from "refractor/lang/markdown.js";
import markup from "refractor/lang/markup.js";
import python from "refractor/lang/python.js";
import rust from "refractor/lang/rust.js";
import scss from "refractor/lang/scss.js";
import sql from "refractor/lang/sql.js";
import toml from "refractor/lang/toml.js";
import tsx from "refractor/lang/tsx.js";
import typescript from "refractor/lang/typescript.js";
import yaml from "refractor/lang/yaml.js";

for (const grammar of [
  markup,
  css,
  scss,
  javascript,
  typescript,
  jsx,
  tsx,
  json,
  bash,
  yaml,
  markdown,
  diff,
  sql,
  python,
  go,
  rust,
  graphql,
  toml,
  docker,
]) {
  refractor.register(grammar);
}

const aliases: Record<string, string> = {
  mjs: "javascript",
  cjs: "javascript",
  mts: "typescript",
  cts: "typescript",
  zsh: "bash",
  console: "bash",
  gql: "graphql",
};

type HastNode =
  | { type: "text"; value: string }
  | {
      type: "element";
      tagName: string;
      properties?: { className?: string[] };
      children: HastNode[];
    };

function toDom(nodes: HastNode[]): DocumentFragment {
  const frag = document.createDocumentFragment();
  for (const node of nodes) {
    if (node.type === "text") {
      frag.append(document.createTextNode(node.value));
    } else if (node.type === "element") {
      const span = document.createElement("span");
      const cls = node.properties?.className;
      if (Array.isArray(cls) && cls.length) span.className = cls.join(" ");
      span.append(toDom(node.children));
      frag.append(span);
    }
  }
  return frag;
}

export function highlightCodeBlocks(blocks: Iterable<HTMLElement>) {
  for (const code of blocks) {
    const match = code.className.match(/\blanguage-([\w-]+)\b/i);
    if (!match) continue;
    const raw = match[1].toLowerCase();
    const lang = aliases[raw] ?? raw;
    if (!refractor.registered(lang)) continue;
    const source = code.textContent ?? "";
    if (!source || source.length > 32 * 1024) continue;
    try {
      const tree = refractor.highlight(source, lang);
      code.replaceChildren(toDom(tree.children as HastNode[]));
      const pre = code.parentElement;
      if (pre?.tagName === "PRE" && !pre.className.includes("language-")) {
        pre.classList.add("language-" + lang);
      }
    } catch {
      /* Leave plain code untouched if highlighting fails. */
    }
  }
}
