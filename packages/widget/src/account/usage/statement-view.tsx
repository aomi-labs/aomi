"use client";

import { aomiButton } from "@/ui/aomi/button";
import { useState, type ReactNode } from "react";
import Link from "@/ui/link";
import type { MonthlyStatement } from "./types";
import { useAccountOverview } from "@/account/account-overview";
import { useUsageStatement } from "./use-usage-statement";
import { ArrowLeftIcon, FunnelSimpleIcon } from "@/icons/ui-icons";
import { LoadingPane } from "@/ui/aomi/loading-pane";
import {
  AllowanceSettlementSection,
  AgentGroup,
  MatrixTable,
  MODEL_COLS,
  OutcomeTable,
  SectionHeading,
  SpendBreakdownSection,
  StatementSection,
  USAGE_MATRIX_HINT,
  usd,
} from "./usage-shared";
import { shortAddress } from "@aomi-labs/client";
import { PillDropdown } from "@/ui/aomi/pill-dropdown";
import { Segmented } from "@/ui/aomi/segmented";
import { EmptyState } from "@/ui/aomi/empty-state";
import { listGroupClass } from "@/ui/aomi/list-group";
import { dataTable } from "@/ui/aomi/data-table";

type View = "byAgent" | "itemized";
type Subject = "all" | "model" | "tool" | "onchain";

/** `"2026-07"` → `"Jul 2026"` for the month picker. */
function monthKeyShortLabel(key: string): string {
  const [year, month] = key.split("-").map(Number);
  const names = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  return `${names[month - 1] ?? key} ${year}`;
}

const SUBJECTS: { id: Subject; label: string }[] = [
  { id: "all", label: "All" },
  { id: "model", label: "Models" },
  { id: "tool", label: "Tool calls" },
  { id: "onchain", label: "On-chain" },
];

/**
 * /statement — full usage statement: month picker, shared summary band
 * (matches Settings › Usage), then statement-only detail below.
 */
export function StatementView() {
  const overview = useAccountOverview();
  const statement = useUsageStatement();
  const [view, setView] = useState<View>("byAgent");
  const [agentFilter, setAgentFilter] = useState<string>("all");
  const [subject, setSubject] = useState<Subject>("all");

  const month = statement.month;

  const selectMonth = (key: string) => {
    statement.selectMonth(key);
    setAgentFilter("all");
    setSubject("all");
  };

  if (!month && statement.status !== "error") {
    return (
      <div className="bg-aomi-bg flex h-screen">
        <LoadingPane label="Loading statement" />
      </div>
    );
  }

  if (!month) {
    return (
      <div className="h-screen overflow-y-auto">
        <div className="bg-aomi-bg text-aomi-fg min-h-full font-sans">
          <div className="mx-auto flex max-w-4xl flex-col gap-6 px-6 py-8">
            <Link
              href="/"
              className="text-aomi-muted hover:text-aomi-fg flex w-fit items-center gap-1.5 type-meta transition-colors"
            >
              <ArrowLeftIcon size={14} />
              Back to chat
            </Link>
            <p className="text-aomi-danger type-meta">
              {statement.error ?? "Couldn't load the statement."}{" "}
              <button
                onClick={statement.retry}
                className={aomiButton({ size: "sm" })}
              >
                Retry
              </button>
            </p>
          </div>
        </div>
      </div>
    );
  }

  const { summary } = month;
  const identityLine = overview
    ? (overview.user.verified_email ?? overview.user.user_id)
    : "—";
  const identityKey = overview?.user.public_key;
  return (
    <div className="h-screen overflow-y-auto">
      <div className="bg-aomi-bg text-aomi-fg min-h-full font-sans">
        <div className="mx-auto flex max-w-4xl flex-col gap-6 px-6 py-8">
          <header className="flex flex-col gap-5">
            <Link
              href="/"
              className="text-aomi-muted hover:text-aomi-fg flex w-fit items-center gap-1.5 type-meta transition-colors"
            >
              <ArrowLeftIcon size={14} />
              Back to chat
            </Link>
            <div className="flex flex-col gap-1">
              <h1 className="type-title-page">
                Usage statement
              </h1>
              <span className="text-aomi-muted type-meta">
                {identityLine}
                {identityKey && (
                  <>
                    {" · "}
                    <span className="font-mono">
                      {shortAddress(identityKey)}
                    </span>
                  </>
                )}
              </span>
            </div>

            <StatementPeriodHero totalUsd={summary.totalUsd}>
              <PillDropdown
                label="Statement period"
                value={statement.selectedKey}
                options={statement.monthKeys.map((key) => ({
                  id: key,
                  label: monthKeyShortLabel(key),
                }))}
                onChange={selectMonth}
              />
            </StatementPeriodHero>
          </header>

          <SpendBreakdownSection month={month} />

          <AllowanceSettlementSection
            month={month}
            showAllowance={statement.isCurrentMonth}
            allowanceStatus={statement.allowanceStatus}
            allowanceError={statement.allowanceError}
            onRetryAllowance={statement.retryAllowance}
          />

          <section className="flex flex-col gap-3">
            <SectionHeading
              title="Statement detail"
              detail={
                view === "byAgent" ? "Pivot by agent" : "Line-by-line audit"
              }
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <Segmented
                label="Statement view"
                value={view}
                onChange={setView}
                options={[
                  { value: "byAgent", label: "By agent" },
                  { value: "itemized", label: "Itemized" },
                ]}
              />

              <PillDropdown
                label="Filter by agent"
                align="end"
                value={agentFilter}
                options={[
                  { id: "all", label: "All agents" },
                  ...month.agents.map((agent) => ({
                    id: agent.id,
                    label: agent.name,
                  })),
                ]}
                onChange={setAgentFilter}
              />
            </div>

            {view === "itemized" && (
              <Segmented
                label="Subject"
                size="sm"
                className="self-start"
                value={subject}
                onChange={setSubject}
                options={SUBJECTS.map((s) => ({ value: s.id, label: s.label }))}
              />
            )}

            {view === "byAgent" ? (
              <div className="flex flex-col gap-2.5">
                <SectionHeading title="By agent" hint={USAGE_MATRIX_HINT} />
                <MatrixTable month={month} agentScope={agentFilter} />
              </div>
            ) : (
              <ItemizedContent
                month={month}
                agentFilter={agentFilter}
                subject={subject}
              />
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function StatementPeriodHero({
  totalUsd,
  children,
}: {
  totalUsd: number;
  children: ReactNode;
}) {
  return (
    <div className="border-aomi-border flex items-end justify-between gap-4 border-b pb-4">
      <div className="flex min-w-0 flex-col gap-2">
        <span className="text-aomi-muted type-meta">Statement period</span>
        {children}
      </div>
      <div className="shrink-0 text-right">
        <span className="type-title-page font-mono tabular-nums">
          {usd(totalUsd)}
        </span>
        <span className="text-aomi-muted mt-1 block type-label">
          Total spend
        </span>
      </div>
    </div>
  );
}

function ItemizedContent({
  month,
  agentFilter,
  subject,
}: {
  month: MonthlyStatement;
  agentFilter: string;
  subject: Subject;
}) {
  const { summary, period } = month;

  const showModels = subject === "all" || subject === "model";
  const showTools = subject === "all" || subject === "tool";
  const showOnchain = subject === "all" || subject === "onchain";
  const filtersActive = agentFilter !== "all" || subject !== "all";

  const visibleAgents = month.agents.filter(
    (a) => agentFilter === "all" || a.id === agentFilter,
  );

  const computeAgents = visibleAgents.filter(
    (a) =>
      (showModels && a.model.byModel.length > 0) ||
      (showTools && a.tool !== null),
  );
  const sectionATotal = visibleAgents.reduce(
    (s, a) =>
      s +
      (showModels ? a.model.chargedUsd : 0) +
      (showTools ? (a.tool?.chargedUsd ?? 0) : 0),
    0,
  );

  const outcomePairs = showOnchain
    ? visibleAgents.flatMap((a) =>
        (a.outcome?.items ?? []).map((item) => ({ agent: a, item })),
      )
    : [];
  const sectionBTotal = showOnchain
    ? visibleAgents.reduce((s, a) => s + (a.outcome?.chargedUsd ?? 0), 0)
    : 0;

  const showSectionA = (showModels || showTools) && computeAgents.length > 0;
  const showSectionB = showOnchain && outcomePairs.length > 0;

  if (!showSectionA && !showSectionB) {
    return (
      <div className={listGroupClass}>
        <EmptyState
          icon={<FunnelSimpleIcon />}
          title="Nothing matches"
          description="No items match these filters. Try another agent or subject."
        />
      </div>
    );
  }

  const aomiTotal = month.agents.reduce(
    (s, a) =>
      s +
      (a.builtin
        ? a.model.chargedUsd
        : a.settings.agentByok
          ? 0
          : a.model.baseUsd),
    0,
  );
  const agentRecipients = month.agents
    .filter((a) => !a.builtin)
    .map((a) => ({
      name: a.name,
      amount: (a.tool?.chargedUsd ?? 0) + (a.outcome?.chargedUsd ?? 0),
    }))
    .filter((a) => a.amount > 0);

  return (
    <div className="flex flex-col gap-5">
      {showSectionA && (
        <StatementSection
          title="Compute · off-chain"
          subtitle="AI models + agent tool calls, in credits"
          total={usd(sectionATotal)}
        >
          {showModels && (
            <div
              className={`grid ${MODEL_COLS} ${dataTable.head} border-aomi-border h-9 items-center gap-2 border-b px-4`}
            >
              <span>Model</span>
              <span>Detail</span>
              <span className="text-right">Turns</span>
              <span className="text-right">Base</span>
              <span className="text-right">Charged</span>
            </div>
          )}
          <div className="divide-aomi-border flex flex-col divide-y">
            {computeAgents.map((agent) => (
              <AgentGroup
                key={agent.id}
                agent={agent}
                showModels={showModels}
                showTools={showTools}
              />
            ))}
          </div>
        </StatementSection>
      )}

      {showSectionB && (
        <StatementSection
          title="On-chain fees"
          subtitle="paid in the flowed token, on your own transactions"
          total={usd(sectionBTotal)}
        >
          <OutcomeTable pairs={outcomePairs} />
        </StatementSection>
      )}

      <div className={`${listGroupClass} flex items-center justify-between px-4 py-3.5`}>
        <span className="type-row font-semibold">
          {filtersActive ? "Filtered total" : `Total · ${period.periodLabel}`}
        </span>
        <span className="type-section font-mono tabular-nums">
          {usd(
            filtersActive ? sectionATotal + sectionBTotal : summary.totalUsd,
          )}
        </span>
      </div>

      {!filtersActive && (
        <div className={`${listGroupClass} flex flex-col gap-2.5 p-4`}>
          <span className="type-meta font-semibold">
            Where your money went
          </span>
          <div className="flex flex-col gap-2 type-meta">
            <div className="flex items-center justify-between">
              <span>Aomi · model compute on managed/builtin</span>
              <span className="font-mono tabular-nums">{usd(aomiTotal)}</span>
            </div>
            <div className="flex flex-col gap-1">
              <span>The agents · tool + outcome fees</span>
              <div className="border-aomi-border flex flex-col gap-1 border-l pl-3">
                {agentRecipients.map((a) => (
                  <div
                    key={a.name}
                    className="text-aomi-muted flex items-center justify-between"
                  >
                    <span>{a.name}</span>
                    <span className="text-aomi-fg font-mono tabular-nums">
                      {usd(a.amount)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="text-aomi-muted flex items-center justify-between">
              <span>Your model provider</span>
              <span>None (would show for BYOK)</span>
            </div>
          </div>
          <span className="text-aomi-muted type-label">
            These tool and outcome fees also appear on the agents&apos; own
            builder statements as Aomi&apos;s take.
          </span>
        </div>
      )}
    </div>
  );
}
