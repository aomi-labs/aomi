import { Link } from "@tanstack/react-router";
import { AomiButton } from "@aomi-labs/widget/host-composition";
import {
  useCookieConsent,
  useProductAnalytics,
} from "@aomi-labs/app-kit/analytics";

/** In the page's flow, so it never covers a control such as Send. */
export function CookieConsent() {
  const { showBanner, acceptCookies, declineCookies } = useCookieConsent();

  if (!showBanner) {
    return null;
  }

  return (
    <div className="max-h-[40dvh] shrink-0 overflow-y-auto p-4 pb-[max(1rem,var(--aomi-safe-bottom))] sm:p-6">
      <div className="border-border bg-background/95 rounded-control shadow-popover mx-auto max-w-2xl border p-4 backdrop-blur-sm sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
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
            <AomiButton
              onClick={declineCookies}
              className="flex-1 sm:flex-none"
            >
              Decline
            </AomiButton>
            <AomiButton
              variant="primary"
              onClick={acceptCookies}
              className="flex-1 sm:flex-none"
            >
              Accept
            </AomiButton>
          </div>
        </div>
      </div>
    </div>
  );
}

// 24px to click in a 16px line.
const LINE_ACTION =
  "-my-1 inline-flex min-h-6 cursor-pointer items-center rounded-sm underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-current";

/** The same choice as one line, for onboarding's place under the composer. */
export function CookieLine() {
  const { acceptCookies, declineCookies } = useCookieConsent();
  return (
    <>
      <span>
        Cookies help us improve Aomi.{" "}
        <Link to="/privacy" className={LINE_ACTION}>
          Privacy
        </Link>
      </span>
      <span className="flex gap-5 font-semibold">
        <button type="button" onClick={declineCookies} className={LINE_ACTION}>
          Decline
        </button>
        <button type="button" onClick={acceptCookies} className={LINE_ACTION}>
          Accept
        </button>
      </span>
    </>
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
