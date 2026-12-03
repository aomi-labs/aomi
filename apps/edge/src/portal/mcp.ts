/**
 * The one Aomi MCP (`/v1/mcp`, and `/` on the MCP host) at the edge: which
 * JSON-RPC calls are open discovery, which scope each tool needs, and the
 * Build handle exchange.
 *
 * `aomi_run` returns a signed Build (`{ family, build }`). The edge stores it
 * in the `MCP_BUILDS` bucket under `working/<handle>` and hands the client
 * the handle `b_<hmac>` instead; a later `aomi_run` or `aomi_commit` that
 * passes the handle gets the stored Build back before api-server sees it.
 * The HMAC covers the caller's account and the Build digest, keyed with
 * `EDGE_BUILD_HANDLE_SECRET`, so a handle is useless to any other account.
 * That secret is a versioned key ring like `BETTER_AUTH_SECRET`
 * (`2:<new>,1:<old>`, or one bare key): new handles are signed with the
 * newest key, and a handle, which names no key, verifies under any listed one.
 * The bucket expires `working/` after a day; `frozen/` is not the edge's.
 */
import { parseBetterAuthRing } from "@aomi-labs/account/better-auth/env";
import { MCP_TOOL_SCOPES } from "@aomi-labs/account/policy";

import type { EdgeEnv, McpBuildStore } from "../env";

/** The one JSON-RPC message a request carries. */
export type McpCall = {
  id: unknown;
  method: string | null;
  tool: string | null;
  arguments: Record<string, unknown> | null;
  message: Record<string, unknown>;
};

const OPEN_METHODS = new Set(["initialize", "ping", "tools/list", "server/discover"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The JSON-RPC message in the body, or null when there is none (api-server answers that). */
export async function readMcpCall(request: Request): Promise<McpCall | null> {
  const message: unknown = await request.clone().json().catch(() => null);
  if (!isRecord(message)) return null;
  const params = isRecord(message.params) ? message.params : null;
  const method = typeof message.method === "string" ? message.method : null;
  return {
    id: message.id ?? null,
    method,
    tool: method === "tools/call" && typeof params?.name === "string" ? params.name : null,
    arguments: method === "tools/call" && isRecord(params?.arguments) ? params.arguments : null,
    message,
  };
}

function toolScope(tool: string | null) {
  return tool !== null && Object.hasOwn(MCP_TOOL_SCOPES, tool) ? MCP_TOOL_SCOPES[tool] : undefined;
}

/** Discovery, served without a token: the handshake, the tool list, notifications and the catalog tools. */
export function isOpenCall(call: McpCall | null): boolean {
  if (!call?.method) return false;
  if (OPEN_METHODS.has(call.method) || call.method.startsWith("notifications/")) return true;
  return call.method === "tools/call" && toolScope(call.tool) === null;
}

/** What a call needs on the unified MCP: `mcp`, plus a tool's own scope. */
export function callScopes(call: McpCall | null): string[] {
  const scope = call?.method === "tools/call" ? toolScope(call.tool) : undefined;
  return scope ? ["mcp", scope] : ["mcp"];
}

/** A tools/call result in api-server's `{ code, reason, fix }` error envelope. */
export function toolError(id: unknown, code: string, reason: string, fix: string): Response {
  const error = { code, reason, fix };
  return Response.json({
    jsonrpc: "2.0",
    id,
    result: {
      content: [{ type: "text", text: JSON.stringify(error, null, 2) }],
      structuredContent: error,
      isError: true,
    },
  });
}

const HANDLE = /^b_[A-Za-z0-9_-]{43}$/;
const WORKING = "working/";
const HANDLE_CONTEXT = "aomi-mcp-build:v1";
const MIN_SECRET_LENGTH = 32;

type StoredBuild = { digest: string; expires_at: number; build: Record<string, unknown> };

/** A signed Build as api-server returns it: `{ family, build: { digest, expiresAt, ... } }` (camelCase, like the Rust `Build`). */
function signedBuild(value: unknown): { digest: string; expiresAt: number; build: Record<string, unknown> } | null {
  if (!isRecord(value) || typeof value.family !== "string" || !isRecord(value.build)) return null;
  const { digest, expiresAt } = value.build;
  return typeof digest === "string" && digest && typeof expiresAt === "number"
    ? { digest, expiresAt, build: value }
    : null;
}

function base64url(bytes: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

type Hydrated = { ok: true; request: Request } | { ok: false; response: Response };

/** Signs, stores and resolves Build handles for one Worker. */
export class BuildHandles {
  private constructor(
    private readonly bucket: McpBuildStore,
    /** Newest first: index 0 signs, every key verifies. */
    private readonly keys: Promise<CryptoKey[]>,
    private readonly now: () => number,
  ) {}

  /**
   * The exchange, when this Worker has both the bucket and the secret; null
   * when it has neither (api-server then hands out signed Builds as they are).
   * Half a configuration is a deploy error.
   */
  static from(env: EdgeEnv, now: () => number): BuildHandles | null {
    const secret = env.EDGE_BUILD_HANDLE_SECRET;
    if (!env.MCP_BUILDS && !secret) return null;
    if (!env.MCP_BUILDS || !secret) throw new Error("MCP_BUILDS and EDGE_BUILD_HANDLE_SECRET are configured together");
    const ring = parseBetterAuthRing(secret, "EDGE_BUILD_HANDLE_SECRET");
    if (!ring && secret.length < MIN_SECRET_LENGTH)
      throw new Error(`EDGE_BUILD_HANDLE_SECRET must be at least ${MIN_SECRET_LENGTH} characters`);
    const secrets = ring ? [...ring].sort((a, b) => b.version - a.version).map((entry) => entry.value) : [secret];
    const keys = Promise.all(
      secrets.map((value) =>
        crypto.subtle.importKey("raw", new TextEncoder().encode(value), { name: "HMAC", hash: "SHA-256" }, false, [
          "sign",
          "verify",
        ]),
      ),
    );
    return new BuildHandles(env.MCP_BUILDS, keys, now);
  }

  private static payload(accountId: string, digest: string): Uint8Array<ArrayBuffer> {
    return new TextEncoder().encode(`${HANDLE_CONTEXT}\n${accountId}\n${digest}`);
  }

  /** The handle of one Build for one account, under the newest key. */
  async sign(accountId: string, digest: string): Promise<string> {
    const [newest] = await this.keys;
    return `b_${base64url(await crypto.subtle.sign("HMAC", newest, BuildHandles.payload(accountId, digest)))}`;
  }

  /** Whether a handle is this account's, for this digest, under any listed key (each check constant time). */
  private async verify(handle: string, accountId: string, digest: string): Promise<boolean> {
    const signature = fromBase64url(handle.slice(2));
    const payload = BuildHandles.payload(accountId, digest);
    for (const key of await this.keys) {
      if (await crypto.subtle.verify("HMAC", key, signature, payload)) return true;
    }
    return false;
  }

  /** The request with a `b_` handle in `arguments.build` replaced by the stored Build, or the tool error. */
  async hydrate(request: Request, call: McpCall, accountId: string): Promise<Hydrated> {
    const handle = call.arguments?.build;
    if (typeof handle !== "string" || !handle.startsWith("b_")) return { ok: true, request };
    const missing = {
      ok: false as const,
      response: toolError(
        call.id,
        "build_not_found",
        "This Build handle is unknown, expired or belongs to another account.",
        "Run aomi_run again and pass the Build handle it returns.",
      ),
    };
    if (!HANDLE.test(handle)) return missing;
    const object = await this.bucket.get(`${WORKING}${handle}`);
    if (!object) return missing;
    const stored = (await object.json().catch(() => null)) as StoredBuild | null;
    const build = signedBuild(stored?.build);
    if (!stored || !build || build.digest !== stored.digest || !(await this.verify(handle, accountId, stored.digest)))
      return missing;
    if (build.expiresAt <= Math.floor(this.now() / 1000))
      return {
        ok: false,
        response: toolError(
          call.id,
          "build_expired",
          "This Build expired before it was committed.",
          "Run aomi_run again to stage and simulate a fresh Build.",
        ),
      };
    const params = call.message.params as Record<string, unknown>;
    const message = { ...call.message, params: { ...params, arguments: { ...call.arguments, build: build.build } } };
    return { ok: true, request: new Request(request, { body: JSON.stringify(message) }) };
  }

  /**
   * The tools/call response with a signed Build in `structuredContent.build`
   * stored and replaced by its handle. Anything else passes unchanged.
   */
  async compact(response: Response, accountId: string): Promise<Response> {
    if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) return response;
    const parsed: unknown = await response.clone().json().catch(() => null);
    const body = isRecord(parsed) ? parsed : null;
    const result = body && isRecord(body.result) ? body.result : null;
    const structured = result && isRecord(result.structuredContent) ? result.structuredContent : null;
    const build = signedBuild(structured?.build);
    if (!body || !result || !structured || !build) return response;
    const handle = await this.sign(accountId, build.digest);
    const stored: StoredBuild = { digest: build.digest, expires_at: build.expiresAt, build: build.build };
    await this.bucket.put(`${WORKING}${handle}`, JSON.stringify(stored), {
      httpMetadata: { contentType: "application/json" },
    });
    const compacted = { ...structured, build: handle };
    const content = Array.isArray(result.content)
      ? result.content.map((part: unknown) =>
          isRecord(part) && part.type === "text" ? { ...part, text: JSON.stringify(compacted, null, 2) } : part,
        )
      : result.content;
    const headers = new Headers(response.headers);
    headers.delete("content-length");
    return new Response(JSON.stringify({ ...body, result: { ...result, content, structuredContent: compacted } }), {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}
