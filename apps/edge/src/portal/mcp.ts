/**
 * The one Aomi MCP (`/v1/mcp`, and `/` on the MCP host) at the edge: which
 * JSON-RPC calls are open discovery, which scope each tool needs, and the
 * Build handle exchange.
 *
 * `aomi_run` returns a signed Build (`{ family, build }`). The edge stores it
 * in the `MCP_BUILDS` bucket under `working/<handle>` and hands the client
 * the handle `b_<id>` instead; a later `aomi_run` or `aomi_commit` that
 * passes the handle gets the stored Build back before api-server sees it.
 * A handle is a random id, not a signature: the stored object names the
 * account it was issued to and the Build digest, so a handle is useless to
 * any other account.
 * The bucket expires `working/` after a day; `frozen/` is not the edge's.
 */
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

type StoredBuild = { account: string; digest: string; expires_at: number; build: Record<string, unknown> };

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

type Hydrated = { ok: true; request: Request } | { ok: false; response: Response };

/** Issues, stores and resolves Build handles for one Worker. */
export class BuildHandles {
  private constructor(
    private readonly bucket: McpBuildStore,
    private readonly now: () => number,
  ) {}

  /** The exchange, when this Worker binds the bucket; null without it (api-server then hands out signed Builds as they are). */
  static from(env: EdgeEnv, now: () => number): BuildHandles | null {
    return env.MCP_BUILDS ? new BuildHandles(env.MCP_BUILDS, now) : null;
  }

  /** A fresh handle: 32 random bytes, so it cannot be guessed. */
  private static issue(): string {
    return `b_${base64url(crypto.getRandomValues(new Uint8Array(32)).buffer)}`;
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
    if (!stored || stored.account !== accountId || !build || build.digest !== stored.digest) return missing;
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
    const handle = BuildHandles.issue();
    const stored: StoredBuild = { account: accountId, digest: build.digest, expires_at: build.expiresAt, build: build.build };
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
