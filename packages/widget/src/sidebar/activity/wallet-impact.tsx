"use client";
import { cn } from "@/lib/cn";
import { ServiceMark } from "@/icons/service-mark";
import { createContext, type ReactNode, useContext, useState } from "react";
import { ExactAmount } from "@/ui/exact-amount";
import type {
  ActionRequest,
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
  isRevokedApproval,
  firstEvmChainId,
  assetFallback,
  balanceChangeNetwork,
  assetChangePresentation,
  formatAssetAmount,
  shownAssetAmount,
  approvalLimit,
  approvalScope,
  focusRing,
} from "./presentation";
import { shortAddress } from "@aomi-labs/client";
import { traceIcon } from "@/thread/trace-icons";
import {
  type Rounding,
  groupedExact,
  shownAmount,
} from "@aomi-labs/client/trace";
/** Rows a page: four, a swap's balance changes and its permission
 * together; fewer where the panel is short (`usePanelFit`). */
export const ReviewPageSize = createContext(4);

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
  chips,
  message,
  action,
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
  chips?: Display["chips"];
  /** A message commit's decoded rows, in place of simulated changes. */
  message?: MessageReview;
  action?: MessageActionReview;
  supportedChains?: readonly SupportedChain[];
  showNetwork: boolean;
  failed: boolean;
}) {
  const [page, setPage] = useState(0);
  const size = useContext(ReviewPageSize);
  const entries: Array<
    | { type: "balance"; value: BalanceChange }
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
          ...approvals.map((value) => ({ type: "approval" as const, value })),
        ];
  const pages = Math.max(1, Math.ceil(entries.length / size));
  const safePage = Math.min(page, pages - 1);
  const shown = entries.slice(safePage * size, safePage * size + size);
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
  const recipient = action
    ? undefined
    : details?.find(({ label }) => label === "Recipient")?.chip;
  const move = (direction: -1 | 1) =>
    setPage((current) => (current + direction + pages) % pages);

  return (
    <section
      aria-label={message ? "Message impact" : "Simulated wallet impact"}
      data-change-count={action?.effects.length ?? balanceChanges.length}
      data-approval-count={approvals.length}
      className="flex min-w-0 flex-col"
    >
      <div className="mb-2 flex items-center gap-2">
        <p className="type-meta text-aomi-muted flex-1 font-medium">
          {heading}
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
          To {chipName(recipient)}
        </p>
      ) : null}
      <div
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
              spender={spenderName(details, entry.value.spender)}
            />
          ) : entry.type === "effect" ? (
            <ActionEffect
              key={`${entry.value.kind}-${safePage}-${index}`}
              effect={entry.value}
              icon={
                chips?.find(
                  (chip): chip is Extract<DisplayChip, { kind: "asset" }> =>
                    chip.kind === "asset" &&
                    chip.package === entry.location.package &&
                    chip.network === entry.location.network &&
                    chip.asset === entry.value.asset &&
                    chip.symbol === entry.value.symbol,
                )?.icon
              }
              location={entry.location}
            />
          ) : (
            <MessageEffect
              key={`${entry.value.kind}-${safePage}-${index}`}
              row={entry.value}
              tokens={message?.tokens}
            />
          ),
        )}
        {shown.length === 0 && !action ? (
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
      {action?.terms && (
        <p className="type-meta text-aomi-fg px-1 break-words">
          {action.terms}
        </p>
      )}
    </section>
  );
}

function AssetChange({
  change,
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
  const network = balanceChangeNetwork(change, request, supportedChains);
  const presentation = assetChangePresentation(change, symbol, decimals);
  const unscaled = decimals == null && /^\d+$/.test(change.amount);
  const amount = shownAssetAmount(change, decimals);
  const assetName =
    change.asset !== "native" &&
    !change.tokenId &&
    change.name?.trim() &&
    change.name.trim().toLocaleLowerCase() !== symbol.toLocaleLowerCase()
      ? change.name.trim()
      : undefined;
  const context = [
    change.debt ? presentation.verb : assetName,
    showNetwork ? network : undefined,
    recipient && `To ${chipName(recipient)}`,
  ]
    .filter((value): value is string => Boolean(value))
    .join(" · ");

  const tone = incoming ? "in" : outgoing ? "out" : "neutral";
  const mark = (
    <AssetMark
      standard={change.standard}
      icon={change.icon}
      badge={change.badge}
      symbol={ticker}
    />
  );

  if (
    !change.tokenId &&
    change.standard !== "erc721" &&
    change.standard !== "erc1155"
  )
    return (
      <ChangeRow
        testId="asset-effect"
        mark={mark}
        title={change.debt && assetName ? assetName : symbol}
        line={context || presentation.verb}
        lineTitle={
          change.debt
            ? `${symbol} · ${change.asset}`
            : recipient && addressOf(recipient)
        }
        tone={change.debt ? "neutral" : tone}
        valueLabel={
          unscaled
            ? `${change.amount} raw units; token decimals unavailable`
            : presentation.value
        }
      >
        {unscaled ? (
          <span className="text-aomi-muted font-normal">
            Amount unavailable
          </span>
        ) : (
          <span>
            <ExactAmount
              sign={incoming ? "+" : outgoing ? "−" : ""}
              shown={amount.shown}
              exact={amount.raw}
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
} as const;

/** One Wallet changes row: the asset's mark, its title over one muted line
 * (both ellipsize, never wrap), and its value at the end in `tone`'s colour.
 * Balance changes and permissions share it. */
function ChangeRow({
  testId,
  mark,
  title,
  line,
  lineTitle,
  tone,
  valueLabel,
  children,
}: {
  testId: string;
  mark: ReactNode;
  title: string;
  line: string;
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
          className="type-meta text-aomi-muted mt-0.5 truncate"
          title={lineTitle}
        >
          {line}
        </p>
      </div>
      <p
        className={cn(
          "type-figure max-w-[60%] truncate text-right font-medium whitespace-nowrap",
          // What leaves and arrives is the largest thing on the card.
          "type-section-page",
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

/** The name the card's details give an approved spender. */
function spenderName(
  details: Display["details"],
  spender: string,
): string | undefined {
  const chip = details?.find(
    ({ label, chip }) =>
      label === "Spender" &&
      chip &&
      "address" in chip &&
      chip.address?.toLowerCase() === spender.toLowerCase(),
  )?.chip;
  return chip && chipName(chip);
}

/** A permission, as a Wallet changes row: the token, "Spending limit · to
 * <spender> · <network>", and the limit in neutral ink (nothing moves yet). */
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
    approval.symbol ?? approval.name ?? assetFallback(approval.asset);
  const network = approval.chainId
    ? (supportedChains?.find((chain) => chain.id === approval.chainId)?.name ??
      `Chain ${approval.chainId}`)
    : balanceChangeNetwork(
        { asset: approval.asset, amount: "0" },
        request,
        supportedChains,
      );
  const line = [
    approvalScope(approval),
    `to ${spender ?? shortAddress(approval.spender, { head: 8, tail: 6 })}`,
    network,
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
          Corner={isRevokedApproval(approval) ? ProhibitIcon : KeyIcon}
        />
      }
      title={approval.tokenId ? `${symbol} #${approval.tokenId}` : symbol}
      line={line}
      lineTitle={approval.spender}
      tone="neutral"
    >
      <ExactAmount
        shown={approvalLimit(approval)}
        exact={approvalLimit(approval, true)}
      />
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

/** A token the map names with decimals reads as "500 USDC" (cut like chips
 * by `round`, in full when "exact"); otherwise its raw amount and short
 * address. */
function messageAmount(
  tokens: MessageReview["tokens"],
  token: string,
  amount: string,
  round: Rounding | "exact" = "nearest",
): string {
  const known = tokenOf(tokens, token);
  if (known?.decimals == null) return `${amount} ${assetFallback(token)}`;
  const value = formatAssetAmount(amount, known.decimals);
  return `${round === "exact" ? value : shownAmount(value, round)} ${known.symbol?.trim() || assetFallback(token)}`;
}

const untilFormat = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/** Permit2's "never" (2^48 - 1) is past what a JS date can hold. */
function until(seconds: number): string {
  const at = new Date(seconds * 1000);
  return Number.isNaN(at.getTime())
    ? "no expiry"
    : `until ${untilFormat.format(at)}`;
}

function actionHeading({ action, effects }: MessageActionReview) {
  if (effects.some((effect) => effect.estimated)) return "Estimated changes";
  if (effects.length) return "Account changes";
  return action === "authorize" || action === "revoke"
    ? "Permission changes"
    : "Request details";
}

/** Exposure and reserved funds are neutral. Only a balance delta is a credit or debit. */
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
  const sign = !/[1-9]/.test(exact) ? "" : amount.startsWith("-") ? "−" : "+";
  const line = `${label} · ${location.name}`;
  return (
    <ChangeRow
      testId="action-effect"
      mark={
        <span className="flex size-8 shrink-0 items-center justify-center">
          <ServiceMark
            location={location}
            icon={icon}
            symbol={symbol}
            className="size-6"
          />
        </span>
      }
      title={symbol}
      line={line}
      lineTitle={line}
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
        sign={`${estimated ? "≈ " : ""}${sign}`}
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
}: {
  row: MessageReviewRow;
  tokens: MessageReview["tokens"];
}) {
  // Only a verified action may project effects.
  if (row.kind === "action") return null;
  if (row.kind === "sell" || row.kind === "receive") {
    const incoming = row.kind === "receive";
    // A guaranteed minimum rounds down, never promising more.
    const value = messageAmount(
      tokens,
      row.token,
      row.amount,
      incoming && row.minimum ? "down" : "nearest",
    );
    const exact = messageAmount(tokens, row.token, row.amount, "exact");
    return (
      <div
        data-testid="message-effect"
        data-kind={row.kind}
        className="flex min-w-0 items-center gap-3 py-3"
      >
        <AssetMark symbol={tokenOf(tokens, row.token)?.symbol} />
        <div className="min-w-0 flex-1">
          <p className="type-meta text-aomi-muted truncate">
            {incoming
              ? row.minimum
                ? "You receive at least"
                : "You receive"
              : "You sell"}
          </p>
        </div>
        <p
          className={cn(
            "type-section-page type-figure max-w-[65%] truncate text-right font-medium whitespace-nowrap",
            incoming ? "text-aomi-success" : "text-aomi-danger",
          )}
          title={groupedExact(exact)}
        >
          <ExactAmount
            sign={incoming ? "+" : "−"}
            shown={value}
            exact={exact}
          />
        </p>
      </div>
    );
  }
  // A cap rounds up, never promising less than the signature allows.
  const cap =
    row.kind === "allowance" && !row.unlimited
      ? (round: Rounding | "exact") =>
          `≤ ${messageAmount(tokens, row.token, row.amount, round)}`
      : undefined;
  const [Icon, eyebrow, title, detail, tone] =
    row.kind === "allowance"
      ? [
          KeyIcon,
          "Permission requested",
          cap
            ? cap("up")
            : `Unlimited ${tokenOf(tokens, row.token)?.symbol?.trim() || assetFallback(row.token)}`,
          // A symbol is whatever the token contract says; the address isn't.
          `${shortAddress(row.spender, { head: 8, tail: 6 })} may spend token ${shortAddress(row.token)}${
            row.expires_at ? ` · ${until(row.expires_at)}` : ""
          }`,
          cap ? "accent" : "warning",
        ]
      : row.kind === "sign_in"
        ? [
            SignInIcon,
            "Sign-in",
            `Sign in to ${row.domain}`,
            row.statement,
            "accent",
          ]
        : [SignatureIcon, "Message", row.text, undefined, "neutral"];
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
            "type-control font-medium",
            row.kind === "text" ? "line-clamp-4 break-words" : "truncate",
            tone === "warning" ? "text-aomi-warning-ink" : "text-aomi-fg",
          )}
          title={groupedExact(cap?.("exact") ?? title)}
        >
          <ExactAmount shown={title} exact={cap?.("exact")} />
        </p>
        {detail ? (
          <p className="type-meta text-aomi-muted truncate" title={detail}>
            {detail}
          </p>
        ) : null}
      </div>
    </div>
  );
}
