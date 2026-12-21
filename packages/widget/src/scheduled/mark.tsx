"use client";

import {
  ArrowsLeftRightIcon,
  BinocularsIcon,
  FlowArrowIcon,
  InfinityIcon,
  ShieldCheckIcon,
  SunIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";

function markFor(title: string) {
  if (/brief|morning/i.test(title)) return SunIcon;
  if (/loan|protect/i.test(title)) return ShieldCheckIcon;
  if (/swap|sell|buy/i.test(title)) return ArrowsLeftRightIcon;
  if (/loop/i.test(title)) return InfinityIcon;
  if (/research/i.test(title)) return BinocularsIcon;
  return FlowArrowIcon;
}

export function Mark({
  name,
  accent = false,
}: {
  name: string;
  accent?: boolean;
}) {
  const Icon = markFor(name);
  return (
    <span
      className={cn(
        "rounded-control grid size-9 shrink-0 place-items-center",
        accent
          ? "bg-aomi-accent-subtle text-aomi-accent-strong"
          : "bg-aomi-surface-2 text-aomi-fg",
      )}
    >
      <Icon size={19} />
    </span>
  );
}
