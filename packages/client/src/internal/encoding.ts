/**
 * Decode a base64url string to its UTF-8 text. Prefers the browser `atob`
 * and falls back to Node's `Buffer` so the decode works in both runtimes.
 */
export function decodeBase64Url(value: string): string {
  const normalized = value
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=");
  if (typeof globalThis.atob === "function") {
    return globalThis.atob(normalized);
  }
  type BufferLike = {
    from(
      input: string,
      encoding: "base64",
    ): {
      toString(encoding: "utf8"): string;
    };
  };
  const BufferCtor = (globalThis as typeof globalThis & { Buffer?: BufferLike })
    .Buffer;
  if (BufferCtor) {
    return BufferCtor.from(normalized, "base64").toString("utf8");
  }
  throw new Error("No base64 decoder is available");
}
