import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import type { AomiPublicPackage } from "@aomi-labs/client";
import {
  PackageSummary,
  SearchField,
  Segmented,
  type PackageSummaryRow,
} from "@aomi-labs/widget/host-composition";
import { UrlLink as Link } from "@/components/url-link";

import { shortName, type Publisher } from "./client";
import { Card, EmptyRow, Mono } from "./ui";

export type AgentPackageRow = PackageSummaryRow & {
  tags: string[];
  /** In the config's `packages`: on in every chat, not a person's choice. */
  required: boolean;
  /** Published by the signed-in publisher, so Build has a page for it. */
  owned: boolean;
};

export type PackageFilter = "all" | "required" | "optional";

/**
 * The agent's packages, always-on first, named from the publisher's own
 * packages or else the public catalog. A package neither knows keeps its id.
 */
export function agentPackageRows(
  ids: string[],
  required: string[],
  owned: Publisher["packages"],
  catalog?: Map<string, AomiPublicPackage>,
): AgentPackageRow[] {
  const ownedById = new Map(owned.map((pkg) => [pkg.id, pkg]));
  const rows = ids.map((id) => {
    const own = ownedById.get(id);
    const listed = catalog?.get(id);
    return {
      id,
      display_name: own?.display_name ?? listed?.display_name ?? shortName(id),
      description: listed?.description || id,
      icon_url: own?.icon_url ?? listed?.icon_url ?? null,
      verified: own?.verified ?? listed?.verified ?? false,
      tags: listed?.tags ?? [],
      required: required.includes(id),
      owned: own !== undefined,
    };
  });
  return [
    ...rows.filter((row) => row.required),
    ...rows.filter((row) => !row.required),
  ];
}

/** Rows in the filter whose name, id, publisher, description or tag holds the query. */
export function filterPackageRows(
  rows: AgentPackageRow[],
  filter: PackageFilter,
  query: string,
): AgentPackageRow[] {
  const needle = query.trim().toLowerCase();
  return rows.filter(
    (row) =>
      (filter === "all" || row.required === (filter === "required")) &&
      (!needle ||
        [
          row.display_name,
          row.id,
          row.id.split("/")[0] ?? "",
          row.description,
          ...row.tags,
        ].some((text) => text.toLowerCase().includes(needle))),
  );
}

const ROW =
  "rounded-control flex min-h-14 items-center gap-3 px-2.5 py-2 outline-none";

function PackageItem({ row }: { row: AgentPackageRow }) {
  const body = (
    <>
      <PackageSummary row={row} />
      {row.required ? (
        <span className="type-meta text-aomi-muted shrink-0">Always on</span>
      ) : null}
    </>
  );
  return (
    <li>
      {row.owned ? (
        <Link
          href={`/packages/${shortName(row.id)}`}
          title={row.id}
          data-package-row
          className={`${ROW} hover:bg-aomi-hover focus-visible:ring-aomi-ring transition-colors focus-visible:ring-2 focus-visible:ring-inset motion-reduce:transition-none`}
        >
          {body}
        </Link>
      ) : (
        <div title={row.id} className={ROW}>
          {body}
        </div>
      )}
    </li>
  );
}

/** Up and Down move between the rows that open a package page. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const links = [
    ...event.currentTarget.querySelectorAll<HTMLElement>("[data-package-row]"),
  ];
  const at = links.indexOf(document.activeElement as HTMLElement);
  const next = links[at + (event.key === "ArrowDown" ? 1 : -1)];
  if (!next) return;
  event.preventDefault();
  next.focus();
}

/**
 * The agent's packages as the Library lists them: a search, an always-on /
 * optional filter, and a list that scrolls in place, so the page stays the
 * same height however many packages the agent has.
 */
export function AgentPackages({
  rows,
  base,
}: {
  rows: AgentPackageRow[];
  base?: string;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<PackageFilter>("all");
  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const shown = filterPackageRows(rows, filter, query);
  const always = rows.filter((row) => row.required).length;
  const anyLink = shown.some((row) => row.owned);

  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [filter, query]);

  const options = [
    { value: "all" as const, name: "All", count: rows.length },
    { value: "required" as const, name: "Always on", count: always },
    { value: "optional" as const, name: "Optional", count: rows.length - always },
  ];

  return (
    <Card
      title="Packages"
      count={rows.length}
      origin="repo"
      action={
        base && (
          <span className="type-meta text-aomi-muted">
            Extends <Mono>{base}</Mono>
          </span>
        )
      }
    >
      {rows.length === 0 ? (
        <EmptyRow>No packages: Aomi&apos;s own tools only</EmptyRow>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 p-2.5">
            <p role="status" className="sr-only">
              {shown.length === rows.length
                ? `${rows.length} packages`
                : `${shown.length} of ${rows.length} packages`}
            </p>
            <div className="min-w-48 flex-1">
              <SearchField
                query={query}
                onQueryChange={setQuery}
                searchRef={searchRef}
                label="Search agent packages"
                placeholder={`Search ${rows.length} packages`}
                shortcut={null}
                clearOnEscape
              />
            </div>
            {always > 0 && always < rows.length ? (
              <Segmented
                label="Show packages"
                size="sm"
                value={filter}
                onChange={setFilter}
                options={options.map((option) => ({
                  value: option.value,
                  label: (
                    <span className="inline-flex items-center gap-1.5">
                      {option.name}
                      <span className="font-normal opacity-70">
                        {option.count}
                      </span>
                    </span>
                  ),
                }))}
              />
            ) : null}
          </div>
          <div
            ref={listRef}
            role="region"
            aria-label="Agent package list"
            tabIndex={anyLink ? undefined : 0}
            data-package-scroll
            className="focus-visible:ring-aomi-ring max-h-[min(27rem,60dvh)] overflow-y-auto overscroll-contain p-1.5 outline-none focus-visible:ring-2 focus-visible:ring-inset"
          >
            {shown.length === 0 ? (
              <p className="type-meta text-aomi-muted px-2.5 py-6 text-center">
                {query.trim()
                  ? `No packages match “${query.trim()}”`
                  : "No packages here"}
              </p>
            ) : (
              <ul
                aria-label="Agent packages"
                className="space-y-0.5"
                onKeyDown={moveFocus}
              >
                {shown.map((row) => (
                  <PackageItem key={row.id} row={row} />
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </Card>
  );
}
