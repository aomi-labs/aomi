"use client";

import { useState, type ComponentProps, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import {
  ArrowUpIcon,
  CaretRightIcon,
  CaretUpDownIcon,
  FunnelSimpleIcon,
} from "@/icons/ui-icons";
import { EmptyState } from "@/ui/aomi/empty-state";
import { ledgerTable } from "@/ui/aomi/ledger-table";
import { PillDropdown } from "@/ui/aomi/pill-dropdown";
import { SearchField } from "@/ui/aomi/search-field";
import { StatusPill, type StatusTone } from "@/ui/aomi/status-pill";

export type StateLabel = { label: string; tone?: StatusTone };
export function State({ label, tone }: StateLabel) {
  return (
    <StatusPill dot tone={tone} className="type-meta bg-transparent px-0">
      {label}
    </StatusPill>
  );
}

export function ListSearch({
  label,
  query,
  search,
}: {
  label: string;
  query: string;
  search: (query: string) => void;
}) {
  return (
    <div className="w-full max-w-56 min-w-0">
      <SearchField
        label={label}
        placeholder="Search"
        query={query}
        onQueryChange={search}
        shortcut={null}
        clearOnEscape
      />
    </div>
  );
}

export function LedgerRow({
  mark,
  name,
  description,
  detail,
  cells,
  end,
  open,
}: {
  mark: ReactNode;
  name: string;
  description: ReactNode;
  detail?: ReactNode;
  cells: ReactNode[];
  end: ReactNode;
  open: () => void;
}) {
  return (
    <button
      type="button"
      onClick={open}
      className={cn(
        cells.length > 1 ? ledgerTable.columns : ledgerTable.three,
        ledgerTable.row,
      )}
    >
      <span className="flex min-w-0 items-center gap-3">
        {mark}
        <span className="min-w-0">
          <span className="type-row text-aomi-fg block truncate font-display">
            {name}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5">
            {description}
          </span>
          {detail && (
            <span className="block truncate @[36rem]:hidden">{detail}</span>
          )}
        </span>
      </span>
      {cells.map((cell, i) => (
        <span
          key={i}
          className="hidden items-center gap-1.5 tabular-nums @[36rem]:flex"
        >
          {cell}
        </span>
      ))}
      <span className="flex items-center justify-end gap-2">
        {end}
        <CaretRightIcon className="text-aomi-fg" size={14} />
      </span>
    </button>
  );
}

type Entry = {
  id: string;
  name: string;
  mark: ReactNode;
  icon: ReactNode;
  description: ReactNode;
  source?: string;
  /** The middle cells on one line, for narrow widths. */
  detail: ReactNode;
  time: ReactNode;
  status: StateLabel;
  /** Text the search also matches beside the name and status. */
  search: string;
  filters: string[];
  open: () => void;
};

export function WorkflowLedger({
  kind,
  rows,
  filters,
  empty,
}: {
  kind: "schedules" | "runs";
  rows: Entry[];
  filters: string[];
  empty: ComponentProps<typeof EmptyState>;
}) {
  const [query, search] = useState("");
  const [filter, select] = useState("All");
  const [sort, toggle] = useState(false);
  const schedules = kind === "schedules";
  const visible = rows.filter(
    (r) =>
      (filter === "All" || r.filters.includes(filter)) &&
      [r.name, r.search, r.status.label]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  if (sort)
    visible.sort((a, b) => a.status.label.localeCompare(b.status.label));
  const Sort = sort ? ArrowUpIcon : CaretUpDownIcon;
  if (!rows.length) return <EmptyState {...empty} />;
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <PillDropdown
          value={filter}
          label={"Filter " + kind}
          onChange={select}
          options={["All", ...filters].map((id) => ({
            id,
            label: id === "All" ? "All " + kind : id,
          }))}
          trigger={
            <>
              <FunnelSimpleIcon size={15} />
              {filter === "All" ? "All " + kind : filter}
            </>
          }
        />
        <ListSearch query={query} search={search} label={"Search " + kind} />
      </div>
      {visible.length ? (
        <div>
          <div
            className={cn(
              schedules ? ledgerTable.three : ledgerTable.columns,
              ledgerTable.head,
            )}
          >
            <span>Workflow</span>
            {!schedules && <span>Source</span>}
            <span>{schedules ? "Next" : "Duration"}</span>
            <button
              type="button"
              aria-label="Sort by status"
              aria-pressed={sort}
              className="hover:text-aomi-fg flex items-center justify-end gap-1"
              onClick={() => toggle(!sort)}
            >
              Status
              <Sort size={13} />
            </button>
          </div>
          {visible.map((r) => (
            <LedgerRow
              key={r.id}
              mark={r.mark}
              name={r.name}
              description={
                schedules ? (
                  <>
                    {r.icon}
                    <span className="line-clamp-2 @[36rem]:line-clamp-1">
                      {r.description}
                    </span>
                  </>
                ) : (
                  r.description
                )
              }
              detail={r.detail}
              cells={
                schedules
                  ? [r.time]
                  : [
                      <>
                        {r.icon}
                        {r.source}
                      </>,
                      r.time,
                    ]
              }
              end={<State {...r.status} />}
              open={r.open}
            />
          ))}
        </div>
      ) : (
        <EmptyState compact title={`No matching ${kind}`} />
      )}
    </>
  );
}
