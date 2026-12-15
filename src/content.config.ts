import { defineCollection } from "astro:content";
import { glob } from "astro/loaders";
import { z } from "astro/zod";

const blog = defineCollection({
  loader: glob({ pattern: "**/*.md", base: "./src/content/blog" }),
  schema: z.object({
    title: z.string().min(10).max(110),
    description: z.string().min(40).max(170),
    pubDate: z.coerce.date(),
    updatedDate: z.coerce.date().optional(),
    heroImage: z
      .string()
      .regex(
        /^\/blog-assets\/[a-z0-9-]+\/[a-z0-9.-]+\.webp$/,
        "Hero image must be a hashed .webp path under /blog-assets/<slug>/",
      ),
    heroAlt: z.string().min(15).max(220),
    ogImage: z
      .string()
      .regex(
        /^\/blog-assets\/[a-z0-9-]+\/[a-z0-9.-]+\.jpe?g$/,
        "Social image must be a hashed .jpg path under /blog-assets/<slug>/",
      )
      .optional(),
    packages: z.array(z.string().min(1)).min(1),
    comparisonPackages: z.array(z.string().min(1)).min(2).max(5).optional(),
    tags: z.array(z.string().min(1)).default([]),
    draft: z.boolean().default(false),
  }),
});

export const collections = { blog };
