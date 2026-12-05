"use client";
import { cn } from "@/lib/cn";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import type {
  Action,
  ActionRequest,
  Display,
  MessageReview,
} from "@aomi-labs/client";
import {
  isMessageReview,
  reviewEligibility,
  shortAddress,
} from "@aomi-labs/client";
import {
  ArrowSquareOutIcon,
  CaretDownIcon,
  GasPumpIcon,
  ShieldCheckIcon,
  ShieldIcon,
  ShieldWarningIcon,
  WalletIcon,
} from "@/icons/ui-icons";
import { AomiButton, aomiButton } from "@/ui/aomi/button";
import { testIds } from "@/test-ids";
import { traceIcon } from "@/thread/trace-icons";
import { ImpactPanel } from "./wallet-impact";
import {
  type SupportedChain,
  visibleSimulationWarnings,
  simulationCostSummary,
  formatFeeSummary,
  focusRing,
} from "./presentation";

/** The panel's one decision: 40 px high, with every button's corner. Labels
 * never wrap: a narrow card shows their short form (`Fit`), and an ellipsis
 * is the last resort. */
const reviewButtonClass = cn(focusRing, "rounded-control h-10 min-w-0");
// One half of the "Send 1 of 3 | Send all" split button. No size variant:
// the shared container owns the radius, so the halves stay square.
const splitSegment = cn(
  aomiButton({ variant: "primary", size: null }),
  focusRing,
  "type-control h-10 rounded-none px-3 @max-[17.5rem]/review:px-2.5",
);

/** A label in its full form, or its short form when the card is narrow
 * (the review is the `review` container). One line either way. The
 * element that holds it carries the full form as its accessible name. */
function Fit({ full, short }: { full: string; short?: string }) {
  if (!short || short === full)
    return <span className="min-w-0 truncate">{full}</span>;
  return (
    <>
      <span className="@max-[17.5rem]/review:hidden min-w-0 truncate">
        {full}
      </span>
      <span
        aria-hidden="true"
        className="@max-[17.5rem]/review:inline hidden min-w-0 truncate"
      >
        {short}
      </span>
    </>
  );
}

/** The signer isn't the active wallet: the primary action gets it ready first. */
export type ConnectAction = {
  label: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  variant?: "primary" | "secondary";
};

export type TransactionReviewData = Pick<Action, "id" | "revision"> & {
  request: ActionRequest;
  /** The commit card's decoded details: the host names each approved
   * spender (`Spender`). */
  details?: Display["details"];
  /** The commit card's pills: its wallet pill names the signer. */
  chips?: Display["chips"];
};

type WalletChip = Extract<Display["chips"][number], { kind: "wallet" }>;

/** One account by its chain's rules: an EVM address in any case. */
const sameAccount = (a: string, b: string) =>
  a.startsWith("0x") ? a.toLowerCase() === b.toLowerCase() : a === b;

type StatusLink = { label: string; href: string };

const statusActionClass =
  "text-aomi-fg font-medium underline underline-offset-2";

/** Where to decide the earlier review a refused signature waits for. */
export const olderReviewLink = (href: string | undefined) =>
  href ? { label: "Open the earlier review", href } : undefined;

export function TransactionReview({
  review,
  supportedChains,
  approving = false,
  approveDisabled = false,
  approveHidden = false,
  approveLabel,
  pendingLabel,
  approveHref,
  connect,
  note,
  notices = [],
  rejectDisabled = false,
  status,
  statusIsError = false,
  statusAction,
  recoveringExistingAttempt = false,
  onApprove,
  onApproveAll,
  approveAllDisabled = false,
  batchProgress,
  submitting = false,
  prompts = 0,
  onReject,
}: {
  review: TransactionReviewData;
  supportedChains?: readonly SupportedChain[];
  approving?: boolean;
  approveDisabled?: boolean;
  /** Approving cannot work (a wallet policy refused it): only Reject is offered. */
  approveHidden?: boolean;
  approveLabel?: string;
  pendingLabel?: string;
  /** Approve happens elsewhere: the primary action opens this URL. */
  approveHref?: string;
  connect?: ConnectAction;
  /** One line above the actions, e.g. who signs after approval. */
  note?: string;
  /** Warnings the commit itself carries, shown with the simulation's. */
  notices?: readonly string[];
  rejectDisabled?: boolean;
  status?: string;
  statusIsError?: boolean;
  /** A text action after the status, e.g. where to change what refused it.
   * With `href` it opens a page beside this one, which keeps its signature. */
  statusAction?: { label: string; onClick: () => void } | StatusLink;
  recoveringExistingAttempt?: boolean;
  onApprove: () => void;
  onApproveAll?: () => void;
  approveAllDisabled?: boolean;
  /** Which group of the queue this is. */
  batchProgress?: { current: number; total: number };
  /** Groups are going out one after another. */
  submitting?: boolean;
  /** Wallet prompts this group asks for. */
  prompts?: number;
  onReject: () => void;
}) {
  const reviewRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const review = reviewRef.current;
    if (!review) return;
    // Reveal within the sidebar without moving the chat's clipping ancestors.
    const rail = review.closest<HTMLElement>(".aui-activity-sidebar");
    if (rail) {
      const overflow =
        review.getBoundingClientRect().bottom -
        rail.getBoundingClientRect().bottom;
      if (overflow > 0) rail.scrollTop += overflow + 16;
    }
  }, [review.id, review.revision]);
  const simulation =
    review.request.type === "sign" ? undefined : review.request.simulation;
  const eligibility = reviewEligibility(review.request);
  // A message commit: its decoded rows and its check stand in for the
  // simulation; nothing runs on chain.
  const message = isMessageReview(review.request) ? review.request : undefined;
  const messageReview: MessageReview | undefined = message
    ? (message.messageReview ?? { kind: "generic", rows: [] })
    : undefined;
  const warnings = [
    ...notices,
    ...(messageReview
      ? messageReview.warning
        ? [messageReview.warning]
        : []
      : visibleSimulationWarnings(simulation)),
  ];
  const simulationFailed =
    simulation?.status === "failed" ||
    simulation?.guards.some((guard) => guard.status === "failed");
  const failed =
    !recoveringExistingAttempt &&
    (eligibility ? eligibility.state !== "eligible" : simulationFailed);
  const request = review.request;
  // A signed Solana transaction is still sent; any other sign is a message.
  const signs =
    request.type === "sign" && request.executionKind !== "transaction";
  const count = request.type === "sign" ? 1 : request.transactions.length;
  // [full, short]: the short form is for a narrow card.
  const action: [string, string] = approveLabel
    ? [approveLabel, approveLabel]
    : signs
      ? ["Sign message", "Sign"]
      : count > 1
        ? [`Send ${count} transactions`, `Send ${count}`]
        : ["Send transaction", "Send"];
  const progress =
    batchProgress && `${batchProgress.current} of ${batchProgress.total}`;
  const label: [string, string] =
    approveLabel || !progress ? action : [`Send ${progress}`, progress];
  const busy = approving || submitting;
  const busyLabel = pendingLabel ?? (signs ? "Signing…" : "Sending…");
  const split = Boolean(onApproveAll && batchProgress && !busy);
  const signers =
    request.type === "sign"
      ? [request.signer]
      : request.type === "execute_evm"
        ? request.transactions.map((tx) => tx.from)
        : request.transactions.map((tx) => tx.payer);
  // The simulation reports every account the transaction touches; the card
  // shows what the signing wallet gains and loses (as Telegram does).
  const ownChanges = (simulation?.balanceChanges ?? []).filter(
    (change) =>
      !change.account ||
      signers.some((signer) => signer && sameAccount(signer, change.account!)),
  );
  return (
    <section
      ref={reviewRef}
      data-testid={testIds.txReview}
      data-action-id={review.id}
      aria-label="Wallet impact"
      className="@container/review text-aomi-fg animate-in fade-in-0 slide-in-from-top-2 duration-slow mt-3 min-w-0 motion-reduce:animate-none"
    >
      {warnings.length > 0 && (
        <div className="border-aomi-warning-line bg-aomi-warning-tint text-aomi-warning rounded-card type-meta mb-3 border p-3">
          {warnings.map((warning, index) => (
            <p key={index} className="break-words">
              {warning}
            </p>
          ))}
        </div>
      )}
      <div className="space-y-3">
        <ImpactPanel
          key={`${review.id}-${review.revision}`}
          request={request}
          balanceChanges={ownChanges}
          approvals={simulation?.approvals ?? []}
          details={review.details}
          message={messageReview}
          supportedChains={supportedChains}
          showNetwork
          failed={simulationFailed ?? false}
        />
        {request.type === "sign" ? (
          <SigningRequestMetadata request={request} />
        ) : null}
        <ReviewFacts
          signers={[...new Set(signers)].filter(Boolean) as string[]}
          wallets={review.chips?.filter(
            (chip): chip is WalletChip => chip.kind === "wallet",
          )}
          signatures={!failed && prompts > 1 ? prompts : 0}
          check={
            message && eligibility?.state === "eligible"
              ? "check"
              : simulation && !simulationFailed
                ? simulation.status === "passed"
                  ? "passed"
                  : "unavailable"
                : undefined
          }
          coverage={
            eligibility?.state === "eligible" && eligibility.reason
              ? eligibility.reason
              : undefined
          }
          guard={
            request.transactionSafety
              ? request.transactionSafety.assessment.coverage === "supported"
                ? "full"
                : "limited"
              : request.type === "sign"
                ? undefined
                : "none"
          }
          networkFee={simulation?.networkFee}
          gas={simulationCostSummary(simulation)}
          fee={
            simulation?.fees.length
              ? formatFeeSummary(simulation.fees, true)
              : undefined
          }
        />
      </div>
      {/* The exact signed payload, always: rows summarize it, they never
          replace it (a long message's text row is cut short). */}
      {request.type === "sign" && (
        <details className="type-meta text-aomi-muted mt-3">
          <summary
            className={cn(focusRing, "rounded-control w-fit cursor-pointer")}
          >
            {message ? "Full message" : "Signing request"}
          </summary>
          <pre className="bg-aomi-surface rounded-control mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all p-2">
            {message
              ? message.payloads
                  .map((payload) =>
                    payload.kind === "evm_personal"
                      ? payload.message
                      : JSON.stringify(
                          payload.kind === "evm_typed_data"
                            ? payload.typed_data
                            : payload,
                          null,
                          2,
                        ),
                  )
                  .join("\n\n")
              : JSON.stringify(request, null, 2)}
          </pre>
        </details>
      )}
      {status && (
        <p
          role={statusIsError ? "alert" : "status"}
          className="type-meta text-aomi-muted mt-3"
        >
          {status}
          {statusAction ? (
            <>
              {" "}
              {"href" in statusAction ? (
                <a
                  href={statusAction.href}
                  target="_blank"
                  rel="noreferrer"
                  className={statusActionClass}
                >
                  {statusAction.label}
                </a>
              ) : (
                <button
                  type="button"
                  onClick={statusAction.onClick}
                  className={statusActionClass}
                >
                  {statusAction.label}
                </button>
              )}
            </>
          ) : null}
        </p>
      )}
      {note && !failed ? (
        <p className="type-meta text-aomi-muted mt-3">{note}</p>
      ) : null}
      <footer
        className={
          failed || approveHidden
            ? "mt-3"
            : split
              ? "mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-2"
              : "mt-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] gap-2"
        }
      >
        <AomiButton
          variant="danger"
          className={reviewButtonClass}
          onClick={onReject}
          disabled={approving || rejectDisabled}
        >
          <span className="truncate">
            {failed ? "Reject request" : "Reject"}
          </span>
        </AomiButton>
        {!failed &&
          !approveHidden &&
          (connect ? (
            <AomiButton
              variant={connect.variant ?? "secondary"}
              className={reviewButtonClass}
              onClick={connect.onClick}
              disabled={approving || connect.disabled}
            >
              {connect.label}
            </AomiButton>
          ) : split ? (
            <div className="rounded-control bg-aomi-action-primary text-aomi-action-ink flex min-w-0 overflow-hidden">
              <button
                type="button"
                onClick={onApprove}
                disabled={approveDisabled}
                aria-label={label[0]}
                title={label[0]}
                className={`${splitSegment} min-w-0 flex-1`}
              >
                <Fit full={label[0]} short={label[1]} />
              </button>
              <span
                className="bg-aomi-muted my-2 w-px shrink-0"
                aria-hidden="true"
              />
              <button
                type="button"
                onClick={onApproveAll}
                disabled={approveDisabled || approveAllDisabled}
                className={splitSegment}
              >
                Send all
              </button>
            </div>
          ) : approveHref ? (
            <a
              href={approveHref}
              target="_blank"
              rel="noreferrer"
              className={cn(
                aomiButton({ variant: "primary" }),
                reviewButtonClass,
              )}
            >
              <span className="min-w-0 truncate">
                {approveLabel ?? "Approve on Aomi"}
              </span>
              <ArrowSquareOutIcon />
            </a>
          ) : (
            <AomiButton
              variant="primary"
              className={reviewButtonClass}
              onClick={onApprove}
              disabled={busy || approveDisabled}
              aria-label={busy ? busyLabel : label[0]}
              title={busy ? busyLabel : label[0]}
            >
              <WalletIcon />
              {busy ? (
                <Fit full={busyLabel} />
              ) : (
                <Fit full={label[0]} short={label[1]} />
              )}
            </AomiButton>
          ))}
      </footer>
    </section>
  );
}
function SigningRequestMetadata({
  request,
}: {
  request: Extract<ActionRequest, { type: "sign" }>;
}) {
  if (!request.broadcaster) return null;
  return (
    <dl className="border-aomi-border bg-aomi-raised rounded-card type-meta grid gap-2 border p-3">
      <div className="flex items-start justify-between gap-3">
        <dt className="text-aomi-muted">Submitted by</dt>
        <dd className="max-w-[60%] break-words text-right font-medium">
          {request.broadcaster}
        </dd>
      </div>
    </dl>
  );
}

/**
 * The facts under the balance changes, in two lines. Line 1: the signing
 * wallet, how it signs and the network fee. Line 2: the checks (simulation,
 * and the guard's coverage beside it so a pass is never the only check
 * shown); a click opens the guard's reasons and the gas, with the simulated
 * fee in full.
 */
function ReviewFacts({
  signers,
  wallets = [],
  signatures,
  check,
  coverage,
  guard,
  networkFee,
  gas,
  fee,
}: {
  signers: string[];
  /** The person's wallets as the trace names them ("Rabby"). */
  wallets?: readonly WalletChip[];
  /** Wallet prompts when more than one; 0 hides the note. */
  signatures: number;
  check?: "passed" | "unavailable" | "check";
  coverage?: string;
  /** How much of the request the guards check; shown beside the simulation
   * so the reader always sees it, not only when it is limited. */
  guard?: "full" | "limited" | "none";
  /** The host's network fee text (`0.0000014 ETH (< $0.01)`). */
  networkFee?: string;
  gas: string;
  /** The simulated fee exactly; `gas` rounds it. */
  fee?: string;
}) {
  const [open, setOpen] = useState(false);
  const reasons = coverage?.split(" · ").filter(Boolean) ?? [];
  const shownGuard = coverage ? "limited" : guard;
  const detailsId = useId();
  // [full, short] per part of the checks line; the short form is for a
  // narrow card, the full one is the button's name and tooltip.
  const checkLabel: [string, string] | undefined = check
    ? check === "check"
      ? ["Check passed", "Passed"]
      : check === "passed"
        ? ["Simulation passed", "Passed"]
        : ["Simulation unavailable", "Unavailable"]
    : undefined;
  const guardLabel: [string, string] | undefined =
    shownGuard === "limited"
      ? ["Limited coverage", "Limited"]
      : shownGuard === "full"
        ? ["Full coverage", "Full"]
        : shownGuard === "none"
          ? ["No guard coverage", "No guard"]
          : undefined;
  const checksName =
    [checkLabel?.[0], guardLabel?.[0]].filter(Boolean).join(" · ") || "Details";
  const signaturesLabel = `${signatures} signatures`;
  const walletOf = (signer: string) =>
    wallets.find(({ address }) => address && sameAccount(address, signer));
  const one = signers.length === 1 ? walletOf(signers[0]!) : undefined;
  const SignerIcon = one ? traceIcon(one.icon) : WalletIcon;
  return (
    <div className="type-meta flex min-w-0 flex-col gap-2">
      {signers.length > 0 || signatures > 1 ? (
        // One line: the fee gives way first, then the addresses (shorter,
        // then an ellipsis); the signature count never does.
        <p className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
          <SignerIcon className="text-aomi-muted size-3.5 shrink-0" />
          {signers.map((signer, index) => {
            const wallet = walletOf(signer);
            const short = shortAddress(signer, { head: 6, tail: 4 });
            return (
              <span
                key={signer}
                title={signer}
                aria-label={`Signing wallet ${signer}`}
                className="type-address flex min-w-0 truncate"
              >
                {index ? ", " : ""}
                {wallet ? (
                  // As the trace's pill names it, without its own address.
                  <Fit full={`${wallet.label.split(" · ")[0]} · ${short}`} />
                ) : (
                  <Fit
                    full={shortAddress(signer, { head: 8, tail: 6 })}
                    short={short}
                  />
                )}
              </span>
            );
          })}
          {signatures > 1 ? (
            <span
              className="text-aomi-muted flex shrink-0 gap-1.5"
              title={`${signaturesLabel}, in order`}
            >
              {signers.length ? <span aria-hidden="true">·</span> : null}
              <Fit
                full={`${signaturesLabel}, in order`}
                short={signaturesLabel}
              />
            </span>
          ) : null}
          {networkFee ? (
            <span
              title={`Network fee ≈ ${networkFee}`}
              className="text-aomi-muted min-w-0 shrink-[999] truncate"
            >
              <span aria-hidden="true">· </span>Fee ≈ {networkFee}
            </span>
          ) : null}
        </p>
      ) : null}
      <button
        type="button"
        aria-expanded={open}
        aria-controls={detailsId}
        aria-label={checksName}
        title={checksName}
        onClick={() => setOpen(!open)}
        className={cn(
          focusRing,
          "rounded-control group/facts -mx-1 flex w-fit min-w-0 max-w-[calc(100%_+_0.5rem)] items-center gap-1.5 whitespace-nowrap px-1 text-left",
        )}
      >
        {checkLabel ? (
          <span
            className={cn(
              "inline-flex min-w-0 items-center gap-1.5",
              check === "unavailable" ? "text-aomi-muted" : "text-aomi-success",
            )}
          >
            {check === "unavailable" ? (
              <ShieldIcon className="size-3.5 shrink-0" />
            ) : (
              <ShieldCheckIcon className="size-3.5 shrink-0" />
            )}
            <Fit full={checkLabel[0]} short={checkLabel[1]} />
          </span>
        ) : null}
        {checkLabel && guardLabel ? (
          <span className="text-aomi-muted shrink-0" aria-hidden="true">
            ·
          </span>
        ) : null}
        {guardLabel ? (
          <span
            className={cn(
              "inline-flex min-w-0 items-center gap-1.5",
              shownGuard === "limited"
                ? "text-aomi-warning"
                : shownGuard === "full"
                  ? "text-aomi-success"
                  : "text-aomi-muted",
            )}
          >
            {shownGuard === "limited" && !check ? (
              <ShieldWarningIcon className="size-3.5 shrink-0" />
            ) : null}
            <Fit full={guardLabel[0]} short={guardLabel[1]} />
          </span>
        ) : null}
        {!checkLabel && !guardLabel ? (
          <span className="text-aomi-muted">Details</span>
        ) : null}
        <CaretDownIcon
          aria-hidden="true"
          className={cn(
            "text-aomi-muted group-hover/facts:text-aomi-fg duration-base size-3 shrink-0 transition-transform motion-reduce:transition-none",
            open && "rotate-180",
          )}
        />
      </button>
      <div
        id={detailsId}
        hidden={!open}
        className="text-aomi-muted flex flex-col gap-1.5 pl-5"
      >
        {reasons.length ? (
          <ul className="flex flex-col gap-1">
            {reasons.map((reason) => {
              const code = /^(.*):\s*([a-z0-9_]+)$/.exec(reason);
              return (
                <li key={reason} className="break-words">
                  {code ? (
                    <>
                      {code[1]}{" "}
                      <code className="type-address bg-aomi-surface-2 text-aomi-fg rounded-chip px-1 [word-break:break-all]">
                        {code[2]}
                      </code>
                    </>
                  ) : (
                    reason
                  )}
                </li>
              );
            })}
          </ul>
        ) : null}
        <p className="flex items-center gap-1.5">
          <GasPumpIcon className="size-3.5 shrink-0" />
          {gas}
          {fee ? <span className="tabular-nums">· simulated {fee}</span> : null}
        </p>
      </div>
    </div>
  );
}
