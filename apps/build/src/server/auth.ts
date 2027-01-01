import "@tanstack/react-start/server-only";

import { GITHUB_VISIBILITY_GRANT_COOKIE } from "@aomi-labs/account/build-session";
import { cookieWriteAllowed } from "@aomi-labs/account/csrf";
import {
  type GitHubCliScope,
  type GitHubSession,
  getGitHubCliSessionFromRequest,
  getGitHubSession,
} from "@/server/cookies/github";

type AuthResult =
  | { session: GitHubSession; visibilityGrant: string | null }
  | { response: Response };

function visibilityGrantFromRequest(req: Request): string | null {
  const prefix = `${GITHUB_VISIBILITY_GRANT_COOKIE}=`;
  const cookie = req.headers.get("cookie") ?? "";
  const value = cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length)
    ?.trim();
  return value || null;
}

export async function authorize(
  req: Request,
  options: { write?: boolean; cliScope?: GitHubCliScope } = {},
): Promise<AuthResult> {
  if (options.cliScope) {
    const cli = await getGitHubCliSessionFromRequest(req, options.cliScope);
    if (cli) return { session: cli, visibilityGrant: null };
  }
  if (options.write && !cookieWriteAllowed(req)) {
    return {
      response: Response.json({ error: "Forbidden" }, { status: 403 }),
    };
  }
  const session = await getGitHubSession();
  return session
    ? { session, visibilityGrant: visibilityGrantFromRequest(req) }
    : {
        response: Response.json(
          { error: "not signed in with GitHub" },
          { status: 401 },
        ),
      };
}
