// The probe and clock control exist only in this local benchmark process.
import { createServer } from "node:http";
import { channel } from "node:diagnostics_channel";
import { handler } from "../../dist/server/entry.mjs";
const refreshes = new Set();
channel("npmstats.refresh").subscribe((work) => {
  refreshes.add(work);
  work.finally(() => refreshes.delete(work));
});
const cache = { hit: 0, miss: 0, joined: 0, write: 0 };
channel("npmstats.cache").subscribe((event) => cache[event]++);
let dynamic = 0,
  assets = 0;
const server = createServer((req, res) => {
  if (
    /^\/(?:_astro\/|icons\/|mark\.svg|favicon\.ico|robots\.txt)/.test(req.url)
  )
    assets++;
  else dynamic++;
  handler(req, res);
});
server.listen(0, "127.0.0.1", () =>
  process.send({ port: server.address().port }),
);
const now = Date.now.bind(Date);
let offset = 0;
Date.now = () => now() + offset;
process.on("message", async ({ advance = 0 }) => {
  await Promise.all(refreshes);
  offset += advance;
  const cpu = process.cpuUsage();
  process.send({
    cpu: (cpu.user + cpu.system) / 1000,
    peakMiB: process.resourceUsage().maxRSS / 1024,
    dynamic,
    assets,
    ...cache,
  });
});
