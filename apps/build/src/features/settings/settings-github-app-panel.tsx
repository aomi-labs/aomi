import { useState } from "react";
import {
  ArrowClockwiseIcon,
  ArrowSquareOutIcon,
  GithubLogoIcon,
} from "@aomi-labs/widget/icons";
import type {
  GitHubRepositoryAccess,
  GitHubRepositoryAccessStatus,
} from "@aomi-labs/deploy";
import {
  AomiButton,
  aomiButton,
  EmptyState,
  LoadingRows,
  Notice,
  StatusPill,
  type StatusTone,
} from "@aomi-labs/widget/controls";
import { ListGroup } from "@aomi-labs/widget/host-composition";

import { UrlLink as Link } from "@/components/url-link";
import { GitHubSignInPanel } from "@/components/control-plane/sign-in-screen";
import { launch } from "@/lib/launch-client";
import { SettingsCard } from "./settings-card";
import { useGitHubAppInstallations } from "./use-github-app";

const ACCESS: Record<
  GitHubRepositoryAccessStatus,
  { label: string; tone: StatusTone; fix?: string }
> = {
  ok: { label: "Connected", tone: "success" },
  missing_permissions: {
    label: "Needs permission",
    tone: "warning",
    fix: "Give it Contents: read on GitHub",
  },
  suspended: {
    label: "Suspended",
    tone: "danger",
    fix: "Turn the Aomi app back on in GitHub",
  },
  not_installed: {
    label: "Not installed",
    tone: "warning",
    fix: "Install the Aomi app and pick this repo",
  },
  error: { label: "Couldn’t check", tone: "danger", fix: "Check again" },
};

function RepositoryRow({
  repository,
  opening,
  onGrant,
}: {
  repository: GitHubRepositoryAccess;
  opening: boolean;
  onGrant: () => void;
}) {
  const { status, settingsUrl } = repository;
  const { label, tone, fix } = ACCESS[status];
  return (
    <li className="flex min-h-[60px] flex-wrap items-center gap-3 px-4 py-2.5">
      <GithubLogoIcon className="size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-[1_1_180px]">
        <p className="type-row [overflow-wrap:anywhere]">
          {repository.githubRepo}
        </p>
        {fix ? <p className="type-meta text-aomi-muted">{fix}</p> : null}
      </div>
      <StatusPill tone={tone} dot={tone === "success"}>
        {label}
      </StatusPill>
      {status === "error" ? null : settingsUrl ? (
        <a
          className={aomiButton({ size: "sm" })}
          href={settingsUrl}
          target="_blank"
          rel="noreferrer"
        >
          {status === "ok" ? "Manage" : "Fix"}
          <ArrowSquareOutIcon aria-hidden />
        </a>
      ) : status === "ok" ? null : (
        <AomiButton size="sm" onClick={onGrant} busy={opening}>
          Install
          <ArrowSquareOutIcon aria-hidden />
        </AomiButton>
      )}
    </li>
  );
}

export function SettingsGitHubAppPanel() {
  const { state, refetch, refetching } = useGitHubAppInstallations();
  /** The repo GitHub is being opened for; "" for a new one. */
  const [opening, setOpening] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function openGitHub(repo?: string) {
    setOpening(repo ?? "");
    setActionError(null);
    try {
      window.location.assign(
        await launch.githubAppInstallUrl({
          repo,
          returnTo: `${window.location.origin}/settings/general#github-app`,
        }),
      );
    } catch {
      setOpening(null);
      setActionError("Couldn’t open GitHub. Try again.");
    }
  }

  if (state.status === "signed_out") return <GitHubSignInPanel />;
  return (
    <SettingsCard
      id="github-app"
      title="GitHub"
      description="Where your packages and agents are published from"
      action={
        state.status === "loading" ? null : (
          <AomiButton
            size="icon-sm"
            variant="ghost"
            aria-label="Check again"
            title="Check again"
            busy={refetching}
            onClick={() => {
              setActionError(null);
              refetch();
            }}
          >
            <ArrowClockwiseIcon className="size-4" />
          </AomiButton>
        )
      }
      footer={
        <>
          <span>
            Aomi can only read ·{" "}
            <Link href="/new" className="hover:text-aomi-fg underline">
              How to publish
            </Link>
          </span>
          <AomiButton
            size="sm"
            busy={opening === ""}
            onClick={() => void openGitHub()}
          >
            Add a repo
            <ArrowSquareOutIcon aria-hidden />
          </AomiButton>
        </>
      }
    >
      {state.status === "loading" ? (
        <LoadingRows label="Checking GitHub" rows={1} />
      ) : state.status === "error" ? (
        <Notice onRetry={refetch}>{state.error}</Notice>
      ) : (
        <ListGroup>
          {state.report.repositories.length ? (
            <ul className="divide-aomi-border divide-y">
              {state.report.repositories.map((repository) => (
                <RepositoryRow
                  key={repository.projectId}
                  repository={repository}
                  opening={opening === repository.githubRepo}
                  onGrant={() => void openGitHub(repository.githubRepo)}
                />
              ))}
            </ul>
          ) : (
            <EmptyState
              compact
              title="No repos connected yet"
              description="You can still publish from your terminal"
            />
          )}
        </ListGroup>
      )}
      {actionError ? <Notice className="mt-3">{actionError}</Notice> : null}
    </SettingsCard>
  );
}
