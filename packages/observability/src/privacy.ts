const STATIC_ROUTE_SEGMENTS = new Set([
  "account",
  "account-bearer",
  "activate",
  "aomi",
  "api",
  "app",
  "apps",
  "auth",
  "bff",
  "bots",
  "build",
  "callback",
  "cancel",
  "chat",
  "chats",
  "cli",
  "confirm",
  "create",
  "deactivate",
  "decision",
  "deployment",
  "deployments",
  "detail",
  "device-auth",
  "download",
  "e2e",
  "exchange",
  "execute",
  "feed",
  "file",
  "github",
  "grant",
  "health",
  "history",
  "identities",
  "integrations",
  "instrumentation",
  "internal",
  "launch",
  "link",
  "link-grant",
  "link-intent",
  "login",
  "logs",
  "mcp",
  "model-keys",
  "models",
  "nonce",
  "oauth",
  "observability",
  "operate",
  "preflight",
  "preview",
  "promote",
  "provider",
  "projects",
  "proxy",
  "records",
  "redeploy",
  "required-secrets",
  "run",
  "runs",
  "sdk-status",
  "sdk-upgrade",
  "sdk-upgrade-status",
  "secrets",
  "sentry-smoke",
  "session",
  "settings",
  "sign-out",
  "signout",
  "siwe",
  "siws",
  "solana",
  "sources",
  "status",
  "supervise",
  "telegram",
  "thread",
  "threads",
  "token",
  "tools",
  "transactions",
  "usage",
  "v1",
  "verify",
  "wallet",
  "wallets",
  "widget",
]);

export function normalizeRequestPath(value: string): string {
  if (typeof value !== "string") return "/:param";
  const path = extractPathname(value);
  const segments = path.split("/").filter(Boolean).map(normalizeRouteSegment);

  return segments.length === 0 ? "/" : `/${segments.join("/")}`;
}

function extractPathname(value: string): string {
  const withoutFragment = value.split("#", 1)[0] ?? "";
  const withoutQuery = withoutFragment.split("?", 1)[0] ?? "";

  try {
    return new URL(value).pathname;
  } catch {
    return withoutQuery.startsWith("/") ? withoutQuery : `/${withoutQuery}`;
  }
}

function normalizeRouteSegment(segment: string): string {
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment).toLowerCase();
  } catch {
    return ":param";
  }

  if (decoded === ":param" || decoded === ":catchall") return decoded;
  if (/^\[\[\.\.\.[a-z0-9_-]+\]\]$/.test(decoded)) return ":catchall";
  if (/^\[\.\.\.[a-z0-9_-]+\]$/.test(decoded)) return ":catchall";
  if (/^\[[a-z0-9_-]+\]$/.test(decoded)) return ":param";
  return STATIC_ROUTE_SEGMENTS.has(decoded) ? decoded : ":param";
}
