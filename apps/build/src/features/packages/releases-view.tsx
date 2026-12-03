import { buildDescription, packageVersion } from "@aomi-labs/internal/release-format";
import { useState } from "react";
import {
  ArrowsClockwiseIcon,
  GithubLogoIcon,
} from "@aomi-labs/widget/icons";
import {
  aomiButton,
  ListGroup,
  PackageTile,
  SearchField,
  StatusPill,
} from "@aomi-labs/widget/host-composition";

import { ListPanel } from "@/components/control-plane/list-panel";

import { PageHeader, pageFrame } from "@/components/control-plane/page";
import { PillDropdown } from "@aomi-labs/widget/controls";
import {
  ErrorPanel,
  LoadingPanel,
} from "@/components/control-plane/state-panels";

import { releaseLabel, shortName, type Source } from "./client";
import {
  useAgents,
  useAllReleases,
  usePackages,
  usePromote,
  usePublisher,
  type ReleaseEntry,
} from "./hooks";
import {
  AgentMark,
  Cell,
  EmptyRow,
  MessageRow,
  ListHeader,
  Mono,
  Row,
  plural,
  repoUrl,
} from "./ui";

const VERSION_COLUMN = { label: "Version", width: 96 };
const SOURCE_COLUMN = { label: "Source", width: 220 };
const COLUMNS = [
  { label: "Uploaded", width: 120 },
  { label: "Status", width: 96 },
  { width: 104 },
];

/** `365 KB`, `2.1 MB`. */
function sizeLabel(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const uploaded = (value: string) =>
  new Date(value).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

/** The repo and commit a live release was published from, when it recorded them. */
function SourceCell({ source }: { source: Source | null | undefined }) {
  if (!source?.source_repo) return null;
  const repo = source.source_repo.replace(/^https?:\/\/github\.com\//, "");
  return (
    <a
      href={`${repoUrl(source.source_repo)}${source.commit ? `/commit/${source.commit}` : ""}`}
      target="_blank"
      rel="noreferrer"
      className="relative flex min-w-0 items-center gap-1.5 type-meta hover:underline"
    >
      <GithubLogoIcon className="text-aomi-muted size-3.5 shrink-0" aria-hidden />
      <span className="truncate">{repo.slice(repo.indexOf("/") + 1)}</span>
      {source.commit ? (
        <span className="text-aomi-muted">
          <Mono>{source.commit.slice(0, 7)}</Mono>
        </span>
      ) : null}
    </a>
  );
}

const DOT = {
  current: <span aria-hidden className="bg-aomi-success size-1.5 rounded-full" />,
  previous: <span aria-hidden className="bg-aomi-muted size-1.5 rounded-full" />,
};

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
    <button
      type="button"
      className={aomiButton({ size: "sm" })}
      disabled={promote.isPending}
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
    </button>
  );
}

/** Every release and agent config the publisher owns, newest first. */
export function ReleasesView() {
  const publisher = usePublisher();
  const releases = useAllReleases(publisher.data);
  const packages = usePackages(publisher.data?.packages.map((pkg) => pkg.id) ?? []);
  const agents = useAgents(publisher.data?.agents.map((agent) => agent.id) ?? []);
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState<"" | "current" | "previous">("");
  const [query, setQuery] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  if (publisher.isPending) return <LoadingPanel label="Loading releases…" />;
  if (publisher.error) return <ErrorPanel message={publisher.error.message} />;

  // Only the live release or config records where it came from.
  const liveSource = (entry: ReleaseEntry): Source | null | undefined =>
    entry.live
      ? entry.kind === "package"
        ? packages.find((pkg) => pkg?.package.id === entry.id)?.live
        : agents.find((agent) => agent?.agent.id === entry.id)?.live
      : null;
  const iconUrl = (id: string) =>
    publisher.data.packages.find((pkg) => pkg.id === id)?.icon_url;

  const needle = query.trim().toLowerCase().replace(/^#/, "");
  const ofOwner = releases.entries.filter(
    (entry) =>
      (!owner || `${entry.kind}:${entry.id}` === owner) &&
      (!needle ||
        ("size" in entry.release && packageVersion(entry.release, entry.release.number).toLowerCase().includes(needle)) ||
        String(entry.release.number) === needle ||
        (entry.release.digest ?? "").replace(/^sha256:/, "").startsWith(needle)),
  );
  const shown = ofOwner.filter(
    (entry) => !status || entry.live === (status === "current"),
  );
  const current = ofOwner.filter((entry) => entry.live).length;
  // Only live releases record a source; the column goes when none has one.
  const sourced = shown.some((entry) => liveSource(entry)?.source_repo);

  return (
    <div className={pageFrame}>
      <PageHeader
        title="Releases"
        description={
          <p>
            Each release is built by your own CI and uploaded. Promote one to
            make it current, or roll back to an older one.
          </p>
        }
        actions={
          <button
            type="button"
            className={aomiButton()}
            onClick={() => void releases.refetch()}
          >
            <ArrowsClockwiseIcon />
            Refresh
          </button>
        }
      />
      <div className="flex flex-wrap gap-2">
        <div className="min-w-60 flex-1">
          <SearchField
            query={query}
            onQueryChange={setQuery}
            label="Search by version, number or digest"
            placeholder="Search by version, number or digest"
            shortcut={null}
            clearOnEscape
          />
        </div>
        <PillDropdown
          label="Showing"
          prefix="Showing"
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
        <PillDropdown
          label="Status"
          prefix="Status"
          value={status}
          onChange={(id) => setStatus(id as typeof status)}
          options={[
            { id: "", label: "All", count: ofOwner.length },
            {
              id: "current",
              label: "Current",
              count: current,
              leading: DOT.current,
            },
            {
              id: "previous",
              label: "Previous",
              count: ofOwner.length - current,
              leading: DOT.previous,
            },
          ]}
        />
      </div>
      <section className="flex flex-col gap-2">
        <ListGroup>
          {releases.error ? (
            <MessageRow>
              <span role="alert" className="text-aomi-danger">
                {releases.error.message}
              </span>
            </MessageRow>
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
                  columns={[VERSION_COLUMN, ...(sourced ? [SOURCE_COLUMN] : []), ...COLUMNS]}
                />
              }
              empty={
                releases.pending ? (
                  <MessageRow>Loading…</MessageRow>
                ) : (
                  <EmptyRow>
                    {releases.entries.length
                      ? "No releases match"
                      : "Nothing published yet"}
                  </EmptyRow>
                )
              }
              renderItem={(entry) => {
                const { release } = entry;
                const version = "size" in release ? packageVersion(release, release.number) : null;
                return (
                  <Row
                    leading={
                      entry.kind === "agent" ? (
                        <AgentMark />
                      ) : (
                        <PackageTile iconUrl={iconUrl(entry.id)} />
                      )
                    }
                    label={
                      <>
                        {entry.kind === "agent"
                          ? entry.name
                          : shortName(entry.id)}{" "}
                        {version && <span className="sm:hidden">{version} </span>}
                        <span className="text-aomi-muted ml-1 type-address font-normal">
                          {entry.kind === "agent" ? "release " : ""}
                          {releaseLabel(release)}
                        </span>
                      </>
                    }
                    hint={
                      "size" in release ? (
                        <span className="block whitespace-normal">
                          {buildDescription(release)} · {plural(release.tools.length, "tool")} · {sizeLabel(release.size)}
                        </span>
                      ) : "Agent release"
                    }
                  >
                    <Cell width={VERSION_COLUMN.width}>
                      <span className="break-all">{version ?? "—"}</span>
                    </Cell>
                    {sourced ? (
                      <Cell width={SOURCE_COLUMN.width}>
                        <SourceCell source={liveSource(entry)} />
                      </Cell>
                    ) : null}
                    <Cell width={120}>
                      <span className="type-meta">
                        {uploaded(release.created_at)}
                      </span>
                    </Cell>
                    <Cell width={96}>
                      <StatusPill
                        tone={entry.live ? "success" : "neutral"}
                        dot={entry.live}
                      >
                        {entry.live ? "Current" : "Previous"}
                      </StatusPill>
                    </Cell>
                    <Cell width={104} end>
                      {entry.live ? (
                        // A phone keeps only the last cell: the state shows here.
                        <span className="sm:hidden">
                          <StatusPill tone="success" dot>
                            Current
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
        {refusal ? (
          <p role="alert" className="type-meta text-aomi-danger px-0.5">
            {refusal}
          </p>
        ) : null}
      </section>
    </div>
  );
}
