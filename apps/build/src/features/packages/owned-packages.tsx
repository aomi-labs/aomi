import type { ReactNode } from "react";
import {
  PackageTile,
  StatusPill,
  type StatusTone,
} from "@aomi-labs/widget/host-composition";
import { EmptyState, plural, RowCaret } from "@aomi-labs/widget/controls";

import { UrlLink as Link } from "@/components/url-link";
import { ListPanel } from "@/components/control-plane/list-panel";

import { Chains } from "./chains";
import { shortName, type Package, type Publisher } from "./client";
import {
  Cell,
  Dim,
  ListHeader,
  Mono,
  Row,
  ROW_LINK,
  VerifiedCheck,
} from "./ui";
import { callsLabel } from "./usage-view";

type Owned = Publisher["packages"][number];

export type OwnedPackage = {
  pkg: Owned;
  /** Its own page's read; undefined until it lands. */
  detail: Package | undefined;
  chains?: string[];
  /** Working activation codes of a private package. */
  codes?: number;
};

/** A package's state in its publisher's list. */
export function packageStatus(pkg: Owned): { label: string; tone: StatusTone } {
  if (!pkg.active) return { label: "Off", tone: "warning" };
  if (pkg.live_release == null)
    return { label: "No release live", tone: "neutral" };
  return { label: "Live", tone: "success" };
}

const isLive = ({ pkg }: OwnedPackage) => packageStatus(pkg).tone === "success";

/** What a live release holds. A package without tools is text only. */
function contents(live: NonNullable<Package["live"]>) {
  return [
    plural(live.skills.length, "skill"),
    live.tools.length ? plural(live.tools.length, "tool") : "text only",
  ].join(" · ");
}

/** Calls over the 30 days Aomi counts, and how many of them failed. */
function Calls({ detail }: { detail: Package | undefined }) {
  const calls = detail?.calls;
  if (!calls?.coverage_from) return <Dim>–</Dim>;
  const { note } = callsLabel(calls);
  return (
    <span className="flex flex-col" title={note ?? undefined}>
      <span className="type-control tabular-nums">
        {calls.calls.toLocaleString("en-US")}
      </span>
      {calls.errors ? <Dim>{calls.errors} failed</Dim> : null}
    </span>
  );
}

/**
 * The publisher's own packages in one table. `usedBy` adds the columns the
 * Packages page has room for, and its search.
 */
export function OwnedPackages({
  items,
  noRelease,
  usedBy,
}: {
  items: OwnedPackage[];
  /** What a package without a live release holds, e.g. "Uploaded". */
  noRelease?: (id: string) => string;
  usedBy?: (id: string) => ReactNode;
}) {
  const full = usedBy !== undefined;
  return (
    <ListPanel
      items={items}
      itemKey={({ pkg }) => pkg.id}
      noun="package"
      label="Your packages"
      searchFrom={full ? 2 : undefined}
      searchText={({ pkg, detail }) => [
        pkg.id,
        pkg.display_name,
        detail?.package.description,
      ]}
      filters={
        full
          ? [
              { value: "all", label: "All", match: () => true },
              { value: "live", label: "Live", match: isLive },
              {
                value: "not-live",
                label: "Not live",
                match: (item) => !isLive(item),
              },
            ]
          : undefined
      }
      header={
        <ListHeader
          title="Package"
          columns={[
            ...(full ? [{ label: "Version", width: 64 }] : []),
            { label: "Contents", width: 124 },
            ...(full ? [{ label: "Used by", width: 120 }] : []),
            { label: "Calls, 30 days", width: 88 },
            { label: "Status", width: 118 },
          ]}
          chevron
        />
      }
      empty={
        <EmptyState
          compact
          title="No packages yet"
          description={
            full ? "Once live, they show up in Chat’s Library." : undefined
          }
        />
      }
      renderItem={({ pkg, detail, chains, codes }) => {
        const status = packageStatus(pkg);
        const live = detail?.live;
        const version = live?.version ? <Mono>{live.version}</Mono> : null;
        return (
          <Row
            leading={<PackageTile id={pkg.id} iconUrl={pkg.icon_url} />}
            label={
              <>
                <Link
                  href={`/packages/${shortName(pkg.id)}`}
                  className={ROW_LINK}
                >
                  {shortName(pkg.id)}
                  {pkg.verified ? <VerifiedCheck /> : null}
                </Link>
                {!full && version ? (
                  <span className="text-aomi-muted ml-2">{version}</span>
                ) : null}
              </>
            }
            hint={
              <span className="flex min-w-0 items-center gap-1.5">
                {chains?.length ? (
                  <span className="shrink-0">
                    <Chains chains={chains} compact />
                  </span>
                ) : null}
                <span className="truncate">
                  {[
                    pkg.listing === "delisted"
                      ? "Removed by Aomi"
                      : pkg.listed
                        ? null
                        : codes === undefined
                          ? "Private"
                          : `Private · ${plural(codes, "activation code")}`,
                    detail?.package.description,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            }
          >
            {full ? <Cell width={64}>{version ?? <Dim>–</Dim>}</Cell> : null}
            <Cell width={124}>
              {live ? (
                <span className="type-meta truncate">{contents(live)}</span>
              ) : detail ? (
                <Dim>{noRelease?.(pkg.id) ?? "–"}</Dim>
              ) : null}
            </Cell>
            {full ? <Cell width={120}>{usedBy(pkg.id)}</Cell> : null}
            <Cell width={88}>
              <Calls detail={detail} />
            </Cell>
            <Cell width={118}>
              <StatusPill tone={status.tone} dot={status.tone === "success"}>
                {status.label}
              </StatusPill>
            </Cell>
            <RowCaret />
          </Row>
        );
      }}
    />
  );
}
