/**
 * The account authorization policy, framework-free so every enforcement point
 * reads one copy: the OAuth resources a portal origin hosts and their scope
 * ceilings, the capabilities each session kind grants, the one `authorize`
 * check, and `ROUTES`, the one table of what each portal-host route needs.
 * Better Auth and the edge build on it; the SDK gets a generated copy
 * (`packages/client/src/generated/route-scopes.ts`).
 */

export const AOMI_CANONICAL_USER_CLAIM =
  "https://aomi.dev/canonical_user_id" as const;
export const AOMI_PRINCIPAL_CLASS_CLAIM =
  "https://aomi.dev/principal_class" as const;
export const AOMI_OAUTH_BASE_PATH = "/api/auth" as const;
export const OFFLINE_ACCESS_SCOPE = "offline_access" as const;

export { MCP_CAP_TOOLS, MCP_TOOL_SCOPES } from "./generated/operations";

/**
 * The scope ladder, lowest rung first: public ⊂ `aomi:read` ⊂ `aomi:act` ⊂
 * `aomi:execute`. A grant holding a rung holds every rung below it.
 */
export const SCOPE_LADDER = ["aomi:read", "aomi:act", "aomi:execute"] as const;
export type Rung = (typeof SCOPE_LADDER)[number];

/** Granted scopes with every lower rung of a held rung added. */
export function withScopeLadder(scopes: readonly string[]): readonly string[] {
  const top = Math.max(...SCOPE_LADDER.map((rung, index) => (scopes.includes(rung) ? index : -1)));
  if (top <= 0) return scopes;
  return [...new Set([...scopes, ...SCOPE_LADDER.slice(0, top)])];
}

/** A grant's spending budget: at most `microusd` of credits per UTC `period`. */
export type GrantBudget = { microusd: number; period: "day" };

/** The access-token claim that carries a Build checkout budget. */
export const AOMI_GRANT_BUDGET_CLAIM = "https://aomi.dev/grant_budget" as const;

/**
 * REST and MCP share $20 per account and OAuth client per UTC day
 * (`aomi:act` or higher), none for a read-only grant.
 */
export function mcpGrantBudget(scopes: readonly string[]): GrantBudget | undefined {
  return withScopeLadder(scopes).includes("aomi:act") ? { microusd: 20_000_000, period: "day" } : undefined;
}
export const ACCOUNT_SCOPES = [
  "account:credits:read",
  "account:credits:fund",
  "account:usage:read",
  "account:transaction-safety:read",
  "account:transaction-safety:write",
  "account:packages:read",
  "account:packages:write",
  "account:credentials:read",
  "account:credentials:write",
  "payments:submit",
] as const;
const REST_SCOPES = [...SCOPE_LADDER, "payments:submit"] as const;
const GUEST_SCOPES = ["aomi:read", "aomi:act", OFFLINE_ACCESS_SCOPE] as const;

export type ResourceKind =
  | "apiRest"
  | "agentRest"
  | "pipelineRest"
  | "mcp"
  | "agentMcp"
  | "accountRest";

export type ResourcePolicy = {
  kind: ResourceKind;
  identifier: string;
  /** The API capabilities this resource exposes, and the ceiling on what an
   * authenticated principal may DO with a grant for it. */
  allowedScopes: readonly string[];
  /**
   * Everything a grant for this resource may CARRY: `allowedScopes` plus
   * `offline_access`. A client builds its authorization request out of what
   * the resource advertises, so advertising only the capabilities got the
   * server asked for exactly those, issued no refresh token, and left every
   * session dead one access-token lifetime later with nothing to refresh.
   * This is the set to advertise, to seed the resource row with, and to
   * narrow a request down to.
   */
  grantableScopes: readonly string[];
  guestScopes: readonly string[];
  dpopBoundAccessTokensRequired: boolean;
};

/** The OAuth resources one portal origin hosts, by identifier. */
export type Resources = {
  portalOrigin: string;
  authorizationServerIssuer: string;
  /** The one Aomi MCP: `https://${mcpHost}/` when configured, else `${portalOrigin}/v1/mcp`. */
  mcp: string;
  agentRest: string;
  pipelineRest: string;
  accountRest: string;
  /** One sign-in for Aomi's own CLI and SDK, accepted on the three REST APIs. */
  apiRest: string;
};

export function resourcesFor(portalOrigin: string, mcpHost?: string): Resources {
  return {
    portalOrigin,
    authorizationServerIssuer: `${portalOrigin}${AOMI_OAUTH_BASE_PATH}`,
    mcp: mcpHost ? `https://${mcpHost}/` : `${portalOrigin}/v1/mcp`,
    agentRest: `${portalOrigin}/v1/agent`,
    pipelineRest: `${portalOrigin}/v1/pipeline`,
    accountRest: `${portalOrigin}/v1/account`,
    apiRest: `${portalOrigin}/v1`,
  };
}

/**
 * The MCP DPoP rollout switch, one committed value for the portal and the edge.
 * Flip it here to require DPoP-bound access tokens on every MCP resource.
 */
export const MCP_DPOP_REQUIRED = false;

export function resourcePolicies(
  resources: Resources,
  dpopRequired: boolean,
): readonly ResourcePolicy[] {
  const base: Omit<ResourcePolicy, "grantableScopes">[] = [
    {
      // One sign-in for Aomi's own CLI and SDK: every REST scope, accepted
      // on /v1/agent, /v1/pipeline and /v1/account (never on an MCP server),
      // and narrowed to the route's own scopes before it reaches the API.
      kind: "apiRest",
      identifier: resources.apiRest,
      allowedScopes: [...new Set([...REST_SCOPES, ...ACCOUNT_SCOPES])],
      guestScopes: GUEST_SCOPES,
      dpopBoundAccessTokensRequired: false,
    },
    {
      kind: "agentRest",
      identifier: resources.agentRest,
      allowedScopes: REST_SCOPES,
      guestScopes: GUEST_SCOPES,
      dpopBoundAccessTokensRequired: false,
    },
    {
      kind: "pipelineRest",
      identifier: resources.pipelineRest,
      allowedScopes: REST_SCOPES,
      guestScopes: GUEST_SCOPES,
      dpopBoundAccessTokensRequired: false,
    },
    {
      kind: "accountRest",
      identifier: resources.accountRest,
      allowedScopes: ACCOUNT_SCOPES,
      guestScopes: [],
      dpopBoundAccessTokensRequired: false,
    },
    {
      kind: "mcp",
      identifier: resources.mcp,
      allowedScopes: SCOPE_LADDER,
      guestScopes: [...SCOPE_LADDER, OFFLINE_ACCESS_SCOPE],
      dpopBoundAccessTokensRequired: dpopRequired,
    },
  ];
  return base.map((policy) => ({
    ...policy,
    grantableScopes: [...policy.allowedScopes, OFFLINE_ACCESS_SCOPE],
  }));
}

/** An agent's name (`<publisher>/<name>`), used in its MCP path. */
const AGENT_NAME = /^[a-z0-9][a-z0-9_-]{0,62}\/[a-z0-9][a-z0-9_-]{0,62}$/;

/** The MCP resource locked to one agent: `<mcpBase>/<publisher>/<name>`. */
export function agentMcpResource(
  resources: Pick<Resources, "mcp">,
  name: string,
): string {
  return `${resources.mcp.replace(/\/$/, "")}/${name}`;
}

/** The agent an agent-locked MCP resource names; undefined for any other resource. */
export function agentMcpName(
  resources: Pick<Resources, "mcp">,
  resource: string,
): string | undefined {
  const prefix = `${resources.mcp.replace(/\/$/, "")}/`;
  if (!resource.startsWith(prefix)) return undefined;
  const name = resource.slice(prefix.length);
  return AGENT_NAME.test(name) ? name : undefined;
}

/** The policy of one resource (fixed, or an agent-locked MCP resource), or null. */
export function resourcePolicy(
  resources: Resources,
  dpopRequired: boolean,
  resource: string,
): ResourcePolicy | null {
  const fixed = resourcePolicies(resources, dpopRequired).find(
    (policy) => policy.identifier === resource,
  );
  if (fixed) return fixed;
  return agentMcpName(resources, resource)
    ? {
        kind: "agentMcp",
        identifier: resource,
        allowedScopes: SCOPE_LADDER,
        grantableScopes: [...SCOPE_LADDER, OFFLINE_ACCESS_SCOPE],
        guestScopes: [...SCOPE_LADDER, OFFLINE_ACCESS_SCOPE],
        dpopBoundAccessTokensRequired: dpopRequired,
      }
    : null;
}

/** Whether a `/v1` (CLI and SDK) token also opens this resource: the three REST APIs, never an MCP server. */
export function acceptsApiToken(policy: Pick<ResourcePolicy, "kind">): boolean {
  return (
    policy.kind === "agentRest" ||
    policy.kind === "pipelineRest" ||
    policy.kind === "accountRest"
  );
}

/** Reduce a guest grant to what the resource lets a guest carry. */
export function guestScopesFor(
  policy: ResourcePolicy,
  requested: readonly string[],
): string[] {
  const ceiling = new Set(policy.guestScopes);
  return requested.filter((scope) => ceiling.has(scope));
}

/** What a caller may do. Granted by the credential, never by the endpoint. */
export type Capability =
  | "chat" // threads, turns, catalogs, simulations
  | "actions" // resolve staged actions and commits
  | "account" // own profile, identities, wallets, provider links, deactivation
  | "portal_session" // signed-in portal cookie session only: agent-wallet writes, platform links, disconnects
  | "owner_session" // the owner's own sign-in, the portal or a CLI session: wallet rule changes
  | "account_read" // credits and usage statement
  | "payments" // top-ups and payment signatures
  | "settings" // package choices, package secrets, BYOK keys
  | "safety_policy" // account and thread transaction safety
  | "backend_bearer"; // a raw 15-minute backend token

const SIGNED_IN: readonly Capability[] = [
  "chat",
  "actions",
  "account",
  "account_read",
  "payments",
  "settings",
  "safety_policy",
  "backend_bearer",
];
const GUEST: readonly Capability[] = [
  "chat",
  "actions",
  "account",
  "backend_bearer",
];
// Any https site may embed the widget, so its sessions never get a raw backend
// token.

/** Session-shaped principals; OAuth grants are the token's own scopes. */
export type SessionKind = "cookie" | "session_bearer" | "widget";

const EMBEDDED: readonly Capability[] = ["backend_bearer"];

const GRANTS: Record<
  SessionKind,
  { user: readonly Capability[]; guest: readonly Capability[] }
> = {
  cookie: {
    user: [...SIGNED_IN, "portal_session", "owner_session"],
    guest: GUEST,
  },
  session_bearer: { user: [...SIGNED_IN, "owner_session"], guest: GUEST },
  widget: {
    user: SIGNED_IN.filter((capability) => !EMBEDDED.includes(capability)),
    guest: GUEST.filter((capability) => !EMBEDDED.includes(capability)),
  },
};

const SCOPE_CAPABILITY: Record<string, Capability> = {
  "aomi:read": "chat",
  "aomi:act": "chat",
  "aomi:execute": "actions",
  "payments:submit": "payments",
  "account:credits:fund": "payments",
  "account:credits:read": "account_read",
  "account:usage:read": "account_read",
  "account:transaction-safety:read": "safety_policy",
  "account:transaction-safety:write": "safety_policy",
  "account:packages:read": "settings",
  "account:packages:write": "settings",
  "account:credentials:read": "settings",
  "account:credentials:write": "settings",
};

export function capabilitiesOf(
  kind: SessionKind,
  guest: boolean,
): readonly Capability[] {
  const grants = GRANTS[kind];
  return guest ? grants.guest : grants.user;
}

/** The caller as the policy sees it. */
export type PolicyPrincipal =
  | { kind: "none" }
  | { kind: "oauth"; scopes: readonly string[] }
  | { kind: SessionKind; guest: boolean };

/** The scopes a principal holds on a protected resource. */
export function scopesOn(
  principal: Exclude<PolicyPrincipal, { kind: "none" }>,
  policy: ResourcePolicy,
): readonly string[] {
  if (principal.kind === "oauth") return withScopeLadder(principal.scopes);
  const granted = capabilitiesOf(principal.kind, principal.guest);
  return policy.allowedScopes.filter((scope) => {
    const capability = SCOPE_CAPABILITY[scope];
    return capability !== undefined && granted.includes(capability);
  });
}

/** What a route needs: a capability, or scopes on a protected resource. */
export type Need =
  | { capability: Capability; anonymous?: true }
  | { resource: string; scopes: readonly string[] };

export type Denial = {
  status: 401 | 403;
  code:
    | "unauthenticated"
    | "invalid_token"
    | "insufficient_scope"
    | "portal_session_required"
    | "owner_session_required";
  requiredScopes?: readonly string[];
};

/**
 * The one permission check: the scopes to mint for a protected resource
 * (empty for a capability route), or why the caller is refused.
 */
export function authorize(
  principal: PolicyPrincipal,
  need: Need,
  policyFor: (resource: string) => ResourcePolicy,
): { scopes: string[] } | { denied: Denial } {
  if (principal.kind === "none") {
    return "capability" in need && need.anonymous
      ? { scopes: [] }
      : { denied: { status: 401, code: "unauthenticated" } };
  }
  if ("capability" in need) {
    if (principal.kind === "oauth")
      return { denied: { status: 401, code: "invalid_token" } };
    return capabilitiesOf(principal.kind, principal.guest).includes(
      need.capability,
    )
      ? { scopes: [] }
      : {
          denied: {
            status: 403,
            code:
              need.capability === "portal_session"
                ? "portal_session_required"
                : need.capability === "owner_session"
                  ? "owner_session_required"
                  : "insufficient_scope",
          },
        };
  }
  const held = scopesOn(principal, policyFor(need.resource));
  if (need.scopes.some((scope) => !held.includes(scope))) {
    return {
      denied: {
        status: 403,
        code: "insufficient_scope",
        requiredScopes: need.scopes,
      },
    };
  }
  return { scopes: [...new Set(need.scopes)] };
}

// ── The route table ──────────────────────────────────────────────────────

export type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
export type ResourceKey =
  | "agentRest"
  | "pipelineRest"
  | "accountRest"
  | "mcp"
  | "agentMcp";

/**
 * What a method needs: scopes (space-separated, all of them) on the row's
 * resource, a capability (optionally allowing anonymous callers), a signed-in portal session, or nothing. A
 * capability may name the scope OAuth callers need instead, on the same row's
 * resource.
 */
export type Requirement =
  | string
  | { capability: Capability; anonymous?: true; oauthScope?: string }
  | typeof PORTAL_SESSION
  | typeof OWNER_SESSION
  | typeof OPERATION_SCOPE
  | "public";

/** MCP: the one scope of the tool the call names (`MCP_TOOL_SCOPES`), none for a public tool. */
export const OPERATION_SCOPE = "operation_scope";

/**
 * Only a signed-in, non-guest portal cookie session: never a widget, a CLI
 * session or an OAuth client. Agent-wallet, ask mode and link writes; the backend
 * checks the same thing on the bearer's `auth_source`.
 */
export const PORTAL_SESSION = "portal_session";

/**
 * The owner's own signed-in session: the portal cookie or a CLI session
 * bearer, never a guest, a widget or an OAuth client. Wallet policy changes;
 * the backend checks the same thing on the bearer's `auth_source`.
 */
export const OWNER_SESSION = "owner_session";

/**
 * How recent a portal sign-in must be to approve a policy change with a click.
 * A wallet signature in the body proves the admin instead.
 */
export const FRESH_LOGIN_SECONDS = 10 * 60;

export type Route = {
  path: RegExp;
  /** Names the route in logs; an account route's handler is found by it. */
  operation: string;
  /**
   * backend: the Rust /api with an account bearer (or none); agent / payment:
   * a bearer scoped to the resource and the receiving service; mcp: OAuth
   * grants only, carrying every rung of the grant; bearer: a raw backend
   * bearer for a browser that calls the Rust backend cross-origin itself;
   * account: served by the edge itself against the account database.
   */
  to: "backend" | "agent" | "payment" | "mcp" | "bearer" | "account";
  methods: Partial<Record<Method, Requirement>>;
  /** The OAuth resource scoped requirements are checked on; it also shapes auth failures. */
  on?: ResourceKey;
  /** A signed payment adds `payments:submit` to the scopes needed. */
  paid?: true;
  /** MCP: the scopes a refused client must re-authorize with. */
  challengeScopes?: readonly string[];
  /** Approving and Pipeline POSTs can lead Aomi to sign: never a guest or an embedded widget. */
  approve?: true;
  /**
   * The session, cookie or bearer, must have signed in within
   * `FRESH_LOGIN_SECONDS`, unless the body carries a wallet `signature`;
   * else 403 `login_stale`.
   */
  freshLogin?: true;
  /** backend: a /v1 name for a backend /api route, `[the /v1 prefix, the backend's]`. */
  rewrite?: readonly [string, string];
};

const chat = { capability: "chat", anonymous: true } as const;
const settings = { capability: "settings" } as const;
const commit = {
  on: "agentRest",
  to: "backend",
  operation: "proxy.request",
} as const;
const signedIn = { capability: "account" } as const;
/** Served by the edge itself: sign-in, the account graph, widget and device login. */
const own = (
  path: RegExp,
  operation: string,
  methods: Route["methods"],
): Route => ({ path, methods, to: "account", operation });
const backend = (path: RegExp, methods: Route["methods"]): Route => ({
  path,
  methods,
  to: "backend",
  operation: "proxy.request",
});
const account = (path: RegExp, methods: Route["methods"]): Route => ({
  path,
  methods,
  to: "agent",
  on: "accountRest",
  operation: "account.request",
});
const payment = (
  path: RegExp,
  methods: Route["methods"],
  paid?: true,
): Route => ({
  path,
  methods,
  to: "payment",
  on: "accountRest",
  operation: "account.payment",
  ...(paid ? { paid } : {}),
});

/** Served by the backend under its /api name. */
const renamed =
  (on: ResourceKey, from: string, to: string) =>
  (path: RegExp, methods: Route["methods"]): Route => ({
    ...backend(path, methods),
    on,
    rewrite: [from, to],
  });
/** The secrets vault: BYOK provider keys and values tools use by handle. */
const keys = renamed("accountRest", "/v1/account/keys", "/api/secrets");
const workflows = renamed(
  "agentRest",
  "/v1/account/workflows",
  "/api/account/workflows",
);
const schedules = renamed(
  "agentRest",
  "/v1/account/schedules",
  "/api/account/scheduled-intents",
);
const notifications = renamed(
  "agentRest",
  "/v1/account/notifications",
  "/api/account/notifications",
);
const alerts = renamed(
  "agentRest",
  "/v1/account/alerts",
  "/api/account/alerts",
);
// The backend sees no OAuth scope on these, so the edge's check is the only one.
const workflowRead = { ...settings, oauthScope: "aomi:read" } as const;
const workflowAct = { ...settings, oauthScope: "aomi:act" } as const;

const ID = "[0-9a-f-]+";
const REF = "[A-Za-z0-9_-]+";
const AGENT = /^\/v1\/agent(\/.*)?$/;
const PIPELINE = /^\/v1\/pipeline(\/.*)?$/;
const FUNDING = "\\/v1\\/account\\/credits\\/funding-events";
/**
 * The account's wallets, its agent wallets (create, rename, pause, archive,
 * withdraw), pause-all, each connection's label and agent wallets, and linking
 * a platform account with a one-time code. Served by the backend under /v1.
 * Reads take the scope api-server asks of OAuth clients; writes are for a
 * portal session only, except wallet policies, which a CLI session also
 * changes, and agent-wallet create and edit and a policy proposal, which an
 * OAuth aomi:act client also makes (the backend lets it only rename and
 * archive).
 */
const wallets = (
  path: RegExp,
  methods: Route["methods"],
  extra: Partial<Route> = {},
): Route => ({
  path,
  methods,
  to: "backend",
  on: "agentRest",
  operation: "account.wallets",
  ...extra,
});

/** A portal session, or an OAuth client holding aomi:act. */
const AGENT_WALLET_WRITE = {
  capability: "portal_session",
  oauthScope: "aomi:act",
} as const;

export const ROUTES: readonly Route[] = [
  {
    path: /^\/v1\/mcp$/,
    operation: "aomi.mcp",
    to: "mcp",
    on: "mcp",
    methods: { POST: OPERATION_SCOPE },
    challengeScopes: [...SCOPE_LADDER, OFFLINE_ACCESS_SCOPE],
  },
  {
    // The unified MCP locked to one agent (`/<publisher>/<name>` on the MCP host,
    // or `/v1/mcp/<publisher>/<name>` without an MCP host).
    path: /^\/v1\/mcp\/[^/]+\/[^/]+$/,
    operation: "agent.mcp",
    to: "mcp",
    on: "agentMcp",
    // Not `paid`: like the root, payments:submit is not grantable on an MCP
    // resource; api-server adds it downstream once it admits the payment.
    methods: { POST: OPERATION_SCOPE },
    challengeScopes: [...SCOPE_LADDER, OFFLINE_ACCESS_SCOPE],
  },
  {
    path: AGENT,
    operation: "agent.request",
    to: "agent",
    on: "agentRest",
    methods: { GET: "aomi:read" },
  },
  {
    path: AGENT,
    operation: "agent.request",
    to: "agent",
    on: "agentRest",
    paid: true,
    methods: {
      POST: "aomi:act",
      PATCH: "aomi:act",
      DELETE: "aomi:act",
    },
  },
  {
    path: PIPELINE,
    operation: "pipeline.request",
    to: "agent",
    on: "pipelineRest",
    paid: true,
    methods: { GET: "aomi:read" },
  },
  // The backend requires execute on every Pipeline POST. Sessions hold it, so
  // `approve` keeps guests and embedded widgets out.
  {
    path: PIPELINE,
    operation: "pipeline.request",
    to: "agent",
    on: "pipelineRest",
    paid: true,
    methods: { POST: "aomi:execute" },
    approve: true,
  },
  payment(/^\/v1\/account\/credits(?:\/(?:methods|ledger))?$/, {
    GET: "account:credits:read",
  }),
  payment(new RegExp(`^${FUNDING}(?:\\/(?:current|[0-9a-f-]{36}))?$`), {
    GET: "account:credits:read",
  }),
  payment(
    new RegExp(`^${FUNDING}(?:\\/[0-9a-f-]{36}\\/cancel)?$`),
    { POST: "account:credits:fund" },
    true,
  ),
  payment(/^\/v1\/account\/statement$/, { GET: "account:usage:read" }),
  account(/^\/v1\/account\/packages$/, { GET: "account:packages:read" }),
  account(/^\/v1\/account\/packages\/activate$/, {
    POST: "account:packages:write",
  }),
  // Removing a package deletes the account's keys for it.
  account(/^\/v1\/account\/packages\/[1-9]\d*$/, {
    DELETE: "account:packages:write account:credentials:write",
  }),
  account(/^\/v1\/account\/packages\/[1-9]\d*\/choice$/, {
    PUT: "account:packages:write",
    DELETE: "account:packages:write",
  }),
  account(/^\/v1\/account\/packages\/[1-9]\d*\/secrets\/[A-Za-z_]\w{0,127}$/, {
    PUT: "account:credentials:write",
    DELETE: "account:credentials:write",
  }),
  account(/^\/v1\/account\/transaction-safety(?:\/threads\/[^/]+)?$/, {
    GET: "account:transaction-safety:read",
    PUT: "account:transaction-safety:write",
  }),
  keys(/^\/v1\/account\/keys$/, {
    GET: "account:credentials:read",
    POST: "account:credentials:write",
    DELETE: "account:credentials:write",
  }),
  keys(/^\/v1\/account\/keys\/[^/]+$/, { DELETE: "account:credentials:write" }),
  workflows(/^\/v1\/account\/workflows$/, {
    GET: workflowRead,
    POST: workflowAct,
  }),
  workflows(
    /^\/v1\/account\/workflows\/(?:balance|runs\/[^/]+(?:\/activity)?)$/,
    { GET: workflowRead },
  ),
  workflows(/^\/v1\/account\/workflows\/[^/]+$/, { DELETE: workflowAct }),
  workflows(
    /^\/v1\/account\/workflows\/(?:runs\/[^/]+\/prepare|[^/]+\/(?:run|schedule))$/,
    { POST: workflowAct },
  ),
  schedules(/^\/v1\/account\/schedules(?:\/[^/]+\/runs)?$/, {
    GET: workflowRead,
  }),
  schedules(/^\/v1\/account\/schedules\/[^/]+$/, {
    GET: workflowRead,
    DELETE: workflowAct,
  }),
  {
    ...backend(/^\/v1\/account\/schedules\/[^/]+\/requests\/[^/]+\/(?:renew|dismiss)$/, {
      POST: workflowAct,
    }),
    on: "agentRest",
  },
  // Reject unbound actions here instead of passing them to the Portal app.
  backend(/^\/v1\/account\/schedules\/[^/]+\/(?:requests\/\/)?(?:renew|dismiss)$/, {}),
  schedules(/^\/v1\/account\/schedules\/[^/]+\/pause$/, {
    POST: workflowAct,
  }),
  notifications(/^\/v1\/account\/notifications$/, {
    GET: PORTAL_SESSION,
    PATCH: PORTAL_SESSION,
  }),
  alerts(/^\/v1\/account\/alerts$/, {
    GET: PORTAL_SESSION,
    PATCH: PORTAL_SESSION,
  }),
  {
    path: /^\/v1\/account\/bearer$/,
    operation: "account.bearer",
    to: "bearer",
    methods: { GET: { capability: "backend_bearer" } },
  },
  // Anything else under these account resources is a 404 in the resource's shape.
  account(/^\/v1\/account\/(packages|transaction-safety)(\/.*)?$/, {}),
  wallets(/^\/v1\/account\/wallets$/, { GET: "aomi:read" }),
  wallets(/^\/v1\/account\/agent-wallets$/, {
    GET: "aomi:read",
    POST: AGENT_WALLET_WRITE,
  }),
  wallets(/^\/v1\/account\/agent-wallets\/[^/]+$/, {
    PATCH: AGENT_WALLET_WRITE,
  }),
  wallets(/^\/v1\/account\/agent-wallets\/[^/]+\/balances$/, {
    GET: "aomi:read",
  }),
  wallets(/^\/v1\/account\/agent-wallets\/[^/]+\/withdraw$/, {
    POST: PORTAL_SESSION,
  }),
  // Wallet policies: anyone with aomi:read sees them, only the owner's own
  // session changes them, and a click-approval needs a recent portal sign-in.
  wallets(
    /^\/v1\/account\/agent-wallets\/[^/]+\/policy$/,
    { GET: "aomi:read", POST: OWNER_SESSION },
    { operation: "account.policy" },
  ),
  // The same policies on chain: the owner's wallet signs, so the chain decides.
  wallets(
    /^\/v1\/account\/agent-wallets\/[^/]+\/policy\/enforcement\/[a-z]+\/(?:prepare|confirm)$/,
    { POST: OWNER_SESSION },
    { operation: "account.policy" },
  ),
  // An agent client asks for a change; the backend files it for the owner.
  wallets(
    /^\/v1\/account\/agent-wallets\/[^/]+\/policy\/propose$/,
    { POST: "aomi:act" },
    { operation: "account.policy" },
  ),
  wallets(
    /^\/v1\/account\/policy\/catalog$/,
    { GET: "aomi:read" },
    { operation: "account.policy" },
  ),
  wallets(
    /^\/v1\/account\/policy-changes\/[^/]+$/,
    { GET: "aomi:read" },
    { operation: "account.policy" },
  ),
  wallets(
    /^\/v1\/account\/policy-changes\/[^/]+\/approve$/,
    { POST: OWNER_SESSION },
    { operation: "account.policy", freshLogin: true },
  ),
  wallets(
    /^\/v1\/account\/policy-changes\/[^/]+\/decline$/,
    { POST: OWNER_SESSION },
    { operation: "account.policy" },
  ),
  wallets(/^\/v1\/account\/pause-all$/, { PUT: PORTAL_SESSION }),
  wallets(/^\/v1\/account\/connection-settings\/[^/]+$/, {
    PUT: PORTAL_SESSION,
  }),
  wallets(/^\/v1\/account\/connections\/[^/]+\/wallets$/, {
    PUT: PORTAL_SESSION,
  }),
  wallets(
    /^\/v1\/account\/link\/[a-z]+\/(?:preview|confirm|cancel)$/,
    { POST: PORTAL_SESSION },
    { operation: "account.link" },
  ),
  // Thread-less commits by ref: the same account authority and backend as
  // /api/commits, with the scopes api-server asks of OAuth clients.
  {
    ...commit,
    path: new RegExp(`^\\/v1\\/commits\\/${REF}$`),
    methods: { GET: "aomi:read" },
  },
  {
    ...commit,
    path: new RegExp(
      `^\\/v1\\/commits\\/${REF}\\/(?:broadcast|attempts|reject|renew|attempts\\/${REF}\\/report)$`,
    ),
    methods: { POST: "aomi:act" },
  },
  // Aomi signs: custody, within the wallet's rules.
  {
    ...commit,
    path: new RegExp(`^\\/v1\\/commits\\/${REF}\\/sign$`),
    methods: { POST: "aomi:execute" },
  },
  // An OAuth client (the CLI, an AI or SDK agent) reaches the backend, which
  // lets it approve only where its ask mode on the wallet asks in that client.
  {
    ...commit,
    path: new RegExp(`^\\/v1\\/commits\\/${REF}\\/approve$`),
    methods: { POST: "aomi:execute" },
    approve: true,
  },
  {
    ...commit,
    path: /^\/api\/commits$/,
    methods: { POST: "aomi:act" },
  },
  {
    ...commit,
    path: new RegExp(`^\\/api\\/commits\\/${ID}$`, "i"),
    methods: { GET: "aomi:read" },
  },
  {
    ...commit,
    path: new RegExp(
      `^\\/api\\/commits\\/${ID}\\/(manual|wallet-attempts|wallet-attempts\\/${ID}\\/report)$`,
      "i",
    ),
    methods: { POST: "aomi:act" },
  },
  // `aomi wallets use`: a CLI or OAuth login switches its own thread's
  // wallet; the backend checks the account owns both.
  {
    ...backend(/^\/api\/thread\/wallet$/, { PUT: "aomi:act" }),
    on: "agentRest",
  },
  // The backend's account record and its routes; the excluded ones moved to
  // /v1/account.
  backend(
    /^\/api\/account(?:\/(?!(?:transaction-safety|workflows|scheduled-intents)(?:\/|$)).*)?$/,
    {
      GET: settings,
      POST: settings,
      PATCH: settings,
      PUT: settings,
      DELETE: settings,
    },
  ),
  backend(/^\/api\/integrations\/github-app\/oauth\/start$/, { GET: chat }),
  backend(/^\/api\/agents\/resolve$/, { GET: "public" }),
  // The composer's "$" token picker.
  backend(/^\/api\/tokens\/search$/, { GET: chat }),
  // Portfolio reads are available to chat. Personal choices require an account.
  // Prices are the token sheet's chart: one asset's USD history.
  {
    ...backend(
      /^\/v1\/(?:portfolio(?:\/(?:position(?:\/details)?|tokens|transactions?))?|prices\/history)$/,
      { GET: { ...chat, oauthScope: "aomi:read" } },
    ),
    on: "agentRest",
  },
  {
    ...backend(/^\/v1\/portfolio\/token-choice$/, {
      POST: { ...signedIn, oauthScope: "aomi:act" },
    }),
    on: "agentRest",
  },
  backend(/^\/api\/thread\/catalog$/, { GET: signedIn }),
  backend(/^\/api\/thread\/models$/, { GET: "public" }),
  {
    ...backend(/^\/api\/thread\/model$/, {
      POST: { ...chat, oauthScope: "aomi:act" },
    }),
    on: "agentRest",
  },
  {
    ...backend(/^\/api\/thread\/sim\/world$/, {
      POST: { capability: "chat", oauthScope: "aomi:act" },
    }),
    on: "agentRest",
  },
  backend(/^\/api\/exec\/simulate$/, { POST: chat }),
  own(/^\/v1\/account$/, "account", {
    GET: { ...signedIn, anonymous: true },
    PATCH: signedIn,
    DELETE: signedIn,
  }),
  own(/^\/v1\/account\/identities\/(?<id>[^/]+)$/, "account.identity", {
    PATCH: signedIn,
    DELETE: signedIn,
  }),
  own(/^\/v1\/account\/connections$/, "account.connections", { GET: signedIn }),
  own(
    /^\/v1\/account\/connections\/oauth\/(?<client_id>[^/]+)$/,
    "account.connection",
    { DELETE: PORTAL_SESSION },
  ),
  own(/^\/v1\/account\/connections\/telegram$/, "account.connection.telegram", {
    DELETE: PORTAL_SESSION,
  }),
  own(/^\/v1\/account\/wallets\/link$/, "wallet.link", {
    GET: signedIn,
    POST: signedIn,
  }),
  own(/^\/v1\/account\/wallets\/(?<id>[^/]+)$/, "account.wallet", {
    PATCH: signedIn,
    DELETE: signedIn,
  }),
  own(/^\/v1\/account\/merge$/, "account.merge", { POST: signedIn }),
  own(/^\/v1\/account\/merge\/switch$/, "account.merge_switch", {
    POST: signedIn,
  }),
  own(/^\/v1\/account\/provider\/exchange$/, "provider.link", {
    POST: signedIn,
  }),
  // One guest sign-in; the two older paths stay for published SDKs (client <= 0.11, widget <= 4).
  own(/^\/api\/auth\/(?:guest|widget\/guest|sign-in\/anonymous)$/, "guest", {
    POST: "public",
  }),
  own(/^\/api\/auth\/widget\/exchange$/, "widget.provider.exchange", {
    POST: "public",
  }),
  own(/^\/api\/auth\/widget\/siwe\/nonce$/, "widget.siwe.nonce", {
    POST: "public",
  }),
  own(/^\/api\/auth\/widget\/siwe\/verify$/, "widget.siwe.verify", {
    POST: "public",
  }),
  own(/^\/api\/auth\/widget\/siws\/nonce$/, "widget.siws.nonce", {
    POST: "public",
  }),
  own(/^\/api\/auth\/widget\/siws\/verify$/, "widget.siws.verify", {
    POST: "public",
  }),
  own(/^\/api\/auth\/widget\/session$/, "widget.session.revoke", {
    DELETE: "public",
  }),
  own(
    /^\/api\/auth\/widget\/oauth-bootstrap$/,
    "widget.oauth_bootstrap.issue",
    { POST: signedIn },
  ),
];
