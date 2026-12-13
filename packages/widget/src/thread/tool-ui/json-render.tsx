"use client";

import { Fragment, useState, type ReactNode } from "react";
import { dataTable } from "@/ui/aomi/data-table";
import { NavigationTab } from "@/ui/aomi/navigation-tab";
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
  const [active, setActive] = useState(0);
  return (
    <>
      <div
        role="tablist"
        className="border-aomi-border flex flex-wrap gap-1 border-b pb-2"
      >
        {tabs.map(({ label }, i) => (
          <NavigationTab
            key={i}
            role="tab"
            active={i === active}
            aria-selected={i === active}
            onClick={() => setActive(i)}
          >
            {label}
          </NavigationTab>
        ))}
      </div>
      <div role="tabpanel" className="pt-2">
        {tabs[active]?.content}
      </div>
    </>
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
    <div className="flex flex-col gap-2">
      {asString(props.title)}
      {items.map(({ label, value, display }, i) => (
        <div key={i}>
          <div className="type-meta flex justify-between gap-2">
            <span>{label}</span>
            <span className="tabular-nums">{display}</span>
          </div>
          <div className="bg-aomi-raised h-2 overflow-hidden rounded-full">
            <div
              className="bg-aomi-action-primary h-full"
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
          <div className="flex flex-col gap-3">
            {asString(props.title)}
            {rows(node.children).map((child, i) => (
              <Fragment key={i}>{render(child)}</Fragment>
            ))}
          </div>
        );
      case "Badge":
      case "Callout":
      case "Text":
        return (
          <div className="type-meta whitespace-pre-wrap">
            <strong>{asString(props.title)}</strong>
            {text(props.content ?? props.body ?? props.label)}
          </div>
        );
      case "Metric":
        return (
          <div>
            <div className="text-aomi-muted type-label">
              {asString(props.label)}
            </div>
            <strong className="tabular-nums">{text(props.value)}</strong>{" "}
            <span className="type-meta">
              {text(props.change ?? props.delta)}
            </span>
          </div>
        );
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
    <section
      data-tool-ui="display"
      className="rounded-card border-aomi-border bg-aomi-surface my-2 overflow-hidden border"
    >
      <header className="border-aomi-border bg-aomi-raised flex items-center justify-between gap-2 border-b px-3.5 py-2">
        <span className="type-row truncate font-medium">
          {title ?? "Overview"}
        </span>
        <span className="text-aomi-muted type-label shrink-0">
          Generated view
        </span>
      </header>
      <div className="p-3.5">{content}</div>
    </section>
  ) : null;
}
