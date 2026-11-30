import { jwtVerify } from "jose";
import { config } from "../kernel/config";
import type { PortalContext } from "../portal/context";
import { JwksUnavailableError, portalJwks } from "../portal/jwks";

export const PRIVATE_HEADERS = { "cache-control": "private, no-store" };
const MAX_BYTES = 4 * 1024 * 1024;

export function hex(value: ArrayBuffer): string {
  return Array.from(new Uint8Array(value), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function boundedBytes(body: ReadableStream<Uint8Array> | null): Promise<Uint8Array<ArrayBuffer>> {
  if (!body) return new Uint8Array();
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) {
        await reader.cancel();
        throw new RangeError("body exceeds MCP artifact limit");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    result.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return result;
}

export async function taskArtifact(request: Request, digest: string, ctx: PortalContext): Promise<Response> {
  const response = (status: number) => new Response(null, { status, headers: PRIVATE_HEADERS });
  const method = request.method;
  if (method !== "GET" && method !== "PUT") return response(405);
  const token = /^Bearer ([^\s]+)$/i.exec(request.headers.get("authorization") ?? "")?.[1];
  if (!token) return response(401);
  const origin = config(ctx.env).apiServer;
  if (!origin || !ctx.env.AOMI_MCP_BUILDS) return response(503);
  const now = Math.floor(ctx.now() / 1000);
  try {
    const keys = await portalJwks({ jwksUrl: new URL("/.well-known/jwks.json", origin).href, cache: ctx.env.EDGE_CACHE, fetchImpl: ctx.fetchImpl, now: ctx.now });
    const { payload } = await jwtVerify(token, keys, {
      algorithms: ["EdDSA"], issuer: "aomi-api-server", audience: "aomi-mcp-task-artifacts",
      subject: digest, currentDate: new Date(ctx.now()), requiredClaims: ["iat", "exp"],
    });
    if (payload.method !== method || typeof payload.iat !== "number" || typeof payload.exp !== "number" ||
        payload.iat > now || payload.exp <= payload.iat || payload.exp - payload.iat > 60) return response(403);
    if (method === "PUT" && (typeof payload.retain_until !== "number" || !Number.isSafeInteger(payload.retain_until) ||
        payload.retain_until <= now || String(payload.retain_until) !== request.headers.get("x-aomi-retain-until"))) return response(403);
  } catch (error) {
    return response(error instanceof JwksUnavailableError ? 503 : 401);
  }
  const key = "frozen/" + digest;
  if (method === "GET") {
    const object = await ctx.env.AOMI_MCP_BUILDS.get(key);
    return object ? new Response(object.body, { headers: { ...PRIVATE_HEADERS, "content-type": "application/octet-stream" } }) : response(404);
  }
  let bytes;
  try { bytes = await boundedBytes(request.body); }
  catch (error) { if (error instanceof RangeError) return response(413); throw error; }
  if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== digest) return response(422);
  // Digest equality gives an identical retry its original bytes. A later
  // entitlement may retain the same digest independently of the first buyer.
  await ctx.env.AOMI_MCP_BUILDS.put(key, bytes, { onlyIf: { etagDoesNotMatch: "*" } });
  return response(204);
}
