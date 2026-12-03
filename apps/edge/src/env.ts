/** The subset of the KV binding the edge uses, so tests need no Workers types. */
export interface EdgeCache {
  get(key: string): Promise<string | null>;
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number },
  ): Promise<void>;
  delete(key: string): Promise<void>;
}

/** The subset of the R2 binding the MCP Build handle exchange uses. */
export interface McpBuildStore {
  get(key: string): Promise<{ json<T = unknown>(): Promise<T> } | null>;
  put(key: string, value: string, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
}

/** The subset of a Durable Object namespace the RC replay store uses. */
export interface ReplayStore {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

export type EdgeTopologyName = import("@aomi-labs/service-identity").Tier;

/**
 * Worker bindings. Per-environment values are `--var`s from scripts/deploy.mjs.
 * The secrets (EDGE_SERVICE_PRIVATE_KEY, BETTER_AUTH_SECRET, BUILD_SESSION_SECRET,
 * BUILD_GITHUB_TOKEN and the provider keys) live in aomi-labs/release's GitHub
 * Environments and are pushed by its deploy pipeline. Nobody sets them by hand.
 * Constants live in code.
 */
export interface EdgeEnv {
  /** Comma-separated backend fleet, in rollout order. */
  BACKEND_ORIGINS?: string;
  /** The API Server origin; only its admitted public routes are exposed. */
  API_SERVER_ORIGIN?: string;
  /** The payment service origin; only exact public routes are exposed. */
  PAYMENT_ORIGIN?: string;
  /** Manager cutover switch: set to move the control-plane routes off the backend pool. */
  MANAGER_ORIGIN?: string;
  CORS_ALLOWED_HOST_PATTERNS?: string;
  /** Exact browser origins allowed to read Task challenges without credentials. */
  TASK_CORS_PUBLIC_ORIGINS?: string;
  /** KV namespace for the Task discovery challenge and other short-lived caches. */
  EDGE_CACHE?: EdgeCache;
  /** Which committed topology the edge mints as; unset is the dev topology. */
  EDGE_TOPOLOGY?: EdgeTopologyName;
  /** PKCS#8 PEM of the `aomi-edge` signing key (secret, pushed by deploy). */
  EDGE_SERVICE_PRIVATE_KEY?: string;

  // Account surface (sign-in, OAuth server, account graph) on the portal hosts.
  /** Hyperdrive in front of the environment's Postgres; one pool per request. */
  HYPERDRIVE?: { connectionString: string };
  /** Better Auth's session and cookie signing secret (single secret or versioned `2:<new>,1:<old>` ring, 32+ chars each). */
  BETTER_AUTH_SECRET?: string;
  /** The public portal origin Better Auth issues for (cookies, OAuth issuer, SIWE domain). */
  BETTER_AUTH_URL?: string;
  /** Sentry project DSN; unset leaves error reporting off. */
  SENTRY_DSN?: string;
  /** This deployment's version, for diagnostics. */
  CF_VERSION_METADATA?: { id: string };
  // RC-only test identity (rc topology; see api/rc-oidc.ts). All three or the path is off.
  /** Durable Object namespace that remembers used OIDC `jti` values (rc only). */
  RC_OIDC_REPLAY?: ReplayStore;
  /** Canonical account id of the one RC test account the OIDC exchange resolves to. */
  RC_OIDC_ACCOUNT_ID?: string;
  /** Exact GitHub Actions `sub` claim accepted, e.g. repo:aomi-labs/release:environment:rc. */
  RC_OIDC_SUBJECT?: string;
  /** Comma-separated accepted `workflow_ref` values. */
  RC_OIDC_WORKFLOWS?: string;

  // Portal surface: the edge is routed on these hosts' /api/* and /v1/* paths.
  /** Comma-separated public portal hosts (for example aomi.chat). */
  AGENT_MCP_HOST?: string;
  PORTAL_HOSTS?: string;
  /**
   * Comma-separated legacy-host=canonical-origin redirects. The canonical
   * origin must be one of PORTAL_HOSTS; paths and queries are preserved.
   */
  PORTAL_HOST_REDIRECTS?: string;
  /** Private page Worker binding; when present, replaces the HTTP page upstream. */
  PORTAL_PAGES?: { fetch(request: Request): Promise<Response> };
  /** HTTP page upstream, used until PORTAL_PAGES is bound. */
  PORTAL_UPSTREAM_ORIGIN?: string;
  /**
   * Extra origins whose cookie reads and writes the portal trusts (its own host
   * is implied). Test-only: the browser journeys trust their embed origin.
   * Deploy never passes it.
   */
  PORTAL_TRUSTED_ORIGINS?: string;

  // Landing surface: the edge is routed on these hosts' /api/* paths.
  /** Comma-separated public Landing hosts (for example aomi.dev). */
  LANDING_HOSTS?: string;
  /** Where the Landing app is reached from the edge. */
  LANDING_UPSTREAM_ORIGIN?: string;

  // Build surface: the edge is routed on these hosts' /api/* and /v1/* paths.
  /** Comma-separated public Build hosts (for example build.aomi.dev). */
  BUILD_RUNNER?: { fetch(request: Request): Promise<Response> };
  BUILD_PAGES?: { fetch(request: Request): Promise<Response> };
  BUILD_HOSTS?: string;
  /**
   * Public OAuth client id of this environment's one-shot GitHub App (Manager's
   * index 2), which Build's GitHub sign-in sends users to. Manager exchanges the
   * code with the same App's secret, so the two must name one App.
   */
  BUILD_GITHUB_CLIENT_ID?: string;
  /** Where the Vercel Build app is reached from the edge (its *.vercel.app alias). */
  BUILD_UPSTREAM_ORIGIN?: string;
  /**
   * HS256 secret of Build's GitHub session cookies (secret, pushed by deploy,
   * at least 16 characters). The Build server reads the same value as its own
   * BUILD_SESSION_SECRET until its last cookie-reading routes move here.
   */
  BUILD_SESSION_SECRET?: string;
  /**
   * Local development only: `<github_user_id>:<login>` of the test builder the
   * Build dev sign-in issues a session for. Deploy never passes it, and any
   * topology other than the dev one ignores it.
   */
  BUILD_DEV_SIGN_IN?: string;
  /** Default deployment platform when a Build request does not name one. */
  BUILD_DEFAULT_PLATFORM?: string;
  /** GitHub token the release-manifest secret gate reads with (secret, pushed by deploy). */
  BUILD_GITHUB_TOKEN?: string;

  // One Aomi MCP: Build handles (see portal/mcp.ts). Both or neither.
  /** Private R2 bucket of MCP Builds (`EDGE_MCP_BUILD_BUCKET`, bound by scripts/deploy.mjs on rc and production). */
  MCP_BUILDS?: McpBuildStore;
  /**
   * HMAC keys of `b_` Build handles (secret, pushed by deploy): one key, or a
   * versioned ring in the `BETTER_AUTH_SECRET` format (`2:<new>,1:<old>`),
   * each key at least 32 characters. The newest signs; every listed key verifies.
   */
  EDGE_BUILD_HANDLE_SECRET?: string;
}
