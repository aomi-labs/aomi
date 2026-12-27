"use client";

import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { getChainInfo } from "@aomi-labs/react";
import type { CreditBalance } from "@aomi-labs/client";
import { AccountAvatar } from "./account-avatar";
import { useAccountCredits } from "./use-account-credits";
import { useAomiWalletKit } from "@/wallet/context";
import { AomiButton } from "@/ui/aomi/button";
import { StatusPill } from "@/ui/aomi/status-pill";
import { cn } from "@/lib/cn";
import { getChainIcon } from "@/icons/chain-map";
import { useUsageStatement } from "./usage/use-usage-statement";
import { monthDay } from "./usage/statement-api";
import { AllowanceRing } from "@/ui/aomi/allowance-ring";
import { CheckMark } from "@/ui/aomi/check";
import { Spark } from "@/ui/aomi/spark";
import {
  CreditCheckoutDialog,
  UsdcMark,
} from "./usage/credits/credit-checkout-dialog";
import { billingFromPosition } from "./usage/credits/format";
import { CaretRightIcon, CheckIcon, PlusIcon } from "@/icons/ui-icons";
import {
  tierLabel,
  useAccountOverview,
  useAccountOverviewStore,
} from "./account-overview";
import { BrandMark } from "./account-management/controls";
import { walletGroups, walletName } from "./account-management/wallet-model";
import { LoadingRows } from "@/ui/aomi/loading-pane";
import { DetailRow } from "@/ui/aomi/detail-row";
import { useSettings, type ColorMode } from "./use-settings";
import {
  setDetailLevel,
  useDetailLevel,
  type DetailLevel,
} from "@/ui/aomi/detail-level";
import { SectionHeader } from "@/ui/aomi/section-header";
import { Divider, ListGroup, listGroupClass } from "@/ui/aomi/list-group";
import { formatMonth, formatUsd, plural } from "@/lib/format";

const THEMES: readonly [ColorMode, string][] = [
  ["light", "Light"],
  ["dark", "Dark"],
  ["auto", "System"],
];
const DETAIL: readonly [DetailLevel, string][] = [
  ["essential", "Essential"],
  ["pro", "Pro"],
];

/**
 * Settings › General: the account and its money in one band, then what the
 * app looks like and how much a signature shows, each as a small window.
 */
export function GeneralSettings({
  onManageAccount,
  onViewBilling,
}: {
  onManageAccount?: () => void;
  onViewBilling?: () => void;
}) {
  const adapter = useAomiWalletKit();
  const identity = adapter.identity;
  const { settings, updateSetting } = useSettings();
  const detail = useDetailLevel();
  const account = useAccountOverview();
  const overviewStore = useAccountOverviewStore();
  const [overviewSettled, setOverviewSettled] = useState(false);
  const position = useAccountCredits();
  // undefined while loading; null when unavailable.
  const credits =
    position.isPending && position.fetchStatus !== "idle"
      ? undefined
      : (position.data ?? null);

  useEffect(() => {
    let mounted = true;
    void overviewStore.loadOnce().then(() => {
      if (mounted) setOverviewSettled(true);
    });
    return () => {
      mounted = false;
    };
  }, [overviewStore]);

  const networkName = identity.chainId
    ? getChainInfo(identity.chainId)?.name
    : undefined;
  const NetworkIcon = identity.chainId
    ? getChainIcon(identity.chainId)
    : undefined;

  const wallets = walletGroups(adapter.wallets.filter((row) => row.linked));
  const own = wallets.filter(({ rows }) => rows[0]!.kind !== "agent").length;
  const agent = wallets.length - own;
  const accountName =
    adapter.accountUser?.displayName?.trim() ||
    adapter.accountUser?.email ||
    account?.user.verified_email ||
    "Aomi account";

  // The summary card draws from two reads; it shows once both have answered.
  // Local preferences below never wait for the account.
  const accountReady = overviewSettled && credits !== undefined;

  return (
    <div className="aomi-section-stack @container">
      {accountReady ? (
        <AccountSummaryCard
          primary={accountName}
          accountId={adapter.accountUser?.id}
          detail={[
            own ? plural(own, "wallet") : null,
            agent ? plural(agent, "agent wallet") : null,
            account?.user.created_at
              ? `since ${formatMonth(account.user.created_at)}`
              : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          tier={account?.user.tier}
          credits={credits}
          onManageAccount={onManageAccount}
          onViewBilling={onViewBilling}
        />
      ) : (
        <LoadingRows label="Loading your account" />
      )}

      <div className="grid gap-[inherit] @2xl:grid-cols-[3fr_2fr]">
        <Windows
          title="Theme"
          value={settings.colorMode}
          onChange={(mode) => updateSetting("colorMode", mode)}
          choices={THEMES}
          className="grid-cols-3"
        >
          {(mode) => <ThemeWindow mode={mode} />}
        </Windows>
        <Windows
          title="When you sign"
          value={detail}
          onChange={setDetailLevel}
          choices={DETAIL}
          className="grid-cols-2"
        >
          {(level) => <SignWindow pro={level === "pro"} />}
        </Windows>
      </div>

      <ListGroup>
        <DetailRow label="Default network">
          <div className="text-aomi-fg type-control flex items-center gap-2 font-medium">
            {NetworkIcon ? <NetworkIcon className="size-4 shrink-0" /> : null}
            <span>{networkName ?? "–"}</span>
          </div>
        </DetailRow>
        <DetailRow label="Wallets">
          <div className="flex items-center gap-3">
            {wallets.length ? (
              <span className="flex -space-x-1.5">
                {wallets.slice(0, 4).map(({ title, rows }) => (
                  <span
                    key={rows[0]!.key}
                    title={title}
                    className="border-aomi-border bg-aomi-raised grid size-6 place-items-center rounded-full border"
                  >
                    <BrandMark
                      brand={walletName(rows[0]!)}
                      size={14}
                      box={14}
                    />
                  </span>
                ))}
              </span>
            ) : null}
            {onManageAccount ? (
              <AomiButton size="sm" onClick={onManageAccount}>
                Manage
              </AomiButton>
            ) : null}
          </div>
        </DetailRow>
      </ListGroup>
    </div>
  );
}

/** One choice, each drawn as a small window of what it looks like. */
function Windows<T extends string>({
  title,
  value,
  onChange,
  choices,
  className,
  children,
}: {
  title: string;
  value: T;
  onChange: (value: T) => void;
  choices: readonly (readonly [T, string])[];
  className: string;
  children: (value: T) => ReactNode;
}) {
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[
      event.key
    ];
    if (!step) return;
    event.preventDefault();
    const at = choices.findIndex(([id]) => id === value) + step;
    const next = (at + choices.length) % choices.length;
    onChange(choices[next]![0]);
    event.currentTarget
      .querySelectorAll<HTMLElement>("[role=radio]")
      [next]?.focus();
  };
  return (
    <section className="aomi-section-body">
      <SectionHeader title={title} />
      <div
        role="radiogroup"
        aria-label={title}
        onKeyDown={move}
        className={cn("grid gap-2", className)}
      >
        {choices.map(([id, label]) => {
          const on = id === value;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={label}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(id)}
              className={cn(
                "rounded-card focus-visible:ring-aomi-ring min-w-0 border p-1.5 text-left transition-colors outline-none focus-visible:ring-2",
                on
                  ? "border-aomi-fg"
                  : "border-aomi-border hover:border-aomi-muted-soft",
              )}
            >
              {children(id)}
              <span className="type-control flex items-center justify-between px-1.5 py-2 font-medium">
                {label}
                <CheckMark round checked={on} />
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

const windowClass =
  "border-aomi-border relative block h-20 overflow-hidden rounded-control border";

/** The app in one theme; System is half of each. */
function ThemeWindow({ mode }: { mode: ColorMode }) {
  const half = (theme: "light" | "dark", className?: string) => (
    <span className={cn(theme, "bg-aomi-bg absolute inset-0 flex", className)}>
      <span className="bg-aomi-surface w-[28%]" />
      <span className="flex flex-1 flex-col gap-1.5 p-2.5">
        <i className="bg-aomi-border h-1.5 w-[70%] rounded-full" />
        <i className="bg-aomi-border h-1.5 w-[90%] rounded-full" />
        <i className="bg-aomi-border h-1.5 w-1/2 rounded-full" />
        <i className="bg-aomi-surface mt-auto h-4 rounded-full" />
      </span>
    </span>
  );
  return (
    <span aria-hidden className={windowClass}>
      {mode === "auto" ? (
        <>
          {half("light")}
          {half("dark", "[clip-path:polygon(58%_0,100%_0,100%_100%,42%_100%)]")}
        </>
      ) : (
        half(mode)
      )}
    </span>
  );
}

/** What a signature shows: the money, or every call and check under it. */
function SignWindow({ pro }: { pro: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        windowClass,
        "bg-aomi-raised type-label flex flex-col gap-0.5 px-2.5 py-2 leading-3.5!",
      )}
    >
      {[
        ["USDC", "−5", "text-aomi-danger"],
        ["aUSDC", "+5", "text-aomi-success"],
      ].map(([token, amount, tone]) => (
        <span key={token} className="flex items-center gap-1">
          <UsdcMark size={10} />
          <span className="flex-1 truncate">{token}</span>
          <span className={tone}>{amount}</span>
        </span>
      ))}
      {pro ? (
        ["supply()", "Oracle"].map((line) => (
          <span
            key={line}
            className="text-aomi-muted flex items-center gap-1 font-normal"
          >
            <span className="flex-1 truncate">{line}</span>
            <CheckIcon className="text-aomi-success size-2.5" />
          </span>
        ))
      ) : (
        <i className="bg-aomi-action-primary mt-auto h-4 rounded-full" />
      )}
    </span>
  );
}

function AccountSummaryCard({
  primary,
  accountId,
  detail,
  tier,
  credits,
  onManageAccount,
  onViewBilling,
}: {
  primary: string;
  accountId?: string;
  detail: string;
  tier?: string;
  credits?: CreditBalance | null;
  onManageAccount?: () => void;
  onViewBilling?: () => void;
}) {
  const billing = billingFromPosition(credits);
  const month = useUsageStatement().month;
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const position = useAccountCredits();
  const turns =
    month?.agents.reduce((sum, agent) => sum + agent.model.turns, 0) ?? 0;
  return (
    <div className={cn(listGroupClass, "@container")}>
      {/* The whole account row opens Account. */}
      <button
        type="button"
        onClick={onManageAccount}
        className="hover:bg-aomi-hover group flex w-full items-center gap-3 px-4 py-3.5 text-left transition-colors"
      >
        <AccountAvatar seed={accountId} size={36} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className="type-row truncate">{primary}</span>
            <StatusPill>{`${tierLabel(tier)} plan`}</StatusPill>
          </span>
          <span className="type-meta text-aomi-muted">{detail}</span>
        </span>
        <span className="text-aomi-muted group-hover:text-aomi-fg flex shrink-0 items-center transition-colors">
          <span className="sr-only">Manage account</span>
          <CaretRightIcon size={14} aria-hidden />
        </span>
      </button>

      {billing ? (
        <>
          <Divider />
          <div className="divide-aomi-border grid divide-y @2xl:grid-cols-[1.15fr_1fr_1fr] @2xl:divide-x @2xl:divide-y-0">
            <Money
              lead={
                billing.allowanceUsd > 0 ? (
                  <AllowanceRing left={billing.allowanceLeft} size={44} />
                ) : null
              }
              label="Monthly allowance"
              value={
                billing.allowanceUsd > 0
                  ? formatUsd(billing.allowanceLeftUsd)
                  : "–"
              }
              of={
                billing.allowanceUsd > 0
                  ? `of ${formatUsd(billing.allowanceUsd)}`
                  : undefined
              }
              detail={
                billing.allowanceUsd > 0
                  ? `Resets ${billing.resetsOn}`
                  : "Not on this plan"
              }
            />
            <Money
              label="Added balance"
              value={formatUsd(billing.balanceUsd)}
              detail="Never expires"
            >
              <AomiButton
                size="icon-sm"
                aria-label="Add funds"
                title="Add funds"
                onClick={() => setCheckoutOpen(true)}
              >
                <PlusIcon />
              </AomiButton>
            </Money>
            <Money
              label={
                month
                  ? `Spent in ${month.period.periodLabel.split(" ")[0]}`
                  : "Spent this month"
              }
              value={month ? formatUsd(month.summary.totalUsd) : "–"}
              detail={month ? plural(turns, "turn") : "Loading…"}
              onOpen={onViewBilling}
              opens="Billing"
            >
              {month?.summary.totalUsd ? (
                <Spark
                  label={`Spent each day in ${month.period.periodLabel}`}
                  values={month.daily}
                  at={(index) => monthDay(month, index)}
                  format={formatUsd}
                  height={34}
                  className="relative w-20 @max-2xl:w-32"
                />
              ) : null}
            </Money>
          </div>
          <CreditCheckoutDialog
            open={checkoutOpen}
            onClose={() => setCheckoutOpen(false)}
            onSuccess={async () => {
              await position.refetch();
            }}
          />
        </>
      ) : null}
    </div>
  );
}

function Money({
  lead,
  label,
  value,
  of,
  detail,
  onOpen,
  opens,
  children,
}: {
  lead?: ReactNode;
  label: string;
  value: string;
  of?: string;
  detail: string;
  /** The whole cell opens this page. */
  onOpen?: () => void;
  opens?: string;
  children?: ReactNode;
}) {
  return (
    <div
      className={cn(
        "relative flex min-w-0 items-center gap-3.5 px-4 py-3.5",
        onOpen && "hover:bg-aomi-hover transition-colors",
      )}
    >
      {onOpen ? (
        <button
          type="button"
          aria-label={opens}
          onClick={onOpen}
          className="focus-visible:ring-aomi-ring absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-inset"
        />
      ) : null}
      {lead}
      <div className="pointer-events-none flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="type-meta text-aomi-muted truncate">{label}</span>
        <span className="type-figure type-title tabular-nums">
          {value}
          {of ? (
            <span className="type-meta text-aomi-muted ml-1.5 font-sans font-normal tracking-normal">
              {of}
            </span>
          ) : null}
        </span>
        <span className="type-meta text-aomi-muted truncate">{detail}</span>
      </div>
      {children}
    </div>
  );
}
