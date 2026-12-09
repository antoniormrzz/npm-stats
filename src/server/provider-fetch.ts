// Package publishers control parts of provider responses. Keep every hop inside
// the configured service, including redirects for canonical package paths.
export async function fetchProvider(input: string, init: RequestInit) {
  let url = new URL(input);
  const origin = url.origin;
  for (let hops = 0; ; hops++) {
    const response = await fetch(url, { ...init, redirect: "manual" });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get("Location");
    await response.body?.cancel();
    if (!location || hops >= 3) throw Error("Invalid provider redirect");
    url = new URL(location, url);
    if (url.origin !== origin || url.username || url.password)
      throw Error("Untrusted provider redirect");
  }
}
