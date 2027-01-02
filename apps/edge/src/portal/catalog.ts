import { sha256Hex } from "../kernel/crypto";
import type { EdgeEnv } from "../env";
import { rankedPool } from "../kernel/pool";
import { proxy, target, type FetchLike } from "../kernel/proxy";

export type PublicCatalogKind = "models" | "packages";
const PATHS: Record<PublicCatalogKind, string> = {
  models: "/api/thread/models",
  packages: "/api/catalog/packages",
};
/** Per origin, body included: a hung one gives way to the next. */
const ORIGIN_TIMEOUT_MS = 10_000;
const PACKAGE_FIELDS = [
  "id",
  "display_name",
  "description",
  "icon_url",
  "chains",
  "tags",
  "tool_count",
  "verified",
];

function row(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function pick(source: Record<string, unknown>, fields: readonly string[]) {
  const projected: Record<
    string,
    string | number | boolean | Array<string | number>
  > = {};
  for (const field of fields) {
    const value = source[field];
    if (
      typeof value === "string" ||
      typeof value === "boolean" ||
      (typeof value === "number" && Number.isFinite(value))
    )
      projected[field] = value;
    else if (Array.isArray(value))
      projected[field] = value.filter(
        (item): item is string | number =>
          typeof item === "string" ||
          (typeof item === "number" && Number.isFinite(item)),
      );
  }
  return projected;
}

/** Explicit projection. No account enablement, arbitrary metadata, secrets or installed state. */
export function projectPublicCatalog(
  kind: PublicCatalogKind,
  value: unknown,
): unknown {
  if (kind === "models")
    return Array.isArray(value)
      ? value.filter((item) => typeof item === "string")
      : [];
  const packages = row(value)?.packages;
  return {
    packages: (Array.isArray(packages) ? packages : []).flatMap((item) => {
      const card = row(item);
      if (!card || typeof card.id !== "string") return [];
      const skills = Array.isArray(card.skills) ? card.skills : [];
      return [
        {
          ...pick(card, PACKAGE_FIELDS),
          skills: skills.flatMap((entry) => {
            const skill = row(entry);
            return skill && typeof skill.id === "string"
              ? [pick(skill, ["id", "description"])]
              : [];
          }),
        },
      ];
    }),
  };
}

export function isPublicCatalogKind(kind: string): kind is PublicCatalogKind {
  return Object.hasOwn(PATHS, kind);
}

/** The public catalog: a projected, cacheable read of the backend's public feeds. */
export async function publicCatalog(
  request: Request,
  kind: PublicCatalogKind,
  origins: readonly string[],
  fetchImpl: FetchLike,
): Promise<Response> {
  // Never copy account, agent key, session, or auth query fields.
  const upstreamHeaders = new Headers({ accept: "application/json" });
  // The backend's thread extractors require a transport id even for reads.
  // A fresh, edge-owned id selects anonymous public state and cannot reuse a
  // caller's account-bound thread. These routes require no bearer assertion.
  if (kind === "models")
    upstreamHeaders.set("x-thread-id", `public-catalog-${crypto.randomUUID()}`);
  let upstream: Response;
  let value: unknown;
  try {
    // A fresh GET, so nothing of the caller's request reaches an origin.
    upstream = await proxy(
      new Request(request.url, { headers: upstreamHeaders }),
      origins.map((origin) => target(origin, PATHS[kind])),
      {
        fetchImpl: (attempt, init) =>
          fetchImpl(attempt, {
            ...init,
            signal: AbortSignal.timeout(ORIGIN_TIMEOUT_MS),
          }),
      },
    );
    if (upstream.ok) value = await upstream.json();
  } catch {
    return Response.json(
      { error: "catalog_unavailable" },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
  if (upstream.status >= 300 && upstream.status < 400)
    return Response.json(
      { error: "catalog_unavailable" },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  if (!upstream.ok)
    return Response.json(
      { error: "catalog_unavailable" },
      { status: upstream.status, headers: { "cache-control": "no-store" } },
    );
  const body = JSON.stringify(projectPublicCatalog(kind, value));
  const etag = `"${await sha256Hex(body)}"`;
  const headers = {
    "content-type": "application/json",
    "cache-control": "public, max-age=0, must-revalidate",
    "cdn-cache-control": "public, max-age=1800, stale-while-revalidate=86400",
    etag,
  };
  if (request.headers.get("if-none-match") === etag)
    return new Response(null, { status: 304, headers });
  return new Response(request.method === "HEAD" ? null : body, {
    status: 200,
    headers,
  });
}

/** `/api/public/catalog/<kind>` on any surface: 404 for an unknown kind or a write. */
export async function servePublicCatalog(
  request: Request,
  kind: string,
  env: EdgeEnv,
  fetchImpl: FetchLike,
): Promise<Response> {
  if (
    !isPublicCatalogKind(kind) ||
    (request.method !== "GET" && request.method !== "HEAD")
  )
    return Response.json({ error: "not_found" }, { status: 404 });
  const origins = rankedPool(request, env);
  return origins.length
    ? publicCatalog(request, kind, origins, fetchImpl)
    : Response.json({ error: "catalog_unavailable" }, { status: 502 });
}

/** The kind a `/api/public/catalog/<kind>` path names. */
export const PUBLIC_CATALOG = /^\/api\/public\/catalog\/([^/]+)$/;
