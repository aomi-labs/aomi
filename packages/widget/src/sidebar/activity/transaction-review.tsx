"use client";
import { cn } from "@/lib/cn";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import type {
  Action,
  ActionRequest,
  Display,
  MessageReview,
  MessageActionReview,
} from "@aomi-labs/client";
import {
  isMessageReview,
  verifiedMessageAction,
  reviewEligibility,
  shortAddress,
} from "@aomi-labs/client";
import { ArrowSquareOutIcon, GasPumpIcon, WalletIcon } from "@/icons/ui-icons";
import { AomiButton, aomiButton } from "@/ui/aomi/button";
import { Motif } from "@/ui/aomi/motif";
import { Notice } from "@/ui/aomi/notice";
import { QuoteExpiry } from "@/ui/aomi/quote-expiry";
import { useDetailLevel } from "@/ui/aomi/detail-level";
import { useExpiry } from "@/commit/use-expiry";
import { testIds } from "@/test-ids";
import { useIsomorphicLayoutEffect } from "@/ui/aomi/motion";
import { useAomiWalletKit } from "@/wallet/context";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { resolveWalletBrandKey } from "@/wallet/wallet-brands";
import { BrandMark } from "@/account/account-management/controls";
import {
  AGENT_WALLET,
  sameAccount,
  walletName,
} from "@/account/account-management/wallet-model";
import { ServiceMark, serviceName } from "@/icons/service-mark";
import { ImpactPanel } from "./wallet-impact";
import {
  type SupportedChain,
  visibleSimulationWarnings,
  simulationCostSummary,
  formatFeeSummary,
  focusRing,
} from "./presentation";
import { Disclosure, Fold, FoldCaret } from "@/ui/aomi/fold";
import { STATES } from "@/ui/aomi/states";

/** The panel's one decision: 40 px high, with every button's corner. Labels
 * never wrap: a narrow card shows their short form (`Fit`), and an ellipsis
 * is the last resort. */
const reviewButtonClass = cn(focusRing, "h-9 min-w-0");
/** The label already says what it waits for, so a short wait keeps the fill. */
const pendingButtonClass = cn(
  reviewButtonClass,
  "disabled:bg-aomi-action-primary disabled:text-aomi-action-ink",
);
// One half of the "Send 1 of 3 | Send all" split button. No size variant:
// the shared container owns the radius, so the halves stay square.
const splitSegment = cn(
  aomiButton({ variant: "primary", size: null }),
  focusRing,
  "type-control h-9 rounded-none px-3.5 @max-[17.5rem]/review:px-2.5",
);

/** A label in its full form, or its short form when the card is narrow
 * (the review is the `review` container). One line either way. The
 * element that holds it carries the full form as its accessible name. */
function Fit({ full, short }: { full: string; short?: string }) {
  if (!short || short === full)
    return <span className="min-w-0 truncate">{full}</span>;
  return (
    <>
      <span className="min-w-0 truncate @max-[17.5rem]/review:hidden">
        {full}
      </span>
      <span
        aria-hidden="true"
        className="hidden min-w-0 truncate @max-[17.5rem]/review:inline"
      >
        {short}
      </span>
    </>
  );
}

/** The Send label: whole, or its short form in a very narrow panel. */
function SendLabel({ full, short }: { full: string; short: string }) {
  if (short === full) return <span>{full}</span>;
  return (
    <>
      <span className="@max-[14.5rem]/review:hidden">{full}</span>
      <span aria-hidden="true" className="hidden @max-[14.5rem]/review:inline">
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

/** Always show the verified title and terms. Keep button text app-owned. */
export function actionNoun(action: string): string {
  switch (action) {
    case "order":
    case "transfer":
    case "update":
      return action;
    case "authorize":
      return "authorization";
    case "revoke":
      return "revocation";
    case "cancel":
      return "cancellation";
    default:
      return "action";
  }
}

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
  rejecting = false,
  approveDisabled = false,
  approveHidden = false,
  approveLabel,
  pendingLabel,
  approveHref,
  connect,
  note,
  notices = [],
  rejectDisabled = false,
  onDismiss,
  status,
  statusIsError = false,
  statusAction,
  recoveringExistingAttempt = false,
  onApprove,
  onApproveAll,
  approveAllDisabled = false,
  batchProgress,
  submitting = false,
  onReject,
}: {
  review: TransactionReviewData;
  supportedChains?: readonly SupportedChain[];
  approving?: boolean;
  rejecting?: boolean;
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
  onDismiss?: () => void;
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
  onReject: () => void;
}) {
  const reviewRef = useRef<HTMLElement>(null);
  // The earliest deadline of the group: past it no leg may be sent.
  const deadlines =
    review.request.type === "execute_evm"
      ? review.request.transactions.flatMap((tx) => tx.expires_at ?? [])
      : [];
  // A message commit: its decoded rows and its check stand in for the
  // simulation; nothing runs on chain.
  const message = isMessageReview(review.request) ? review.request : undefined;
  const messageDeadline = message?.messageReview?.expires_at;
  if (messageDeadline != null) deadlines.push(messageDeadline);
  if (message?.expiresAt) {
    const timestamp = Date.parse(message.expiresAt);
    if (Number.isFinite(timestamp)) deadlines.push(timestamp / 1000);
  }
  const expiresAt =
    deadlines.length && !recoveringExistingAttempt
      ? Math.min(...deadlines)
      : undefined;
  const expired = useExpiry(expiresAt) === "expired";
  const pro = useDetailLevel() === "pro";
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
  const request = review.request;
  if (request.type === "user_input") return null;
  const simulation = request.type === "sign" ? undefined : request.simulation;
  const eligibility = reviewEligibility(request);
  const serviceAction = verifiedMessageAction(message);
  const messageReview: MessageReview | undefined = message
    ? (message.messageReview ?? { kind: "generic", rows: [] })
    : undefined;
  // A safety finding and a simulation warning can name the same risk.
  const warnings = [
    ...new Set([
      ...(request.transactionSafety?.assessment.findings ?? []).flatMap(
        // The card already names a limited approval and its amount.
        (finding) =>
          finding.severity === "warning" &&
          finding.code !== "bounded_approval_exposure"
            ? finding.message
            : [],
      ),
      ...notices,
      ...(serviceAction === null && eligibility?.reason
        ? [eligibility.reason]
        : []),
      ...(messageReview
        ? messageReview.warning
          ? [messageReview.warning]
          : []
        : visibleSimulationWarnings(simulation)),
    ]),
  ];
  const simulationFailed =
    simulation?.status === "failed" ||
    simulation?.guards.some((guard) => guard.status === "failed");
  // The server's answer wins: it may allow a request whose simulation failed.
  const blocked =
    !recoveringExistingAttempt &&
    (eligibility ? eligibility.state === "blocked" : simulationFailed);
  // Nothing can be sent before the check answers, which it can still do here.
  const checking =
    !recoveringExistingAttempt && eligibility?.state === "unresolved";
  const cannotSend = blocked || expired || approveHidden;
  const wouldFail = blocked && Boolean(simulationFailed);
  // A signed Solana transaction is still sent; any other sign is a message.
  const signs =
    request.type === "sign" && request.executionKind !== "transaction";
  const count = request.type === "sign" ? 1 : request.transactions.length;
  const noun = serviceAction && actionNoun(serviceAction.action);
  // [full, short]: the short form is for a narrow card.
  const action: [string, string] = approveLabel
    ? [approveLabel, approveLabel]
    : signs
      ? [noun ? `Sign ${noun}` : "Sign message", "Sign"]
      : count > 1
        ? [`Send ${count} transactions`, `Send ${count}`]
        : ["Send transaction", "Send"];
  const progress =
    batchProgress && `${batchProgress.current} of ${batchProgress.total}`;
  const label: [string, string] =
    approveLabel || !progress ? action : [`Send ${progress}`, progress];
  const busy = approving || submitting;
  const sending = busy && !rejecting;
  const busyLabel = pendingLabel ?? STATES.signing.label;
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
      // No frame of its own: the panel or card it sits in is the one outline.
      className="text-aomi-fg animate-in fade-in-0 slide-in-from-top-2 duration-slow @container/review mt-3 min-w-0 motion-reduce:animate-none"
    >
      <div>
        {warnings.length > 0 || wouldFail ? (
          <Notice tone={wouldFail ? "danger" : "warning"} className="mb-3">
            {warnings.map((warning, index) => (
              <p key={index}>{warning}</p>
            ))}
            {wouldFail ? (
              <p>
                {warnings.length ? "" : "This would fail. "}Nothing can be sent.
              </p>
            ) : null}
          </Notice>
        ) : null}
        <div className="space-y-2">
          <ImpactPanel
            key={`${review.id}-${review.revision}`}
            request={request}
            balanceChanges={ownChanges}
            approvals={simulation?.approvals ?? []}
            details={review.details}
            chips={review.chips}
            message={serviceAction === null ? undefined : messageReview}
            action={serviceAction ?? undefined}
            supportedChains={supportedChains}
            failed={simulationFailed ?? false}
          />
          {request.type === "sign" && !serviceAction ? (
            <SigningRequestMetadata request={request} />
          ) : null}
          {wouldFail ? null : (
            <ReviewFacts
              action={serviceAction ?? undefined}
              signers={[...new Set(signers)].filter(Boolean) as string[]}
              wallets={review.chips?.filter(
                (chip): chip is WalletChip => chip.kind === "wallet",
              )}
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
                serviceAction === null
                  ? "inconclusive"
                  : request.transactionSafety
                    ? request.transactionSafety.assessment.coverage ===
                      "supported"
                      ? "full"
                      : "limited"
                    : request.type === "sign"
                      ? undefined
                      : "none"
              }
              networkFee={simulation?.networkFee}
              networkFeeUsd={simulation?.networkFeeUsd}
              gas={message ? undefined : simulationCostSummary(simulation)}
              fee={
                simulation?.fees.length
                  ? formatFeeSummary(simulation.fees, true)
                  : undefined
              }
            />
          )}
        </div>
        {pro && request.type === "execute_evm" ? (
          <CallList transactions={request.transactions} />
        ) : null}
        {message && expired ? (
          <p role="status">Request expired. Ask for a fresh one.</p>
        ) : !message && expiresAt !== undefined ? (
          <QuoteExpiry key={review.id} expiresAt={expiresAt} className="mt-3" />
        ) : null}
        {/* The exact signed payload, always: rows summarize it, they never
          replace it (a long message's text row is cut short). */}
        {request.type === "sign" && (
          <div className="type-meta text-aomi-muted mt-3">
            <Disclosure
              className="w-fit"
              title={
                noun
                  ? `${noun.charAt(0).toUpperCase()}${noun.slice(1)} details`
                  : message
                    ? "Full message"
                    : "Signing request"
              }
            >
              {serviceAction && (
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                  <dt>Service</dt>
                  <dd>{serviceName(serviceAction.location)}</dd>
                  {serviceAction.account && (
                    <>
                      <dt>Account</dt>
                      <dd className="break-all">{serviceAction.account}</dd>
                    </>
                  )}
                  <dt>Owner</dt>
                  <dd className="type-address break-all">
                    {serviceAction.owner}
                  </dd>
                  {serviceAction.signer === "delegate" && (
                    <>
                      <dt>Agent key</dt>
                      <dd className="type-address break-all">
                        {request.signer}
                      </dd>
                    </>
                  )}
                  {expiresAt !== undefined && (
                    <>
                      <dt>Request expires</dt>
                      <dd>{new Date(expiresAt * 1000).toLocaleString()}</dd>
                    </>
                  )}
                  {request.broadcaster && (
                    <>
                      <dt>Submitted by</dt>
                      <dd>{request.broadcaster}</dd>
                    </>
                  )}
                </dl>
              )}
              {message ? (
                message.payloads.map((payload, index) => {
                  const decoded = messageText(payload);
                  return (
                    <div key={index}>
                      {decoded ? (
                        <>
                          <p className="mt-2">Read as text</p>
                          <pre dir="auto" className={messageStyle}>
                            {decoded}
                          </pre>
                          <p className="mt-2">Exact payload</p>
                        </>
                      ) : null}
                      <pre className={messageStyle}>
                        {payload.kind === "evm_personal"
                          ? payload.message
                          : JSON.stringify(
                              payload.kind === "evm_typed_data"
                                ? payload.typed_data
                                : payload,
                              null,
                              2,
                            )}
                      </pre>
                    </div>
                  );
                })
              ) : (
                <pre className={messageStyle}>
                  {JSON.stringify(request, null, 2)}
                </pre>
              )}
            </Disclosure>
          </div>
        )}
      </div>
      {/* The action bar: what is true now, then the one decision. */}
      <div className="border-aomi-border mt-3 border-t pt-3">
        {status && !(expired && /quote expired/i.test(status)) && (
          <p
            role={statusIsError ? "alert" : "status"}
            className="type-meta text-aomi-fg mb-3"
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
                    {statusAction.label}{" "}
                    <ArrowSquareOutIcon aria-hidden className="inline size-3" />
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
        {note && !cannotSend ? (
          <p className="type-meta text-aomi-muted mb-3">{note}</p>
        ) : null}
        <footer
          className={
            cannotSend ? undefined : "grid grid-cols-[auto_minmax(0,1fr)] gap-2"
          }
        >
          <AomiButton
            variant={
              onDismiss ? "secondary" : cannotSend ? "danger" : "danger-outline"
            }
            size="lg"
            className={cn(reviewButtonClass, cannotSend && "w-full")}
            onClick={onDismiss ?? onReject}
            disabled={approving || (!onDismiss && rejectDisabled)}
          >
            <span>
              {onDismiss
                ? "Dismiss"
                : rejecting
                  ? "Rejecting…"
                  : cannotSend
                    ? "Reject request"
                    : "Reject"}
            </span>
          </AomiButton>
          {!cannotSend &&
            (checking ? (
              <AomiButton
                variant="primary"
                size="lg"
                className={pendingButtonClass}
                disabled
              >
                Checking…
              </AomiButton>
            ) : connect ? (
              <AomiButton
                variant={connect.variant ?? "secondary"}
                size="lg"
                className={reviewButtonClass}
                onClick={connect.onClick}
                disabled={approving || connect.disabled}
              >
                {connect.label}
              </AomiButton>
            ) : split ? (
              <div className="rounded-pill bg-aomi-action-primary text-aomi-action-ink flex min-w-0 overflow-hidden">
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
                  aomiButton({ variant: "primary", size: "lg" }),
                  reviewButtonClass,
                )}
              >
                <span>{approveLabel ?? "Approve on Aomi"}</span>
                <ArrowSquareOutIcon />
              </a>
            ) : (
              <AomiButton
                variant="primary"
                size="lg"
                className={sending ? pendingButtonClass : reviewButtonClass}
                onClick={onApprove}
                disabled={busy || approveDisabled}
                aria-label={sending ? busyLabel : label[0]}
                title={sending ? busyLabel : label[0]}
              >
                {sending ? (
                  <Motif name="ripple" state="sending" />
                ) : (
                  <WalletIcon className="size-3.5 @max-[16rem]/review:hidden" />
                )}
                {sending ? (
                  <span>{busyLabel}</span>
                ) : (
                  <SendLabel full={label[0]} short={label[1]} />
                )}
              </AomiButton>
            ))}
        </footer>
      </div>
    </section>
  );
}
/** Pro only: every contract call, in the order the wallet will ask. */
function CallList({
  transactions,
}: {
  transactions: Extract<ActionRequest, { type: "execute_evm" }>["transactions"];
}) {
  return (
    <section aria-label="Contract calls" className="type-meta mt-3">
      <h4 className="text-aomi-muted mb-1.5">Contract calls</h4>
      <ol className="bg-aomi-well rounded-control divide-aomi-border-soft m-0 list-none divide-y p-0 px-3">
        {transactions.map((tx, index) => (
          <li key={index} className="flex flex-col gap-0.5 py-2">
            <span className="truncate font-medium">{tx.label}</span>
            <span className="type-address text-aomi-muted flex justify-between gap-3">
              <span title={tx.to}>{shortAddress(tx.to)}</span>
              <span title="Function selector">{tx.data.slice(0, 10)}</span>
            </span>
          </li>
        ))}
      </ol>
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
        <dd className="max-w-[60%] text-right font-medium break-words">
          {request.broadcaster}
        </dd>
      </div>
    </dl>
  );
}

/** An address as the trace's rows shorten it (EVM `0x2858…7a7d`, Solana
 * `EPjF…Dt1v`), then with fewer head characters for a narrow line. */
const addressForms = (address: string) =>
  (address.startsWith("0x") ? [6, 4, 2] : [4, 2, 0]).map((head) =>
    shortAddress(address, { head, tail: 4 }),
  );

const messageStyle =
  "bg-aomi-surface rounded-control mt-2 max-h-48 overflow-auto p-2 break-all whitespace-pre-wrap";

/** Render a readable interpretation alongside the bytes, never in their place. */
function messageText(
  payload: Extract<ActionRequest, { type: "sign" }>["payloads"][number],
): string | undefined {
  try {
    let bytes: Uint8Array;
    if (payload.kind === "svm_message") {
      bytes = Uint8Array.from(atob(payload.message_base64), (c) =>
        c.charCodeAt(0),
      );
    } else if (
      payload.kind === "evm_personal" &&
      /^0x(?:[\da-fA-F]{2})+$/.test(payload.message)
    ) {
      const hex = payload.message.slice(2);
      bytes = new Uint8Array(hex.length / 2);
      for (let i = 0; i < bytes.length; i++)
        bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    } else return;
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    // Invalid base64 or binary content has no trustworthy text interpretation.
    return undefined;
  }
}

/** The signer's wallet app as the wallet menu names it: the agent wallet,
 * else the person's own wallet row, else the trace's pill. Only a brand with
 * its own mark counts; anything else stays the generic glyph, unnamed. */
function signerBrand(
  signer: string,
  rows: readonly WalletRow[],
  chips: readonly WalletChip[],
): string | undefined {
  const row = rows.find((candidate) => sameAccount(candidate.address, signer));
  if (row?.kind === "agent") return AGENT_WALLET;
  const chip = chips.find(
    ({ address }) => address && sameAccount(address, signer),
  );
  return [row && walletName(row), chip?.label.split(" · ")[0]].find(
    (name) => name && resolveWalletBrandKey(name),
  );
}

/** The longest address form that leaves `cut` (the name, else the address)
 * whole; measured on layout and whenever the line resizes. */
function useAddressFit(
  box: RefObject<HTMLElement | null>,
  cut: RefObject<HTMLElement | null>,
  forms: readonly string[],
) {
  const [step, setStep] = useState(0);
  const [epoch, setEpoch] = useState(0);
  useIsomorphicLayoutEffect(() => {
    const el = cut.current;
    if (el && step < forms.length - 1 && el.scrollWidth > el.clientWidth)
      setStep(step + 1);
  }, [step, epoch, forms.join()]);
  useIsomorphicLayoutEffect(() => {
    const line = box.current?.parentElement;
    if (!line || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      setStep(0);
      setEpoch((value) => value + 1);
    });
    observer.observe(line);
    return () => observer.disconnect();
  }, []);
  return forms[Math.min(step, forms.length - 1)]!;
}

/** The icon column of the rows above: 24 px, on the heading's left edge. */
const factIcon = "flex size-6 shrink-0 items-center justify-center";

/** The signing wallet: its app's mark and name (`Rabby`; `Aomi` for an agent
 * wallet), then its address. */
function Signer({ address, brand }: { address: string; brand?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const name = useRef<HTMLSpanElement>(null);
  const shown = useRef<HTMLSpanElement>(null);
  const label = brand === AGENT_WALLET ? "Aomi" : brand;
  const forms = addressForms(address);
  const form = useAddressFit(box, label ? name : shown, forms);
  return (
    <span
      ref={box}
      title={label ? `${label} · ${address}` : address}
      className="flex min-w-0 items-center gap-1.5"
    >
      <span className={cn(factIcon, "mr-1.5")}>
        <BrandMark brand={brand ?? ""} size={16} box={16} />
      </span>
      {label ? (
        <span ref={name} className="text-aomi-fg min-w-0 truncate font-medium">
          {label}
        </span>
      ) : null}
      <span
        ref={shown}
        aria-label={`Signing wallet ${address}`}
        className={cn(
          "type-figure",
          label ? "text-aomi-muted shrink-0" : "min-w-0 truncate",
        )}
      >
        {form}
      </span>
    </span>
  );
}

/**
 * The facts under the balance changes, in two lines. Line 1: the signing
 * wallet and the network fee. Line 2: the checks (simulation,
 * and the guard's coverage beside it so a pass is never the only check
 * shown); a click opens the guard's reasons and the gas, with the simulated
 * fee in full.
 */
function ReviewFacts({
  action,
  signers,
  wallets = [],
  check,
  coverage,
  guard,
  networkFee,
  networkFeeUsd,
  gas,
  fee,
}: {
  action?: MessageActionReview;
  signers: string[];
  /** The person's wallets as the trace names them ("Rabby"). */
  wallets?: readonly WalletChip[];
  check?: "passed" | "unavailable" | "check";
  coverage?: string;
  /** How much of the request the guards check; shown beside the simulation
   * so the reader always sees it, not only when it is limited. */
  guard?: "full" | "limited" | "none" | "inconclusive";
  /** The host's network fee in the native coin (`0.0000014 ETH`), and in
   * USD when the coin has a price (`< $0.01`). */
  networkFee?: string;
  networkFeeUsd?: string;
  gas?: string;
  /** The simulated fee exactly; `gas` rounds it. */
  fee?: string;
}) {
  const pro = useDetailLevel() === "pro";
  const [choice, setOpen] = useState<boolean>();
  const open = choice ?? pro;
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
  const caution = shownGuard === "limited" || shownGuard === "inconclusive";
  const guardLabel: [string, string] | undefined =
    shownGuard === "inconclusive"
      ? ["Check inconclusive", "Inconclusive"]
      : shownGuard === "limited"
        ? ["Partial coverage", "Partial"]
        : shownGuard === "full"
          ? ["Full coverage", "Full"]
          : shownGuard === "none"
            ? ["No coverage", "No guard"]
            : undefined;
  const checksName =
    [checkLabel?.[0], guardLabel?.[0]].filter(Boolean).join(" · ") || "Details";
  const rows = useAomiWalletKit().wallets;
  const one = signers.length === 1 ? signers[0]! : undefined;
  const delegate = action?.signer === "delegate" ? action : undefined;
  const brand = one
    ? signerBrand(delegate?.owner ?? one, rows, wallets)
    : undefined;
  const expandable = Boolean(gas || action || reasons.length);
  return (
    <div className="type-meta flex min-w-0 flex-col">
      {signers.length > 0 || networkFee ? (
        // One line: the signing wallet (its app's mark and name, then the
        // address), then the network fee. The fee never shrinks: the address
        // drops characters first, then the name ellipsizes.
        <p className="flex h-7 min-w-0 items-center gap-3 whitespace-nowrap">
          {one && delegate ? (
            <>
              <span
                className="flex min-w-0 items-center gap-1.5"
                title={`Agent key ${one}`}
              >
                <ServiceMark
                  location={delegate.location}
                  className="size-3.5"
                />
                <span
                  className="min-w-0 truncate font-medium"
                  aria-label={`Signing wallet ${delegate.location.name} · ${one}`}
                >
                  {delegate.location.name}
                </span>
              </span>
              <span
                className="text-aomi-muted ml-auto flex shrink-0 items-center gap-1 tabular-nums"
                title={`Owner ${delegate.owner}`}
              >
                Owner
                <BrandMark brand={brand ?? ""} size={14} box={14} />
                <span
                  aria-label={`Owner ${brand ?? "wallet"} ${delegate.owner}`}
                >
                  {shortAddress(delegate.owner)}
                </span>
              </span>
            </>
          ) : one ? (
            <Signer address={one} brand={brand} />
          ) : signers.length ? (
            <>
              <span className={factIcon}>
                <WalletIcon className="text-aomi-muted size-4" />
              </span>
              <span
                title={signers.join(", ")}
                aria-label={`Signing wallets ${signers.join(", ")}`}
                className="min-w-0 truncate"
              >
                {signers.map((signer) => addressForms(signer)[0]).join(", ")}
              </span>
            </>
          ) : null}
          {networkFee ? (
            <span
              title={`Network fee ≈ ${networkFee}${networkFeeUsd ? ` (${networkFeeUsd})` : ""}`}
              className="text-aomi-muted ml-auto flex shrink-0 items-center gap-1 tabular-nums"
            >
              <GasPumpIcon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="sr-only">Network fee</span>
              {networkFeeUsd ?? networkFee}
            </span>
          ) : null}
        </p>
      ) : null}
      <button
        type="button"
        hidden={!checkLabel && !guardLabel && !expandable}
        disabled={!expandable}
        aria-expanded={expandable ? open : undefined}
        aria-controls={expandable ? detailsId : undefined}
        aria-label={checksName}
        title={checksName}
        onClick={() => setOpen(!open)}
        className={cn(
          focusRing,
          "rounded-control group/facts flex h-7 w-full min-w-0 items-center gap-1.5 text-left whitespace-nowrap",
        )}
      >
        <span
          className={cn(
            "flex min-w-0 items-center gap-3",
            check === "unavailable" || !(checkLabel ?? guardLabel)
              ? "text-aomi-muted"
              : caution
                ? "text-aomi-fg"
                : check || shownGuard === "full"
                  ? "text-aomi-success"
                  : "text-aomi-muted",
          )}
        >
          <span className={factIcon}>
            <Motif
              name="veil"
              layers={
                check === "unavailable"
                  ? 0
                  : shownGuard === "full" || check === "check"
                    ? 3
                    : shownGuard === "limited"
                      ? 2
                      : 1
              }
            />
          </span>
          <span className="flex min-w-0 items-center gap-1">
            {checkLabel ? (
              <Fit full={checkLabel[0]} short={checkLabel[1]} />
            ) : null}
            {checkLabel && guardLabel ? (
              <span aria-hidden="true">·</span>
            ) : null}
            {guardLabel ? (
              <Fit full={guardLabel[0]} short={guardLabel[1]} />
            ) : null}
            {!checkLabel && !guardLabel ? "Details" : null}
          </span>
        </span>
        {expandable && (
          <FoldCaret
            open={open}
            className="group-hover/facts:text-aomi-fg ml-auto size-3"
          />
        )}
      </button>
      <Fold open={open} keep>
        <div
          id={detailsId}
          className="text-aomi-muted flex flex-col gap-1.5 pt-1 pl-9"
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
          {action && (
            <p>
              Checked the signing request for {serviceName(action.location)}
              {action.account && ` · Account ${action.account}`}.
            </p>
          )}
          {gas && (
            <p className="flex items-center gap-1.5">
              <GasPumpIcon className="size-3.5 shrink-0" />
              {gas}
              {fee ? (
                <span className="type-figure">· simulated {fee}</span>
              ) : null}
            </p>
          )}
        </div>
      </Fold>
    </div>
  );
}
