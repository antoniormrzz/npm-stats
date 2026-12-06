export class BodyLimit extends Error {}

// Count decoded bytes as they arrive. Content-Length can be absent or describe
// compressed bytes. Cancel the stream as soon as the decoded budget is spent.
export async function boundedText(response: Response, max: number) {
  const body = response.body;
  if (!body) throw Error("Missing response body");
  if (
    !response.headers.get("Content-Encoding") &&
    Number(response.headers.get("Content-Length")) > max
  ) {
    await body.cancel();
    throw new BodyLimit("Provider response exceeds byte budget");
  }
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > max) {
        await reader.cancel();
        throw new BodyLimit("Provider response exceeds byte budget");
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    return parts.join("");
  } finally {
    reader.releaseLock();
  }
}
