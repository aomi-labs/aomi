// The local development entry (`wrangler dev --env dev`): the production
// Worker plus the E2E wallet harness, which the deployed bundle never includes.
import { handleRequest, type WaitUntil } from "./index";
import { handleE2ERequest } from "./dev/e2e-routes";
import type { EdgeEnv } from "./env";

export default {
  async fetch(request: Request, env: EdgeEnv & { LOCAL_BACKENDS?: string }, ctx: WaitUntil): Promise<Response> {
    const admitted = (env.LOCAL_BACKENDS ?? "").split(",").filter(origin =>
      /^http:\/\/127\.0\.0\.1:\d+$/.test(origin));
    return (await handleE2ERequest(request)) ?? handleRequest(request, { ...env, admitted },
      undefined, undefined, promise => ctx.waitUntil(promise));
  },
};
