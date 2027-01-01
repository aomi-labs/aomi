"use client";
import { cn } from "@/lib/cn";
import {
  Fragment,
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
  AomiCommitRules,
  CommitView,
  Display,
  DisplayChip,
  MessageReview,
  MessageActionReview,
} from "@aomi-labs/client";
import {
  isMessageReview,
  verifiedMessageAction,
  reviewEligibility,
  serviceName,
  shortAddress,
} from "@aomi-labs/client";
import { shownAmount } from "@aomi-labs/client/trace";
import { gasToken } from "@/controls/network-metadata";
import {
  ArrowSquareOutIcon,
  GasPumpIcon,
  GaugeIcon,
  HandCoinsIcon,
  ShieldWarningIcon,
  WalletIcon,
} from "@/icons/ui-icons";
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
import { ImpactPanel } from "./wallet-impact";
import {
  CheckLine,
  factIcon,
  Fit,
  TroubleRow,
  type Checks,
  type Trouble,
} from "./check-line";
import { coverageOf, coveragePart, GasRow, GuardSteps } from "./guard-steps";
import { hasRulesDetail, rulesPart, RulesDetail } from "./rules-check";
import { SignerLogo } from "./sign-button";
import {
  type ReviewedRequest,
  type Simulation,
  type SupportedChain,
  visibleSimulationWarnings,
  focusRing,
} from "./presentation";
import { Disclosure, Fold } from "@/ui/aomi/fold";
import { STATES } from "@/ui/aomi/states";
import { formatDateTime } from "@/lib/format";

/** The panel's one decision: 40 px high, with every button's corner. Labels
 * never wrap: a narrow card shows their short form (`Fit`), and an ellipsis
 * is the last resort. */
const reviewButtonClass = cn(focusRing, "h-9 min-w-0");
/** The label already says what it waits for, so a short wait keeps the fill. */
const pendingButtonClass = cn(
  reviewButtonClass,
  "disabled:bg-aomi-action-primary disabled:text-aomi-action-ink",
);
// One half of the "Sign 1 of 3 | Sign all" split button. No size variant:
// the shared container owns the radius, so the halves stay square.
const splitSegment = cn(
  aomiButton({ variant: "primary", size: null }),
  focusRing,
  "type-control h-9 rounded-none px-3.5 @max-[20rem]/review:px-2",
);

/** The Sign label: whole, or its short form in a very narrow panel. */
function SignLabel({ full, short }: { full: string; short: string }) {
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

/** The split button's second half. */
type SecondHalf = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
};

/** Something comes before signing (another wallet, gas): the primary action does it. */
export type ConnectAction = {
  label: ReactNode;
  /** More about it, on hover and for a screen reader: which account. */
  title?: string;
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

/** `null`: an agent wallet pays it, and nobody knows yet how much. */
export type MaxFee = CommitView["max_network_fee"] | null;

type WalletChip = Extract<Display["chips"][number], { kind: "wallet" }>;

/** The button's word for an action on a service. It is always ours, never
 * the package's. */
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

/** What to do about the status line: a page to open. */
export type StatusAction = { label: string; href: string };

/** Where to decide the earlier review a refused signature waits for. */
export const olderReviewLink = (href: string | undefined) =>
  href ? { label: "Open the earlier review", href } : undefined;

export function TransactionReview({
  review,
  supportedChains,
  approving = false,
  rejecting = false,
  approveDisabled = false,
  approveLabel,
  pendingLabel,
  approveHref,
  connect,
  note,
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
  rules,
  asked = false,
  maxFee,
  unsent = false,
  agent,
  signWith,
  onRaise,
  trouble,
  onReject,
}: {
  review: TransactionReviewData;
  supportedChains?: readonly SupportedChain[];
  approving?: boolean;
  rejecting?: boolean;
  approveDisabled?: boolean;
  approveLabel?: string;
  pendingLabel?: string;
  /** Signing happens elsewhere: the primary action opens this URL. */
  approveHref?: string;
  connect?: ConnectAction;
  /** One line above the actions, e.g. who signs after approval. */
  note?: string;
  rejectDisabled?: boolean;
  onDismiss?: () => void;
  status?: string;
  statusIsError?: boolean;
  /** After the status. A page opens beside this one, which keeps its signature. */
  statusAction?: StatusAction;
  recoveringExistingAttempt?: boolean;
  onApprove: () => void;
  onApproveAll?: () => void;
  approveAllDisabled?: boolean;
  /** Which group of the queue this is. */
  batchProgress?: { current: number; total: number };
  /** Groups are going out one after another. */
  submitting?: boolean;
  /** How the agent wallet's rules judged the request. */
  rules?: AomiCommitRules;
  /** Its rules would let it run: it waits because this wallet is on Ask. */
  asked?: boolean;
  /** What the agent wallet pays the network at most, or that Aomi pays.
   * `null` while nobody knows it yet. */
  maxFee?: MaxFee;
  /** Nothing of it was sent, so nothing changes. */
  unsent?: boolean;
  /** The agent wallet that signs, by name. */
  agent?: string;
  /** Another wallet signs than the one that sends: its owner's, by brand. */
  signWith?: string;
  /** Over one Aomi limit: opens that limit's form instead. */
  onRaise?: () => void;
  /** What stands between the request and the network, under the facts. */
  trouble?: Trouble;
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
  const kit = useAomiWalletKit();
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
  // `null` when the message claims an action the host could not verify.
  const serviceAction = verifiedMessageAction(message);
  const messageReview: MessageReview | undefined = message
    ? (message.messageReview ?? { kind: "generic", rows: [] })
    : undefined;
  const simulationFailed =
    simulation?.status === "failed" ||
    simulation?.guards.some((guard) => guard.status === "failed");
  // The facts below say what the rules ask, unless it would fail anyway.
  const reasons = simulationFailed ? [] : (rules?.reasons ?? []);
  // A safety finding, a simulation warning and a reason can name the same risk.
  const warnings = [
    ...new Set([
      ...(request.transactionSafety?.assessment.findings ?? []).flatMap(
        // The card already names a limited approval and its amount.
        (finding) =>
          finding.severity !== "info" &&
          finding.code !== "bounded_approval_exposure"
            ? finding.message
            : [],
      ),
      ...(serviceAction === null && eligibility?.reason
        ? [eligibility.reason]
        : []),
      ...(messageReview
        ? messageReview.warning
          ? [messageReview.warning]
          : []
        : visibleSimulationWarnings(simulation)),
    ]),
  ].filter((warning) => !reasons.some(({ text }) => text === warning));
  // The server's answer wins: it may allow a request whose simulation failed.
  const blocked =
    !recoveringExistingAttempt &&
    (eligibility ? eligibility.state === "blocked" : simulationFailed);
  // Nothing can be sent before the check answers, which it can still do here.
  const checking =
    !recoveringExistingAttempt && eligibility?.state === "unresolved";
  const cannotSend =
    blocked ||
    expired ||
    (rules?.verdict === "refuse" && !recoveringExistingAttempt) ||
    (trouble?.tone === "danger" && !connect);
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
        ? [`Sign ${count} transactions`, `Sign ${count}`]
        : ["Sign transaction", "Sign"];
  const progress =
    batchProgress && `${batchProgress.current} of ${batchProgress.total}`;
  // Over a limit a signature lets only this one through.
  const label: [string, string] =
    rules?.verdict === "ask" &&
    !approveLabel &&
    rules.checks.some((check) => check.over)
      ? ["Sign once", "Sign once"]
      : approveLabel || !progress
        ? action
        : [`Sign ${progress}`, progress];
  const busy = approving || submitting;
  const sending = busy && !rejecting;
  const busyLabel = pendingLabel ?? STATES.signing.label;
  // Two ways on, in one button: this one or all of the queue, or this once or
  // a higher limit.
  const second: SecondHalf | undefined = busy
    ? undefined
    : onApproveAll && batchProgress
      ? {
          label: "Sign all",
          onClick: onApproveAll,
          disabled: approveDisabled || approveAllDisabled,
        }
      : onRaise
        ? { label: "Raise limit", onClick: onRaise }
        : undefined;
  const signers =
    request.type === "sign"
      ? [request.signer]
      : request.type === "execute_evm"
        ? request.transactions.map((tx) => tx.from)
        : request.transactions.map((tx) => tx.payer);
  const chips = review.chips?.filter(
    (chip): chip is WalletChip => chip.kind === "wallet",
  );
  const logo = (
    <SignerLogo
      brand={
        signWith ??
        (agent
          ? AGENT_WALLET
          : signerBrand(signers[0] ?? "", kit.wallets, chips ?? []))
      }
    />
  );
  // The simulation reports every account the transaction touches; the card
  // shows what the signing wallet gains and loses (as Telegram does).
  const ownChanges = (simulation?.balanceChanges ?? []).filter(
    (change) =>
      !change.account ||
      signers.some((signer) => signer && sameAccount(signer, change.account!)),
  );
  // Who a plain send pays. Where something comes back it is a trade, and the
  // address one the trade goes through, such as the wallet's own wrapped SOL.
  const recipient = ownChanges.some(
    ({ direction, debt }) => direction === "in" && !debt,
  )
    ? undefined
    : review.details?.find(({ label }) => label === "Recipient")?.chip;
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
          {unsent && request.type !== "sign" ? null : (
            <ImpactPanel
              key={`${review.id}-${review.revision}`}
              request={request}
              balanceChanges={ownChanges}
              approvals={simulation?.approvals ?? []}
              positions={simulation?.positions}
              recipient={recipient}
              details={review.details}
              chips={review.chips}
              message={serviceAction === null ? undefined : messageReview}
              action={serviceAction ?? undefined}
              supportedChains={supportedChains}
              failed={simulationFailed ?? false}
            />
          )}
          {request.type === "sign" && !serviceAction ? (
            <SigningRequestMetadata request={request} />
          ) : null}
          {wouldFail ? null : (
            <ReviewFacts
              request={request}
              action={serviceAction}
              signers={[...new Set(signers)].filter(Boolean) as string[]}
              wallets={chips}
              recipient={recipient}
              simulation={simulation}
              rules={simulationFailed ? undefined : rules}
              asked={asked && !simulationFailed}
              maxFee={maxFee}
              agent={agent}
              trouble={trouble}
            />
          )}
        </div>
        {pro && request.type === "execute_evm" ? (
          <CallList transactions={request.transactions} />
        ) : null}
        {message && expired ? (
          <p role="status">Request expired. Ask for a fresh one.</p>
        ) : null}
        {/* The exact signed payload: rows summarize it, they never replace it
          (a long message's text row is cut short). Essential leaves it out
          only for an action the host verified, whose terms are above. */}
        {request.type === "sign" && (pro || !serviceAction) && (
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
              {serviceAction ? (
                <ActionDetails
                  action={serviceAction}
                  request={request}
                  expires={expiresAt}
                />
              ) : null}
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
                <a
                  href={statusAction.href}
                  target="_blank"
                  rel="noreferrer"
                  className="text-aomi-fg font-medium underline underline-offset-2"
                >
                  {statusAction.label}{" "}
                  <ArrowSquareOutIcon aria-hidden className="inline size-3" />
                </a>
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
            className={cn(
              reviewButtonClass,
              cannotSend && "w-full",
              // Two ways on need the room.
              second && "@max-[20rem]/review:px-3",
            )}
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
                title={connect.title}
                disabled={approving || connect.disabled}
              >
                {connect.label}
              </AomiButton>
            ) : second ? (
              <div className="rounded-pill bg-aomi-action-primary text-aomi-action-ink flex min-w-0 overflow-hidden">
                <button
                  type="button"
                  onClick={onApprove}
                  disabled={approveDisabled}
                  aria-label={label[0]}
                  title={label[0]}
                  className={cn(splitSegment, "min-w-0 flex-1 gap-1.5")}
                >
                  {logo}
                  <Fit full={label[0]} short={label[1]} />
                </button>
                <span
                  className="bg-aomi-muted my-2 w-px shrink-0"
                  aria-hidden="true"
                />
                <button
                  type="button"
                  onClick={second.onClick}
                  disabled={second.disabled}
                  className={splitSegment}
                >
                  {second.label}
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
                <span>{approveLabel ?? "Sign on Aomi"}</span>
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
                {sending ? <Motif name="ripple" state="sending" /> : logo}
                {sending ? (
                  <span>{busyLabel}</span>
                ) : (
                  <SignLabel full={label[0]} short={label[1]} />
                )}
              </AomiButton>
            ))}
        </footer>
        {!message && expiresAt !== undefined ? (
          <QuoteExpiry key={review.id} expiresAt={expiresAt} />
        ) : null}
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
/** The fine print of an action on a service. */
function ActionDetails({
  action,
  request,
  expires,
}: {
  action: MessageActionReview;
  request: Extract<ActionRequest, { type: "sign" }>;
  /** Unix seconds. */
  expires?: number;
}) {
  const rows = [
    ["Service", serviceName(action.location)],
    ["Account", action.account],
    ["Owner", action.owner],
    ["Agent key", action.signer === "delegate" ? request.signer : undefined],
    ["Request expires", expires && formatDateTime(expires)],
    ["Submitted by", request.broadcaster],
  ];
  return (
    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
      {rows.map(([name, value]) =>
        value ? (
          <Fragment key={name}>
            <dt>{name}</dt>
            <dd className="text-aomi-fg wrap-anywhere">{value}</dd>
          </Fragment>
        ) : null,
      )}
    </dl>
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

/** The signing wallet: its app's mark and name (`Rabby`; an agent wallet's own
 * name), then its address. */
function Signer({
  address,
  brand,
  label,
}: {
  address: string;
  brand?: string;
  label?: string;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const name = useRef<HTMLSpanElement>(null);
  const shown = useRef<HTMLSpanElement>(null);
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

/** The network a request runs on; none for a message. */
const requestChain = (request: ReviewedRequest) =>
  request.type === "execute_evm"
    ? `eip155:${request.transactions[0]?.chain_id}`
    : undefined;

/** The check line: how much the guards cover, then the simulation. For an
 * agent wallet, what its rules say comes first and stands for the rest. A
 * message has no simulation: its check is the whole of it. Nothing where
 * nothing was checked. */
function reviewChecks(
  request: ReviewedRequest,
  simulation: Simulation | undefined,
  rules: AomiCommitRules | undefined,
  unverified: boolean,
): Checks | undefined {
  if (unverified)
    return {
      parts: [
        { full: "Check inconclusive", short: "Inconclusive", tone: "plain" },
      ],
      layers: 1,
    };
  const passed = !simulation || simulation.status === "passed";
  if (rules) {
    const cover = coveragePart(rules.coverage === "full" ? "full" : "partial");
    if (!passed)
      return {
        parts: [
          rulesPart(rules, "plain"),
          { full: "Not simulated", tone: "plain" },
        ],
        layers: 2,
      };
    // Outside the rules, that is what the line has to say.
    return {
      parts:
        rules.verdict === "go" || rules.coverage !== "full"
          ? [rulesPart(rules, cover.part.tone), cover.part]
          : [rulesPart(rules, "warning")],
      layers: cover.layers,
      ...(rules.verdict === "owner"
        ? { Icon: ShieldWarningIcon }
        : rules.checks.some((check) => check.over)
          ? { Icon: GaugeIcon }
          : {}),
    };
  }
  if (!simulation && !request.transactionSafety) return undefined;
  const { part, layers } = coveragePart(coverageOf(request));
  if (!simulation && reviewEligibility(request)?.state !== "eligible")
    return { parts: [part], layers };
  return {
    parts: [
      passed
        ? {
            full: simulation ? "Simulation passed" : "Check passed",
            short: "Passed",
            tone: part.tone,
          }
        : {
            full: "Simulation unavailable",
            short: "Unavailable",
            tone: "muted",
          },
      part,
    ],
    layers,
  };
}

/** A bound in two digits, never below it: `0.0012101` is `0.0013`. */
function bound(amount: string) {
  const places = 1 - Math.floor(Math.log10(Number(amount)));
  if (!Number.isFinite(places) || places <= 0) return shownAmount(amount, "up");
  const scale = 10 ** places;
  return shownAmount(
    (Math.ceil(Number(amount) * scale) / scale).toFixed(places),
  );
}

/** The network fee beside the signer. Commit Service's word on who pays, and
 * the most it takes, goes before the simulation's estimate. */
function shownFee(
  request: ReviewedRequest,
  simulation: Simulation | undefined,
  maxFee: MaxFee | undefined,
): { text: string; title: string } | undefined {
  // Said on its own line: an estimate here would read like the most it takes.
  if (maxFee === null) return undefined;
  if (maxFee?.payer === "wallet") {
    const coin = gasToken(requestChain(request) ?? "") ?? "gas";
    return {
      text: `Up to ${bound(maxFee.amount)} ${coin}`,
      title: `Network fee: at most ${maxFee.amount} ${coin}, from this wallet`,
    };
  }
  // The native coin (`0.0000014 ETH`), and USD when it has a price (`< $0.01`).
  const { networkFee, networkFeeUsd } = simulation ?? {};
  if (maxFee || networkFee === "Sponsored")
    return { text: "Free", title: "Network fee: paid by Aomi" };
  if (!networkFee) return undefined;
  return {
    text: networkFeeUsd ?? networkFee,
    title: `Network fee ≈ ${networkFee}${networkFeeUsd ? ` (${networkFeeUsd})` : ""}`,
  };
}

/** One more thing to know about it, in line with the two above. */
const FactLine = ({
  icon: Icon,
  children,
}: {
  icon: typeof GasPumpIcon;
  children: ReactNode;
}) => (
  <p className="flex min-h-7 min-w-0 items-center gap-3">
    <span className={factIcon}>
      <Icon aria-hidden className="text-aomi-muted size-4" />
    </span>
    <span className="text-aomi-fg min-w-0 py-1 [overflow-wrap:anywhere]">
      {children}
    </span>
  </p>
);

/**
 * The facts under the balance changes, in two lines. Line 1: the signing
 * wallet and the network fee. Line 2: how the rules judged it and how much was
 * checked, which opens the reasons and limits, or a line per step and the gas.
 * It opens by itself when the rules ask.
 */
function ReviewFacts({
  request,
  action,
  signers,
  wallets = [],
  recipient,
  simulation,
  rules,
  asked,
  maxFee,
  agent,
  trouble,
}: {
  request: ReviewedRequest;
  /** A verified service action; `null` for one the host could not verify. */
  action?: MessageActionReview | null;
  signers: string[];
  /** The person's wallets as the trace names them ("Rabby"). */
  wallets?: readonly WalletChip[];
  recipient?: DisplayChip;
  simulation?: Simulation;
  rules?: AomiCommitRules;
  asked: boolean;
  maxFee?: MaxFee;
  agent?: string;
  /** What stands between the request and the network, under the facts. */
  trouble?: Trouble;
}) {
  const pro = useDetailLevel() === "pro";
  const [choice, setOpen] = useState<boolean>();
  const open = choice ?? (pro || Boolean(rules?.reasons.length));
  const unverified = action === null;
  const checks = reviewChecks(request, simulation, rules, unverified);
  // The rules stand for the steps, unless something was left out.
  const steps = !rules || pro || rules.coverage !== "full";
  const opens = !unverified && (steps || hasRulesDetail(rules));
  const fee = shownFee(request, simulation, maxFee);
  const detailsId = useId();
  const rows = useAomiWalletKit().wallets;
  const one = signers.length === 1 ? signers[0]! : undefined;
  // A trading key signs for its owner; the details name the key.
  const wallet = (action?.signer === "delegate" && action.owner) || one;
  const brand = agent
    ? AGENT_WALLET
    : wallet
      ? signerBrand(wallet, rows, wallets)
      : undefined;
  const label =
    wallet && brand === AGENT_WALLET
      ? (agent ??
        (rows.find((row) => sameAccount(row.address, wallet))?.label || "Aomi"))
      : brand;
  return (
    <div className="type-meta flex min-w-0 flex-col">
      {signers.length > 0 || fee ? (
        // One line: the signing wallet (its app's mark and name, then the
        // address), then the network fee. The fee never shrinks: the address
        // drops characters first, then the name ellipsizes.
        <p className="flex h-7 min-w-0 items-center gap-3 whitespace-nowrap">
          {wallet ? (
            <Signer address={wallet} brand={brand} label={label} />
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
          {fee ? (
            <span
              title={fee.title}
              className="text-aomi-muted ml-auto flex shrink-0 items-center gap-1 tabular-nums"
            >
              <GasPumpIcon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="sr-only">Network fee</span>
              {fee.text}
            </span>
          ) : null}
        </p>
      ) : null}
      {checks ? (
        <CheckLine
          checks={checks}
          open={open}
          onToggle={opens ? () => setOpen(!open) : undefined}
          controls={detailsId}
        />
      ) : null}
      {maxFee === null ? (
        <FactLine icon={GasPumpIcon}>Can’t tell the network fee yet</FactLine>
      ) : null}
      {rules?.loans?.map(({ chain, token, text }, index) => (
        <FactLine key={`${chain}:${token}:${index}`} icon={HandCoinsIcon}>
          {text}
        </FactLine>
      ))}
      {asked ? (
        <p className="text-aomi-muted pb-1 pl-9">
          Aomi asks you before every trade.
        </p>
      ) : null}
      <Fold open={open && opens} keep>
        <div id={detailsId}>
          {rules ? <RulesDetail rules={rules} /> : null}
          {steps ? (
            <>
              <GuardSteps
                request={request}
                recipient={recipient}
                wallets={rows}
              />
              {simulation ? <GasRow simulation={simulation} /> : null}
            </>
          ) : null}
        </div>
      </Fold>
      {trouble ? <TroubleRow {...trouble} /> : null}
    </div>
  );
}
