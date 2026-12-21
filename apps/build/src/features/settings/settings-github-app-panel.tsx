import { UrlLink as Link } from "@/components/url-link";
import { useState } from "react";
import {
  ArrowCounterClockwiseIcon,
  ArrowSquareOutIcon,
  CircleNotchIcon,
} from "@aomi-labs/widget/icons";
import type {
  GitHubRepositoryAccess,
  GitHubRepositoryAccessStatus,
} from "@aomi-labs/deploy";

import { GitHubSignInPanel } from "@/components/control-plane/sign-in-screen";
import { launch } from "@/lib/launch-client";
import { useGitHubAppInstallations } from "./use-github-app";
import {
  ErrorPanel,
  LoadingPanel,
} from "@/components/control-plane/state-panels";
import {
  aomiButton,
  EmptyState,
  StatusPill,
  type StatusTone,
} from "@aomi-labs/widget/controls";

const button = aomiButton({ size: "sm" });

const accessLabel: Record<GitHubRepositoryAccessStatus, string> = {
  ok: "Access OK",
  missing_permissions: "Permissions missing",
  suspended: "Suspended",
  not_installed: "Action required",
  error: "Check failed",
};

const accessDescription: Record<GitHubRepositoryAccessStatus, string> = {
  ok: "Aomi can read this repository.",
  missing_permissions: "Grant Contents: read access to this repository.",
  suspended: "Restore this GitHub App installation.",
  not_installed: "Install the GitHub App and select this repository.",
  error: "Aomi couldn’t verify this repository. Re-check to try again.",
};

function accessTone(status: GitHubRepositoryAccessStatus): StatusTone {
  if (status === "ok") return "success";
  if (status === "missing_permissions" || status === "not_installed") {
    return "warning";
  }
  return "danger";
}

function RepositoryRow({
  repository,
  opening,
  onGrant,
}: {
  repository: GitHubRepositoryAccess;
  opening: boolean;
  onGrant: () => void;
}) {
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="flex min-w-0 flex-1 items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="text-aomi-fg break-all font-mono type-row font-normal">
            {repository.githubRepo}
          </div>
          <p className="text-aomi-muted mt-1 type-meta">{accessDescription[repository.status]}</p>
        </div>
        <StatusPill tone={accessTone(repository.status)}>
          {accessLabel[repository.status]}
        </StatusPill>
      </div>
      {repository.status !== "error" &&
        (repository.settingsUrl ? (
          <a
            className={button}
            href={repository.settingsUrl}
            target="_blank"
            rel="noreferrer"
          >
            {repository.status === "ok" ? "Manage" : "Review access"}
            <ArrowSquareOutIcon className="size-3" />
          </a>
        ) : repository.status !== "ok" ? (
          <button
            type="button"
            className={button}
            onClick={onGrant}
            disabled={opening}
          >
            {opening ? (
              <CircleNotchIcon className="size-3 animate-spin" />
            ) : (
              <ArrowSquareOutIcon className="size-3" />
            )}
            {opening ? "Opening GitHub…" : "Grant access"}
          </button>
        ) : null)}
    </li>
  );
}

export function SettingsGitHubAppPanel() {
  const { state, refetch, refetching } = useGitHubAppInstallations();
  const [openingProjectId, setOpeningProjectId] = useState<number | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  async function grant(repository: GitHubRepositoryAccess) {
    setOpeningProjectId(repository.projectId);
    setActionError(null);
    try {
      window.location.assign(
        await launch.githubAppInstallUrl({
          platform: repository.platform,
          repo: repository.githubRepo,
          returnTo: `${window.location.origin}/settings/general#github-app`,
        }),
      );
    } catch {
      setOpeningProjectId(null);
      setActionError("Couldn’t open GitHub. Try again.");
    }
  }

  return (
    <section id="github-app" className="max-w-2xl scroll-mt-24 space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-3">
          <h2 className="type-section-page text-aomi-fg">
            GitHub repository access
          </h2>
          <p className="text-aomi-muted type-row font-normal leading-6">
            Review GitHub access for connected repositories. You can publish
            from your terminal or CI with a <Link href="/keys" className="underline">builder key</Link>.{" "}
            <Link href="/new" className="underline">Get publishing instructions</Link>
          </p>
        </div>
        {state.status !== "loading" && state.status !== "signed_out" && (
          <button
            type="button"
            className={button}
            onClick={() => {
              setActionError(null);
              refetch();
            }}
            disabled={refetching}
          >
            <ArrowCounterClockwiseIcon
              className={`size-3 ${refetching ? "animate-spin" : ""}`}
            />
            {refetching ? "Checking…" : "Re-check"}
          </button>
        )}
      </div>

      {state.status === "loading" && (
        <LoadingPanel label="Checking GitHub repository access…" />
      )}
      {state.status === "signed_out" && <GitHubSignInPanel />}
      {state.status === "error" && <ErrorPanel message={state.error} />}
      {state.status === "ready" && state.report.repositories.length === 0 && (
        <div className="border-aomi-border bg-aomi-raised rounded-card border">
          <EmptyState
            compact
            title="No repositories are connected yet"
            description="You can publish a package or agent without connecting GitHub here."
          />
        </div>
      )}
      {state.status === "ready" && state.report.repositories.length > 0 && (
        <div className="space-y-3">
          <p className="text-aomi-muted type-row font-normal">
            {state.report.status === "ok"
              ? `All ${state.report.repositories.length} connected repositories are accessible.`
              : "Some connected repositories need attention."}
          </p>
          <ul className="border-aomi-border bg-aomi-raised divide-aomi-border rounded-card divide-y border">
            {state.report.repositories.map((repository) => (
              <RepositoryRow
                key={repository.projectId}
                repository={repository}
                opening={openingProjectId === repository.projectId}
                onGrant={() => void grant(repository)}
              />
            ))}
          </ul>
        </div>
      )}
      {actionError && (
        <p role="alert" className="text-aomi-danger type-row font-normal">
          {actionError}
        </p>
      )}
    </section>
  );
}
