"use client";

import { cn } from "@/lib/cn";
import {
  Children,
  createElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, m, useReducedMotion } from "motion/react";
import {
  ArrowUpRightIcon,
  CaretDownIcon,
  CircleIcon,
  ListChecksIcon,
  SignatureIcon,
} from "@/icons/ui-icons";
import { getChainInfo } from "@aomi-labs/react";
import { ServiceMark, serviceName } from "@/icons/service-mark";
import { getChainIcon } from "@/icons/chain-map";
import { SolanaIcon } from "@/icons/chain-icons";
import { StatusPill } from "@/ui/aomi/status-pill";
import {
  shortAddress,
  normalizeSolanaCluster,
  projectCommitLifecycle,
} from "@aomi-labs/client";
import { Preview } from "@/thread/reference-preview/card";
import { Transaction } from "@/thread/reference-preview/transfer";
import { explorerIcon, recognizeOnchainLink } from "@/thread/onchain-link";
import { explorerUrl } from "@/thread/explorer-links";
import { useTraceAttribution } from "@/thread/trace-attribution";
import { traceIcon } from "@/thread/trace-icons";
import { groupedExact } from "@aomi-labs/client/trace";
import { faceOf, receiptStatus, type ActivityTransaction } from "./model";
import { focusRing, solanaNetworkName } from "./presentation";

/** Where a transaction stands, shared by its card, its History row and the
 * panel's To sign / History split. */
export function transactionProgress(tx: ActivityTransaction) {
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
  // An expired commit is a request nobody answered: nothing was sent and
  // nothing failed, so it reads "Not sent". So does one that failed only
  // because the commit it waited on did (an expired approval before a swap).
  const failed =
    (tx.commit?.state === "failed" &&
      tx.commit.failure_code !== "commit_dependency_failed") ||
    tx.stage === "simulation-failed" ||
    (tx.action?.request.type !== "sign" &&
      tx.action?.request.type !== "user_input" &&
      (tx.action?.request.simulation.status === "failed" ||
        tx.action?.request.simulation.guards.some(
          (guard) => guard.status === "failed",
        )));
  const terminal = Boolean(
    tx.commit
      ? ["confirmed", "rejected", "failed", "expired"].includes(tx.commit.state)
      : tx.action && tx.action.state !== "pending",
  );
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
export const ROW_HEIGHT = 84;
/** How much of the first hidden row shows under a capped well. */
export const ROW_PEEK = 28;
/** The "+n more" line under a capped well, with its margin. */
export const MORE_LINE = 36;

/** The To sign well: one borderless fill holding a request's transaction
 * rows (`TransactionCard row`), in signing order. The panel and the sign page
 * both draw it. With `max`, it shows that many rows and a peek of the next;
 * the rest scroll inside it, with an edge fade and a "+n more" line below. */
export function ToSignWell({
  children,
  max,
}: {
  children: ReactNode;
  max?: number;
}) {
  const count = Children.count(children);
  const capped = max !== undefined && count > max;
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ top: 0, bottom: 0 });
  const measure = () => {
    const el = scroller.current;
    if (!el) return;
    setView({
      top: el.scrollTop,
      bottom: el.scrollHeight - el.clientHeight - el.scrollTop,
    });
  };
  useEffect(() => {
    const el = scroller.current;
    if (!capped || !el) return;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    // Rows fold open and shut, so the content's height moves on its own.
    const observer = new ResizeObserver(measure);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [capped]);
  const below = capped
    ? Math.max(0, Math.ceil((view.bottom - 2) / ROW_HEIGHT))
    : 0;
  const scrollBy = (rows: number) =>
    scroller.current?.scrollBy({
      top: rows * ROW_HEIGHT,
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
  const rows = (
    <div className="divide-aomi-border-soft divide-y">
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
          aria-label={`Transactions to sign, in signing order: ${count}, ${max} shown at a time`}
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
            view.top > 2 ? "opacity-100" : "opacity-0",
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
        onClick={() => (below ? scrollBy(1) : scrollBy(-count))}
        className={cn(
          focusRing,
          "type-meta text-aomi-action-tonal-ink bg-aomi-action-tonal hover:bg-aomi-action-tonal-hover rounded-pill mt-2 flex items-center gap-2 px-3 py-1 transition-colors motion-reduce:transition-none",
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

/** One transaction's row in the `ToSignWell`: its title, chain and the
 * Stage · Simulate · Commit · Signed bar. The well owns the fill. */
export function TransactionCard({
  transaction: tx,
  reviewing = false,
  executing,
  current,
}: {
  transaction: ActivityTransaction;
  reviewing?: boolean;
  executing: boolean;
  /** Staged in the current turn, including its callback turns. */
  current: boolean;
}) {
  const reduceMotion = useReducedMotion();
  const { title, label, Icon, mark } = useCardFace(tx);
  const Chain = useMemo(
    () =>
      tx.family === "svm"
        ? SolanaIcon
        : tx.chainId
          ? (getChainIcon(tx.chainId) ?? CircleIcon)
          : CircleIcon,
    [tx.family, tx.chainId],
  );
  // Shown only when known: an EVM signature that names no chain has none.
  const network =
    tx.family === "svm"
      ? solanaNetworkName(tx.cluster)
      : tx.chainId
        ? (getChainInfo(tx.chainId)?.name ?? `Chain ${tx.chainId}`)
        : undefined;
  const { step, signed, rejected, failed, terminal } = transactionProgress(tx);
  // An unfinished commit or pending action stays live across turns; staged
  // work that never reached either is live only while its turn is current.
  const active = current || tx.commit != null || tx.action?.state === "pending";
  const animating =
    (active || executing) && !signed && !rejected && !failed && !terminal;
  const animatedStep = executing ? 3 : step;
  const pendingStyle = active && !signed && !rejected && !terminal;
  // A message is checked, not simulated: nothing runs on chain. A `signature`
  // (a sign Action, today a Solana message) goes straight to the wallet: no
  // review or safety check runs, so it has no such phase.
  const phases = [
    "Stage",
    tx.kind === "message" ? "Check" : "Simulate",
    "Commit",
    "Signed",
  ]
    .map((name, index) => ({ name, index }))
    .filter(({ index }) => tx.kind !== "signature" || index !== 1);
  return (
    <m.div
      layout="position"
      // A row folds open and shut inside the To sign card, so the card's
      // height follows instead of jumping when a batch leaves.
      initial={
        reduceMotion
          ? false
          : { opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0 }
      }
      animate={{ opacity: 1, height: 84, paddingTop: 12, paddingBottom: 12 }}
      exit={
        reduceMotion
          ? undefined
          : { opacity: 0, height: 0, paddingTop: 0, paddingBottom: 0 }
      }
      transition={{
        duration: reduceMotion ? 0 : 0.3,
        ease: [0.22, 1, 0.36, 1],
      }}
      className="group/tx duration-base flex flex-col justify-center overflow-hidden bg-transparent px-3 transition-colors motion-reduce:transition-none"
      data-pending={pendingStyle || undefined}
      aria-description={
        reviewing && pendingStyle
          ? "Included in the current wallet request"
          : undefined
      }
      data-testid="activity-transaction"
    >
      <div>
        <div
          className={cn("flex items-center", tx.location ? "gap-1" : "gap-2")}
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
              className="max-w-[58%] font-normal"
              title={serviceName(tx.location)}
            >
              <ServiceMark location={tx.location} className="size-3" />
              <span className="truncate">{tx.location.name}</span>
              <span className="shrink-0 capitalize">
                · {tx.location.network}
              </span>
            </StatusPill>
          ) : (
            network && (
              <StatusPill className="max-w-[128px] font-normal">
                {createElement(Chain, { className: "size-3 shrink-0" })}
                <span className="truncate" title={network}>
                  {network}
                </span>
              </StatusPill>
            )
          )}
        </div>
        {/* One thread through the steps: a pearl is set when its step is done,
            held while it is happening. */}
        <ol
          className={cn(
            "m-0 mt-2.5 grid list-none p-0",
            phases.length === 3 ? "grid-cols-3" : "grid-cols-4",
          )}
          aria-label={`Transaction preparation: ${tx.stage}; signing: ${rejected ? "rejected" : signed ? "signed" : "not signed"}`}
        >
          {phases.map(({ name, index }, position) => {
            const live = animating && index === animatedStep;
            const last = position === phases.length - 1;
            const wrong = (index === 1 && failed) || (index === 3 && rejected);
            const done = index <= step || (index === 3 && signed);
            return (
              <li
                key={name}
                title={
                  index === 3
                    ? rejected
                      ? "Signing rejected"
                      : signed
                        ? "Signed"
                        : "Not yet signed"
                    : name
                }
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "flex h-2 items-center",
                    wrong
                      ? "text-aomi-danger"
                      : done || live
                        ? "text-aomi-accent"
                        : "text-aomi-border",
                  )}
                >
                  {/* The thread after the live pearl moves. The last pearl has
                      no thread, so it breathes instead. */}
                  <span
                    data-active-phase={(live && last) || undefined}
                    className={cn(
                      "size-2 shrink-0 rounded-full border-[1.5px] border-current transition-colors motion-reduce:transition-none",
                      ((done && !live) || wrong) && "bg-current",
                      live &&
                        "bg-aomi-accent-subtle ring-aomi-accent-subtle ring-[3px]",
                      live &&
                        last &&
                        "animate-pulse motion-reduce:animate-none",
                    )}
                  />
                  {last ? null : (
                    <span
                      data-active-phase={live || undefined}
                      style={
                        live
                          ? {
                              backgroundImage:
                                "linear-gradient(90deg, var(--aomi-border), var(--aomi-accent), var(--aomi-border))",
                              backgroundSize: "200% 100%",
                            }
                          : undefined
                      }
                      className={cn(
                        "h-[1.5px] flex-1",
                        live
                          ? "animate-phase-sweep motion-reduce:animate-none"
                          : done
                            ? "bg-current"
                            : "bg-aomi-border",
                      )}
                    />
                  )}
                </span>
                <span
                  className={cn(
                    "type-label mt-1.5 block truncate leading-3 transition-colors",
                    live
                      ? "text-aomi-fg font-medium"
                      : wrong
                        ? "text-aomi-danger"
                        : "text-aomi-muted",
                  )}
                >
                  {name}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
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
  const Chain =
    tx.family === "svm"
      ? SolanaIcon
      : tx.chainId
        ? (getChainIcon(tx.chainId) ?? CircleIcon)
        : undefined;
  const network =
    tx.family === "svm"
      ? solanaNetworkName(tx.cluster)
      : tx.chainId
        ? (getChainInfo(tx.chainId)?.name ?? `Chain ${tx.chainId}`)
        : undefined;
  const { signed, rejected, failed } = transactionProgress(tx);
  const confirmed = tx.commit?.state === "confirmed";
  const bridge = confirmed && !failed && !rejected ? tx.bridge : undefined;
  // An expired commit whose wallet request went out can still land: Commit
  // Service reconciles a late hash. "Not sent" would invite a second payment.
  const unresolved = Boolean(tx.commit?.wallet_attempt);
  const receipt = receiptStatus(tx);
  const status =
    receipt ||
    (rejected
      ? { word: "Rejected", tone: "muted" as const }
      : failed
        ? { word: "Failed", tone: "danger" as const }
        : confirmed
          ? {
              word:
                tx.kind === "message"
                  ? "Signed"
                  : bridge
                    ? "Source confirmed"
                    : "Confirmed",
              tone: "done" as const,
            }
          : signed
            ? { word: "Sent", tone: "done" as const }
            : unresolved
              ? { word: "Unresolved", tone: "muted" as const }
              : { word: "Not sent", tone: "muted" as const });
  const hash = tx.commit
    ? projectCommitLifecycle(tx.commit).transactionId
    : undefined;
  const chain = tx.location
    ? undefined
    : tx.family === "svm"
      ? normalizeSolanaCluster(tx.cluster)
      : tx.chainId;
  const href =
    status.tone === "done" && hash && chain != null
      ? explorerUrl(chain, "tx", hash)
      : null;
  const word = (
    <span
      className={cn(
        "type-meta inline-flex items-center gap-1 whitespace-nowrap transition-colors motion-reduce:transition-none",
        status.tone === "danger" ? "text-aomi-danger" : "text-aomi-muted",
        href && "group-hover/row:text-aomi-fg",
      )}
    >
      {status.word}
      {href ? (
        <ArrowUpRightIcon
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
        ) : Chain && network ? (
          createElement(Chain, {
            className: "size-3 shrink-0",
            "aria-label": network,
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
          aria-label={`${title}, ${status.word}. Open in the explorer`}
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
            <ArrowUpRightIcon className="inline size-3" aria-hidden="true" />
          </a>
        ) : (
          delivery
        )}
      </div>
    </div>
  );
}
