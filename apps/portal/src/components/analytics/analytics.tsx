import { Link } from "@tanstack/react-router";
import { Button } from "@aomi-labs/widget/host-composition";
import {
  useCookieConsent,
  useProductAnalytics,
} from "@aomi-labs/app-kit/analytics";

export function CookieConsent() {
  const { showBanner, acceptCookies, declineCookies } = useCookieConsent();

  if (!showBanner) {
    return null;
  }

  return (
    // In the page's flow, so it never covers the composer.
    <div className="bg-background shrink-0 px-4 pb-[max(1rem,var(--aomi-safe-bottom))]">
      <div className="border-border bg-background rounded-control mx-auto max-w-2xl border p-3 sm:px-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex-1">
            <p className="text-muted-foreground type-row font-normal">
              We use cookies to understand how you use our site and improve your
              experience.{" "}
              <Link
                to="/privacy"
                className="text-foreground underline underline-offset-2 hover:no-underline"
              >
                Privacy Policy
              </Link>
            </p>
          </div>
          <div className="flex gap-2 sm:flex-shrink-0">
            <Button
              variant="outline"
              size="sm"
              onClick={declineCookies}
              className="flex-1 sm:flex-none"
            >
              Decline
            </Button>
            <Button
              size="sm"
              onClick={acceptCookies}
              className="flex-1 sm:flex-none"
            >
              Accept
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

const POSTHOG_PROJECT_TOKEN = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;

/**
 * A page whose URL carries a code (Telegram link, OAuth return) is never
 * captured.
 */
export function excludedFromAnalytics(location: Location): boolean {
  return (
    location.pathname.startsWith("/link/") ||
    location.pathname.startsWith("/oauth/") ||
    new URLSearchParams(location.search).has("return_to")
  );
}

/** PostHog, once the visitor accepts cookies (see `@aomi-labs/app-kit/analytics`). */
export function ProductAnalytics() {
  useProductAnalytics({
    token: POSTHOG_PROJECT_TOKEN,
    app: "portal",
    excluded: excludedFromAnalytics,
  });
  return null;
}
