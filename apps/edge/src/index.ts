// aomi-edge: the Cloudflare Worker that is the public edge for every Aomi HTTP
// surface. It owns the outside shape (venue quirks, cookies, CORS, routing)
// and turns it into the one inside shape the Rust services speak.
import { setAccountInternalFailureObserver } from "@aomi-labs/account/observability";
import { setBetterAuthFailureObserver } from "@aomi-labs/account/better-auth";

import { handleRequest, handleScheduled, type EdgeEnv } from "./handler";

export { handleRequest } from "./handler";

export type WaitUntil = { waitUntil(promise: Promise<unknown>): void };
export type { EdgeEnv } from "./env";
export { RcReplayStore } from "./api/rc-replay";

function describe(error: unknown): string {
  return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}

// Account failures that never reach a response are still logged as errors.
setAccountInternalFailureObserver(({ kind, error }) => {
  console.error("edge.account.failure", { kind, error: describe(error) });
});
setBetterAuthFailureObserver(({ error, status }) => {
  if (status === undefined || status >= 500)
    console.error("edge.account.failure", { kind: "better_auth", status, error: describe(error) });
});

export default {
  async fetch(request: Request, env: EdgeEnv, ctx: WaitUntil): Promise<Response> {
    return handleRequest(request, env, undefined, undefined, (promise) => ctx.waitUntil(promise));
  },
  async scheduled(_: unknown, env: EdgeEnv, ctx: WaitUntil): Promise<void> {
    await handleScheduled(env, (promise) => ctx.waitUntil(promise));
  },
};
