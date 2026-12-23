import { gunzipSync } from "node:zlib";
import type { Page } from "@playwright/test";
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
    await route.fulfill({ status: 200, json: { status: 1 } });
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
    requests,
    events,
    named: (event: string) => events.filter((entry) => entry.event === event),
  };
}

/** A visitor with no session, as an ad click arrives. */
async function visit(page: Page, search: string) {
  await page.context().clearCookies();
  await page.goto(`/${search}`);
  const widget = new WidgetPage(page);
  await widget.ready();
  return widget;
}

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
  await tab.evaluate(() =>
    localStorage.setItem("aomi-cookie-consent", "declined"),
  );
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
});
