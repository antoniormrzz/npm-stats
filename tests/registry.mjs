import { createServer } from "node:http";
const requests = new Map();
const series = [
  { day: "2026-01-01", downloads: 10 },
  { day: "2026-01-02", downloads: 20 },
  { day: "2026-01-03", downloads: 30 },
];
createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  const path = decodeURIComponent(url.pathname);
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Access-Control-Allow-Origin", "*");
  function send(data, status = 200) {
    res.statusCode = status;
    res.end(JSON.stringify(data));
  }
  if (path === "/files/typescript@1.0.0/README.md") {
    res.setHeader("Content-Type", "text/markdown");
    return res.end(
      '# TypeScript\n\n[Usage](#usage)\n\n## Usage\n\n<details><summary>Example</summary><img src="media/demo.png" alt="Demo" width="32"></details>\n\n| Tool | Version |\n| --- | --- |\n| tsc | 1 |',
    );
  }
  if (path.startsWith("/files/")) return send({}, 404);
  if (path === "/health") return send(true);
  if (path === "/requests") return send(Object.fromEntries(requests));
  requests.set(req.url, (requests.get(req.url) || 0) + 1);
  if (path.includes("absent")) return send({}, 404);
  if (path.includes("unavailable")) return send({}, 503);
  if (path === "/-/v1/search") {
    const user = url.searchParams.get("text").slice("maintainer:".length);
    const names =
      user === "many"
        ? Array.from({ length: 251 }, (_, i) => "item-" + i)
        : user === "scoped"
          ? ["@demo/tool"]
          : user === "none"
            ? []
            : ["demo", "@demo/tool"];
    const offset = Number(url.searchParams.get("from"));
    return send({
      total: names.length,
      objects: names
        .slice(offset, offset + 250)
        .map((name) => ({ package: { name } })),
    });
  }
  if (path.startsWith("/downloads/range/")) return send({ downloads: series });
  if (path.startsWith("/downloads/point/")) {
    const names = path.split("/").pop().split(",");
    return send(
      names.length === 1
        ? { downloads: 60 }
        : Object.fromEntries(names.map((n) => [n, { downloads: 60 }])),
    );
  }
  return send({
    "dist-tags": { latest: "1.0.0" },
    versions: { "1.0.0": { _npmUser: { name: "owner" } } },
    repository: { url: "git+https://github.com/demo/project.git" },
    homepage: "https://example.org",
    readme:
      path === "/typescript" || path === "/missing-readme"
        ? ""
        : "# Usage\n\nPackage documentation.\n\n```js\nconst total = 60;\n```\n\n![Example](media/demo.png)",
  });
}).listen(4391, "127.0.0.1");
