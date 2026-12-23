import type { AccountAnalyticsEvent } from "@aomi-labs/account/analytics";
import { cookieWriteAllowed } from "@aomi-labs/account/csrf";

import { readCookie } from "../build/cookies";
import type { FetchLike } from "./proxy";

/** PostHog's US ingestion host; every environment uses its own project token. */
export const POSTHOG_HOST = "https://us.i.posthog.com";

/**
 * Whether one of our own pages sent this request in a browser that accepted
 * analytics (`@aomi-labs/app-kit/analytics` keeps the cookie, host-locked on
 * HTTPS). Any client can write the cookie, so it counts only for a request
 * that arrived on a portal host, stands on cookies alone and passes the CSRF
 * check. A request that brings its own credential is a client's, whatever
 * cookie it adds.
 */
export function analyticsAccepted(
  request: Request,
  trustedOrigins: readonly string[],
): boolean {
  // The headless API host trusts no origin, not even its own.
  if (!trustedOrigins.includes(new URL(request.url).origin)) return false;
  if (request.headers.has("authorization")) return false;
  if (!cookieWriteAllowed(request, trustedOrigins)) return false;
  const https = new URL(request.url).protocol === "https:";
  const name = `${https ? "__Host-" : ""}aomi-analytics-consent`;
  return readCookie(request, name) === "accepted";
}

/**
 * A stable UUID for a deduplication key: the first 16 bytes of its SHA-256,
 * marked as a version 8 (custom) RFC 9562 UUID. PostHog keeps one event per
 * uuid, so replaying the same fact sends the same uuid.
 */
export async function dedupUuid(key: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)),
  ).slice(0, 16);
  digest[6] = (digest[6]! & 0x0f) | 0x80;
  digest[8] = (digest[8]! & 0x3f) | 0x80;
  const hex = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** The PostHog batch body for account events: allowlisted fields, no IP or geo. */
export async function posthogBatch(
  token: string,
  environment: string,
  events: readonly AccountAnalyticsEvent[],
): Promise<unknown> {
  return {
    api_key: token,
    batch: await Promise.all(
      events.map(async (event) => ({
        event: event.event,
        distinct_id: event.distinctId,
        uuid: await dedupUuid(event.dedupKey),
        timestamp: event.timestamp.toISOString(),
        properties: {
          ...event.properties,
          environment,
          $lib: "aomi-edge",
          // The Worker's egress address is not the user's; never geolocate it.
          $geoip_disable: true,
          $ip: null,
        },
      })),
    ),
  };
}

/**
 * Send account events to PostHog. Without a project token nothing is sent.
 * Failures never change a response; each is logged once to Workers Logs,
 * where the reconciliation against account records finds the gap.
 */
export async function sendAccountAnalytics(
  token: string | undefined,
  environment: string,
  events: readonly AccountAnalyticsEvent[],
  fetchImpl: FetchLike,
): Promise<void> {
  if (!token || events.length === 0) return;
  const names = events.map((event) => event.event).join(",");
  try {
    const response = await fetchImpl(
      new Request(`${POSTHOG_HOST}/batch/`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(await posthogBatch(token, environment, events)),
      }),
    );
    if (!response.ok)
      console.warn(`analytics_delivery_failed status=${response.status} events=${names}`);
  } catch (error) {
    console.warn(
      `analytics_delivery_failed error=${error instanceof Error ? error.name : "unknown"} events=${names}`,
    );
  }
}
