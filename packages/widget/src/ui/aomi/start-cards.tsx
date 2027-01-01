"use client";

import { ArrowUpRightIcon, type IconComponent } from "@/icons/ui-icons";
import { SectionHeader } from "./section-header";

/** What an empty page offers to begin with: a few cards, each a ready start. */
export function StartCards({
  title,
  cards,
}: {
  title: string;
  cards: {
    name: string;
    hint: string;
    kind: string;
    Icon: IconComponent;
    onPick: () => void;
  }[];
}) {
  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title={title} />
      <div className="grid gap-3 @2xl:grid-cols-3">
        {cards.map(({ name, hint, kind, Icon, onPick }) => (
          <button
            type="button"
            key={name}
            onClick={onPick}
            className="border-aomi-border bg-aomi-raised hover:border-aomi-muted-soft focus-visible:ring-aomi-ring rounded-card group flex min-w-0 items-center gap-3 border p-3 text-left transition-colors outline-none focus-visible:ring-2 @2xl:flex-col @2xl:items-stretch @2xl:p-4"
          >
            <span className="type-meta text-aomi-muted flex items-center gap-1">
              <span className="bg-aomi-accent-subtle text-aomi-accent-strong rounded-control grid size-8 shrink-0 place-items-center">
                <Icon size={18} />
              </span>
              <span className="ml-auto hidden @2xl:inline">{kind}</span>
              <ArrowUpRightIcon
                size={14}
                className="group-hover:text-aomi-fg hidden transition-colors @2xl:block"
              />
            </span>
            <span className="min-w-0">
              <span className="type-row block">{name}</span>
              <span className="type-meta text-aomi-muted mt-1 block">
                {hint}
              </span>
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
