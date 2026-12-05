import type { BuildSigner } from "./build-review-api";
/**
 * The sender is an Aomi-managed wallet: its key stays in Aomi, so the page
 * explains who can approve it instead of asking for a browser wallet or a
 * payment that could never produce its signature.
 */
export function ManagedSenderNotice({ signer }: { signer: BuildSigner }) {
  return (
    <div className="flex flex-col gap-2" data-testid="managed-sender">
      <p className="type-row">
        This Build is signed by{" "}
        {signer.label ? `${signer.label} (${signer.address})` : signer.address},
        an Aomi-managed wallet.
      </p>
      <p className="type-meta text-aomi-muted">
        Its key stays in Aomi, so a browser wallet such as MetaMask cannot sign
        for it, and nothing is charged here. Sign in to Aomi (for example with
        Google) as the account that holds this wallet and approve the Build
        there, under that wallet&apos;s rules.
      </p>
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
