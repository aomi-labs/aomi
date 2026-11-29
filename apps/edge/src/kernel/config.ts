import { z } from "zod";

import type { EdgeEnv } from "../env";
import { EdgeError } from "./errors";

/**
 * The Worker's configuration, parsed once per env object. Every optional var
 * may be absent: the Worker must still boot and serve what it can (a missing
 * origin turns its routes into 404s or 502s, never into a crash).
 */
export type Config = {
  /** The backend fleet in BACKEND_ORIGINS order (rendezvous-ranked per request). */
  pool: readonly string[];
  apiServer: string | null;
  payment: string | null;
  /** The manager tunnel; null keeps the control-plane routes on the backend pool. */
  manager: string | null;
  cors: {
    hostPatterns: readonly string[];
    taskPublicOrigins: readonly string[];
  };
  portal: {
    hosts: ReadonlySet<string>;
    redirects: ReadonlyMap<string, string>;
    upstream: string | null;
    trustedOrigins: readonly string[];
  };
  landing: {
    hosts: ReadonlySet<string>;
    upstream: string | null;
  };
  build: {
    hosts: ReadonlySet<string>;
    upstream: string | null;
    /** The environment's one-shot GitHub App client id; sign-in is off without it. */
    githubClientId: string | null;
    /** Fallback when a request does not name a platform. */
    defaultPlatform: string;
  };
};

export function list(value: string | undefined): string[] {
  return [
    ...new Set(
      (value ?? "")
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

function origin(value: string | undefined): string | null {
  return (value ?? "").trim().replace(/\/+$/, "") || null;
}

function hosts(value: string | undefined): Set<string> {
  return new Set(list(value).map((host) => host.toLowerCase()));
}

const DNS_HOST =
  /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;

/**
 * Parse exact legacy portal hosts to canonical HTTPS origins. Restrict the
 * destination to PORTAL_HOSTS so a mistyped setting cannot turn the public
 * edge into an open redirect.
 */
export function portalHostRedirects(
  value: string | undefined,
  portalHosts: ReadonlySet<string>,
): ReadonlyMap<string, string> {
  const redirects = new Map<string, string>();
  for (const entry of (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)) {
    const separator = entry.indexOf("=");
    if (separator <= 0 || separator !== entry.lastIndexOf("="))
      throw new Error(
        "PORTAL_HOST_REDIRECTS entries must be host=https://origin",
      );
    const source = entry.slice(0, separator).trim().toLowerCase();
    if (!DNS_HOST.test(source) || portalHosts.has(source))
      throw new Error(
        `PORTAL_HOST_REDIRECTS source ${source} is not a distinct DNS host`,
      );
    let target: URL;
    try {
      target = new URL(entry.slice(separator + 1).trim());
    } catch {
      throw new Error(
        `PORTAL_HOST_REDIRECTS target for ${source} is not an origin`,
      );
    }
    if (
      target.protocol !== "https:" ||
      target.username ||
      target.password ||
      target.port ||
      target.pathname !== "/" ||
      target.search ||
      target.hash ||
      !portalHosts.has(target.hostname.toLowerCase())
    )
      throw new Error(
        `PORTAL_HOST_REDIRECTS target for ${source} must be one canonical portal origin`,
      );
    if (redirects.has(source))
      throw new Error(`PORTAL_HOST_REDIRECTS repeats ${source}`);
    redirects.set(source, target.origin);
  }
  return redirects;
}

const parsed = new WeakMap<EdgeEnv, Config>();

export function config(env: EdgeEnv): Config {
  const cached = parsed.get(env);
  if (cached) return cached;
  const portalHosts = hosts(env.PORTAL_HOSTS);
  const value: Config = {
    pool: list(env.BACKEND_ORIGINS),
    apiServer: origin(env.API_SERVER_ORIGIN),
    payment: origin(env.PAYMENT_ORIGIN),
    manager: origin(env.MANAGER_ORIGIN),
    cors: {
      hostPatterns: list(env.CORS_ALLOWED_HOST_PATTERNS).map((pattern) =>
        pattern.toLowerCase(),
      ),
      taskPublicOrigins: list(env.TASK_CORS_PUBLIC_ORIGINS),
    },
    portal: {
      hosts: portalHosts,
      redirects: portalHostRedirects(env.PORTAL_HOST_REDIRECTS, portalHosts),
      upstream: origin(env.PORTAL_UPSTREAM_ORIGIN),
      trustedOrigins: list(env.PORTAL_TRUSTED_ORIGINS),
    },
    landing: {
      hosts: hosts(env.LANDING_HOSTS),
      upstream: origin(env.LANDING_UPSTREAM_ORIGIN),
    },
    build: {
      hosts: hosts(env.BUILD_HOSTS),
      upstream: origin(env.BUILD_UPSTREAM_ORIGIN),
      githubClientId: env.BUILD_GITHUB_CLIENT_ID?.trim() || null,
      defaultPlatform: env.BUILD_DEFAULT_PLATFORM?.trim() || "community",
    },
  };
  parsed.set(env, value);
  return value;
}

/** What the account surface needs bound: the database, and Better Auth's issuer and secret. */
const AUTH_BINDINGS = z.object({
  HYPERDRIVE: z.object({ connectionString: z.string().min(1) }),
  BETTER_AUTH_URL: z.url(),
  BETTER_AUTH_SECRET: z.string().min(32),
});

const checked = new WeakSet<EdgeEnv>();

/**
 * Fail closed when the account surface is misconfigured, before Better Auth
 * starts. Local Node suites (NODE_ENV development or test) bring their own
 * database URL and Better Auth's development secret.
 */
export function assertAuthBindings(env: EdgeEnv): void {
  if (checked.has(env)) return;
  const local = ["development", "test"].includes(
    (env as { NODE_ENV?: string }).NODE_ENV ?? "",
  );
  const result = AUTH_BINDINGS.safeParse(env);
  if (!local && !result.success) {
    const missing = result.error.issues
      .map((issue) => issue.path.join("."))
      .join(", ");
    throw new EdgeError(503, "auth_unconfigured", {
      cause: new Error(`invalid bindings: ${missing}`),
    });
  }
  checked.add(env);
}
