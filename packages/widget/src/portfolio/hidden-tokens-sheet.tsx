"use client";

import { Notice } from "@/ui/aomi/notice";
import { useEffect, useState } from "react";
import {
  shortAddress,
  type PortfolioTokenChoice,
  type PortfolioInventory,
} from "@aomi-labs/client";
import { cn } from "@/lib/cn";
import { focusRing } from "@/sidebar/activity/presentation";
import { EyeSlashIcon, WarningOctagonIcon } from "@/icons/ui-icons";
import { AomiSheet, SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { AomiButton } from "@/ui/aomi/button";
import { Segmented } from "@/ui/aomi/segmented";
import { SearchField } from "@/library/navigation";
import {
  deploymentKey,
  positionTitle,
  positionValue,
  type PositionRow,
  type InventoryCounts,
  type TokenGroup,
  type TokenRow,
} from "./model";
import { type PortfolioWalletInfo, walletOf } from "@aomi-labs/client/trace";
import {
  ChainLabel,
  MetaLine,
  PositionMarkIcon,
  TokenLine,
  WalletLabel,
} from "./parts";

import type { PortfolioContextValue } from "./portfolio-context";
import { formatAmount, formatCount, formatSmallUsd } from "@/lib/format";
import { CopyButton } from "@/ui/aomi/copy-button";
import { Fold } from "@/ui/aomi/fold";

export type HiddenTab = "unverified" | "spam" | "dust" | "hidden";

type InventorySource = Pick<
  PortfolioContextValue,
  "inventory" | "chooseToken"
> & {
  wallets: PortfolioWalletInfo[];
  chain: string;
  counts: InventoryCounts;
};

const TABS: { value: HiddenTab; label: string; why?: string }[] = [
  {
    value: "unverified",
    label: "Unverified",
    why: "No trusted price. Not in the total.",
  },
  {
    value: "spam",
    label: "Spam",
    why: "Hidden from the page. Names show as plain text, never as links.",
  },
  {
    value: "hidden",
    label: "Hidden",
  },
  {
    value: "dust",
    label: "Dust",
    why: "Worth under $0.01 each. Counted in the total, not listed.",
  },
];

/** Rows drawn at first and per step as the list scrolls; the counts cover
 * every row. */
const STEP = 60;

/** A hidden balance's amount: unknown without decimals, never a guess. */
function hiddenAmount(amount: number | null): string {
  if (amount === null) return "Amount unknown";
  if (amount > 0 && amount < 1e-8) return "<0.00000001";
  return formatAmount(amount);
}

/** Search on the server before taking a page. An aborted search cannot append to its successor. */
function useInventory(
  source: InventorySource,
  tab: HiddenTab,
  query: string,
  version: number,
) {
  const addresses = source.wallets
    .flatMap((wallet) => wallet.addresses)
    .join(",");
  const chain = source.chain;
  const load = source.inventory;
  const scope = JSON.stringify([addresses, chain, tab, version]);
  const key = JSON.stringify([addresses, chain, tab, version, query]);
  const [count, setCount] = useState<{ scope: string; total: number }>();
  // This search's rows so far and its next request.
  const [saved, setSaved] = useState<
    Partial<PortfolioInventory & { attempt: number; error: boolean }> & {
      key: string;
      offset: number;
    }
  >();
  const list = saved?.key === key ? saved : { key, offset: 0, attempt: 0 };
  const { offset, attempt = 0, rows: taken, total = 0, error } = list;
  const remote = !!addresses && tab !== "dust";
  const loading =
    remote && !error && (!taken || (taken.length <= offset && total > offset));
  useEffect(() => {
    if (!addresses || tab === "dust") return;
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        void load(
          {
            wallets: addresses.split(","),
            chain: chain === "all" ? undefined : chain,
            kind: tab === "spam" ? "suspected_spam" : tab,
            q: query || undefined,
            offset,
            limit: STEP,
          },
          controller.signal,
        )
          .then(({ rows, total }) => {
            if (controller.signal.aborted) return;
            // The inventory may be newer than the dashboard. Preserve its
            // full count while searching this tab.
            if (!query) setCount({ scope, total });
            setSaved((last) => ({
              key,
              offset,
              attempt,
              rows:
                offset && last?.key === key
                  ? [...(last.rows ?? []).slice(0, offset), ...rows]
                  : rows,
              total:
                rows.length < STEP
                  ? Math.min(total, offset + rows.length)
                  : total,
            }));
          })
          .catch(() => {
            if (controller.signal.aborted) return;
            setSaved((last) => ({
              ...(last?.key === key
                ? last
                : { key, offset, attempt, rows: [] }),
              error: true,
            }));
          });
      },
      query && !offset ? 180 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [addresses, attempt, chain, key, load, offset, query, scope, tab]);
  if (!remote) return null;
  const rows =
    taken?.map(({ wallet, token, choice }) => ({
      wallet: walletOf(wallet, source.wallets),
      address: wallet,
      token,
      choice,
    })) ?? [];
  return {
    rows,
    total,
    count: count?.scope === scope ? count.total : undefined,
    loading,
    error,
    more: () => {
      if (!taken || error || loading || rows.length >= total) return;
      setSaved({ ...list, offset: rows.length });
    },
    retry: () => setSaved({ ...list, attempt: attempt + 1, error: false }),
  };
}

/**
 * Settings and the footer open the first populated tab. Balance details
 * opens a specific category. Render token names as plain text because
 * suspected spam often embeds links.
 */
export function HiddenTokensSheet({
  initialTab,
  inventory,
  dustTokens,
  dustPositions,
  names,
  onClose,
}: {
  initialTab: HiddenTab;
  inventory: InventorySource;
  dustTokens: TokenGroup[];
  dustPositions: PositionRow[];
  names: ReadonlyMap<string, string>;
  onClose: () => void;
}) {
  const [tab, setTab] = useState(initialTab);
  const [query, setQuery] = useState("");
  const [opened, setOpened] = useState<string | null>(null);
  const [limit, setLimit] = useState(STEP);
  const counts: Record<HiddenTab, number> = {
    ...inventory.counts,
    dust: dustTokens.length + dustPositions.length,
  };
  const current = TABS.find((entry) => entry.value === tab)!;
  const q = tab === "dust" ? "" : query.trim();
  const [change, setChange] = useState(0);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState(false);
  const [undo, setUndo] = useState<TokenRow | null>(null);
  const remote = useInventory(inventory, tab, q, change);
  if (remote?.count != null) counts[tab] = remote.count;
  const rows = remote?.rows ?? [];
  const choose = async (
    row: TokenRow,
    choice: PortfolioTokenChoice,
    restoring = false,
  ) => {
    if (!inventory.chooseToken) return;
    setFailure(false);
    setSaving(true);
    try {
      await inventory.chooseToken(row.token, choice);
      setUndo(restoring ? null : row);
      setChange((value) => value + 1);
      setOpened(null);
    } catch {
      setFailure(true);
    } finally {
      setSaving(false);
    }
  };
  const reset = () => {
    setOpened(null);
    setLimit(STEP);
  };

  const tokenRow = (row: TokenRow) => {
    const { token } = row;
    const key = `${deploymentKey(token)}/${row.address}`;
    const open = opened === key;
    return (
      <div key={key}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpened(open ? null : key)}
          className={cn(
            "hover:bg-aomi-hover block w-full text-left transition-colors",
            open && "bg-aomi-hover",
          )}
        >
          <TokenLine
            row={row}
            leading={
              tab === "spam" ? (
                <span className="text-aomi-muted flex size-7 shrink-0 items-center justify-center">
                  <WarningOctagonIcon aria-hidden className="size-4" />
                </span>
              ) : undefined
            }
            title={
              // Escaped plain text, never a link.
              token.symbol ?? (
                <span className="type-address">
                  {shortAddress(token.address)}
                </span>
              )
            }
            value={
              <span className="type-meta">{hiddenAmount(token.amount)}</span>
            }
            amount={
              tab === "spam" ? "Spam" : token.symbol ? "No price" : "No name"
            }
          />
        </button>
        <Fold open={open}>
          <div className="border-aomi-border-soft flex flex-col gap-2.5 border-t px-4 pt-2.5 pb-3">
            <div className="flex items-center justify-between gap-4">
              <span className="type-meta text-aomi-muted">Name on chain</span>
              <span className="type-meta min-w-0 truncate">
                {token.name ?? token.symbol ?? "None"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-4">
              <span className="type-meta text-aomi-muted">Contract</span>
              <span className="flex min-w-0 items-center gap-1">
                <span className="type-address truncate">
                  {shortAddress(token.address)}
                </span>
                <CopyButton
                  value={token.address}
                  label="Copy contract address"
                />
              </span>
            </div>
            {!inventory.chooseToken ? (
              <span className="type-meta text-aomi-muted">
                Sign in to change token visibility.
              </span>
            ) : (
              <div className="flex gap-1.5">
                {tab === "spam" ? (
                  <AomiButton
                    size="sm"
                    variant="secondary"
                    disabled={saving}
                    onClick={() => void choose(row, "not_spam")}
                  >
                    Not spam
                  </AomiButton>
                ) : null}
                {row.choice && (
                  <AomiButton
                    size="sm"
                    variant="secondary"
                    disabled={saving}
                    onClick={() => void choose(row, null)}
                  >
                    {row.choice === "hidden" ? "Restore" : "Mark as spam"}
                  </AomiButton>
                )}
                {tab !== "hidden" && (
                  <AomiButton
                    size="sm"
                    variant="ghost"
                    disabled={saving}
                    onClick={() => void choose(row, "hidden")}
                  >
                    Hide
                  </AomiButton>
                )}
              </div>
            )}
          </div>
        </Fold>
      </div>
    );
  };

  const dustRows = [
    ...dustTokens.map((group) => (
      <TokenLine
        key={group.group}
        row={group.rows[0]!}
        title={group.symbol}
        value={<span className="type-meta">{hiddenAmount(group.amount)}</span>}
        amount={formatSmallUsd(group.usd ?? 0)}
      />
    )),
    ...dustPositions.map((row) => (
      <div
        key={row.position.key}
        className="flex min-w-0 items-center gap-3 [padding:var(--aomi-row-padding)]"
      >
        <PositionMarkIcon row={row} className="size-7 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="type-row truncate">
            {positionTitle(row.position, names)}
          </div>
          <MetaLine>
            {[
              row.position.chain && (
                <ChainLabel key="chain" chain={row.position.chain} />
              ),
              <WalletLabel
                key="wallet"
                wallet={row.wallet}
                address={row.address}
              />,
            ]}
          </MetaLine>
        </div>
        <span className="text-aomi-muted type-meta shrink-0 tabular-nums">
          {formatSmallUsd(positionValue(row.position))}
        </span>
      </div>
    )),
  ];
  const listed =
    tab === "dust" ? dustRows.length : (remote?.total ?? rows.length);
  const drawn = tab === "dust" ? dustRows.slice(0, limit) : rows.map(tokenRow);
  const more = remote?.more ?? (() => setLimit((shown) => shown + STEP));

  return (
    <AomiSheet size="medium" onClose={onClose}>
      <SheetHeader
        onClose={onClose}
        mark={<EyeSlashIcon aria-hidden className="size-5" />}
        title="Hidden tokens"
        description={
          <span className="tabular-nums">
            {formatCount(
              counts.unverified + counts.spam + counts.dust + counts.hidden,
            )}{" "}
            not listed on the page
          </span>
        }
      />
      <div
        data-testid="portfolio-hidden-sheet"
        role="region"
        // Scrollable, so it takes focus: arrow keys scroll it.
        tabIndex={0}
        aria-label={`${current.label}: ${formatCount(listed)}`}
        onScroll={({ currentTarget: el }) => {
          if (
            drawn.length < listed &&
            el.scrollTop > 0 &&
            el.scrollHeight - el.scrollTop - el.clientHeight < el.clientHeight
          )
            more();
        }}
        className={cn(sheetBody, focusRing, "flex-1")}
      >
        <Segmented
          label="Hidden tokens"
          fullWidth
          value={tab}
          onChange={(next) => {
            setTab(next);
            setQuery("");
            reset();
          }}
          className="[&>button]:h-auto [&>button]:min-w-0 [&>button]:px-1 [&>button]:py-1"
          options={TABS.filter(
            ({ value }) =>
              value !== "hidden" || counts.hidden || tab === "hidden",
          ).map(({ value, label }) => ({
            value,
            label: (
              <span className="flex min-w-0 items-center gap-x-1.5 gap-y-0.5 max-sm:flex-col">
                {label}
                <span className="font-normal tabular-nums opacity-70">
                  {formatCount(counts[value])}
                </span>
              </span>
            ),
          }))}
        />
        {current.why ? (
          <p className="type-label text-aomi-muted font-normal">
            {current.why}
          </p>
        ) : null}
        {tab !== "dust" ? (
          <SearchField
            query={query}
            onQueryChange={(next) => {
              setQuery(next);
              reset();
            }}
            label="Search hidden tokens"
            placeholder="Search by name or contract"
            shortcut={null}
            clearOnEscape
          />
        ) : null}
        {failure && <Notice>Couldn’t update this token. Try again.</Notice>}
        {undo && (
          <div
            role="status"
            className="bg-aomi-surface-2 type-meta rounded-control flex items-center justify-between gap-2 pl-3"
          >
            <span className="min-w-0 truncate">
              {undo.token.symbol ?? shortAddress(undo.token.address)} updated
            </span>
            <AomiButton
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={() => void choose(undo, undo.choice ?? null, true)}
            >
              Undo
            </AomiButton>
          </div>
        )}
        {remote?.error ? (
          <Notice onRetry={remote.retry}>Couldn’t load tokens.</Notice>
        ) : null}
        {q && !remote?.loading && !remote?.error ? (
          <p className="type-label text-aomi-muted -mt-2 font-normal tabular-nums">
            {formatCount(listed)} of {formatCount(counts[tab])} match
          </p>
        ) : null}
        {listed > 0 ? (
          <div className="border-aomi-border divide-aomi-border rounded-card shrink-0 divide-y overflow-hidden border">
            {drawn}
          </div>
        ) : remote?.error || remote?.loading ? null : (
          <p className="type-meta text-aomi-muted py-6 text-center">
            {q ? "No hidden token matches." : "No tokens here."}
          </p>
        )}
        {remote?.loading ? (
          <p
            role="status"
            className="type-meta text-aomi-muted py-2 text-center"
          >
            Loading tokens…
          </p>
        ) : null}
      </div>
    </AomiSheet>
  );
}
