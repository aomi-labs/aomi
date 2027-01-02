"use client";
import { cn } from "@/lib/cn";
import { ServiceMark } from "@/icons/service-mark";
import { serviceAssetChip } from "./model";
import { type ReactNode, useContext, useState } from "react";
import { ExactAmount } from "@/ui/exact-amount";
import type {
  ActionRequest,
  AomiCommitRules,
  AomiRuleMove,
  AomiPositionChange,
  AomiServiceLocation,
  MessageActionReview,
  MessageActionEffect,
  Display,
  DisplayChip,
  MessageReview,
  MessageReviewRow,
} from "@aomi-labs/client";
import { evmGasToken } from "@/controls/network-metadata";
import {
  CaretLeftIcon,
  CaretRightIcon,
  DiamondIcon,
  InfoIcon,
  KeyIcon,
  ProhibitIcon,
  SignatureIcon,
  SignInIcon,
} from "@/icons/ui-icons";
import {
  type Simulation,
  type BalanceChange,
  type ApprovalChange,
  type SupportedChain,
  pageRangeLabel,
  firstEvmChainId,
  assetFallback,
  balanceChangeNetwork,
  solanaNetworkName,
  assetChangePresentation,
  formatAssetAmount,
  shownAssetAmount,
  approvalValue,
  approvalScope,
  validQuantity,
  SaidNetwork,
  focusRing,
} from "./presentation";
import {
  loanResult,
  netChanges,
  normalizeSolanaCluster,
  positionDelta,
  shortAddress,
} from "@aomi-labs/client";
import { sameAccount } from "@/account/account-management/wallet-model";
import { useTraceAttribution } from "@/thread/trace-attribution";
import { traceIcon } from "@/thread/trace-icons";
import {
  addressKey,
  groupedExact,
  packageName,
  shownAmount,
} from "@aomi-labs/client/trace";
import { formatDateTime, tokenChainLabel } from "@/lib/format";

// A stable page keeps the same entries when a label expands or the rail resizes.
const PAGE_SIZE = 4;

function ReviewPager({
  current,
  total,
  label,
  onMove,
  subject,
}: {
  current: number;
  total: number;
  label: string;
  onMove: (direction: -1 | 1) => void;
  subject: string;
}) {
  return (
    // A soft fill, no outline: the panel has one kind of surface.
    <div className="bg-aomi-surface-2 flex h-7 shrink-0 items-center rounded-full p-0.5">
      <button
        type="button"
        onClick={() => onMove(-1)}
        aria-label={`Previous ${subject}`}
        className={cn(
          focusRing,
          "text-aomi-muted hover:bg-aomi-fill-hover hover:text-aomi-fg flex size-6 items-center justify-center rounded-full transition-colors",
        )}
      >
        <CaretLeftIcon className="size-3" />
      </button>
      <span className="text-aomi-muted type-label min-w-[66px] text-center tabular-nums">
        {label || `${current + 1} of ${total}`}
      </span>
      <button
        type="button"
        onClick={() => onMove(1)}
        aria-label={`Next ${subject}`}
        className={cn(
          focusRing,
          "text-aomi-muted hover:bg-aomi-fill-hover hover:text-aomi-fg flex size-6 items-center justify-center rounded-full transition-colors",
        )}
      >
        <CaretRightIcon className="size-3" />
      </button>
    </div>
  );
}

export function ImpactPanel({
  request,
  balanceChanges,
  approvals: allowed,
  positions = [],
  rules,
  details,
  chips,
  message,
  action,
  supportedChains,
  failed,
}: {
  request: ActionRequest;
  balanceChanges: Simulation["balanceChanges"];
  approvals: Simulation["approvals"];
  /** Positions the request changes. */
  positions?: readonly AomiPositionChange[];
  /** With a loan it pays back at once, what they say it comes to is first. */
  rules?: AomiCommitRules;
  /** The commit card's decoded details, which name approved spenders and a
   * plain send's recipient. */
  details?: Display["details"];
  /** The commit card's pills, which carry each reviewed asset's mark. */
  chips?: Display["chips"];
  /** A message commit's decoded rows, in place of simulated changes. */
  message?: MessageReview;
  /** A verified action on a service, in place of the message's rows. */
  action?: MessageActionReview;
  supportedChains?: readonly SupportedChain[];
  failed: boolean;
}) {
  const [page, setPage] = useState(0);
  const [everyStep, setEveryStep] = useState(false);
  const size = PAGE_SIZE;
  const approvals = allowed.filter(
    (approval) => !spentInBatch(approval, balanceChanges, request),
  );
  // A position's receipt token moving is the position: its own row, with the
  // token's mark and the app's in its corner, already shows it.
  const moved = new Set(balanceChanges.map(({ asset }) => asset));
  const shownBy = balanceChanges.map((change) => positionOf(change, positions));
  const alone = positions.filter(
    (position) =>
      !shownBy.includes(position) &&
      !position.tokens?.some((token) => moved.has(token)),
  );
  const result = action || message || failed ? [] : loanResult(rules);
  // A loan goes in and out again: what is left is what the trade comes to.
  const net = result.length ? netChanges(balanceChanges) : undefined;
  // The rules say who gets a send, and a debt the simulation didn't show.
  const owed = net?.some(({ debt }) => debt);
  const said = result.filter(
    ({ address, deed }) => !net || address || (deed === "borrow" && !owed),
  );
  const brief = result.length > 0 && !everyStep;
  const entries: Array<
    | { type: "balance"; value: BalanceChange }
    | { type: "position"; value: AomiPositionChange }
    | { type: "approval"; value: ApprovalChange }
    | { type: "message"; value: MessageReviewRow }
    | {
        type: "effect";
        value: MessageActionEffect;
        location: AomiServiceLocation;
      }
  > = action
    ? action.effects.map((value) => ({
        type: "effect" as const,
        value,
        location: action.location,
      }))
    : message
      ? message.rows.map((value) => ({ type: "message" as const, value }))
      : [
          ...balanceChanges.map((value) => ({
            type: "balance" as const,
            value,
          })),
          ...alone.map((value) => ({ type: "position" as const, value })),
          ...approvals.map((value) => ({ type: "approval" as const, value })),
        ];
  // Only reorder a paged summary. Preserve relative order within each
  // group and never change the request, its payload or signing order.
  const permission = (row: (typeof entries)[number]) =>
    row.type === "approval" ||
    (row.type === "message" && row.value.kind === "allowance");
  if (entries.length > size)
    entries.sort((a, b) => Number(permission(b)) - Number(permission(a)));
  const pages = Math.max(1, Math.ceil(entries.length / size));
  const safePage = Math.min(page, pages - 1);
  const shown = entries.slice(safePage * size, safePage * size + size);
  const elsewhere =
    entries.filter(permission).length - shown.filter(permission).length;
  const heading = action
    ? actionHeading(action)
    : message
      ? messageHeading(message)
      : balanceChanges.length && approvals.length
        ? "Wallet changes"
        : balanceChanges.length
          ? "Balance changes"
          : approvals.length
            ? "Permission changes"
            : "Wallet changes";
  // The review already says it would fail; there is nothing to list.
  if (failed && !entries.length) return null;
  const recipient = action
    ? undefined
    : details?.find(({ label }) => label === "Recipient")?.chip;
  const toggle = result.length ? (
    <button
      type="button"
      onClick={() => {
        setEveryStep(brief);
        setPage(0);
      }}
      className={cn(
        focusRing,
        "type-meta text-aomi-muted hover:text-aomi-fg shrink-0 rounded-sm transition-colors",
      )}
    >
      {brief ? "Every step" : "Result"}
    </button>
  ) : null;
  const appName = useAppName();
  const apps = [
    ...(rules?.access ?? []).map(({ app }) => appName(app)),
    ...(rules?.loans ?? []).map(({ from }) => from),
  ];
  // What may still be spent after it. A fixed amount is one line for all of
  // them; no limit, or one nobody could read, always has its own.
  const last = brief ? lasting(approvals) : [];
  const fixed = (approval: ApprovalChange) => {
    const { limit, warning } = approvalValue(approval);
    return approval.kind === "allowance" && !!limit && !warning;
  };
  const grouped = last.filter(fixed).length > 1;
  const limited = grouped ? last.filter(fixed) : [];
  const open = grouped ? last.filter((approval) => !fixed(approval)) : last;
  const move = (direction: -1 | 1) =>
    setPage((current) => (current + direction + pages) % pages);

  if (brief)
    return (
      <section aria-label="Simulated wallet impact" className="min-w-0">
        <div className="mb-1 flex items-center gap-2">
          <p className="type-meta text-aomi-muted flex-1 font-medium">
            Wallet changes
          </p>
          {toggle}
        </div>
        {recipient ? (
          <p
            className="type-meta text-aomi-muted mb-1 truncate"
            title={addressOf(recipient)}
          >
            {`To ${chipName(recipient)}`}
          </p>
        ) : null}
        {net?.map((change) => (
          <AssetChange
            key={`${change.asset}-${change.tokenId}-${change.chainId}`}
            change={change}
            request={request}
            supportedChains={supportedChains}
            position={positionOf(change, positions)}
          />
        ))}
        {net
          ? alone.map((value, index) => (
              <PositionEffect key={`${value.id}-${index}`} change={value} />
            ))
          : null}
        {said.map((value, index) => (
          <ResultLine
            key={`${value.chain}:${value.token}:${index}`}
            move={value}
            icon={
              balanceChanges.find(
                ({ symbol, icon }) => icon && symbol === value.symbol,
              )?.icon
            }
          />
        ))}
        {open.map((approval, index) => (
          <ApprovalEffect
            key={`${approval.asset}-${approval.spender}-${index}`}
            approval={approval}
            request={request}
            spender={spenderChip(details, approval)}
            apps={apps}
          />
        ))}
        {limited.length ? (
          <ExactPermissions
            spenders={limited.map(
              (approval) =>
                spenderName(spenderChip(details, approval), apps) ??
                shortAddress(approval.spender),
            )}
            onOpen={() => setEveryStep(true)}
          />
        ) : null}
      </section>
    );

  return (
    <section
      aria-label={message ? "Message impact" : "Simulated wallet impact"}
      data-change-count={action?.effects.length ?? balanceChanges.length}
      data-approval-count={approvals.length}
      className="flex min-w-0 flex-col"
    >
      <div className="mb-1 flex items-center gap-2">
        <p className="type-meta text-aomi-muted flex-1 font-medium">
          {heading}
          {!message &&
            request.type === "execute_evm" &&
            approvals.length > 1 &&
            approvals.every((a) => a.standard !== "spl_token") &&
            " · in order"}
          {elsewhere > 0 &&
            ` · ${elsewhere} permission${elsewhere === 1 ? "" : "s"} on other pages`}
        </p>
        {toggle}
        {pages > 1 ? (
          <ReviewPager
            current={safePage}
            total={pages}
            label={pageRangeLabel(
              safePage * size,
              shown.length,
              entries.length,
            )}
            onMove={move}
            subject="wallet impact page"
          />
        ) : null}
      </div>
      {recipient &&
      !balanceChanges.some(
        (change) => change.direction === "out" && !change.debt,
      ) ? (
        <p
          className="type-meta text-aomi-muted mb-1 truncate"
          title={addressOf(recipient)}
        >
          {`To ${chipName(recipient)}`}
        </p>
      ) : null}
      <div
        key={safePage}
        data-impact-rows={entries.length}
        // Changes that will not happen lose their gain and loss colors but stay
        // readable: they are the reason to stop.
        className={cn(failed && "grayscale")}
      >
        {shown.map((entry, index) =>
          entry.type === "balance" ? (
            <AssetChange
              key={`${entry.value.asset}-${entry.value.tokenId ?? "fungible"}-${entry.value.direction}-${index}`}
              change={entry.value}
              request={request}
              supportedChains={supportedChains}
              position={positionOf(entry.value, positions)}
              recipient={
                entry.value.direction === "out" && !entry.value.debt
                  ? recipient
                  : undefined
              }
            />
          ) : entry.type === "position" ? (
            <PositionEffect
              key={`${entry.value.id}-${entry.value.asset}-${index}`}
              change={entry.value}
            />
          ) : entry.type === "approval" ? (
            <ApprovalEffect
              key={`${entry.value.asset}-${entry.value.kind}-${entry.value.tokenId ?? "all"}-${index}`}
              approval={entry.value}
              request={request}
              spender={spenderChip(details, entry.value)}
              apps={apps}
            />
          ) : entry.type === "effect" ? (
            <ActionEffect
              key={`${entry.value.kind}-${safePage}-${index}`}
              effect={entry.value}
              icon={
                serviceAssetChip(
                  chips,
                  entry.location,
                  entry.value.asset,
                  entry.value.symbol,
                )?.icon
              }
              location={entry.location}
            />
          ) : (
            <MessageEffect
              key={`${entry.value.kind}-${safePage}-${index}`}
              row={entry.value}
              tokens={message?.tokens}
              reviewKind={message?.kind}
            />
          ),
        )}
        {action?.terms ? (
          <p
            className={cn(
              "type-meta py-1 wrap-anywhere",
              shown.length ? "text-aomi-muted" : "text-aomi-fg",
            )}
          >
            {action.terms}
          </p>
        ) : shown.length === 0 ? (
          <div className="flex items-start gap-3 py-2">
            <span className="border-aomi-border bg-aomi-raised text-aomi-muted flex size-6 shrink-0 items-center justify-center rounded-full border">
              <InfoIcon className="size-3.5" />
            </span>
            <div className="min-w-0">
              <p className="type-meta font-medium">
                {request.type === "sign"
                  ? "Signature only"
                  : "Wallet changes unavailable"}
              </p>
              {message || request.type === "sign" ? (
                <p className="type-meta text-aomi-muted">
                  {message
                    ? "Review the message below."
                    : "Review the full signing request below."}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** One thing the trade comes to, in the server's words. An address that gets
 * the money always shows. */
function ResultLine({ move, icon }: { move: AomiRuleMove; icon?: string }) {
  return (
    <div data-testid="result-line" className={rowClass}>
      <AssetMark icon={icon} symbol={move.symbol} />
      <div className="min-w-0">
        <p className="type-control font-medium wrap-anywhere">{move.text}</p>
        {/* Without a name the words have it already. */}
        {move.address && move.name ? (
          <p
            className="type-meta text-aomi-muted truncate"
            title={move.address}
          >
            {shortAddress(move.address)}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Permissions that each stop at an amount, as one line; the steps have them. */
function ExactPermissions({
  spenders,
  onOpen,
}: {
  spenders: readonly string[];
  onOpen: () => void;
}) {
  const names = [...new Set(spenders)];
  return (
    <button
      type="button"
      data-testid="exact-permissions"
      onClick={onOpen}
      className={cn(focusRing, rowClass, "w-full rounded-sm text-left")}
    >
      <span className="text-aomi-muted flex size-6 shrink-0 items-center justify-center">
        <KeyIcon aria-hidden className="size-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="type-control block font-medium">
          {spenders.length} permissions
        </span>
        <span
          className="type-meta text-aomi-muted block truncate"
          title={names.join(", ")}
        >
          {names.join(", ")}
        </span>
      </span>
      <span className="type-meta text-aomi-muted shrink-0">Exact amounts</span>
    </button>
  );
}

/** The permissions still there after the last step. */
function lasting(approvals: readonly ApprovalChange[]) {
  const last = new Map<string, ApprovalChange>();
  for (const approval of approvals)
    last.set(
      JSON.stringify([
        approval.account,
        approval.chainId,
        approval.cluster,
        approval.kind,
        approval.tokenId,
        addressKey(approval.asset),
        addressKey(approval.spender),
      ]),
      approval,
    );
  return [...last.values()].filter(
    (approval) => !approvalValue(approval).revoked,
  );
}

/** An allowance the batch itself uses up: a later step calls the spender, and
 * at least the whole of it leaves the wallet there. Nothing is left to allow. */
function spentInBatch(
  { kind, amount, unlimited, step, asset, spender }: ApprovalChange,
  changes: readonly BalanceChange[],
  request: ActionRequest,
): boolean {
  if (
    kind !== "allowance" ||
    unlimited ||
    !step ||
    !/^[1-9]\d*$/.test(amount ?? "")
  )
    return false;
  if (request.type !== "execute_evm") return false;
  let spent = BigInt(0);
  for (const change of changes)
    if (
      change.direction === "out" &&
      change.step &&
      change.step > step &&
      sameAccount(change.asset, asset) &&
      sameAccount(request.transactions[change.step - 1]?.to ?? "", spender) &&
      /^\d+$/.test(change.amount)
    )
      spent += BigInt(change.amount);
  return spent >= BigInt(amount!);
}

/** A position no token of the wallet stands for: `USDC / Aave · USDC supplied`. */
function PositionEffect({ change }: { change: AomiPositionChange }) {
  const network = useUnsaid(tokenChainLabel(change.chain));
  const delta = positionDelta(change);
  return (
    <ChangeRow
      testId="position-effect"
      mark={<AssetMark symbol={change.symbol ?? undefined} />}
      title={change.symbol ?? change.label}
      line={change.side === "debt" ? `Debt · ${change.label}` : change.label}
      network={network}
      tone="neutral"
    >
      {!delta
        ? "Changes"
        : delta.startsWith("-")
          ? `−${delta.slice(1)}`
          : `+${delta}`}
    </ChangeRow>
  );
}

function AssetChange({
  change: effect,
  request,
  supportedChains,
  position,
  recipient,
}: {
  change: BalanceChange;
  request: ActionRequest;
  supportedChains?: readonly SupportedChain[];
  /** The position this token stands for. */
  position?: AomiPositionChange;
  /** Who an outgoing change pays, from the card's `Recipient` detail. */
  recipient?: DisplayChip;
}) {
  const appName = useAppName();
  // The host normally supplies a magnitude and a direction. A signed
  // amount must agree with the direction. Never render a double sign.
  const raw = typeof effect.amount === "string" ? effect.amount : "";
  const signed = raw.startsWith("-")
    ? "out"
    : raw.startsWith("+")
      ? "in"
      : null;
  const change: BalanceChange = {
    ...effect,
    amount: signed ? raw.slice(1) : raw,
    direction: effect.direction ?? signed,
  };
  const network = useUnsaid(balanceChangeNetwork(change, request));
  const incoming = change.direction === "in";
  const outgoing = change.direction === "out";
  const chainId = change.chainId ?? firstEvmChainId(request);
  const nativeSymbol =
    request.type === "execute_svm"
      ? "SOL"
      : chainId
        ? (supportedChains?.find((chain) => chain.id === chainId)
            ?.nativeCurrency?.symbol ?? evmGasToken(chainId))
        : undefined;
  // The host names a token it does not vouch for by the symbol and decimals
  // it reads on chain; without them the address stands in.
  const ticker =
    change.symbol?.trim() ||
    (change.asset === "native" ? nativeSymbol : undefined);
  const symbol = ticker ?? assetFallback(change.asset);
  const decimals =
    change.decimals ??
    (change.asset === "native"
      ? request.type === "execute_svm"
        ? 9
        : 18
      : undefined);
  const mark = (
    <AssetMark
      standard={change.standard}
      icon={change.icon}
      badge={change.badge}
      symbol={ticker}
    />
  );
  if (
    (signed && change.direction !== signed) ||
    !validQuantity(change.amount, decimals)
  )
    return (
      <ChangeRow
        testId="asset-effect"
        mark={mark}
        title={symbol}
        line="Wallet change"
        tone="neutral"
      >
        Amount unavailable
      </ChangeRow>
    );
  const presentation = assetChangePresentation(change, symbol, decimals);
  const unscaled = decimals == null && /^\d+$/.test(change.amount);
  const amount = shownAssetAmount(change, decimals);
  const sign = incoming ? "+" : outgoing ? "−" : "";
  const amountLabel = change.uiMultiplier
    ? `${sign}${amount.shown} ${symbol}`
    : presentation.value;
  const assetName =
    change.asset !== "native" &&
    !change.tokenId &&
    change.name?.trim() &&
    change.name.trim().toLocaleLowerCase() !== symbol.toLocaleLowerCase()
      ? change.name.trim()
      : undefined;
  const source =
    position?.app ??
    (change.badge?.startsWith("package:")
      ? change.badge.slice("package:".length)
      : undefined);
  const underlying = recipient
    ? undefined
    : (position?.symbol ??
      (change.debt ? undefined : underlyingTicker(change)));
  // One short thing: who gets it, how a debt moved, where a deposit sits, or
  // the token's own name.
  const place = recipient
    ? `To ${chipName(recipient)}`
    : change.debt
      ? source
        ? `${incoming ? "Debt" : presentation.verb} in ${appName(source)}`
        : presentation.verb
      : source
        ? `In ${appName(source)}`
        : assetName;

  const tone = incoming ? "in" : outgoing ? "out" : "neutral";
  if (
    !change.tokenId &&
    change.standard !== "erc721" &&
    change.standard !== "erc1155"
  )
    return (
      <ChangeRow
        testId="asset-effect"
        mark={mark}
        title={underlying ?? (change.debt && assetName ? assetName : symbol)}
        line={place || presentation.verb}
        network={network}
        lineTitle={
          recipient
            ? addressOf(recipient)
            : [change.debt || underlying ? symbol : assetName, change.asset]
                .filter(Boolean)
                .join(" · ")
        }
        tone={change.debt ? "neutral" : tone}
        valueLabel={
          unscaled
            ? `${change.amount} raw units; token decimals unavailable`
            : amountLabel
        }
      >
        {unscaled ? (
          <span className="text-aomi-muted font-normal">
            Amount unavailable
          </span>
        ) : (
          <span>
            <ExactAmount
              shown={`${sign}${amount.shown}`}
              exact={amount.raw && `${sign}${amount.raw}`}
              className="max-w-full text-right wrap-anywhere whitespace-normal"
            />
            <span className="sr-only"> {symbol}</span>
          </span>
        )}
      </ChangeRow>
    );

  return (
    <div data-testid="asset-effect" className={rowClass}>
      {mark}
      <div className="min-w-0 flex-1">
        <p className="type-eyebrow text-aomi-muted">
          {presentation.verb}
          {place || network ? (
            <span className="ml-1 tracking-normal normal-case">
              · {[place, network].filter(Boolean).join(" · ")}
            </span>
          ) : null}
        </p>
        <p
          className={cn(
            "type-control type-figure truncate font-medium",
            TONE[tone],
          )}
        >
          {presentation.value}
        </p>
        {presentation.detail ? (
          <p className="type-meta text-aomi-muted truncate">
            {presentation.detail}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** Debt keeps its signed change in neutral ink. An increase is not income. */
const TONE = {
  in: "text-aomi-success",
  out: "text-aomi-danger",
  neutral: "text-aomi-fg",
  warning: "text-aomi-warning-ink",
} as const;

/** Every icon stands on the heading's left edge and every name starts at the
 * same place, down through the wallet and the checks under them. */
const rowClass = "flex min-h-13 min-w-0 items-center gap-3 py-1.5";

/** The ticker a package's receipt token stands for, as its own symbol spells
 * it ("USDC" in Aave's "aArbUSDCn"): the token whose mark it carries, with
 * the package's in the corner. The hover keeps the exact ticker. */
function underlyingTicker({ symbol, icon, badge }: BalanceChange) {
  if (!symbol || !icon?.startsWith("token:") || !badge?.startsWith("package:"))
    return;
  const id = icon.slice("token:".length);
  const at = symbol.toLowerCase().indexOf(id.toLowerCase());
  return at < 0 ? undefined : symbol.slice(at, at + id.length);
}

/** One Wallet changes row: the asset's mark, its title over one muted line
 * (the title and what the line says ellipsize; a network the heading has not
 * named never does), and its value at the end in `tone`'s colour, always
 * whole. Balance changes, permissions and rule changes share it. */
export function ChangeRow({
  testId,
  mark,
  title,
  line,
  network,
  lineTitle,
  tone,
  valueLabel,
  children,
}: {
  testId: string;
  mark: ReactNode;
  title: string;
  line: string;
  network?: string;
  lineTitle?: string;
  tone: keyof typeof TONE;
  valueLabel?: string;
  children: ReactNode;
}) {
  return (
    <div data-testid={testId} className={rowClass}>
      {mark}
      <div className="min-w-0 flex-1">
        <p className="type-control truncate font-medium" title={title}>
          {title}
        </p>
        <p
          className={cn(
            "type-meta flex min-w-0",
            tone === "warning" ? TONE.warning : "text-aomi-muted",
          )}
          title={lineTitle ?? line}
        >
          <span className="truncate">{line}</span>
          {network ? (
            <span className="shrink-0 whitespace-pre">{` · ${network}`}</span>
          ) : null}
        </p>
      </div>
      <p
        className={cn(
          // What leaves and arrives is the largest thing on the card.
          "type-section-page max-w-[60%] min-w-0 text-right font-medium wrap-anywhere tabular-nums",
          TONE[tone],
        )}
        aria-label={valueLabel}
      >
        {children}
      </p>
    </div>
  );
}

/**
 * The asset's mark, in neutral ink whichever way it moves (the amount carries
 * the direction's colour): the token's mark framed as a Library row frames a
 * package's (the host's logo when it vouches for the token, with where a
 * derivative comes from in its corner; else the generic disc with its
 * symbol), or a diamond for an NFT. A permission puts its glyph (`Corner`)
 * in the corner.
 */
function AssetMark({
  standard,
  icon,
  badge,
  symbol,
  Corner,
}: {
  standard?: BalanceChange["standard"];
  icon?: string;
  badge?: string;
  symbol?: string;
  Corner?: typeof KeyIcon;
}) {
  if (standard === "erc721" || standard === "erc1155")
    return (
      <span
        aria-hidden="true"
        data-asset-icon="nft"
        className="border-aomi-border-soft bg-aomi-raised text-aomi-fg flex size-6 shrink-0 items-center justify-center rounded-full border"
      >
        <DiamondIcon className="size-3.5" />
      </span>
    );
  const Mark = traceIcon(icon ?? "token:generic", undefined, { badge, symbol });
  return (
    <span
      aria-hidden="true"
      data-asset-icon={icon ? "token" : "default"}
      data-token-icon={icon}
      className="text-aomi-fg relative flex size-6 shrink-0 items-center justify-center"
    >
      <Mark className="size-6" />
      {Corner ? (
        <span
          data-mark-corner
          className="bg-aomi-raised ring-aomi-raised absolute -right-1 -bottom-1 flex size-3.5 items-center justify-center rounded-full ring-1"
        >
          <Corner className="size-2.5" />
        </span>
      ) : null}
    </span>
  );
}

/** A card party's name: a package contract's own name ("LI.FI Diamond"),
 * else the chip's label. */
const chipName = (chip: DisplayChip) =>
  (chip.kind === "contract" && chip.name) || chip.label;

const addressOf = (chip: DisplayChip) =>
  "address" in chip ? chip.address : undefined;

/** The spender as the card's details name it. Only a matching contract on
 * this network can: a token's self-reported ticker and an address on another
 * chain cannot identify it, nor can two different names. */
function spenderChip(
  details: Display["details"],
  { chainId, cluster, spender, standard }: ApprovalChange,
): DisplayChip | undefined {
  const chain =
    standard === "spl_token"
      ? chainId == null && normalizeSolanaCluster(cluster)
      : !cluster && chainId && `eip155:${chainId}`;
  if (!chain) return;
  const found = (details ?? []).flatMap(({ label, chip }) =>
    label === "Spender" &&
    chip?.kind === "contract" &&
    (normalizeSolanaCluster(chip.chain) ?? chip.chain) === chain &&
    addressKey(chip.address) === addressKey(spender)
      ? [chip]
      : [],
  );
  return new Set(found.map(chipName)).size === 1 ? found[0] : undefined;
}

/** The position a token stands for. A debt token isn't among a position's own,
 * so it is the debt that moved by as much. */
const positionOf = (
  { asset, amount, debt }: BalanceChange,
  positions: readonly AomiPositionChange[],
) =>
  positions.find(({ tokens, side, before, after }) => {
    if (!debt) return tokens?.includes(asset);
    if (side !== "debt" || ![amount, before, after].every(isBaseUnits))
      return false;
    const moved = BigInt(after) - BigInt(before);
    return BigInt(amount) === (moved < BigInt(0) ? -moved : moved);
  });
const isBaseUnits = (value: unknown) => /^\d+$/.test(String(value));

/** An app's name by its id, as the Library has it. */
const useAppName = () => {
  const { packages } = useTraceAttribution();
  return (app: string) =>
    packages?.find(({ id }) => id === app || id.endsWith(`/${app}`))?.label ??
    packageName(app);
};

/** A contract by the app of this trade it belongs to, "Uniswap" for its
 * router, as the row has no room for both. Its tooltip has the whole name. */
const spenderName = (
  spender: DisplayChip | undefined,
  apps: readonly string[],
): string | undefined =>
  apps.find((app) => spender?.label.startsWith(`${app} `)) ?? spender?.label;

/** The network's name, unless the request's transactions have said it. */
const useUnsaid = (network: string | undefined) =>
  useContext(SaidNetwork) === network ? undefined : network;

/** A spending limit cut like every other amount; the exact one is behind it. */
function shownLimit({ kind, amount, decimals }: ApprovalChange, limit: string) {
  if (kind !== "allowance" || decimals == null || !amount) return limit;
  if (!/^\d/.test(limit)) return limit;
  return shownAmount(formatAssetAmount(amount, decimals));
}

/** A permission, as a Wallet changes row: the token, what its spender can do,
 * and the limit in neutral ink (nothing moves yet), or amber for broad
 * authority and for a limit nobody could read. */
function ApprovalEffect({
  approval,
  request,
  spender,
  apps,
}: {
  approval: ApprovalChange;
  request: ActionRequest;
  spender?: DisplayChip;
  apps: readonly string[];
}) {
  const symbol =
    approval.symbol?.trim() ||
    approval.name?.trim() ||
    assetFallback(approval.asset);
  const chains =
    request.type === "execute_evm"
      ? new Set(request.transactions.map((tx) => tx.chain_id))
      : undefined;
  const chainId =
    approval.chainId ??
    (chains?.size === 1 ? firstEvmChainId(request) : undefined);
  const network = useUnsaid(
    (approval.standard === "spl_token"
      ? approval.cluster && approval.chainId == null
        ? solanaNetworkName(approval.cluster)
        : undefined
      : chainId && !approval.cluster
        ? tokenChainLabel(`eip155:${chainId}`)
        : undefined) ?? "Network unknown",
  );
  const value = approvalValue(approval);
  const { limit, revoked, warning } = value;
  const cleared = revoked && approval.kind === "token";
  const address = approval.spender.trim();

  return (
    <ChangeRow
      testId="approval-effect"
      mark={
        <AssetMark
          icon={approval.icon}
          symbol={approval.symbol ?? undefined}
          Corner={revoked ? ProhibitIcon : KeyIcon}
        />
      }
      title={
        approval.kind === "token" && /^\d+$/.test(approval.tokenId ?? "")
          ? `${symbol} #${approval.tokenId}`
          : symbol
      }
      line={approvalScope(
        approval,
        value,
        spenderName(spender, apps) ??
          (address ? shortAddress(address) : undefined),
      )}
      network={network}
      lineTitle={
        cleared
          ? undefined
          : [spender && chipName(spender), approval.spender]
              .filter(Boolean)
              .join(" · ")
      }
      tone={warning ? "warning" : "neutral"}
    >
      {limit ? (
        <ExactAmount
          shown={shownLimit(approval, limit)}
          exact={limit}
          // A permission is not money that moves, so it is smaller than one.
          className="type-control whitespace-nowrap"
        />
      ) : (
        <span role="alert" className="text-aomi-warning-ink">
          {approval.kind === "allowance"
            ? "Limit unknown"
            : "Permission unknown"}
        </span>
      )}
    </ChangeRow>
  );
}

function messageHeading({ rows }: MessageReview): string {
  const moves = rows.some(
    (row) => row.kind === "sell" || row.kind === "receive",
  );
  const allows = rows.some((row) => row.kind === "allowance");
  return moves && allows
    ? "Wallet changes"
    : moves
      ? "Balance changes"
      : allows
        ? "Permission changes"
        : "Message";
}

/** The backend's name for a row's token (keys are EIP-55). */
function tokenOf(tokens: MessageReview["tokens"], token: string) {
  return Object.entries(tokens ?? {}).find(
    ([address]) => address.toLowerCase() === token.toLowerCase(),
  )?.[1];
}

/** A signed bound is an integer in base units. Only its token label may fold. */
function messageAmount(
  tokens: MessageReview["tokens"],
  row: Extract<MessageReviewRow, { token: string }>,
) {
  const { token, amount } = row;
  const known = tokenOf(tokens, token);
  const permission = row.kind === "allowance";
  const unlimited = permission && row.unlimited;
  if (
    !validQuantity(amount, known?.decimals) ||
    amount.includes(".") ||
    (unlimited && !/[1-9]/.test(amount))
  )
    return (
      <span role="alert" className="text-aomi-warning-ink">
        {permission ? "Limit unknown" : "Amount unavailable"}
      </span>
    );
  const prefix = permission ? "≤ " : row.kind === "receive" ? "+" : "−";
  if (!unlimited && known?.decimals == null)
    return `${prefix}${groupedExact(amount)} raw units · ${assetFallback(token)}`;
  return (
    <>
      {unlimited
        ? "No limit on"
        : prefix +
          groupedExact(formatAssetAmount(amount, known?.decimals))}{" "}
      <span className="inline-block max-w-full truncate align-bottom">
        {known?.symbol?.trim() || assetFallback(token)}
      </span>
    </>
  );
}

/** When a permission's signature lapses. EIP-2612 bounds the signature, not
 * the allowance; Permit2 bounds the allowance itself. */
function allowanceTime(
  kind: MessageReview["kind"] | undefined,
  seconds?: number,
): string {
  const valid = seconds != null && Number.isInteger(seconds) && seconds >= 0;
  // Past what a date can hold.
  const never = valid && seconds > 8_640_000_000_000;
  if (kind === "permit")
    return `${
      !valid
        ? "signature deadline unknown"
        : never
          ? "no signature deadline"
          : `signature valid until ${formatDateTime(seconds)}`
    } · no allowance expiry stated`;
  if (kind !== "permit2" || !valid || seconds >= 2 ** 48)
    return "expiry unknown";
  if (seconds === 0) return "expires in the approval block";
  return never ? "no expiry" : `until ${formatDateTime(seconds)}`;
}

function actionHeading({ action, effects }: MessageActionReview) {
  if (effects.some((effect) => effect.estimated)) return "Estimated changes";
  if (effects.length) return "Account changes";
  return action === "authorize" || action === "revoke"
    ? "Permission changes"
    : "Request details";
}

/** Exposure and reserved funds are neutral. Only a balance delta is a credit
 * or debit. */
function ActionEffect({
  location,
  effect,
  icon,
}: {
  icon?: string;
  location: AomiServiceLocation;
  effect: MessageActionEffect;
}) {
  const { amount, symbol, label, estimated } = effect;
  const exact = amount.replace(/^[+-]/, "");
  // Margin is set aside, not received.
  const sign = !/[1-9]/.test(exact)
    ? ""
    : amount.startsWith("-")
      ? "−"
      : effect.kind === "margin"
        ? ""
        : "+";
  return (
    <ChangeRow
      testId="action-effect"
      mark={
        <ServiceMark
          location={location}
          icon={icon}
          symbol={symbol}
          className="size-6"
        />
      }
      title={symbol}
      line={label}
      lineTitle={label}
      tone={
        effect.kind !== "balance" || !sign
          ? "neutral"
          : sign === "+"
            ? "in"
            : "out"
      }
      valueLabel={`${estimated ? "Estimated " : ""}${label} ${sign}${exact} ${symbol}`}
    >
      <ExactAmount
        sign={sign}
        shown={exact.length > 12 ? shownAmount(exact) : groupedExact(exact)}
        exact={exact}
      />
    </ChangeRow>
  );
}

/** One row of what a message signature allows, in the trade rows' layout. */
function MessageEffect({
  row,
  tokens,
  reviewKind,
}: {
  reviewKind?: MessageReview["kind"];
  row: MessageReviewRow;
  tokens: MessageReview["tokens"];
}) {
  // Only a verified action may show effects.
  if (row.kind === "action") return null;
  if (row.kind === "sell" || row.kind === "receive") {
    const incoming = row.kind === "receive";
    return (
      <div
        data-testid="message-effect"
        data-kind={row.kind}
        className={rowClass}
      >
        <AssetMark symbol={tokenOf(tokens, row.token)?.symbol} />
        <div className="min-w-0 flex-1">
          <p className="type-meta text-aomi-muted">
            {incoming
              ? row.minimum
                ? "You receive at least"
                : "You receive"
              : "You sell"}
          </p>
        </div>
        <p
          className={cn(
            "type-section-page max-w-[65%] min-w-0 text-right font-medium wrap-anywhere tabular-nums",
            incoming ? "text-aomi-success" : "text-aomi-danger",
          )}
        >
          {messageAmount(tokens, row)}
        </p>
      </div>
    );
  }
  const [Icon, eyebrow, title, detail, tone] =
    row.kind === "allowance"
      ? [
          KeyIcon,
          "Permission requested",
          messageAmount(tokens, row),
          // A symbol is whatever the token contract says; the address isn't.
          `${shortAddress(row.spender)} may spend token ${shortAddress(row.token)} · ${allowanceTime(reviewKind, row.expires_at)}`,
          row.unlimited ? "warning" : "accent",
        ]
      : row.kind === "sign_in"
        ? [
            SignInIcon,
            "Sign-in",
            `Sign in to ${row.domain}`,
            row.statement,
            "accent",
          ]
        : [
            SignatureIcon,
            Array.from(row.text).length >= 280 ? "Message preview" : "Message",
            row.text,
            undefined,
            "neutral",
          ];
  return (
    <div data-testid="message-effect" data-kind={row.kind} className={rowClass}>
      <span
        aria-hidden="true"
        className={cn(
          "flex size-6 shrink-0 items-center justify-center rounded-full border",
          tone === "warning"
            ? "border-aomi-warning-line bg-aomi-warning-tint text-aomi-warning-ink"
            : tone === "accent"
              ? "border-aomi-accent-outline bg-aomi-accent-subtle text-aomi-accent-strong"
              : "border-aomi-border bg-aomi-raised text-aomi-muted",
        )}
      >
        <Icon className="size-3.5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="type-eyebrow text-aomi-muted">{eyebrow}</p>
        <p
          className={cn(
            "type-control font-medium wrap-anywhere",
            row.kind === "text" && "line-clamp-4",
            tone === "warning" ? "text-aomi-warning-ink" : "text-aomi-fg",
          )}
          title={typeof title === "string" ? title : undefined}
        >
          {title}
        </p>
        {detail ? (
          <p
            className={cn(
              "type-meta text-aomi-muted wrap-anywhere",
              row.kind === "sign_in" && "line-clamp-2",
            )}
            title={detail}
          >
            {detail}
          </p>
        ) : null}
      </div>
    </div>
  );
}
