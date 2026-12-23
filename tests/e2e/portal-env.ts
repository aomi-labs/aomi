
/** The Better Auth secret the edge under browser test signs sessions with. */
export const BROWSER_TEST_AUTH_SECRET = "browser-test-secret-at-least-32-bytes-long";

/**
 * Environment for a Portal under browser test: real Better Auth on the given
 * database, every backend call sent to the fake upstream, and the embed
 * origins allowed to use the Portal's auth.
 */
export function portalEnv(input: {
  portal: string;
  upstream: string;
  databaseUrl: string;
  embedOrigins: string[];
}): Record<string, string> {
  return {
    // Loopback fixtures use the development signer, independent of local Vercel settings.
    VERCEL_ENV: "development",
    BETTER_AUTH_URL: input.portal,
    BETTER_AUTH_SECRET: BROWSER_TEST_AUTH_SECRET,
    AOMI_AUTH_DOMAIN: new URL(input.portal).host,
    AOMI_TRUSTED_ORIGINS: [input.portal, ...input.embedOrigins].join(","),
    DATABASE_URL: input.databaseUrl,
    NEXT_PUBLIC_BACKEND_URL: "/",
    BACKEND_URL: input.upstream,
    AOMI_AGENT_API_URL: input.upstream,
    NEXT_PUBLIC_PROJECT_ID: "000000000000000000000000000000000000000000",
    NEXT_PUBLIC_PARA_API_KEY: "ci-fixture-not-a-secret",
    NEXT_PUBLIC_PARA_ENVIRONMENT: "BETA",
    NEXT_TELEMETRY_DISABLED: "1",
    // Nothing loads before a visitor accepts; journeys that accept answer
    // PostHog in the page.
    NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN: "phc_fixture_not_a_project",
  };
}
