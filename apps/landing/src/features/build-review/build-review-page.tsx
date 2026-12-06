import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AomiButton,
  AomiLogo,
  createWidgetX402Client,
  LoadingPane,
  useAomiWalletKit,
  useWalletPicker,
  WalletPicker,
  WalletPickerProvider,
  WidgetScope,
} from "@aomi-labs/widget/host-composition";
import { LandingWalletKitProvider } from "@/features/products/widget/landing-wallet-kit-provider";
import {
  createBuildsApi,
  evmChainId,
  isFree,
  isSolana,
  LINK_ERROR,
  managedSender,
  parseReviewLink,
  ReviewError,
  withPriceGuard,
  type BuildPreview,
  type BuildsApi,
} from "./build-review-api";
import {
  BuildReviewView,
  ReviewErrorPanel,
  type SentTx,
} from "./build-review-view";
import { CircleNotchIcon, WalletIcon } from "./icons";
import {
  payAndSign,
  paymentClient,
  senderMismatch,
  walletReady,
  wrongWallet,
  type PayPhase,
} from "./pay-and-sign";
import { ManagedSenderNotice } from "./managed-sender";
import { useBuild } from "./use-build";

const API_BASE = process.env.NEXT_PUBLIC_BACKEND_URL ?? "";

/** `aomi.dev/b/<bld_id>#<cap>`: see one Build, pay for it, sign it. */
export function BuildReviewPage({ id }: { id: string }) {
  // The cap is in the fragment, which browsers never send to a server.
  const [link] = useState(() =>
    typeof window === "undefined"
      ? null
      : parseReviewLink(id, window.location.hash),
  );
  // Once read, drop the cap from the address bar and history, so it is not
  // copied, synced or shared with the URL.
  useEffect(() => {
    if (link && window.location.hash)
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      );
  }, [link]);
  const api = useMemo(
    () => (link ? createBuildsApi({ apiBase: API_BASE, link }) : null),
    [link],
  );

  return (
    <main className="min-h-dvh w-full bg-aomi-bg text-aomi-fg">
      <div className="mx-auto flex w-full max-w-[640px] flex-col gap-6 px-4 pt-5 pb-16 sm:px-6">
        <a href="/" aria-label="Aomi" className="w-fit text-[17px]">
          <AomiLogo />
        </a>
        {api ? (
          <LandingWalletKitProvider>
            <WidgetScope>
              <WalletPickerProvider>
                <Review api={api} review={link!.cap} />
                <WalletPicker />
              </WalletPickerProvider>
            </WidgetScope>
          </LandingWalletKitProvider>
        ) : (
          <ReviewErrorPanel error={LINK_ERROR} />
        )}
      </div>
    </main>
  );
}

function Review({ api, review }: { api: BuildsApi; review: string }) {
  const { build, error } = useBuild(api);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(timer);
  }, []);

  if (!build && error) return <ReviewErrorPanel error={error} />;
  if (!build) return <LoadingPane label="Loading the Build" className="h-64" />;
  return (
    <Loaded
      api={api}
      build={build}
      review={review}
      readError={error}
      now={now}
    />
  );
}

function Loaded({
  api,
  build,
  review,
  readError,
  now,
}: {
  api: BuildsApi;
  build: BuildPreview;
  /** The link's cap: an `rcap_` lets the wallet's account claim the Build. */
  review: string;
  readError: ReviewError | null;
  now: number;
}) {
  const kit = useAomiWalletKit();
  const { openPicker } = useWalletPicker();
  const [clientRequestId] = useState(() => crypto.randomUUID());
  const [sent, setSent] = useSentTxs(build);
  const [phase, setPhase] = useState<PayPhase | null>(null);
  const [actionError, setActionError] = useState<ReviewError | null>(null);

  const chainId = evmChainId(build.chain);
  const chain = kit.supportedChains?.find((item) => item.id === chainId);
  const chainLabel = isSolana(build.chain)
    ? "Solana"
    : (chain?.name ?? `EVM chain ${chainId ?? build.chain}`);
  const explorer = useCallback(
    (hash: string) => {
      if (isSolana(build.chain)) return `https://solscan.io/tx/${hash}`;
      const base = chain?.blockExplorers?.default.url;
      return base ? `${base.replace(/\/+$/, "")}/tx/${hash}` : undefined;
    },
    [build.chain, chain],
  );

  const expired = build.state === "expired" || build.expires_at * 1000 <= now;
  const blocked = build.policy?.passes === false;
  const done = sent.length >= build.txs.length && build.txs.length > 0;
  const connected = walletReady(build, kit);
  const mismatch = connected ? senderMismatch(build, kit) : null;
  const free = isFree(build.price);
  const family = isSolana(build.chain) ? "Solana" : "EVM";
  const managed = managedSender(build);

  const run = async () => {
    setActionError(null);
    if (!connected) {
      openPicker({
        purpose: {
          icon: <WalletIcon />,
          text: `To sign this Build with your ${family} wallet`,
        },
      });
      return;
    }
    // The connected wallet is not the one the Build simulated: offer to switch, never pay.
    if (mismatch) {
      setActionError(wrongWallet(mismatch));
      openPicker({
        purpose: { icon: <WalletIcon />, text: `To sign with ${mismatch}` },
      });
      return;
    }
    try {
      await payAndSign({
        api,
        build,
        wallet: kit,
        clientRequestId,
        alreadySent: sent,
        explorer,
        onPhase: setPhase,
        onSent: (tx) => setSent((previous) => [...previous, tx]),
        pay: () => {
          const client = paymentClient(build, kit, createWidgetX402Client(kit));
          if (!client) {
            openPicker({
              purpose: { icon: <WalletIcon />, text: "To pay in USDC" },
            });
            throw new ReviewError({
              code: "payment_wallet_required",
              reason:
                "Paying needs a wallet that holds USDC on the payment network: an EVM wallet, or a Solana wallet for a Build paid on its own cluster.",
              fix: "Connect a wallet that can pay, then choose Pay and sign again.",
              retryable: true,
            });
          }
          return withPriceGuard(client, build.price);
        },
      });
    } catch (error) {
      setActionError(
        error instanceof ReviewError
          ? error
          : new ReviewError({
              code: "unexpected",
              reason: "Something went wrong while paying or signing.",
              fix: "Reload the page and try again. You won't pay twice.",
              retryable: true,
            }),
      );
    } finally {
      setPhase(null);
    }
  };

  const busy = phase !== null;
  const label = busy
    ? phase.kind === "paying"
      ? free
        ? "Getting the transactions"
        : "Paying"
      : `Signing ${phase.index + 1} of ${phase.total}`
    : !connected
      ? `Connect a ${family} wallet`
      : mismatch
        ? "Switch wallet"
        : free
          ? "Sign"
          : "Pay and sign";

  const actions = done ? (
    <p className="type-row text-aomi-success">
      All transactions were sent from your wallet.
    </p>
  ) : expired ? (
    <p className="type-meta text-aomi-muted">
      This Build has expired. Ask for a new one.
    </p>
  ) : build.state === "committed" ? (
    <p className="type-meta text-aomi-muted">
      Aomi already signed and sent this Build.
    </p>
  ) : blocked ? null : managed ? (
    <ManagedSenderNotice
      signer={managed}
      commit={
        review.startsWith("rcap_")
          ? { build: build.id, digest: build.digest, review }
          : undefined
      }
    />
  ) : (
    <div className="flex flex-col gap-2">
      <AomiButton
        variant="primary"
        className="h-11 w-full"
        disabled={busy}
        onClick={() => void run()}
      >
        {busy ? (
          <CircleNotchIcon aria-hidden className="size-4 animate-spin" />
        ) : null}
        {label}
      </AomiButton>
      <p className="type-meta text-aomi-muted">
        {free
          ? "This Build is free. Your wallet signs each transaction in order."
          : "Your wallet signs one USDC payment, then each transaction in order. Paying again for this Build costs nothing."}
      </p>
    </div>
  );

  return (
    <BuildReviewView
      build={build}
      chainLabel={chainLabel}
      now={now}
      sent={sent}
      error={actionError ?? readError}
      actions={actions}
    />
  );
}

/**
 * Hashes this browser already sent for the Build and digest, kept across
 * reloads so a retry never sends a transaction twice.
 */
function useSentTxs(build: BuildPreview) {
  const key = `aomi:build-review:${build.id}:${build.digest}`;
  const [sent, setSent] = useState<SentTx[]>(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
      return Array.isArray(stored) ? (stored as SentTx[]) : [];
    } catch {
      return [];
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(sent));
    } catch {
      // Storage can be off; the page still works for this visit.
    }
  }, [key, sent]);
  return [sent, setSent] as const;
}
