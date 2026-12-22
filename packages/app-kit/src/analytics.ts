/**
 * Product analytics for the Aomi apps (Landing and Portal): PostHog, loaded
 * only after the visitor accepts cookies, and never on a page whose URL
 * carries a capability or a code. Nothing is loaded, stored or sent before
 * consent; declining afterwards stops capture and clears PostHog's storage.
 *
 * Collection is deliberately small: pageviews with consent-aware UTM
 * attribution (the first-touch campaign survives a late consent), and on
 * Portal the canonical account id after sign-in or the guest id. The
 * pinned posthog-js SDK is a separate chunk, fetched from our own origin only
 * after consent. No
 * autocapture (element text is free text), no session recording, no surveys,
 * no feature flags. Every URL leaves with its fragment removed and only its
 * campaign parameters kept, and never names a page excluded from capture.
 */
import type { CaptureResult, PostHog } from "posthog-js";
import { useCallback, useEffect, useState } from "react";

/** PostHog's US ingestion host; each environment has its own project token. */
const POSTHOG_HOST = "https://us.i.posthog.com";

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

// Anyone can write a link's campaign: only the standard names pass, cut short.
const CAMPAIGN = /^utm_(?:source|medium|campaign|term|content|id)$/;
const CAMPAIGN_LENGTH = 200;

/** A URL with its fragment and every query parameter but the campaign removed. */
export function analyticsUrl(value: string): string {
  try {
    const url = new URL(value);
    const kept = new URLSearchParams();
    for (const [key, entry] of url.searchParams)
      if (CAMPAIGN.test(key)) kept.append(key, entry.slice(0, CAMPAIGN_LENGTH));
    url.search = kept.toString();
    url.hash = "";
    url.username = "";
    url.password = "";
    return url.toString();
  } catch {
    return "";
  }
}

/** A query string's campaign parameters, or null when it has none. */
export function campaignOf(search: string): Record<string, string> | null {
  const campaign: Record<string, string> = {};
  for (const [key, value] of new URLSearchParams(search))
    if (CAMPAIGN.test(key) && value && !(key in campaign))
      campaign[key] = value.slice(0, CAMPAIGN_LENGTH);
  return Object.keys(campaign).length ? campaign : null;
}

// The campaign this page was opened with, held in memory only: nothing is
// stored before consent. PostHog takes it once consent is given, even after an
// in-page navigation dropped it from the URL. The time is when the page
// opened: a visitor may start a task before accepting, and attribution counts
// outcomes from the visit, not from the consent.
const firstTouch =
  typeof window === "undefined" ? null : campaignOf(window.location.search);
const firstTouchAt = new Date().toISOString();

/**
 * Carries the campaign this page was opened with onto links to `hosts` (Landing
 * to Portal: separate sites, so PostHog cannot follow the visitor). Only the
 * `utm_*` parameters travel, in the URL; nothing is stored or sent. A link that
 * already names a campaign keeps its own. Returns the uninstall function.
 */
export function forwardCampaign(hosts: readonly string[]): () => void {
  const campaign = firstTouch;
  if (!campaign) return () => {};
  const onClick = (event: MouseEvent) => {
    const link = (event.target as Element | null)?.closest?.("a[href]");
    if (!(link instanceof HTMLAnchorElement)) return;
    let url: URL;
    try {
      url = new URL(link.href);
    } catch {
      return;
    }
    if (!hosts.includes(url.host)) return;
    if ([...url.searchParams.keys()].some((key) => key.startsWith("utm_")))
      return;
    for (const [key, value] of Object.entries(campaign))
      url.searchParams.set(key, value);
    link.href = url.toString();
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}

// The SDK derives several properties from one URL ($current_url,
// $initial_current_url, $session_entry_url, ...), so match the family by name.
const URL_PROPERTY = /^\$.*(?:url|referrer)$/;
const PATH_PROPERTY = /^\$.*pathname$/;
// `utm_source`, `$initial_utm_source`, `$session_entry_utm_source`, ...
const CAMPAIGN_PROPERTY = /(?:^|_)utm_[a-z]+$/;

type Excluded = (location: Location) => boolean;

/** Whether `value`, a URL or a path on this site, is a page never captured. */
function namesExcluded(value: string, excluded: Excluded): boolean {
  try {
    const url = new URL(value, window.location.origin);
    return (
      url.origin === window.location.origin &&
      excluded(url as unknown as Location)
    );
  } catch {
    return false;
  }
}

type UrlProperties = Record<string, unknown> | undefined;

function cleanUrls(properties: UrlProperties, excluded: Excluded) {
  if (!properties) return;
  for (const key of Object.keys(properties)) {
    const value = properties[key];
    if (typeof value !== "string") continue;
    // An earlier page can be an excluded one: its path is the capability.
    if (URL_PROPERTY.test(key) && value.startsWith("http"))
      properties[key] = namesExcluded(value, excluded)
        ? `${window.location.origin}/`
        : analyticsUrl(value);
    else if (PATH_PROPERTY.test(key) && namesExcluded(value, excluded))
      properties[key] = "/";
    else if (CAMPAIGN_PROPERTY.test(key))
      properties[key] = value.slice(0, CAMPAIGN_LENGTH);
    // Person properties hold only attribution (utm, referrer, url), never
    // anything a page put there.
  }
}

/**
 * PostHog's `before_send`: drop the event on an excluded page, otherwise
 * strip every URL down to origin, path and campaign parameters, and to the
 * origin alone where it names an excluded page.
 */
export function sanitizeCapture(
  capture: CaptureResult | null,
  excluded: Excluded,
): CaptureResult | null {
  if (!capture) return null;
  if (excluded(window.location)) return null;
  cleanUrls(capture.properties, excluded);
  cleanUrls(capture.$set as UrlProperties, excluded);
  cleanUrls(capture.$set_once as UrlProperties, excluded);
  for (const nested of ["$set", "$set_once"] as const) {
    const inner = capture.properties?.[nested];
    if (inner && typeof inner === "object")
      cleanUrls(inner as Record<string, unknown>, excluded);
  }
  return capture;
}

let client: Promise<PostHog> | null = null;
// The latest choice this page acted on; storage may be unavailable.
let accepted = false;
/** Who Portal says is signed in: a canonical account, or a guest. */
export type AnalyticsAccount = { kind: "user" | "guest"; id: string } | null;

// The identity Portal last asked for, applied once the client has loaded.
let account: AnalyticsAccount = null;

function applyIdentity(posthog: PostHog) {
  if (posthog.has_opted_out_capturing()) return;
  if (account?.kind === "user") {
    if (posthog.get_distinct_id() !== account.id) posthog.identify(account.id);
    return;
  }
  if (posthog.get_property("$user_state") === "identified") posthog.reset();
  if (account === null) {
    posthog.unregister("guest_id");
    return;
  }
  // A guest stays anonymous here: identifying it would mark its person
  // identified, and PostHog then refuses the merge into the account it signs
  // in to (Edge's $create_alias). The guest id rides on the browser's events
  // instead, and `guest_linked` joins this browser's campaign to the guest's
  // server-side task events.
  if (posthog.get_property("guest_id") === account.id) return;
  posthog.register({ guest_id: account.id });
  posthog.capture("guest_linked", { guest_id: account.id });
}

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
      const keys = Array.from({ length: store.length }, (_, index) =>
        store.key(index),
      );
      for (const key of keys)
        if (key?.startsWith("ph_") || key?.startsWith("__ph_"))
          store.removeItem(key);
    } catch {
      // Storage unavailable: nothing was stored there either.
    }
  }
  for (const cookie of document.cookie.split(";")) {
    const name = cookie.split("=")[0]!.trim();
    if (name.startsWith("ph_")) document.cookie = `${name}=; Max-Age=0; path=/`;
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
    accepted = consent === "accepted";
    if (consent === "accepted") {
      if (excluded(window.location)) return;
      client ??= import("posthog-js").then(({ default: posthog }) => {
        // A decline while the chunk loaded wins: init would send a pageview.
        if (!accepted) throw new Error("consent withdrawn");
        posthog.init(token, {
          api_host: POSTHOG_HOST,
          // PostHog drops WebDriver events by default. Allow only the
          // tagged staging visit after consent.
          opt_out_useragent_filter:
            window.location.hostname === "staging.aomi.chat" &&
            firstTouch?.utm_source === "aomi-qa" &&
            firstTouch.utm_medium === "qa" &&
            /^aomi-qa-[a-f0-9]{12}$/.test(firstTouch.utm_campaign ?? ""),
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
          before_send: (capture) => {
            const clean = sanitizeCapture(capture, excluded);
            // Set here, not registered: a sign-out's reset() drops registered
            // properties. Never geolocated, like Edge's and Backend's events.
            if (clean)
              Object.assign(clean.properties, { app, $geoip_disable: true });
            return clean;
          },
        });
        // First touch: the campaign the visitor arrived with, kept once.
        if (firstTouch)
          posthog.register_once({
            ...Object.fromEntries(
              Object.entries(firstTouch).map(([key, value]) => [
                `first_${key}`,
                value,
              ]),
            ),
            first_touch_at: firstTouchAt,
          });
        return posthog;
      });
      void client.then(
        (posthog) => {
          // A decline (in this page or an earlier visit) is persisted as an
          // opt-out; accepting again is what lifts it.
          if (posthog.has_opted_out_capturing())
            posthog.opt_in_capturing({ captureEventName: false });
          applyIdentity(posthog);
        },
        () => {
          // Blocked or unreachable: analytics stays off and the page is unaffected.
          client = null;
        },
      );
      return;
    }
    if (consent !== "declined") return;
    // Clear what an earlier visit stored even if PostHog is not loaded now.
    clearPostHogStorage();
    if (client)
      void client.then(
        (posthog) => {
          posthog.reset();
          clearPostHogStorage();
          // Last, so the refusal itself is what stays: capture stops in this page.
          posthog.opt_out_capturing();
        },
        () => {},
      );
  }, [consent, token, app, excluded]);
}

/**
 * Links this browser's anonymous visits to the signed-in account, or names
 * the guest it runs as. Portal is a page we own, so this is the one place
 * identities meet. Applied when analytics runs under consent, including when
 * it starts later. `null` signs out.
 */
export function identifyAccount(next: AnalyticsAccount) {
  account = next;
  if (client) client.then(applyIdentity, () => {});
}
