"use client";

import { useEffect, useRef, type FC } from "react";
import type { DisplayChip } from "@aomi-labs/client";
import { CaretRightIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { chipKey, pairMoves } from "@aomi-labs/client/trace";
import { TracePill } from "./tool-chip";
import { useTraceAttribution } from "./trace-attribution";
import { traceIcon } from "./trace-icons";
import { Swap, useFlip, useJustDone } from "./trace-motion";
import { usePillFit } from "./use-pill-fit";

const NOT_OPENED = -1;

const pillKey = (pill: ReturnType<typeof pairMoves>[number]) =>
  "kind" in pill ? chipKey(pill) : pill.map(chipKey).join(" ");

/** Shared disclosure line for grouped steps and individual delegated runs. */
export const TraceLine: FC<{
  /** The line. A new one rolls in where the old one was. */
  lineId: string;
  icon: string;
  heading: string;
  chips: readonly DisplayChip[];
  failed: boolean;
  open: boolean;
  onToggle: () => void;
  animate: boolean;
  count?: number;
  expandable?: boolean;
  /** The work is on this line. */
  running?: boolean;
  agent?: { label: string; status: string };
}> = ({
  lineId,
  icon,
  heading,
  chips,
  failed,
  open,
  onToggle,
  animate,
  count = 0,
  expandable = true,
  running = false,
  agent,
}) => {
  const { packages } = useTraceAttribution();
  const Icon = traceIcon(icon, packages);
  const finished = useJustDone(lineId, running) && !failed;
  const pills = pairMoves(chips).map((pill, index, all) => {
    const name = pillKey(pill);
    const same = all.slice(0, index).filter((p) => pillKey(p) === name).length;
    return { pill, key: `${name} ${same}` };
  });
  // Whether each tag opened when it came. One the next step says too stays
  // where it is, and a later render can't cut one short.
  const opened = useRef(new Map<string, number>());
  const known = new Map<string, number>();
  let arriving = 0;
  for (const { key } of pills)
    known.set(
      key,
      opened.current.get(key) ?? (animate ? arriving++ : NOT_OPENED),
    );
  useEffect(() => {
    opened.current = known;
  });
  const flip = useFlip<HTMLButtonElement>();
  const fit = usePillFit(
    flip,
    lineId,
    heading,
    // A pair is as important as what it brings.
    pills.map(({ pill }) => ("kind" in pill ? pill : pill[1])),
    icon,
  );
  return (
    <button
      ref={flip}
      type="button"
      disabled={!expandable}
      aria-expanded={expandable ? open : undefined}
      title={agent?.label}
      onClick={onToggle}
      className={cn(
        agent && "aui-working-agent-header",
        "group/line focus-visible:outline-aomi-ring rounded-control type-row relative flex min-h-7 w-fit max-w-full items-center gap-x-2.5 text-left font-normal outline-offset-[3px] focus-visible:outline-2",
      )}
    >
      {agent && <span className="sr-only">{agent.status}</span>}
      <span className="text-aomi-muted group-hover/line:text-aomi-fg flex w-4 shrink-0 justify-center transition-colors">
        <Swap id={lineId}>
          <Icon
            className={cn(
              "block size-4 shrink-0",
              agent && "aui-working-agent-bot",
            )}
          />
        </Swap>
      </span>
      <Swap id={lineId} words={heading}>
        <span
          ref={fit.title}
          data-testid="trace-burst-title"
          className={cn(
            "text-aomi-fg block min-w-0 truncate whitespace-nowrap",
            agent && "aui-working-agent-label",
            running && "aui-working-shimmer",
            finished && "aui-working-ink",
          )}
        >
          {heading}
        </span>
      </Swap>
      {chips.length > 0 && (
        <span
          ref={fit.pills}
          data-testid="trace-burst-chips"
          className={cn(
            // The button stays the pointer target when a logo redraws.
            "flex shrink-0 items-center gap-1.5 [&_svg]:pointer-events-none",
            (icon === "glyph:package" || failed) &&
              "max-w-[50%] [&>*]:shrink-0",
          )}
        >
          {pills.map(({ pill, key }) => {
            const place = known.get(key)!;
            return (
              <span key={key} data-flip={key} className="flex min-w-0 shrink-0">
                <TracePill
                  pill={pill}
                  index={place}
                  inControl
                  animate={place !== NOT_OPENED}
                />
              </span>
            );
          })}
        </span>
      )}
      {count > 1 && (
        <span
          data-flip="count"
          className="text-aomi-muted type-meta shrink-0 whitespace-nowrap tabular-nums"
        >
          {count} steps
        </span>
      )}
      {expandable && (
        <span data-flip="arrow" className="shrink-0">
          <CaretRightIcon
            className={cn(
              "text-aomi-muted group-hover/line:text-aomi-fg duration-slow size-3 opacity-75 transition-[rotate,opacity,color] group-hover/line:opacity-100",
              open && "rotate-90",
            )}
          />
        </span>
      )}
    </button>
  );
};
