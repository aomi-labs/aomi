"use client";

import { useFrameNavigation } from "@/frame/navigation";
import { ScrollIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";

const record = (value: unknown) =>
  value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : undefined;

/** Under an answer: the rules the agent just changed by itself, to open. A
 * change that waits for the owner has its own card, so the note says which of
 * the two it is. */
export function RuleNote({
  tool,
  result,
}: {
  tool: string;
  result: Record<string, unknown> | null;
}) {
  const { navigate } = useFrameNavigation();
  const wallet = record(record(result?.rules)?.wallet);
  if (result?.status !== "applied" || typeof wallet?.id !== "string")
    return null;
  const id = wallet.id;
  return (
    <div className="border-aomi-border rounded-card mt-3 flex w-full max-w-[440px] items-center gap-3 border px-3.5 py-2.5">
      <span className="flex size-6 shrink-0 items-center justify-center">
        <ScrollIcon className="text-aomi-muted size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="type-control block truncate font-medium">
          {tool === "rules_tighten" ? "Made stricter" : "Rules changed"}
        </span>
        {typeof wallet.name === "string" ? (
          <span className="type-meta text-aomi-muted block truncate">
            {wallet.name}
          </span>
        ) : null}
      </span>
      <AomiButton
        size="sm"
        onClick={() => navigate({ name: "rules", wallet: id })}
      >
        Open
      </AomiButton>
    </div>
  );
}
