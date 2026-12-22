// Partner payment ledger on the Usage page: what each priced tool costs, who
// the beneficiary is, and the accrue → settle trail. Settlement is reconciled
// at recipient-bucket scope, so one receipt can clear fees from several agents.

import { ArrowSquareOutIcon } from "@aomi-labs/widget/icons";
import { dataTable, EmptyState } from "@aomi-labs/widget/controls";
import { Card } from "./table";
import {
  caipChainLabel,
  plural,
  secondsLabel,
  truncateAddress,
  usdLabel,
} from "./format";

type Row = Record<string, any>;

function eventLabel(event: Row): string {
  return event.kind === "settlement_confirmed"
    ? "Settlement confirmed"
    : "Fee accrued";
}

function SummaryTiles({
  summary,
  toolCount,
}: {
  summary: Row;
  toolCount: number;
}) {
  const settlements = Number(summary.settlements ?? 0);
  const tiles = [
    {
      label: "Priced calls",
      value: Number(summary.pricedCalls ?? 0).toLocaleString(),
      sub: plural(toolCount, "configured tool"),
      valueClass: "text-aomi-fg",
    },
    {
      label: "Accrued",
      value: usdLabel(summary.accruedUsd),
      sub: `${Number(summary.accruedCredits ?? 0).toFixed(2)} credits · statement period`,
      valueClass: "text-aomi-fg",
    },
    {
      label: "Settled",
      value: usdLabel(summary.settledUsd),
      sub: `${plural(settlements, "receipt")} · statement period`,
      valueClass: "text-aomi-fg",
    },
    {
      label: "Current outstanding",
      value: usdLabel(summary.outstandingUsd),
      sub: "all periods · recipient bucket",
      valueClass:
        Number(summary.outstandingUsd ?? 0) > 0
          ? "text-aomi-warning"
          : "text-aomi-success",
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      {tiles.map((tile) => (
        <div
          key={tile.label}
          className="border-aomi-border bg-aomi-raised rounded-card border px-4 py-3"
        >
          <div className="text-aomi-muted type-meta">{tile.label}</div>
          <div className={`type-section-page font-mono tabular-nums ${tile.valueClass}`}>
            {tile.value}
          </div>
          <div className="text-aomi-muted type-meta">{tile.sub}</div>
        </div>
      ))}
    </div>
  );
}

function ConfiguredPrices({ resources }: { resources: Row[] }) {
  return (
    <Card title="Configured prices">
      <table className={dataTable.table}>
          <thead className={dataTable.head}>
            <tr>
              <th className={dataTable.th}>Tool</th>
              <th className={dataTable.th}>Price</th>
              <th className={dataTable.th}>Beneficiary</th>
              <th className={dataTable.th}>Observed</th>
            </tr>
          </thead>
          <tbody className={dataTable.body}>
            {resources.map((resource, index) => (
              <tr key={`${resource.agentId}-${resource.tool}-${index}`}>
                <td className={dataTable.td}>
                  <div className="type-address">{resource.tool}</div>
                  <div className="text-aomi-muted type-meta">{resource.agent}</div>
                </td>
                <td className={`${dataTable.td} whitespace-nowrap type-address`}>
                  {Number(resource.flatCredits ?? 0).toFixed(2)} credits
                  <div className="text-aomi-muted">
                    {usdLabel(resource.flatUsd)} / success
                  </div>
                </td>
                <td className={dataTable.td}>
                  <div
                    className="type-address"
                    title={resource.recipient ?? ""}
                  >
                    {truncateAddress(resource.recipient)}
                  </div>
                  <div className="text-aomi-muted type-meta">
                    {caipChainLabel(resource.chain)}
                  </div>
                </td>
                <td className={`${dataTable.td} type-meta`}>
                  {plural(Number(resource.observedCalls ?? 0), "call")}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
    </Card>
  );
}

function PaymentActivity({ events }: { events: Row[] }) {
  return (
    <Card title="Payment activity">
      <table className={dataTable.table}>
          <thead className={dataTable.head}>
            <tr>
              <th className={dataTable.th}>Time</th>
              <th className={dataTable.th}>Event</th>
              <th className={dataTable.th}>Amount</th>
              <th className={dataTable.th}>Receipt</th>
            </tr>
          </thead>
          <tbody className={dataTable.body}>
            {events.map((event) => (
              <tr key={event.id}>
                <td className={`${dataTable.td} text-aomi-muted whitespace-nowrap type-meta font-mono`}>
                  {secondsLabel(event.occurredAt)}
                </td>
                <td className={dataTable.td}>
                  <div className="type-meta">{eventLabel(event)}</div>
                  <div className="text-aomi-muted type-meta">
                    {event.agent ?? truncateAddress(event.recipient)}
                  </div>
                </td>
                <td className={`${dataTable.td} whitespace-nowrap type-address`}>
                  {usdLabel(event.usd)}
                  <div className="text-aomi-muted">
                    {Number(event.credits ?? 0).toFixed(2)} credits
                  </div>
                </td>
                <td className={`${dataTable.td} type-address`}>
                  <Receipt event={event} />
                </td>
              </tr>
            ))}
            {!events.length ? (
              <tr>
                <td colSpan={4} className="p-0">
                  <EmptyState
                    compact
                    title="No payment activity yet"
                    description="Pricing is live. Payment activity appears after a successful priced call."
                  />
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
    </Card>
  );
}

function Receipt({ event }: { event: Row }) {
  if (!event.receiptId) return <>—</>;
  const label = truncateAddress(event.receiptId);
  if (!event.explorerUrl) return <>{label}</>;
  return (
    <a
      href={event.explorerUrl}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 hover:underline"
    >
      {label}
      <ArrowSquareOutIcon className="size-3" aria-hidden />
    </a>
  );
}

export function PartnerPayments({
  payments,
  period,
}: {
  payments: Row;
  period?: string;
}) {
  const summary: Row = payments.summary ?? {};
  const resources: Row[] = payments.resources ?? [];
  const events: Row[] = payments.events ?? [];
  if (!resources.length && !events.length) return null;
  return (
    <div id="partner-payments" className="scroll-mt-4 space-y-3">
      <div>
        <div className="flex items-center justify-between gap-3">
          <div className="text-aomi-fg type-row font-normal">
            Partner payments
          </div>
          {period ? (
            <div className="text-aomi-muted type-meta">Statement · {period}</div>
          ) : null}
        </div>
        <p className="text-aomi-muted mt-1 type-meta leading-5">
          Partner payments are liabilities owed to tool beneficiaries, not
          builder revenue. Settlements are reconciled at recipient-bucket scope
          because one receipt can clear fees from more than one agent. Accrued
          and settled cover this statement; current outstanding is the live
          balance across all periods.
        </p>
      </div>
      <SummaryTiles summary={summary} toolCount={resources.length} />
      <div className="grid gap-4 xl:grid-cols-2">
        <ConfiguredPrices resources={resources} />
        <PaymentActivity events={events} />
      </div>
    </div>
  );
}
