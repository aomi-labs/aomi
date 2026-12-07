/**
 * Product analytics for the Aomi apps (Landing and Portal): PostHog, loaded
 * only after the visitor accepts cookies, and never on a page whose URL
 * carries a capability or a code. Nothing is loaded, stored or sent before
 * consent; declining afterwards stops capture and clears PostHog's storage.
 *
 * Collection is deliberately small: pageviews with consent-aware UTM
 * attribution, and on Portal the canonical account id after sign-in. No
 * autocapture (element text is free text), no session recording, no surveys,
 * no feature flags. Every URL leaves with its fragment removed and only its
 * `utm_*` query parameters kept.
 */
import { useCallback, useEffect, useState } from "react";

/** PostHog's US ingestion host; each environment has its own project token. */
export const POSTHOG_HOST = "https://us.i.posthog.com";

const CONSENT_KEY = "aomi-cookie-consent";
// The native `storage` event only fires in other tabs; this one keeps every
// hook instance in the current tab in sync.
const CONSENT_EVENT = "aomi-cookie-consent-change";

export type ConsentStatus = "pending" | "accepted" | "declined";

function readConsent(): ConsentStatus {
  try {
    const stored = localStorage.getItem(CONSENT_KEY);
    if (stored === "accepted" || stored === "declined") return stored;
  } catch {
    // Storage can be unavailable (private mode, disabled storage): pending.
  }
  return "pending";
}

function writeConsent(value: ConsentStatus) {
  try {
    localStorage.setItem(CONSENT_KEY, value);
  } catch {
    // Best-effort; in-memory state still drives this session.
  }
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: value }));
}

/** The visitor's cookie choice on this site, shared by every tab. */
export function useCookieConsent() {
  const [consent, setConsent] = useState<ConsentStatus>("pending");
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    setConsent(readConsent());
    setIsLoaded(true);
    const sync = (event: Event) => {
      const detail =
        event instanceof CustomEvent ? (event.detail as unknown) : undefined;
      setConsent(
        detail === "accepted" || detail === "declined" ? detail : readConsent(),
      );
    };
    window.addEventListener("storage", sync);
    window.addEventListener(CONSENT_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(CONSENT_EVENT, sync);
    };
  }, []);

  const acceptCookies = useCallback(() => {
    writeConsent("accepted");
    setConsent("accepted");
  }, []);
  const declineCookies = useCallback(() => {
    writeConsent("declined");
    setConsent("declined");
  }, []);

  return {
    consent,
    isLoaded,
    showBanner: isLoaded && consent === "pending",
    acceptCookies,
    declineCookies,
  };
}

/** A URL with its fragment and every non-`utm_*` query parameter removed. */
export function analyticsUrl(value: string): string {
  try {
    const url = new URL(value);
    const kept = new URLSearchParams();
    for (const [key, entry] of url.searchParams)
      if (key.startsWith("utm_")) kept.append(key, entry);
    url.search = kept.toString();
    url.hash = "";
    url.username = "";
    url.password = "";
    return url.toString();
  } catch {
    return "";
  }
}

const URL_PROPERTIES = new Set([
  "$current_url",
  "$referrer",
  "$initial_current_url",
  "$initial_referrer",
  "$prev_pageview_pathname",
]);

type CaptureLike = {
  event: string;
  properties?: Record<string, unknown>;
  $set?: Record<string, unknown>;
  $set_once?: Record<string, unknown>;
};

function cleanUrls(properties: Record<string, unknown> | undefined) {
  if (!properties) return;
  for (const key of Object.keys(properties)) {
    const value = properties[key];
    if (URL_PROPERTIES.has(key) && typeof value === "string")
      properties[key] = value.startsWith("http") ? analyticsUrl(value) : value;
    // Person properties hold only attribution (utm, referrer, url), never
    // anything a page put there.
  }
}

/**
 * PostHog's `before_send`: drop the event on an excluded page, otherwise
 * strip every URL down to origin, path and `utm_*` parameters.
 */
export function sanitizeCapture<T extends CaptureLike>(
  capture: T | null,
  excluded: (location: Location) => boolean,
): T | null {
  if (!capture) return null;
  if (excluded(window.location)) return null;
  cleanUrls(capture.properties);
  cleanUrls(capture.$set);
  cleanUrls(capture.$set_once);
  for (const nested of ["$set", "$set_once"] as const) {
    const inner = capture.properties?.[nested];
    if (inner && typeof inner === "object")
      cleanUrls(inner as Record<string, unknown>);
  }
  return capture;
}

/** The PostHog browser API this module uses. */
export type PostHogLike = {
  init(token: string, config: Record<string, unknown>): unknown;
  register(properties: Record<string, unknown>): void;
  identify(distinctId: string): void;
  reset(): void;
  opt_out_capturing(): void;
  has_opted_out_capturing(): boolean;
  get_distinct_id(): string;
  get_property(name: string): unknown;
};

/** PostHog's own browser bundle, served by its US asset host. */
export const POSTHOG_SCRIPT = "https://us-assets.i.posthog.com/static/array.js";

/**
 * Loads PostHog's browser bundle the way its snippet does: a stub queues the
 * init call and the bundle replaces `window.posthog` with the client. The
 * script is only requested after consent; no npm dependency ships in the app.
 */
function loadPostHog(token: string, config: Record<string, unknown>): Promise<PostHogLike> {
  return new Promise((resolve, reject) => {
    const host = window as typeof window & { posthog?: unknown };
    const queued: unknown[][] = [[token, config, "posthog"]];
    const stub = Object.assign([] as unknown[], {
      _i: queued,
      __SV: 1,
      init: (...args: unknown[]) => queued.push(args),
    });
    host.posthog = stub;
    const script = document.createElement("script");
    script.async = true;
    script.crossOrigin = "anonymous";
    script.src = POSTHOG_SCRIPT;
    script.onload = () => {
      const posthog = host.posthog as PostHogLike | unknown[];
      if (Array.isArray(posthog)) reject(new Error("posthog_not_initialized"));
      else resolve(posthog);
    };
    script.onerror = () => reject(new Error("posthog_unavailable"));
    document.head.appendChild(script);
  });
}

let client: Promise<PostHogLike> | null = null;

/** Query parameters that can carry a credential or a one-time code. */
const CREDENTIAL_PARAMS = [
  "code",
  "state",
  "token",
  "access_token",
  "id_token",
  "ticket",
  "session",
  "key",
  "signature",
  "secret",
  "password",
  "email",
  "return_to",
  "redirect_uri",
];

/** Removes everything PostHog stored on this site (after a decline). */
function clearPostHogStorage() {
  for (const store of [localStorage, sessionStorage]) {
    try {
      const keys = Array.from({ length: store.length }, (_, index) => store.key(index));
      for (const key of keys)
        if (key?.startsWith("ph_") || key?.startsWith("__ph_")) store.removeItem(key);
    } catch {
      // Storage unavailable: nothing was stored there either.
    }
  }
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0]!.trim();
    if (name.startsWith("ph_"))
      document.cookie = `${name}=; Max-Age=0; path=/`;
  }
}

/**
 * Starts PostHog once consent is accepted, and stops it (clearing its
 * storage) when consent is declined. `token` is the environment's public
 * project token; without it nothing loads. `excluded` names pages that must
 * never be captured.
 */
export function useProductAnalytics(input: {
  token: string | undefined;
  app: "landing" | "portal";
  excluded: (location: Location) => boolean;
}) {
  const { consent } = useCookieConsent();
  const { token, app, excluded } = input;
  useEffect(() => {
    if (!token) return;
    if (consent === "accepted") {
      if (excluded(window.location)) return;
      client ??= loadPostHog(token, {
        api_host: POSTHOG_HOST,
        defaults: "2025-05-24",
        capture_pageview: "history_change",
        capture_pageleave: false,
        autocapture: false,
        capture_dead_clicks: false,
        capture_heatmaps: false,
        capture_exceptions: false,
        capture_performance: false,
        disable_session_recording: true,
        disable_surveys: true,
        advanced_disable_flags: true,
        disable_external_dependency_loading: true,
        person_profiles: "identified_only",
        // No cookie: PostHog's state never rides along on requests to our
        // own servers. It stays in this site's localStorage.
        persistence: "localStorage",
        save_referrer: true,
        // PostHog stores the first URL it sees before before_send runs;
        // mask the parameters that can carry a credential and drop fragments.
        disable_capture_url_hashes: true,
        mask_personal_data_properties: true,
        custom_personal_data_properties: CREDENTIAL_PARAMS,
        before_send: (capture: CaptureLike | null) =>
          sanitizeCapture(capture, excluded),
        loaded: (posthog: PostHogLike) => posthog.register({ app }),
      });
      client.catch(() => {
        // Blocked or unreachable: analytics stays off and the page is unaffected.
        client = null;
      });
      return;
    }
    if (consent !== "declined") return;
    // Clear what an earlier visit stored even if PostHog is not loaded now.
    clearPostHogStorage();
    if (client)
      void client.then((posthog) => {
        posthog.reset();
        clearPostHogStorage();
        // Last, so the refusal itself is what stays: capture stops in this page.
        posthog.opt_out_capturing();
      });
  }, [consent, token, app, excluded]);
}

/**
 * Links this browser's anonymous visits to the signed-in account. Portal is a
 * page we own, so this is the one place identities meet. Does nothing unless
 * analytics already started under consent. `null` signs out.
 */
export function identifyAccount(accountId: string | null) {
  if (!client) return;
  void client.then((posthog) => {
    if (posthog.has_opted_out_capturing()) return;
    if (accountId === null) {
      if (posthog.get_property("$user_state") === "identified") posthog.reset();
      return;
    }
    if (posthog.get_distinct_id() !== accountId) posthog.identify(accountId);
  });
}
