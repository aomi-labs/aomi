"use client";

import { Notice } from "@/ui/aomi/notice";
import { useCallback, useState, type ReactNode } from "react";
import Link from "@/ui/link";
import {
  CaretRightIcon,
  GaugeIcon,
  PlusIcon,
  ReceiptIcon,
} from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { AllowanceRing } from "@/ui/aomi/allowance-ring";
import { LoadingLine, LoadingRows, loadingIn } from "@/ui/aomi/loading-pane";
import { Menu } from "@/ui/aomi/menu";
import { SectionTabs } from "@/ui/aomi/section-tabs";
import { StatusPill } from "@/ui/aomi/status-pill";
import { EmptyState } from "@/ui/aomi/empty-state";
import { listGroupClass } from "@/ui/aomi/list-group";
import { SectionHeader } from "@/ui/aomi/section-header";
import { tierLabel, useAccountOverview } from "@/account/account-overview";
import {
  useAccountCreditLedger,
  useAccountCredits,
} from "@/account/use-account-credits";
import { useUsageStatement } from "./use-usage-statement";
import { MatrixTable, USAGE_MATRIX_HINT } from "./usage-shared";
import { MonthChart } from "./month-chart";
import type { MonthlyStatement } from "./types";
import { CreditCheckoutDialog } from "./credits/credit-checkout-dialog";
import { PaymentsTable } from "./credits/payments-table";
import { billingFromPosition, type Billing } from "./credits/format";
import { formatMonth, formatUsd } from "@/lib/format";
import { FadeNext } from "@/ui/aomi/motion";
import { RollingNumber } from "@/ui/aomi/rolling-number";
import { cn } from "@/lib/cn";

const VIEWS = ["Overview", "Usage", "Payments"] as const;
type View = (typeof VIEWS)[number];

/**
 * Settings › Billing: the monthly allowance and added funds side by side,
 * this month's spend, and payments; Usage keeps the full statement view.
 * Everything is in dollars.
 */
export function BillingSettings({
  initialTopUp = false,
}: { initialTopUp?: boolean } = {}) {
  const [view, setView] = useState<View>("Overview");
  const [checkoutOpen, setCheckoutOpen] = useState(initialTopUp);
  const credits = useAccountCredits();
  const ledger = useAccountCreditLedger();
  const refresh = useCallback(async () => {
    await Promise.all([credits.refetch(), ledger.refetch()]);
  }, [credits.refetch, ledger.refetch]);

  return (
    <div className="flex flex-col gap-5">
      <div className="border-aomi-border border-b">
        <SectionTabs
          label="Billing"
          items={VIEWS}
          value={view}
          onChange={setView}
        />
      </div>

      {view === "Overview" ? (
        <Overview onAddFunds={() => setCheckoutOpen(true)} onView={setView} />
      ) : view === "Usage" ? (
        <UsageView />
      ) : (
        <Payments full />
      )}

      <CreditCheckoutDialog
        open={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        onSuccess={refresh}
      />
    </div>
  );
}

function Overview({
  onAddFunds,
  onView,
}: {
  onAddFunds: () => void;
  onView: (view: View) => void;
}) {
  const credits = useAccountCredits();
  const plan = tierLabel(useAccountOverview()?.user.tier);
  const billing = billingFromPosition(credits.data);
  const month = useUsageStatement().month;

  return (
    <>
      {billing ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <AllowanceCard billing={billing} plan={plan} />
          <BalanceCard billing={billing} onAddFunds={onAddFunds} />
        </div>
      ) : credits.isError ? (
        <Notice onRetry={() => void credits.refetch()}>
          Couldn’t load your balance.
        </Notice>
      ) : (
        <div
          role="status"
          aria-label="Loading your balance"
          className={cn("grid gap-3 sm:grid-cols-2", loadingIn)}
        >
          {[0, 1].map((card) => (
            <div
              key={card}
              className="border-aomi-border bg-aomi-raised rounded-card flex h-30 flex-col justify-between border px-4 py-3.5"
            >
              <LoadingLine className="h-4 w-32" />
              <LoadingLine className="h-7 w-24" />
            </div>
          ))}
          <FadeNext />
        </div>
      )}

      {month ? (
        <MonthSoFar month={month} onSeeUsage={() => onView("Usage")} />
      ) : null}

      <Payments onSeeAll={() => onView("Payments")} />
    </>
  );
}

function Card({
  title,
  aside,
  children,
}: {
  title: string;
  aside: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="border-aomi-border bg-aomi-raised rounded-card flex flex-col gap-3 border px-4 py-3.5">
      <div className="flex h-6 items-center justify-between gap-3">
        <span className="type-section">{title}</span>
        {aside}
      </div>
      <div className="flex min-h-14 items-center gap-4">{children}</div>
    </div>
  );
}

function AllowanceCard({ billing, plan }: { billing: Billing; plan: string }) {
  return (
    <Card
      title="Monthly allowance"
      aside={<StatusPill>{`${plan} plan`}</StatusPill>}
    >
      {billing.allowanceUsd > 0 ? (
        <>
          <AllowanceRing left={billing.allowanceLeft} size={56} />
          <Money
            value={formatUsd(billing.allowanceLeftUsd)}
            of={`of ${formatUsd(billing.allowanceUsd)}`}
            detail={`Used first · resets ${billing.resetsOn}`}
          />
        </>
      ) : (
        <p className="type-meta text-aomi-muted">Not on this plan</p>
      )}
    </Card>
  );
}

function BalanceCard({
  billing,
  onAddFunds,
}: {
  billing: Billing;
  onAddFunds: () => void;
}) {
  return (
    <Card
      title="Added balance"
      aside={<span className="type-meta text-aomi-muted">Never expires</span>}
    >
      <Money value={formatUsd(billing.balanceUsd)} detail="Used next" />
      <AomiButton variant="primary" onClick={onAddFunds}>
        <PlusIcon />
        Add funds
      </AomiButton>
    </Card>
  );
}

function Money({
  value,
  of,
  detail,
}: {
  value: string;
  of?: string;
  detail: string;
}) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <span className="type-title tabular-nums">
        <RollingNumber value={value} />
        {of ? (
          <span className="text-aomi-muted type-meta ml-1.5 font-sans font-normal tracking-normal whitespace-nowrap">
            {of}
          </span>
        ) : null}
      </span>
      <span className="type-meta text-aomi-muted">{detail}</span>
    </div>
  );
}

function MonthSoFar({
  month,
  onSeeUsage,
}: {
  month: MonthlyStatement;
  onSeeUsage: () => void;
}) {
  return (
    <section className="flex flex-col gap-2.5">
      <SectionHeader
        title={`${month.period.periodLabel.split(" ")[0]} so far`}
        detail={formatUsd(month.summary.totalUsd)}
        action={
          <AomiButton size="sm" onClick={onSeeUsage}>
            See usage
          </AomiButton>
        }
      />
      <MonthChart month={month} />
    </section>
  );
}

function Payments({
  full = false,
  onSeeAll,
}: {
  full?: boolean;
  onSeeAll?: () => void;
}) {
  const ledger = useAccountCreditLedger();
  const entries = ledger.data?.entries ?? [];
  return (
    <section className="flex flex-col gap-2.5">
      {full ? null : (
        <SectionHeader
          title="Payments"
          count={entries.length || undefined}
          action={
            entries.length ? (
              <AomiButton size="sm" onClick={onSeeAll}>
                All payments
              </AomiButton>
            ) : undefined
          }
        />
      )}
      {ledger.isPending ? (
        <LoadingRows label="Loading payments" />
      ) : ledger.isError ? (
        <Notice onRetry={() => void ledger.refetch()}>
          Couldn’t load payments.
        </Notice>
      ) : entries.length ? (
        <PaymentsTable entries={entries} maxHeight={full ? 520 : 254} />
      ) : (
        <div className={listGroupClass}>
          <EmptyState compact icon={<ReceiptIcon />} title="No payments yet" />
        </div>
      )}
    </section>
  );
}

/** One month: what it cost, by day, by kind and by agent. */
function UsageView() {
  const statement = useUsageStatement();
  const month = statement.month;
  return (
    <>
      <div className="flex items-end justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <span className="type-meta text-aomi-muted">Spent</span>
          <span className="type-title tabular-nums">
            {month ? formatUsd(month.summary.totalUsd) : "–"}
          </span>
        </div>
        <Menu
          label="Month"
          align="end"
          value={statement.selectedKey}
          options={statement.monthKeys.map((key) => ({
            id: key,
            label: formatMonth(`${key}-01`),
          }))}
          onChange={statement.selectMonth}
        />
      </div>
      {month ? (
        <>
          <MonthChart month={month} />
          <section className="flex flex-col gap-2.5">
            <SectionHeader title="By agent" help={USAGE_MATRIX_HINT} />
            {month.agents.length > 0 ? (
              <MatrixTable month={month} />
            ) : (
              <div className={listGroupClass}>
                <EmptyState compact icon={<GaugeIcon />} title="No usage yet" />
              </div>
            )}
          </section>
        </>
      ) : statement.status === "error" ? (
        <Notice onRetry={statement.retry}>
          {statement.error ?? "Couldn’t load usage."}
        </Notice>
      ) : (
        <LoadingRows label="Loading usage" header rows={4} />
      )}
      <Link
        href="/statement"
        className="border-aomi-border bg-aomi-raised hover:bg-aomi-surface group rounded-card flex items-center justify-between gap-3 border px-4 py-3.5 transition-colors"
      >
        <span className="type-row font-normal">Full statement</span>
        <CaretRightIcon
          size={14}
          className="text-aomi-muted group-hover:text-aomi-fg shrink-0 transition-colors"
        />
      </Link>
    </>
  );
}
