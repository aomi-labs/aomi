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

/**
 * Set while the choice is `accepted`, absent otherwise. Edge reads it
 * (`analyticsAccepted` in apps/edge/src/kernel/posthog.ts) so that server
 * events follow the same choice; localStorage never reaches a server. On HTTPS
 * its name is prefixed `__Host-`: a browser then takes it from this host only,
 * so no sibling subdomain can accept on the visitor's behalf.
 */
const CONSENT_COOKIE = "aomi-analytics-consent";

export type ConsentStatus = "pending" | "accepted" | "declined";

// The latest choice when storage refused to keep it; it then holds this page.
let unsaved: ConsentStatus | null = null;

/** What storage holds right now, the same for every tab. */
function storedConsent(): string | null {
  try {
    return localStorage.getItem(CONSENT_KEY);
  } catch {
    // Storage can be unavailable (private mode, disabled storage).
    return null;
  }
}

/** The choice right now, including one another tab just made. */
function readConsent(): ConsentStatus {
  const stored = storedConsent();
  // A stored decline always wins: another tab may have made it since.
  if (stored === "declined") return stored;
  if (stored === "accepted") return unsaved ?? stored;
  return unsaved ?? "pending";
}

function tellServer(value: string | null) {
  const accepted = value === "accepted";
  const https = window.location.protocol === "https:";
  const name = https ? `__Host-${CONSENT_COOKIE}` : CONSENT_COOKIE;
  document.cookie = `${name}=${accepted ? "accepted" : ""}; Path=/; Max-Age=${accepted ? 180 * 24 * 60 * 60 : 0}; SameSite=Lax${https ? "; Secure" : ""}`;
}

function writeConsent(value: ConsentStatus) {
  tellServer(value);
  try {
    // First, so that a refused write leaves no earlier accept behind.
    localStorage.removeItem(CONSENT_KEY);
    localStorage.setItem(CONSENT_KEY, value);
    unsaved = null;
  } catch {
    unsaved = value;
  }
  // Not in an effect: nothing the page does next may still be reported.
  if (value !== "accepted") stopPostHog();
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

/** The visitor's cookie choice on this site, shared by every tab. */
export function useCookieConsent() {
  const [consent, setConsent] = useState<ConsentStatus>("pending");
  const [isLoaded, setIsLoaded] = useState(false);

  useEffect(() => {
    const stored = readConsent();
    // Also renews the cookie, and sets it for a choice older than the cookie.
    tellServer(stored);
    setConsent(stored);
    setIsLoaded(true);
    const sync = () => setConsent(readConsent());
    // What the event reports, not what storage holds by now: another tab may
    // have accepted again since. A null key means that all of it was cleared.
    const onStorage = (event: StorageEvent) => {
      if (event.key !== CONSENT_KEY && event.key !== null) return;
      if (event.newValue !== "accepted") stopPostHog();
      // Every tab shares the cookie, so it follows what storage holds by now,
      // never this page's unsaved choice or an event a newer accept outran.
      tellServer(storedConsent());
      sync();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(CONSENT_EVENT, sync);
    return () => {
      window.removeEventListener("storage", onStorage);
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
// What no campaign name holds: an email address, a URL or a wallet address.
const PRIVATE = /@|:\/\/|0x[0-9a-f]{40}/i;
// Our own sites, whose paths can name a chat, a transaction or a review link.
const OWNED = /(?:^|\.)aomi\.(?:chat|dev|build)$/;

/** A URL with its fragment and every query parameter but the campaign removed. */
export function analyticsUrl(value: string): string {
  try {
    const url = new URL(value);
    const kept = new URLSearchParams();
    for (const [key, entry] of url.searchParams)
      if (CAMPAIGN.test(key) && !PRIVATE.test(entry))
        kept.append(key, entry.slice(0, CAMPAIGN_LENGTH));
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
    if (
      CAMPAIGN.test(key) &&
      value &&
      !PRIVATE.test(value) &&
      !(key in campaign)
    )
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

/**
 * The origin alone when `value`, a URL or a path on this site, names a page
 * this site never captures or any page of another Aomi site, whose exclusions
 * this one does not know; otherwise null.
 */
function withheldPage(value: string, excluded: Excluded): string | null {
  try {
    const url = new URL(value, window.location.origin);
    const withheld =
      url.origin === window.location.origin
        ? excluded(url as unknown as Location)
        : OWNED.test(url.hostname);
    return withheld ? `${url.origin}/` : null;
  } catch {
    return null;
  }
}

type UrlProperties = Record<string, unknown> | undefined;

// Do not inherit SDK defaults, previously persisted properties or caller-supplied
// location fields. The only location on an event is the Edge country added below.
const LOCATION_PROPERTY =
  /(?:^|_)(?:geoip|geo|geolocation|ip|country|region|city|latitude|longitude|lat|lon|lng|postal|postcode|timezone|time_zone|location|coordinates|continent|metro|asn)(?:_|$)/i;

function cleanProperties(properties: UrlProperties, excluded: Excluded) {
  if (!properties) return;
  for (const key of Object.keys(properties)) {
    const normalized = key
      .replace(/^\$/, "")
      .replace(/([a-z])([A-Z])/g, "$1_$2");
    if (LOCATION_PROPERTY.test(normalized)) {
      delete properties[key];
      continue;
    }
    const value = properties[key];
    if (typeof value !== "string") continue;
    // An earlier page can be an excluded one: its path is the capability.
    if (URL_PROPERTY.test(key) && value.startsWith("http"))
      properties[key] = withheldPage(value, excluded) ?? analyticsUrl(value);
    else if (PATH_PROPERTY.test(key) && withheldPage(value, excluded))
      properties[key] = "/";
    else if (CAMPAIGN_PROPERTY.test(key)) {
      if (PRIVATE.test(value)) delete properties[key];
      else properties[key] = value.slice(0, CAMPAIGN_LENGTH);
    }
    // Person properties hold only attribution (utm, referrer, url), never
    // anything a page put there.
  }
}

/**
 * PostHog's `before_send`: drop the event on an excluded page, otherwise
 * strip inherited location fields; reduce every URL to origin, path and campaign parameters, and to the
 * origin alone where it names an excluded page.
 */
export function sanitizeCapture(
  capture: CaptureResult | null,
  excluded: Excluded,
): CaptureResult | null {
  if (!capture) return null;
  if (excluded(window.location)) return null;
  cleanProperties(capture.properties, excluded);
  cleanProperties(capture.$set as UrlProperties, excluded);
  cleanProperties(capture.$set_once as UrlProperties, excluded);
  for (const nested of ["$set", "$set_once"] as const) {
    const inner = capture.properties?.[nested];
    if (inner && typeof inner === "object")
      cleanProperties(inner as Record<string, unknown>, excluded);
  }
  return capture;
}

let client: Promise<PostHog> | null = null;
let running: PostHog | null = null;
// Counts the choices that ended an accept; a start from before one is stale.
let withdrawals = 0;
// A decline ends this page's client for good. The SDK runs one per page and
// keeps what it failed to send for a retry, so starting it again could send
// what the decline stopped. Accepting again counts from the next page load.
let ended = false;

/** Stops the client at once and removes everything PostHog stored here. */
function stopPostHog() {
  withdrawals += 1;
  client = null;
  if (running) {
    running.set_config({ disable_persistence: true });
    // opt_out_capturing() would stop new events only. The SDK checks this flag
    // again when it sends, so it also drops the retries it holds.
    running.__loaded = false;
    running = null;
    ended = true;
  }
  clearPostHogStorage();
}

/** Edge's answer to a page that accepted analytics (apps/edge/src/kernel/country.ts). */
const COUNTRY_PATH = "/api/analytics/country";
const COUNTRY_TIMEOUT_MS = 750;

/**
 * The visitor's country as Cloudflare derived it, from this site's own Edge,
 * or null when it is unknown, refused or slow. Never stored; it rides only on
 * the events this page sends. Never throws and never waits past the timeout.
 */
async function fetchCountry(): Promise<string | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, COUNTRY_TIMEOUT_MS);
  });
  const read = (async () => {
    const response = await fetch(COUNTRY_PATH, {
      credentials: "same-origin",
      mode: "same-origin",
      cache: "no-store",
      redirect: "error",
      // The page's URL can name a chat or carry a code; Edge needs none of it.
      referrerPolicy: "no-referrer",
      signal: controller.signal,
    });
    if (response.status !== 200) return null;
    const code = ((await response.json()) as { country_code?: unknown } | null)
      ?.country_code;
    return typeof code === "string" &&
      /^[A-Z]{2}$/.test(code) &&
      code !== "XX" &&
      code !== "T1"
      ? code
      : null;
  })().catch(() => null);
  try {
    return await Promise.race([read, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Who Portal says is signed in: a canonical account, or a guest. */
export type AnalyticsAccount = { kind: "user" | "guest"; id: string } | null;

// The identity Portal last asked for, applied once the client has loaded.
// Undefined until Portal has read the account, which is not a sign-out.
let account: AnalyticsAccount | undefined;

function applyIdentity(posthog: PostHog) {
  if (posthog !== running || account === undefined) return;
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
    if (consent === "accepted") {
      if (excluded(window.location)) return;
      if (client || ended) return;
      const start = withdrawals;
      // Also read when each event is sent: another tab's decline is in storage
      // before this tab hears of it.
      const allowed = () =>
        start === withdrawals && readConsent() === "accepted";
      if (!allowed()) return;
      // Load both after consent; the country response is optional and bounded.
      const loading = Promise.all([import("posthog-js"), fetchCountry()]);
      client = loading.then(([{ default: posthog }, country]) => {
        if (!allowed() || excluded(window.location)) throw new Error("analytics not allowed");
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
          // Each event leaves as it is captured, in the same tick, so a
          // decline finds none waiting in a batch.
          request_batching: false,
          disable_compression: true,
          before_send: (capture) => {
            if (!allowed()) return null;
            const clean = sanitizeCapture(capture, excluded);
            // Set here, not registered: a sign-out's reset() drops registered
            // properties. Never geolocated or sent an address, like server events.
            if (clean) {
              Object.assign(clean.properties, { app, $geoip_disable: true, $ip: null });
              if (country) clean.properties.country_code = country;
            }
            return clean;
          },
        });
        running = posthog;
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
          applyIdentity(posthog);
        },
        () => {
          // Blocked or unreachable: analytics stays off and the page is unaffected.
          if (start === withdrawals) client = null;
        },
      );
      return;
    }
    // Another tab's decline, or what an earlier visit stored before one.
    if (consent === "declined") stopPostHog();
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

/** Only fixed funnel events. No prompt, address or message content. */
export function trackOnboarding(
  event:
    | "viewed"
    | "suggestion"
    | "advance"
    | "refresh"
    | "offered"
    | "dismissed"
    | "started"
    | "exhausted"
    | "signed_in"
    | "unavailable"
    | "agent_opened"
    | "agent_app"
    | "agent_route"
    | "agent_action",
  /** Ids from the app's own list, for the agent events. */
  choice?: { agent: string; route: "mcp" | "skill" },
) {
  const active = client;
  if (active && readConsent() === "accepted")
    void active.then(
      (posthog) => {
        if (
          active === client &&
          posthog === running &&
          readConsent() === "accepted" &&
          !posthog.has_opted_out_capturing()
        )
          posthog.capture("onboarding_" + event, choice);
      },
      () => {},
    );
}
