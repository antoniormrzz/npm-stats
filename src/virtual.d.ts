declare module "virtual:blog-manifest" {
  import type { BlogPostSummary } from "./domain/blog";
  export const blogPosts: BlogPostSummary[];
}
