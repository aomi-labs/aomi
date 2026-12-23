"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  chainLabel,
  perWords,
  ruleUse,
  shortAddress,
  type AomiRule,
  type AomiRuleAdmin,
  type AomiRuleCatalog,
  type AomiRuleHistoryLine,
  type AomiRuleView,
  type AomiWalletRules,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { agentWalletsQuery } from "@/account/account-queries";
import { useRefreshWallets } from "@/account/agent-wallets/use-refresh-wallets";
import type { RuleFocus } from "@/account/settings-events";
import { useShellAomi } from "@/account/transport";
import { DotsThreeIcon, HandIcon, PlusIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { dataTable } from "@/ui/aomi/data-table";
import { LoadingPane } from "@/ui/aomi/loading-pane";
import { PillDropdown } from "@/ui/aomi/pill-dropdown";
import { SectionTabs } from "@/ui/aomi/section-tabs";
import { Tag } from "@/ui/aomi/status-pill";
import { RuleChangeCard } from "./rule-change-card";
import { RuleForm } from "./rule-form";
import {
  actionWords,
  draftOf,
  emptyDraft,
  placeLabel,
  RULE_TABS,
  tabRules,
  walletPositions,
  type RuleDraft,
  type RulePosition,
  type RuleTab,
} from "./rules-model";
import { rulesFailure } from "./rules-format";

type Aomi = ReturnType<typeof useShellAomi>;

/** One wallet's rules, re-read on demand; a late read never undoes a write. */
function useWalletRules(aomi: Aomi, id: string | undefined) {
  const [rules, setRules] = useState<AomiWalletRules | null>(null);
  const [failed, setFailed] = useState(false);
  const [reads, setReads] = useState(0);
  useEffect(() => {
    if (!id) return;
    let live = true;
    setFailed(false);
    aomi.account.rules.get(id).then(
      (next) => live && setRules(next),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [aomi, id, reads]);
  const shown = rules?.agent_wallet_id === id ? rules : null;
  return {
    rules: shown,
    failed,
    reload: useCallback(() => setReads((count) => count + 1), []),
    set: setRules,
  };
}

/** What a rule allows, as the Limit column's chips. */
function limitChips(view: AomiRuleView): string[] {
  const { rule } = view;
  const token = rule.symbol ?? (rule.token ? shortAddress(rule.token) : null);
  if (!rule.limit) return [token ?? "Any token", "No limit"];
  return [
    `${rule.limit.amount} ${token ?? ""}`.trim(),
    perWords(rule.limit.per),
  ];
}

const isDefault = (rule: AomiRule) =>
  rule.place.kind === "any_app" && !rule.action && !rule.token && !rule.limit;

/**
 * Settings › Rules: what each agent wallet's agent may do without asking.
 * Tabs filter the list; History is what the rules counted. A change that
 * only takes power away applies at once, any other waits for approval.
 */
export function RulesSettings({
  active = true,
  focus,
}: {
  /** False while another Settings tab is in front. */
  active?: boolean;
  /** The wallet a link pointed at. */
  focus?: RuleFocus;
}) {
  const aomi = useShellAomi();
  const refreshWallets = useRefreshWallets();
  const agents = useDisplayQuery(agentWalletsQuery(aomi));
  const wallets = useMemo(
    () =>
      (agents.data?.wallets ?? []).filter(
        (wallet) => wallet.archived_at === null,
      ),
    [agents.data],
  );
  const [picked, setPicked] = useState(focus?.wallet);
  const wallet =
    wallets.find((one) => one.id === picked) ?? wallets[0] ?? undefined;
  const held = useWalletRules(aomi, wallet?.id);
  const [catalog, setCatalog] = useState<AomiRuleCatalog | null>(null);
  const [tab, setTab] = useState<RuleTab>("Active");
  const [chain, setChain] = useState("");
  const [history, setHistory] = useState<AomiRuleHistoryLine[] | null>(null);
  const [positions, setPositions] = useState<RulePosition[]>([]);
  const [form, setForm] = useState<RuleDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    aomi.account.rules.catalog().then(
      (next) => live && setCatalog(next),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [aomi]);

  // Another tab, the agent or a wallet's sheet may have changed them meanwhile.
  const { reload } = held;
  const shownBefore = useRef(active);
  useEffect(() => {
    if (active && !shownBefore.current) reload();
    shownBefore.current = active;
  }, [active, reload]);

  useEffect(() => {
    setHistory(null);
    if (tab !== "History" || !wallet) return;
    let live = true;
    aomi.account.rules.history(wallet.id).then(
      (next) => live && setHistory(next),
      () => live && setHistory([]),
    );
    return () => {
      live = false;
    };
  }, [aomi, tab, wallet?.id]);

  // Take out can name one of the wallet's own positions.
  const addresses = wallet?.addresses.map((one) => one.address).join(",");
  useEffect(() => {
    setPositions([]);
    if (!form || !addresses) return;
    let live = true;
    aomi.raw.getPortfolio({ wallets: addresses.split(","), stored: true }).then(
      (read) => live && setPositions(walletPositions(read.wallets)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [aomi, Boolean(form), addresses]);

  if (!agents.data)
    return agents.isError ? (
      <p className="type-meta text-aomi-muted">
        Couldn’t load your agent wallets.
      </p>
    ) : (
      <LoadingPane label="Loading rules" />
    );
  if (!wallet)
    return (
      <p className="type-meta text-aomi-muted px-0.5">
        No agent wallets yet. Rules appear here once you have one.
      </p>
    );

  const rules = held.rules;
  const views = rules?.rules ?? [];
  const run = async (
    step: () => Promise<{ status: string; rules: AomiWalletRules }>,
    fallback: string,
  ) => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const result = await step();
      held.set(result.rules);
      setForm(null);
      setNotice(
        result.status === "applied"
          ? "Saved"
          : result.status === "waiting"
            ? "Waiting for approval"
            : null,
      );
    } catch (caught) {
      setError(rulesFailure(caught, fallback));
      held.reload();
    } finally {
      setSaving(false);
    }
  };
  const save = (rule: AomiRule) =>
    void run(
      () => aomi.account.rules.save(wallet.id, rule),
      "Couldn’t save that rule. Try again.",
    );
  const remove = (id: string) =>
    void run(
      () => aomi.account.rules.remove(wallet.id, id),
      "Couldn’t delete that rule. Try again.",
    );
  const setAdmin = (admin: AomiRuleAdmin) =>
    void run(
      () => aomi.account.rules.revise(wallet.id, () => ({ admin })),
      "Couldn’t change that. Try again.",
    );

  const chains = [...new Set(views.flatMap((view) => view.rule.chains ?? []))];
  const counts = Object.fromEntries(
    RULE_TABS.filter((one) => one !== "History").map((one) => [
      one,
      tabRules(views, one, chain || null).length,
    ]),
  );
  const shown = tab === "History" ? [] : tabRules(views, tab, chain || null);

  return (
    <div data-rules className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <PillDropdown
          label="Wallet"
          value={wallet.id}
          options={wallets.map((one) => ({ id: one.id, label: one.name }))}
          onChange={(id) => {
            setPicked(id);
            setNotice(null);
            setError(null);
          }}
        />
        <PillDropdown
          label="Chains"
          value={chain}
          options={[
            { id: "", label: "All chains" },
            ...chains.map((id) => ({ id, label: chainLabel(id) })),
          ]}
          onChange={setChain}
        />
        <span className="flex-1" />
        {notice ? (
          <span role="status" className="type-meta text-aomi-muted">
            {notice}
          </span>
        ) : null}
        <AomiButton
          variant="primary"
          size="sm"
          disabled={!rules}
          onClick={() => {
            setError(null);
            setForm(emptyDraft());
          }}
        >
          <PlusIcon />
          Add rule
        </AomiButton>
      </div>

      {rules?.stopped_until ? (
        <p className="type-meta text-aomi-muted flex items-center gap-1.5">
          <HandIcon className="size-3.5 shrink-0" />
          Stopped by the agent until 00:00 UTC
        </p>
      ) : null}
      {error && !form ? (
        <p role="alert" className="type-meta text-aomi-danger">
          {error}
        </p>
      ) : null}

      {rules?.pending ? (
        <RuleChangeCard
          key={rules.pending.id}
          change={rules.pending}
          client={aomi}
          onDecided={(next, outcome) => {
            held.set(next);
            setNotice(outcome === "approved" ? "Approved" : "Declined");
            // An approved change can turn a connection Instant.
            void refreshWallets();
          }}
          onStale={held.reload}
        />
      ) : null}

      <div className="border-aomi-border border-b">
        <SectionTabs
          label="Rules"
          items={RULE_TABS}
          value={tab}
          onChange={setTab}
          counts={counts}
        />
      </div>

      {!rules ? (
        held.failed ? (
          <p className="type-meta text-aomi-muted flex items-center gap-2">
            Couldn’t load the rules.
            <button
              type="button"
              onClick={held.reload}
              className="hover:text-aomi-fg underline underline-offset-2"
            >
              Try again
            </button>
          </p>
        ) : (
          <LoadingPane label="Loading rules" />
        )
      ) : tab === "History" ? (
        <RuleHistory lines={history} />
      ) : (
        <div className={dataTable.frame}>
          <table className={dataTable.table}>
            <thead className={dataTable.head}>
              <tr>
                <th className={dataTable.th}>Rule</th>
                <th className={dataTable.th}>Limit</th>
                <th className={cn(dataTable.th, "max-md:hidden")}>Chains</th>
                <th className={dataTable.th}>Used</th>
                <th className={dataTable.th}>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className={dataTable.body}>
              {shown.map((view) => (
                <RuleRow
                  key={view.rule.id}
                  view={view}
                  catalog={catalog}
                  busy={saving}
                  onEdit={() => {
                    setError(null);
                    setForm(draftOf(view.rule));
                  }}
                  onDelete={() => remove(view.rule.id!)}
                />
              ))}
              {shown.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className={cn(dataTable.td, "text-aomi-muted")}
                  >
                    No rules here.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}

      {rules ? (
        <AdminControl rules={rules} busy={saving} onChange={setAdmin} />
      ) : null}

      {form ? (
        <RuleForm
          key={form.id ?? "new"}
          open
          onOpenChange={(open) => !open && setForm(null)}
          walletName={wallet.name}
          initial={form}
          catalog={catalog}
          positions={positions}
          saving={saving}
          error={error}
          onSave={save}
        />
      ) : null}
    </div>
  );
}

function RuleRow({
  view,
  catalog,
  busy,
  onEdit,
  onDelete,
}: {
  view: AomiRuleView;
  catalog: AomiRuleCatalog | null;
  busy: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { rule } = view;
  const use = ruleUse(view);
  // A limit is on spending unless it says otherwise; without one it can be on
  // everything, so Spend is named too.
  const sub =
    rule.place.kind === "address"
      ? shortAddress(rule.place.address)
      : rule.action &&
          rule.action !== "send" &&
          !(rule.action === "spend" && rule.limit)
        ? actionWords(rule.action)
        : null;
  return (
    <tr className={dataTable.row} data-rule={rule.id} title={view.sentence}>
      <td className={dataTable.td}>
        <span className="flex items-center gap-2">
          <span className="flex min-w-0 flex-col">
            <span className="type-control truncate">
              {rule.name ?? placeLabel(rule.place, catalog)}
            </span>
            {sub ? (
              <span className="type-meta text-aomi-muted truncate">{sub}</span>
            ) : null}
          </span>
          {isDefault(rule) ? <Tag>Default</Tag> : null}
        </span>
      </td>
      <td className={dataTable.td}>
        <span className="flex flex-wrap gap-1.5">
          {limitChips(view).map((chip) => (
            <span
              key={chip}
              className="bg-aomi-surface-2 rounded-chip type-meta px-2 py-0.5 whitespace-nowrap"
            >
              {chip}
            </span>
          ))}
        </span>
      </td>
      <td className={cn(dataTable.td, "text-aomi-muted max-md:hidden")}>
        {rule.chains?.length
          ? rule.chains.map(chainLabel).join(", ")
          : "All chains"}
      </td>
      <td className={cn(dataTable.td, "tabular-nums")}>
        {use === null ? (
          "–"
        ) : (
          <span className="flex items-center gap-2">
            <span className="bg-aomi-surface-2 h-1 w-12 overflow-hidden rounded-full">
              <span
                className={cn(
                  "block h-full",
                  use >= 0.8 ? "bg-aomi-warning" : "bg-aomi-accent-strong",
                )}
                style={{ width: `${Math.round(use * 100)}%` }}
              />
            </span>
            <span className="flex flex-col">
              <span>
                {view.used}
                <span className="text-aomi-muted"> / {rule.limit!.amount}</span>
              </span>
              {Number(view.held) > 0 ? (
                <span className="text-aomi-muted">+{view.held} held</span>
              ) : null}
            </span>
          </span>
        )}
      </td>
      <td className={cn(dataTable.td, "w-0")}>
        <PillDropdown
          label={`Change ${rule.name ?? placeLabel(rule.place, catalog)}`}
          align="end"
          value=""
          trigger={<DotsThreeIcon className="size-4" />}
          options={[
            { id: "edit", label: "Edit" },
            { id: "delete", label: "Delete" },
          ]}
          onChange={(id) => {
            if (busy) return;
            if (id === "edit") onEdit();
            else onDelete();
          }}
        />
      </td>
    </tr>
  );
}

const when = new Intl.DateTimeFormat("en", {
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

function RuleHistory({ lines }: { lines: AomiRuleHistoryLine[] | null }) {
  if (!lines) return <LoadingPane label="Loading history" />;
  if (!lines.length)
    return (
      <p className="type-meta text-aomi-muted">
        Nothing counted against these rules yet.
      </p>
    );
  return (
    <div className={dataTable.frame}>
      <table className={dataTable.table}>
        <thead className={dataTable.head}>
          <tr>
            <th className={dataTable.th}>When (UTC)</th>
            <th className={dataTable.th}>What</th>
            <th className={dataTable.th}>Where</th>
          </tr>
        </thead>
        <tbody className={dataTable.body}>
          {lines.map((line, index) => (
            <tr key={`${line.at}-${index}`} className={dataTable.row}>
              <td
                className={cn(
                  dataTable.td,
                  "text-aomi-muted whitespace-nowrap",
                )}
              >
                {when.format(line.at * 1000)}
              </td>
              <td className={cn(dataTable.td, "tabular-nums")}>
                {actionWords(line.action)} {line.amount} {line.symbol}
                {line.held ? <Tag className="ml-2">Held</Tag> : null}
              </td>
              <td className={dataTable.td}>
                {line.place || "–"}
                <span className="text-aomi-muted">
                  {" "}
                  · {chainLabel(line.chain)}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const adminKey = (admin: AomiRuleAdmin) =>
  admin.kind === "wallet" ? `${admin.family}:${admin.address}` : "aomi";

/** Who approves a change that gives the agent more: you on Aomi, or one wallet's signature. */
function AdminControl({
  rules,
  busy,
  onChange,
}: {
  rules: AomiWalletRules;
  busy: boolean;
  onChange: (admin: AomiRuleAdmin) => void;
}) {
  const options: AomiRuleAdmin[] = [
    { kind: "aomi_managed" },
    ...rules.admin_wallets,
  ];
  if (!options.some((one) => adminKey(one) === adminKey(rules.admin)))
    options.push(rules.admin);
  return (
    <p className="type-meta text-aomi-muted flex flex-wrap items-center gap-1">
      Changes that give the agent more are approved by
      <PillDropdown
        label="Who approves rule changes"
        value={adminKey(rules.admin)}
        options={options.map((admin) => ({
          id: adminKey(admin),
          label:
            admin.kind === "wallet"
              ? `wallet ${shortAddress(admin.address)}`
              : "you, on Aomi",
        }))}
        onChange={(id) => {
          const admin = options.find((one) => adminKey(one) === id);
          if (admin && !busy && id !== adminKey(rules.admin)) onChange(admin);
        }}
      />
    </p>
  );
}
