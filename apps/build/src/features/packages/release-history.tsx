import { publishCommand } from "./commands";
import {
  buildDescription,
  packageVersion,
} from "@aomi-labs/internal/release-format";
import { StatusPill } from "@aomi-labs/widget/host-composition";
import { useState } from "react";
import { ListPanel } from "@/components/control-plane/list-panel";

import { releaseLabel, type ReleaseKind } from "./client";
import { usePromote, useReleases } from "./hooks";
import { Card, Cell, Dim, ListHeader, Mono, Row, Tile } from "./ui";
import { TagIcon } from "@aomi-labs/widget/icons";
import {
  formatDateTime,
  shortDigest,
  AomiButton,
  EmptyState,
  Notice,
  SkeletonRow,
} from "@aomi-labs/widget/controls";

/**
 * A package's releases or an agent's configs, newest first. Promote makes a
 * newer one live, Roll back an older one; both send the live number this list
 * read, so a pointer moved elsewhere is refused and said so.
 */
export function ReleaseHistory({
  kind,
  name,
}: {
  kind: ReleaseKind;
  name: string;
}) {
  const { data, error, isPending, refetch } = useReleases(kind, name);
  const promote = usePromote(kind, name);
  const [refusal, setRefusal] = useState<string | null>(null);
  const title = "Releases";

  if (isPending)
    return (
      <Card title={title}>
        <SkeletonRow />
      </Card>
    );
  if (error)
    return (
      <Card title={title}>
        <Notice className="m-3" onRetry={() => void refetch()}>
          {error.message}
        </Notice>
      </Card>
    );

  const run = (number: number) => {
    setRefusal(null);
    promote.mutate(
      { number, expectedLive: data.live },
      {
        onError: (failure) => setRefusal(failure.message),
      },
    );
  };

  return (
    <Card
      title={title}
      count={data.releases.length || undefined}
      footer={
        refusal ? (
          <span role="alert" className="text-aomi-danger">
            {refusal}
          </span>
        ) : null
      }
    >
      <ListPanel
        items={data.releases}
        itemKey={(release) => String(release.number)}
        noun="release"
        label={title}
        searchText={(release) => [
          "size" in release ? packageVersion(release, release.number) : "",
          releaseLabel(release),
          formatDateTime(release.created_at),
        ]}
        empty={
          <EmptyState
            compact
            title="Nothing published yet"
            description={
              <code className="break-all">{publishCommand(kind, name)}</code>
            }
          />
        }
        header={
          data.releases.length ? (
            <ListHeader
              title="Release"
              columns={[
                ...(kind === "package"
                  ? [{ label: "Built with", width: 230 }]
                  : []),
                {
                  label: kind === "package" ? "Uploaded" : "Recorded",
                  width: 130,
                },
                { width: 96 },
              ]}
            />
          ) : null
        }
        renderItem={(release) => (
          <Row
            leading={
              <Tile>
                <TagIcon />
              </Tile>
            }
            label={
              "size" in release
                ? packageVersion(release, release.number)
                : `Release #${release.number}`
            }
            hint={
              <>
                {"size" in release ? `#${release.number} · ` : null}
                <Mono>{shortDigest(release.digest)}</Mono>
                <span className="@3xl:hidden">
                  {" · "}
                  {formatDateTime(release.created_at)}
                </span>
              </>
            }
          >
            {"size" in release ? (
              <Cell width={230}>
                <span className="type-meta text-aomi-muted">
                  {buildDescription(release).replace(/^built with /, "")}
                </span>
              </Cell>
            ) : null}
            <Cell width={130}>
              <Dim>{formatDateTime(release.created_at)}</Dim>
            </Cell>
            <Cell width={96} end>
              {release.number === data.live ? (
                <StatusPill
                  tone={kind === "agent" ? "neutral" : "success"}
                  dot={kind === "package"}
                >
                  {kind === "agent" ? "Selected" : "Live"}
                </StatusPill>
              ) : (
                <AomiButton
                  size="sm"
                  busy={
                    promote.isPending &&
                    promote.variables?.number === release.number
                  }
                  disabled={promote.isPending}
                  onClick={() => run(release.number)}
                >
                  {data.live != null && release.number < data.live
                    ? "Roll back"
                    : "Promote"}
                </AomiButton>
              )}
            </Cell>
          </Row>
        )}
      />
    </Card>
  );
}
