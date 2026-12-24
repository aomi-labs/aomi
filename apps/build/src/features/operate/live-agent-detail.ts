import type {
  OperateAgentDetailResult,
  OperateAgentHealth,
  OperateLogEntry,
  OperateTransaction,
} from "@aomi-labs/deploy";
import type {
  AgentFixture,
  ChainFamily,
  LogRecord,
  TxRecord,
} from "./fixtures/types";
import type { TxStatus } from "./fixtures/types";
import {
  ago,
  formatCount,
  formatCredits,
  formatDate,
  formatMs,
  formatPercent,
  plural,
} from "@aomi-labs/widget/controls";
import { chainLabel } from "./format";

export type LiveAgentDetailPayload = {
  detail: OperateAgentDetailResult;
  health: OperateAgentHealth | null;
  transactions: OperateTransaction[];
  logs: OperateLogEntry[];
};

export type LiveAgentDetailView = {
  agent: AgentFixture;
};

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

function txStatus(status: string): TxStatus {
  if (["confirmed", "landed", "success"].includes(status)) return "confirmed";
  if (["submitted", "broadcast", "inflight"].includes(status))
    return "submitted";
  if (["failed", "rejected", "reverted", "expired"].includes(status))
    return "failed";
  return "created";
}

function transactionRow(tx: OperateTransaction, agent: string): TxRecord {
  const family: ChainFamily =
    tx.family === "svm" || (!tx.family && tx.slot) ? "svm" : "evm";
  return {
    id: tx.id,
    family,
    ts: tx.createdAt,
    time: new Date(tx.createdAt * 1000).toISOString(),
    agent,
    status: txStatus(tx.status),
    chain: chainLabel(tx),
    from: tx.fromAddress,
    fromLabel: tx.fromLabel ?? tx.fromAddress,
    to: tx.toAddress,
    toLabel: tx.toLabel ?? tx.toAddress,
    value: tx.value,
    valueUsd: tx.valueUsd ?? undefined,
    description: tx.description ?? tx.method ?? tx.externalTxId,
    hash: tx.txHash ?? undefined,
    block: tx.block ?? undefined,
    confirmations: tx.confirmations ?? undefined,
    gasUsed: tx.gasUsed ?? undefined,
    gasLimit: tx.gasLimit ?? undefined,
    effGasPrice: tx.effGasPrice ?? undefined,
    nonce: tx.nonce ?? undefined,
    slot: tx.slot ?? undefined,
    computeUnits: tx.computeUnits ?? undefined,
    computeLimit: tx.computeLimit ?? undefined,
    priorityFee: tx.priorityFee ?? undefined,
    txFee: tx.txFee ?? undefined,
    platformFee: tx.platformFee ?? undefined,
    method: tx.method ?? undefined,
    transfers: tx.transfers ?? undefined,
    revertReason: tx.revertReason ?? undefined,
    thread: "–",
    externalTxId: tx.externalTxId,
    explorer: tx.explorerUrl ?? undefined,
  };
}

function logRow(row: OperateLogEntry, agent: string): LogRecord {
  const date = new Date(row.occurredAt * 1000).toISOString();
  return {
    ts: row.occurredAt,
    day: date.slice(0, 10),
    at: `${date.slice(11, 16)} UTC`,
    agent,
    kind: row.kind === "invocation" ? "invocation" : "event",
    status: row.status === "error" || row.status === "ok" ? row.status : "info",
    summary: row.summary,
    tool: row.tool ?? undefined,
    durationMs: row.durationMs ?? undefined,
    thread: row.threadId ?? undefined,
    retries: row.retries ?? undefined,
    args: row.args ?? undefined,
    result: row.result ?? undefined,
    eventType: row.eventType,
  };
}

function toolsSummaryLabel(
  tools: Array<{ calls: number | null; errors: number | null }>,
): string {
  const calls = tools.every((row) => row.calls !== null)
    ? tools.reduce((sum, row) => sum + (row.calls ?? 0), 0)
    : null;
  const errors = tools.every((row) => row.errors !== null)
    ? tools.reduce((sum, row) => sum + (row.errors ?? 0), 0)
    : null;
  return [
    calls === null ? "– calls" : plural(calls, "call"),
    errors === null ? "– errors" : plural(errors, "error"),
  ].join(" · ");
}

export function liveAgentDetailView(
  payload: LiveAgentDetailPayload,
): LiveAgentDetailView {
  const detail = payload.detail;
  const activityWindow =
    detail.windowSeconds >= 86400 && detail.windowSeconds !== 86400
      ? `${detail.windowSeconds / 86400}d`
      : `${detail.windowSeconds / 3600}h`;

  const funnelValues = [
    detail.funnel.chats24h,
    detail.funnel.toolCalls24h,
    detail.funnel.txProposed24h,
    detail.funnel.txSubmitted24h,
    detail.funnel.txConfirmed24h,
  ];
  const funnelLabels = [
    "Chats",
    "Tool calls",
    "Tx proposed",
    "Tx submitted",
    "Tx confirmed",
  ];
  const funnel = funnelLabels.map((label, index) => ({
    label,
    value: funnelValues[index] ?? null,
  }));

  const transactions = payload.transactions.map((tx) =>
    transactionRow(tx, detail.agent.name),
  );
  const families = [...new Set(transactions.map((tx) => tx.family))];

  const health = payload.health?.metrics;
  const activeUsers = formatCount(detail.activeUsers24h);
  const credits24h = formatCredits(detail.credits.credits24h);
  const creditsPerTurn = formatCredits(detail.credits.creditsPerTurn24h);
  const p95 = finite(health?.p95LatencyMs)
    ? formatMs(health.p95LatencyMs)
    : "No samples";
  const healthWindow = health?.windowSeconds
    ? `${health.windowSeconds / 3600}h`
    : "24h";
  const inflight = finite(health?.inflightRequests)
    ? formatCount(health.inflightRequests)
    : "Unavailable";
  const chatErrors = finite(health?.errorRate)
    ? formatPercent(health.errorRate)
    : "No samples";
  const toolErrors = formatPercent(health?.toolErrorRate ?? null);
  const txFailures = formatPercent(health?.txErrorRate ?? null);

  const realTools = detail.tools.map((tool) => ({
    tool: tool.tool,
    calls: tool.calls,
    errors: tool.errors,
    errorRate: formatPercent(tool.errorRate),
    p95: formatMs(tool.p95Ms),
    last: tool.lastError
      ? `${tool.lastError.message ?? "error"} · ${ago(tool.lastError.occurredAt)}`
      : "–",
    bad: finite(tool.errorRate) && tool.errorRate >= 0.1,
  }));
  const chatsHourly = detail.hourly.chats ?? [];
  const toolCallsHourly = detail.hourly.toolCalls ?? [];
  const creditsDaily = detail.credits.creditsDaily.length
    ? {
        days: detail.credits.creditsDaily.map((row) => formatDate(row.day)),
        values: detail.credits.creditsDaily.map((row) => row.credits),
      }
    : { days: [], values: [] };

  const agent: AgentFixture = {
    meta: {
      name: detail.agent.name,
      agentId: detail.agent.agentId,
      families,
      releaseTag: detail.archive?.releaseTag ?? detail.agent.releaseTag,
      sdkVersion: detail.archive?.sdkVersion ?? detail.agent.sdkVersion,
      status:
        detail.agent.status === "healthy" ||
        detail.agent.status === "not_loaded" ||
        detail.agent.status === "inactive"
          ? detail.agent.status
          : "inactive",
      repo: detail.project?.repositoryLink || "–",
    },
    card: {
      requestsPerMinute: health?.requestsPerMinute ?? null,
      errorRate: health?.errorRate ?? null,
      p95LatencyMs: health?.p95LatencyMs ?? null,
      inflightRequests: health?.inflightRequests ?? null,
      chats24h: detail.funnel.chats24h,
      toolCalls24h: detail.funnel.toolCalls24h,
      transactions24h: health?.transactions24h ?? null,
      chatsHourly: detail.hourly.chats,
      toolCallsHourly: detail.hourly.toolCalls,
      transactionsHourly: detail.hourly.transactions,
      toolErrorRate: health?.toolErrorRate ?? null,
      txErrorRate: health?.txErrorRate ?? null,
      coldStartMs: detail.lifecycle.coldStartMs,
    },
    detail: {
      funnel,
      funnelNote: [
        `${formatCount(detail.activeUsers24h)} active users`,
        `${formatCount(detail.funnel.txReverted24h)} reverted`,
      ],
      kpis: [
        {
          label: "Active users",
          value: activeUsers,
          sub: activityWindow,
        },
        {
          label: "Credits",
          value: credits24h,
          sub: activityWindow,
        },
        {
          label: "Credits / turn",
          value: creditsPerTurn,
          sub: activityWindow,
        },
        {
          label: "P95 latency",
          value: p95,
          sub: healthWindow,
        },
        {
          label: "Inflight",
          value: inflight,
          sub: "Active turns now",
        },
        {
          label: "Chat errors",
          value: chatErrors,
          sub: healthWindow,
        },
        {
          label: "Tool errors",
          value: toolErrors,
          sub: healthWindow,
        },
        {
          label: "Tx failures",
          value: txFailures,
          sub: healthWindow,
        },
      ],
      chatsHourly,
      toolCallsHourly,
      p95Hourly: (detail.hourly.p95LatencyMs ?? []).map((value) =>
        value === null ? null : value / 1000,
      ),
      creditsDaily,
      tools: realTools,
      toolsSummary: toolsSummaryLabel(realTools),
      fees24h: "receipt fees shown per transaction",
      lifecycle: [
        ...(detail.archive
          ? [
              [
                "Archived binary size",
                detail.archive.binaryBytes == null
                  ? "Unavailable"
                  : `${detail.archive.binaryBytes.toLocaleString()} bytes`,
              ] as [string, string],
            ]
          : []),
        ["Cold start", formatMs(detail.lifecycle.coldStartMs)],
        ["Loaded instances", formatCount(detail.lifecycle.loads24h)],
        ["Evictions", formatCount(detail.lifecycle.evictions24h)],
      ],
      releases: (detail.archive?.deploys ?? []).map((deploy) => ({
        id: deploy.id,
        tag: deploy.tag,
        when: ago(deploy.at),
        current: false,
        note: deploy.sdkVersion
          ? `Archived · SDK ${deploy.sdkVersion}`
          : "Archived",
      })),
    },
    transactions,
    logs: payload.logs.map((row) => logRow(row, detail.agent.name)),
    statement: { revenue: [], charges: [], entries: [] },
  };

  return { agent };
}
