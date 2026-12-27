// Transactions table with etherscan-style row expansion. Submit-time fields
// render from today's payload; receipt fields (status detail, fee story,
// transfers, revert reason) light up when the confirmation watcher ships.
// EVM/SVM vocabulary flexes on the row's `family`.

import { Fragment, type ReactNode } from "react";
import { PAGE_LIST_MAX_HEIGHT } from "@/components/control-plane/list-panel";
import { ArrowSquareOutIcon } from "@aomi-labs/widget/icons";
import {
  aomiButton,
  dataTable,
  Menu,
  PageBar,
  PageTools,
  StatusPill,
  transactionState,
  formatCredits,
  formatDateTime,
  plural,
  shortAddress,
  CopyButton,
  Fold,
  FoldCaret,
} from "@aomi-labs/widget/controls";
import { chainLabel, valueLabel } from "./format";

type TxRow = Record<string, any>;

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5 py-1.5 sm:flex-row sm:gap-3">
      <dt className="text-aomi-muted type-meta w-44 shrink-0 sm:pt-0.5">
        {label}
      </dt>
      <dd className="type-row min-w-0 font-normal">{children}</dd>
    </div>
  );
}

function Mono({ children }: { children: React.ReactNode }) {
  return <span className="type-address break-all">{children}</span>;
}

/** The state, and for one that landed how deep it is. */
function statusDetail(tx: TxRow): string {
  const { label } = transactionState(String(tx.status));
  if (tx.status !== "confirmed") return label;
  if (tx.family === "svm")
    return tx.slot != null ? `${label} · slot ${tx.slot}` : label;
  return tx.confirmations != null
    ? `${label} · ${tx.confirmations} confirmations`
    : label;
}

function TxDetail({ tx }: { tx: TxRow }) {
  const svm = tx.family === "svm";
  const payout = tx.kind === "partner_payout";
  return (
    <div className="bg-aomi-surface grid gap-x-8 px-4 py-4 lg:grid-cols-[1fr_360px]">
      {/* Onchain facts */}
      <dl className="divide-aomi-border divide-y">
        <Field label={svm ? "Signature" : "Transaction hash"}>
          {tx.txHash ? (
            <>
              <Mono>{tx.txHash}</Mono>
              <CopyButton
                value={String(tx.txHash)}
                label="Copy transaction hash"
              />
            </>
          ) : (
            <span className="text-aomi-muted type-row font-normal">
              not yet submitted — awaiting wallet signature
            </span>
          )}
        </Field>
        <Field label="Status">
          <StatusPill tone={transactionState(String(tx.status)).tone}>
            {statusDetail(tx)}
          </StatusPill>
          {tx.revertReason ? (
            <div className="bg-aomi-danger-tint text-aomi-danger rounded-control type-meta mt-1.5 px-2.5 py-1.5">
              {tx.revertReason}
            </div>
          ) : null}
        </Field>
        {tx.block || tx.slot ? (
          <Field label={svm ? "Slot" : "Block"}>
            <Mono>{tx.block ?? tx.slot}</Mono>
            <span className="text-aomi-muted type-meta ml-2">
              {formatDateTime(tx.createdAt)}
            </span>
          </Field>
        ) : null}
        <Field label={payout ? "Payer" : "From"}>
          {tx.fromAddress ? (
            <>
              <Mono>{tx.fromAddress}</Mono>
              <CopyButton value={String(tx.fromAddress)} label="Copy sender" />
            </>
          ) : (
            <span className="text-aomi-muted type-meta">not recorded</span>
          )}
          {tx.fromLabel ? (
            <span className="text-aomi-muted type-meta ml-2">
              ({tx.fromLabel})
            </span>
          ) : null}
        </Field>
        <Field label={svm ? "Program" : "Interacted with (To)"}>
          <Mono>{tx.toAddress}</Mono>
          <CopyButton
            value={String(tx.toAddress ?? "")}
            label="Copy recipient"
          />
          {tx.toLabel ? (
            <span className="text-aomi-muted type-meta ml-2">
              ({tx.toLabel})
            </span>
          ) : null}
        </Field>
        {Array.isArray(tx.transfers) && tx.transfers.length ? (
          <Field label={svm ? "Token transfers" : "ERC-20 transfers"}>
            <div className="space-y-1">
              {tx.transfers.map((transfer: string) => (
                <div key={transfer} className="type-address">
                  {transfer}
                </div>
              ))}
            </div>
          </Field>
        ) : null}
        <Field label={payout ? "Settlement amount" : "Value"}>
          <span className="font-medium">{valueLabel(tx.value)}</span>
          {tx.valueUsd ? (
            <span className="text-aomi-muted type-meta ml-2">
              {tx.valueUsd}
            </span>
          ) : null}
        </Field>
        {tx.txFee ? (
          <Field label="Transaction fee">
            <span className="font-medium">{tx.txFee}</span>
            <span className="text-aomi-muted type-meta ml-2">
              {svm
                ? [
                    tx.computeUnits &&
                      `${tx.computeUnits} CU of ${tx.computeLimit ?? "–"}`,
                    tx.priorityFee && `priority ${tx.priorityFee}`,
                  ]
                    .filter(Boolean)
                    .join(" · ")
                : [
                    tx.gasUsed &&
                      `${tx.gasUsed} gas used of ${tx.gasLimit ?? "–"}`,
                    tx.effGasPrice,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
            </span>
          </Field>
        ) : null}
        {tx.platformFee ? (
          <Field label="Platform fee">
            <span className="font-medium">{tx.platformFee}</span>
          </Field>
        ) : null}
        {tx.nonce != null && !svm ? (
          <Field label="Nonce">
            <Mono>{tx.nonce}</Mono>
          </Field>
        ) : null}
        {tx.method ? (
          <Field label={svm ? "Instruction" : "Method"}>
            <Mono>{tx.method}</Mono>
          </Field>
        ) : null}
        {tx.calldataPreview ? (
          <Field label={svm ? "Instruction data" : "Calldata"}>
            <div className="border-aomi-border bg-aomi-raised rounded-control max-h-20 overflow-y-auto border px-2.5 py-2">
              <Mono>{tx.calldataPreview}</Mono>
            </div>
          </Field>
        ) : null}
      </dl>

      {/* Agent context — what no explorer can show */}
      <div className="mt-4 lg:mt-0">
        <div className="border-aomi-border bg-aomi-raised rounded-card overflow-hidden border">
          <div
            className={`${dataTable.head} ${dataTable.headRow} border-aomi-border border-b`}
          >
            {payout ? "Partner payment context" : "Agent context"}
          </div>
          <dl className="px-3 py-2">
            <Field label="Agent">
              <span className="font-medium">{tx.agent}</span>
            </Field>
            {payout ? (
              <>
                <Field label="Ledger scope">
                  <span className="text-aomi-muted type-meta">
                    May cover several calls
                  </span>
                </Field>
                <Field label="Credits cleared">
                  <span className="tabular-nums">
                    {formatCredits(tx.payment?.credits ?? 0)}
                  </span>
                </Field>
              </>
            ) : (
              <Field label="User intent">
                {/* Privacy ruling: intent-level content is never shown to builders. */}
                <span className="text-aomi-muted type-meta">
                  hidden · user privacy
                </span>
              </Field>
            )}
            <Field label="External tx id">
              <Mono>{tx.externalTxId}</Mono>
            </Field>
          </dl>
        </div>
        {tx.explorerUrl ? (
          <a
            href={String(tx.explorerUrl)}
            target="_blank"
            rel="noreferrer"
            className={aomiButton({ className: "mt-2 w-full" })}
          >
            View on explorer <ArrowSquareOutIcon className="size-3.5" />
          </a>
        ) : null}
      </div>
    </div>
  );
}

export function TransactionStatus({ status }: { status: string }) {
  const { label, tone } = transactionState(status);
  return <StatusPill tone={tone}>{label}</StatusPill>;
}

export function TransactionRows({
  repository,
  onClearRepository,
  rows,
  agents,
  agentFilter,
  onAgentFilterChange,
  openId,
  onToggle,
}: {
  /** The page's repository filter. */
  repository?: ReactNode;
  /** Set while it is filtered by one. */
  onClearRepository?: () => void;
  rows: TxRow[];
  agents: string[];
  agentFilter: string | null;
  onAgentFilterChange: (agent: string | null) => void;
  openId: string | null;
  onToggle: (id: string | null) => void;
}) {
  const visible = rows.filter((tx) => !agentFilter || tx.agent === agentFilter);
  // A column empty for every row shown is left out, so the table fits.
  const show = {
    to: visible.some((tx) => Boolean(tx.toAddress)),
    value: visible.some((tx) => valueLabel(tx.value) !== "–"),
    description: visible.some((tx) => Boolean(tx.description)),
  };
  const columns =
    7 + Number(show.to) + Number(show.value) + Number(show.description);
  return (
    <div className="space-y-3">
      <PageBar>
        <PageTools
          onClear={
            agentFilter || onClearRepository
              ? () => {
                  onClearRepository?.();
                  onAgentFilterChange(null);
                }
              : undefined
          }
        >
          <span className="text-aomi-muted type-meta mr-auto">
            {plural(visible.length, "record")}
          </span>
          {repository}
          <Menu
            label="Filter by agent"
            value={agentFilter ?? ""}
            onChange={(agent) => onAgentFilterChange(agent || null)}
            options={[
              { id: "", label: "All agents" },
              ...agents.map((agent) => ({ id: agent, label: agent })),
            ]}
          />
        </PageTools>
      </PageBar>
      <div
        role="region"
        aria-label="Transactions list"
        tabIndex={0}
        className={`${dataTable.frame} ${PAGE_LIST_MAX_HEIGHT} focus-visible:ring-aomi-ring overflow-y-auto overscroll-contain outline-none focus-visible:ring-2`}
      >
        <table
          className={`${dataTable.table} table-fixed ${columns === 10 ? "min-w-[1180px]" : "min-w-[720px]"}`}
        >
          <thead className={`${dataTable.head} sticky top-0 z-10`}>
            <tr>
              <th className={`${dataTable.th} w-40`}>Time</th>
              <th className={`${dataTable.th} w-40`}>Agent</th>
              <th className={`${dataTable.th} w-28`}>Status</th>
              <th className={`${dataTable.th} w-28`}>Network</th>
              <th className={`${dataTable.th} w-28`}>From</th>
              {show.to ? <th className={`${dataTable.th} w-28`}>To</th> : null}
              {show.value ? (
                <th className={`${dataTable.th} w-24 text-right`}>Value</th>
              ) : null}
              {show.description ? (
                <th className={dataTable.th}>Description</th>
              ) : null}
              <th className={`${dataTable.th} w-28`}>Hash</th>
              <th
                className={`${dataTable.th} bg-aomi-surface sticky right-0 w-12`}
              />
            </tr>
          </thead>
          <tbody className={dataTable.body}>
            {visible.map((tx) => {
              const open = openId === tx.id;
              return (
                <Fragment key={tx.id}>
                  <tr
                    onClick={() => onToggle(open ? null : String(tx.id))}
                    className={`${dataTable.rowInteractive} group`}
                  >
                    <td
                      className={`${dataTable.td} text-aomi-muted whitespace-nowrap`}
                    >
                      {formatDateTime(tx.createdAt)}
                    </td>
                    <td className={`${dataTable.td} min-w-0`}>
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate" title={tx.agent}>
                          {tx.agent}
                        </span>
                        {tx.kind === "partner_payout" ? (
                          <StatusPill aria-label="Partner payout">
                            Payout
                          </StatusPill>
                        ) : null}
                      </div>
                    </td>
                    <td className={dataTable.td}>
                      <TransactionStatus status={String(tx.status ?? "")} />
                    </td>
                    <td
                      className={`${dataTable.td} truncate whitespace-nowrap`}
                      title={chainLabel(tx)}
                    >
                      {chainLabel(tx)}
                    </td>
                    <td
                      className={`${dataTable.td} type-address max-w-36 truncate`}
                      title={String(tx.fromAddress ?? "")}
                    >
                      {shortAddress(tx.fromAddress ?? "")}
                    </td>
                    {show.to ? (
                      <td
                        className={`${dataTable.td} type-address max-w-36 truncate`}
                        title={String(tx.toAddress ?? "")}
                      >
                        {shortAddress(tx.toAddress ?? "")}
                      </td>
                    ) : null}
                    {show.value ? (
                      <td
                        className={`${dataTable.td} text-right whitespace-nowrap tabular-nums`}
                      >
                        {valueLabel(tx.value)}
                      </td>
                    ) : null}
                    {show.description ? (
                      <td
                        className={`${dataTable.td} type-meta max-w-56 truncate`}
                        title={String(tx.description ?? "")}
                      >
                        {tx.description ? String(tx.description) : "–"}
                      </td>
                    ) : null}
                    <td
                      className={`${dataTable.td} type-address max-w-36 truncate`}
                      title={String(tx.txHash ?? "")}
                    >
                      {tx.txHash ? shortAddress(tx.txHash) : "–"}
                    </td>
                    <td
                      className={`${dataTable.td} bg-aomi-raised group-hover:bg-aomi-hover sticky right-0 transition-colors`}
                    >
                      {/* The row's click, for the keyboard; it stays in view when
                          the table scrolls sideways. */}
                      <button
                        type="button"
                        aria-label="Details"
                        aria-expanded={open}
                        className="rounded-chip block"
                      >
                        <FoldCaret open={open} />
                      </button>
                    </td>
                  </tr>
                  <tr className={open ? undefined : "border-0"}>
                    <td colSpan={columns} className="p-0">
                      <Fold open={open}>
                        <TxDetail tx={tx} />
                      </Fold>
                    </td>
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
