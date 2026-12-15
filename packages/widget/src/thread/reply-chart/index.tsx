"use client";

import { useMemo, type ReactNode } from "react";

import { Bars } from "./bars";
import {
  isChartLanguage,
  parseChart,
  type Chart,
} from "@aomi-labs/client/trace";
import { Pie } from "./pie";
import { Trend } from "./trend";

export {
  isChartLanguage,
  parseChart,
  type Chart,
} from "@aomi-labs/client/trace";

export type ReplyChartProps = {
  /** The whole fence info string: `chart bar apy principal_usd=5000`. */
  language: string;
  /** The fence body: rows, or one saved series. */
  body: string;
  /** Draws a reference ID. Plain row labels are drawn here as text. */
  label: (id: string) => ReactNode;
  /** A saved scalar or series for an ID, or `undefined` when unavailable. */
  resolve: (id: string) => unknown;
};

function draw(chart: Chart, label: ReplyChartProps["label"]) {
  if (chart.kind === "pie") return <Pie chart={chart} label={label} />;
  if (chart.kind === "bar") return <Bars chart={chart} label={label} />;
  return <Trend chart={chart} label={label} />;
}

/**
 * One `chart` fence of a reply: pie, bar, line or candles. A fence that is
 * not a chart renders nothing; a chart that fails a check, or points at a
 * value that is gone, renders one plain line and never a guessed figure.
 */
export function ReplyChart({
  language,
  body,
  label,
  resolve,
}: ReplyChartProps) {
  const chart = useMemo(
    () => parseChart(language, body, resolve),
    [language, body, resolve],
  );
  if (!isChartLanguage(language)) return null;
  if (!chart)
    return (
      <p data-reply-chart="unavailable" className="text-aomi-muted type-meta">
        Chart unavailable
      </p>
    );
  return (
    <figure
      data-reply-chart={chart.kind}
      className="@container m-0 my-3 flex flex-col gap-2.5 tabular-nums"
    >
      {draw(chart, label)}
    </figure>
  );
}
