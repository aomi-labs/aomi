import { publishCommand } from "./commands";
import { buildDescription, packageVersion } from "@aomi-labs/internal/release-format";
import { ListRow, StatusPill } from "@aomi-labs/widget/host-composition";
import { useState } from "react";
import { ListPanel } from "@/components/control-plane/list-panel";

import { releaseLabel, type ReleaseKind } from "./client";
import { usePromote, useReleases } from "./hooks";
import { Card, EmptyRow, Mono, MessageRow } from "./ui";
import {
  formatDateTime,
  shortDigest,
  AomiButton,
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
  const { data, error, isPending } = useReleases(kind, name);
  const promote = usePromote(kind, name);
  const [refusal, setRefusal] = useState<string | null>(null);
  const title = "Releases";

  if (isPending)
    return (
      <Card title={title}>
        <MessageRow>Loading…</MessageRow>
      </Card>
    );
  if (error)
    return (
      <Card title={title}>
        <MessageRow>
          <span role="alert" className="text-aomi-danger">
            {error.message}
          </span>
        </MessageRow>
      </Card>
    );

  const run = (number: number) => {
    setRefusal(null);
    promote.mutate(
      { number, expectedLive: data.live },
      {
        onError: (failure) =>
          setRefusal(failure.message),
      },
    );
  };

  return (
    <Card
      title={title}
      count={data.releases.length || undefined}
      origin="build"
      help={
        kind === "package"
          ? "Upload a release locally or from CI. Which one is live is set here."
          : "Publish releases from aomi.yaml and choose a configuration here. Agent readiness is shown above."
      }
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
        searchFrom={9}
        empty={
          <EmptyRow description={<code className="break-all">{publishCommand(kind, name)}</code>}>
            Nothing published yet
          </EmptyRow>
        }
        renderItem={(release) => (
          <ListRow
            title={"size" in release ? packageVersion(release, release.number) : `Release #${release.number}`}
            description={
              <>
                {"size" in release && (
                  <span className="block">{buildDescription(release)}</span>
                )}
                {"size" in release && `Release #${release.number} · `}
                <Mono>{shortDigest(release.digest)}</Mono>
                {" · "}
                {formatDateTime(release.created_at)}
              </>
            }
            trailing={
              release.number === data.live ? (
                <StatusPill tone={kind === "agent" ? "neutral" : "success"} dot={kind === "package"}>
                  {kind === "agent" ? "Selected" : "Live"}
                </StatusPill>
              ) : (
                <AomiButton
                  size="sm"
                  busy={promote.isPending && promote.variables?.number === release.number}
                  disabled={promote.isPending}
                  onClick={() => run(release.number)}
                >
                  {data.live != null && release.number < data.live
                    ? "Roll back"
                    : "Promote"}
                </AomiButton>
              )
            }
          />
        )}
      />
    </Card>
  );
}
