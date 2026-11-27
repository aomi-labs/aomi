import { Tag } from "@aomi-labs/widget/controls";
import { UrlLink as Link } from "@/components/url-link";

import { settingsStatusLabel, type SettingsSection } from "./settings-data";

export function SettingsCard({ section }: { section: SettingsSection }) {
  const Icon = section.icon;
  const card = (
    <div className="border-aomi-border hover:border-aomi-muted-soft hover:bg-aomi-hover h-full rounded-card border bg-aomi-raised p-4 transition">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Icon className="size-4 shrink-0 text-aomi-muted" />
          <div className="truncate type-row font-normal text-aomi-fg">
            {section.title}
          </div>
        </div>
        <Tag>{settingsStatusLabel(section.status)}</Tag>
      </div>
      <p className="mt-3 type-meta text-aomi-muted">{section.description}</p>
    </div>
  );

  return (
    <Link href={`/settings/${section.slug}`} className="block h-full">
      {card}
    </Link>
  );
}
