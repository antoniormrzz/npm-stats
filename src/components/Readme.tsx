import Markdown from "react-markdown";
import raw from "rehype-raw";
import sanitize from "rehype-sanitize";
import slug from "rehype-slug";
import prism from "rehype-prism-plus";
import gfm from "remark-gfm";
import "github-markdown-css/github-markdown-light.css";
import "../styles/readme.css";

export default function Readme({ text, repo }: { text: string; repo: string }) {
  return (
    <Markdown
      remarkPlugins={[gfm]}
      rehypePlugins={[
        raw,
        sanitize,
        [slug, { prefix: "readme-" }],
        [prism, { ignoreMissing: true }],
      ]}
      components={{
        img: ({ src, alt }) => (
          <img
            loading="lazy"
            alt={alt || ""}
            src={
              repo && src?.startsWith("media/")
                ? repo.replace("github.com", "raw.githubusercontent.com") +
                  "/HEAD/" +
                  src
                : src
            }
          />
        ),
        a: ({ href, children }) => (
          <a href={href?.startsWith("#") ? "#readme-" + href.slice(1) : href}>
            {children}
          </a>
        ),
      }}
    >
      {text}
    </Markdown>
  );
}
