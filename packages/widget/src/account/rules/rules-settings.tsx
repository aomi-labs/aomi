"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  tokenChainLabel,
  perWords,
  ruleUse,
  shortAddress,
  type AomiRule,
  type AomiRuleAdmin,
  type AomiRuleCatalog,
  type AomiRuleHistoryLine,
  type AomiRulePlace,
  type AomiRuleView,
  type AomiWalletRules,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { agentWalletsQuery, ruleCatalogQuery } from "@/account/account-queries";
import { ActionsMenu, BrandMark } from "@/account/account-management/controls";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { useRefreshWallets } from "@/account/agent-wallets/use-refresh-wallets";
import type { RuleFocus } from "@/account/settings-events";
import { useShellAomi } from "@/account/transport";
import { useNetworkOptions } from "@/controls/network-options";
import {
  GlobeIcon,
  HandIcon,
  MagnifyingGlassIcon,
  PencilSimpleIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  SquaresFourIcon,
  TrashIcon,
  type IconComponent,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { dataTable } from "@/ui/aomi/data-table";
import { EntityOptions } from "@/ui/aomi/entity-picker";
import { listGroupClass } from "@/ui/aomi/list-group";
import { LoadingPane } from "@/ui/aomi/loading-pane";
import { PillDropdown } from "@/ui/aomi/pill-dropdown";
import { SearchField } from "@/ui/aomi/search-field";
import { SectionTabs } from "@/ui/aomi/section-tabs";
import { StatusPill } from "@/ui/aomi/status-pill";
import { useAomiWalletKit } from "@/wallet/context";
import { Popover, PopoverContent, PopoverTrigger } from "@/ui/popover";
import { approveRuleChange, RuleChangeCard } from "./rule-change-card";
import { RuleForm } from "./rule-form";
import { ChainStack, PlaceMark, RuleChains, RuleTokenMark } from "./rule-marks";
import {
  actionWords,
  draftOf,
  emptyDraft,
  NEAR,
  placeLabel,
  RULE_TABS,
  tabRules,
  walletPositions,
  type RuleDraft,
  type RulePosition,
  type RuleTab,
  tokenLabel,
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

const cellClass = cn(dataTable.td, "h-[42px] py-2!");

/** The app a place is in, if it is in one. */
const appOf = (place: AomiRulePlace) =>
  place.kind === "app"
    ? place.id
    : place.kind === "position"
      ? place.app
      : undefined;

const isDefault = (rule: AomiRule) =>
  rule.place.kind === "any_app" && !rule.action && !rule.token && !rule.limit;

/**
 * Settings › Rules: what each agent wallet's agent may do without asking.
 * Tabs filter the list; History is what the rules counted. A change
 * made here is approved by saving it; one the agent asked for waits here.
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
  const kit = useAomiWalletKit();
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
  const catalog = useDisplayQuery(ruleCatalogQuery(aomi)).data ?? null;
  const networks = useNetworkOptions();
  const [tab, setTab] = useState<RuleTab>("Active");
  const [chain, setChain] = useState("");
  const [query, setQuery] = useState("");
  const [app, setApp] = useState("");
  const [history, setHistory] = useState<AomiRuleHistoryLine[] | null>(null);
  const [positions, setPositions] = useState<RulePosition[]>([]);
  const [form, setForm] = useState<RuleDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The change saved here that could not be approved, and why. */
  const [unapproved, setUnapproved] = useState<{
    id: string;
    cause: unknown;
  } | null>(null);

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
  const apps = new Map(
    (rules?.rules ?? []).flatMap(({ rule: { place } }) => {
      const id = appOf(place);
      return id ? [[id, placeLabel({ kind: "app", id }, catalog)]] : [];
    }),
  );
  const wanted = query.trim().toLowerCase();
  const views = (rules?.rules ?? []).filter(
    ({ rule, label }) =>
      (!apps.has(app) || appOf(rule.place) === app) &&
      `${label} ${placeLabel(rule.place, catalog)}`
        .toLowerCase()
        .includes(wanted),
  );
  const run = async (
    step: () => Promise<{ status: string; rules: AomiWalletRules }>,
    fallback: string,
  ) => {
    setSaving(true);
    setError(null);
    setNotice(null);
    setUnapproved(null);
    try {
      const { status, rules: saved } = await step();
      held.set(saved);
      setForm(null);
      // The owner asked for it here, so saving it is approving it. A sign-in
      // that is too old, or a wallet that did not sign, leaves it waiting.
      if (status === "waiting" && saved.pending)
        try {
          held.set(await approveRuleChange(aomi, saved.pending, kit));
          // An approved change can turn a connection Instant.
          void refreshWallets();
        } catch (cause) {
          setUnapproved({ id: saved.pending.id, cause });
          return;
        }
      if (status !== "unchanged") setNotice("Saved");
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
          trigger={
            <>
              <WalletMark />
              <span className="min-w-0 truncate">{wallet.name}</span>
            </>
          }
          options={wallets.map((one) => ({
            id: one.id,
            label: one.name,
            leading: <WalletMark />,
          }))}
          onChange={(id) => {
            setPicked(id);
            setNotice(null);
            setError(null);
          }}
        />
        <PillDropdown
          label="Chains"
          value={chain}
          searchLabel="chains"
          trigger={
            chain ? (
              <RuleChains chains={[chain]} />
            ) : (
              <>
                <ChainStack chains={networks.map(({ id }) => id)} />
                <span className="truncate max-sm:sr-only">All chains</span>
              </>
            )
          }
          options={[
            {
              id: "",
              label: "All chains",
              leading: <GlobeIcon className="size-4" />,
            },
            ...networks,
          ]}
          onChange={setChain}
        />
        <span className="flex-1" />
        {notice ? (
          <span role="status" className="type-meta text-aomi-muted">
            {notice}
          </span>
        ) : null}
        <ListTool
          label="Search rules"
          Icon={MagnifyingGlassIcon}
          active={Boolean(wanted)}
        >
          {() => (
            <SearchField
              compact
              label="Search rules"
              placeholder="Search rules"
              query={query}
              onQueryChange={setQuery}
              shortcut={null}
              clearOnEscape
            />
          )}
        </ListTool>
        <AomiButton
          variant="primary"
          aria-label="Add rule"
          disabled={!rules}
          onClick={() => {
            setError(null);
            setForm(emptyDraft());
          }}
        >
          <PlusIcon />
          <span className="max-sm:hidden">Add rule</span>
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

      {/* The agent's own request, or a change made here that is not approved. */}
      {rules?.pending && !saving ? (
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
          failure={
            unapproved?.id === rules.pending.id ? unapproved.cause : undefined
          }
          className={cn(listGroupClass, "p-3.5")}
        />
      ) : null}

      <div className="border-aomi-border flex items-center justify-between gap-1 border-b">
        <SectionTabs
          label="Rules"
          items={RULE_TABS}
          value={tab}
          onChange={setTab}
          counts={counts}
        />
        <ListTool
          label="Filter by app"
          Icon={SlidersHorizontalIcon}
          active={apps.has(app)}
        >
          {(close) => (
            <EntityOptions
              label="apps"
              value={apps.has(app) ? app : ""}
              options={[
                {
                  id: "",
                  label: "All rules",
                  leading: <SquaresFourIcon className="size-4" />,
                },
                ...[...apps].map(([id, label]) => ({
                  id,
                  label,
                  leading: <PlaceMark place={{ kind: "app", id }} />,
                })),
              ]}
              onChange={(id) => {
                setApp(id);
                close();
              }}
            />
          )}
        </ListTool>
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
                <th className={cn(dataTable.th, "w-[27%] md:w-[25%]")}>Rule</th>
                <th className={cn(dataTable.th, "w-[34%] md:w-[37%]")}>
                  Limit
                </th>
                <th className={cn(dataTable.th, "max-md:hidden")}>Chains</th>
                <th className={cn(dataTable.th, "max-md:hidden")}>Used</th>
                <th className={cn(dataTable.th, "w-14")}>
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
          onClose={() => setForm(null)}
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

const chipClass =
  "bg-aomi-surface-2 rounded-chip type-control inline-flex h-6 items-center gap-1.5 px-2 font-medium whitespace-nowrap";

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
  const name = rule.name ?? placeLabel(rule.place, catalog);
  // A limit is on spending unless it says otherwise; without one it can be on
  // everything, so Spend is named too.
  const sub =
    rule.name && rule.place.kind === "address"
      ? shortAddress(rule.place.address)
      : rule.action && !(rule.action === "spend" && rule.limit)
        ? actionWords(rule.action)
        : null;
  const usage = <RuleUsage view={view} />;
  return (
    <tr
      className={cn(dataTable.row, "type-control")}
      data-rule={rule.id}
      title={view.sentence}
    >
      <td className={cellClass}>
        <span className="flex items-center gap-2">
          <PlaceMark place={rule.place} className="size-5" />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">{name}</span>
            {sub ? (
              <span className="type-meta text-aomi-muted truncate">{sub}</span>
            ) : null}
          </span>
          {isDefault(rule) ? <StatusPill>Default</StatusPill> : null}
        </span>
      </td>
      <td className={cellClass}>
        <span className="flex flex-wrap items-center gap-1.5">
          <span className={chipClass}>
            {rule.token ? (
              <RuleTokenMark rule={rule} catalog={catalog} />
            ) : null}
            {rule.limit ? `${rule.limit.amount} ` : null}
            {tokenLabel(rule)}
          </span>
          <span className={chipClass}>
            {rule.limit ? perWords(rule.limit.per) : "No limit"}
          </span>
        </span>
        {ruleUse(view) === null ? null : (
          <span className="mt-1.5 block md:hidden">{usage}</span>
        )}
      </td>
      <td className={cn(cellClass, "text-aomi-muted max-md:hidden")}>
        <RuleChains chains={rule.chains} />
      </td>
      <td className={cn(cellClass, "max-md:hidden")}>{usage}</td>
      <td className={cn(cellClass, "text-right")}>
        <ActionsMenu
          label={`Actions for ${name}`}
          disabled={busy}
          items={[
            { label: "Edit", icon: PencilSimpleIcon, onSelect: onEdit },
            {
              label: "Delete",
              icon: TrashIcon,
              danger: true,
              onSelect: onDelete,
            },
          ]}
        />
      </td>
    </tr>
  );
}

/** A limit's bar with `120 / 200`, and what is held but not final. */
function RuleUsage({ view }: { view: AomiRuleView }) {
  const use = ruleUse(view);
  if (use === null) return <span className="text-aomi-muted">–</span>;
  return (
    <span className="flex items-center gap-2.5 tabular-nums">
      <span className="bg-aomi-border flex h-[3px] w-12 shrink-0 rounded-full">
        <span
          className={cn(
            "rounded-full",
            use >= NEAR ? "bg-aomi-warning" : "bg-aomi-accent",
          )}
          style={{ width: `${Math.round(use * 100)}%` }}
        />
      </span>
      <span className="flex flex-col whitespace-nowrap">
        <span>
          {view.used}
          <span className="text-aomi-muted"> / {view.rule.limit!.amount}</span>
        </span>
        {Number(view.held) > 0 ? (
          <span className="type-meta text-aomi-muted">+{view.held} held</span>
        ) : null}
      </span>
    </span>
  );
}

/** An icon beside the list that opens a small panel to narrow it. */
function ListTool({
  label,
  Icon,
  active,
  children,
}: {
  label: string;
  Icon: IconComponent;
  /** It is narrowing the list now. */
  active: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={label}
        title={label}
        className={cn(
          "aomi-icon-trigger size-8 shrink-0",
          active ? "text-aomi-accent-strong" : "text-aomi-muted",
        )}
      >
        <Icon className="size-[18px]" />
      </PopoverTrigger>
      <PopoverContent align="end" aria-label={label} className="w-64 p-0">
        {children(() => setOpen(false))}
      </PopoverContent>
    </Popover>
  );
}

const WalletMark = () => <BrandMark brand={AGENT_WALLET} size={16} box={16} />;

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
                {line.held ? (
                  <StatusPill className="ml-2">Held</StatusPill>
                ) : null}
              </td>
              <td className={dataTable.td}>
                {line.place || "–"}
                <span className="text-aomi-muted">
                  {" "}
                  · {tokenChainLabel(line.chain)}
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
