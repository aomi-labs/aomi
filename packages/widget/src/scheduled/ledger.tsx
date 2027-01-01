"use client";

import { Fragment, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import {
  ArrowUpIcon,
  CaretUpDownIcon,
  ListBulletsIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import { LedgerGroup, LedgerRow, ledgerTable } from "@/ui/aomi/ledger-table";
import { Menu, type MenuOption } from "@/ui/aomi/menu";
import { PageTools } from "@/ui/aomi/page-bar";
import type { StateLabel } from "@/ui/aomi/states";
import { StatusPill } from "@/ui/aomi/status-pill";

export function State({ label, tone }: StateLabel) {
  return <StatusPill tone={tone}>{label}</StatusPill>;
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
  /** The part of the list the row belongs to. Rows arrive in its order. */
  group: string;
  open: () => void;
};

export function WorkflowLedger({
  kind,
  rows,
  filters,
  empty,
  tools,
}: {
  kind: "schedules" | "runs";
  /** The end of the page's tab line. */
  tools: HTMLElement | null;
  rows: Entry[];
  filters: Pick<MenuOption, "id" | "leading">[];
  empty: ComponentProps<typeof EmptyState>;
}) {
  const [query, search] = useState("");
  const [selected, select] = useState("All");
  const filter = filters.some((f) => f.id === selected) ? selected : "All";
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
  // Sorting by status is one list. Otherwise name each part of it.
  const groups = new Map<string, Entry[]>();
  for (const row of visible) {
    const group = sort ? "" : row.group;
    const entries = groups.get(group);
    if (entries) entries.push(row);
    else groups.set(group, [row]);
  }
  const clear = () => {
    search("");
    select("All");
  };
  const Sort = sort ? ArrowUpIcon : CaretUpDownIcon;
  if (!rows.length) return <EmptyState {...empty} />;
  return (
    <>
      {tools &&
        createPortal(
          <PageTools
            search={{ label: "Search " + kind, query, onChange: search }}
            onClear={query || filter !== "All" ? clear : undefined}
          >
            <Menu
              value={filter}
              label={"Filter " + kind}
              onChange={select}
              options={[
                {
                  id: "All",
                  label: "All " + kind,
                  leading: <ListBulletsIcon />,
                },
                ...filters.map((f) => ({ ...f, label: f.id })),
              ]}
              trigger={filter === "All" ? "All " + kind : filter}
            />
          </PageTools>,
          tools,
        )}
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
          {[...groups].map(([group, rows]) => (
            <Fragment key={group}>
              {groups.size > 1 && (
                <LedgerGroup>
                  {group}
                  <span className="font-normal tabular-nums">
                    {rows.length}
                  </span>
                </LedgerGroup>
              )}
              {rows.map((r) => (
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
            </Fragment>
          ))}
        </div>
      ) : (
        <EmptyState
          compact
          title={`No matching ${kind}`}
          action={
            <AomiButton size="sm" onClick={clear}>
              Show all
            </AomiButton>
          }
        />
      )}
    </>
  );
}
