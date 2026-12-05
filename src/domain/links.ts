const site = "https://www.npmstats.info";
export const newTabDescriptionId = "opens-in-new-tab";

export function resolveSiteUrl(href: string) {
  try {
    return new URL(href, site);
  } catch {
    return undefined;
  }
}

export function linkAttributes(href: string | undefined) {
  const url = href && resolveSiteUrl(href);
  if (
    url &&
    (url.protocol === "https:" || url.protocol === "http:") &&
    url.host !== "www.npmstats.info" &&
    url.host !== "npmstats.info"
  ) {
    return {
      href,
      target: "_blank" as const,
      rel: "noopener",
      "aria-describedby": newTabDescriptionId,
    };
  }
  return { href };
}
