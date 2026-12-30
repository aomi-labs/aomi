"use client";

import { cn } from "@/lib/cn";
import { DURATION } from "@/ui/aomi/motion";
import {
  Children,
  createElement,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import {
  ArrowSquareOutIcon,
  CaretDownIcon,
  CircleIcon,
  ListChecksIcon,
  SignatureIcon,
} from "@/icons/ui-icons";
import { ServiceMark, serviceName } from "@/icons/service-mark";
import { getChainIcon } from "@/icons/chain-map";
import { SolanaIcon } from "@/icons/chain-icons";
import { StatusPill } from "@/ui/aomi/status-pill";
import {
  shortAddress,
  normalizeSolanaCluster,
  projectCommitLifecycle,
  type CommitPresentation,
  type CommitView,
  type GroupPlan,
} from "@aomi-labs/client";
import { Preview } from "@/thread/reference-preview/card";
import { Transaction } from "@/thread/reference-preview/transfer";
import { explorerIcon, recognizeOnchainLink } from "@/thread/onchain-link";
import { explorerUrl } from "@/thread/explorer-links";
import { useTraceAttribution } from "@/thread/trace-attribution";
import { traceIcon } from "@/thread/trace-icons";
import { groupedExact } from "@aomi-labs/client/trace";
import { faceOf, receiptStatus, type ActivityTransaction } from "./model";
import { focusRing } from "./presentation";
import { tokenChainLabel } from "@/lib/format";
import { STATES, type StateLabel } from "@/ui/aomi/states";
import { toneText } from "@/ui/aomi/status-pill";

/** Where a transaction stands, shared by its card, its History row and the
 * panel's To sign / History split. */
export function transactionProgress(tx: ActivityTransaction) {
  const review = tx.commit?.review?.request;
  const step = tx.stage === "staged" ? 0 : tx.stage === "committed" ? 2 : 1;
  // Commit Service's word, not the browser's: signed once it holds the
  // signature, or has recorded the transaction the wallet sent.
  const commitSigned =
    tx.commit?.state === "awaiting_broadcast" ||
    tx.commit?.state === "submitted" ||
    tx.commit?.state === "confirmed" ||
    tx.commit?.wallet_attempt?.state === "reported" ||
    tx.commit?.wallet_attempt?.state === "observing";
  const result = tx.action?.result;
  const leg =
    result?.status === "submitted"
      ? result.legs.find((leg) => leg.id === `leg_${(tx.actionIndex ?? 0) + 1}`)
      : undefined;
  const signed =
    commitSigned ||
    leg?.status === "submitted" ||
    (result?.status === "signed" && result.outputs.length > 0);
  const rejected =
    tx.commit?.state === "rejected" ||
    leg?.status === "rejected" ||
    result?.status === "rejected" ||
    tx.action?.state === "rejected";
  const terminal = Boolean(
    tx.commit
      ? ["confirmed", "rejected", "failed", "expired"].includes(tx.commit.state)
      : tx.action && tx.action.state !== "pending",
  );
  // An expired commit is a request nobody answered: nothing was sent and
  // nothing failed, so it reads "Expired". So does one that failed only
  // because the commit it waited on did (an expired approval before a swap).
  const failed =
    (tx.commit?.state === "failed" &&
      tx.commit.failure_code !== "commit_dependency_failed") ||
    tx.stage === "simulation-failed" ||
    // A request that would fail stops at its check; nothing of it can be sent.
    (review &&
      "simulation" in review &&
      review.simulation.status === "failed" &&
      !terminal &&
      !tx.commit?.wallet_attempt) ||
    (tx.action?.request.type !== "sign" &&
      tx.action?.request.type !== "user_input" &&
      (tx.action?.request.simulation.status === "failed" ||
        tx.action?.request.simulation.guards.some(
          (guard) => guard.status === "failed",
        )));
  return { step, signed, rejected, failed, terminal };
}

/**
 * A card's heading and icon, as the model scoped them to what the card stands
 * for (`ActivityTransaction.face`), else its kind's icon. The full label (with
 * its details) shows on hover.
 */
function useCardFace(tx: ActivityTransaction) {
  const { packages } = useTraceAttribution();
  const { icon, title } = tx.face ?? faceOf(tx, false);
  const Icon = icon
    ? traceIcon(icon, packages)
    : tx.kind === "message" || tx.kind === "signature"
      ? SignatureIcon
      : ListChecksIcon;
  return { title, label: tx.label || title, Icon, mark: icon ?? tx.kind };
}

/** A To sign row's height (`TransactionCard` animates to it). */
export const ROW_HEIGHT = 80;
/** How much of the first hidden row shows under a capped well. */
export const ROW_PEEK = 28;
/** The "+n more" line under a capped well, with its margin. */
export const MORE_LINE = 36;

/** The To sign well: one borderless fill holding a request's transaction
 * rows (`TransactionCard row`), in signing order. The panel and the sign page
 * both draw it. With `max`, it shows that many rows and a peek of the next;
 * the rest scroll inside it, with an edge fade and a "+n more" line below.
 * It moves along with `at`, the row whose turn it is. */
export function ToSignWell({
  children,
  max,
  at = 0,
}: {
  children: ReactNode;
  max?: number;
  at?: number;
}) {
  const count = Children.count(children);
  const capped = max !== undefined && count > max;
  const scroller = useRef<HTMLDivElement>(null);
  const [{ top, below }, setView] = useState({ top: 0, below: 0 });
  const measure = () => {
    const el = scroller.current;
    const rows = el?.firstElementChild;
    if (!el || !rows) return;
    // Rows not whole above the fold, the peek included.
    const edge = el.getBoundingClientRect().bottom + 2;
    const hidden = Array.from(rows.children).filter(
      (row) => row.getBoundingClientRect().bottom > edge,
    ).length;
    setView({ top: el.scrollTop, below: hidden });
  };
  useEffect(() => {
    const el = scroller.current;
    if (!capped || !el) return;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    // Rows fold open and shut, so the content's height moves on its own.
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [capped]);
  useEffect(() => {
    if (!capped || at <= 0) return;
    scroller.current?.scrollTo?.({
      top: at * ROW_HEIGHT,
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  }, [at, capped]);
  const move = () => {
    const el = scroller.current;
    if (!el) return;
    el.scrollBy({
      top: below ? ROW_HEIGHT : -el.scrollTop,
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  };
  const rows = (
    <div>
      <AnimatePresence initial={false}>{children}</AnimatePresence>
    </div>
  );
  if (!capped)
    return (
      <div
        role="region"
        aria-label="Transactions to sign, in signing order"
        data-sign-well
        className="aui-current-transactions bg-aomi-well rounded-control overflow-hidden"
      >
        {rows}
      </div>
    );
  return (
    <div data-sign-well>
      <div className="relative">
        <div
          ref={scroller}
          role="region"
          // Scrollable, so it takes focus: arrow keys and Page Down scroll it.
          tabIndex={0}
          aria-label={`Transactions to sign, in signing order: ${count}, up to ${max} shown at a time`}
          onScroll={measure}
          data-scroll
          style={{ maxHeight: max * ROW_HEIGHT + ROW_PEEK }}
          className={cn(
            focusRing,
            "aui-current-transactions bg-aomi-well rounded-control overflow-y-auto overscroll-contain [overflow-anchor:none]",
          )}
        >
          {rows}
        </div>
        <div
          aria-hidden="true"
          data-scroll-fade="top"
          className={cn(
            "from-aomi-well rounded-t-control duration-base pointer-events-none absolute inset-x-0 top-0 h-6 bg-gradient-to-b to-transparent transition-opacity motion-reduce:transition-none",
            top > 2 ? "opacity-100" : "opacity-0",
          )}
        />
        <div
          aria-hidden="true"
          data-scroll-fade="bottom"
          className={cn(
            "from-aomi-well rounded-b-control duration-base pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t to-transparent transition-opacity motion-reduce:transition-none",
            below ? "opacity-100" : "opacity-0",
          )}
        />
      </div>
      {/* Always there while capped, so the section never jumps as the list
          scrolls; it names what is out of view and scrolls to it. */}
      <button
        type="button"
        onClick={move}
        className={cn(
          focusRing,
          "type-meta text-aomi-muted hover:text-aomi-fg rounded-control mt-2 flex items-center gap-2 px-1.5 py-1 transition-colors motion-reduce:transition-none",
        )}
      >
        <span aria-hidden="true">⋯</span>
        {below ? `+${below} more` : `All ${count} shown · back to top`}
      </button>
    </div>
  );
}

/** Still in play: an unfinished commit or pending action, or work staged in
 * the current turn. Everything else is History. */
export function isToSign(tx: ActivityTransaction, current: boolean): boolean {
  const live = current || tx.commit != null || tx.action?.state === "pending";
  return live && !transactionProgress(tx).terminal;
}

/** The network a transaction runs on, when it names one. */
function networkOf(tx: ActivityTransaction) {
  if (tx.family === "svm")
    return {
      name: tokenChainLabel(`solana:${tx.cluster ?? "mainnet"}`),
      Icon: SolanaIcon,
    };
  // An EVM signature that names no chain has none.
  return tx.chainId
    ? {
        name: tokenChainLabel(`eip155:${tx.chainId}`),
        Icon: getChainIcon(tx.chainId) ?? CircleIcon,
      }
    : undefined;
}

type Network = NonNullable<ReturnType<typeof networkOf>>;

function NetworkPill({ name, Icon }: Network) {
  return (
    <StatusPill className="max-w-[128px] rounded-full font-normal">
      {createElement(Icon, { className: "size-3 shrink-0" })}
      <span className="truncate" title={name}>
        {name}
      </span>
    </StatusPill>
  );
}

/** The one network every transaction of a request runs on, for `SaidNetwork`:
 * each transaction names it, so the changes below need not. */
export function sharedNetwork(
  transactions: readonly ActivityTransaction[],
): string | undefined {
  const [first, ...rest] = transactions.map((tx) => networkOf(tx)?.name);
  return rest.every((name) => name === first) ? first : undefined;
}

/** A send_calls attempt belongs to the whole group even after a wallet
 * change makes a fresh bundle unavailable. */
export function waitingForPrevious(
  commit: CommitView,
  lifecycle: CommitPresentation,
  plan?: GroupPlan,
): string | undefined {
  return lifecycle.phase === "waiting_predecessor" &&
    commit.state === "needs_signature" &&
    commit.signing_mode !== "auto" &&
    !commit.transaction_id &&
    !commit.atomic &&
    !plan?.atomic &&
    plan?.transport !== "send_calls"
    ? lifecycle.label
    : undefined;
}

/** One transaction's row in the `ToSignWell`: its title over the
 * Stage · Simulate · Commit · Signed path. The well owns the fill. */
export function TransactionCard({
  transaction: tx,
  reviewing = false,
  waitingFor,
  executing,
  current,
  ended = false,
}: {
  transaction: ActivityTransaction;
  reviewing?: boolean;
  waitingFor?: string;
  executing: boolean;
  /** Staged in the current turn, including its callback turns. */
  current: boolean;
  /** The turn is over and nobody was asked to sign it. */
  ended?: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const { title, label, Icon, mark } = useCardFace(tx);
  const network = networkOf(tx);
  const { step, signed, rejected, failed, terminal } = transactionProgress(tx);
  // An unfinished commit or pending action stays live across turns; staged
  // work that never reached either is live only while its turn is current.
  const active = current || tx.commit != null || tx.action?.state === "pending";
  const unfinished = !signed && !rejected && !failed && !terminal;
  const queued = unfinished && !executing ? waitingFor : undefined;
  const unsent = ended && unfinished && !executing;
  const moving = unfinished && !unsent && !queued && (active || executing);
  const pendingStyle = active && !unsent && !signed && !rejected && !terminal;
  const wrong = rejected || failed;
  // The stop it is at: where it goes on, or where it ended.
  const at =
    rejected || signed || (executing && moving)
      ? 3
      : failed
        ? tx.commit?.state === "failed"
          ? 2
          : 1
        : step;
  // Refused, failed, expired or never sent: the way it came goes grey.
  const over = wrong || unsent || (terminal && !signed);
  // A message is checked, not simulated: nothing runs on chain. A `signature`
  // (a sign Action, today a Solana message) goes straight to the wallet: no
  // review or safety check runs, so it has no such phase.
  const phases = [
    "Stage",
    tx.kind === "message" ? "Check" : "Simulate",
    queued ? "Queued" : "Commit",
    "Signed",
  ]
    .map((name, index) => ({ name, index }))
    .filter(({ index }) => tx.kind !== "signature" || index !== 1);
  return (
    <m.div
      // A row folds open and shut inside the To sign card, so the card's
      // height follows instead of jumping when a batch leaves.
      initial={
        reduceMotion
          ? false
          : { opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0 }
      }
      animate={{
        opacity: 1,
        height: ROW_HEIGHT,
        paddingTop: 12,
        paddingBottom: 12,
      }}
      exit={
        reduceMotion
          ? undefined
          : { opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0 }
      }
      transition={{
        duration: reduceMotion ? 0 : DURATION.slow / 1000,
        ease: [0.22, 1, 0.36, 1],
      }}
      // The line between rows starts and ends with the path.
      className="before:bg-aomi-border-soft relative flex flex-col justify-center overflow-hidden px-3 before:absolute before:inset-x-3 before:top-0 before:h-px first:before:hidden"
      data-pending={pendingStyle || undefined}
      aria-description={
        reviewing && pendingStyle && !queued
          ? "Included in the current wallet request"
          : undefined
      }
      data-testid="activity-transaction"
    >
      <div
        className={cn(
          "flex items-center gap-2.5",
          tx.location ? "min-h-5" : "h-5",
        )}
      >
        <span data-card-mark={mark} className="contents">
          <Icon className="text-aomi-muted size-4 shrink-0" />
        </span>
        <span
          data-card-title
          className={cn(
            "type-control min-w-0 flex-1 font-medium",
            tx.location ? "text-balance break-words" : "truncate",
          )}
          title={label}
        >
          {title}
        </span>
        {tx.location ? (
          <StatusPill
            className="max-w-[58%] rounded-full font-normal"
            title={serviceName(tx.location)}
          >
            <ServiceMark location={tx.location} className="size-3" />
            <span className="truncate">{tx.location.name}</span>
            <span className="shrink-0 capitalize">· {tx.location.network}</span>
          </StatusPill>
        ) : network ? (
          <NetworkPill {...network} />
        ) : null}
      </div>
      {/* One line through the stops, from the row's first pixel to its last. */}
      <ol
        className="m-0 mt-2.5 flex h-[26px] list-none p-0"
        aria-label={`Transaction preparation: ${tx.stage}; signing: ${rejected ? "rejected" : signed ? "signed" : "not signed"}${queued ? `. ${queued}` : ""}`}
      >
        {phases.map(({ name, index }, position) => {
          const here = index === at;
          const live = moving && here;
          const last = position === phases.length - 1;
          const bad = wrong && here;
          const passed = index < at || (here && signed);
          const way = over
            ? "border-aomi-muted-soft bg-aomi-muted-soft"
            : "border-aomi-accent bg-aomi-accent";
          return (
            <li
              key={name}
              className={cn("relative", last ? "w-2 shrink-0" : "flex-1")}
              title={
                index === 3
                  ? rejected
                    ? "Signing rejected"
                    : signed
                      ? "Signed"
                      : "Not yet signed"
                  : index === 2 && queued
                    ? queued
                    : name
              }
            >
              <span aria-hidden="true" className="flex h-2 items-center">
                {/* The line after the live stop moves. The last stop has no
                    line, so it breathes instead. */}
                <span
                  data-active-phase={(live && last) || undefined}
                  className={cn(
                    "duration-slow size-2 shrink-0 rounded-full border-[1.5px] transition-[color,background-color,border-color,box-shadow] motion-reduce:transition-none",
                    bad
                      ? "border-aomi-danger bg-aomi-danger"
                      : live
                        ? "border-aomi-accent bg-aomi-well ring-aomi-accent-subtle ring-[3px]"
                        : passed || (here && !moving)
                          ? way
                          : "border-aomi-border",
                    live && last && "animate-pulse motion-reduce:animate-none",
                  )}
                />
                {last ? null : (
                  <span className="bg-aomi-border relative h-[1.5px] flex-1">
                    <span
                      className={cn(
                        "ease-aomi duration-slow absolute inset-0 origin-left transition-[scale,background-color] motion-reduce:transition-none",
                        way,
                        index < at ? "scale-x-100" : "scale-x-0",
                      )}
                    />
                    {live ? (
                      <span
                        data-active-phase
                        style={{
                          backgroundImage:
                            "linear-gradient(90deg, var(--aomi-border), var(--aomi-accent), var(--aomi-border))",
                          backgroundSize: "200% 100%",
                        }}
                        className="animate-phase-sweep absolute inset-0 motion-reduce:hidden"
                      />
                    ) : null}
                  </span>
                )}
              </span>
              <span
                className={cn(
                  "type-label duration-slow absolute top-3.5 leading-3 transition-colors",
                  position === 0
                    ? "left-0"
                    : last
                      ? "right-0"
                      : "left-1 -translate-x-1/2",
                  bad
                    ? "text-aomi-danger font-medium"
                    : live
                      ? "text-aomi-fg font-medium"
                      : "text-aomi-muted",
                )}
              >
                {name}
              </span>
            </li>
          );
        })}
      </ol>
    </m.div>
  );
}

/**
 * A finished (or never sent) transaction in History: one line with its chain
 * mark and a status word. A sent one links to the explorer.
 */
export function HistoryRow({
  transaction: tx,
}: {
  transaction: ActivityTransaction;
}) {
  const { title, label, Icon, mark } = useCardFace(tx);
  const network = networkOf(tx);
  const { signed, rejected, failed } = transactionProgress(tx);
  const confirmed = tx.commit?.state === "confirmed";
  const bridge = confirmed && !failed && !rejected ? tx.bridge : undefined;
  // An expired commit whose wallet request went out can still land: Commit
  // Service reconciles a late hash. "Expired" would invite a second payment.
  const unresolved = Boolean(tx.commit?.wallet_attempt);
  const receipt = receiptStatus(tx);
  const status: StateLabel =
    receipt ??
    (rejected
      ? STATES.rejected
      : failed
        ? STATES.failed
        : confirmed
          ? tx.kind === "message"
            ? { ...STATES.confirmed, label: "Signed" }
            : bridge
              ? { ...STATES.confirmed, label: "Source confirmed" }
              : STATES.confirmed
          : signed
            ? STATES.confirming
            : unresolved
              ? STATES.unknown
              : STATES.expired);
  const hash = tx.commit
    ? projectCommitLifecycle(tx.commit).transactionId
    : undefined;
  const chain = tx.location
    ? undefined
    : tx.family === "svm"
      ? normalizeSolanaCluster(tx.cluster)
      : tx.chainId;
  const href =
    (confirmed || signed) && !rejected && !failed && hash && chain != null
      ? explorerUrl(chain, "tx", hash)
      : null;
  const word = (
    <span
      className={cn(
        "type-meta inline-flex items-center gap-1 whitespace-nowrap transition-colors motion-reduce:transition-none",
        toneText[status.tone ?? "neutral"],
        href && "group-hover/row:text-aomi-fg",
      )}
    >
      {status.label}
      {href ? (
        <ArrowSquareOutIcon
          className="size-3 transition-transform group-hover/row:translate-x-px group-hover/row:-translate-y-px motion-reduce:transition-none"
          aria-hidden="true"
        />
      ) : null}
    </span>
  );
  const body = (
    <>
      <span data-card-mark={mark} className="contents">
        <Icon className="text-aomi-muted size-4 shrink-0" />
      </span>
      <span
        data-card-title
        className="type-control min-w-0 flex-1 truncate font-medium"
        title={label}
      >
        {title}
      </span>
      {/* Chain and status read as one unit at the end of the line. */}
      <span className="flex shrink-0 items-center gap-1.5">
        {tx.location ? (
          <span
            role="img"
            aria-label={serviceName(tx.location)}
            title={serviceName(tx.location)}
            className="flex"
          >
            <ServiceMark location={tx.location} className="size-3" />
          </span>
        ) : network ? (
          createElement(network.Icon, {
            className: "size-3 shrink-0",
            "aria-label": network.name,
            role: "img",
          })
        ) : null}
        {word}
      </span>
    </>
  );
  const rowClass = "group/row rounded-control flex min-h-9 items-center gap-2";
  const executed = receipt?.executed;
  if (tx.location && executed) {
    return (
      <details className="group/receipt">
        <summary
          className={cn(
            focusRing,
            rowClass,
            "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
          )}
          data-testid="activity-history-row"
        >
          {body}
          <CaretDownIcon
            className="text-aomi-muted size-3 shrink-0 group-open/receipt:rotate-180"
            aria-hidden="true"
          />
        </summary>
        <div className="type-meta flex flex-wrap items-center justify-between gap-2 pb-2 pl-6 tabular-nums">
          <span className="flex min-w-0 items-center gap-1.5">
            <ServiceMark
              location={tx.location}
              icon={executed.asset.icon}
              symbol={executed.asset.symbol}
              className="size-4 shrink-0"
            />
            <span className="break-all">
              {groupedExact(executed.amount)} {executed.asset.symbol}
            </span>
          </span>
          {executed.detail && (
            <span className="text-aomi-muted">{executed.detail}</span>
          )}
        </div>
      </details>
    );
  }
  const explorer = href && recognizeOnchainLink(href);
  const row =
    href && explorer && hash && chain != null ? (
      <Preview
        link
        block
        card={
          <Transaction
            kind="tx"
            identifier={shortAddress(hash)}
            Icon={explorerIcon(explorer)}
            chain={typeof chain === "number" ? "eip155:" + chain : chain}
            href={href}
            commitId={tx.commit?.commit_id}
            confirmed={confirmed}
          />
        }
      >
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          aria-label={`${title}, ${status.label}. Open in the explorer`}
          className={cn(focusRing, rowClass)}
          data-testid="activity-history-row"
        >
          {body}
        </a>
      </Preview>
    ) : (
      <div className={rowClass} data-testid="activity-history-row">
        {body}
      </div>
    );
  if (!bridge) return row;
  const check = bridge === "unverified" ? undefined : bridge;
  const destination =
    check?.destination && check.hash
      ? explorerUrl(check.destination, "tx", check.hash)
      : null;
  const labelByState = {
    pending: "In transit",
    unknown: "Delivery unknown",
    failed: "Bridge failed",
    refunded: "Refunded",
    partial: "Partial delivery",
    completed: "Destination received",
  };
  const delivery = (
    <>
      {check ? labelByState[check.state] : "Delivery unverified"}
      {check?.amount && ` · ${check.amount}`}
    </>
  );
  return (
    <div>
      {row}
      <div
        role="status"
        className={cn(
          "type-meta pb-1 pl-6 wrap-anywhere",
          check?.state === "failed" ? "text-aomi-danger" : "text-aomi-muted",
        )}
      >
        {destination ? (
          <a
            href={destination}
            target="_blank"
            rel="noreferrer"
            className={cn(focusRing, "hover:text-aomi-fg")}
          >
            {delivery}{" "}
            <ArrowSquareOutIcon className="inline size-3" aria-hidden="true" />
          </a>
        ) : (
          delivery
        )}
      </div>
    </div>
  );
}
