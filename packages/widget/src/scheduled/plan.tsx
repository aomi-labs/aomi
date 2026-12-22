"use client";

import type { ScheduledThreadView } from "@aomi-labs/client";
import { ClockIcon, PulseIcon } from "@/icons/ui-icons";
import { ReplyLabel, ReplyScope } from "@/thread/reply";

/** Tells a time schedule from a condition in lists and in the plan. */
export function TriggerIcon({
  kind,
  size = 16,
}: {
  kind: ScheduledThreadView["kind"];
  size?: number;
}) {
  const Icon = kind === "condition" ? PulseIcon : ClockIcon;
  return <Icon size={size} className="text-aomi-muted shrink-0" />;
}

/** "Base USDC balance is below 5 USDC" as the start of a sentence's clause. */
export const whenCondition = (summary?: string | null) =>
  summary
    ? "When " +
      summary
        .trim()
        .replace(/\.$/, "")
        .replace(
          /^(?:The|A|An|My|Your|Any|Total|Supplied|Borrowed|Wallet)\b/,
          (word) => word.toLowerCase(),
        )
    : "When its saved condition is met";

export const repeats = (recurring?: boolean | null) =>
  recurring ? "Every time this becomes true" : "The first time this is true";

export function PackageNames({ ids }: { ids: string[] }) {
  return (
    <ReplyScope tools={[]}>
      <span className="flex flex-wrap justify-end gap-x-3 gap-y-1">
        {ids.map((id) => (
          <ReplyLabel key={id} id={"package:" + id} />
        ))}
      </span>
    </ReplyScope>
  );
}
