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
  AomiCommitRules,
  Display,
  MessageReview,
} from "@aomi-labs/client";
import {
  allowLabel,
  isMessageReview,
  reviewEligibility,
  shortAddress,
} from "@aomi-labs/client";
import {
  ArrowSquareOutIcon,
  GasPumpIcon,
  ShieldCheckIcon,
  ShieldIcon,
  ShieldWarningIcon,
  WalletIcon,
} from "@/icons/ui-icons";
import { AomiButton, aomiButton } from "@/ui/aomi/button";
import { testIds } from "@/test-ids";
import { useIsomorphicLayoutEffect } from "@/thread/trace-motion";
import { useAomiWalletKit } from "@/wallet/context";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { resolveWalletBrandKey } from "@/wallet/wallet-brands";
import { BrandMark } from "@/account/account-management/controls";
import {
  AGENT_WALLET,
  walletName,
} from "@/account/account-management/wallet-model";
import { ImpactPanel } from "./wallet-impact";
import { CheckLine, Fit, type CheckPart } from "./check-line";
import { RulesDetail, rulesParts } from "./rules-check";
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

/** What to do about the status line: a page to open, or a step to run here. */
export type StatusAction = { label: string } & (
  | { href: string }
  | { onClick: () => void }
);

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
  rules,
  onAllow,
  allowing = false,
  onReject,
}: {
  review: TransactionReviewData;
  supportedChains?: readonly SupportedChain[];
  approving?: boolean;
  rejecting?: boolean;
  approveDisabled?: boolean;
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
  /** A link after the status: it opens a page beside this one, which keeps
   * its signature. */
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
  /** Saves the first ask's `allow`, then approves. */
  onAllow?: () => void;
  allowing?: boolean;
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
  const request = review.request;
  if (request.type === "user_input") return null;
  const simulation = request.type === "sign" ? undefined : request.simulation;
  const eligibility = reviewEligibility(request);
  // A message commit: its decoded rows and its check stand in for the
  // simulation; nothing runs on chain.
  const message = isMessageReview(request) ? request : undefined;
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
  // What the rules ask first, and the button that saves the rule allowing it.
  const ask = rules?.asks[0];
  const allow = ask && onAllow && allowLabel(ask, rules.limits[0]?.symbol);
  const sending = busy && !rejecting;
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
      className="text-aomi-fg animate-in fade-in-0 slide-in-from-top-2 duration-slow @container/review mt-3 min-w-0 motion-reduce:animate-none"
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
          positions={simulation?.positions}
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
          networkFeeUsd={simulation?.networkFeeUsd}
          gas={simulationCostSummary(simulation)}
          fee={
            simulation?.fees.length
              ? formatFeeSummary(simulation.fees, true)
              : undefined
          }
          rules={simulationFailed ? undefined : rules}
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
          <pre className="bg-aomi-surface rounded-control mt-2 max-h-48 overflow-auto p-2 break-all whitespace-pre-wrap">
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
          failed
            ? "mt-3"
            : split
              ? "mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-2"
              : "mt-3 grid grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] gap-2"
        }
      >
        <AomiButton
          variant={onDismiss ? "secondary" : "danger"}
          className={reviewButtonClass}
          onClick={onDismiss ?? onReject}
          disabled={approving || (!onDismiss && rejectDisabled)}
        >
          <span className="truncate">
            {onDismiss
              ? "Dismiss"
              : rejecting
                ? "Rejecting…"
                : failed
                  ? "Reject request"
                  : "Reject"}
          </span>
        </AomiButton>
        {!failed &&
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
              aria-label={sending ? busyLabel : label[0]}
              title={sending ? busyLabel : label[0]}
            >
              {ask ? null : <WalletIcon />}
              {sending ? (
                <Fit full={busyLabel} />
              ) : (
                <Fit full={label[0]} short={label[1]} />
              )}
            </AomiButton>
          ))}
      </footer>
      {allow && !failed ? (
        <button
          type="button"
          disabled={allowing}
          onClick={onAllow}
          className={cn(
            focusRing,
            "type-meta text-aomi-muted hover:text-aomi-fg rounded-control mx-auto mt-2 block px-2 py-1 transition-colors disabled:opacity-50 motion-reduce:transition-none",
          )}
        >
          {allowing ? "Saving…" : allow}
        </button>
      ) : null}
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
      <BrandMark brand={brand ?? ""} size={14} box={14} />
      {label ? (
        <span ref={name} className="text-aomi-fg min-w-0 truncate font-medium">
          {label}
        </span>
      ) : null}
      <span
        ref={shown}
        aria-label={`Signing wallet ${address}`}
        className={cn(
          "tabular-nums",
          label ? "text-aomi-muted shrink-0" : "min-w-0 truncate",
        )}
      >
        {form}
      </span>
    </span>
  );
}

const checkParts = (
  check: "passed" | "unavailable" | "check" | undefined,
): CheckPart[] =>
  !check
    ? []
    : check === "unavailable"
      ? [
          {
            label: "Simulation unavailable",
            short: "Unavailable",
            Icon: ShieldIcon,
          },
        ]
      : [
          {
            label: check === "check" ? "Check passed" : "Simulation passed",
            short: "Passed",
            tone: "success",
            Icon: ShieldCheckIcon,
          },
        ];

/** `alone`: no check beside it, so a limited guard carries the shield. */
const guardParts = (
  guard: "full" | "limited" | "none" | undefined,
  alone: boolean,
): CheckPart[] =>
  guard === "limited"
    ? [
        {
          label: "Limited coverage",
          short: "Limited",
          tone: "warning",
          Icon: alone ? ShieldWarningIcon : undefined,
        },
      ]
    : guard === "full"
      ? [{ label: "Full coverage", short: "Full", tone: "success" }]
      : guard === "none"
        ? [{ label: "No guard coverage", short: "No guard" }]
        : [];

/**
 * The facts under the balance changes, in two lines. Line 1: the signing
 * wallet and the network fee. Line 2: how an agent wallet's rules judged the
 * request, else the simulation with the guard's coverage beside it, so a pass
 * is never the only check shown. A click opens the gas, with the simulated
 * fee in full, and what the rules count or the guard's reasons.
 */
function ReviewFacts({
  signers,
  wallets = [],
  check,
  coverage,
  guard,
  networkFee,
  networkFeeUsd,
  gas,
  fee,
  rules,
}: {
  signers: string[];
  /** The person's wallets as the trace names them ("Rabby"). */
  wallets?: readonly WalletChip[];
  check?: "passed" | "unavailable" | "check";
  coverage?: string;
  /** How much of the request the guards check; shown beside the simulation
   * so the reader always sees it, not only when it is limited. */
  guard?: "full" | "limited" | "none";
  /** The host's network fee in the native coin (`0.0000014 ETH`), and in
   * USD when the coin has a price (`< $0.01`). */
  networkFee?: string;
  networkFeeUsd?: string;
  gas: string;
  /** The simulated fee exactly; `gas` rounds it. */
  fee?: string;
  rules?: AomiCommitRules;
}) {
  // What a rule asks about, and what it counts, is there to read at once.
  const [toggled, setToggled] = useState<boolean>();
  const open = toggled ?? Boolean(rules?.asks.length || rules?.limits.length);
  // The rules judged the whole request, the guards' findings included.
  const reasons = rules ? [] : (coverage?.split(" · ").filter(Boolean) ?? []);
  const shownGuard = coverage ? "limited" : guard;
  const detailsId = useId();
  const parts = rules
    ? [
        ...(check === "unavailable" ? checkParts(check) : []),
        ...rulesParts(rules),
      ]
    : [...checkParts(check), ...guardParts(shownGuard, !check)];
  const rows = useAomiWalletKit().wallets;
  const one = signers.length === 1 ? signers[0]! : undefined;
  const brand = one ? signerBrand(one, rows, wallets) : undefined;
  const label =
    one && brand === AGENT_WALLET
      ? rows.find((row) => sameAccount(row.address, one))?.label || "Aomi"
      : brand;
  return (
    <div className="type-meta flex min-w-0 flex-col gap-2">
      {signers.length > 0 || networkFee ? (
        // One line: the signing wallet (its app's mark and name, then the
        // address), then the network fee. The fee never shrinks: the address
        // drops characters first, then the name ellipsizes.
        <p className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
          {one ? (
            <Signer address={one} brand={brand} label={label} />
          ) : signers.length ? (
            <>
              <WalletIcon className="text-aomi-muted size-3.5 shrink-0" />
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
              className="text-aomi-muted ml-1.5 flex shrink-0 items-center gap-1 tabular-nums"
            >
              <GasPumpIcon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="sr-only">Network fee</span>
              {networkFeeUsd ?? networkFee}
            </span>
          ) : null}
        </p>
      ) : null}
      <CheckLine
        parts={parts}
        open={open}
        onToggle={() => setToggled(!open)}
        controls={detailsId}
      />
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
        {rules ? <RulesDetail rules={rules} /> : null}
      </div>
    </div>
  );
}
