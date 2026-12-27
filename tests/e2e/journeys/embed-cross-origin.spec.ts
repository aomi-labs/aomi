import { test, expect } from "../journey-fixture";
import type { Request } from "@playwright/test";
import { WidgetPage } from "../pom/widget";

// Auth, account and agent reads; a guest's first load reads `/v1/account`
// and `/v1/agent/sessions`, and its catalog only from the public feed.
const privatePath =
  /^\/(?:api\/(?:auth|account|thread)\/|v1\/(?:account|agent)(?:\/|$))/;

test("agent and account traffic go to the Portal origin", async ({
  widget,
  agent,
  portal,
}, info) => {
  const portalOrigin = new URL(portal).origin;
  const browserRequests: { method: string; url: string }[] = [];
  const record = (request: Request) => {
    const path = new URL(request.url()).pathname;
    if (
      (request.method() === "POST" && path === "/v1/agent/chat") ||
      privatePath.test(path)
    )
      browserRequests.push({ method: request.method(), url: request.url() });
  };
  widget.page.on("request", record);
  try {
    await widget.sendAndSettle("cross origin journey");
  } finally {
    widget.page.off("request", record);
  }
  expect(agent.log.find((r) => r.route === "chat.start")).toBeTruthy();
  const starts = browserRequests.filter(
    (request) => new URL(request.url).pathname === "/v1/agent/chat",
  );
  expect(starts).toHaveLength(1);
  expect(new URL(starts[0]!.url).origin).toBe(portalOrigin);
  // The session may already be settled before listening started, so the
  // browser's resource timings count as well as observed requests.
  const privateOrigins = await widget.page.evaluate(
    (pattern) =>
      performance
        .getEntriesByType("resource")
        .filter((entry) =>
          new RegExp(pattern).test(new URL(entry.name).pathname),
        )
        .map((entry) => new URL(entry.name).origin),
    privatePath.source,
  );
  const observedPrivateOrigins = [
    ...privateOrigins,
    ...browserRequests
      .filter((request) => privatePath.test(new URL(request.url).pathname))
      .map((request) => new URL(request.url).origin),
  ];
  expect(observedPrivateOrigins.length).toBeGreaterThan(0);
  expect([...new Set(observedPrivateOrigins)]).toEqual([portalOrigin]);
  if (info.project.name.startsWith("embed")) {
    expect(new URL(widget.page.url()).origin).not.toBe(portalOrigin);
  }
  await expect(
    widget.userMessages.filter({ hasText: "cross origin journey" }),
  ).toHaveCount(1);
});

test("the Portal's OAuth token route rejects an unregistered origin", async ({
  request,
  portal,
}) => {
  const tokenUrl = `${portal}/api/auth/oauth2/token`;
  const form = { grant_type: "client_credentials" };
  const own = await request.post(tokenUrl, {
    headers: { origin: new URL(portal).origin },
    form,
  });
  expect(own.status()).toBeLessThan(500);
  expect(own.status()).not.toBe(403);
  const foreign = await request.post(tokenUrl, {
    headers: { origin: "https://unregistered.example" },
    form,
  });
  expect(foreign.status()).toBe(403);
  expect(await foreign.json()).toEqual({ error: "origin_not_allowed" });
});

test("an agent refusing the site shows its reason and keeps the unsent draft", async ({
  page,
}) => {
  const widget = new WidgetPage(page);
  await page.route("**/v1/agent/chat", (route) =>
    route.fulfill({
      status: 403,
      json: {
        error: {
          code: "origin_not_allowed",
          message: "This origin may not chat with this agent.",
        },
      },
    }),
  );

  // A leaving notice fades out, which the fake clock below would hold up.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await widget.ready();
  await page.clock.install();
  const draft = "Hello from this site";
  await widget.submit(draft);
  const notices = page.getByRole("region", { name: "Notifications" });
  await expect(
    notices.getByText("Agent unavailable on this site"),
  ).toBeVisible();
  await expect(
    notices.getByText(/add this site to its allowed origins/),
  ).toBeVisible();
  await expect(widget.input).toHaveText(draft);
  await expect(widget.userMessages).toHaveCount(0);
  await page.clock.fastForward(7_000);
  await expect(notices).toBeVisible();

  const refused = page.waitForResponse(
    (response) =>
      response.url().endsWith("/v1/agent/chat") && response.status() === 403,
  );
  await widget.send.click();
  await refused;
  await expect(widget.input).toHaveText(draft);
  await notices.getByRole("button", { name: "Close notification" }).click();
  await expect(notices.getByRole("button")).toHaveCount(0);
});
