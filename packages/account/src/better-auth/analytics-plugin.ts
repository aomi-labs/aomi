import { createAuthMiddleware } from "better-auth/api";
import type { BetterAuthPlugin } from "better-auth";

import {
  createdThisRequest,
  recordAccountAnalytics,
  signInMethod,
} from "../analytics";
import { getOrCreateAomiUserForBetterAuthSession } from "../service/account-service";

/**
 * Account analytics for sign-in: every new session of a signed-in (not guest)
 * user records `signed_in`, and a session whose canonical account or Better
 * Auth user was created by the same request also records `signed_up`. Registered last, so the guest merge and wallet
 * linking hooks have already settled which canonical account the session
 * opens. Records nothing outside an analytics scope.
 */
export function aomiAnalyticsPlugin() {
  return {
    id: "aomi-analytics",
    hooks: {
      after: [
        {
          matcher: () => true,
          handler: createAuthMiddleware(async (ctx) => {
            const created = ctx.context.newSession;
            if (!created || created.user.isAnonymous) return;
            const { session, user } = created;
            const account = await getOrCreateAomiUserForBetterAuthSession({
              betterAuthUserId: user.id,
              email: user.email,
              emailVerified: user.emailVerified,
              name: user.name,
              avatarUrl: user.image,
            });
            const method = signInMethod(ctx.path);
            const sessionAt = new Date(session.createdAt);
            // A new canonical account, or a new login (a guest's upgrade keeps
            // the guest's account but is still that person's sign-up).
            if (createdThisRequest(account.id) || createdThisRequest(user.id))
              recordAccountAnalytics({
                event: "signed_up",
                distinctId: account.id,
                dedupKey: `signed_up:${user.id}`,
                timestamp: new Date(user.createdAt),
                properties: { method },
              });
            recordAccountAnalytics({
              event: "signed_in",
              distinctId: account.id,
              dedupKey: `signed_in:${session.id}`,
              timestamp: sessionAt,
              properties: { method },
            });
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
