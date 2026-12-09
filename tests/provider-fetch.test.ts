import assert from "node:assert/strict";
import test from "node:test";
import { fetchProvider } from "../src/server/provider-fetch.ts";

test("provider redirects stay on the configured origin and share the request deadline", async (t) => {
  const seen: string[] = [];
  const signal = AbortSignal.timeout(1000);
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    seen.push(url.href);
    assert.equal(init.redirect, "manual");
    assert.equal(init.signal, signal);
    const next =
      url.pathname === "/before" ? "/after" : "https://other.example/";
    return Response.redirect(new URL(next, url), 302);
  });
  await assert.rejects(
    fetchProvider("https://registry.example/before", { signal }),
    /Untrusted provider redirect/,
  );
  assert.deepEqual(seen, [
    "https://registry.example/before",
    "https://registry.example/after",
  ]);
});
