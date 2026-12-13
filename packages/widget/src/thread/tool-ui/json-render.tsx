"use client";

import { NavigationTab } from "@/ui/aomi/navigation-tab";
import { parseSteps, StepList, PlanCard } from "./plan-card";
import { cn } from "@/lib/cn";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { type FC, type ReactNode, useCallback, useState } from "react";
import {
  CheckCircleIcon,
  CheckIcon,
  CopyIcon,
  InfoIcon,
  SparkleIcon,
  WarningCircleIcon,
  WarningIcon,
} from "@/icons/ui-icons";
import {
  asFiniteNumber,
  asRecord,
  parseRecord,
  asString,
  parseToolPayload,
  type ParseResult,
  type ToolUiRendererProps,
} from "./types";

const MAX_RENDER_DEPTH = 12;
const MAX_ELEMENTS = 64;

const JSON_RENDER_CATALOG_TYPES = new Set([
  "Stack",
  "Grid",
  "Card",
  "Text",
  "Metric",
  "Badge",
  "Callout",
  "Table",
  "BarChart",
  "Tabs",
  "Stepper",
  "Plan",
  "KeyValue",
  "Copyable",
  "Divider",
] as const);

type CatalogComponentType =
  typeof JSON_RENDER_CATALOG_TYPES extends Set<infer T> ? T : never;

type JsonRenderElement = {
  type: CatalogComponentType;
  props: Record<string, unknown>;
  children: string[];
};

type JsonRenderSpec = {
  title?: string;
  root: string;
  elements: Record<string, JsonRenderElement>;
};

export function parsePresentUi(
  part: ToolCallMessagePart,
): ParseResult<JsonRenderSpec> {
  const source = parseToolPayload(part);
  if (!source) return { success: false };

  const root = asString(source.root)?.trim();
  const rawElements = parseRecord(source.elements);
  if (!root || !rawElements) return { success: false };

  const entries = Object.entries(rawElements);
  if (entries.length === 0 || entries.length > MAX_ELEMENTS) {
    return { success: false };
  }

  const elements: Record<string, JsonRenderElement> = {};
  for (const [id, raw] of entries) {
    const rec = asRecord(raw);
    const kind = asString(rec?.type);
    if (
      !rec ||
      !kind ||
      !JSON_RENDER_CATALOG_TYPES.has(kind as CatalogComponentType)
    ) {
      continue;
    }
    const props = asRecord(rec.props) ?? {};
    const children = Array.isArray(rec.children)
      ? rec.children.filter((c): c is string => typeof c === "string")
      : [];
    elements[id] = {
      type: kind as CatalogComponentType,
      props,
      children,
    };
  }

  if (!Object.hasOwn(elements, root)) return { success: false };

  return {
    success: true,
    data: {
      title: asString(source.title)?.trim() || undefined,
      root,
      elements,
    },
  };
}

function list(...values: unknown[]): unknown[] {
  return values.find(Array.isArray) ?? [];
}

const CopyableRow: FC<{ label?: string; value: string }> = ({
  label,
  value,
}) => {
  const [copied, setCopied] = useState(false);
  const handleCopy = useCallback(() => {
    void navigator.clipboard?.writeText(value).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }, [value]);

  return (
    <div className="rounded-control border-aomi-border bg-aomi-raised flex items-center justify-between gap-2 border px-2.5 py-1.5">
      <div className="min-w-0">
        {label ? (
          <div className="text-aomi-muted type-label">{label}</div>
        ) : null}
        <code className="text-aomi-fg type-meta block truncate font-mono">
          {value}
        </code>
      </div>
      <button
        type="button"
        aria-label={copied ? "Copied" : `Copy ${label ?? "value"}`}
        onClick={handleCopy}
        className="rounded-control text-aomi-muted hover:text-aomi-fg shrink-0 p-1 transition-colors"
      >
        {copied ? (
          <CheckIcon className="text-aomi-success size-3.5" />
        ) : (
          <CopyIcon className="size-3.5" />
        )}
      </button>
    </div>
  );
};

type TabSpec = { id: string; label: string; child: string };

const TabsNode: FC<{
  tabs: TabSpec[];
  renderChild: (id: string) => ReactNode;
}> = ({ tabs, renderChild }) => {
  const [activeId, setActiveId] = useState(tabs[0]?.id ?? "");
  const activeTab = tabs.find((t) => t.id === activeId) ?? tabs[0];
  if (!activeTab) return null;

  return (
    <div className="flex flex-col gap-2.5">
      <div
        role="tablist"
        className="border-aomi-border flex flex-wrap gap-1 border-b pb-2"
      >
        {tabs.map((tab) => {
          const selected = tab.id === activeTab.id;
          return (
            <NavigationTab
              key={tab.id}
              role="tab"
              active={selected}
              aria-selected={selected}
              onClick={() => setActiveId(tab.id)}
            >
              {tab.label}
            </NavigationTab>
          );
        })}
      </div>
      <div role="tabpanel">{renderChild(activeTab.child)}</div>
    </div>
  );
};

function toneClasses(tone: string | undefined): string {
  switch (tone) {
    case "positive":
    case "success":
      return "border-aomi-success-line bg-aomi-success-tint text-aomi-success";
    case "negative":
    case "danger":
      return "border-aomi-danger-line bg-aomi-danger-tint text-aomi-danger";
    case "warning":
      return "border-aomi-warning-line bg-aomi-warning-tint text-aomi-warning";
    default:
      return "border-aomi-border bg-aomi-raised text-aomi-muted";
  }
}

function renderNode(
  id: string,
  elements: Record<string, JsonRenderElement>,
  ancestors: ReadonlySet<string>,
): ReactNode {
  if (ancestors.size > MAX_RENDER_DEPTH || ancestors.has(id)) return null;
  if (!Object.hasOwn(elements, id)) return null;
  const el = elements[id];
  const nextAncestors = new Set(ancestors);
  nextAncestors.add(id);

  const renderChild = (childId: string) =>
    renderNode(childId, elements, nextAncestors);
  const renderChildren = () =>
    el.children.map((childId) => (
      <span key={childId} className="contents">
        {renderChild(childId)}
      </span>
    ));

  const props = el.props;

  switch (el.type) {
    case "Stack": {
      const horizontal = asString(props.direction) === "horizontal";
      return (
        <div
          className={cn(
            "flex gap-2.5",
            horizontal ? "flex-row flex-wrap items-stretch" : "flex-col",
          )}
        >
          {renderChildren()}
        </div>
      );
    }

    case "Grid": {
      const cols = asFiniteNumber(props.columns) ?? 2;
      const gridCols =
        cols >= 4
          ? "grid-cols-2 sm:grid-cols-4"
          : cols === 3
            ? "grid-cols-1 sm:grid-cols-3"
            : cols === 1
              ? "grid-cols-1"
              : "grid-cols-1 sm:grid-cols-2";
      return (
        <div className={cn("grid gap-2.5", gridCols)}>{renderChildren()}</div>
      );
    }

    case "Card": {
      const title = asString(props.title);
      const subtitle = asString(props.subtitle);
      return (
        <div className="rounded-control border-aomi-border bg-aomi-raised flex flex-col gap-2 border p-3">
          {title || subtitle ? (
            <div>
              {title ? (
                <div className="text-aomi-fg type-row font-medium">{title}</div>
              ) : null}
              {subtitle ? (
                <div className="text-aomi-muted type-meta">{subtitle}</div>
              ) : null}
            </div>
          ) : null}
          {renderChildren()}
        </div>
      );
    }

    case "Text": {
      const content = asString(props.content) ?? asString(props.text) ?? "";
      const variant = asString(props.variant);
      if (!content) return null;
      return (
        <p
          className={cn(
            variant === "heading"
              ? "text-aomi-fg type-row font-semibold"
              : variant === "muted"
                ? "text-aomi-muted type-meta"
                : "text-aomi-fg type-meta",
          )}
        >
          {content}
        </p>
      );
    }

    case "Metric": {
      const label = asString(props.label) ?? "";
      const value =
        asString(props.value) ??
        (typeof props.value === "number" && Number.isFinite(props.value)
          ? String(props.value)
          : "");
      const change = asString(props.change) ?? asString(props.delta);
      const tone = asString(props.tone);
      if (!label && !value) return null;
      return (
        <div className="rounded-control border-aomi-border bg-aomi-surface flex flex-col gap-0.5 border px-3 py-2.5">
          <span className="text-aomi-muted type-meta">{label}</span>
          <div className="flex items-baseline gap-2">
            <span className="text-aomi-fg type-section font-semibold tabular-nums">
              {value}
            </span>
            {change ? (
              <span
                className={cn(
                  "type-label font-medium tabular-nums",
                  tone === "positive"
                    ? "text-aomi-success"
                    : tone === "negative"
                      ? "text-aomi-danger"
                      : "text-aomi-muted",
                )}
              >
                {change}
              </span>
            ) : null}
          </div>
        </div>
      );
    }

    case "Badge": {
      const label = asString(props.label) ?? asString(props.text);
      if (!label) return null;
      return (
        <span
          className={cn(
            "type-label inline-flex w-fit items-center rounded-full border px-2 py-0.5 font-medium",
            toneClasses(asString(props.tone)),
          )}
        >
          {label}
        </span>
      );
    }

    case "Callout": {
      const title = asString(props.title);
      const body =
        asString(props.body) ??
        asString(props.content) ??
        asString(props.message) ??
        "";
      const tone = asString(props.tone);
      const Icon =
        tone === "danger"
          ? WarningCircleIcon
          : tone === "warning"
            ? WarningIcon
            : tone === "success"
              ? CheckCircleIcon
              : InfoIcon;
      return (
        <div
          className={cn(
            "rounded-control type-meta flex items-start gap-2 border px-3 py-2",
            toneClasses(tone),
          )}
        >
          <Icon className="mt-0.5 size-4 shrink-0" />
          <div className="min-w-0">
            {title ? <div className="font-semibold">{title}</div> : null}
            {body ? <div>{body}</div> : null}
          </div>
        </div>
      );
    }

    case "Table": {
      const columns = list(props.columns)
        .map((c) => {
          if (typeof c === "string") return { key: c, label: c };
          const rec = asRecord(c);
          const key = asString(rec?.key) ?? asString(rec?.id);
          const label = asString(rec?.label) ?? key;
          return key && label ? { key, label } : null;
        })
        .filter((c) => c !== null);
      const rows = list(props.rows, props.data);
      if (columns.length === 0) return null;
      return (
        <div className="rounded-control border-aomi-border overflow-x-auto border">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-aomi-border bg-aomi-raised border-b">
                {columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className="text-aomi-muted type-meta whitespace-nowrap px-3 py-1.5 font-medium"
                  >
                    {col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((rawRow, rIdx) => {
                const rowRec = asRecord(rawRow);
                return (
                  <tr
                    key={rIdx}
                    className="border-aomi-border border-b last:border-b-0"
                  >
                    {columns.map((col, cIdx) => {
                      const cell = Array.isArray(rawRow)
                        ? rawRow[cIdx]
                        : rowRec?.[col.key];
                      return (
                        <td
                          key={col.key}
                          className="text-aomi-fg type-meta px-3 py-1.5 tabular-nums"
                        >
                          {cell === undefined || cell === null
                            ? "—"
                            : String(cell)}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      );
    }

    case "BarChart": {
      const title = asString(props.title);
      const items = list(props.items, props.data)
        .map((raw) => {
          const rec = asRecord(raw);
          const label =
            asString(rec?.label) ??
            asString(rec?.name) ??
            asString(rec?.category);
          const value = asFiniteNumber(rec?.value);
          if (!label || value === undefined) return null;
          return {
            label,
            value,
            displayValue:
              asString(rec?.displayValue) ??
              asString(rec?.display_value) ??
              String(value),
          };
        })
        .filter((item) => item !== null);
      if (items.length === 0) return null;
      const max = Math.max(...items.map((item) => Math.abs(item.value)), 1);
      return (
        <div className="flex flex-col gap-2">
          {title ? (
            <div className="text-aomi-fg type-meta font-medium">{title}</div>
          ) : null}
          {items.map((item) => {
            const pct = Math.max(
              4,
              Math.round((Math.abs(item.value) / max) * 100),
            );
            return (
              <div key={item.label} className="flex flex-col gap-1">
                <div className="type-meta flex items-center justify-between gap-2">
                  <span className="text-aomi-fg truncate">{item.label}</span>
                  <span className="text-aomi-fg shrink-0 font-medium tabular-nums">
                    {item.displayValue}
                  </span>
                </div>
                <div className="bg-aomi-raised h-2 w-full overflow-hidden rounded-full">
                  <div
                    className="bg-aomi-action-primary h-full rounded-full"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      );
    }

    case "Tabs": {
      const tabs = list(props.tabs)
        .map((raw, idx) => {
          const rec = asRecord(raw);
          const label = asString(rec?.label);
          const child = asString(rec?.child);
          if (!label || !child) return null;
          return { id: asString(rec?.id) ?? `tab-${idx}`, label, child };
        })
        .filter((t) => t !== null);
      if (tabs.length === 0) return null;
      return <TabsNode tabs={tabs} renderChild={renderChild} />;
    }

    case "Plan": {
      const title = asString(props.title);
      const steps = parseSteps(list(props.steps));
      return title && steps.length ? (
        <PlanCard
          data={{ title, steps, description: asString(props.description) }}
        />
      ) : null;
    }

    case "Stepper": {
      const steps = parseSteps(list(props.steps, props.items));
      return steps.length ? <StepList steps={steps} /> : null;
    }

    case "KeyValue": {
      const items = list(props.items, props.entries, props.data)
        .map((raw) => {
          const rec = asRecord(raw);
          const label = asString(rec?.label) ?? asString(rec?.key);
          const value = rec?.value;
          if (!label || value === undefined || value === null) return null;
          return {
            label,
            value: String(value),
            mono: rec?.mono === true,
          };
        })
        .filter((item) => item !== null);
      if (items.length === 0) return null;
      return (
        <dl className="divide-aomi-border rounded-control border-aomi-border bg-aomi-surface divide-y border">
          {items.map((item) => (
            <div
              key={item.label}
              className="type-meta flex items-center justify-between gap-3 px-3 py-1.5"
            >
              <dt className="text-aomi-muted">{item.label}</dt>
              <dd
                className={cn(
                  "text-aomi-fg truncate font-medium tabular-nums",
                  item.mono && "font-mono",
                )}
              >
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      );
    }

    case "Copyable": {
      const value = asString(props.value);
      if (!value) return null;
      return <CopyableRow label={asString(props.label)} value={value} />;
    }

    case "Divider":
      return <hr className="border-aomi-border" />;
  }
}

export const AomiJsonRender: FC<ToolUiRendererProps<JsonRenderSpec>> = ({
  data,
}) => {
  return (
    <div
      data-tier="2-json-render"
      data-tool-ui="present_ui"
      className="aui-json-render rounded-card border-aomi-border bg-aomi-surface my-2 overflow-hidden border"
    >
      <div className="border-aomi-border bg-aomi-raised flex items-center justify-between gap-2 border-b px-3.5 py-2">
        <span className="text-aomi-fg type-row truncate font-medium">
          {data.title ?? "Overview"}
        </span>
        <span
          role="status"
          className="border-aomi-border bg-aomi-surface text-aomi-muted type-label inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 font-medium"
        >
          <SparkleIcon className="size-3" />
          Generated view
        </span>
      </div>
      <div className="p-3.5">
        {renderNode(data.root, data.elements, new Set())}
      </div>
    </div>
  );
};
