import {
  readmeLinkUrl,
  readmeResourceUrl,
  readmeSrcSet,
} from "../domain/readme";
import { linkAttributes } from "../domain/links";
import Markdown from "react-markdown";
import raw from "rehype-raw";
import sanitize, { defaultSchema } from "rehype-sanitize";
import slug from "rehype-slug";
import type prism from "rehype-prism-plus";
import type { Root } from "hast";
import { visit } from "unist-util-visit";
import gfm from "remark-gfm";
import "github-markdown-css/github-markdown-dark.css";
import "../styles/readme.css";

const schema = {
  ...defaultSchema,
  clobberPrefix: "readme-",
  attributes: {
    ...defaultSchema.attributes,
    img: [...(defaultSchema.attributes?.img ?? []), "srcSet"],
    source: [...(defaultSchema.attributes?.source ?? []), "media"],
  },
};

function stripHighlightOptions() {
  return (tree: Root) =>
    visit(tree, "element", (node) => {
      if (node.tagName === "code") {
        // Only the language is needed. Prism expands publisher-supplied line ranges.
        if (node.data) delete node.data.meta;
        delete node.properties.metastring;
      }
    });
}

export default function Readme({
  name,
  text,
  repo,
  directory,
  highlight,
}: {
  name: string;
  text: string;
  repo: string;
  directory: string;
  highlight?: typeof prism;
}) {
  return (
    <Markdown
      remarkPlugins={[gfm]}
      rehypePlugins={[
        raw,
        slug,
        [sanitize, schema],
        ...(highlight
          ? [
              stripHighlightOptions,
              [highlight, { ignoreMissing: true }] as [
                typeof prism,
                { ignoreMissing: boolean },
              ],
            ]
          : []),
      ]}
      components={{
        source: ({ node: _node, srcSet, ...props }) => (
          <source {...props} srcSet={readmeSrcSet(srcSet, repo, directory)} />
        ),
        img: ({ node: _node, src, srcSet, alt, ...props }) => (
          <img
            {...props}
            loading="lazy"
            referrerPolicy="no-referrer"
            alt={alt ?? ""}
            src={readmeResourceUrl(src, repo, true, directory)}
            srcSet={readmeSrcSet(srcSet, repo, directory)}
          />
        ),
        a: ({ node: _node, href, ...props }) => {
          const link = linkAttributes(
            readmeLinkUrl(href, name, repo, directory),
          );
          return (
            <a
              {...props}
              {...link}
              aria-describedby={
                [props["aria-describedby"], link["aria-describedby"]]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
              rel={[props.rel, link.rel].filter(Boolean).join(" ") || undefined}
            />
          );
        },
      }}
    >
      {text}
    </Markdown>
  );
}
