// The Models page: a builder's own model keys, one card per provider, and
// which agents each key pays for. A key is write-only: after it is saved only
// its prefix comes back.
import type { OperableAgent } from "@aomi-labs/deploy";
import { cn } from "@aomi-labs/widget";
import {
  AomiButton,
  ConfirmDialog,
  dataTable,
  fieldClass,
  Fold,
  formatCount,
  formatDate,
  formatUsd,
  LoadingRows,
  Menu,
  Notice,
  plural,
} from "@aomi-labs/widget/controls";
import {
  AnthropicIcon,
  ListGroup,
  OpenAIIcon,
} from "@aomi-labs/widget/host-composition";
import {
  ArrowsClockwiseIcon,
  ChartBarIcon,
  CheckIcon,
  DotsThreeIcon,
  KeyIcon,
  NetworkIcon,
  PlayIcon,
  PlusIcon,
  StackIcon,
  TrashIcon,
} from "@aomi-labs/widget/icons";
import { useQuery } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useGitHubSession } from "@/components/control-plane/github-session-context";
import {
  LoadingPage,
  PageHeader,
  pageFrame,
} from "@/components/control-plane/page";
import { modelKeysFetch } from "@/features/operate/client";
import { AgentMark, Dim, Mono, Tile } from "@/features/packages/ui";
import { API_PATHS } from "@/lib/api-paths";
import {
  buildQueryKeys,
  buildQueryStaleTime,
  githubAccountKey,
} from "@/lib/query-keys";
import { readJsonResponse } from "@/lib/request-retry";
import { buildFetch } from "@/lib/session-expiry";

const PROVIDERS = ["openai", "anthropic", "openrouter"] as const;
type Provider = (typeof PROVIDERS)[number];

const PROVIDER: Record<Provider, { name: string; icon: ReactNode }> = {
  openai: { name: "OpenAI", icon: <OpenAIIcon /> },
  anthropic: { name: "Anthropic", icon: <AnthropicIcon /> },
  openrouter: { name: "OpenRouter", icon: <NetworkIcon /> },
};

type ModelKeyUsage = {
  tokens?: number;
  costUsd?: number;
};

type ModelKeyAgentUsage = {
  agentId: number;
  inputTokens: number;
  outputTokens: number;
  costCredits: number;
  turns: number;
};

type ModelKey = {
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

function withUsage(key: ModelKey): ModelKey {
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

type ProvidersPayload = {
  /** The agents a key can fund. */
  agents?: OperableAgent[];
  keys?: ModelKey[];
};

function keyDisplayName(key: ModelKey): string {
  return key.label?.trim() || `${key.keyPrefix}…`;
}

const costCell = (usd?: number) => (usd === undefined ? "–" : formatUsd(usd));

function sumUsage(
  options: OperableAgent[],
  usage: ModelKey["usage"],
): { tokens?: number; costUsd?: number } {
  const total: { tokens?: number; costUsd?: number } = {};
  for (const option of options) {
    const entry = usage?.[option.id];
    if (entry?.tokens !== undefined)
      total.tokens = (total.tokens ?? 0) + entry.tokens;
    if (entry?.costUsd !== undefined)
      total.costUsd = (total.costUsd ?? 0) + entry.costUsd;
  }
  return total;
}

const EXAMPLE_MODEL: Record<Provider, string> = {
  openai: "openai:gpt-6.1-sol",
  anthropic: "anthropic:claude-haiku-5-5",
  openrouter: "openrouter:google/gemini-3-flash-preview",
};

/** What each agent spent on this key, and what else pays for it. */
function KeyUsage({
  row,
  agents,
  payers,
}: {
  row: ModelKey;
  agents: OperableAgent[];
  payers: Map<number, ModelKey[]>;
}) {
  const total = sumUsage(agents, row.usage);
  const number = cn(dataTable.td, "text-right tabular-nums whitespace-nowrap");
  return (
    <>
      <p className="type-meta text-aomi-muted px-5 pt-4 pb-2">
        All time · Added {formatDate(row.createdAt)}
        {row.updatedAt > row.createdAt
          ? ` · Replaced ${formatDate(row.updatedAt)}`
          : null}
      </p>
      <div className="overflow-x-auto">
        <table
          className={cn(
            dataTable.table,
            "@max-3xl:[&_:is(td,th):not(:first-child)]:pl-0",
          )}
        >
          <thead className={dataTable.head}>
            <tr>
              <th className={cn(dataTable.th, "pl-5")}>Agent</th>
              <th className={dataTable.th}>Paid for by</th>
              <th className={cn(dataTable.th, "text-right")}>Tokens</th>
              <th className={cn(dataTable.th, "pr-5 text-right")}>Cost</th>
            </tr>
          </thead>
          <tbody className={dataTable.body}>
            {agents.map((agent) => (
              <tr key={agent.id}>
                <td className={cn(dataTable.td, "pl-5")}>
                  <span className="flex items-center gap-2" title={agent.slug}>
                    <AgentMark id={agent.slug} size={16} />
                    {agent.label}
                  </span>
                </td>
                <td className={cn(dataTable.td, "text-aomi-muted")}>
                  {payers
                    .get(agent.id)
                    ?.map((key) =>
                      key.id === row.id ? "This key" : keyDisplayName(key),
                    )
                    .join(", ") ?? "–"}
                </td>
                <td className={number}>
                  {formatCount(row.usage?.[agent.id]?.tokens)}
                </td>
                <td className={cn(number, "pr-5")}>
                  {costCell(row.usage?.[agent.id]?.costUsd)}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-aomi-border border-t font-medium">
            <tr>
              <td className={cn(dataTable.td, "pl-5")}>Total</td>
              <td />
              <td className={number}>{formatCount(total.tokens)}</td>
              <td className={cn(number, "pr-5")}>{costCell(total.costUsd)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}

/** Asks the provider if the key works, then, if you want, one short answer
 * from an agent it pays for. */
function KeyCheck({ row, agents }: { row: ModelKey; agents: OperableAgent[] }) {
  const [target, setTarget] = useState("");
  const [model, setModel] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  const eligible = agents.filter(
    (agent) => row.agentIds.includes(agent.id) && agent.ready,
  );
  const selected = eligible.find((agent) => String(agent.id) === target);
  const routes =
    row.grants?.find((grant) => grant.agentId === selected?.id)?.modelIds ??
    "*";
  const validModel =
    routes === "*"
      ? model.startsWith(row.provider + ":") && !!model.split(":")[1]?.trim()
      : routes.includes(model);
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
              ? { agentId: selected.id, modelId: model.trim() }
              : {}),
          }),
        },
      );
      const data = await readJsonResponse<{
        verified: boolean;
        funded: boolean;
      }>(response, "Couldn’t test the key");
      if (!data.verified || (funded && !data.funded))
        throw new Error("The provider didn’t accept the test.");
      setResult(
        funded ? "The agent answered with this key." : "The key works.",
      );
    } catch (error) {
      setResult(
        error instanceof Error ? error.message : "Couldn’t test the key.",
      );
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void check(false);
    // Once, as it opens: the menu's "Test key" is the press.
  }, []);
  return (
    <div className="flex flex-col gap-3 px-5 py-4">
      <div className="flex min-h-8 items-center justify-between gap-3">
        <p role="status" className="type-control min-w-0 break-words">
          {busy ? "Testing…" : result}
        </p>
        <AomiButton size="sm" disabled={busy} onClick={() => void check(false)}>
          Test again
        </AomiButton>
      </div>
      {eligible.length ? (
        <div className="flex flex-wrap gap-2">
          <Menu
            look="field"
            label="Agent"
            className="w-auto min-w-40 flex-1"
            disabled={busy}
            value={target}
            placeholder="Try it with an agent"
            options={eligible.map((agent) => ({
              id: String(agent.id),
              label: agent.label,
              leading: <AgentMark id={agent.slug} size={16} />,
            }))}
            onChange={(id) => {
              setTarget(id);
              setModel("");
              setResult("");
            }}
          />
          {routes === "*" ? (
            <input
              className={cn(fieldClass, "w-auto min-w-40 flex-1")}
              disabled={busy}
              aria-label="Model"
              placeholder={EXAMPLE_MODEL[row.provider as Provider]}
              value={model}
              onChange={(event) => {
                setModel(event.target.value);
                setResult("");
              }}
            />
          ) : (
            <Menu
              look="field"
              label="Model"
              className="w-auto min-w-40 flex-1"
              disabled={busy}
              value={model}
              placeholder="Model"
              options={routes.map((route) => ({ id: route, label: route }))}
              onChange={(id) => {
                setModel(id);
                setResult("");
              }}
            />
          )}
          <AomiButton
            size="lg"
            disabled={busy || !selected || !validModel}
            onClick={() => void check(true)}
          >
            Send one message
          </AomiButton>
          <Dim>Your provider may charge for it</Dim>
        </div>
      ) : row.agentIds.length ? (
        <Dim>None of its agents is ready for a test message</Dim>
      ) : null}
    </div>
  );
}

/** A key pasted in: the first time, or in place of the old one. */
function KeyForm({
  provider,
  named = false,
  busy,
  onSave,
  onCancel,
}: {
  provider: Provider;
  /** Asks for a name too. */
  named?: boolean;
  busy: boolean;
  onSave: (material: string, label: string) => Promise<void>;
  onCancel: () => void;
}) {
  const [label, setLabel] = useState("");
  const [material, setMaterial] = useState("");
  return (
    <form
      className="flex flex-wrap items-center gap-2 px-5 py-4"
      onSubmit={(event) => {
        event.preventDefault();
        // A failure keeps what was typed; the page says what went wrong.
        void onSave(material.trim(), label.trim()).then(onCancel, () => {});
      }}
    >
      {named ? (
        <input
          aria-label="Name"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="Name (optional)"
          className={cn(fieldClass, "w-44 max-sm:w-full")}
        />
      ) : null}
      <input
        type="password"
        aria-label="API key"
        autoFocus
        value={material}
        onChange={(event) => setMaterial(event.target.value)}
        placeholder={`Paste your ${PROVIDER[provider].name} key`}
        className={cn(fieldClass, "w-auto min-w-[200px] flex-1")}
      />
      <AomiButton
        type="submit"
        variant="primary"
        size="lg"
        busy={busy}
        disabled={!material.trim()}
      >
        Save
      </AomiButton>
      <AomiButton variant="ghost" size="lg" onClick={onCancel}>
        Cancel
      </AomiButton>
      <p className="type-meta text-aomi-muted basis-full">
        Stored encrypted and never shown again
      </p>
    </form>
  );
}

/** Which of the provider's models the key pays for. */
function KeyModels({
  row,
  saved,
  busy,
  onSave,
  onCancel,
}: {
  row: ModelKey;
  saved: "*" | string[];
  busy: boolean;
  onSave: (models: "*" | string[]) => Promise<void>;
  onCancel: () => void;
}) {
  const before = saved === "*" ? "*" : saved.join(", ");
  const [text, setText] = useState(before);
  const models = text
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  const valid =
    models.length > 0 && (!models.includes("*") || text.trim() === "*");
  return (
    <form
      className="flex flex-wrap items-center gap-2 px-5 py-4"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave(text.trim() === "*" ? "*" : models).then(
          onCancel,
          () => {},
        );
      }}
    >
      <input
        aria-label="Models it pays for"
        value={text}
        onChange={(event) => setText(event.target.value)}
        className={cn(fieldClass, "w-auto min-w-[200px] flex-1")}
      />
      <AomiButton
        type="submit"
        variant="primary"
        size="lg"
        busy={busy}
        disabled={!valid || text === before}
      >
        Save
      </AomiButton>
      <AomiButton variant="ghost" size="lg" onClick={onCancel}>
        Cancel
      </AomiButton>
      <p
        role={valid ? undefined : "alert"}
        className={cn(
          "type-meta basis-full",
          valid ? "text-aomi-muted" : "text-aomi-danger",
        )}
      >
        * is every model, or list some:{" "}
        <Mono>{EXAMPLE_MODEL[row.provider as Provider]}</Mono>, …
      </p>
    </form>
  );
}

type SaveKey = {
  /** Which agents it pays for, and for which models. */
  onGrants: (
    key: ModelKey,
    agentIds: number[],
    modelIds: "*" | string[],
  ) => Promise<void>;
  onReplace: (key: ModelKey, material: string) => Promise<void>;
  onRemove: (key: ModelKey) => Promise<void>;
  busy: boolean;
};

function KeyRow({
  row,
  agents,
  payers,
  onGrants,
  onReplace,
  onRemove,
  busy,
}: SaveKey & {
  row: ModelKey;
  agents: OperableAgent[];
  payers: Map<number, ModelKey[]>;
}) {
  const [panel, setPanel] = useState<
    "usage" | "test" | "models" | "replace" | null
  >(null);
  const [removing, setRemoving] = useState(false);
  /** What a tap asked for, until the server has answered. */
  const [asked, setAsked] = useState<number[] | null>(null);
  const paid = asked ?? row.agentIds;
  const gone = row.agentIds.filter(
    (id) => !agents.some((agent) => agent.id === id),
  );
  const models = row.grants?.[0]?.modelIds ?? "*";
  const spent = sumUsage(agents, row.usage).costUsd;
  const name = keyDisplayName(row);
  const close = () => setPanel(null);
  const pay = (ids: number[]) => {
    setAsked(ids);
    void onGrants(row, ids, models)
      .catch(() => {})
      .finally(() => setAsked(null));
  };

  return (
    <div>
      <div className="grid @3xl:grid-cols-[1fr_1.2fr]">
        <div className="flex min-w-0 items-center gap-3 px-5 py-4">
          <KeyIcon className="text-aomi-muted size-4 shrink-0" aria-hidden />
          <div className="flex min-w-0 flex-1 flex-col gap-[var(--aomi-caption-gap)]">
            <span className="type-row truncate">{name}</span>
            <span className="type-meta text-aomi-muted truncate">
              {row.label?.trim() ? <Mono>{row.keyPrefix}…</Mono> : "No name"}
              {models === "*" ? null : ` · ${plural(models.length, "model")}`}
              {spent === undefined ? null : ` · ${formatUsd(spent)} so far`}
            </span>
          </div>
          <Menu
            label={`${name} options`}
            align="end"
            options={[
              {
                id: "usage",
                label: "Usage",
                leading: <ChartBarIcon className="size-4" />,
              },
              {
                id: "test",
                label: "Test key",
                leading: <PlayIcon className="size-4" />,
              },
              {
                id: "models",
                label: "Models it pays for",
                leading: <StackIcon className="size-4" />,
                disabled: gone.length > 0,
              },
              {
                id: "replace",
                label: "Replace key",
                leading: <ArrowsClockwiseIcon className="size-4" />,
              },
              {
                id: "delete",
                label: "Delete",
                leading: <TrashIcon className="size-4" />,
                danger: true,
                onSelect: () => setRemoving(true),
              },
            ]}
            onChange={(id) => setPanel(id as typeof panel)}
          >
            <AomiButton
              size="icon-sm"
              variant="ghost"
              disabled={busy}
              aria-label={`More for ${name}`}
            >
              <DotsThreeIcon className="size-4" />
            </AomiButton>
          </Menu>
        </div>
        <div
          role="group"
          aria-label={`Agents ${name} pays for`}
          className="border-aomi-border flex flex-wrap items-center gap-2 px-5 py-4 @max-3xl:border-t @3xl:border-l"
        >
          <Dim>
            {!agents.length
              ? "No agents to pay for yet"
              : paid.length
                ? "Pays for"
                : "Pays for nobody yet"}
          </Dim>
          {agents.map((agent) => {
            const on = paid.includes(agent.id);
            return (
              <button
                key={agent.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                title={agent.slug}
                disabled={busy || gone.length > 0}
                onClick={() =>
                  pay(
                    on
                      ? paid.filter((id) => id !== agent.id)
                      : [...paid, agent.id],
                  )
                }
                className={cn(
                  "type-control duration-fast ease-aomi focus-visible:ring-aomi-ring flex h-9 min-w-0 items-center gap-2 rounded-full border pr-3 pl-1.5 font-medium transition-colors outline-none focus-visible:ring-2 motion-reduce:transition-none",
                  on
                    ? "border-aomi-fg bg-aomi-raised"
                    : "border-aomi-border text-aomi-muted hover:bg-aomi-hover hover:text-aomi-fg",
                )}
              >
                <AgentMark id={agent.slug} size={16} />
                <span className="truncate">{agent.label}</span>
                {on ? (
                  <CheckIcon className="size-3.5 shrink-0" aria-hidden />
                ) : (
                  <PlusIcon className="size-3.5 shrink-0" aria-hidden />
                )}
              </button>
            );
          })}
        </div>
      </div>
      {gone.length ? (
        <Notice
          className="mx-5 mb-4"
          action={
            <AomiButton
              size="sm"
              busy={busy}
              onClick={() =>
                pay(row.agentIds.filter((id) => !gone.includes(id)))
              }
            >
              Remove {gone.length > 1 ? "them" : "it"}
            </AomiButton>
          }
        >
          This key still pays for {plural(gone.length, "agent")} you no longer
          have
        </Notice>
      ) : null}
      <Fold open={panel !== null} clip="">
        <div className="border-aomi-border border-t">
          {panel === "usage" ? (
            <>
              <KeyUsage row={row} agents={agents} payers={payers} />
              <PanelEnd onClose={close} />
            </>
          ) : panel === "test" ? (
            <>
              <KeyCheck key={row.updatedAt} row={row} agents={agents} />
              <PanelEnd onClose={close} />
            </>
          ) : panel === "models" ? (
            <KeyModels
              row={row}
              saved={models}
              busy={busy}
              onSave={(next) => onGrants(row, row.agentIds, next)}
              onCancel={close}
            />
          ) : panel === "replace" ? (
            <KeyForm
              provider={row.provider as Provider}
              busy={busy}
              onSave={(material) => onReplace(row, material)}
              onCancel={close}
            />
          ) : null}
        </div>
      </Fold>
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        onConfirm={() => void onRemove(row).catch(() => {})}
        title={`Delete ${name}?`}
        description={
          row.agentIds.length
            ? `It stops paying for ${plural(row.agentIds.length, "agent")}. The people who use them pay for the model again.`
            : "It doesn’t pay for any agent."
        }
        confirmLabel="Delete key"
        tone="danger"
      />
    </div>
  );
}

const PanelEnd = ({ onClose }: { onClose: () => void }) => (
  <div className="border-aomi-border flex justify-end border-t px-5 py-2.5">
    <AomiButton size="sm" variant="ghost" onClick={onClose}>
      Close
    </AomiButton>
  </div>
);

/** One provider: its keys, and the form that adds one. */
function ProviderCard({
  provider,
  keys,
  agents,
  adding,
  onAdding,
  onCreate,
  ...save
}: SaveKey & {
  provider: Provider;
  keys: ModelKey[];
  agents: OperableAgent[];
  adding: boolean;
  onAdding: (adding: boolean) => void;
  onCreate: (
    provider: Provider,
    material: string,
    label: string,
  ) => Promise<void>;
}) {
  const { name, icon } = PROVIDER[provider];
  const payers = useMemo(() => {
    const map = new Map<number, ModelKey[]>();
    for (const key of keys) {
      for (const id of key.agentIds) map.set(id, [...(map.get(id) ?? []), key]);
    }
    return map;
  }, [keys]);
  return (
    <ListGroup role="group" aria-label={name}>
      <div>
        <div className="flex min-h-[72px] items-center gap-3 px-5 py-3">
          <Tile>{icon}</Tile>
          <div className="min-w-0 flex-1">
            <h2 className={keys.length ? "type-section" : "type-row"}>
              {name}
            </h2>
            <Dim>{keys.length ? plural(keys.length, "key") : "No key yet"}</Dim>
          </div>
          <AomiButton
            size="sm"
            aria-expanded={adding}
            aria-label={`Add ${name} key`}
            disabled={save.busy}
            onClick={() => onAdding(!adding)}
          >
            <PlusIcon aria-hidden />
            Add key
          </AomiButton>
        </div>
        <Fold open={adding} clip="">
          <div className="border-aomi-border border-t">
            <KeyForm
              provider={provider}
              named
              busy={save.busy}
              onSave={(material, label) => onCreate(provider, material, label)}
              onCancel={() => onAdding(false)}
            />
          </div>
        </Fold>
      </div>
      {keys.map((key) => (
        <KeyRow
          key={key.id}
          row={key}
          agents={agents}
          payers={payers}
          {...save}
        />
      ))}
    </ListGroup>
  );
}

export function ModelsView() {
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
  /** The provider whose "Add key" form is open. */
  const [adding, setAdding] = useState<Provider | null>(null);

  const agents = payload?.agents ?? [];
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
  const onReplace = useCallback(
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
    return <LoadingPage label="Checking GitHub session" />;
  }

  const card = (provider: Provider) => (
    <ProviderCard
      key={provider}
      provider={provider}
      keys={keysByProvider.get(provider) ?? []}
      agents={agents}
      adding={adding === provider}
      onAdding={(open) => setAdding(open ? provider : null)}
      onCreate={onCreate}
      onGrants={onGrants}
      onReplace={onReplace}
      onRemove={onRemove}
      busy={busy}
    />
  );
  const used = PROVIDERS.filter((provider) => keysByProvider.has(provider));
  const unused = PROVIDERS.filter((provider) => !keysByProvider.has(provider));

  return (
    <div className={pageFrame}>
      <PageHeader
        description="With your own key, people who use your agent don’t pay for the model"
        actions={
          payload ? (
            <Menu
              label="Add key"
              align="end"
              options={PROVIDERS.map((provider) => ({
                id: provider,
                label: PROVIDER[provider].name,
                leading: (
                  <span className="flex [&>svg]:size-4">
                    {PROVIDER[provider].icon}
                  </span>
                ),
              }))}
              onChange={(id) => setAdding(id as Provider)}
            >
              <AomiButton variant="primary" disabled={busy}>
                <PlusIcon aria-hidden />
                Add key
              </AomiButton>
            </Menu>
          ) : null
        }
      />
      {formError ? <Notice>{formError}</Notice> : null}
      {loading ? (
        <LoadingRows label="Loading keys" />
      ) : error ? (
        <Notice onRetry={() => void reload()}>{error}</Notice>
      ) : (
        <div className="flex flex-col gap-4">
          {used.map(card)}
          <div className="grid items-start gap-3 @xl:grid-cols-2">
            {unused.map(card)}
          </div>
        </div>
      )}
    </div>
  );
}
