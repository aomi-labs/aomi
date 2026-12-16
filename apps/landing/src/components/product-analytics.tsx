import { Link } from "@tanstack/react-router";
import { useEffect } from "react";
import {
  forwardCampaign,
  useCookieConsent,
  useProductAnalytics,
} from "@aomi-labs/app-kit/analytics";

const POSTHOG_PROJECT_TOKEN = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;

/** A Build review link carries its capability in the fragment: never captured. */
export function excludedFromAnalytics(location: Location): boolean {
  return location.pathname.startsWith("/b/");
}

/**
 * The cookie choice and, once accepted, PostHog pageviews with UTM
 * attribution. Nothing loads before the visitor accepts.
 */
export function ProductAnalytics() {
  const { showBanner, acceptCookies, declineCookies } = useCookieConsent();
  useProductAnalytics({
    token: POSTHOG_PROJECT_TOKEN,
    app: "landing",
    excluded: excludedFromAnalytics,
  });
  // Portal is another site: the visitor's campaign travels in the link.
  useEffect(() => forwardCampaign(["aomi.chat"]), []);
  // No banner without analytics to consent to, or on a review page.
  if (
    !showBanner ||
    !POSTHOG_PROJECT_TOKEN ||
    excludedFromAnalytics(window.location)
  )
    return null;
  return (
    <div className="fixed right-0 bottom-0 left-0 z-50 p-4 sm:p-6">
      <div className="border-border bg-background/95 mx-auto flex max-w-2xl flex-col gap-4 rounded-lg border p-4 shadow-lg backdrop-blur-sm sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <p className="text-muted-foreground flex-1 text-sm">
          We use cookies to understand how you use our site and improve your
          experience.{" "}
          <Link
            to="/privacy"
            className="text-foreground underline underline-offset-2 hover:no-underline"
          >
            Privacy Policy
          </Link>
        </p>
        <div className="flex gap-2 sm:flex-shrink-0">
          <button
            type="button"
            onClick={declineCookies}
            className="border-border hover:bg-muted flex-1 rounded-md border px-3 py-1.5 text-sm sm:flex-none"
          >
            Decline
          </button>
          <button
            type="button"
            onClick={acceptCookies}
            className="bg-foreground text-background flex-1 rounded-md px-3 py-1.5 text-sm hover:opacity-90 sm:flex-none"
          >
            Accept
          </button>
        </div>
      </div>
    </div>
  );
}
