"use client";

import { plural } from "@/account/account-management/wallet-model";
import { Notice } from "@/ui/aomi/notice";
import { useCallback, useState, type ReactNode } from "react";
import Link from "@/ui/link";
import {
  CaretRightIcon,
  GaugeIcon,
  PlusIcon,
  ReceiptIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { AllowanceRing } from "@/ui/aomi/allowance-ring";
import { LoadingPane } from "@/ui/aomi/loading-pane";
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
import {
  MatrixTable,
  PeriodTotalHero,
  SpendBreakdownSection,
  StatTile,
  USAGE_MATRIX_HINT,
  usd,
} from "./usage-shared";
import type { MonthlyStatement } from "./types";
import { CreditCheckoutDialog } from "./credits/credit-checkout-dialog";
import { PaymentsTable } from "./credits/payments-table";
import {
  billingFromPosition,
  formatDollars,
  type Billing,
} from "./credits/format";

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
        <LoadingPane label="Loading your balance" className="min-h-36" />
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
    <div className="border-aomi-border bg-aomi-raised rounded-card flex flex-col gap-3.5 border px-[18px] py-3.5">
      <div className="flex items-center justify-between gap-3">
        <span className="type-section">{title}</span>
        {aside}
      </div>
      {children}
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
        <div className="flex items-center gap-4 pb-1">
          <AllowanceRing left={billing.allowanceLeft} size={56} />
          <div className="flex min-w-0 flex-col gap-1">
            <span className="type-title tabular-nums">
              {formatDollars(billing.allowanceLeftUsd)}{" "}
              <span className="text-aomi-muted type-meta font-medium whitespace-nowrap">
                of {formatDollars(billing.allowanceUsd)} left
              </span>
            </span>
            <span className="type-meta text-aomi-muted">
              Resets {billing.resetsOn} · used before your balance
            </span>
          </div>
        </div>
      ) : (
        <p className="type-meta text-aomi-muted pb-1">
          Your plan has no monthly allowance. Usage is paid from your added
          balance.
        </p>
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
      <div className="flex items-end justify-between gap-3 pb-1">
        <div className="flex flex-col gap-1">
          <span className="type-amount">
            {formatDollars(billing.balanceUsd)}
          </span>
          <span className="type-meta text-aomi-muted">
            Used once your allowance runs out
          </span>
        </div>
        <AomiButton variant="primary" onClick={onAddFunds}>
          <PlusIcon />
          Add funds
        </AomiButton>
      </div>
    </Card>
  );
}

function MonthSoFar({
  month,
  onSeeUsage,
}: {
  month: MonthlyStatement;
  onSeeUsage: () => void;
}) {
  const turns = month.agents.reduce((sum, agent) => sum + agent.model.turns, 0);
  const calls = month.agents.reduce(
    (sum, agent) => sum + (agent.tool?.calls ?? 0),
    0,
  );
  const txns = month.agents.reduce(
    (sum, agent) => sum + (agent.outcome?.txns ?? 0),
    0,
  );
  const { summary } = month;
  return (
    <section className="flex flex-col gap-2.5">
      <SectionHeader
        size="page"
        title={`${month.period.periodLabel.split(" ")[0]} so far`}
        detail={`${usd(summary.totalUsd)} spent`}
        action={
          <AomiButton size="sm" onClick={onSeeUsage}>
            See usage
          </AomiButton>
        }
      />
      <div className="grid grid-cols-3 gap-2 sm:gap-2.5">
        <StatTile
          label="Models"
          value={usd(summary.modelUsd)}
          detail={plural(turns, "turn")}
        />
        <StatTile
          label="Tool calls"
          value={usd(summary.toolUsd)}
          muted={calls === 0}
          detail={calls ? `${calls} calls` : "No charges"}
        />
        <StatTile
          label="On-chain"
          value={usd(summary.onchainUsd)}
          muted={txns === 0}
          detail={txns ? `${txns} txn${txns === 1 ? "" : "s"}` : "No charges"}
        />
      </div>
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
      <SectionHeader
        size="page"
        title="Payments"
        count={entries.length || undefined}
        action={
          onSeeAll && entries.length ? (
            <AomiButton size="sm" onClick={onSeeAll}>
              All payments
            </AomiButton>
          ) : undefined
        }
      />
      {ledger.isPending ? (
        <LoadingPane label="Loading payments" className="min-h-16" />
      ) : ledger.isError ? (
        <Notice onRetry={() => void ledger.refetch()}>
          Couldn’t load payments.
        </Notice>
      ) : entries.length ? (
        <PaymentsTable entries={entries} maxHeight={full ? 520 : 254} />
      ) : (
        <div className={listGroupClass}>
          <EmptyState
            compact
            icon={<ReceiptIcon />}
            title="No payments yet"
            description="Funds you add show up here with their receipts."
          />
        </div>
      )}
    </section>
  );
}

/** The month's statement: total, breakdown, by-agent matrix, full statement. */
function UsageView() {
  const statement = useUsageStatement();
  const month = statement.month;
  if (!month) {
    return statement.status === "error" ? (
      <Notice onRetry={statement.retry}>
        {statement.error ?? "Couldn’t load usage."}
      </Notice>
    ) : (
      <LoadingPane label="Loading usage" />
    );
  }
  return (
    <>
      <PeriodTotalHero
        periodLabel={month.period.periodLabel}
        totalUsd={month.summary.totalUsd}
      />
      <SpendBreakdownSection month={month} />
      {month.agents.length > 0 ? (
        <section className="flex flex-col gap-2.5">
          <SectionHeader
            size="page"
            title="By agent"
            detail="This period"
            help={USAGE_MATRIX_HINT}
          />
          <MatrixTable month={month} />
        </section>
      ) : (
        <div className={listGroupClass}>
          <EmptyState
            compact
            icon={<GaugeIcon />}
            title="No usage yet"
            description="Usage this month shows up here by agent."
          />
        </div>
      )}
      <Link
        href="/statement"
        className="border-aomi-border bg-aomi-raised hover:bg-aomi-surface group rounded-card flex items-center justify-between gap-3 border px-4 py-3.5 transition-colors"
      >
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="type-row leading-none font-normal">
            Full statement
          </span>
          <span className="text-aomi-muted type-meta leading-snug">
            Itemized lines, past months, and filters
          </span>
        </div>
        <CaretRightIcon
          size={14}
          className="text-aomi-muted group-hover:text-aomi-fg shrink-0 transition-colors"
        />
      </Link>
    </>
  );
}
