import {
  createRootRouteWithContext,
  HeadContent,
  Outlet,
  Scripts,
} from "@tanstack/react-router";
import type { QueryClient } from "@tanstack/react-query";
import { COLOR_THEME_INIT_SCRIPT } from "@/features/marketing/color-theme";
import NotFound from "@/components/not-found";
import { ProductAnalytics } from "@/components/product-analytics";
import "@/styles/globals.css";
export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()(
  {
    head: () => ({
      meta: [
        { charSet: "utf-8" },
        { name: "viewport", content: "width=device-width, initial-scale=1" },
      ],
      links: [{ rel: "icon", href: "/assets/images/bubble.svg" }],
    }),
    validateSearch: (
      search: Record<string, unknown>,
    ): { surface?: string } => ({
      surface: typeof search.surface === "string" ? search.surface : undefined,
    }),
    component: Outlet,
    shellComponent: RootDocument,
    notFoundComponent: NotFound,
  },
);
function RootDocument({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className="bg-background text-foreground"
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: COLOR_THEME_INIT_SCRIPT }} />
        <HeadContent />
      </head>
      <body className="min-h-screen antialiased">
        {children}
        <Scripts />
        <ProductAnalytics />
      </body>
    </html>
  );
}
