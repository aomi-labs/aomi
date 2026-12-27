import { readAccountAuthEnv } from "@aomi-labs/account/better-auth";
import {
  accountRateLimitStorage,
  clientIp,
} from "@aomi-labs/account/rate-limit";

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Widget sign-in budgets per client IP, shared with Better Auth's store. */
export const WIDGET_BUDGETS = {
  proof: { name: "proof", window: 60, max: 60 },
  // Each guest writes four rows, so creating them gets a tighter budget.
  guest: { name: "guest", window: 3600, max: 10 },
  // Each guest carries a monthly model allowance: an abuse guard loose enough for a shared NAT.
  guestDaily: { name: "guest-daily", window: 86400, max: 20 },
} as const;

export type WidgetBudget = (typeof WIDGET_BUDGETS)[keyof typeof WIDGET_BUDGETS];

export async function consumeWidgetBudget(
  request: Request,
  budget: WidgetBudget,
): Promise<Response | null> {
  const header = readAccountAuthEnv().clientIpHeader;
  // Every local test browser shares the loopback address.
  const local = LOOPBACK.has(new URL(request.url).hostname);
  const rule = local ? WIDGET_BUDGETS.proof : budget;
  // A bucket stores its expiry. Sharing it across windows lets a local
  // test inherit a day-long lockout or consume the public guest quota.
  const scope = local && rule.window !== budget.window ? "local:" : "";
  const result = await accountRateLimitStorage.consume(
    `widget:${scope}${budget.name}:${clientIp(request, header)}`,
    { window: rule.window, max: rule.max },
  );
  return result.allowed
    ? null
    : Response.json(
        { error: "rate_limited" },
        { status: 429, headers: { "retry-after": String(result.retryAfter) } },
      );
}
