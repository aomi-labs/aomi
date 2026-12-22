import type { ReactNode } from "react";
import type { AomiAgentPackageResolution, AomiPublicPackage } from "@aomi-labs/client";
import {
  PackageSummary,
  RemovedMark,
  type PackageSummaryRow,
} from "@aomi-labs/widget/host-composition";
import { ListPanel } from "@/components/control-plane/list-panel";
import { UrlLink as Link } from "@/components/url-link";

import { Chains } from "./chains";
import { shortName, type Publisher } from "./client";
import { Card, EmptyRow, Mono } from "./ui";

export type AgentPackageRow = PackageSummaryRow & {
  chains: string[];
  tags: string[];
  removed?: boolean;
  resolution?: AomiAgentPackageResolution;
  /** In the config's `packages`: on in every chat, not a person's choice. */
  required: boolean;
  /** Published by the signed-in publisher, so Build has a page for it. */
  owned: boolean;
};

/**
 * The agent's packages, always-on first, named from the publisher's own
 * packages or else the public catalog. A package neither knows keeps its id.
 */
export function agentPackageRows(
  ids: string[],
  required: string[],
  owned: Publisher["packages"],
  catalog?: Map<string, AomiPublicPackage>,
  resolutions: AomiAgentPackageResolution[] = [],
): AgentPackageRow[] {
  const ownedById = new Map(owned.map((pkg) => [pkg.id, pkg]));
  const byId = new Map(resolutions.map((pkg) => [pkg.id, pkg]));
  const rows = ids.map((id) => {
    const own = ownedById.get(id);
    const listed = catalog?.get(id);
    const resolution = byId.get(id);
    return {
      id,
      resolution,
      removed: own?.listing === "delisted",
      display_name: own?.display_name ?? listed?.display_name ?? shortName(id),
      description: listed?.description || id,
      icon_url: own?.icon_url ?? listed?.icon_url ?? null,
      verified:
        resolution?.verified ?? own?.verified ?? listed?.verified ?? false,
      chains: listed?.chains ?? [],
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

const ROW =
  "rounded-control flex min-h-14 flex-wrap items-center gap-x-3 gap-y-1 px-2.5 py-2 outline-none max-sm:[&>:first-child]:basis-full";

/** A package as a Library row; a link to its Build page when it is the publisher's own. */
export function PackageItem({
  row,
  trailing,
}: {
  row: AgentPackageRow;
  trailing?: ReactNode;
}) {
  const body = (
    <>
      <PackageSummary
        row={row}
        badge={
          row.removed ? (
            <RemovedMark />
          ) : null
        }
      />
      {row.chains.length > 0 && <Chains chains={row.chains} compact />}
      {row.resolution && (
        <span
          className={
            row.resolution.release === null
              ? "type-meta text-aomi-danger"
              : "type-meta"
          }
        >
          {row.resolution.range} →{" "}
          {row.resolution.release === null
            ? "no match"
            : row.resolution.version}
        </span>
      )}
      {row.required ? (
        <span className="type-meta text-aomi-muted shrink-0">Always on</span>
      ) : null}
      {trailing ? <span className="shrink-0">{trailing}</span> : null}
    </>
  );
  return row.owned ? (
    <Link
      href={`/packages/${shortName(row.id)}`}
      title={row.id}
      data-list-row
      className={`${ROW} hover:bg-aomi-hover focus-visible:ring-aomi-ring transition-colors focus-visible:ring-2 focus-visible:ring-inset motion-reduce:transition-none`}
    >
      {body}
    </Link>
  ) : (
    <div title={row.id} className={ROW}>
      {body}
    </div>
  );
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
      <ListPanel
        items={rows}
        itemKey={(row) => row.id}
        renderItem={(row) => <PackageItem row={row} />}
        noun="package"
        label="Agent packages"
        layout="rows"
        searchText={(row) => [
          row.display_name,
          row.id,
          row.id.split("/")[0],
          row.description,
          ...row.tags,
        ]}
        filters={[
          { value: "all", label: "All", match: () => true },
          { value: "required", label: "Always on", match: (row) => row.required },
          { value: "optional", label: "Optional", match: (row) => !row.required },
        ]}
        empty={<EmptyRow>No packages: Aomi&apos;s own tools only</EmptyRow>}
      />
    </Card>
  );
}
