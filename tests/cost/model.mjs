// Model one account on Workers Standard, using fixture CPU as a local proxy.
// Usage: node tests/cost/model.mjs /tmp/npmstats-cost.json
import { readFile } from "node:fs/promises";

const samples = JSON.parse(await readFile(process.argv[2], "utf8"));
function cpu(label) {
  const rows = samples.filter((r) => r.label === label);
  if (!rows.length) throw Error("Missing benchmark sample: " + label);
  return rows.reduce((sum, row) => sum + row.cpuMs, 0) / rows.length;
}
// Each mix is a share of incoming primary visits, including share-image crawlers.
// 'large' is 1,072 packages; 'largest' is 5,000. Edge hits still invoke middleware.
const mixes = {
  "package-heavy": {
    package: 0.65,
    home: 0.15,
    ai: 0.1,
    large: 0.03,
    compare: 0.05,
    png: 0.02,
  },
  "maintainer-heavy": {
    package: 0.15,
    home: 0.05,
    ai: 0.39,
    large: 0.25,
    largest: 0.06,
    compare: 0.05,
    png: 0.05,
  },
  "crawler-heavy": {
    package: 0.1,
    home: 0.02,
    ai: 0.02,
    large: 0.01,
    png: 0.85,
  },
};
function bill(requests, cpuMs) {
  return (
    5 +
    0.3 * Math.max(0, requests / 1e6 - 10) +
    0.02 * Math.max(0, cpuMs / 1e6 - 30)
  );
}
const report = [];
for (const [mix, weights] of Object.entries(mixes)) {
  for (const [regime, hit, cold] of [
    ["popular", 0.9, 0.01],
    ["long tail", 0.1, 0.2],
  ]) {
    let requests = 0,
      cpuMs = 0;
    function request(weight, first, warm, canEdgeCache) {
      const hits = canEdgeCache ? hit : 0;
      requests += weight;
      cpuMs +=
        weight *
        (hits * 1 + (1 - hits) * (cold * cpu(first) + (1 - cold) * cpu(warm)));
    }
    for (const [route, weight] of Object.entries(weights)) {
      if (route === "home") continue; // Prerender enabled; assets served directly.
      request(weight, route + " cold", route + " warm", true);
      if (route === "package") {
        request(weight * 0.75, "cold type API", "warm type API", false);
        request(weight * 0.25, "cold catalog", "warm catalog", true);
      }
    }
    report.push({
      mix,
      regime,
      requestsPerVisit: +requests.toFixed(3),
      cpuMsPerVisit: +cpuMs.toFixed(2),
      ...Object.fromEntries(
        [100_000, 1_000_000, 10_000_000].map((v) => [
          v + " visits",
          bill(requests * v, cpuMs * v).toFixed(2),
        ]),
      ),
    });
  }
}
console.table(report);
