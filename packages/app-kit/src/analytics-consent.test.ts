// @vitest-environment jsdom
// The pinned posthog-js SDK through every change of consent, judged by what
// reaches the network. Each `load` is a page load: a new SDK and module over
// the storage the last page left.
import { createRequire } from "node:module";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { recordPostHog } from "./posthog-recorder";

const KEY = "aomi-cookie-consent";
const require = createRequire(import.meta.url);
let posthog = recordPostHog();

/** Loads the page afresh, as a reload does. */
async function load(path = "/?utm_source=google&utm_campaign=c1") {
  cleanup();
  // The SDK of the page before patched the history object itself.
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
      excluded: () => false,
    });
    return analytics.useCookieConsent();
  });
  return {
    identify: analytics.identifyAccount,
    accept: () => act(() => result.current.acceptCookies()),
    decline: () => act(() => result.current.declineCookies()),
    /** The choice alone, before React renders again. */
    choice: result.current,
  };
}

async function acceptedPage() {
  const page = await load();
  page.accept();
  await vi.waitFor(() => expect(posthog.names()).toEqual(["$pageview"]));
  await settle();
  return page;
}

const visit = (path: string) => window.history.pushState(null, "", path);
// Past the SDK's own start-up timers as well as its import.
const settle = () =>
  act(async () => {
    await vi.dynamicImportSettled();
    await new Promise((done) => setTimeout(done, 30));
  });
const stored = () =>
  [localStorage, sessionStorage].flatMap((store) =>
    Object.keys(store).filter((key) => /^(?:__)?ph_/.test(key)),
  );

/**
 * Another tab's choices: storage changes at once, its events come later, one
 * task each. A null choice is a removal.
 */
function otherTab(...values: ("accepted" | "declined" | null)[]) {
  const events = values.map((newValue) => {
    const oldValue = localStorage.getItem(KEY);
    if (newValue) localStorage.setItem(KEY, newValue);
    else localStorage.removeItem(KEY);
    return new StorageEvent("storage", { key: KEY, oldValue, newValue });
  });
  return () => {
    for (const event of events) act(() => void window.dispatchEvent(event));
  };
}

beforeEach(() => {
  localStorage.clear();
  document.cookie = "aomi-analytics-consent=; Path=/; Max-Age=0";
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

it("sends each event at once, and none after a decline", async () => {
  const page = await acceptedPage();
  visit("/one");
  // The SDK reads the page title a microtask later; no batch delays it more.
  await Promise.resolve();
  expect(posthog.names()).toEqual(["$pageview", "$pageview"]);

  // A navigation in the same tick as the decline, and a sign-in after it.
  act(() => {
    visit("/two");
    page.choice.declineCookies();
    page.identify({ kind: "user", id: "acct_1" });
  });
  visit("/three");
  await settle();
  window.dispatchEvent(new Event("pagehide"));
  expect(posthog.names()).toEqual(["$pageview", "$pageview"]);
  expect(posthog.beacon).not.toHaveBeenCalled();
  expect(stored()).toEqual([]);
});

it.each([
  ["kept", false],
  ["refused by storage", true],
] as const)(
  "withdraws the server's cookie and stops the SDK in one call (%s)",
  async (_, refused) => {
    const page = await acceptedPage();
    expect(document.cookie).toBe("aomi-analytics-consent=accepted");
    const refuse = vi.spyOn(localStorage, "setItem");
    if (refused)
      refuse.mockImplementation(() => {
        throw new Error("quota");
      });
    act(() => {
      page.choice.declineCookies();
      // Before React renders or any task runs.
      expect(document.cookie).toBe("");
      expect(stored()).toEqual([]);
      refuse.mockRestore();
      page.identify({ kind: "user", id: "acct_1" });
      visit("/after");
    });
    await settle();
    expect(posthog.names()).toEqual(["$pageview"]);
    expect(document.cookie).toBe("");
  },
);

it("never retries a failed event after a decline, also once accepted again", async () => {
  const page = await acceptedPage();
  vi.useFakeTimers();
  posthog.network.status = 503;
  visit("/failed");
  // While the visitor accepts, the SDK does retry.
  await vi.advanceTimersByTimeAsync(10_000);
  const tries = posthog.sent.length;
  expect(tries).toBeGreaterThan(2);

  // Both before React renders: the component never sees the decline.
  act(() => {
    page.choice.declineCookies();
    page.choice.acceptCookies();
  });
  posthog.network.status = 200;
  await vi.advanceTimersByTimeAsync(3_600_000);
  window.dispatchEvent(new Event("online"));
  window.dispatchEvent(new Event("pagehide"));
  expect(posthog.sent).toHaveLength(tries);
  expect(posthog.beacon).not.toHaveBeenCalled();
});

it.each([["declined"], [null]] as const)(
  "drops failed events when another tab withdraws (%s) and accepts before this tab hears of it",
  async (withdrawal) => {
    const page = await acceptedPage();
    page.identify({ kind: "user", id: "acct_1" });
    await settle();
    vi.useFakeTimers();
    posthog.network.status = 503;
    visit("/failed");
    await vi.advanceTimersByTimeAsync(0);
    const tries = posthog.sent.length;
    expect(posthog.names().at(-1)).toBe("$pageview");

    const announce = otherTab(withdrawal, "accepted");
    expect(localStorage.getItem(KEY)).toBe("accepted");
    announce();
    posthog.network.status = 200;
    visit("/after");
    page.identify({ kind: "user", id: "acct_2" });
    await vi.advanceTimersByTimeAsync(3_600_000);
    window.dispatchEvent(new Event("online"));
    window.dispatchEvent(new Event("pagehide"));
    expect(posthog.sent).toHaveLength(tries);
    expect(posthog.beacon).not.toHaveBeenCalled();
    expect(stored()).toEqual([]);

    // The accept counts from the next page load, as a new visitor.
    vi.useRealTimers();
    await load();
    await vi.waitFor(() => expect(posthog.names()).toEqual(["$pageview"]));
    expect(posthog.sent[0]!.properties.distinct_id).not.toBe("acct_1");
  },
);

const COOKIE = "aomi-analytics-consent=accepted";

it.each([
  ["declined", KEY, "declined"],
  ["removed", KEY, null],
  ["cleared with all storage", null, null],
] as const)(
  "withdraws the server's cookie when the choice is %s elsewhere",
  async (_, key, newValue) => {
    await acceptedPage();
    expect(document.cookie).toBe(COOKIE);
    // Only storage changes, as when site data is cleared by hand.
    if (newValue) localStorage.setItem(KEY, newValue);
    else localStorage.removeItem(KEY);
    act(() => {
      window.dispatchEvent(new StorageEvent("storage", { key, newValue }));
      // In the event itself, before React renders.
      expect(document.cookie).toBe("");
    });
  },
);

it("keeps the cookie of an accept newer than the decline it hears of", async () => {
  await acceptedPage();
  const announce = otherTab("declined", "accepted");
  const written = vi.spyOn(document, "cookie", "set");
  announce();
  expect(written).toHaveBeenCalled();
  for (const [cookie] of written.mock.calls) expect(cookie).toContain(COOKIE);
  written.mockRestore();
  expect(document.cookie).toBe(COOKIE);
});

it("restores the cookie when storage catches up with the newer accept", async () => {
  await acceptedPage();
  // Another process: each event arrives before the next write shows here.
  otherTab("declined")();
  otherTab(null)();
  document.cookie = `${COOKIE}; Path=/`;
  act(() => {
    window.dispatchEvent(
      new StorageEvent("storage", { key: KEY, newValue: null }),
    );
  });
  expect(document.cookie).toBe("");
  otherTab("accepted")();
  expect(document.cookie).toBe(COOKIE);
});

it("never gives the server a choice only this page holds", async () => {
  const page = await load();
  const refuse = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  page.accept();
  refuse.mockRestore();
  expect(document.cookie).toBe(COOKIE);
  otherTab(null)();
  expect(document.cookie).toBe("");
});

it("keeps running through another tab's unrelated storage", async () => {
  await acceptedPage();
  act(
    () =>
      void window.dispatchEvent(
        new StorageEvent("storage", { key: "theme", newValue: "dark" }),
      ),
  );
  visit("/still-on");
  await settle();
  expect(posthog.names()).toEqual(["$pageview", "$pageview"]);
});

it("does not start when another tab withdraws and accepts while the SDK loads", async () => {
  const page = await load();
  page.accept();
  otherTab("declined", "accepted")();
  await settle();
  expect(posthog.fetch).not.toHaveBeenCalled();
});

it("counts a new visitor from the page load after accepting again", async () => {
  const page = await acceptedPage();
  page.identify({ kind: "user", id: "acct_1" });
  await settle();
  const before = posthog.sent.at(-1)!.properties;
  expect(before).toMatchObject({ distinct_id: "acct_1" });
  page.decline();
  page.accept();
  visit("/same-page");
  await settle();
  expect(posthog.names()).toEqual(["$pageview", "$identify"]);

  await load();
  await vi.waitFor(() => expect(posthog.names()).toEqual(["$pageview"]));
  const again = posthog.sent[0]!.properties;
  expect(again).toMatchObject({ first_utm_campaign: "c1", app: "portal" });
  expect([before.distinct_id, before.$anon_distinct_id]).not.toContain(
    again.distinct_id,
  );
});

it("sends nothing on any page load after a decline", async () => {
  (await acceptedPage()).decline();
  await load();
  visit("/later");
  await settle();
  expect(posthog.fetch).not.toHaveBeenCalled();
  expect(stored()).toEqual([]);
});

it("identifies on sign-in and separates the next visitor on sign-out", async () => {
  const page = await acceptedPage();
  for (const [account, path] of [
    [{ kind: "guest", id: "guest_1" }, "/guest"],
    [{ kind: "user", id: "acct_1" }, "/signed-in"],
    [null, "/signed-out"],
  ] as const) {
    page.identify(account);
    await settle();
    visit(path);
    await settle();
  }
  expect(posthog.names()).toEqual([
    "$pageview",
    "guest_linked",
    "$pageview",
    "$identify",
    "$pageview",
    "$pageview",
  ]);
  const ids = posthog.sent.map((event) => event.properties.distinct_id);
  expect(ids[4]).toBe("acct_1");
  expect(ids.slice(0, 3)).toEqual([ids[0], ids[0], ids[0]]);
  expect([ids[0], "acct_1"]).not.toContain(ids[5]);
});

it.each([
  [{ kind: "guest", id: "guest_1" }, "guest_linked"],
  [{ kind: "user", id: "acct_1" }, "$identify"],
] as const)(
  "keeps the identity of %o over a reload, before the account is read again",
  async (account, linked) => {
    const page = await acceptedPage();
    page.identify(account);
    await settle();
    expect(posthog.names()).toEqual(["$pageview", linked]);
    const { distinct_id } = posthog.sent[1]!.properties;

    const reloaded = await load();
    await settle();
    reloaded.identify(account);
    await settle();
    expect(posthog.names()).toEqual(["$pageview"]);
    expect(posthog.sent[0]!.properties.distinct_id).toBe(distinct_id);
  },
);

it("obeys another tab's decline before this tab hears of it", async () => {
  const page = await acceptedPage();
  const announce = otherTab("declined");
  visit("/not-yet-told");
  page.identify({ kind: "user", id: "acct_1" });
  await settle();
  expect(posthog.names()).toEqual(["$pageview"]);
  announce();
  expect(stored()).toEqual([]);
});

it("starts on another tab's accept", async () => {
  const page = await load();
  page.identify({ kind: "user", id: "acct_1" });
  await settle();
  expect(posthog.fetch).not.toHaveBeenCalled();
  otherTab("accepted")();
  await vi.waitFor(() =>
    expect(posthog.names().sort()).toEqual(["$identify", "$pageview"]),
  );
});

it("honours a decline made while the SDK loads", async () => {
  const page = await load();
  page.accept();
  page.decline();
  await settle();
  expect(posthog.fetch).not.toHaveBeenCalled();
  expect(stored()).toEqual([]);

  // Nothing had started, so this page may still start: once.
  page.accept();
  page.decline();
  page.accept();
  await settle();
  visit("/once");
  await settle();
  expect(posthog.names()).toEqual(["$pageview", "$pageview"]);
});

it("holds a decline that storage refused to keep", async () => {
  const page = await acceptedPage();
  const refuse = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  page.decline();
  refuse.mockRestore();
  visit("/refused");
  await settle();
  expect(posthog.names()).toEqual(["$pageview"]);
  // Nor does the accept it replaced come back with a reload.
  await load();
  await settle();
  expect(posthog.fetch).not.toHaveBeenCalled();
});

it("lets another tab's decline end an accept that storage refused to keep", async () => {
  const page = await load();
  const refuse = vi.spyOn(localStorage, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  page.accept();
  await vi.waitFor(() => expect(posthog.names()).toEqual(["$pageview"]));
  await settle();
  refuse.mockRestore();
  otherTab("declined");
  visit("/after");
  await settle();
  expect(posthog.names()).toEqual(["$pageview"]);
});
