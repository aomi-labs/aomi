"use client";
import { serviceName } from "@/icons/service-mark";
import { MarkStack } from "@/icons/mark-stack";
import { cn } from "@/lib/cn";
import { MenuLabel, MenuRowBody, menuRowClass } from "@/ui/aomi/menu";
import type { RefObject } from "react";
import { GlobeHemisphereWestIcon } from "@/icons/ui-icons";
import type { FC } from "react";
import { getChainInfo } from "@aomi-labs/react";
import { getChainIcon } from "@/icons/chain-map";
import { shortAddress, tokenChainLabel } from "@aomi-labs/client";
import { ToolChipView } from "@/thread/tool-chip";
import { traceIcon } from "@/thread/trace-icons";
import { MENTION_NOUN, type CapabilityKind, type PickerItem } from "./model";
import type { TriggerChar } from "./editor-dom";
import { NATIVE, type TokenResult } from "@aomi-labs/client/trace";
import { type TokenSearchState } from "./tokens";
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
  return (
    <span
      aria-label={label}
      title={label}
      className="flex shrink-0 items-center pl-1"
    >
      <MarkStack
        marks={chains.map(({ key, Icon }) => (
          <Icon key={key} className="size-3" />
        ))}
      />
    </span>
  );
}

export function SupportedChainStack({ chainIds }: { chainIds?: number[] }) {
  const chains = [...new Set(chainIds ?? [])]
    .filter((chainId) => Number.isSafeInteger(chainId) && chainId > 0)
    .map((chainId) => ({
      key: String(chainId),
      name: getChainInfo(chainId)?.name ?? `Network ${chainId}`,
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
    <MenuRowBody
      label={token.symbol}
      detail={token.name || undefined}
      leading={<item.Icon />}
      trailing={
        <span className="flex min-w-0 items-center gap-2">
          {item.holding ? (
            <span className="text-aomi-muted">{item.holding}</span>
          ) : null}
          {scoped ? (
            <>
              {scoped.address !== NATIVE ? (
                <span title={scoped.address} className="text-aomi-muted">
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
      }
    />
  );
}

/** A "$" row for a portfolio position: its mark, title and "kind ·
 * package · value", with its location at the end. */
function PositionRowBody({ item }: { item: PickerItem }) {
  const { chain, location } = item.position!;
  const Place = traceIcon(
    location ? `package:${location.package}` : `chain:${chain}`,
  );
  return (
    <MenuRowBody
      label={item.label}
      detail={item.description}
      leading={<item.Icon />}
      trailing={
        <span
          title={
            location ? serviceName(location) : tokenChainLabel(chain ?? "")
          }
        >
          <Place className="size-3" />
        </span>
      }
    />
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
      : `${agents ? "agents, " : ""}packages, networks and wallets`;
  const hasItems = visibleGroups.some((group) => group.items.length > 0);
  return (
    <div
      ref={containerRef}
      style={{ maxHeight: height }}
      className={`aomi-menu-panel animate-in-pop z-popover absolute left-0 flex w-full flex-col overflow-hidden ${above ? "bottom-full mb-8" : "top-full mt-2 [--aui-pop-origin:top_left]"}`}
    >
      {hasItems ? (
        <div
          id={pickerId}
          role="listbox"
          aria-label={`Search ${searched}`}
          ref={pickerRef}
          className="aui-command-list min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain p-1.5"
        >
          {visibleGroups.map((group, groupIndex) => {
            const priorCount = visibleGroups
              .slice(0, groupIndex)
              .reduce((count, prior) => count + prior.items.length, 0);
            if (!group.items.length) return null;
            return (
              <div key={group.label} role="group" aria-label={group.label}>
                <div
                  aria-hidden="true"
                  className={groupIndex > 0 ? "pt-1.5" : undefined}
                >
                  <MenuLabel>{group.label}</MenuLabel>
                </div>
                <div>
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
                        className={cn(
                          menuRowClass,
                          "aria-selected:bg-aomi-hover",
                        )}
                      >
                        {item.token ? (
                          <TokenRowBody item={item} token={item.token} />
                        ) : item.position ? (
                          <PositionRowBody item={item} />
                        ) : (
                          <>
                            <MenuRowBody
                              label={item.label}
                              detail={
                                item.description && (
                                  <span
                                    title={
                                      item.fullDescription ?? item.description
                                    }
                                  >
                                    {item.description}
                                  </span>
                                )
                              }
                              leading={<item.Icon />}
                              trailing={
                                item.kind !== "chain" ? (
                                  <SupportedChainStack
                                    chainIds={item.chainIds}
                                  />
                                ) : undefined
                              }
                            />
                            <span className="sr-only">
                              {MENTION_NOUN[item.kind]}
                            </span>
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="min-h-0 flex-1 py-1">
          <div id={pickerId} role="listbox" aria-label={`Search ${searched}`} />
          <div
            role="status"
            className="text-aomi-muted type-meta px-3 py-7 text-center"
          >
            {trigger === "$" ? TOKEN_EMPTY[tokenStatus] : "No matches"}
          </div>
        </div>
      )}
      <div className="border-aomi-border text-aomi-muted type-label flex min-h-9 shrink-0 items-center justify-between gap-3 border-t px-4">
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
