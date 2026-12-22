import { cn } from "@aomi-labs/widget";
import {
  CheckIcon,
  CircleIcon,
  CircleNotchIcon,
} from "@aomi-labs/widget/icons";

import type { SmithersNode } from "@/features/build/contracts";

type PlanNodesProps = {
  nodes: SmithersNode[];
  /** Pass empty string to hide (parent section already titles the block). */
  caption?: string;
  compact?: boolean;
};

/** Build plan steps — product labels only (no engine/codenames). */
export function SmithersNodes({
  nodes,
  caption = "Build plan",
  compact = false,
}: PlanNodesProps) {
  if (!nodes.length) return null;

  return (
    <div
      className={cn(
        "border-aomi-border bg-aomi-raised rounded-card border",
        compact ? "p-3" : "mx-auto my-2 max-w-3xl p-4",
      )}
    >
      {caption ? (
        <p className="text-aomi-muted mb-3 type-meta font-medium">{caption}</p>
      ) : null}
      <ul className={cn("space-y-2", compact && "space-y-1.5")}>
        {nodes.map((node) => (
          <li
            key={node.id}
            className="border-aomi-border-soft bg-aomi-bg flex gap-3 rounded-control border px-3 py-2.5"
          >
            <div className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center">
              {node.status === "done" ? (
                <CheckIcon className="text-aomi-success size-3.5" />
              ) : node.status === "active" ? (
                <CircleNotchIcon className="text-aomi-accent-strong size-3.5 animate-spin" />
              ) : (
                <CircleIcon className="text-aomi-muted size-3" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-aomi-fg type-meta font-medium">
                  {node.label}
                </span>
                <span className="text-aomi-muted type-eyebrow">
                  {node.role}
                </span>
              </div>
              {!compact ? (
                <p className="text-aomi-muted mt-0.5 type-meta">
                  {node.detail}
                </p>
              ) : null}
            </div>
            <span
              className={cn(
                "shrink-0 self-start type-label capitalize",
                node.status === "active"
                  ? "text-aomi-accent-strong"
                  : node.status === "done"
                    ? "text-aomi-success"
                    : "text-aomi-muted",
              )}
            >
              {node.status === "done"
                ? "Done"
                : node.status === "active"
                  ? "Running"
                  : "Queued"}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
