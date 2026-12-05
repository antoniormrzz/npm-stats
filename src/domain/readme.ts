export function readmeResourceUrl(
  value: string | undefined,
  repo: string,
  image: boolean,
) {
  if (!value || !repo || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value))
    return value;
  const base = image
    ? repo.replace("github.com", "raw.githubusercontent.com") + "/HEAD/"
    : repo + "/blob/HEAD/";
  return URL.canParse(value, base) ? new URL(value, base).href : undefined;
}
