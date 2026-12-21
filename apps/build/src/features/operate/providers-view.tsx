import { buildFetch } from "@/lib/session-expiry";
// The global Providers page: builder-owned LLM model keys, provider-centric.
// One flat card per provider (header + divide-y key rows). Each key row is an
// accordion: click to expand an inline panel with key metadata, agent
// assignment, and rotate/remove flows. Key material is write-only — only the
// stored prefix is ever shown.
//
// Styling uses the shared recipes: rounded-card provider cards, the shared
// table (`dataTable`), borderless `StatusPill`s for state, `aomiButton` for
// every action (soft-black commit, quiet danger entry, danger-fill commit).

import type { OperableAgent } from "@aomi-labs/deploy";
import { cn } from "@aomi-labs/widget";
import { aomiButton, dataTable, StatusPill } from "@aomi-labs/widget/controls";
import { CaretDownIcon, CheckIcon, PlusIcon } from "@aomi-labs/widget/icons";
import { ListGroup, SectionHeader } from "@aomi-labs/widget/host-composition";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useGitHubSession } from "@/components/control-plane/github-session-context";
import { LoadingPanel } from "@/components/control-plane/state-panels";
import {
  buildQueryKeys,
  buildQueryStaleTime,
  githubAccountKey,
} from "@/lib/query-keys";
import { modelKeysFetch } from "@/features/operate/client";
import { API_PATHS } from "@/lib/api-paths";
import { readJsonResponse } from "@/lib/request-retry";
import { PageHeader, pageFrame } from "@/components/control-plane/page";

export const PROVIDERS = ["openai", "anthropic", "openrouter"] as const;
export type Provider = (typeof PROVIDERS)[number];

export const PROVIDER_LABELS: Record<Provider, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  openrouter: "OpenRouter",
};

export type ModelKeyUsage = {
  tokens?: number;
  costUsd?: number;
};

export type ModelKeyAgentUsage = {
  agentId: number;
  inputTokens: number;
  outputTokens: number;
  costCredits: number;
  turns: number;
};

export type ModelKey = {
  id: number;
  provider: string;
  label: string | null;
  keyPrefix: string;
  createdAt: number;
  updatedAt: number;
  agentIds: number[];
  grants?: { agentId: number; keyId: number; modelIds: "*" | string[] }[];
  /** Wire form from the Build server: all-time funded-turn sums per agent. */
  usageByAgent?: ModelKeyAgentUsage[];
  /** agentId -> usage, derived from `usageByAgent` on load. */
  usage?: Record<number, ModelKeyUsage>;
};

const USD_PER_CREDIT = 0.01;

export function withUsage(key: ModelKey): ModelKey {
  const rows = key.usageByAgent ?? [];
  if (rows.length === 0) return key;
  const usage: Record<number, ModelKeyUsage> = {};
  for (const row of rows) {
    usage[row.agentId] = {
      tokens: row.inputTokens + row.outputTokens,
      costUsd: row.costCredits * USD_PER_CREDIT,
    };
  }
  return { ...key, usage };
}

export type ProvidersPayload = {
  /** The agents a key can fund. */
  agents?: OperableAgent[];
  keys?: ModelKey[];
};

export function keyDisplayName(key: ModelKey): string {
  return key.label?.trim() || `${key.keyPrefix}…`;
}

function formatTs(ts?: number | null): string {
  if (!ts) return "—";
  return new Date(ts * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatTokens(count: number): string {
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
  if (count >= 1_000) return `${Math.round(count / 1_000)}K`;
  return String(count);
}

const tokensCell = (count?: number) =>
  count === undefined ? "—" : formatTokens(count);
const costCell = (usd?: number) =>
  usd === undefined ? "—" : `$${usd.toFixed(2)}`;

function sumUsage(
  options: AgentOption[],
  usage: ModelKey["usage"],
): { tokens?: number; costUsd?: number } {
  const total: { tokens?: number; costUsd?: number } = {};
  for (const option of options) {
    const entry = usage?.[option.agentId];
    if (entry?.tokens !== undefined)
      total.tokens = (total.tokens ?? 0) + entry.tokens;
    if (entry?.costUsd !== undefined)
      total.costUsd = (total.costUsd ?? 0) + entry.costUsd;
  }
  return total;
}

type AgentOption = {
  ready?: boolean;
  agentId: number;
  name: string;
  slug: string;
};

function agentOptions(agents: OperableAgent[]): AgentOption[] {
  return agents.map((agent) => ({
    ready: agent.ready,
    agentId: agent.id,
    name: agent.label,
    slug: agent.slug,
  }));
}

const COMMIT_BTN = aomiButton({ variant: "primary" });
const REPAIR_BTN = aomiButton({ size: "sm" });
const OUTLINE_BTN = aomiButton({ size: "sm" });
const GHOST_BTN = aomiButton({ variant: "ghost" });
const DANGER_BTN = aomiButton({ variant: "danger-fill" });
const INPUT =
  "bg-aomi-raised text-aomi-fg placeholder:text-aomi-muted h-8 rounded-control border border-aomi-border px-2.5 type-control";

function StatusBadge({ agentCount }: { agentCount: number }) {
  return agentCount > 0 ? (
    <StatusPill tone="neutral">
      Assigned · {agentCount} agent{agentCount === 1 ? "" : "s"}
    </StatusPill>
  ) : (
    <StatusPill>Unassigned</StatusPill>
  );
}

function CheckboxGlyph({ checked }: { checked: boolean }) {
  return (
    <span
      aria-hidden
      className={cn(
        "rounded-check flex size-4 shrink-0 items-center justify-center border transition-colors",
        checked
          ? "bg-aomi-accent text-aomi-bg border-transparent"
          : "border-aomi-muted-soft bg-transparent",
      )}
    >
      {checked ? <CheckIcon className="size-3" /> : null}
    </span>
  );
}

function FundingSummary({
  keyRow,
  options,
  fundedNames,
  rotateDisabled,
  onRotate,
  removeDisabled,
  onRemove,
}: {
  keyRow: ModelKey;
  options: AgentOption[];
  fundedNames: string[];
  rotateDisabled: boolean;
  onRotate: () => void;
  removeDisabled: boolean;
  onRemove: () => void;
}) {
  const total = sumUsage(options, keyRow.usage);
  const agentCount = fundedNames.length;
  const rotated = keyRow.updatedAt > keyRow.createdAt;

  return (
    <section className="border-aomi-border bg-aomi-surface rounded-card overflow-hidden border">
      <div className="px-3.5 py-3">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span
                aria-hidden
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  agentCount > 0 ? "bg-aomi-success" : "bg-aomi-muted",
                )}
              />
              <h3 className="type-meta font-medium">
                {agentCount > 0
                  ? `Assigned to ${agentCount} agent${agentCount === 1 ? "" : "s"}`
                  : "No visible agents assigned"}
              </h3>
            </div>
            <p className="text-aomi-muted type-meta mt-1 max-w-2xl leading-relaxed">
              {agentCount > 0 ? (
                <>
                  Provider spend for{" "}
                  <span className="text-aomi-fg">{fundedNames.join(", ")}</span>{" "}
                  routes through this key, so their users aren&apos;t charged
                  model cost.
                </>
              ) : (
                <>
                  Assign an agent below to route its provider spend through this
                  key and waive model cost for its users.
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              disabled={rotateDisabled}
              onClick={onRotate}
              className={REPAIR_BTN}
            >
              Rotate
            </button>
            <button
              type="button"
              disabled={removeDisabled}
              onClick={onRemove}
              className={aomiButton({ variant: "danger", size: "sm" })}
            >
              Remove
            </button>
          </div>
        </div>
      </div>

      <dl className="border-aomi-border grid grid-cols-3 divide-x border-y">
        <div className="bg-aomi-raised px-3 py-2.5">
          <dt className="text-aomi-muted type-eyebrow">Assigned agents</dt>
          <dd className="text-aomi-fg type-section mt-0.5 font-mono font-medium tabular-nums">
            {agentCount}
          </dd>
        </div>
        <div className="bg-aomi-raised px-3 py-2.5">
          <dt className="text-aomi-muted type-eyebrow">Tokens sponsored</dt>
          <dd className="text-aomi-fg type-section mt-0.5 font-mono font-medium tabular-nums">
            {tokensCell(total.tokens)}
          </dd>
        </div>
        <div className="bg-aomi-raised px-3 py-2.5">
          <dt className="text-aomi-muted type-eyebrow">Provider spend</dt>
          <dd className="text-aomi-fg type-section mt-0.5 font-mono font-medium tabular-nums">
            {costCell(total.costUsd)}
          </dd>
        </div>
      </dl>

      <div className="text-aomi-muted type-label flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-2">
        <span className="font-mono">{keyRow.keyPrefix}…</span>
        <span>Added {formatTs(keyRow.createdAt)}</span>
        {rotated ? <span>Rotated {formatTs(keyRow.updatedAt)}</span> : null}
        <span className="ml-auto">Usage totals · all time</span>
      </div>
    </section>
  );
}

function AgentsTable({
  keyRow,
  options,
  fundedBy,
  checked,
  onToggle,
}: {
  keyRow: ModelKey;
  options: AgentOption[];
  fundedBy: Map<number, ModelKey[]>;
  checked: Set<number>;
  onToggle: (agentId: number, isChecked: boolean) => void;
}) {
  const total = sumUsage(options, keyRow.usage);
  return (
    <div className={dataTable.frame}>
      <table className={cn(dataTable.table, "min-w-[640px] table-fixed")}>
        <thead className={dataTable.head}>
          <tr>
            <th className={dataTable.th}>Agent</th>
            <th className={dataTable.th}>ID</th>
            <th className={dataTable.th}>Funded by</th>
            <th className={cn(dataTable.th, "text-right")}>Tokens</th>
            <th className={cn(dataTable.th, "text-right")}>Cost</th>
          </tr>
        </thead>
        <tbody className={dataTable.body}>
          {options.map((option) => {
            const isChecked = checked.has(option.agentId);
            const holders = fundedBy.get(option.agentId) ?? [];
            return (
              <tr
                key={option.agentId}
                className="hover:bg-aomi-hover transition-colors"
              >
                <td className={dataTable.td}>
                  <label className="flex cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={isChecked}
                      onChange={(event) =>
                        onToggle(option.agentId, event.target.checked)
                      }
                    />
                    <CheckboxGlyph checked={isChecked} />
                    <span className="text-aomi-fg truncate">{option.name}</span>
                  </label>
                </td>
                <td
                  className={cn(
                    dataTable.td,
                    "text-aomi-muted type-meta truncate",
                  )}
                >
                  {option.slug}
                </td>
                <td className={cn(dataTable.td, "type-meta")}>
                  <span className="text-aomi-muted">
                    {holders.length
                      ? holders
                          .map((key) =>
                            key.id === keyRow.id
                              ? "This key"
                              : keyDisplayName(key),
                          )
                          .join(", ")
                      : "—"}
                  </span>
                </td>
                <td
                  className={cn(
                    dataTable.td,
                    "text-aomi-muted type-address text-right whitespace-nowrap",
                  )}
                >
                  {tokensCell(keyRow.usage?.[option.agentId]?.tokens)}
                </td>
                <td
                  className={cn(
                    dataTable.td,
                    "text-aomi-muted type-address text-right whitespace-nowrap",
                  )}
                >
                  {costCell(keyRow.usage?.[option.agentId]?.costUsd)}
                </td>
              </tr>
            );
          })}
        </tbody>
        <tfoot className="border-aomi-border bg-aomi-surface border-t">
          <tr>
            <td className={cn(dataTable.td, "text-aomi-fg font-medium")}>
              Total
            </td>
            <td />
            <td />
            <td
              className={cn(
                dataTable.td,
                "text-aomi-fg type-address text-right font-medium",
              )}
            >
              {tokensCell(total.tokens)}
            </td>
            <td
              className={cn(
                dataTable.td,
                "text-aomi-fg type-address text-right font-medium",
              )}
            >
              {costCell(total.costUsd)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

function KeyCheck({ row, agents }: { row: ModelKey; agents: AgentOption[] }) {
  const [target, setTarget] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const eligible = agents.filter(
    (agent) => row.agentIds.includes(agent.agentId) && agent.ready === true,
  );
  const selected = eligible.find((agent) => String(agent.agentId) === target);
  const routes =
    row.grants?.find((grant) => grant.agentId === selected?.agentId)
      ?.modelIds ?? "*";
  const validModel =
    routes === "*"
      ? model.startsWith(row.provider + ":") && !!model.split(":")[1]?.trim()
      : routes.includes(model);
  const example =
    row.provider === "openai"
      ? "openai:gpt-6.1-sol"
      : row.provider === "anthropic"
        ? "anthropic:claude-haiku-5-5"
        : "openrouter:google/gemini-3-flash-preview";
  async function check(funded: boolean) {
    setBusy(true);
    setResult("");
    try {
      const response = await buildFetch(
        API_PATHS.build.operate.modelKeys + "/test",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            keyId: row.id,
            ...(funded && selected
              ? { agentId: selected.agentId, modelId: model.trim() }
              : {}),
          }),
        },
      );
      const data = await readJsonResponse<{
        verified: boolean;
        funded: boolean;
      }>(response, "Provider check failed");
      if (!data.verified || (funded && !data.funded))
        throw new Error("Provider did not confirm the requested check.");
      setResult(
        funded
          ? "Funded inference succeeded."
          : "Provider accepted this credential.",
      );
    } catch (error) {
      setResult(
        error instanceof Error ? error.message : "Provider check failed.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2">
      <button
        type="button"
        className={OUTLINE_BTN}
        disabled={busy}
        onClick={() => void check(false)}
      >
        Test key
      </button>
      {!eligible.length && row.agentIds.length > 0 && (
        <p className="type-meta">
          A funded test needs a saved assignment to a ready agent.
        </p>
      )}
      {eligible.length > 0 && (
        <details>
          <summary className="type-control cursor-pointer">
            Test an assigned agent
          </summary>
          <p className="type-meta my-2">
            Send one short request using a saved grant. Your provider may charge
            for this test.
          </p>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Funded agent"
              className={INPUT}
              disabled={busy}
              value={target}
              onChange={(e) => {
                setTarget(e.target.value);
                setModel("");
                setResult("");
              }}
            >
              <option value="">Choose agent</option>
              {eligible.map((agent) => (
                <option key={agent.agentId} value={agent.agentId}>
                  {agent.slug}
                </option>
              ))}
            </select>
            {routes === "*" ? (
              <input
                className={INPUT}
                disabled={busy}
                aria-label="Model route"
                placeholder={example}
                value={model}
                onChange={(e) => {
                  setModel(e.target.value);
                  setResult("");
                }}
              />
            ) : (
              <select
                className={INPUT}
                aria-label="Model route"
                disabled={busy}
                value={model}
                onChange={(e) => {
                  setModel(e.target.value);
                  setResult("");
                }}
              >
                <option value="">Choose a covered model</option>
                {routes.map((route) => (
                  <option key={route}>{route}</option>
                ))}
              </select>
            )}
            <button
              type="button"
              className={OUTLINE_BTN}
              disabled={busy || !selected || !validModel}
              onClick={() => void check(true)}
            >
              Run paid test
            </button>
          </div>
        </details>
      )}
      <p role="status" className="type-meta break-words">
        {busy ? "Checking provider…" : result}
      </p>
    </div>
  );
}

function KeyRow({
  keyRow,
  options,
  fundedBy,
  onGrants,
  onRotate,
  onRemove,
  busy,
}: {
  keyRow: ModelKey;
  options: AgentOption[];
  fundedBy: Map<number, ModelKey[]>;
  onGrants: (
    key: ModelKey,
    agentIds: number[],
    modelIds: "*" | string[],
  ) => Promise<void>;
  onRotate: (key: ModelKey, material: string) => Promise<void>;
  onRemove: (key: ModelKey) => Promise<void>;
  busy: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState<Set<number>>(
    () => new Set(keyRow.agentIds),
  );
  const savedModels = keyRow.grants?.[0]?.modelIds ?? "*";
  const savedCoverage = Array.isArray(savedModels)
    ? savedModels.join(", ")
    : savedModels;
  const [coverage, setCoverage] = useState(savedCoverage);
  const [flow, setFlow] = useState<"rotate" | "remove" | null>(null);
  const [material, setMaterial] = useState("");

  useEffect(() => {
    setChecked(new Set(keyRow.agentIds));
    setCoverage(savedCoverage);
  }, [keyRow.agentIds, savedCoverage]);

  const dirty =
    coverage !== savedCoverage ||
    checked.size !== keyRow.agentIds.length ||
    keyRow.agentIds.some((id) => !checked.has(id));
  const unresolved = keyRow.agentIds.filter(
    (id) => !options.some((option) => option.agentId === id),
  );
  const agentCount = keyRow.agentIds.length - unresolved.length;
  const pendingRemoval = unresolved.filter((id) => !checked.has(id));
  const models = coverage
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const validCoverage =
    models.length > 0 && (!models.includes("*") || coverage.trim() === "*");
  /** Names of the agents this key funds, so the closed row answers
   *  "which ones?" without being expanded. */
  const fundedNames = useMemo(
    () =>
      options
        .filter((option) => keyRow.agentIds.includes(option.agentId))
        .map((option) => option.name),
    [options, keyRow.agentIds],
  );

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setFlow(null);
          setMaterial("");
          setChecked(new Set(keyRow.agentIds));
          setCoverage(savedCoverage);
        }}
        aria-expanded={open}
        className="hover:bg-aomi-hover flex w-full items-center gap-3 px-4 py-3 text-left transition-colors"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-aomi-fg type-row truncate font-mono font-normal">
              {keyDisplayName(keyRow)}
            </span>
            {/* The prefix is identity, so it sits with the name — but only
                when a label exists, else it would just repeat the name. */}
            {keyRow.label?.trim() ? (
              <span className="text-aomi-muted type-address shrink-0">
                {keyRow.keyPrefix}…
              </span>
            ) : null}
            {unresolved.length ? (
              <StatusPill>
                {agentCount} assigned · {unresolved.length} unresolved
              </StatusPill>
            ) : (
              <StatusBadge agentCount={agentCount} />
            )}
          </div>
        </div>
        <CaretDownIcon
          className={cn(
            "text-aomi-muted duration-fast size-4 shrink-0 transition-transform",
            open && "rotate-180",
          )}
        />
      </button>

      {open ? (
        <div className="space-y-3.5 px-6 pb-5">
          {unresolved.length > 0 && (
            <div className="rounded-control border-aomi-border space-y-2 border p-3">
              <p>
                Some saved assignments no longer match an available agent. To
                edit grants, select all unavailable assignments for removal or
                cancel your changes. Removing an assignment stops its funding.
              </p>
              {unresolved.map((id) => (
                <label key={id} className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={!checked.has(id)}
                    onChange={() =>
                      setChecked((current) => {
                        const next = new Set(current);
                        if (next.has(id)) next.delete(id);
                        else next.add(id);
                        return next;
                      })
                    }
                  />
                  Remove assignment to unavailable agent #{id}
                </label>
              ))}
              {pendingRemoval.length > 0 && (
                <p role="status">
                  Unavailable assignments to remove on save:{" "}
                  {pendingRemoval.length}.
                </p>
              )}
            </div>
          )}
          <FundingSummary
            keyRow={keyRow}
            options={options}
            fundedNames={fundedNames}
            rotateDisabled={busy || flow !== null}
            onRotate={() => {
              setMaterial("");
              setFlow("rotate");
            }}
            removeDisabled={busy || flow !== null}
            onRemove={() => setFlow("remove")}
          />

          {!flow && !dirty && (
            <KeyCheck key={keyRow.updatedAt} row={keyRow} agents={options} />
          )}
          {flow === "rotate" ? (
            <div className="border-aomi-accent-outline bg-aomi-accent-subtle rounded-control border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  autoFocus
                  value={material}
                  onChange={(event) => setMaterial(event.target.value)}
                  placeholder="Paste the new key — assignments are kept"
                  className={cn(INPUT, "min-w-[220px] flex-1")}
                />
                <button
                  type="button"
                  disabled={!material.trim() || busy}
                  onClick={() =>
                    void onRotate(keyRow, material.trim()).then(() => {
                      setMaterial("");
                      setFlow(null);
                    })
                  }
                  className={COMMIT_BTN}
                >
                  {busy ? "Saving…" : "Save"}
                </button>
                <button
                  type="button"
                  onClick={() => setFlow(null)}
                  className={GHOST_BTN}
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : flow === "remove" ? (
            <div className="border-aomi-danger-line bg-aomi-danger-tint rounded-control border p-3">
              <div className="flex flex-wrap items-center gap-3">
                <p className="text-aomi-muted type-meta min-w-0 flex-1 leading-snug">
                  Removing this key permanently deletes all its assignments (
                  {keyRow.agentIds.length} total, {unresolved.length}{" "}
                  unresolved). It will no longer cover model costs.
                </p>
                <button
                  type="button"
                  onClick={() => setFlow(null)}
                  className={GHOST_BTN}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onRemove(keyRow)}
                  className={DANGER_BTN}
                >
                  {busy ? "Removing…" : "Remove key"}
                </button>
              </div>
            </div>
          ) : null}

          <div className="pt-2">
            <label className="type-row block font-normal">
              Sponsored models
              <input
                aria-label="Sponsored models"
                value={coverage}
                onChange={(event) => setCoverage(event.target.value)}
                className="border-aomi-border bg-aomi-raised rounded-control mt-2 w-full border p-2"
              />
              <span className="text-aomi-muted type-meta mt-1 block">
                Use * for this provider&apos;s models, or comma-separated route
                IDs such as openai:gpt-6.1-sol.
              </span>
            </label>
            <div className="mt-4 mb-2">
              <h4 className="type-row">Add to agent</h4>
              <p className="text-aomi-muted type-meta mt-1.5">
                Use this key to fund agents when users select models from this
                provider.
              </p>
            </div>
            {options.length === 0 ? (
              <p className="text-aomi-muted type-meta">
                No deployed agents available for this account.
              </p>
            ) : (
              <AgentsTable
                keyRow={keyRow}
                options={options}
                fundedBy={fundedBy}
                checked={checked}
                onToggle={(agentId, isChecked) => {
                  setChecked((current) => {
                    const next = new Set(current);
                    if (isChecked) next.add(agentId);
                    else next.delete(agentId);
                    return next;
                  });
                }}
              />
            )}
            {!validCoverage && (
              <p role="alert">Enter at least one model ID or use * alone.</p>
            )}
            {dirty && unresolved.some((id) => checked.has(id)) && (
              <p role="alert">
                Resolve unavailable assignments before saving changes. Cancel to
                leave funding unchanged.
              </p>
            )}
            {dirty ? (
              <div className="mt-2.5 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setChecked(new Set(keyRow.agentIds));
                    setCoverage(savedCoverage);
                  }}
                  className={GHOST_BTN}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={
                    busy ||
                    !validCoverage ||
                    unresolved.some((id) => checked.has(id))
                  }
                  onClick={() =>
                    void onGrants(
                      keyRow,
                      [...checked],
                      coverage.trim() === "*" ? "*" : models,
                    )
                  }
                  className={COMMIT_BTN}
                >
                  {busy ? "Saving…" : "Save"}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ProviderSection({
  provider,
  keys,
  options,
  onCreate,
  onGrants,
  onRotate,
  onRemove,
  busy,
}: {
  provider: Provider;
  keys: ModelKey[];
  options: AgentOption[];
  onCreate: (
    provider: Provider,
    material: string,
    label: string,
  ) => Promise<void>;
  onGrants: (
    key: ModelKey,
    agentIds: number[],
    modelIds: "*" | string[],
  ) => Promise<void>;
  onRotate: (key: ModelKey, material: string) => Promise<void>;
  onRemove: (key: ModelKey) => Promise<void>;
  busy: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const [material, setMaterial] = useState("");
  const [label, setLabel] = useState("");
  const fundedBy = useMemo(() => {
    const map = new Map<number, ModelKey[]>();
    for (const key of keys) {
      for (const id of key.agentIds) map.set(id, [...(map.get(id) ?? []), key]);
    }
    return map;
  }, [keys]);

  const closeForm = () => {
    setMaterial("");
    setLabel("");
    setAdding(false);
  };

  return (
    <section className="flex flex-col gap-2">
      <SectionHeader
        as="h2"
        size="page"
        title={PROVIDER_LABELS[provider]}
        count={keys.length || undefined}
        action={
          <button
            type="button"
            onClick={() => (adding ? closeForm() : setAdding(true))}
            disabled={busy}
            aria-expanded={adding}
            className={cn(OUTLINE_BTN, adding && "bg-aomi-hover")}
          >
            <PlusIcon aria-hidden />
            Add key
          </button>
        }
      />
      <ListGroup>
        {adding ? (
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <input
              type="text"
              value={label}
              onChange={(event) => setLabel(event.target.value)}
              placeholder="Label (optional), e.g. prod-main"
              className={cn(INPUT, "w-52")}
            />
            <input
              type="password"
              autoFocus
              value={material}
              onChange={(event) => setMaterial(event.target.value)}
              placeholder={`Paste your ${PROVIDER_LABELS[provider]} API key`}
              className={cn(INPUT, "min-w-[220px] flex-1")}
            />
            <button
              type="button"
              disabled={!material.trim() || busy}
              onClick={() =>
                void onCreate(provider, material.trim(), label.trim()).then(
                  closeForm,
                )
              }
              className={COMMIT_BTN}
            >
              {busy ? "Adding…" : "Add key"}
            </button>
            <button type="button" onClick={closeForm} className={GHOST_BTN}>
              Cancel
            </button>
          </div>
        ) : null}

        {keys.map((key) => (
          <KeyRow
            key={key.id}
            keyRow={key}
            options={options}
            fundedBy={fundedBy}
            onGrants={onGrants}
            onRotate={onRotate}
            onRemove={onRemove}
            busy={busy}
          />
        ))}
        {!adding && keys.length === 0 ? (
          <div className="type-control text-aomi-muted px-4 py-3">
            No keys yet
          </div>
        ) : null}
      </ListGroup>
    </section>
  );
}

export function ProvidersView() {
  const { account } = useGitHubSession();
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const accountKey = githubAccountKey(account.githubLogin);
  const providers = useQuery({
    queryKey: buildQueryKeys.modelKeys(accountKey ?? "unavailable"),
    queryFn: () => modelKeysFetch<ProvidersPayload>(),
    select: (payload) => ({
      ...payload,
      keys: (payload.keys ?? []).map(withUsage),
    }),
    enabled: account.signedIn && accountKey !== null,
    staleTime: buildQueryStaleTime.modelKeys,
  });
  const payload = providers.data ?? null;
  const loading = providers.isPending;
  const error =
    providers.error && !providers.data
      ? providers.error instanceof Error
        ? providers.error.message
        : String(providers.error)
      : null;
  const reload = providers.refetch;

  const options = useMemo(
    () => agentOptions(payload?.agents ?? []),
    [payload?.agents],
  );
  const keysByProvider = useMemo(() => {
    const map = new Map<string, ModelKey[]>();
    for (const key of payload?.keys ?? []) {
      map.set(key.provider, [...(map.get(key.provider) ?? []), key]);
    }
    return map;
  }, [payload?.keys]);

  const run = useCallback(
    async (op: () => Promise<Response>) => {
      setBusy(true);
      setFormError(null);
      try {
        const res = await op();
        await readJsonResponse(res, "Failed");
        await reload();
      } catch (err) {
        setFormError(err instanceof Error ? err.message : String(err));
        throw err;
      } finally {
        setBusy(false);
      }
    },
    [reload],
  );

  const onCreate = useCallback(
    (provider: Provider, material: string, label: string) =>
      run(() =>
        fetch(API_PATHS.build.operate.modelKeys, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider,
            key: material,
            label: label || undefined,
          }),
        }),
      ),
    [run],
  );
  const onRotate = useCallback(
    (key: ModelKey, material: string) =>
      run(() =>
        fetch(API_PATHS.build.operate.modelKeys, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            keyId: key.id,
            provider: key.provider,
            key: material,
            label: key.label ?? undefined,
          }),
        }),
      ),
    [run],
  );
  const onGrants = useCallback(
    (key: ModelKey, agentIds: number[], modelIds: "*" | string[]) =>
      run(() =>
        fetch(API_PATHS.build.operate.modelKeys, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ keyId: key.id, agentIds, modelIds }),
        }),
      ),
    [run],
  );
  const onRemove = useCallback(
    (key: ModelKey) =>
      run(() =>
        fetch(`${API_PATHS.build.operate.modelKeys}?keyId=${key.id}`, {
          method: "DELETE",
        }),
      ),
    [run],
  );

  if (account.loading) {
    return (
      <div className={pageFrame}>
        <LoadingPanel label="Checking GitHub session..." />
      </div>
    );
  }

  return (
    <div className={pageFrame}>
      <PageHeader
        title="Model keys"
        description={
          <>
            <p>
              Your keys fund inference for your agents&apos; users — model cost
              is waived when a key covers their selected model.
            </p>
            <p className="type-meta">
              Keys are encrypted and never shown again. Assignment does not
              verify provider access. Set tool secrets on each package.
            </p>
          </>
        }
      />

      {formError ? (
        <div className="border-aomi-danger-line bg-aomi-danger-tint text-aomi-danger rounded-card type-meta border px-3 py-2">
          {formError}
        </div>
      ) : null}

      {loading ? (
        <div className="border-aomi-border bg-aomi-raised text-aomi-muted rounded-card type-meta border px-4 py-10 text-center">
          Loading
        </div>
      ) : error ? (
        <div className="border-aomi-danger-line bg-aomi-danger-tint text-aomi-danger rounded-card type-meta border px-4 py-3">
          {error}
        </div>
      ) : (
        PROVIDERS.map((provider) => (
          <ProviderSection
            key={provider}
            provider={provider}
            keys={keysByProvider.get(provider) ?? []}
            options={options}
            onCreate={onCreate}
            onGrants={onGrants}
            onRotate={onRotate}
            onRemove={onRemove}
            busy={busy}
          />
        ))
      )}
    </div>
  );
}
