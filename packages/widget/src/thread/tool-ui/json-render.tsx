"use client";

import { Fragment, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { dataTable } from "@/ui/aomi/data-table";
import { Segmented } from "@/ui/aomi/segmented";
import { Tag } from "@/ui/aomi/status-pill";
import { planCard } from "./plan-card";
import { asFiniteNumber, asRecord, asString, parseRecord } from "./types";

function rows(raw: unknown): unknown[] {
  return Array.isArray(raw) ? raw : [];
}

function text(value: unknown) {
  return typeof value === "number" || typeof value === "boolean"
    ? String(value)
    : asString(value);
}

function Tabs({ tabs }: { tabs: { label: string; content: ReactNode }[] }) {
  const [active, setActive] = useState("0");
  return (
    <div className="flex flex-col items-start gap-3">
      <Segmented
        label="View"
        value={active}
        onChange={setActive}
        options={tabs.map(({ label }, i) => ({ value: String(i), label }))}
      />
      <div className="w-full">{tabs[Number(active)]?.content}</div>
    </div>
  );
}

function table(props: Record<string, unknown>) {
  const columns = rows(props.columns).flatMap((raw) => {
    const col = asRecord(raw);
    const key = asString(raw) ?? asString(col?.key);
    return key ? [{ key, label: asString(col?.label) ?? key }] : [];
  });
  if (!columns.length) return null;
  return (
    <div className={dataTable.frame}>
      <table className={dataTable.table}>
        <thead className={dataTable.head}>
          <tr>
            {columns.map((col) => (
              <th key={col.key} scope="col" className={dataTable.th}>
                {col.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className={dataTable.body}>
          {rows(props.rows).map((row, i) => (
            <tr key={i}>
              {columns.map(({ key }, index) => (
                <td key={key} className={dataTable.td}>
                  {text(
                    Array.isArray(row) ? row[index] : asRecord(row)?.[key],
                  ) ?? "—"}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function barChart(props: Record<string, unknown>) {
  const items = rows(props.items ?? props.data).flatMap((raw) => {
    const item = asRecord(raw);
    const label = asString(item?.label);
    const value = asFiniteNumber(item?.value);
    return label && value !== undefined
      ? [
          {
            label,
            value,
            display: text(item?.displayValue) ?? text(item?.value),
          },
        ]
      : [];
  });
  if (!items.length) return null;
  const max =
    items.reduce(
      (largest, item) => Math.max(largest, Math.abs(item.value)),
      0,
    ) || 1;
  return (
    <div className="flex flex-col gap-2.5">
      {asString(props.title)}
      {items.map(({ label, value, display }, i) => (
        <div key={i} className="grid gap-1">
          <div className="flex justify-between gap-2">
            <span>{label}</span>
            <span className="type-row tabular-nums">{display}</span>
          </div>
          <div className="bg-aomi-surface rounded-chip h-5 overflow-hidden">
            <div
              className="bg-aomi-accent rounded-chip h-full"
              style={{ width: (Math.abs(value) / max) * 100 + "%" }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

export function displayUi(
  spec: Record<string, unknown> | null,
  title?: string,
) {
  const elements = parseRecord(spec?.elements);
  if (!elements || Object.keys(elements).length > 64) return null;
  // Expand each ID once, including inactive tabs. Old results may contain cycles.
  const seen = new Set<string>();
  function render(id: unknown): ReactNode {
    if (
      typeof id !== "string" ||
      seen.has(id) ||
      !elements ||
      !Object.hasOwn(elements, id)
    )
      return null;
    seen.add(id);
    const node = asRecord(elements[id]);
    const props = asRecord(node?.props) ?? {};
    switch (node?.type) {
      case "Grid":
      case "Card":
      case "Stack":
        return (
          <div className={layout[node.type]}>
            {props.title != null && (
              <p className="type-row col-span-full">{asString(props.title)}</p>
            )}
            {rows(node.children).map((child, i) => (
              <Fragment key={i}>{render(child)}</Fragment>
            ))}
          </div>
        );
      case "Badge":
        return <Tag>{text(props.label ?? props.content)}</Tag>;
      case "Callout":
      case "Text":
        return (
          <div
            className={cn(
              "type-body whitespace-pre-wrap",
              node.type === "Callout" &&
                "bg-aomi-surface rounded-card px-4 py-3.5",
            )}
          >
            <strong className="block">{asString(props.title)}</strong>
            {text(props.content ?? props.body ?? props.label)}
          </div>
        );
      case "Metric": {
        const change = text(props.change ?? props.delta);
        return (
          <div className="bg-aomi-surface rounded-card grid gap-0.5 px-4 py-3.5">
            <span className="text-aomi-muted">{asString(props.label)}</span>
            <strong className="type-title tabular-nums">
              {text(props.value)}
            </strong>
            {change && (
              <span
                className={cn(
                  "tabular-nums",
                  /^\+/.test(change)
                    ? "text-aomi-success"
                    : /^[-−]/.test(change) && "text-aomi-danger",
                )}
              >
                {change}
              </span>
            )}
          </div>
        );
      }
      case "Table":
        return table(props);
      case "BarChart":
        return barChart(props);
      case "Plan":
        return planCard(props);
      case "Tabs": {
        const tabs = rows(props.tabs).flatMap((raw) => {
          const tab = asRecord(raw);
          const label = asString(tab?.label);
          const content = render(tab?.child);
          return label && content ? [{ label, content }] : [];
        });
        return tabs.length ? <Tabs tabs={tabs} /> : null;
      }
      default:
        return null;
    }
  }
  const content = render(spec?.root);
  return content ? (
    <section data-tool-ui="display" className="type-meta my-2 grid gap-3">
      <p className="type-section">{title ?? "Overview"}</p>
      {content}
    </section>
  ) : null;
}

const layout: Record<string, string> = {
  Stack: "flex flex-col gap-3",
  Grid: "grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-2",
  Card: "bg-aomi-surface rounded-card flex flex-col gap-2 px-4 py-3.5",
};
