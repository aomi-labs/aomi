import { cn } from "@aomi-labs/widget";
import type {
  AomiAgentPackageResolution,
  AomiPublicPackage,
} from "@aomi-labs/client";
import {
  PackageTile,
  RemovedMark,
  VerificationMark,
  type PackageSummaryRow,
} from "@aomi-labs/widget/host-composition";
import { ArrowRightIcon } from "@aomi-labs/widget/icons";
import { ListPanel } from "@/components/control-plane/list-panel";
import { UrlLink as Link } from "@/components/url-link";

import { Chains } from "./chains";
import {
  agentPackageIds,
  shortName,
  type Agent,
  type Publisher,
} from "./client";
import { Card, Cell, Dim, ListHeader, Mono, Row, ROW_LINK } from "./ui";
import { EmptyState, RowCaret } from "@aomi-labs/widget/controls";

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

/** The packages an agent's live release uses, for their names and marks. */
export const usedPackages = (
  agent: Agent | undefined,
  owned: Publisher["packages"],
  catalog?: Map<string, AomiPublicPackage>,
) =>
  agentPackageRows(agentPackageIds(agent?.live?.manifest), [], owned, catalog);

/** Which release of a package the agent's range picked. */
function Resolution({
  resolution,
}: {
  resolution: AomiAgentPackageResolution;
}) {
  const none = resolution.release === null;
  return (
    <span
      className={cn(
        "type-address flex items-center gap-1.5",
        none && "text-aomi-danger",
      )}
    >
      <span className={none ? undefined : "text-aomi-muted"}>
        {resolution.range}
      </span>
      <ArrowRightIcon className="size-3 shrink-0" role="img" aria-label="is" />
      {none ? "No match" : resolution.version}
    </span>
  );
}

/** A package of the agent; a link to its Build page when it is the publisher's own. */
function PackageRow({ row }: { row: AgentPackageRow }) {
  const name = (
    <>
      {row.display_name} <VerificationMark verified={row.verified} />{" "}
      {row.removed ? <RemovedMark /> : null}
    </>
  );
  return (
    <Row
      leading={<PackageTile id={row.id} iconUrl={row.icon_url} />}
      label={
        row.owned ? (
          <Link
            href={`/packages/${shortName(row.id)}`}
            data-list-row
            className={ROW_LINK}
          >
            {name}
          </Link>
        ) : (
          name
        )
      }
      hint={
        <span title={row.id}>
          by {row.id.split("/")[0]}
          {row.description === row.id ? "" : ` · ${row.description}`}
        </span>
      }
    >
      <Cell width={64}>
        {row.chains.length ? <Chains chains={row.chains} compact /> : null}
      </Cell>
      <Cell width={68}>{row.required ? <Dim>Always on</Dim> : null}</Cell>
      <Cell width={116}>
        {row.resolution ? <Resolution resolution={row.resolution} /> : null}
      </Cell>
      {row.owned ? <RowCaret /> : <span className="w-3.5 shrink-0" />}
    </Row>
  );
}

/**
 * The agent's packages: a search, an always-on / optional filter, and a list
 * that scrolls in place, so the page stays the same height however many
 * packages the agent has.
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
      action={
        base ? (
          <Dim>
            Extends <Mono>{base}</Mono>
          </Dim>
        ) : null
      }
    >
      <ListPanel
        items={rows}
        itemKey={(row) => row.id}
        renderItem={(row) => <PackageRow row={row} />}
        noun="package"
        label="Agent packages"
        searchText={(row) => [
          row.display_name,
          row.id,
          row.id.split("/")[0],
          row.description,
          ...row.tags,
        ]}
        filters={[
          { value: "all", label: "All", match: () => true },
          {
            value: "required",
            label: "Always on",
            match: (row) => row.required,
          },
          {
            value: "optional",
            label: "Optional",
            match: (row) => !row.required,
          },
        ]}
        header={
          <ListHeader
            title="Package"
            columns={[
              { label: "Networks", width: 64 },
              { width: 68 },
              { label: "Version", width: 116 },
            ]}
            chevron
          />
        }
        empty={
          <EmptyState compact title="No packages: Aomi’s own tools only" />
        }
      />
    </Card>
  );
}
