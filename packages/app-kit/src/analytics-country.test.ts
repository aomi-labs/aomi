// @vitest-environment jsdom
// The country Edge reads from Cloudflare, on the events the pinned posthog-js
// SDK sends, judged by what reaches the network. Each `load` is a page load.
import { createRequire } from "node:module";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { recordPostHog } from "./posthog-recorder";

const KEY = "aomi-cookie-consent";
const require = createRequire(import.meta.url);
let posthog = recordPostHog();

/** Loads the page afresh, before any choice. */
async function load(
  path = "/",
  excluded: (location: Location) => boolean = () => false,
) {
  cleanup();
  for (const name of ["pushState", "replaceState"])
    delete (window.history as unknown as Record<string, unknown>)[name];
  window.history.replaceState(null, "", path);
  posthog = recordPostHog();
  vi.resetModules();
  vi.doMock("posthog-js", () => {
    delete require.cache[require.resolve("posthog-js")];
    return require("posthog-js");
  });
  const analytics = await import("./analytics");
  const { result } = renderHook(() => {
    analytics.useProductAnalytics({
      token: "phc_test",
      app: "portal",
      excluded,
    });
    return analytics.useCookieConsent();
  });
  return {
    identify: analytics.identifyAccount,
    accept: () => act(() => result.current.acceptCookies()),
    decline: () => act(() => result.current.declineCookies()),
  };
}

const settle = () =>
  act(async () => {
    await vi.dynamicImportSettled();
    await new Promise((done) => setTimeout(done, 30));
  });
const visit = (path: string) => window.history.pushState(null, "", path);
const stored = () =>
  JSON.stringify([
    ...[localStorage, sessionStorage].flatMap((store) => Object.entries(store)),
    document.cookie,
  ]);

/** An Edge answer that arrives when the test says so. */
function later() {
  let answer!: (response: Response) => void;
  const response = new Promise<Response>((resolve) => (answer = resolve));
  return { response, answer };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  document.cookie = "aomi-analytics-consent=; Path=/; Max-Age=0";
});
afterEach(() => cleanup());

it("puts Cloudflare's country on each event and nowhere else", async () => {
  const page = await load();
  posthog.edge.country = () => Response.json({ country_code: "DE" });
  page.accept();
  await vi.waitFor(() => expect(posthog.names()).toEqual(["$pageview"]));
  page.identify({ kind: "guest", id: "guest_1" });
  await settle();
  visit("/next");
  await settle();

  expect(posthog.names()).toEqual(["$pageview", "guest_linked", "$pageview"]);
  // Asked once, same-origin, with the consent cookie and nothing of the page.
  expect(posthog.country).toHaveBeenCalledTimes(1);
  const init = posthog.country.mock.calls[0]![0]!;
  expect(init).toMatchObject({
    credentials: "same-origin",
    mode: "same-origin",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  expect(init.method).toBeUndefined();
  expect(init.headers).toBeUndefined();
  for (const event of posthog.sent) {
    const { country_code, ...rest } = event.properties;
    expect(country_code, event.event).toBe("DE");
    expect(rest, event.event).toMatchObject({
      $geoip_disable: true,
      $ip: null,
    });
    // An event property only: never registered, never on the person.
    expect(JSON.stringify(rest), event.event).not.toMatch(/country/i);
    expect(
      Object.keys(event.properties).filter((key) =>
        /^\$geoip_(?!disable$)|city|region|latitude|longitude|postal/i.test(
          key,
        ),
      ),
      event.event,
    ).toEqual([]);
  }
  expect(stored()).not.toMatch(/country|"DE"/);
});

it.each([
  ["no country", () => new Response(null, { status: 204 })],
  ["Cloudflare's unknown country", () => Response.json({ country_code: "XX" })],
  ["Tor", () => Response.json({ country_code: "T1" })],
  ["a lower-case code", () => Response.json({ country_code: "de" })],
  ["a country name", () => Response.json({ country_code: "Germany" })],
  ["a number", () => Response.json({ country_code: 49 })],
  ["a body that is not JSON", () => new Response("DE")],
  ["an error", () => Response.json({ country_code: "DE" }, { status: 500 })],
  ["a redirect", () => Response.redirect("https://evil.example/", 302)],
  [
    "a network failure",
    () => {
      throw new TypeError("network");
    },
  ],
])("still sends events, without a country, for %s", async (_, answer) => {
  const page = await load();
  posthog.edge.country = answer;
  page.accept();
  await vi.waitFor(() => expect(posthog.names()).toEqual(["$pageview"]));
  visit("/next");
  await settle();
  expect(posthog.names()).toEqual(["$pageview", "$pageview"]);
  for (const event of posthog.sent) {
    expect(event.properties).not.toHaveProperty("country_code");
    expect(event.properties).toMatchObject({ $geoip_disable: true, $ip: null });
  }
});

it("keeps only the code from an answer that says more", async () => {
  const page = await load();
  posthog.edge.country = () =>
    Response.json({ country_code: "DE", city: "Munich", ip: "203.0.113.7" });
  page.accept();
  await vi.waitFor(() => expect(posthog.names()).toEqual(["$pageview"]));
  const payload = JSON.stringify(posthog.sent);
  expect(posthog.sent[0]!.properties.country_code).toBe("DE");
  expect(payload).not.toContain("Munich");
  expect(payload).not.toContain("203.0.113.7");
});

it("waits for Edge no longer than its timeout", async () => {
  const page = await load();
  let aborted = false;
  posthog.edge.country = (init) =>
    new Promise<Response>((_, reject) =>
      init?.signal?.addEventListener("abort", () => {
        aborted = true;
        reject(new DOMException("aborted", "AbortError"));
      }),
    );
  page.accept();
  await vi.waitFor(() => expect(posthog.names()).toEqual(["$pageview"]), {
    timeout: 5_000,
  });
  expect(aborted).toBe(true);
  expect(posthog.sent[0]!.properties).not.toHaveProperty("country_code");
});

it.each([
  ["this page declines", "page"],
  ["another tab declines, before this tab hears of it", "storage"],
] as const)(
  "drops a country that arrives after %s, and sends nothing",
  async (_, where) => {
    const page = await load();
    const edge = later();
    posthog.edge.country = () => edge.response;
    page.accept();
    await vi.waitFor(() => expect(posthog.country).toHaveBeenCalled());
    if (where === "page") page.decline();
    else localStorage.setItem(KEY, "declined");
    edge.answer(Response.json({ country_code: "DE" }));
    await settle();
    visit("/after");
    page.identify({ kind: "user", id: "acct_1" });
    await settle();
    expect(posthog.fetch).not.toHaveBeenCalled();
    expect(stored()).not.toMatch(/country|"DE"|ph_/);
  },
);

it("never asks Edge before consent, after a decline or on an excluded page", async () => {
  const pending = await load();
  await settle();
  pending.decline();
  await settle();
  expect(posthog.country).not.toHaveBeenCalled();

  const excluded = await load("/link/telegram?code=secret", (location) =>
    location.pathname.startsWith("/link/"),
  );
  excluded.accept();
  await settle();
  expect(posthog.country).not.toHaveBeenCalled();
  expect(posthog.fetch).not.toHaveBeenCalled();
});

it.each([null, "DE"])(
  "strips seeded location properties with Edge country %s",
  async (country) => {
    const page = await load();
    posthog.edge.country = () =>
      country
        ? Response.json({ country_code: country })
        : new Response(null, { status: 204 });
    page.accept();
    await vi.waitFor(() => expect(posthog.names()).toEqual(["$pageview"]));
    const { default: sdk } = await import("posthog-js");
    const seeded = {
      country_code: "US",
      $geoip_city_name: "Munich",
      $timezone: "Europe/Berlin",
      $timezone_offset: 60,
      ip: "203.0.113.7",
      regionCode: "BY",
      latitude: 48,
      longitude: 11,
      postalCode: "80331",
    };
    sdk.register(seeded);
    sdk.capture("seeded_location", {
      ...seeded,
      $set: seeded,
      $set_once: seeded,
    });
    await vi.waitFor(() =>
      expect(posthog.names()).toContain("seeded_location"),
    );
    const sent = posthog.sent.find(
      (event) => event.event === "seeded_location",
    )!;
    if (country) expect(sent.properties.country_code).toBe(country);
    else expect(sent.properties).not.toHaveProperty("country_code");
    const serialized = JSON.stringify(sent.properties);
    for (const value of [
      "Munich",
      "Europe/Berlin",
      "203.0.113.7",
      "80331",
      '"regionCode"',
      '"latitude"',
      '"longitude"',
      '"$timezone"',
      '"$timezone_offset"',
    ])
      expect(serialized).not.toContain(value);
    expect(sent.properties).toMatchObject({ $ip: null, $geoip_disable: true });
    expect(JSON.stringify(sent.properties.$set ?? {})).not.toContain(
      "country_code",
    );
    expect(JSON.stringify(sent.properties.$set_once ?? {})).not.toContain(
      "country_code",
    );
  },
);

it("ignores a successful country reply after timeout", async () => {
  const page = await load();
  const edge = later();
  posthog.edge.country = () => edge.response;
  page.accept();
  await vi.waitFor(() => expect(posthog.names()).toEqual(["$pageview"]), {
    timeout: 5000,
  });
  edge.answer(Response.json({ country_code: "DE" }));
  await settle();
  visit("/later");
  await settle();
  expect(posthog.sent).toHaveLength(2);
  for (const event of posthog.sent)
    expect(event.properties).not.toHaveProperty("country_code");
});
