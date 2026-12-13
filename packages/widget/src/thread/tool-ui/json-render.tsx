"use client";

import { cn } from "@/lib/cn";
import type { ToolCallMessagePart } from "@assistant-ui/react";
import { type FC, type ReactNode, useCallback, useState } from "react";
import {
  CheckCircleIcon,
  CheckIcon,
  CircleIcon,
  CircleNotchIcon,
  CopyIcon,
  InfoIcon,
  MinusIcon,
  SparkleIcon,
  WarningCircleIcon,
  WarningIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import {
  asFiniteNumber,
  asRecord,
  asString,
  parseToolArgsRecord,
  parseToolResultRecord,
  type ParseResult,
  type ToolUiRendererProps,
} from "./types";

const MAX_RENDER_DEPTH = 12;
const MAX_ELEMENTS = 64;

export const JSON_RENDER_CATALOG_TYPES = new Set([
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
  "KeyValue",
  "Copyable",
  "Divider",
] as const);

export type CatalogComponentType =
  typeof JSON_RENDER_CATALOG_TYPES extends Set<infer T> ? T : never;

export type JsonRenderElement = {
  type: CatalogComponentType;
  props: Record<string, unknown>;
  children: string[];
};

export type JsonRenderSpec = {
  title?: string;
  summaryMarkdown?: string;
  root: string;
  elements: Record<string, JsonRenderElement>;
};

export function parsePresentUi(
  part: ToolCallMessagePart,
): ParseResult<JsonRenderSpec> {
  if (part.isError) return { success: false };
  const source = parseToolResultRecord(part) ?? parseToolArgsRecord(part);
  if (!source) return { success: false };

  const root = asString(source.root)?.trim();
  let rawElements = asRecord(source.elements);
  if (!rawElements && typeof source.elements === "string") {
    try {
      rawElements = asRecord(JSON.parse(source.elements));
    } catch {
      rawElements = null;
    }
  }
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
      summaryMarkdown: asString(source.summary_markdown)?.trim() || undefined,
      root,
      elements,
    },
  };
}

// =============================================================================
// Catalog Primitives (Aomi-skinned, read-only, zero wallet/signing access)
// =============================================================================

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
    <div className="flex items-center justify-between gap-2 rounded-control border border-aomi-border bg-aomi-raised/60 px-2.5 py-1.5">
      <div className="min-w-0">
        {label ? (
          <div className="text-aomi-muted text-[11px]">{label}</div>
        ) : null}
        <code className="block truncate font-mono text-aomi-fg type-meta">
          {value}
        </code>
      </div>
      <button
        type="button"
        aria-label={copied ? "Copied" : `Copy ${label ?? "value"}`}
        onClick={handleCopy}
        className="shrink-0 rounded-control p-1 text-aomi-muted transition-colors hover:text-aomi-fg"
      >
        {copied ? (
          <CheckIcon className="size-3.5 text-aomi-success" />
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
        className="flex flex-wrap gap-1 border-b border-aomi-border pb-2"
      >
        {tabs.map((tab) => {
          const selected = tab.id === activeTab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveId(tab.id)}
              className={cn(
                "rounded-control px-2.5 py-1 font-medium type-meta transition-colors",
                selected
                  ? "bg-aomi-fg text-aomi-bg"
                  : "bg-aomi-raised text-aomi-muted hover:text-aomi-fg",
              )}
            >
              {tab.label}
            </button>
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
      return "border-aomi-success/40 bg-aomi-success/10 text-aomi-success";
    case "negative":
    case "danger":
      return "border-aomi-danger/40 bg-aomi-danger/10 text-aomi-danger";
    case "warning":
      return "border-aomi-warning/40 bg-aomi-warning/10 text-aomi-warning";
    default:
      return "border-aomi-border bg-aomi-raised text-aomi-muted";
  }
}

function renderNode(
  id: string,
  elements: Record<string, JsonRenderElement>,
  depth: number,
  ancestors: ReadonlySet<string>,
): ReactNode {
  if (depth > MAX_RENDER_DEPTH || ancestors.has(id)) return null;
  if (!Object.hasOwn(elements, id)) return null;
  const el = elements[id];
  const nextAncestors = new Set(ancestors);
  nextAncestors.add(id);

  const renderChild = (childId: string) =>
    renderNode(childId, elements, depth + 1, nextAncestors);
  const childNodes = el.children.map((childId) => (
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
          {childNodes}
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
      return <div className={cn("grid gap-2.5", gridCols)}>{childNodes}</div>;
    }

    case "Card": {
      const title = asString(props.title);
      const subtitle = asString(props.subtitle);
      return (
        <div className="flex flex-col gap-2 rounded-control border border-aomi-border bg-aomi-raised/40 p-3">
          {title || subtitle ? (
            <div>
              {title ? (
                <div className="font-medium text-aomi-fg type-row">{title}</div>
              ) : null}
              {subtitle ? (
                <div className="text-aomi-muted type-meta">{subtitle}</div>
              ) : null}
            </div>
          ) : null}
          {childNodes}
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
              ? "font-semibold text-aomi-fg type-row"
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
        <div className="flex flex-col gap-0.5 rounded-control border border-aomi-border bg-aomi-surface px-3 py-2.5">
          <span className="text-aomi-muted type-meta">{label}</span>
          <div className="flex items-baseline gap-2">
            <span className="font-semibold tabular-nums text-aomi-fg text-base">
              {value}
            </span>
            {change ? (
              <span
                className={cn(
                  "font-medium tabular-nums text-[11px]",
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
            "inline-flex w-fit items-center rounded-full border px-2 py-0.5 font-medium text-[11px]",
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
            "flex items-start gap-2 rounded-control border px-3 py-2 type-meta",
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
      const columns = Array.isArray(props.columns)
        ? props.columns
            .map((c) => {
              if (typeof c === "string") return { key: c, label: c };
              const rec = asRecord(c);
              const key = asString(rec?.key) ?? asString(rec?.id);
              const label = asString(rec?.label) ?? key;
              return key && label ? { key, label } : null;
            })
            .filter((c): c is { key: string; label: string } => c !== null)
        : [];
      const rows = Array.isArray(props.rows)
        ? props.rows
        : Array.isArray(props.data)
          ? props.data
          : [];
      if (columns.length === 0) return null;
      return (
        <div className="overflow-x-auto rounded-control border border-aomi-border">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-aomi-border bg-aomi-raised/60">
                {columns.map((col) => (
                  <th
                    key={col.key}
                    scope="col"
                    className="whitespace-nowrap px-3 py-1.5 font-medium text-aomi-muted type-meta"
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
                    className="border-b border-aomi-border/60 last:border-b-0"
                  >
                    {columns.map((col, cIdx) => {
                      const cell = Array.isArray(rawRow)
                        ? rawRow[cIdx]
                        : rowRec?.[col.key];
                      return (
                        <td
                          key={col.key}
                          className="px-3 py-1.5 tabular-nums text-aomi-fg type-meta"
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
      const rawSeries = Array.isArray(props.items)
        ? props.items
        : Array.isArray(props.data)
          ? props.data
          : [];
      const title = asString(props.title);
      const items = rawSeries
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
        .filter(
          (
            item,
          ): item is { label: string; value: number; displayValue: string } =>
            item !== null,
        );
      if (items.length === 0) return null;
      const max = Math.max(...items.map((item) => Math.abs(item.value)), 1);
      return (
        <div className="flex flex-col gap-2">
          {title ? (
            <div className="font-medium text-aomi-fg type-meta">{title}</div>
          ) : null}
          {items.map((item) => {
            const pct = Math.max(4, Math.round((Math.abs(item.value) / max) * 100));
            return (
              <div key={item.label} className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2 type-meta">
                  <span className="truncate text-aomi-fg">{item.label}</span>
                  <span className="shrink-0 font-medium tabular-nums text-aomi-fg">
                    {item.displayValue}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-aomi-raised">
                  <div
                    className="h-full rounded-full bg-aomi-fg/80"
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
      const tabs = Array.isArray(props.tabs)
        ? props.tabs
            .map((raw, idx) => {
              const rec = asRecord(raw);
              const label = asString(rec?.label);
              const child = asString(rec?.child);
              if (!label || !child) return null;
              return { id: asString(rec?.id) ?? `tab-${idx}`, label, child };
            })
            .filter((t): t is TabSpec => t !== null)
        : [];
      if (tabs.length === 0) return null;
      return <TabsNode tabs={tabs} renderChild={renderChild} />;
    }

    case "Stepper": {
      const rawSteps = Array.isArray(props.steps)
        ? props.steps
        : Array.isArray(props.items)
          ? props.items
          : [];
      const steps = rawSteps
        .map((raw) => {
          const rec = asRecord(raw);
          const label = asString(rec?.label) ?? asString(rec?.title);
          if (!label) return null;
          return {
            label,
            description: asString(rec?.description) ?? asString(rec?.detail),
            status: asString(rec?.status) ?? "pending",
          };
        })
        .filter(
          (
            s,
          ): s is {
            label: string;
            description: string | undefined;
            status: string;
          } => s !== null,
        );
      if (steps.length === 0) return null;
      return (
        <ol className="flex flex-col gap-2">
          {steps.map((step, idx) => (
            <li key={`${step.label}:${idx}`} className="flex items-start gap-2">
              {step.status === "completed" ? (
                <CheckCircleIcon className="mt-0.5 size-4 shrink-0 text-aomi-success" />
              ) : step.status === "in_progress" ? (
                <CircleNotchIcon className="mt-0.5 size-4 shrink-0 animate-spin text-aomi-fg" />
              ) : step.status === "failed" ? (
                <XCircleIcon className="mt-0.5 size-4 shrink-0 text-aomi-danger" />
              ) : step.status === "skipped" ? (
                <MinusIcon className="mt-0.5 size-4 shrink-0 text-aomi-muted" />
              ) : (
                <CircleIcon className="mt-0.5 size-4 shrink-0 text-aomi-muted" />
              )}
              <div className="min-w-0">
                <div className="font-medium text-aomi-fg type-meta">
                  {step.label}
                </div>
                {step.description ? (
                  <div className="text-aomi-muted text-[11px]">
                    {step.description}
                  </div>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      );
    }

    case "KeyValue": {
      const rawItems = Array.isArray(props.items)
        ? props.items
        : Array.isArray(props.entries)
          ? props.entries
          : Array.isArray(props.data)
            ? props.data
            : [];
      const items = rawItems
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
        .filter(
          (
            item,
          ): item is { label: string; value: string; mono: boolean } =>
            item !== null,
        );
      if (items.length === 0) return null;
      return (
        <dl className="divide-y divide-aomi-border/60 rounded-control border border-aomi-border bg-aomi-surface">
          {items.map((item) => (
            <div
              key={item.label}
              className="flex items-center justify-between gap-3 px-3 py-1.5 type-meta"
            >
              <dt className="text-aomi-muted">{item.label}</dt>
              <dd
                className={cn(
                  "truncate font-medium tabular-nums text-aomi-fg",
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
      className="aui-json-render my-2 overflow-hidden rounded-card border border-aomi-border bg-aomi-surface"
    >
      <div className="flex items-center justify-between gap-2 border-b border-aomi-border bg-aomi-raised px-3.5 py-2">
        <span className="truncate font-medium text-aomi-fg type-row">
          {data.title ?? "Overview"}
        </span>
        <span
          role="status"
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-aomi-border bg-aomi-surface px-2 py-0.5 text-[10px] font-medium text-aomi-muted"
        >
          <SparkleIcon className="size-3" />
          Generated view
        </span>
      </div>
      <div className="p-3.5">
        {renderNode(data.root, data.elements, 0, new Set())}
      </div>
    </div>
  );
};
