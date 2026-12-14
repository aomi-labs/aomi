"use client";
import type { RefObject } from "react";
import { GlobeHemisphereWestIcon } from "@/icons/ui-icons";
import type { FC } from "react";
import { getChainInfo } from "@aomi-labs/react";
import { getChainIcon } from "@/icons/chain-map";
import { shortAddress } from "@aomi-labs/client";
import { ToolChipView } from "@/thread/tool-chip";
import { traceIcon } from "@/thread/trace-icons";
import { MENTION_NOUN, type CapabilityKind, type PickerItem } from "./model";
import type { TriggerChar } from "./editor-dom";
import {
  NATIVE,
  tokenChainLabel,
  type TokenResult,
  type TokenSearchState,
} from "./tokens";
import { usePickerPlacement } from "./use-picker-placement";

type ChainMark = {
  key: string;
  name: string;
  Icon: FC<{ className?: string }>;
};

/** Up to three chain logos, overlapping, then "+N"; `label` names them all. */
function ChainMarkStack({
  chains,
  label,
}: {
  chains: readonly ChainMark[];
  label: string;
}) {
  if (chains.length === 0) return null;
  const visible = chains.slice(0, 3);
  const remaining = chains.length - visible.length;
  return (
    <span
      aria-label={label}
      title={label}
      className="flex shrink-0 items-center pl-1"
    >
      {visible.map(({ key, Icon }, index) => (
        <span
          key={key}
          className={`border-aomi-raised bg-aomi-surface-2 text-aomi-muted flex size-5 items-center justify-center rounded-full border ${index > 0 ? "-ml-1" : ""}`}
          style={{ zIndex: visible.length - index }}
        >
          <Icon className="size-3" />
        </span>
      ))}
      {remaining > 0 ? (
        <span className="bg-aomi-surface-2 text-aomi-muted type-label -ml-1 flex h-5 min-w-5 items-center justify-center rounded-full px-1">
          +{remaining}
        </span>
      ) : null}
    </span>
  );
}

export function SupportedChainStack({ chainIds }: { chainIds?: number[] }) {
  const chains = [...new Set(chainIds ?? [])]
    .filter((chainId) => Number.isSafeInteger(chainId) && chainId > 0)
    .map((chainId) => ({
      key: String(chainId),
      name: getChainInfo(chainId)?.name ?? `Chain ${chainId}`,
      Icon: getChainIcon(chainId) ?? GlobeHemisphereWestIcon,
    }));
  return (
    <ChainMarkStack
      chains={chains}
      label={`Supported on ${chains.map(({ name }) => name).join(", ")}`}
    />
  );
}

/**
 * A "$" row on one line: mark, symbol and muted name; on the right, what
 * the person holds of it (a held token) and the logos of the chains it is
 * deployed on. Scoped to an "@chain" tag (the row
 * has `ChainMark`): that chain's chip and the short address instead (a
 * native coin has no address: the chip alone).
 */
export function TokenRowBody({
  item,
  token,
}: {
  item: PickerItem;
  token: TokenResult;
}) {
  const scoped = item.ChainMark ? token.deployments[0] : undefined;
  const chains = [...new Set(token.deployments.map(({ chain }) => chain))].map(
    (chain) => ({
      key: chain,
      name: tokenChainLabel(chain),
      Icon: traceIcon(`chain:${chain}`),
    }),
  );
  return (
    <>
      <span className="text-aomi-fg flex size-7 shrink-0 items-center justify-center">
        <item.Icon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 items-baseline gap-2 whitespace-nowrap">
        <span className="type-meta shrink-0 font-medium">{token.symbol}</span>
        {token.name ? (
          <span className="text-aomi-muted type-label min-w-0 truncate">
            {token.name}
          </span>
        ) : null}
      </span>
      <span className="ml-2 flex min-w-0 shrink-0 items-center gap-2 whitespace-nowrap">
        {item.holding ? (
          <span className="text-aomi-muted type-label tabular-nums">
            {item.holding}
          </span>
        ) : null}
        {scoped ? (
          <>
            {scoped.address !== NATIVE ? (
              <span
                title={scoped.address}
                className="text-aomi-muted type-label tabular-nums"
              >
                {shortAddress(scoped.address)}
              </span>
            ) : null}
            <ToolChipView
              compact
              chip={{
                kind: "chain",
                chain: scoped.chain,
                icon: `chain:${scoped.chain}`,
                label: tokenChainLabel(scoped.chain),
              }}
            />
          </>
        ) : (
          <ChainMarkStack
            chains={chains}
            label={`On ${chains.map(({ name }) => name).join(", ")}`}
          />
        )}
      </span>
    </>
  );
}

/** A "$" row for a portfolio position: its mark, title and "kind ·
 * package · value", its chain's mark at the end. No noun pill: the group
 * label says it. */
function PositionRowBody({ item }: { item: PickerItem }) {
  const Chain = traceIcon(`chain:${item.position!.chain}`);
  return (
    <>
      <span className="text-aomi-fg flex size-7 shrink-0 items-center justify-center">
        <item.Icon className="size-4" />
      </span>
      <span className="min-w-0 flex-1 py-px">
        <span className="type-meta block truncate font-medium">
          {item.label}
        </span>
        {item.description ? (
          <span className="text-aomi-muted type-label mt-px block truncate">
            {item.description}
          </span>
        ) : null}
      </span>
      <span
        className="text-aomi-muted ml-2 flex size-5 shrink-0 items-center justify-center"
        title={tokenChainLabel(item.position!.chain)}
      >
        <Chain className="size-3" />
      </span>
    </>
  );
}

const TOKEN_EMPTY: Record<TokenSearchState["status"], string> = {
  idle: "No matching tokens",
  ready: "No matching tokens",
  loading: "Searching tokens…",
  failed: "Token search unavailable",
};

export function CapabilityPicker({
  pickerId,
  pickerRef,
  visibleGroups,
  highlighted,
  onHighlight,
  onSelect,
  agents,
  trigger = "@",
  tokenStatus = "idle",
  positions = false,
}: {
  pickerId: string;
  pickerRef: RefObject<HTMLDivElement | null>;
  visibleGroups: { kind: CapabilityKind; label: string; items: PickerItem[] }[];
  highlighted: number;
  onHighlight: (index: number) => void;
  onSelect: (item: PickerItem) => void;
  /** Agent mentions are on: the hint names agents too. */
  agents: boolean;
  /** "$" lists tokens from the search; "@" the catalog. */
  trigger?: TriggerChar;
  tokenStatus?: TokenSearchState["status"];
  /** "$" also searches the person's positions and held tokens. */
  positions?: boolean;
}) {
  const { containerRef, above, height } = usePickerPlacement();
  const searched =
    trigger === "$"
      ? positions
        ? "your positions and tokens"
        : "tokens"
      : `${agents ? "agents, " : ""}packages, chains and wallets`;
  const hasItems = visibleGroups.some((group) => group.items.length > 0);
  return (
    <div
      ref={containerRef}
      style={{ maxHeight: height }}
      className={`aomi-menu-panel animate-in-pop z-popover absolute left-0 flex w-full flex-col overflow-hidden p-2 ${above ? "bottom-full mb-8" : "top-full mt-2"}`}
    >
      {hasItems ? (
        <div
          id={pickerId}
          role="listbox"
          aria-label={`Search ${searched}`}
          ref={pickerRef}
          className="aui-command-list min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain pr-1"
        >
          {visibleGroups.map((group, groupIndex) => {
            const priorCount = visibleGroups
              .slice(0, groupIndex)
              .reduce((count, prior) => count + prior.items.length, 0);
            return (
              <section key={group.label} aria-label={group.label}>
                <div className="text-aomi-muted type-eyebrow px-2.5 pb-1 pt-2 first:pt-1.5">
                  {group.label}
                </div>
                <div className="flex flex-col gap-0.5">
                  {group.items.map((item, itemIndex) => {
                    const index = priorCount + itemIndex;
                    return (
                      <button
                        key={item.key}
                        id={`${pickerId}-option-${index}`}
                        data-capability-index={index}
                        type="button"
                        role="option"
                        disabled={item.disabled}
                        aria-disabled={item.disabled}
                        aria-selected={highlighted === index}
                        onMouseDown={(event) => event.preventDefault()}
                        onPointerMove={() => onHighlight(index)}
                        onClick={() => onSelect(item)}
                        className="hover:bg-aomi-hover aria-selected:bg-aomi-hover rounded-control flex min-h-11 w-full items-center gap-2.5 px-2.5 py-1.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        {item.token ? (
                          <TokenRowBody item={item} token={item.token} />
                        ) : item.position ? (
                          <PositionRowBody item={item} />
                        ) : (
                          <>
                            <span className="text-aomi-muted flex size-7 shrink-0 items-center justify-center">
                              <item.Icon className="size-3.5" />
                            </span>
                            <span className="min-w-0 flex-1 py-px">
                              <span className="type-meta block truncate font-medium">
                                {item.label}
                              </span>
                              {item.description ? (
                                <span
                                  title={
                                    item.fullDescription ?? item.description
                                  }
                                  className="text-aomi-muted type-label mt-px block truncate"
                                >
                                  {item.description}
                                </span>
                              ) : null}
                            </span>
                            <span className="ml-2 flex shrink-0 items-center gap-2">
                              {item.kind !== "chain" ? (
                                <SupportedChainStack chainIds={item.chainIds} />
                              ) : null}
                              <span className="bg-aomi-surface-2 text-aomi-muted type-label min-w-12 rounded-full px-2 py-1 text-center uppercase">
                                {MENTION_NOUN[item.kind]}
                              </span>
                            </span>
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div
          id={pickerId}
          role="listbox"
          aria-label={`Search ${searched}`}
          className="min-h-0 flex-1 py-1"
        >
          <div
            role="status"
            className="text-aomi-muted type-meta px-3 py-7 text-center"
          >
            {trigger === "$"
              ? TOKEN_EMPTY[tokenStatus]
              : "No matching capabilities"}
          </div>
        </div>
      )}
      <div className="border-aomi-border-soft text-aomi-muted type-label mt-1.5 flex min-h-8 shrink-0 items-center justify-between gap-3 border-t px-2.5 pb-0.5 pt-2">
        <span className="truncate">
          {trigger === "$"
            ? `Type a symbol or name to search ${searched}`
            : `Type to search ${searched}`}
        </span>
        <span
          aria-hidden="true"
          className="type-label hidden shrink-0 items-center gap-2 sm:flex"
        >
          <span className="inline-flex items-center gap-1">
            <kbd className="font-sans">↑↓</kbd>
            navigate
          </span>
          <span className="inline-flex items-center gap-1">
            <kbd className="font-sans">↵</kbd>
            add
          </span>
        </span>
      </div>
    </div>
  );
}
