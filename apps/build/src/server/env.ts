import "@tanstack/react-start/server-only";
/** Build server configuration. */

/** Signs the GitHub session cookies; at least 16 characters. */
export function githubSessionSecret(): string | undefined {
  return process.env.BUILD_SESSION_SECRET?.trim() || undefined;
}
