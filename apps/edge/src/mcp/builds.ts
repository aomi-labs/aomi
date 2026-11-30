import { createHmac } from "node:crypto";
import type { PortalContext } from "../portal/context";
import { EdgeError } from "../kernel/errors";

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

export function keyedId(ctx: PortalContext, domain: string, value: string): string {
  const key = ctx.env.BETTER_AUTH_SECRET;
  if (!key) throw new EdgeError(503, "mcp_storage_unconfigured");
  return createHmac("sha256", key).update(domain).update("\0").update(value).digest("hex");
}

function storage(ctx: PortalContext) {
  if (!ctx.env.AOMI_MCP_BUILDS) throw new EdgeError(503, "mcp_storage_unconfigured");
  return ctx.env.AOMI_MCP_BUILDS;
}

export async function storeBuild(ctx: PortalContext, owner: string, build: Record<string, unknown>, quote: unknown, family?: unknown) {
  const encoded = JSON.stringify(build);
  const handle = "b_" + keyedId(ctx, "mcp:working-build:v1", JSON.stringify([owner, encoded]));
  const expires = ctx.now() + 86400_000;
  // Replacing the identical immutable bytes starts a fresh R2 working/ lifetime.
  const details = { handle, expires_at: new Date(expires).toISOString(), ...(typeof quote === "string" && { quote_expires_at: quote }) };
  const preview = { build: details, ...(family === "evm" || family === "svm" ? { family } : {}) };
  await storage(ctx).put("working/" + handle, JSON.stringify({ owner, build, expires, preview }));
  return details;
}

export async function lookupBuild(ctx: PortalContext, owner: string, handle: unknown, view: "build" | "preview" = "build") {
  if (typeof handle !== "string" || !/^b_[a-f0-9]{64}$/.test(handle)) throw new EdgeError(400, "invalid_build_handle");
  const row = await storage(ctx).get("working/" + handle);
  if (!row) throw new EdgeError(404, "build_not_found");
  const value: unknown = JSON.parse(await row.text());
  if (!isRecord(value) || value.owner !== owner || typeof value.expires !== "number" || value.expires <= ctx.now() || !isRecord(value.build)) {
    throw new EdgeError(404, "build_not_found");
  }
  return value[view];
}
