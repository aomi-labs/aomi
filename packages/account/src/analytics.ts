import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Product analytics for account events. The account package decides what
 * happened; the runtime (the edge) decides where it goes. Events are built
 * from allowlisted fields only: the canonical account id as the distinct id,
 * fixed-vocabulary properties, and no email, name, wallet address or free text.
 */

export type AccountAnalyticsEventName =
  | "signed_up"
  | "signed_in"
  | "mcp_connected"
  | "cli_connected"
  | "$create_alias";

export type AccountAnalyticsValue = string | number | boolean;

export type AccountAnalyticsEvent = {
  event: AccountAnalyticsEventName;
  /** The canonical Aomi account id. */
  distinctId: string;
  /**
   * The event's deduplication key. A replay of the same fact yields the same
   * key, so the receiving side keeps one event.
   */
  dedupKey: string;
  /** When the fact happened (not when it was sent), part of the dedup identity. */
  timestamp: Date;
  properties: Record<string, AccountAnalyticsValue>;
};

type Scope = { events: AccountAnalyticsEvent[]; created: Set<string> };

const scope = new AsyncLocalStorage<Scope>();

/**
 * Run `fn` and collect the analytics events it records. Outside such a scope
 * recording is a no-op, so nothing is captured unless the runtime asks.
 */
export async function collectAccountAnalytics<T>(
  fn: () => Promise<T>,
): Promise<{ result: T; events: AccountAnalyticsEvent[] }> {
  const current: Scope = { events: [], created: new Set() };
  const result = await scope.run(current, fn);
  return { result, events: current.events };
}

/** Record one event in the current scope. Never throws. */
export function recordAccountAnalytics(event: AccountAnalyticsEvent): void {
  try {
    scope.getStore()?.events.push(event);
  } catch {
    // Analytics is best-effort and must not alter account behavior.
  }
}

/**
 * Note that this request created `id`: a canonical account, or a Better Auth
 * user (both are UUIDs, so one set holds both).
 */
export function noteCreatedAccount(id: string): void {
  scope.getStore()?.created.add(id);
}

/** Whether this request created `id` (see `noteCreatedAccount`). */
export function createdThisRequest(id: string): boolean {
  return scope.getStore()?.created.has(id) ?? false;
}

const SIGN_IN_METHODS: Record<string, string> = {
  "/siwe/verify": "evm_wallet",
  "/siws/verify": "solana_wallet",
  "/aomi/provider/exchange": "provider",
};

/** The sign-in method for a Better Auth endpoint path, from a fixed set. */
export function signInMethod(path: string | undefined): string {
  if (!path) return "other";
  if (path.startsWith("/callback/")) return "social";
  if (path.startsWith("/device/")) return "device";
  return SIGN_IN_METHODS[path] ?? "other";
}

/**
 * A client identity safe to use as an analytics property: a CIMD client id
 * (an https URL) becomes its host; a registered name becomes a lowercase
 * token of at most 64 characters drawn from `[a-z0-9._/-]`. Free text
 * (spaces, punctuation, anything else) collapses to `-`.
 */
export function analyticsClientName(
  clientId: string | null | undefined,
  registeredName: string | null | undefined,
): string {
  if (clientId?.startsWith("https://")) {
    try {
      return new URL(clientId).hostname.toLowerCase().slice(0, 64);
    } catch {
      // Not a URL after all; fall through to the registered name.
    }
  }
  const token = (registeredName ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9._/-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return token || "unknown";
}
