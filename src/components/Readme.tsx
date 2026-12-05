import { readmeResourceUrl } from "../domain/readme";
import Markdown from "react-markdown";
import raw from "rehype-raw";
import sanitize, { defaultSchema } from "rehype-sanitize";
import slug from "rehype-slug";
import prism from "rehype-prism-plus";
import gfm from "remark-gfm";
import "github-markdown-css/github-markdown-dark.css";
import "../styles/readme.css";

const schema = {
  ...defaultSchema,
  clobberPrefix: "readme-",
  attributes: {
    ...defaultSchema.attributes,
    source: [...(defaultSchema.attributes?.source ?? []), "media"],
  },
};

export default function Readme({ text, repo }: { text: string; repo: string }) {
  return (
    <Markdown
      remarkPlugins={[gfm]}
      rehypePlugins={[
        raw,
        slug,
        [sanitize, schema],
        [prism, { ignoreMissing: true }],
      ]}
      components={{
        img: ({ node: _node, src, alt, ...props }) => (
          <img
            {...props}
            loading="lazy"
            alt={alt ?? ""}
            src={readmeResourceUrl(src, repo, true)}
          />
        ),
        a: ({ node: _node, href, ...props }) => (
          <a
            {...props}
            href={
              href?.startsWith("#")
                ? "#readme-" + href.slice(1)
                : readmeResourceUrl(href, repo, false)
            }
          />
        ),
      }}
    >
      {text}
    </Markdown>
  );
}
