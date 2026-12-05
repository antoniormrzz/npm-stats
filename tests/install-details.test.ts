import test from "node:test";
import assert from "node:assert/strict";
import {
  browserImport,
  fundingLinks,
  installHooks,
  offersRootImport,
} from "../src/domain/install-details.ts";

test("funding accepts public web destinations and deduplicates normalized URLs", () => {
  assert.deepEqual(
    fundingLinks([
      "https://example.org",
      { url: "https://example.org/" },
      "javascript:test()",
      {},
      null,
    ]),
    [{ href: "https://example.org/", label: "example.org" }],
  );
});
test("declared lifecycle hooks and npm's implicit native install use lifecycle order", () => {
  assert.deepEqual(
    installHooks({ postinstall: "finish", test: "skip" }, true).map(
      (h) => h.command,
    ),
    ["node-gyp rebuild", "finish"],
  );
  assert.deepEqual(
    installHooks({ preinstall: "prepare" }, true).map((h) => h.command),
    ["prepare"],
  );
  assert.deepEqual(installHooks(undefined), []);
});
test("browser imports preserve scopes and exclude known unavailable root exports", () => {
  assert.match(
    browserImport("@scope/test", "1.0.0", "jsDelivr"),
    /npm\/@scope\/test@1.0.0\/\+esm/,
  );
  for (const exports of [
    { "./cli": "./cli.js" },
    { ".": { types: "./index.d.ts" } },
    null,
  ])
    assert.equal(offersRootImport("demo", { exports }), false);
  assert.equal(offersRootImport("@types/example", {}), false);
  assert.equal(
    offersRootImport("example", {
      exports: { ".": { browser: "./index.js" } },
    }),
    true,
  );
});
