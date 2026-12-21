import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import {
  ArrowUpIcon,
  CaretRightIcon,
  CaretUpDownIcon,
  FunnelSimpleIcon,
} from "@/icons/ui-icons";
import { ledgerTable } from "@/ui/aomi/ledger-table";
import { PillDropdown } from "@/ui/aomi/pill-dropdown";
import { StatusPill, type StatusTone } from "@/ui/aomi/status-pill";
import { Mark } from "./mark";
import { ListSearch } from "./saved";

export type StateLabel = { label: string; tone?: StatusTone };
export function State({ label, tone }: StateLabel) {
  return (
    <StatusPill dot tone={tone} className="type-meta bg-transparent px-0">
      {label}
    </StatusPill>
  );
}

type Entry = {
  id: string;
  name: string;
  description: string;
  source: string;
  icon: ReactNode;
  time: string;
  status: StateLabel;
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
  empty: string;
}) {
  const [query, search] = useState<string | null>(null);
  const [filter, select] = useState("All");
  const [sort, toggle] = useState(false);
  const schedules = kind === "schedules";
  const visible = rows.filter(
    (r) =>
      (filter === "All" || r.filters.includes(filter)) &&
      [r.name, r.description, r.source, r.status.label, r.time]
        .join(" ")
        .toLowerCase()
        .includes(query?.trim().toLowerCase() ?? ""),
  );
  if (sort)
    visible.sort((a, b) => a.status.label.localeCompare(b.status.label));
  const Sort = sort ? ArrowUpIcon : CaretUpDownIcon;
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
      <div className={cn(!visible.length && "-mt-2")}>
        {visible.length > 0 && (
          <div className={cn(ledgerTable.columns, ledgerTable.head)}>
            <span>{schedules ? "Workflow" : "Workflow and time"}</span>
            <span>{schedules ? "Trigger" : "Source"}</span>
            <span>{schedules ? "Next check" : "Duration"}</span>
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
        )}
        {visible.map((r) => (
          <button
            type="button"
            key={r.id}
            onClick={r.open}
            className={cn(ledgerTable.columns, ledgerTable.row)}
          >
            <span className="flex min-w-0 items-center gap-3">
              <Mark name={r.name} />
              <span className="min-w-0">
                <span className="type-row text-aomi-fg block truncate font-medium">
                  {r.name}
                </span>
                <span className="mt-0.5 block truncate">{r.description}</span>
                <span className="block truncate @[36rem]:hidden">
                  {r.source} · {r.time}
                </span>
              </span>
            </span>
            <span className="hidden items-center gap-1.5 @[36rem]:flex">
              {r.icon}
              {r.source}
            </span>
            <span className="hidden tabular-nums @[36rem]:block">{r.time}</span>
            <span className="flex items-center justify-end gap-2">
              <State {...r.status} />
              <CaretRightIcon size={14} />
            </span>
          </button>
        ))}
        {!visible.length && (
          <p className="type-row text-aomi-muted font-normal">
            {!rows.length ? empty : "No " + kind + " match this filter."}
          </p>
        )}
      </div>
    </>
  );
}
