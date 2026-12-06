import { useState } from "react";
import type { BuildPreview, BuildSigner } from "./build-review-api";

/**
 * Aomi holds this sender's key, so no browser wallet or payment here could
 * produce its signature. Only the account that holds it can commit, through
 * its own signed-in agent; Aomi refuses the `aomi_commit` from any other.
 */
export function ManagedSenderNotice({
  signer,
  build,
  review,
}: {
  signer: BuildSigner;
  build: BuildPreview;
  /** The link's cap: only an `rcap_` lets the holding account claim the Build. */
  review: string;
}) {
  const [copied, setCopied] = useState(false);
  const request = review.startsWith("rcap_")
    ? `Commit this Aomi Build with aomi_commit ${JSON.stringify({ build: build.id, digest: build.digest, review })}`
    : null;
  return (
    <div className="flex flex-col gap-2">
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
            className="rounded-chip bg-aomi-surface-2 p-2 type-meta break-all"
            data-testid="managed-commit-request"
          >
            {request}
          </code>
          <button
            type="button"
            className="h-10 w-full rounded-chip border border-aomi-border type-row"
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
