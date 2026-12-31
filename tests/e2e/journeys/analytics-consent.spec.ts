import { gunzipSync } from "node:zlib";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "../journey-fixture";
import { WidgetPage } from "../pom/widget";

type Capture = {
  event: string;
  properties: Record<string, unknown>;
};

/** Answers PostHog in the page and records what would have been sent. */
async function recordPostHog(page: Page) {
  const requests: string[] = [];
  const events: Capture[] = [];
  const network = { status: 200 };
  await page.route(/posthog\.com/, async (route) => {
    const request = route.request();
    requests.push(request.url());
    const body = request.postDataBuffer();
    if (body) {
      const text = (
        body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : body
      ).toString();
      const parsed = JSON.parse(text) as
        | Capture
        | Capture[]
        | { batch: Capture[] };
      events.push(
        ...(Array.isArray(parsed)
          ? parsed
          : "batch" in parsed
            ? parsed.batch
            : [parsed]),
      );
    }
    await route.fulfill({ status: network.status, json: { status: 1 } });
  });
  // The SDK drops automated browsers, by any of these.
  await page.addInitScript(() => {
    const userAgent = navigator.userAgent.replace("Headless", "");
    for (const [name, value] of Object.entries({
      webdriver: undefined,
      userAgentData: undefined,
      userAgent,
    }))
      Object.defineProperty(navigator, name, { get: () => value });
  });
  return {
    network,
    requests,
    events,
    named: (event: string) => events.filter((entry) => entry.event === event),
  };
}

/** Whether this browser tells the server that analytics is accepted. */
const serverConsent = async (page: Page) =>
  (await page.context().cookies()).some(
    ({ name, value }) =>
      name.endsWith("aomi-analytics-consent") && value === "accepted",
  );

/** A visitor with no session, as an ad click arrives. */
async function visit(page: Page, search: string) {
  await page.context().clearCookies({ name: /^(?!aomi-seen)/ });
  await page.goto(`/${search}`);
  const widget = new WidgetPage(page);
  await widget.ready();
  return widget;
}

test("the cookie banner covers neither the sidebar nor Send", async ({
  page,
  agent: _agent,
}) => {
  const widget = await visit(page, "");
  const accept = page.getByRole("button", { name: "Accept", exact: true });
  await expect(accept).toBeVisible();
  const height = page.viewportSize()!.height;
  const bottom = async (locator: Locator) => {
    const box = (await locator.boundingBox())!;
    return box.y + box.height;
  };
  expect(await bottom(widget.frame)).toBeCloseTo(height, 0);
  expect(await bottom(accept)).toBeLessThanOrEqual(height);
  expect(await bottom(widget.send)).toBeLessThanOrEqual(
    (await accept.boundingBox())!.y,
  );
});

test("onboarding asks in the copyright line's place and moves nothing", async ({
  page,
  isMobile,
}) => {
  await page.goto("/start?show=1");
  const widget = new WidgetPage(page);
  await widget.ready();
  const decline = page.getByRole("button", { name: "Decline", exact: true });
  const rights = page.getByText("All rights reserved.");
  await expect(decline).toHaveCount(1);
  await expect(rights).toHaveCount(0);
  const send = (await widget.send.boundingBox())!;
  const line = (await decline.boundingBox())!;
  expect(line.height).toBeGreaterThanOrEqual(24);
  expect(line.y).toBeGreaterThanOrEqual(send.y + send.height);
  await decline.click();
  await expect(rights).toBeVisible();
  // On a phone the line wraps.
  if (!isMobile) expect(await widget.send.boundingBox()).toEqual(send);
});

test("a page outside the frame shows one cookie banner", async ({ page }) => {
  await page.goto("/privacy");
  await expect(
    page.getByRole("button", { name: "Accept", exact: true }),
  ).toHaveCount(1);
});

const AD =
  "?utm_source=google&utm_medium=cpc&utm_campaign=journey&gclid=fake-click&wallet=0xfake";

for (const order of ["before", "after"] as const) {
  test(`a tagged guest who accepts ${order} the first turn is linked to the campaign once`, async ({
    page,
    agent: _agent,
  }) => {
    const posthog = await recordPostHog(page);
    const widget = await visit(page, AD);
    const accept = page.getByRole("button", { name: "Accept", exact: true });
    await expect(accept).toBeVisible();
    expect(posthog.requests).toEqual([]);

    if (order === "before") await accept.click();
    await widget.sendAndSettle("what is a stablecoin");
    if (order === "after") {
      expect(posthog.requests).toEqual([]);
      await accept.click();
    }

    await expect.poll(() => posthog.named("guest_linked").length).toBe(1);
    const account = await page.evaluate(async () =>
      (await fetch("/v1/account")).json(),
    );
    const [linked] = posthog.named("guest_linked");
    expect(linked!.properties).toMatchObject({
      guest_id: account.session.accountId,
      first_utm_source: "google",
      first_utm_campaign: "journey",
      app: "portal",
      $geoip_disable: true,
    });

    await page.reload();
    await widget.ready();
    await expect
      .poll(() => posthog.named("$pageview").length)
      .toBeGreaterThan(1);
    expect(posthog.named("guest_linked")).toHaveLength(1);
    const sent = JSON.stringify(posthog.events);
    for (const secret of ["stablecoin", "fake-click", "0xfake"])
      expect(sent).not.toContain(secret);
  });
}

test("a visitor who declines is never tracked, through a turn and a reload", async ({
  page,
  agent: _agent,
}) => {
  const posthog = await recordPostHog(page);
  const widget = await visit(page, AD);
  await page.getByRole("button", { name: "Decline", exact: true }).click();
  await widget.sendAndSettle("declined turn");
  await page.reload();
  await widget.ready();
  await widget.sendAndSettle("declined again");
  expect(posthog.requests).toEqual([]);
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.includes("ph_")),
    ),
  ).toEqual([]);

  // The same browser does send once it accepts: the silence was the refusal.
  await page.evaluate(() => localStorage.removeItem("aomi-cookie-consent"));
  await page.reload();
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await expect.poll(() => posthog.named("$pageview").length).toBe(1);
});

test("a decline in another tab silences this one at once, and one browser never speaks for another", async ({
  page,
  browser,
  baseURL,
  agent: _agent,
}) => {
  const posthog = await recordPostHog(page);
  const widget = await visit(page, AD);
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await widget.sendAndSettle("accepted turn");
  await expect.poll(() => posthog.named("guest_linked").length).toBe(1);

  // A second device has its own, still unanswered, choice.
  const device = await browser.newContext({ baseURL });
  const other = await device.newPage();
  const elsewhere = await recordPostHog(other);
  await other.goto(`/${AD}`);
  await expect(
    other.getByRole("button", { name: "Accept", exact: true }),
  ).toBeVisible();
  expect(elsewhere.requests).toEqual([]);
  await device.close();

  const tab = await page.context().newPage();
  await recordPostHog(tab);
  await tab.goto("/privacy");
  // The banner is gone once answered; this is the write its Decline makes.
  expect(await serverConsent(page)).toBe(true);
  await tab.evaluate(() =>
    localStorage.setItem("aomi-cookie-consent", "declined"),
  );
  await expect.poll(() => serverConsent(page)).toBe(false);
  const sent = posthog.requests.length;
  await page.evaluate(() => history.pushState(null, "", "/?declined=1"));
  await widget.sendAndSettle("declined turn");
  await page.reload();
  await widget.ready();
  expect(posthog.requests).toHaveLength(sent);
  expect(
    await page.evaluate(() =>
      Object.keys(localStorage).filter((key) => key.includes("ph_")),
    ),
  ).toEqual([]);

  // A re-accept's own writes, in order: this tab may hear of the removal after
  // the cookie is set, and must still leave the newest choice in place.
  await tab.evaluate(() => {
    document.cookie = "aomi-analytics-consent=accepted; Path=/";
    localStorage.removeItem("aomi-cookie-consent");
    localStorage.setItem("aomi-cookie-consent", "accepted");
  });
  await expect.poll(() => posthog.requests.length).toBeGreaterThan(sent);
  expect(await serverConsent(page)).toBe(true);
});

test("a decline and quick re-accept in another tab still end this one, with its failed event", async ({
  page,
  agent: _agent,
}) => {
  const posthog = await recordPostHog(page);
  await visit(page, AD);
  await page.getByRole("button", { name: "Accept", exact: true }).click();
  await expect.poll(() => posthog.named("$pageview").length).toBe(1);

  // Opened from this tab, it shares its process, where storage is ahead of the
  // events that report it. It sends nothing itself: robots.txt has no script.
  const opened = page.context().waitForEvent("page");
  await page.evaluate(() => void window.open("/robots.txt"));
  const tab = await opened;
  await tab.waitForLoadState();

  posthog.network.status = 503;
  const failed = page.waitForResponse(/posthog\.com/);
  await page.evaluate(() => history.pushState(null, "", "/?failed=1"));
  await page.evaluate(() => history.pushState(null, "", "/settings"));
  await failed;
  const heard = page.evaluate(
    () =>
      new Promise<unknown[]>((done) => {
        const values: unknown[] = [];
        addEventListener("storage", (event) => {
          if (event.key !== "aomi-cookie-consent") return;
          values.push(event.newValue, localStorage.getItem(event.key));
          if (event.newValue === "accepted") done(values);
        });
      }),
  );
  await tab.evaluate(() => {
    localStorage.setItem("aomi-cookie-consent", "declined");
    localStorage.setItem("aomi-cookie-consent", "accepted");
  });
  // This tab hears of the decline when storage already says accepted.
  expect(await heard).toEqual(["declined", "accepted", "accepted", "accepted"]);
  posthog.network.status = 200;
  const sent = posthog.requests.length;
  await page.evaluate(() => history.pushState(null, "", "/after"));
  // Longer than the SDK's first retries of the failed event.
  await page.waitForTimeout(12_000);
  expect(posthog.requests).toHaveLength(sent);
  expect(await serverConsent(page)).toBe(true);
});
