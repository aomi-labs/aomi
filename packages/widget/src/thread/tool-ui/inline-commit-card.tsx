"use client";

import { useState, type FC } from "react";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import {
  AomiApiError,
  CommitApprovalForbiddenError,
  CommitExpiredError,
  CommitStaleError,
  isMessageCommit,
  projectCommitLifecycle,
  type CommitView,
} from "@aomi-labs/client";
import {
  ArrowSquareOutIcon,
  CheckCircleIcon,
  ShieldCheckIcon,
  ShieldWarningIcon,
  WarningIcon,
  XCircleIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { accountChangeNotices } from "@/commit/approval";
import { useApprovalAuthority } from "@/commit/approval-authority";
import { useSignUrl } from "@/commit/sign-href";
import { useActivityPanel } from "@/sidebar/activity/activity-panel-context";

function commitSummaryLabel(commit: CommitView): string {
  if (isMessageCommit(commit)) return "Signature request";
  const legs = commit.batch?.ordered_commit_ids.length ?? 1;
  return legs > 1 ? `${legs} transactions ready` : "Transaction ready";
}

function approveButtonLabel(commit: CommitView): string {
  if (isMessageCommit(commit)) return "Approve message";
  const legs = commit.batch?.ordered_commit_ids.length ?? 1;
  return legs > 1 ? `Approve ${legs} transactions` : "Approve transaction";
}

function inlineApprovalError(error: unknown): string {
  if (error instanceof CommitStaleError)
    return "This request changed. Review it again.";
  if (error instanceof CommitExpiredError)
    return "Expired · nothing was signed";
  if (error instanceof AomiApiError) {
    const rule = (
      error.details as { rule?: { message?: unknown } } | undefined
    )?.rule;
    if (typeof rule?.message === "string" && rule.message) return rule.message;
    return "Couldn't approve right now. Review in the Activity panel.";
  }
  return error instanceof Error ? error.message : "Approval failed.";
}

/**
 * Tier 1A inline thread card for durable commits (`awaiting_approval` or
 * `needs_signature`). Always delegates signing/approval through
 * `commitController` with version + review digest locking — never through
 * ephemeral chat tool results.
 */
export const InlineCommitCard: FC<{ commit: CommitView }> = ({ commit }) => {
  const runtime = useOptionalAomiRuntime();
  const commitController = runtime?.commitController;
  const authority = useApprovalAuthority();
  const { setOpen: setActivityOpen } = useActivityPanel();
  const [busy, setBusy] = useState(false);
  const [forbidden, setForbidden] = useState(false);
  const [error, setError] = useState<string>();

  const id = commit.commit_id;
  const linkOnly = !authority || forbidden;
  const signUrl = useSignUrl(linkOnly ? id : undefined);
  const lifecycle = projectCommitLifecycle(commit);
  const notices = accountChangeNotices(commit);

  const isParked = commit.state === "awaiting_approval";
  const needsSignature = commit.state === "needs_signature";

  // Terminal / settled commit receipt.
  if (!isParked && !needsSignature) {
    const isConfirmed = commit.state === "confirmed";
    return (
      <div
        data-tier="1a-commit"
        data-commit-id={id}
        data-commit-state={commit.state}
        className="aui-inline-commit-receipt my-2 flex items-center justify-between gap-3 rounded-card border border-aomi-border bg-aomi-raised/60 px-3.5 py-2.5"
      >
        <div className="flex min-w-0 items-center gap-2">
          {isConfirmed ? (
            <CheckCircleIcon className="size-4 shrink-0 text-aomi-success" />
          ) : (
            <XCircleIcon className="size-4 shrink-0 text-aomi-muted" />
          )}
          <span className="truncate font-medium text-aomi-fg type-meta">
            {commitSummaryLabel(commit)}
          </span>
        </div>
        <span className="shrink-0 text-aomi-muted type-meta">
          {lifecycle.label}
        </span>
      </div>
    );
  }

  const runStep = async (
    work: () => Promise<unknown>,
    onError?: (caught: unknown) => boolean | void,
  ) => {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (caught) {
      if (onError?.(caught)) return;
      setError(inlineApprovalError(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-tier="1a-commit"
      data-commit-id={id}
      data-commit-state={commit.state}
      className="aui-inline-commit-card my-2 overflow-hidden rounded-card border border-aomi-border bg-aomi-surface"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-aomi-border bg-aomi-raised px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          {isParked ? (
            <ShieldWarningIcon className="size-4 shrink-0 text-aomi-fg" />
          ) : (
            <ShieldCheckIcon className="size-4 shrink-0 text-aomi-fg" />
          )}
          <span className="font-medium text-aomi-fg type-row">
            {commitSummaryLabel(commit)}
          </span>
        </div>
        <span className="rounded-full border border-aomi-border bg-aomi-surface px-2 py-0.5 text-[10.5px] font-medium text-aomi-muted">
          {lifecycle.label}
        </span>
      </div>

      <div className="flex flex-col gap-2.5 p-3.5">
        <p className="text-aomi-muted type-meta">
          {isParked
            ? "Aomi signs with your agent wallet after you approve. Review full simulation and wallet impact in Activity."
            : "Review the simulated effects and sign with your connected wallet."}
        </p>

        {notices.map((notice) => (
          <div
            key={notice}
            className="flex items-start gap-2 rounded-control border border-aomi-border bg-aomi-raised/70 px-2.5 py-2 text-aomi-fg type-meta"
          >
            <WarningIcon className="mt-0.5 size-3.5 shrink-0 text-aomi-warning" />
            <span>{notice}</span>
          </div>
        ))}

        {error ? (
          <p role="alert" className="text-aomi-danger type-meta">
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => setActivityOpen(true)}
            className="text-aomi-muted type-meta transition-colors hover:text-aomi-fg hover:underline"
          >
            Inspect in Activity
          </button>

          <div className="flex items-center gap-2">
            {isParked && commitController ? (
              <>
                <AomiButton
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    void runStep(() => commitController.reject(id))
                  }
                >
                  Reject
                </AomiButton>
                {linkOnly && signUrl ? (
                  <a
                    href={signUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex h-8 items-center gap-1.5 rounded-control bg-aomi-fg px-3 font-medium text-aomi-bg type-control hover:opacity-90"
                  >
                    <span>Approve on Aomi</span>
                    <ArrowSquareOutIcon className="size-3.5" />
                  </a>
                ) : (
                  <AomiButton
                    size="sm"
                    disabled={busy || linkOnly}
                    onClick={() =>
                      void runStep(
                        () =>
                          commitController.approve(id, {
                            expectedVersion: commit.version,
                            expectedReviewDigest: commit.review?.digest ?? "",
                          }),
                        (caught) => {
                          if (caught instanceof CommitApprovalForbiddenError) {
                            setForbidden(true);
                            return true;
                          }
                          if (caught instanceof CommitStaleError) {
                            void commitController
                              .refresh(id)
                              .catch(() => undefined);
                          }
                        },
                      )
                    }
                  >
                    {busy ? "Approving…" : approveButtonLabel(commit)}
                  </AomiButton>
                )}
              </>
            ) : (
              <AomiButton size="sm" onClick={() => setActivityOpen(true)}>
                Review &amp; sign
              </AomiButton>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
