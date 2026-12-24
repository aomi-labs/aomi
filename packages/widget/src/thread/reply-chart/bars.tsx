"use client";

import { useState, type CSSProperties } from "react";

import { cn } from "@/lib/cn";
import { Segmented } from "@/ui/aomi/segmented";

import { formatValue, yearlyGain } from "./format";
import type { BarChart, Metric } from "@aomi-labs/client/trace";
import { rowName, type Label } from "./pie";
import { HATCH, TONE } from "./tones";

const SUBTITLE: Record<Metric, string> = {
  usd: "USD value",
  pct: "Percentage",
  apy: "Annual percentage yield",
};

type View = "rate" | "yearly";

const VIEWS = [
  { value: "rate", label: "APY" },
  { value: "yearly", label: "Yearly USD" },
] as const;

/**
 * Named amounts in one unit, largest first, each bar measured from zero.
 * Rows stack by default. `vertical` stands them up as columns where the
 * container has room. A negative value runs left of a shared zero line in
 * the same colour: the sign is in the label, not the hue.
 *
 * An APY chart with a stated principal adds the one-year USD estimate.
 */
export function Bars({ chart, label }: { chart: BarChart; label: Label }) {
  const { rows, metric, principal, vertical } = chart;
  const [view, setView] = useState<View>("rate");
  const projected = view === "yearly" ? principal : undefined;

  const high = Math.max(0, ...rows.map((row) => row.value));
  const low = Math.min(0, ...rows.map((row) => row.value));
  const range = high - low;
  // Hatch a typed benchmark only where it sits beside saved values.
  const mixed = rows.some((row) => row.sourced);

  return (
    <>
      <div className="text-aomi-muted type-meta flex flex-wrap items-center justify-between gap-2">
        <span>
          {projected !== undefined
            ? `One year on ${formatValue(Number(projected), "usd")}`
            : SUBTITLE[metric]}
        </span>
        {principal !== undefined ? (
          <Segmented<View>
            label="Shown as"
            size="sm"
            value={view}
            onChange={setView}
            options={VIEWS}
          />
        ) : null}
      </div>
      <ul
        className={cn(
          "m-0 flex list-none flex-col p-0",
          vertical &&
            "@[32rem]:flex-row @[32rem]:justify-evenly @[32rem]:gap-3",
        )}
      >
        {rows.map((row, index) => (
          <li
            key={row.id}
            style={
              {
                "--start": `${((Math.min(row.value, 0) - low) / range) * 100}%`,
                "--size": `${(Math.abs(row.value) / range) * 100}%`,
                "--rise": row.value / range,
              } as CSSProperties
            }
            className={cn(
              "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-2",
              vertical &&
                "@[32rem]:min-w-0 @[32rem]:flex-1 @[32rem]:grid-cols-1 @[32rem]:grid-rows-[168px_auto] @[32rem]:justify-items-center @[32rem]:py-0",
            )}
          >
            <span
              className={cn(
                "type-row flex min-w-0 items-center gap-1.5 break-words",
                vertical && "@[32rem]:row-start-2 @[32rem]:text-center",
              )}
            >
              {rowName(row, label)}
            </span>
            <b
              className={cn(
                "type-row type-figure font-medium",
                vertical &&
                  "@[32rem]:col-start-1 @[32rem]:row-start-1 @[32rem]:mb-[calc(var(--rise)*140px+6px)] @[32rem]:self-end",
              )}
            >
              {projected !== undefined
                ? yearlyGain(projected, row.text)
                : formatValue(row.value, metric, true)}
            </b>
            <span
              aria-hidden
              className={cn(
                "bg-aomi-surface rounded-check relative col-span-2 block h-[9px] overflow-hidden",
                vertical &&
                  "@[32rem]:border-aomi-border @[32rem]:col-span-1 @[32rem]:col-start-1 @[32rem]:row-start-1 @[32rem]:flex @[32rem]:h-full @[32rem]:w-full @[32rem]:items-end @[32rem]:justify-center @[32rem]:rounded-none @[32rem]:border-b @[32rem]:bg-transparent",
              )}
            >
              <i
                style={{
                  background:
                    mixed && !row.sourced
                      ? HATCH
                      : index === 0
                        ? TONE
                        : "var(--aomi-chart-quiet)",
                }}
                className={cn(
                  "rounded-check ml-[var(--start)] block h-full w-[var(--size)]",
                  vertical &&
                    "@[32rem]:ml-0 @[32rem]:h-[calc(var(--rise)*140px)] @[32rem]:w-3/5 @[32rem]:max-w-[52px] @[32rem]:rounded-b-none",
                )}
              />
              {low < 0 ? (
                <i
                  className="bg-aomi-muted absolute inset-y-0 w-px"
                  style={{ left: `${(-low / range) * 100}%` }}
                />
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      {projected !== undefined ? (
        <p className="text-aomi-muted type-label m-0 font-normal">
          Estimated gain assumes a constant APY and a stable USD value for one
          year, before fees.
        </p>
      ) : null}
    </>
  );
}
