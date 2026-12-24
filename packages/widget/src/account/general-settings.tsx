"use client";

import { plural } from "@/account/account-management/wallet-model";
import { useEffect, useState, type ReactNode } from "react";
import { getChainInfo } from "@aomi-labs/react";
import type { CreditBalance } from "@aomi-labs/client";
import { AccountAvatar } from "./account-avatar";
import { useAccountCredits } from "./use-account-credits";
import { useAomiWalletKit } from "@/wallet/context";
import { AomiButton } from "@/ui/aomi/button";
import { StatusPill } from "@/ui/aomi/status-pill";
import { Segmented } from "@/ui/aomi/segmented";
import { cn } from "@/lib/cn";
import { getChainIcon } from "@/icons/chain-map";
import { useUsageStatement } from "./usage/use-usage-statement";
import { AllowanceRing } from "@/ui/aomi/allowance-ring";
import { CreditCheckoutDialog } from "./usage/credits/credit-checkout-dialog";
import { billingFromPosition, formatDollars } from "./usage/credits/format";
import { CaretRightIcon } from "@/icons/ui-icons";
import { walletConnectionSummary } from "@/wallet/account-presentation";
import {
  tierLabel,
  useAccountOverview,
  useAccountOverviewStore,
} from "./account-overview";
import { LoadingPane } from "@/ui/aomi/loading-pane";
import { DetailRow } from "@/ui/aomi/detail-row";
import { useSettings, type ColorMode } from "./use-settings";
import { setDetailLevel, useDetailLevel } from "@/ui/aomi/detail-level";
import { SectionHeader } from "@/ui/aomi/section-header";
import { listGroupClass } from "@/ui/aomi/list-group";
import { Divider } from "@/ui/aomi/list-group";

/**
 * Settings › General — design-sync summary card (plan, allowance, identity)
 * on live `/api/account` data, plus theme / network / wallet rows.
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

  const wallets = adapter.wallets;
  const connectedWallets = wallets.filter((wallet) => wallet.connected).length;
  const linkedWallets = wallets.filter((wallet) => wallet.linked).length;
  const linkedWalletStatus = walletConnectionSummary(wallets);
  const accountName =
    adapter.accountUser?.displayName?.trim() ||
    adapter.accountUser?.email ||
    account?.user.verified_email ||
    "Aomi account";

  // The summary card draws from two reads; it shows once both have answered.
  // Local preferences below never wait for the account.
  const accountReady = overviewSettled && credits !== undefined;

  const themeChoices: { mode: ColorMode; label: string }[] = [
    { mode: "dark", label: "Dark" },
    { mode: "light", label: "Light" },
    { mode: "auto", label: "System" },
  ];

  return (
    <div className="aomi-section-stack">
      <section className="aomi-section-body">
        <SectionHeader
          size="page"
          title="Account overview"
          help="Your plan's monthly allowance pays for usage first. Anything beyond it comes from the funds you add."
        />
        {accountReady ? (
          <AccountSummaryCard
            primary={accountName}
            accountId={adapter.accountUser?.id}
            walletDesc={linkedWalletStatus}
            tier={account?.user.tier}
            memberSince={formatMemberSince(account?.user.created_at)}
            credits={credits}
            onManageAccount={onManageAccount}
            onViewBilling={onViewBilling}
          />
        ) : (
          <div className={listGroupClass}>
            <LoadingPane label="Loading account overview" />
          </div>
        )}
      </section>

      <section className="aomi-section-body">
        <SectionHeader size="page" title="Preferences" />
        <div className={listGroupClass}>
          <DetailRow label="Theme">
            <Segmented
              label="Theme"
              value={settings.colorMode}
              onChange={(mode) => updateSetting("colorMode", mode)}
              options={themeChoices.map(({ mode, label }) => ({
                value: mode,
                label,
              }))}
            />
          </DetailRow>

          <Divider />

          <DetailRow
            label="Review detail"
            hint="Pro opens every check and lists each contract call. Warnings always show."
          >
            <Segmented
              label="Review detail"
              value={detail}
              onChange={setDetailLevel}
              options={[
                { value: "essential", label: "Essential" },
                { value: "pro", label: "Pro" },
              ]}
            />
          </DetailRow>

          <Divider />

          <DetailRow label="Default network">
            <div className="text-aomi-fg type-meta flex items-center gap-2 font-medium">
              {NetworkIcon ? (
                <NetworkIcon className="text-aomi-muted size-4 shrink-0" />
              ) : null}
              <span>{networkName ?? "–"}</span>
            </div>
          </DetailRow>

          <Divider />

          <DetailRow
            label="Wallets"
            hint={`${connectedWallets} connected · ${linkedWallets} linked`}
          >
            {onManageAccount ? (
              <AomiButton size="sm" onClick={onManageAccount}>
                Manage
              </AomiButton>
            ) : null}
          </DetailRow>
        </div>
      </section>
    </div>
  );
}

function AccountSummaryCard({
  primary,
  accountId,
  walletDesc,
  tier,
  memberSince,
  credits,
  onManageAccount,
  onViewBilling,
}: {
  primary: string;
  accountId?: string;
  walletDesc: string;
  tier?: string;
  memberSince?: string;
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
  const calls =
    month?.agents.reduce((sum, agent) => sum + (agent.tool?.calls ?? 0), 0) ??
    0;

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
          <span className="type-meta text-aomi-muted">
            {[walletDesc, memberSince && `member since ${memberSince}`]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </span>
        <span className="text-aomi-muted group-hover:text-aomi-fg flex shrink-0 items-center transition-colors">
          <span className="sr-only">Manage account</span>
          <CaretRightIcon size={14} aria-hidden />
        </span>
      </button>

      {billing ? (
        <>
          <Divider />
          <div className="[&>*]:border-aomi-border grid grid-cols-2">
            <div className="row-span-2 flex min-w-0 flex-col items-start justify-center gap-3.5 border-r px-4 py-4 @[30rem]:flex-row @[30rem]:items-center @[30rem]:justify-start">
              {billing.allowanceUsd > 0 ? (
                <AllowanceRing left={billing.allowanceLeft} size={44} />
              ) : null}
              <Stat
                label="Monthly allowance"
                value={
                  billing.allowanceUsd > 0 ? (
                    <>
                      {formatDollars(billing.allowanceLeftUsd)}{" "}
                      <span className="text-aomi-muted type-meta font-normal">
                        of {formatDollars(billing.allowanceUsd)}
                      </span>
                    </>
                  ) : (
                    "–"
                  )
                }
                detail={
                  billing.allowanceUsd > 0
                    ? `Resets ${billing.resetsOn}`
                    : "Not on this plan"
                }
              />
            </div>
            <div className="border-b px-4 py-3">
              <Stat
                label="Added balance"
                value={formatDollars(billing.balanceUsd)}
                detail="Never expires"
              />
            </div>
            <div className="px-4 py-3">
              <Stat
                label={
                  month
                    ? `Spent in ${month.period.periodLabel.split(" ")[0]}`
                    : "Spent this month"
                }
                value={month ? formatDollars(month.summary.totalUsd) : "–"}
                detail={
                  month
                    ? `${plural(turns, "turn")} · ${plural(calls, "tool call")}`
                    : "Loading…"
                }
              />
            </div>
          </div>
          <Divider />
          <div className="bg-aomi-surface flex flex-wrap items-center justify-between gap-3 px-4 py-2.5">
            <span className="type-meta text-aomi-fg">
              Your allowance is used first, then your added balance.
            </span>
            <div className="flex gap-2">
              <AomiButton
                variant="secondary"
                size="sm"
                onClick={() => setCheckoutOpen(true)}
              >
                Add funds
              </AomiButton>
              <AomiButton variant="primary" size="sm" onClick={onViewBilling}>
                Billing
                <CaretRightIcon />
              </AomiButton>
            </div>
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

function Stat({
  label,
  value,
  detail,
}: {
  label: string;
  value: ReactNode;
  detail: string;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="type-meta text-aomi-muted">{label}</span>
      <span className="type-title-page tabular-nums">{value}</span>
      <span className="type-meta text-aomi-muted truncate">{detail}</span>
    </div>
  );
}

function formatMemberSince(createdAt?: number): string | undefined {
  if (!createdAt) return undefined;
  return new Date(createdAt * 1000).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}
