import { useState } from "react";
import type { BuildSigner } from "./build-review-api";

/** What the holding account's agent sends to commit this Build. */
export type ManagedCommit = { build: string; digest: string; review: string };

/**
 * The `aomi_commit` call that claims this anonymous Build for the account
 * holding its managed sender and commits it there. The review cap alone
 * cannot commit: Aomi checks that the signed-in account holds the sender.
 */
export function commitRequest(commit: ManagedCommit): string {
  return `Commit this Aomi Build with aomi_commit ${JSON.stringify(commit)}`;
}

/**
 * The sender is an Aomi-managed wallet: its key stays in Aomi, so the page
 * explains who can approve it instead of asking for a browser wallet or a
 * payment that could never produce its signature. The account that holds it
 * commits through its own signed-in Aomi agent, which runs that wallet's
 * rules and asks for approval where they say so.
 */
export function ManagedSenderNotice({
  signer,
  commit,
}: {
  signer: BuildSigner;
  commit?: ManagedCommit;
}) {
  const [copied, setCopied] = useState(false);
  const request = commit ? commitRequest(commit) : null;
  return (
    <div className="flex flex-col gap-2" data-testid="managed-sender">
      <p className="type-row">
        This Build is signed by{" "}
        {signer.label ? `${signer.label} (${signer.address})` : signer.address},
        an Aomi-managed wallet.
      </p>
      <p className="type-meta text-aomi-muted">
        Its key stays in Aomi, so a browser wallet such as MetaMask cannot sign
        for it, and nothing is charged here. Only the Aomi account that holds
        this wallet can commit it, under that wallet&apos;s rules.
      </p>
      {request ? (
        <>
          <p className="type-meta text-aomi-muted">
            Signed in as that account, give this request to an agent connected
            to Aomi MCP, such as Claude, Codex or the Aomi CLI. Any other
            account is refused, and nothing is charged.
          </p>
          <code
            className="type-meta break-all rounded-chip bg-aomi-surface-2 p-2"
            data-testid="managed-commit-request"
          >
            {request}
          </code>
          <button
            type="button"
            className="type-row h-10 w-full rounded-chip border border-aomi-border"
            onClick={() =>
              void navigator.clipboard
                ?.writeText(request)
                .then(() => setCopied(true))
                .catch(() => setCopied(false))
            }
          >
            {copied ? "Copied" : "Copy commit request"}
          </button>
        </>
      ) : null}
      {signer.approve_url ? (
        <a
          className="type-row underline"
          href={signer.approve_url}
          target="_blank"
          rel="noreferrer"
        >
          Sign in to Aomi to approve
        </a>
      ) : null}
    </div>
  );
}
