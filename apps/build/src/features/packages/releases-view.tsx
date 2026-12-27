import {
  releaseState,
  buildDescription,
  packageVersion,
} from "@aomi-labs/internal/release-format";
import { useState } from "react";
import {
  ArrowClockwiseIcon,
  GithubLogoIcon,
  ArrowSquareOutIcon,
} from "@aomi-labs/widget/icons";
import {
  aomiButton,
  ListGroup,
  PackageTile,
  StatusPill,
} from "@aomi-labs/widget/host-composition";

import { ListPanel } from "@/components/control-plane/list-panel";

import {
  LoadingPage,
  PageHeader,
  pageFrame,
} from "@/components/control-plane/page";
import {
  Menu,
  formatDateTime,
  plural,
  shortDigest,
  AomiButton,
  EmptyState,
  Notice,
  PageBar,
  PageTools,
  SkeletonRow,
} from "@aomi-labs/widget/controls";

import { releaseLabel, shortName, type Source } from "./client";
import {
  useAgents,
  useAllReleases,
  usePackages,
  usePromote,
  usePublisher,
  type ReleaseEntry,
} from "./hooks";
import { AgentMark, Cell, ListHeader, Mono, Row, repoUrl } from "./ui";

const VERSION_COLUMN = { label: "Version", width: 96 };
const SOURCE_COLUMN = { label: "Source", width: 220 };
const COLUMNS = [
  { label: "Recorded", width: 120 },
  { label: "Status", width: 96 },
  { width: 104 },
];

/** `365 KB`, `2.1 MB`. */
function sizeLabel(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** The repo and commit a live release was published from, when it recorded them. */
function SourceCell({ source }: { source: Source | null | undefined }) {
  if (!source?.source_repo) return null;
  const repo = source.source_repo.replace(/^https?:\/\/github\.com\//, "");
  return (
    <a
      href={`${repoUrl(source.source_repo)}${source.commit ? `/commit/${source.commit}` : ""}`}
      target="_blank"
      rel="noreferrer"
      className="type-meta relative flex min-w-0 items-center gap-1.5 hover:underline"
    >
      <GithubLogoIcon
        className="text-aomi-muted size-3.5 shrink-0"
        aria-hidden
      />
      <span className="truncate">{repo.slice(repo.indexOf("/") + 1)}</span>
      {source.commit ? (
        <span className="text-aomi-muted">
          <Mono>{shortDigest(source.commit)}</Mono>
        </span>
      ) : null}
      <ArrowSquareOutIcon
        className="text-aomi-muted size-3 shrink-0"
        aria-hidden
      />
    </a>
  );
}

/** Make one release live: Roll back for an older number, Promote for a newer one. */
function PromoteButton({
  entry,
  onRefused,
}: {
  entry: ReleaseEntry;
  onRefused: (message: string) => void;
}) {
  const promote = usePromote(entry.kind, shortName(entry.id));
  const older =
    entry.liveNumber != null && entry.release.number < entry.liveNumber;
  return (
    <AomiButton
      size="sm"
      busy={promote.isPending}
      onClick={() =>
        promote.mutate(
          { number: entry.release.number, expectedLive: entry.liveNumber },
          {
            onError: (failure) => onRefused(failure.message),
          },
        )
      }
    >
      {older ? "Roll back" : "Promote"}
    </AomiButton>
  );
}

/** Every release and agent config the publisher owns, newest first. */
export function ReleasesView() {
  const publisher = usePublisher();
  const releases = useAllReleases(publisher.data);
  const packages = usePackages(
    publisher.data?.packages.map((pkg) => pkg.id) ?? [],
  );
  const agents = useAgents(
    publisher.data?.agents.map((agent) => agent.id) ?? [],
  );
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  if (publisher.isPending) return <LoadingPage label="Loading releases" />;
  if (publisher.error)
    return (
      <div className={pageFrame}>
        <Notice onRetry={() => void publisher.refetch()}>
          {publisher.error.message}
        </Notice>
      </div>
    );

  // Only the live release or config records where it came from.
  const liveSource = (entry: ReleaseEntry): Source | null | undefined =>
    entry.live
      ? entry.kind === "package"
        ? packages.find((pkg) => pkg?.package.id === entry.id)?.live
        : agents.find((agent) => agent?.agent.id === entry.id)?.live
      : null;
  const iconUrl = (id: string) =>
    publisher.data.packages.find((pkg) => pkg.id === id)?.icon_url;

  const exactNumber = query.trim().startsWith("#");
  const needle = query.trim().toLowerCase().replace(/^#/, "");
  const ofOwner = releases.entries.filter(
    (entry) =>
      (!owner || `${entry.kind}:${entry.id}` === owner) &&
      (exactNumber
        ? String(entry.release.number) === needle
        : !needle ||
          entry.id.toLowerCase().includes(needle) ||
          entry.name.toLowerCase().includes(needle) ||
          ("size" in entry.release &&
            packageVersion(entry.release, entry.release.number)
              .toLowerCase()
              .includes(needle)) ||
          String(entry.release.number) === needle ||
          (entry.release.digest ?? "")
            .replace(/^sha256:/, "")
            .startsWith(needle)),
  );
  const stateOf = (entry: ReleaseEntry) =>
    releaseState(entry.kind, entry.release.number, entry.liveNumber);
  const shown = ofOwner.filter((entry) => !status || stateOf(entry) === status);
  // Only live releases record a source; the column goes when none has one.
  const sourced = shown.some((entry) => liveSource(entry)?.source_repo);

  return (
    <div className={pageFrame}>
      <PageHeader
        description="Promote a release to make it live."
        actions={
          <button
            type="button"
            className={aomiButton()}
            onClick={() => void releases.refetch()}
          >
            <ArrowClockwiseIcon />
            Refresh
          </button>
        }
      />
      <PageBar>
        <PageTools
          search={{
            label: "Search by name, version, number or digest",
            query,
            onChange: setQuery,
          }}
          onClear={
            query || owner || status
              ? () => {
                  setQuery("");
                  setOwner("");
                  setStatus("");
                }
              : undefined
          }
        >
          <Menu
            label="Showing"
            value={owner}
            onChange={setOwner}
            options={[
              { id: "", label: "Packages and agents" },
              ...publisher.data.packages.map((pkg) => ({
                id: `package:${pkg.id}`,
                label: shortName(pkg.id),
              })),
              ...publisher.data.agents.map((agent) => ({
                id: `agent:${agent.id}`,
                label: `${agent.display_name} release`,
              })),
            ]}
          />
          <Menu
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { id: "", label: "Any status", trailing: ofOwner.length },
              ...["Live", "Selected", "Uploaded", "Previous"].map((label) => ({
                id: label,
                label,
                trailing: ofOwner.filter((entry) => stateOf(entry) === label)
                  .length,
              })),
            ]}
          />
        </PageTools>
      </PageBar>
      <section className="flex flex-col gap-2">
        <ListGroup>
          {releases.error ? (
            <Notice className="m-3" onRetry={() => void releases.refetch()}>
              {releases.error.message}
            </Notice>
          ) : (
            <ListPanel
              items={shown}
              itemKey={(entry) =>
                `${entry.kind}:${entry.id}:${entry.release.number}`
              }
              noun="release"
              label="Releases"
              header={
                <ListHeader
                  title="Release"
                  columns={[
                    VERSION_COLUMN,
                    ...(sourced ? [SOURCE_COLUMN] : []),
                    ...COLUMNS,
                  ]}
                />
              }
              empty={
                releases.pending ? (
                  <SkeletonRow />
                ) : (
                  <EmptyState
                    compact
                    title={
                      releases.entries.length
                        ? "No releases match"
                        : "Nothing published yet"
                    }
                  />
                )
              }
              renderItem={(entry) => {
                const { release } = entry;
                const state = stateOf(entry);
                const ready = state === "Live";
                const version =
                  "size" in release
                    ? packageVersion(release, release.number)
                    : null;
                return (
                  <Row
                    leading={
                      entry.kind === "agent" ? (
                        <AgentMark id={entry.id} />
                      ) : (
                        <PackageTile
                          id={entry.id}
                          iconUrl={iconUrl(entry.id)}
                        />
                      )
                    }
                    label={
                      <>
                        {entry.kind === "agent"
                          ? entry.name
                          : shortName(entry.id)}{" "}
                        {version && (
                          <span className="sm:hidden">{version} </span>
                        )}
                        <span className="text-aomi-muted type-address ml-1 font-normal">
                          {entry.kind === "agent" ? "release " : ""}
                          {releaseLabel(release)}
                          {!entry.live && (
                            <span className="sm:hidden"> · {state}</span>
                          )}
                        </span>
                      </>
                    }
                    hint={
                      "size" in release ? (
                        <span className="block truncate">
                          {plural(release.tools.length, "tool")} ·{" "}
                          {sizeLabel(release.size)} ·{" "}
                          {buildDescription(release)}
                        </span>
                      ) : release.digest ? (
                        "Agent configuration"
                      ) : (
                        "Migrated configuration"
                      )
                    }
                  >
                    <Cell width={VERSION_COLUMN.width}>
                      <span className="break-all">{version ?? "–"}</span>
                    </Cell>
                    {sourced ? (
                      <Cell width={SOURCE_COLUMN.width}>
                        <SourceCell source={liveSource(entry)} />
                      </Cell>
                    ) : null}
                    <Cell width={120}>
                      <span className="type-meta">
                        {formatDateTime(release.created_at)}
                      </span>
                    </Cell>
                    <Cell width={96}>
                      <StatusPill
                        tone={ready ? "success" : "neutral"}
                        dot={ready}
                      >
                        {state}
                      </StatusPill>
                    </Cell>
                    <Cell width={104} end>
                      {entry.live ? (
                        // A phone keeps only the last cell: the state shows here.
                        <span className="sm:hidden">
                          <StatusPill
                            tone={ready ? "success" : "neutral"}
                            dot={ready}
                          >
                            {state}
                          </StatusPill>
                        </span>
                      ) : (
                        <PromoteButton entry={entry} onRefused={setRefusal} />
                      )}
                    </Cell>
                  </Row>
                );
              }}
            />
          )}
        </ListGroup>
        {refusal ? <Notice>{refusal}</Notice> : null}
      </section>
    </div>
  );
}
