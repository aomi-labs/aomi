import { useLocation } from "@tanstack/react-router";
import { cn } from "@aomi-labs/widget";
import {
  MarkerGroup,
  SidebarMarker,
  sidebarRowClass,
} from "@aomi-labs/widget/controls";
import { UrlLink as Link } from "@/components/url-link";
import { settingsSections } from "./settings-data";

/** The sidebar's rows, beside the page; in one line on a narrow page. */
export function SettingsNav() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const current =
    pathname.replace(/^\/settings\/?/, "").replace(/\/$/, "") || "general";
  return (
    <nav
      className="isolate flex gap-1 @3xl:flex-col"
      aria-label="Settings sections"
    >
      <MarkerGroup>
        {settingsSections.map(({ slug, title, icon: Icon }) => {
          const active = slug === current;
          return (
            <Link
              key={slug}
              href={`/settings/${slug}`}
              preload={false}
              data-active={active ? "true" : undefined}
              aria-current={active ? "page" : undefined}
              className={cn(
                sidebarRowClass,
                "type-control flex items-center gap-2.5 px-3 py-2",
                active ? "text-aomi-fg font-medium" : "text-aomi-muted",
              )}
            >
              {active ? <SidebarMarker /> : null}
              <Icon className="size-4 shrink-0" aria-hidden />
              {title}
            </Link>
          );
        })}
      </MarkerGroup>
    </nav>
  );
}
