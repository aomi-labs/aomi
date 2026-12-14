import { useLocation } from "@tanstack/react-router";
import { CaretDownIcon } from "@aomi-labs/widget/icons";
import { UrlLink as Link } from "@/components/url-link";
import {
  getSettingsSection,
  settingsSections,
  type SettingsSection,
} from "./settings-data";

export function SettingsNav() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const slug =
    pathname.replace(/^\/settings\/?/, "").replace(/\/$/, "") || "general";
  const current = getSettingsSection(slug);

  function links(group: SettingsSection["group"]) {
    return settingsSections
      .filter((item) => item.group === group)
      .map((item) => {
        const active = item === current;
        const Icon = item.icon;
        return (
          <Link
            key={item.slug}
            href={`/settings/${item.slug}`}
            preload={false}
            className="interactive-item shrink-0 whitespace-nowrap lg:w-full"
            data-active={active ? "true" : undefined}
            aria-current={active ? "page" : undefined}
          >
            <Icon className="size-4.5 shrink-0" />
            {item.title}
          </Link>
        );
      });
  }

  return (
    <nav
      className="flex flex-wrap items-center gap-1 lg:flex-col lg:items-stretch"
      aria-label="Settings sections"
    >
      {links("account")}
      <p className="text-aomi-muted type-meta mt-3 w-full px-2.5 font-medium lg:mb-1">
        Related
      </p>
      {links("related")}
      <details
        className="group w-full lg:mt-3"
        open={current?.group === "planned"}
      >
        <summary className="text-aomi-muted type-meta hover:text-aomi-fg flex cursor-pointer list-none items-center gap-2 px-2.5 py-2 font-medium">
          Planned <CaretDownIcon className="size-3.5 group-open:rotate-180" />
        </summary>
        <div className="flex flex-wrap gap-1">{links("planned")}</div>
      </details>
    </nav>
  );
}
