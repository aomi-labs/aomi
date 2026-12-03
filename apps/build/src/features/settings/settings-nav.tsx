import { cn } from "@aomi-labs/widget";
import { UrlLink as Link } from "@/components/url-link";
import { useLocation } from "@tanstack/react-router";
import { SquaresFourIcon } from "@aomi-labs/widget/icons";
import { Tag } from "@aomi-labs/widget/controls";

import {
  settingsSections,
  settingsStatusLabel,
  type SettingsSection,
} from "./settings-data";

function StatusBadge({ status }: { status: SettingsSection["status"] }) {
  return (
    <Tag>{settingsStatusLabel(status)}</Tag>
  );
}

export function SettingsNav() {
  const pathname = useLocation({ select: (location) => location.pathname });
  const isOverview = pathname === "/settings";

  return (
    <nav className="space-y-0.5" aria-label="Settings sections">
      <div className="mb-3 px-2.5">
        <p className="text-aomi-muted type-eyebrow">Account</p>
      </div>

      <Link
        href="/settings"
        preload={false}
        className={cn("interactive-item w-full")}
        data-active={isOverview ? "true" : undefined}
        aria-current={isOverview ? "page" : undefined}
      >
        <SquaresFourIcon className="size-4 shrink-0" />
        <span className="min-w-0 flex-1 truncate">Overview</span>
      </Link>

      {settingsSections.map((section) => {
        const href = `/settings/${section.slug}`;
        const active = pathname === href;
        const Icon = section.icon;

        return (
          <Link
            key={section.slug}
            href={href}
            preload={false}
            className={cn(
              "interactive-item w-full",
              section.status === "soon" && "opacity-80",
            )}
            data-active={active ? "true" : undefined}
            aria-current={active ? "page" : undefined}
          >
            <Icon className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{section.title}</span>
            <StatusBadge status={section.status} />
          </Link>
        );
      })}
    </nav>
  );
}
