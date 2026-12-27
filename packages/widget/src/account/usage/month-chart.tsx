"use client";

import { cn } from "@/lib/cn";
import { formatUsd, plural } from "@/lib/format";
import { Spark } from "@/ui/aomi/spark";
import { monthDay } from "./statement-api";
import type { MonthlyStatement } from "./types";

/** A month in days, and what the money went to. */
export function MonthChart({ month }: { month: MonthlyStatement }) {
  const { daily, summary, agents } = month;
  const max = Math.max(...daily);
  const count = (of: (agent: (typeof agents)[number]) => number) =>
    agents.reduce((sum, agent) => sum + of(agent), 0);
  const turns = count((agent) => agent.model.turns);
  const calls = count((agent) => agent.tool?.calls ?? 0);
  const transactions = count((agent) => agent.outcome?.txns ?? 0);
  const kinds = [
    ["Models", "", summary.modelUsd, turns && plural(turns, "turn")],
    [
      "Tool calls",
      "opacity-60",
      summary.toolUsd,
      calls && plural(calls, "call"),
    ],
    [
      "On-chain",
      "opacity-30",
      summary.onchainUsd,
      transactions && plural(transactions, "transaction"),
    ],
  ] as const;
  return (
    <div className="@container">
      <div className="border-aomi-border bg-aomi-raised rounded-card grid gap-6 border p-4 @xl:grid-cols-[1fr_13rem]">
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="type-label text-aomi-muted flex h-4 items-center gap-2 font-normal tabular-nums">
            {max > 0 ? formatUsd(max) : null}
            <span className="border-aomi-border flex-1 border-t border-dashed" />
          </div>
          {max > 0 ? (
            <Spark
              label={`Spent each day in ${month.period.periodLabel}`}
              values={daily}
              at={(index) => monthDay(month, index)}
              format={formatUsd}
              height={108}
            />
          ) : (
            <p className="type-meta text-aomi-muted border-aomi-border grid h-20 place-items-center border-b">
              Nothing spent yet
            </p>
          )}
          <div className="type-label text-aomi-muted flex justify-between font-normal tabular-nums">
            <span>{monthDay(month, 0)}</span>
            {daily.length > 2 ? (
              <span>{monthDay(month, Math.floor(daily.length / 2))}</span>
            ) : null}
            {daily.length > 1 ? (
              <span>{monthDay(month, daily.length - 1)}</span>
            ) : null}
          </div>
        </div>
        <dl className="flex flex-col justify-between gap-3">
          {kinds.map(([name, shade, usd, detail]) => (
            <div key={name} className="flex items-start gap-2.5">
              <i
                className={cn(
                  "bg-aomi-accent rounded-check mt-1.5 size-2 shrink-0",
                  shade,
                )}
              />
              <dt className="type-control min-w-0 flex-1">
                {name}
                <span className="type-meta text-aomi-muted block">
                  {detail || "No charges"}
                </span>
              </dt>
              <dd
                className={cn(
                  "type-control font-medium tabular-nums",
                  !usd && "text-aomi-muted",
                )}
              >
                {formatUsd(usd)}
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
