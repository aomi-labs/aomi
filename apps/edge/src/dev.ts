// The local development entry (`wrangler dev --env dev`): the production
// Worker plus the E2E wallet harness, which the deployed bundle never includes.
import worker, { type WaitUntil } from "./index";
import { handleE2ERequest } from "./dev/e2e-routes";
import type { EdgeEnv } from "./env";

export default {
  async fetch(
    request: Request,
    env: EdgeEnv,
    ctx: WaitUntil,
  ): Promise<Response> {
    // Namespace only the two Portal chat resources. The regular Worker
    // still checks the session, origin, authorization and rate limits.
    const url = new URL(request.url);
    if (
      url.hostname.endsWith("--preview.chatgpt.site") &&
      /^\/api\/aomi\/(chat|sessions)(\/|$)/.test(url.pathname)
    ) {
      url.pathname = url.pathname.replace(/^\/api\/aomi\//, "/v1/agent/");
      return worker.fetch!(new Request(url, request), env, ctx);
    }
    return (
      (await handleE2ERequest(request)) ?? worker.fetch!(request, env, ctx)
    );
  },
};
