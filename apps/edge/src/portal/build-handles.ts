import type { EdgeObjectStore } from "../env";

const INTERNAL_BUILD_META_KEY = "aomi/internal-build";
export const BUILD_HANDLE_PREFIX = "mcp-build-handles/v1/";
export const BUILD_HANDLE_TTL_SECONDS = 24 * 60 * 60;
const BUILD_HANDLE_RE = /^b_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type BuildHandleContext = {
  accountId: string;
  guest: boolean;
  resource: string;
  bucket?: EdgeObjectStore;
  now: () => number;
};

export type AomiRunRequest =
  | { kind: "pass"; request: Request }
  | { kind: "respond"; response: Response }
  | { kind: "run"; request: Request; app: string | null | undefined; id: unknown };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeApp(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  const app = trimmed.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
  return app && app !== "default" ? app : null;
}

function jsonRpcError(id: unknown, code: number, message: string, status: number): Response {
  return Response.json(
    { jsonrpc: "2.0", error: { code, message }, id: id ?? null },
    { status, headers: { "cache-control": "no-store" } },
  );
}

/**
 * Inspect canonical OAuth-verified MCP requests for `tools/call` `aomi_run`.
 * Resolves only `params.arguments.build` opaque handles into stored artifacts;
 * raw client Build objects, mismatched owner/resource/app, or expired handles fail closed.
 */
export async function prepareCanonicalAomiRun(
  request: Request,
  ctx: BuildHandleContext,
): Promise<AomiRunRequest> {
  const parsed = await request.clone().json().catch(() => null);
  if (!isRecord(parsed) || parsed.method !== "tools/call") return { kind: "pass", request };
  const params = isRecord(parsed.params) ? parsed.params : null;
  if (!params || params.name !== "aomi_run") return { kind: "pass", request };
  const id = parsed.id ?? null;
  const args = params.arguments === undefined ? {} : isRecord(params.arguments) ? params.arguments : null;
  const app = args ? normalizeApp(args.app) : null;
  if (!args || !Object.hasOwn(args, "build") || args.build === undefined) {
    return { kind: "run", request, app, id };
  }
  if (ctx.guest) return { kind: "respond", response: jsonRpcError(id, -32000, "guest_build_forbidden", 403) };
  if (app === undefined || typeof args.build !== "string" || !BUILD_HANDLE_RE.test(args.build)) {
    return { kind: "respond", response: jsonRpcError(id, -32602, "invalid_build_handle", 400) };
  }
  if (!ctx.bucket) return { kind: "respond", response: jsonRpcError(id, -32000, "build_store_unavailable", 503) };
  let object: { text(): Promise<string> } | null;
  try {
    object = await ctx.bucket.get(`${BUILD_HANDLE_PREFIX}${args.build}`);
  } catch {
    return { kind: "respond", response: jsonRpcError(id, -32000, "build_store_unavailable", 503) };
  }
  if (!object) return { kind: "respond", response: jsonRpcError(id, -32602, "invalid_build_handle", 400) };
  let stored: unknown;
  try {
    stored = JSON.parse(await object.text());
  } catch {
    return { kind: "respond", response: jsonRpcError(id, -32602, "invalid_build_handle", 400) };
  }
  if (
    !isRecord(stored) ||
    stored.version !== 1 ||
    stored.handle !== args.build ||
    stored.accountId !== ctx.accountId ||
    stored.resource !== ctx.resource ||
    stored.app !== app ||
    typeof stored.expiresAt !== "number" ||
    !Number.isInteger(stored.expiresAt) ||
    stored.artifact === undefined ||
    stored.artifact === null
  ) {
    return { kind: "respond", response: jsonRpcError(id, -32602, "invalid_build_handle", 400) };
  }
  if (Math.floor(ctx.now() / 1000) >= stored.expiresAt) {
    return { kind: "respond", response: jsonRpcError(id, -32602, "expired_build_handle", 400) };
  }
  const nextBody = {
    ...parsed,
    params: { ...params, arguments: { ...args, build: stored.artifact } },
  };
  return {
    kind: "run",
    request: new Request(request.url, {
      method: request.method,
      headers: request.headers,
      body: JSON.stringify(nextBody),
    }),
    app,
    id,
  };
}

/**
 * Guard canonical MCP responses at the exact `result._meta["aomi/internal-build"]` wire slot.
 * Exchanges the private slot into an opaque R2-backed handle ONLY on HTTP 200 verified non-guest
 * OAuth `aomi_run` responses with a valid projection; fails closed on any reserved-slot leakage,
 * malformed successful `aomi_run`, owner/app mismatch, or store error.
 */
export async function finalizeCanonicalMcpResponse(
  response: Response,
  ctx: {
    aomiRun: { app: string | null | undefined; id: unknown } | null;
    accountId?: string;
    guest: boolean;
    resource: string;
    bucket?: EdgeObjectStore;
    now: () => number;
  },
): Promise<Response> {
  const parsed = await response.clone().json().catch(() => null);
  const failClosed = (status: number, message: string) => {
    void response.body?.cancel();
    return jsonRpcError(ctx.aomiRun?.id ?? (isRecord(parsed) ? parsed.id : null), -32000, message, status);
  };
  const result = isRecord(parsed) && isRecord(parsed.result) ? parsed.result : null;
  const meta = result && isRecord(result._meta) ? result._meta : null;
  const hasReservedSlot = Boolean(meta && Object.hasOwn(meta, INTERNAL_BUILD_META_KEY));

  if (!hasReservedSlot) {
    if (ctx.aomiRun && response.status === 200 && !isRecord(parsed)) return failClosed(502, "invalid_build_response");
    return response;
  }
  if (response.status !== 200 || !ctx.aomiRun || !ctx.accountId) return failClosed(502, "invalid_build_response");
  if (ctx.guest) return failClosed(403, "guest_build_forbidden");

  const internal = meta![INTERNAL_BUILD_META_KEY];
  const structured = result!.structuredContent;
  const content = result!.content;
  const rawBuildApp = isRecord(internal) ? internal.app : undefined;
  const buildApp =
    rawBuildApp === null || (typeof rawBuildApp === "string" && rawBuildApp.trim())
      ? normalizeApp(rawBuildApp)
      : undefined;
  const singleTextContent =
    Array.isArray(content) &&
    content.length === 1 &&
    isRecord(content[0]) &&
    content[0].type === "text" &&
    typeof content[0].text === "string";

  if (
    !isRecord(internal) ||
    internal.artifact === undefined ||
    internal.artifact === null ||
    buildApp === undefined ||
    ctx.aomiRun.app === undefined ||
    buildApp !== ctx.aomiRun.app ||
    !isRecord(structured) ||
    !singleTextContent
  ) {
    return failClosed(502, "invalid_build_response");
  }
  if (!ctx.bucket) return failClosed(503, "build_store_unavailable");

  const handle = `b_${crypto.randomUUID()}`;
  const expiresAt = Math.floor(ctx.now() / 1000) + BUILD_HANDLE_TTL_SECONDS;
  try {
    await ctx.bucket.put(
      `${BUILD_HANDLE_PREFIX}${handle}`,
      JSON.stringify({
        version: 1,
        handle,
        accountId: ctx.accountId,
        resource: ctx.resource,
        app: buildApp,
        expiresAt,
        artifact: internal.artifact,
      }),
      { httpMetadata: { contentType: "application/json" } },
    );
  } catch {
    return failClosed(502, "build_store_failed");
  }

  const restMeta = { ...meta! };
  delete restMeta[INTERNAL_BUILD_META_KEY];
  const publicStructured = { ...structured, build: { handle, expires_at: expiresAt } };
  const nextResult: Record<string, unknown> = {
    ...result!,
    structuredContent: publicStructured,
    content: [{ type: "text", text: JSON.stringify(publicStructured) }],
  };
  if (Object.keys(restMeta).length > 0) nextResult._meta = restMeta;
  else delete nextResult._meta;

  const headers = new Headers(response.headers);
  headers.delete("content-length");
  headers.set("content-type", "application/json");
  headers.set("cache-control", "no-store");
  void response.body?.cancel();
  return new Response(JSON.stringify({ ...parsed!, result: nextResult }), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
