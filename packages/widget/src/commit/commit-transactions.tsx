"use client";

import { walletAsked } from "./settlement";
import { LazyMotion, domMax } from "motion/react";
import type { CommitHandle, CommitReview, CommitView } from "@aomi-labs/client";
import { isMessageReview, projectCommitLifecycle } from "@aomi-labs/client";
import {
  faceOf,
  messageCard,
  type ActivityTransaction,
} from "@/sidebar/activity/model";
import { svmTransactionLabel } from "@/sidebar/activity/transaction-label";
import {
  HistoryRow,
  ToSignWell,
  TransactionCard,
  waitingForPrevious,
} from "@/sidebar/activity/transactions";

/** The commit's transactions as the sidebar's cards, in signing order. */
export function commitTransactions(
  view: CommitView,
  review: CommitReview,
): ActivityTransaction[] {
  const base = {
    turnId: null,
    raw: {},
    stage: "committed" as const,
    commit: view,
  };
  return review.type === "execute_evm"
    ? review.transactions.map((tx, index) => ({
        ...base,
        id: `${view.commit_id}:${index}`,
        family: "evm" as const,
        label: tx.label,
        kind: tx.kind,
        chainId: tx.chain_id,
      }))
    : review.type === "execute_svm"
      ? review.transactions.map((tx, index) => ({
          ...base,
          id: `${view.commit_id}:${index}`,
          family: "svm" as const,
          label: svmTransactionLabel(tx),
          kind: tx.kind,
          cluster: tx.cluster,
        }))
      : isMessageReview(review)
        ? [
            {
              ...base,
              id: `commit:${view.commit_id}`,
              family: view.chain_family,
              ...messageCard(review, view),
            },
          ]
        : [];
}

/**
 * The sign page's transactions, drawn as the panel draws them: while the
 * request is open, its rows (Stage · Simulate · Commit · Signed) in the To
 * sign well; once Commit Service has settled it (`history`), History lines,
 * where a confirmed one links to the explorer. A batch's review lists every
 * member's transaction, so each row follows its own member. Progress comes
 * from Commit Service only, not from the browser wallet's receipt.
 */
export function CommitTransactions({
  handle,
  review,
  history = false,
  checkWallet = false,
  network = true,
}: {
  handle: CommitHandle;
  review: CommitReview;
  history?: boolean;
  checkWallet?: boolean;
  /** Off where the sheet itself names the network. */
  network?: boolean;
}) {
  const members = handle.members;
  const legs = commitTransactions(handle.view, review);
  const transactions = legs.map((leg, index) => {
    const member =
      members.length > 1 ? (members[index] ?? handle.next) : handle;
    const tx = { ...leg, commit: member.groupView };
    // A leg of a shared commit keeps its own heading, not the commit's.
    const owns = members.length > 1 || legs.length === 1;
    return { tx: { ...tx, face: faceOf(tx, owns) }, member };
  });
  if (!transactions.length) return null;
  if (history)
    return (
      <section
        aria-label="Transactions"
        className="divide-aomi-border-soft w-full divide-y"
      >
        {transactions.map(({ tx, member }) => (
          // Its own radius would bend the rule between two rows.
          <div key={tx.id}>
            <HistoryRow
              transaction={tx}
              network={network}
              checkWallet={checkWallet || walletAsked(member)}
            />
          </div>
        ))}
      </section>
    );
  return (
    <LazyMotion features={domMax}>
      <section aria-label="Transactions" className="w-full">
        <ToSignWell>
          {transactions.map(({ tx, member }) => {
            const lifecycle = projectCommitLifecycle(
              member.groupView,
              member.submissionPhase,
              member.recoveryRecord,
            );
            return (
              <TransactionCard
                key={tx.id}
                transaction={tx}
                reviewing
                current
                waitingFor={waitingForPrevious(
                  member.groupView,
                  lifecycle,
                  member.groupPlan,
                )}
                executing={[
                  "preparing",
                  "switching_chain",
                  "awaiting_wallet",
                ].includes(lifecycle.phase)}
              />
            );
          })}
        </ToSignWell>
      </section>
    </LazyMotion>
  );
}
