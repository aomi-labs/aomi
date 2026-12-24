"use client";
import { cn } from "@/lib/cn";
import { createElement, type ReactNode, useState } from "react";
import { ExactAmount } from "@/ui/exact-amount";
import type {
  ActionRequest,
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
  focusRing,
} from "./presentation";
import { normalizeSolanaCluster, shortAddress } from "@aomi-labs/client";
import { getChainIcon } from "@/icons/chain-map";
import { traceIcon } from "@/thread/trace-icons";
import { addressKey, groupedExact, packageName } from "@aomi-labs/client/trace";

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
  approvals,
  details,
  message,
  supportedChains,
  showNetwork,
  failed,
}: {
  request: ActionRequest;
  balanceChanges: Simulation["balanceChanges"];
  approvals: Simulation["approvals"];
  /** The commit card's decoded details, which name approved spenders and a
   * plain send's recipient. */
  details?: Display["details"];
  /** A message commit's decoded rows, in place of simulated changes. */
  message?: MessageReview;
  supportedChains?: readonly SupportedChain[];
  showNetwork: boolean;
  failed: boolean;
}) {
  const [page, setPage] = useState(0);
  const size = PAGE_SIZE;
  const entries: Array<
    | { type: "balance"; value: BalanceChange }
    | { type: "approval"; value: ApprovalChange }
    | { type: "message"; value: MessageReviewRow }
  > = message
    ? message.rows.map((value) => ({ type: "message" as const, value }))
    : [
        ...balanceChanges.map((value) => ({
          type: "balance" as const,
          value,
        })),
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
  const heading = message
    ? messageHeading(message)
    : balanceChanges.length && approvals.length
      ? "Wallet changes"
      : balanceChanges.length
        ? "Balance changes"
        : approvals.length
          ? "Permission changes"
          : "Wallet changes";
  const recipient = details?.find(({ label }) => label === "Recipient")?.chip;
  const move = (direction: -1 | 1) =>
    setPage((current) => (current + direction + pages) % pages);

  return (
    <section
      aria-label={message ? "Message impact" : "Simulated wallet impact"}
      data-change-count={balanceChanges.length}
      data-approval-count={approvals.length}
      className="flex min-w-0 flex-col"
    >
      <div className="mb-2 flex items-center gap-2">
        <p className="type-meta text-aomi-muted flex-1 font-medium">
          {heading}
          {!message &&
            request.type === "execute_evm" &&
            approvals.length > 1 &&
            approvals.every((a) => a.standard !== "spl_token") &&
            " · Permissions in event order"}
          {elsewhere > 0 &&
            ` · ${elsewhere} permission${elsewhere === 1 ? "" : "s"} on other pages`}
        </p>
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
          className="type-meta text-aomi-muted -mt-1 mb-2 truncate"
          title={addressOf(recipient)}
        >
          {`To ${chipName(recipient)}`}
        </p>
      ) : null}
      <div
        key={safePage}
        data-impact-rows={entries.length}
        className={cn(failed && "opacity-50")}
      >
        {shown.map((entry, index) =>
          entry.type === "balance" ? (
            <AssetChange
              key={`${entry.value.asset}-${entry.value.tokenId ?? "fungible"}-${entry.value.direction}-${index}`}
              change={entry.value}
              request={request}
              supportedChains={supportedChains}
              showNetwork={showNetwork}
              recipient={
                entry.value.direction === "out" && !entry.value.debt
                  ? recipient
                  : undefined
              }
            />
          ) : entry.type === "approval" ? (
            <ApprovalEffect
              key={`${entry.value.asset}-${entry.value.kind}-${entry.value.tokenId ?? "all"}-${index}`}
              approval={entry.value}
              request={request}
              supportedChains={supportedChains}
              spender={spenderName(details, entry.value)}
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
        {shown.length === 0 ? (
          <div className="flex items-start gap-3 py-2">
            <span className="border-aomi-border bg-aomi-raised text-aomi-muted flex size-8 shrink-0 items-center justify-center rounded-full border">
              <InfoIcon className="size-3.5" />
            </span>
            <div className="min-w-0">
              <p className="type-meta font-medium">
                {request.type === "sign"
                  ? "Signature only"
                  : failed
                    ? "No wallet changes simulated"
                    : "Wallet changes unavailable"}
              </p>
              {message || request.type === "sign" || failed ? (
                <p className="type-meta text-aomi-muted">
                  {message
                    ? "Review the message below."
                    : request.type === "sign"
                      ? "Review the full signing request below."
                      : "The request reverted before effects were produced."}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}

function AssetChange({
  change: effect,
  request,
  supportedChains,
  showNetwork,
  recipient,
}: {
  change: BalanceChange;
  request: ActionRequest;
  supportedChains?: readonly SupportedChain[];
  showNetwork: boolean;
  /** Who an outgoing change pays, from the card's `Recipient` detail. */
  recipient?: DisplayChip;
}) {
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
  const network = balanceChangeNetwork(change, request, supportedChains);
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
  const underlying =
    change.debt || recipient ? undefined : underlyingTicker(change);
  const protocol = underlying && packageName(change.badge!.slice(8));
  const place = recipient
    ? `To ${chipName(recipient)}`
    : change.debt
      ? presentation.verb
      : protocol
        ? `${incoming ? "Supplied to" : "From"} ${protocol}`
        : ((change.icon ? undefined : assetName) ??
          (outgoing ? "From wallet" : incoming ? "To wallet" : undefined));
  const context = [place, showNetwork ? network : undefined]
    .filter((value): value is string => Boolean(value))
    .join(" · ");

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
        title={change.debt && assetName ? assetName : (underlying ?? symbol)}
        line={place ?? presentation.verb}
        network={
          showNetwork
            ? { name: network, chain: caip2(change.cluster, chainId) }
            : undefined
        }
        lineTitle={
          change.debt || underlying
            ? `${symbol} · ${change.asset}`
            : recipient && addressOf(recipient)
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
    <div
      data-testid="asset-effect"
      className="flex min-w-0 items-center gap-3 py-3"
    >
      {mark}
      <div className="min-w-0 flex-1">
        <p className="type-eyebrow text-aomi-muted">
          {presentation.verb}
          {context ? (
            <span className="ml-1 tracking-normal normal-case">
              · {context}
            </span>
          ) : null}
        </p>
        <p
          className={cn(
            "type-control truncate font-medium tabular-nums",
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
  warning: "text-aomi-warning",
} as const;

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

const UNKNOWN_NETWORK = "Network unknown";

const caip2 = (cluster?: string | null, chainId?: number | null) =>
  cluster
    ? normalizeSolanaCluster(cluster)
    : chainId
      ? `eip155:${chainId}`
      : undefined;

/** A wallet change or permission: the asset over one muted line that ends in
 * the network's logo, its value at the end. Long labels ellipsize; the hover
 * has them in full. */
function ChangeRow({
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
  network?: { name?: string; chain?: string };
  lineTitle?: string;
  tone: keyof typeof TONE;
  valueLabel?: string;
  children: ReactNode;
}) {
  return (
    <div data-testid={testId} className="flex min-w-0 items-center gap-3 py-3">
      {mark}
      <div className="min-w-0 flex-1">
        <p className="type-control truncate font-medium" title={title}>
          {title}
        </p>
        <p
          className="type-meta text-aomi-muted mt-0.5 flex min-w-0 items-center"
          title={lineTitle ?? line}
        >
          <span className="truncate">{line}</span>
          {network?.name ? (
            <NetworkMark {...network} name={network.name} />
          ) : null}
        </p>
      </div>
      <p
        className={cn(
          "type-meta max-w-[60%] min-w-0 text-right font-medium wrap-anywhere tabular-nums",
          TONE[tone],
        )}
        aria-label={valueLabel}
      >
        {children}
      </p>
    </div>
  );
}

/** The network as its logo, named on hover and to assistive tech; one
 * without a logo by its name. */
function NetworkMark({ name, chain }: { name: string; chain?: string }) {
  // Devnet shares Solana's logo, so only mainnet goes by it.
  const logo =
    chain &&
    (chain.startsWith("eip155:")
      ? getChainIcon(+chain.slice(7))
      : chain === "solana:mainnet");
  return (
    <>
      <span className="shrink-0 whitespace-pre"> · </span>
      {logo ? (
        <span title={name} className="flex shrink-0">
          {createElement(traceIcon(`chain:${chain}`), {
            "aria-hidden": true,
            className: "size-3",
          })}
          <span className="sr-only">{name}</span>
        </span>
      ) : (
        <span className="shrink-0">{name}</span>
      )}
    </>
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
        className="border-aomi-border-soft bg-aomi-raised text-aomi-fg flex size-8 shrink-0 items-center justify-center rounded-full border"
      >
        <DiamondIcon className="size-4" />
      </span>
    );
  const Mark = traceIcon(icon ?? "token:generic", undefined, { badge, symbol });
  return (
    <span
      aria-hidden="true"
      data-asset-icon={icon ? "token" : "default"}
      data-token-icon={icon}
      className="text-aomi-fg relative flex size-8 shrink-0 items-center justify-center"
    >
      <Mark className="size-6" />
      {Corner ? (
        <span
          data-mark-corner
          className="bg-aomi-raised ring-aomi-raised absolute -right-0.5 -bottom-0.5 flex size-3.5 items-center justify-center rounded-full ring-1"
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

/** Only a matching contract on this network can name the spender. A token's
 * self-reported ticker and an address on another chain cannot identify it. */
function spenderName(details: Display["details"], approval: ApprovalChange) {
  const { chainId, cluster, spender } = approval;
  const chain =
    approval.standard === "spl_token"
      ? chainId == null && normalizeSolanaCluster(cluster)
      : !cluster && chainId && `eip155:${chainId}`;
  if (!chain) return;
  const names = new Set<string>();
  for (const { label, chip } of details ?? []) {
    if (
      label === "Spender" &&
      chip?.kind === "contract" &&
      (normalizeSolanaCluster(chip.chain) ?? chip.chain) === chain &&
      addressKey(chip.address) === addressKey(spender)
    )
      names.add(chipName(chip));
  }
  return names.size === 1 ? [...names][0] : undefined;
}

/** A permission, as a Wallet changes row: the token, "<spender> can spend"
 * and the network, with a warning for broad authority. */
function ApprovalEffect({
  approval,
  request,
  supportedChains,
  spender,
}: {
  approval: ApprovalChange;
  request: ActionRequest;
  supportedChains?: readonly SupportedChain[];
  spender?: string;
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
  const network =
    approval.standard === "spl_token"
      ? approval.cluster && approval.chainId == null
        ? solanaNetworkName(approval.cluster)
        : UNKNOWN_NETWORK
      : chainId && !approval.cluster
        ? (supportedChains?.find((chain) => chain.id === chainId)?.name ??
          `Chain ${chainId}`)
        : UNKNOWN_NETWORK;
  const { limit, revoked, warning } = approvalValue(approval);
  const nftCleared = revoked && approval.kind === "token";
  const who = approval.spender.trim()
    ? (spender ?? shortAddress(approval.spender))
    : undefined;
  const line =
    approval.kind === "allowance" && who && !revoked
      ? `${who} can spend`
      : [
          approvalScope(approval),
          nftCleared ? undefined : who ? `to ${who}` : "Unknown spender",
        ]
          .filter(Boolean)
          .join(" · ");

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
      line={line}
      network={{
        name: network,
        chain:
          network === UNKNOWN_NETWORK
            ? undefined
            : caip2(approval.cluster, chainId),
      }}
      lineTitle={nftCleared ? undefined : approval.spender}
      tone={warning ? "warning" : "neutral"}
    >
      {limit ?? (
        <span role="alert" className="text-aomi-warning">
          {approval.kind === "allowance"
            ? "Spending limit unknown"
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
      <span role="alert" className="text-aomi-warning">
        {permission ? "Spending limit unknown" : "Amount unavailable"}
      </span>
    );
  const prefix = permission ? "≤ " : row.kind === "receive" ? "+" : "−";
  if (!unlimited && known?.decimals == null)
    return `${prefix}${groupedExact(amount)} raw units · ${assetFallback(token)}`;
  return (
    <>
      {unlimited
        ? "Unlimited"
        : prefix +
          groupedExact(formatAssetAmount(amount, known?.decimals))}{" "}
      <span className="inline-block max-w-full truncate align-bottom">
        {known?.symbol?.trim() || assetFallback(token)}
      </span>
    </>
  );
}

const untilFormat = new Intl.DateTimeFormat("en", {
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  timeZoneName: "short",
});

/** EIP-2612 bounds signature submission. Permit2 bounds the allowance itself. */
function allowanceTime(
  kind: MessageReview["kind"] | undefined,
  seconds?: number,
): string {
  const valid = seconds != null && Number.isInteger(seconds) && seconds >= 0;
  if (kind === "permit") {
    const deadline = !valid
      ? "Signature deadline unknown"
      : seconds > 8_640_000_000_000
        ? "No practical signature deadline"
        : `Signature deadline ${untilFormat.format(seconds * 1000)}`;
    return `${deadline} · No allowance expiry stated`;
  }
  if (kind !== "permit2" || !valid || seconds >= 2 ** 48)
    return "expiry unknown";
  if (seconds === 2 ** 48 - 1) return "no expiry";
  if (seconds === 0) return "expires in the approval block";
  return seconds > 8_640_000_000_000
    ? "no practical expiry"
    : `until ${untilFormat.format(seconds * 1000)}`;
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
  if (row.kind === "sell" || row.kind === "receive") {
    const incoming = row.kind === "receive";
    return (
      <div
        data-testid="message-effect"
        data-kind={row.kind}
        className="flex min-w-0 items-center gap-3 py-3"
      >
        <AssetMark />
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
            "type-meta max-w-[60%] min-w-0 text-right font-medium wrap-anywhere tabular-nums",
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
          `${shortAddress(row.spender, { head: 8, tail: 6 })} may spend token ${shortAddress(row.token)} · ${allowanceTime(reviewKind, row.expires_at)}`,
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
    <div
      data-testid="message-effect"
      data-kind={row.kind}
      className="flex min-w-0 items-center gap-3 py-3"
    >
      <span
        aria-hidden="true"
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-full border",
          tone === "warning"
            ? "border-aomi-warning-line bg-aomi-warning-tint text-aomi-warning"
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
            // The full message is below.
            row.kind === "text" && "line-clamp-2",
            tone === "warning" ? "text-aomi-warning" : "text-aomi-fg",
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
