"use client";

import { useState, type FC } from "react";
import { useOptionalAomiRuntime } from "@aomi-labs/react";
import {
  CommitApprovalForbiddenError,
  CommitStaleError,
  isMessageCommit,
  projectCommitLifecycle,
  type CommitView,
} from "@aomi-labs/client";
import {
  ArrowSquareOutIcon,
  ShieldCheckIcon,
  ShieldWarningIcon,
  WarningIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import {
  accountChangeNotices,
  approveLabel,
  useApprovalStep,
} from "@/commit/approval";
import { useApprovalAuthority } from "@/commit/approval-authority";
import { useSignUrl } from "@/commit/sign-href";
import { useActivityPanel } from "@/sidebar/activity/activity-panel-context";

function commitSummaryLabel(commit: CommitView): string {
  if (isMessageCommit(commit)) return "Signature request";
  const legs = commit.batch?.ordered_commit_ids.length ?? 1;
  return legs > 1 ? `${legs} transactions ready` : "Transaction ready";
}

export const InlineCommitCard: FC<{ commit: CommitView }> = ({ commit }) => {
  const runtime = useOptionalAomiRuntime();
  const commitController = runtime?.commitController;
  const authority = useApprovalAuthority();
  const { setOpen: setActivityOpen } = useActivityPanel();
  const { busy, error, run, refusedByPolicy } = useApprovalStep();
  const [forbidden, setForbidden] = useState(false);

  const id = commit.commit_id;
  const linkOnly = !authority || forbidden;
  const signUrl = useSignUrl(linkOnly ? id : undefined);
  const lifecycle = projectCommitLifecycle(commit);
  const notices = accountChangeNotices(commit);

  const isParked = commit.state === "awaiting_approval";
  if (!isParked && commit.state !== "needs_signature") return null;

  return (
    <div
      data-tier="1a-commit"
      data-commit-id={id}
      data-commit-state={commit.state}
      className="aui-inline-commit-card rounded-card border-aomi-border bg-aomi-surface my-2 overflow-hidden border"
    >
      <div className="border-aomi-border bg-aomi-raised flex flex-wrap items-center justify-between gap-2 border-b px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          {isParked ? (
            <ShieldWarningIcon className="text-aomi-fg size-4 shrink-0" />
          ) : (
            <ShieldCheckIcon className="text-aomi-fg size-4 shrink-0" />
          )}
          <span className="text-aomi-fg type-row font-medium">
            {commitSummaryLabel(commit)}
          </span>
        </div>
        <span className="border-aomi-border bg-aomi-surface text-aomi-muted rounded-full border px-2 py-0.5 text-[10.5px] font-medium">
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
            className="rounded-control border-aomi-border bg-aomi-raised/70 text-aomi-fg type-meta flex items-start gap-2 border px-2.5 py-2"
          >
            <WarningIcon className="text-aomi-warning mt-0.5 size-3.5 shrink-0" />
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
            className="text-aomi-muted type-meta hover:text-aomi-fg transition-colors hover:underline"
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
                  onClick={() => void run(() => commitController.reject(id))}
                >
                  Reject
                </AomiButton>
                {linkOnly && signUrl ? (
                  <a
                    href={signUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-control bg-aomi-fg text-aomi-bg type-control inline-flex h-8 items-center gap-1.5 px-3 font-medium hover:opacity-90"
                  >
                    <span>Approve on Aomi</span>
                    <ArrowSquareOutIcon className="size-3.5" />
                  </a>
                ) : (
                  <AomiButton
                    size="sm"
                    disabled={busy || linkOnly || refusedByPolicy}
                    onClick={() =>
                      void run(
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
                    {busy ? "Approving…" : approveLabel(commit)}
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
