// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
const consume = vi.hoisted(() => vi.fn());
vi.mock("@aomi-labs/account/rate-limit", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@aomi-labs/account/rate-limit")>()),
  accountRateLimitStorage: { consume },
}));
import { handleRequest } from "../../handler";
import { consumeWidgetBudget, WIDGET_BUDGETS } from "./rate-limit";

const guest = (request: Request) =>
  handleRequest(
    request,
    {
      PORTAL_HOSTS: "portal.example",
      PORTAL_UPSTREAM_ORIGIN: "https://pages.example",
    },
    fetch,
  );

const request = (host = "portal.example") =>
  new Request(`https://${host}/api/auth/guest`, {
    method: "POST",
    headers: {
      origin: "https://partner.example",
      "cf-connecting-ip": "203.0.113.20",
    },
  });

describe("widget sign-in budgets", () => {
  beforeEach(() => {
    vi.stubEnv("AOMI_CLIENT_IP_HEADER", "");
    consume.mockReset().mockResolvedValue({ allowed: true, retryAfter: null });
  });

  it.each([
    ["proof", WIDGET_BUDGETS.proof, { window: 60, max: 60 }],
    ["guest", WIDGET_BUDGETS.guest, { window: 3600, max: 10 }],
  ])("counts %s attempts per client IP", async (name, budget, rule) => {
    expect(await consumeWidgetBudget(request(), budget)).toBeNull();
    expect(consume).toHaveBeenLastCalledWith(
      `widget:${name}:203.0.113.20`,
      rule,
    );
  });

  it("trusts only CF-Connecting-IP, never a forwarding header", async () => {
    const req = request();
    req.headers.delete("cf-connecting-ip");
    req.headers.set("x-forwarded-for", "198.51.100.9");
    await consumeWidgetBudget(req, WIDGET_BUDGETS.guest);
    expect(consume).toHaveBeenLastCalledWith("widget:guest:unknown", {
      window: 3600,
      max: 10,
    });
  });

  it("trusts the header a deployment names instead", async () => {
    vi.stubEnv("AOMI_CLIENT_IP_HEADER", "X-Real-IP");
    const req = request();
    req.headers.set("x-real-ip", "198.51.100.7");
    await consumeWidgetBudget(req, WIDGET_BUDGETS.proof);
    expect(consume).toHaveBeenLastCalledWith("widget:proof:198.51.100.7", {
      window: 60,
      max: 60,
    });
  });

  it.each([WIDGET_BUDGETS.guest, WIDGET_BUDGETS.guestDaily])(
    "isolates the local $name window from the same IP on a public host",
    async (budget) => {
      await consumeWidgetBudget(request("127.0.0.1"), budget);
      await consumeWidgetBudget(request(), budget);
      expect(consume.mock.calls).toEqual([
        [`widget:local:${budget.name}:203.0.113.20`, { window: 60, max: 60 }],
        [
          `widget:${budget.name}:203.0.113.20`,
          { window: budget.window, max: budget.max },
        ],
      ]);
    },
  );

  it("answers 429 with Retry-After and a readable origin", async () => {
    consume.mockResolvedValue({ allowed: false, retryAfter: 42 });
    const response = await guest(request());
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("42");
    expect(response.headers.get("access-control-allow-origin")).toBe(
      "https://partner.example",
    );
  });

  it("does not create guests when the store is unavailable", async () => {
    consume.mockRejectedValue(new Error("database unavailable"));
    const response = await guest(request());
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain("database");
  });
});
