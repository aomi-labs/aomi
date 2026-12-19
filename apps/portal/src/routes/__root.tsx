import {
  createRootRoute,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import { CookieConsent, ProductAnalytics } from "@/components/analytics/analytics";
import { SettingsInitializer } from "@/components/providers/settings-initializer";
import { WalletProviders } from "@/components/providers/wallet-providers";
import { GlobalError } from "@/features/errors/global-error";
import { reportRenderError } from "@/lib/report-render-error";
import { usePathname } from "@/lib/navigation";
import "@/styles/globals.css";
import "@aomi-labs/app-kit/fonts.css";
import geistLatin from "@aomi-labs/app-kit/fonts/geist-latin.woff2?url";
import geistMonoLatin from "@aomi-labs/app-kit/fonts/geist-mono-latin.woff2?url";
import ptSerif400Latin from "@aomi-labs/app-kit/fonts/pt-serif-400-latin.woff2?url";
import ptSerif700Latin from "@aomi-labs/app-kit/fonts/pt-serif-700-latin.woff2?url";
import sourceSerif4Latin from "@aomi-labs/app-kit/fonts/source-serif-4-latin.woff2?url";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      // `viewport-fit=cover` gives the home-screen app the whole screen; the
      // layout then keeps clear of the safe areas itself (globals.css).
      {
        name: "viewport",
        content: "width=device-width, initial-scale=1, viewport-fit=cover",
      },
      { name: "apple-mobile-web-app-title", content: "Aomi" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { title: "Execution Portal | Aomi Labs" },
      {
        name: "description",
        content:
          "What should happen onchain? Keep your wallet, act on any protocols across chains.",
      },
    ],
    links: [
      { rel: "icon", href: "/assets/images/a.svg" },
      // iOS ignores SVG touch icons and draws the title's first letter.
      { rel: "apple-touch-icon", href: "/assets/icons/apple-touch-icon.png" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      // Same URLs as the @font-face sources, so the preloads are reused.
      ...[
        geistLatin,
        geistMonoLatin,
        ptSerif400Latin,
        ptSerif700Latin,
        sourceSerif4Latin,
      ].map((href) => ({
        rel: "preload",
        href,
        as: "font",
        type: "font/woff2",
        crossOrigin: "anonymous" as const,
      })),
    ],
  }),
  // Every page is per visitor (the wallet providers read the URL and cookies).
  headers: () => ({ "Cache-Control": "private, no-store" }),
  component: RootLayout,
  shellComponent: RootDocument,
  errorComponent: ({ error }) => {
    void reportRenderError(error);
    return (
      <GlobalError
        error={
          error instanceof Error ? error : new Error("Portal rendering failed")
        }
      />
    );
  },
  notFoundComponent: () => (
    <main className="p-8">
      <meta name="robots" content="noindex" />
      <h1>Page not found</h1>
    </main>
  ),
});

const PORTFOLIO_PREVIEW_PATH = "/dev/portfolio-preview";

function RootLayout() {
  const pathname = usePathname();
  if (!import.meta.env.PROD && pathname === PORTFOLIO_PREVIEW_PATH) {
    return (
      <div className="portal-viewport dark relative h-dvh w-full overflow-hidden">
        <Outlet />
      </div>
    );
  }
  return (
    <>
      <ProductAnalytics />
      <WalletProviders>
        <SettingsInitializer>
          <div className="portal-viewport relative h-dvh w-full overflow-hidden">
            <Outlet />
          </div>
        </SettingsInitializer>
      </WalletProviders>
      <CookieConsent />
    </>
  );
}

function RootDocument({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isPortfolioPreview =
    !import.meta.env.PROD && pathname === PORTFOLIO_PREVIEW_PATH;
  return (
    <html lang="en" className={isPortfolioPreview ? "dark" : undefined}>
      <head>
        <HeadContent />
        {/* First paint follows the system; SettingsInitializer then tracks the
            theme the app shows. Written here because route `meta` keeps one
            tag per name and would drop one of the pair. */}
        <meta
          name="theme-color"
          media="(prefers-color-scheme: light)"
          content="#ffffff"
        />
        <meta
          name="theme-color"
          media="(prefers-color-scheme: dark)"
          content="#09090b"
        />
      </head>
      <body className="aomi-fonts font-sans antialiased">
        {children}
        <Scripts />
      </body>
    </html>
  );
}
