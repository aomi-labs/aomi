import { sha256Hex } from "../kernel/crypto";
import { admission } from "../kernel/pool";
import type { EdgeEnv } from "../env";
import { proxy, type FetchLike } from "../kernel/proxy";

export type PublicCatalogKind = "models" | "packages";
const PATHS: Record<PublicCatalogKind, string> = {
  models: "/api/thread/models",
  packages: "/api/catalog/packages",
};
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

function unavailable(status: number): Response {
  return Response.json(
    { error: "catalog_unavailable" },
    { status, headers: { "cache-control": "no-store" } },
  );
}

/** Read the public feed through the same safe failover path as other GETs. */
async function publicCatalog(
  request: Request,
  kind: PublicCatalogKind,
  origins: string[],
  fetchImpl: FetchLike,
): Promise<Response> {
  if (!origins.length) return unavailable(503);
  // Never copy account, agent key, session, or auth query fields.
  const upstreamHeaders = new Headers({ accept: "application/json" });
  // The backend's thread extractors require a transport id even for reads.
  // A fresh, edge-owned id selects anonymous public state and cannot reuse a
  // caller's account-bound thread. These routes require no bearer assertion.
  if (kind === "models")
    upstreamHeaders.set("x-thread-id", `public-catalog-${crypto.randomUUID()}`);
  let body: string;
  try {
    const targets = origins.map((origin) => new URL(PATHS[kind], origin));
    const upstream = await proxy(
      new Request(targets[0], { headers: upstreamHeaders }),
      targets,
      { fetchImpl },
    );
    if (!upstream.ok) {
      void upstream.body?.cancel();
      return unavailable(upstream.status < 400 ? 502 : upstream.status);
    }
    body = JSON.stringify(projectPublicCatalog(kind, await upstream.json()));
  } catch {
    return unavailable(502);
  }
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
  return publicCatalog(request, kind, await admission(env), fetchImpl);
}

/** The kind a `/api/public/catalog/<kind>` path names. */
export const PUBLIC_CATALOG = /^\/api\/public\/catalog\/([^/]+)$/;
