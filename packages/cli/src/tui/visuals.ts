import {
  parseChart,
  readFlow,
  type Chart,
  type FlowNode,
} from "@aomi-labs/client/trace";
import { visibleWidth } from "@earendil-works/pi-tui";
import { paint, plain } from "../trace";
import { tokenChainLabel } from "@aomi-labs/client";
import type { References } from "./references";

function plot(chart: Chart, refs: References, width: number) {
  const value = (n: string | number) =>
    chart.metric === "usd"
      ? "$" + n
      : n + "%" + (chart.metric === "apy" ? " APY" : "");
  if ("rows" in chart) {
    const names = chart.rows.map((row) =>
      row.entity ? refs.draw(row.id) : plain(row.id),
    );
    const size = Math.max(...names.map(visibleWidth));
    const span = Math.max(
      1,
      Math.min(
        32,
        width -
          size -
          4 -
          Math.max(...chart.rows.map((row) => value(row.text).length)),
      ),
    );
    const limit =
      Math.max(...chart.rows.map((row) => Math.abs(row.value))) || 1;
    const rows = chart.rows.map((row, i) => {
      const length = Math.round((span * Math.abs(row.value)) / limit);
      const bar = (row.value < 0 ? paint.red : paint.accent)("━".repeat(length));
      return (
        names[i]! +
        " ".repeat(size - visibleWidth(names[i]!) + 2) +
        bar +
        " ".repeat(span - length + 2) +
        value(row.text)
      );
    });
    if (chart.kind === "pie")
      rows.push(
        paint.dim("Total  " + value(Number(chart.total.toPrecision(12)))),
      );
    if (chart.kind === "bar" && chart.principal)
      rows.push(paint.dim("Principal  $" + chart.principal));
    return rows;
  }
  const points = chart.points;
  const low = Math.min(...points.map((p) => p.low ?? p.c)),
    high = Math.max(...points.map((p) => p.high ?? p.c));
  const date = (t: number) => new Date(t).toISOString().slice(0, 10);
  const first = points[0]!,
    last = points.at(-1)!;
  const count = Math.max(1, Math.min(width, points.length, 80));
  const line = Array.from({ length: count }, (_, i) => {
    const p =
      points[Math.round((i * (points.length - 1)) / Math.max(count - 1, 1))]!;
    return "▁▂▃▄▅▆▇█"[Math.round((7 * (p.c - low)) / (high - low || 1))];
  }).join("");
  return [
    [
      chart.entity && refs.draw(chart.entity),
      date(first.t) + " → " + date(last.t),
      value(last.c),
    ]
      .filter(Boolean)
      .join("  "),
    paint.accent(line),
    paint.dim(
      (chart.kind === "candles" ? "Close · " : "") +
        "Low " +
        value(low) +
        " · High " +
        value(high),
    ),
  ];
}

export function visual(
  lang: string,
  body: string,
  refs: References,
  width: number,
) {
  if (lang.startsWith("chart ")) {
    const chart = parseChart(lang, body, refs.resolve);
    return chart
      ? plot(chart, refs, width)
      : [paint.dim("Chart unavailable · invalid or missing data")];
  }
  if (lang !== "mermaid") return;
  const parsed = readFlow(body, refs.resolve);
  if (!parsed.ok) return [paint.dim("Diagram unavailable · " + parsed.reason)];
  const { flow, quote } = parsed;
  const label = (node: FlowNode["label"]) =>
    [
      node.parts
        ?.map((part) =>
          typeof part === "string" ? plain(part) : refs.draw(part.ref),
        )
        .join("") ?? (node.ref ? refs.draw(node.ref) : plain(node.text ?? "")),
      node.note && plain(node.note),
    ]
      .filter(Boolean)
      .join(" ");
  const nodes = new Map(
    flow.layers.flat().map((n) => {
      const stop = quote?.stops.get(n.name);
      return [
        n.name,
        stop
          ? plain(stop.amount) +
            " " +
            refs.draw(stop.entity) +
            paint.dim(" · " + plain(tokenChainLabel(stop.chain)))
          : label(n.label),
      ] as const;
    }),
  );
  const lines = flow.edges.map(
    (e) =>
      nodes.get(e.from) +
      " " +
      paint.dim(
        (e.dotted ? "┄" : "─") +
          (e.label ? " " + label(e.label) + " " : "") +
          "→",
      ) +
      " " +
      nodes.get(e.to),
  );
  if (quote?.minimumToken)
    lines.push(
      "Minimum received  " +
        plain(quote.minimumToken.amount) +
        " " +
        refs.draw(quote.minimumToken.entity),
    );
  else if (quote?.minimum)
    lines.push("Minimum received  " + plain(quote.minimum));
  return lines;
}
