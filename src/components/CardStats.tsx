import { useEffect, useState } from "react";
import { readJson } from "../client/history";
import type { Period } from "../domain/packages";

export default function CardStats({
  api,
  name,
  period,
}: {
  api: string;
  name: string;
  period: Period;
}) {
  const [count, setCount] = useState<number>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const data = await readJson<{ downloads: number }>(
          api + "/downloads/point/" + period + "/" + encodeURIComponent(name),
          controller.signal,
        );
        if (!Number.isSafeInteger(data.downloads) || data.downloads < 0)
          throw new Error("Invalid download count");
        setCount(data.downloads);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    void load();
    return () => controller.abort();
  }, [api, name, period]);
  return (
    <>
      {count !== undefined && (
        <p>
          Total downloads: <strong>{count.toLocaleString("en-US")}</strong>
        </p>
      )}
      {failed && <p>Download count unavailable.</p>}
      {!failed && count === undefined && (
        <p role="status">Loading downloads…</p>
      )}
    </>
  );
}
