"use client";

import { useRef, type FC } from "react";
import type { DisplayChip } from "@aomi-labs/client";
import { CaretRightIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { pairMoves } from "@aomi-labs/client/trace";
import { plural } from "@/lib/format";
import { TracePill } from "./tool-chip";
import { useTraceAttribution } from "./trace-attribution";
import { traceIcon } from "./trace-icons";
import { StepIcon, Swap, useFlip, useJustDone } from "./trace-motion";
import { usePillFit } from "./use-pill-fit";

/** A long run shows its newest steps. */
const BARS = 8;

/** Shared disclosure line for grouped steps and individual delegated runs. */
export const TraceLine: FC<{
  /** The line. A new one rolls in where the old one was. */
  lineId: string;
  /** Whose chips these are, when the line outlives its steps. */
  chipsId?: string;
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
  /** One bar a step, in place of the count: whether each is done. */
  bars?: readonly boolean[];
  agent?: { label: string; status: string };
}> = ({
  lineId,
  chipsId = lineId,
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
  bars,
  agent,
}) => {
  const { packages } = useTraceAttribution();
  const Icon = traceIcon(icon, packages);
  const firstKey = useRef(chipsId);
  const finished = useJustDone(lineId, running) && !failed;
  const pills = pairMoves(chips);
  const flip = useFlip<HTMLButtonElement>();
  const fit = usePillFit(
    flip,
    chipsId,
    heading,
    // A pair is as important as what it brings.
    pills.map((pill) => ("kind" in pill ? pill : pill[1])),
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
          <StepIcon done={finished}>
            <Icon
              className={cn(
                "block size-4 shrink-0",
                agent && "aui-working-agent-bot",
              )}
            />
          </StepIcon>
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
          key={chipsId}
          ref={fit.pills}
          data-testid="trace-burst-chips"
          className={cn(
            "flex shrink-0 items-center gap-1.5",
            (icon === "glyph:package" || failed) &&
              "max-w-[50%] [&>*]:shrink-0",
          )}
        >
          {pills.map((pill, index) => (
            <TracePill
              key={index}
              pill={pill}
              index={index}
              inControl
              animate={animate && chipsId !== firstKey.current}
            />
          ))}
        </span>
      )}
      {bars && bars.length > 0 && (
        <span
          data-flip="count"
          title={plural(bars.length, "step")}
          className="flex shrink-0 gap-[3px]"
        >
          <span className="sr-only">{plural(bars.length, "step")}</span>
          {bars.map((done, index) =>
            index < bars.length - BARS ? null : (
              <span key={index} data-done={done} className="aui-step-bar" />
            ),
          )}
        </span>
      )}
      {!bars && count > 1 && (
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
