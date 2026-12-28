"use client";

import { Fragment, useContext, useEffect, useMemo, useState } from "react";
import {
  perWords,
  ruleChangePath,
  ruleUse,
  shortAddress,
  tokenChainLabel,
  type AomiAgentWallet,
  type AomiRule,
  type AomiRuleCatalog,
  type AomiRuleHistoryLine,
  type AomiRuleView,
  type AomiWalletRules,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { BrandMark } from "@/account/account-management/controls";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { agentWalletsQuery, ruleCatalogQuery } from "@/account/account-queries";
import { requestSettingsOpen } from "@/account/settings-events";
import { useShellAomi } from "@/account/transport";
import { WalletMenu } from "@/account/wallet-menu";
import { useApprovalAuthority } from "@/commit/approval-authority";
import { useFrameNavigation } from "@/frame/navigation";
import {
  GaugeIcon,
  HandIcon,
  PaperPlaneTiltIcon,
  PlusIcon,
  ReceiptIcon,
  ScrollIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { ago, plural } from "@/lib/format";
import { ScheduledContext } from "@/scheduled/frame";
import { LoadState } from "@/scheduled/load-state";
import { testIds } from "@/test-ids";
import { AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import { LedgerGroup, LedgerRow, ledgerTable } from "@/ui/aomi/ledger-table";
import { Menu, MenuCaret } from "@/ui/aomi/menu";
import { Notice } from "@/ui/aomi/notice";
import { PageBar, PageTools } from "@/ui/aomi/page-bar";
import { PageTitle, pageLayout } from "@/ui/aomi/page-layout";
import { SectionTabs } from "@/ui/aomi/section-tabs";
import { StartCards } from "@/ui/aomi/start-cards";
import { SignInPrompt } from "@/wallet/picker/sign-in-prompt";
import { approveOwnChange } from "./rule-change-card";
import { RuleForm } from "./rule-form";
import { PlaceMark, RuleChains, RuleTokenMark } from "./rule-marks";
import {
  actionWords,
  defaultsLabel,
  draftOf,
  emptyDraft,
  NEAR,
  ownRules,
  placeLabel,
  RULE_STARTS,
  ruleAction,
  ruleDefaults,
  tokenLabel,
  walletPositions,
  withDefault,
  type RuleDefaults,
  type RuleDraft,
  type RulePosition,
} from "./rules-model";
import { rulesErrorCode, rulesFailure } from "./rules-format";
import { useRules } from "./use-rules";

const TABS = ["Rules", "History"] as const;
const START_ICONS = [GaugeIcon, ReceiptIcon, PaperPlaneTiltIcon];

/**
 * What each agent wallet's agent may do without asking, for every agent wallet
 * or the one picked. A change made here is approved by saving it.
 */
export function RulesPage({ wallet }: { wallet?: string }) {
  const { viewer, restoring } = useContext(ScheduledContext)!;
  return (
    <div
      data-testid={testIds.rulesPage}
      className="text-aomi-fg @container min-h-0 flex-1 overflow-y-auto"
    >
      <div className={pageLayout}>
        {viewer ? (
          <Rules key={viewer} picked={wallet} />
        ) : (
          <>
            <PageTitle title="Rules" />
            {restoring ? (
              <LoadState list what="your rules" />
            ) : (
              <SignInPrompt
                icon={<ScrollIcon />}
                title="Your rules are private"
              />
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Rules({ picked }: { picked?: string }) {
  const aomi = useShellAomi();
  const { navigate } = useFrameNavigation();
  const agents = useDisplayQuery(agentWalletsQuery(aomi));
  const wallets = useMemo(
    () =>
      (agents.data?.wallets ?? []).filter(
        (wallet) => wallet.archived_at === null,
      ),
    [agents.data],
  );
  const { held, read, set } = useRules(
    aomi,
    wallets.map(({ id }) => id),
  );
  const catalog = useDisplayQuery(ruleCatalogQuery(aomi)).data ?? null;
  const [tab, setTab] = useState<(typeof TABS)[number]>("Rules");
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<{ wallet: string; draft: RuleDraft }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const positions = usePositions(
    aomi,
    wallets.find(({ id }) => id === form?.wallet),
  );

  const chosen = wallets.find(({ id }) => id === picked);
  const pages = wallets.flatMap((wallet) => {
    const rules = held.get(wallet.id);
    if (!rules || rules === "failed") return [];
    return [{ wallet, rules, own: ownRules(rules.rules) }];
  });
  const failed = wallets.filter(({ id }) => held.get(id) === "failed");
  const loading = !agents.data || pages.length + failed.length < wallets.length;
  // A wallet as it came has nothing to show, unless it was picked.
  const changed = pages.filter(({ rules, own }) => {
    const { apps, sends } = ruleDefaults(rules.rules);
    return own.length || !apps || sends || rules.pending || rules.stopped_until;
  });
  const listed = chosen
    ? pages.filter(({ wallet }) => wallet.id === chosen.id)
    : changed;
  const fresh = !failed.length && !changed.length;

  const open = (draft: RuleDraft, wallet = chosen?.id ?? wallets[0]?.id) => {
    if (!wallet) return;
    setError(undefined);
    setForm({ wallet, draft });
  };
  /** Writes over the rules shown here: ones changed elsewhere since are read
   * again, not overwritten. */
  const change = async (
    wallet: string,
    write: (
      held: AomiWalletRules,
    ) => Promise<{ status: string; rules: AomiWalletRules }>,
    fallback = "Couldn’t save that rule. Try again.",
  ) => {
    const now = held.get(wallet);
    if (!now || now === "failed") return;
    setSaving(true);
    setError(undefined);
    try {
      const { status, rules } = await write(now);
      // The owner asked for it here, so saving it is approving it.
      const pending = status === "waiting" ? rules.pending : null;
      set(pending ? await approveOwnChange(aomi, pending) : rules);
      setForm(undefined);
    } catch (caught) {
      // The form holds a rule as it was: it starts again from what is there now.
      if (rulesErrorCode(caught) === "rules_changed") setForm(undefined);
      setError(rulesFailure(caught, fallback));
      read(wallet);
    } finally {
      setSaving(false);
    }
  };

  const body = () => {
    if (agents.isError && !agents.data)
      return (
        <LoadState
          what="your agent wallets"
          failed
          retry={() => void agents.refetch()}
        />
      );
    if (loading) return <LoadState list what="your rules" />;
    if (!wallets.length)
      return (
        <EmptyState
          icon={<ScrollIcon />}
          title="No agent wallets yet"
          description="Rules say what an agent may do with its wallet."
          action={
            <AomiButton onClick={() => requestSettingsOpen("account")}>
              Open wallets
            </AomiButton>
          }
        />
      );
    if (fresh)
      return (
        <>
          <p className="type-body text-aomi-muted -mt-2">
            Your agent can use apps on its own and asks before it sends money to
            anyone. Add a rule to set your own limits.
          </p>
          <StartCards
            title="Start with a rule"
            cards={RULE_STARTS.map(({ draft, ...card }, index) => ({
              ...card,
              kind: actionWords(draft.action),
              Icon: START_ICONS[index]!,
              onPick: () => open(draft),
            }))}
          />
        </>
      );
    return (
      <>
        <PageBar
          tabs={
            <SectionTabs
              label="Rules"
              items={TABS}
              value={tab}
              onChange={setTab}
              counts={{
                Rules: listed.reduce((sum, { own }) => sum + own.length, 0),
              }}
            />
          }
        >
          <PageTools
            search={{
              label: `Search ${tab.toLowerCase()}`,
              query,
              onChange: setQuery,
            }}
          >
            <WalletMenu
              wallets={wallets.map(({ id, name, addresses }) => ({
                id,
                name,
                brand: AGENT_WALLET,
                addresses: addresses.map(({ address }) => address),
              }))}
              totals={
                new Map(pages.map(({ wallet, own }) => [wallet.id, own.length]))
              }
              format={(count) => plural(count, "rule")}
              value={chosen?.id ?? "all"}
              onChange={(id) =>
                navigate({
                  name: "rules",
                  wallet: id === "all" ? undefined : id,
                })
              }
            />
          </PageTools>
        </PageBar>
        {failed.length ? (
          <Notice onRetry={() => failed.forEach(({ id }) => read(id))}>
            Couldn’t load the rules of{" "}
            {failed.map(({ name }) => name).join(", ")}.
          </Notice>
        ) : null}
        {tab === "History" ? (
          <RuleHistory
            aomi={aomi}
            wallets={chosen ? [chosen] : wallets}
            catalog={catalog}
            query={query}
          />
        ) : (
          <RuleLedger
            listed={listed}
            catalog={catalog}
            query={query}
            onClear={() => setQuery("")}
            busy={saving}
            onOpen={(wallet, rule) => open(draftOf(rule), wallet)}
            onDefault={(wallet, key, on) =>
              void change(wallet, (now) =>
                aomi.account.rules.change(wallet, {
                  revision: now.revision,
                  rules: withDefault(
                    now.rules.map(({ rule }) => rule),
                    key,
                    on,
                  ),
                }),
              )
            }
          />
        )}
      </>
    );
  };

  return (
    <>
      <PageTitle title="Rules">
        <AomiButton
          variant="primary"
          disabled={loading || !wallets.length}
          onClick={() => open(emptyDraft())}
        >
          <PlusIcon />
          Add rule
        </AomiButton>
      </PageTitle>
      {error && !form ? <Notice>{error}</Notice> : null}
      {body()}
      {form ? (
        <RuleForm
          onClose={() => setForm(undefined)}
          wallets={wallets}
          wallet={form.wallet}
          onWallet={(wallet) => setForm({ ...form, wallet })}
          initial={form.draft}
          catalog={catalog}
          positions={positions}
          saving={saving}
          error={error}
          onSave={(rule) =>
            void change(form.wallet, (now) =>
              aomi.account.rules.save(now, rule),
            )
          }
          onDelete={() =>
            void change(
              form.wallet,
              (now) => aomi.account.rules.remove(now, form.draft.id!),
              "Couldn’t delete that rule. Try again.",
            )
          }
        />
      ) : null}
    </>
  );
}

/** The wallet's positions: Take out can name one of them. */
function usePositions(
  aomi: ReturnType<typeof useShellAomi>,
  wallet?: AomiAgentWallet,
) {
  const [positions, setPositions] = useState<RulePosition[]>([]);
  const addresses = wallet?.addresses.map(({ address }) => address).join();
  useEffect(() => {
    setPositions([]);
    if (!addresses) return;
    let live = true;
    aomi.raw.getPortfolio({ wallets: addresses.split(","), stored: true }).then(
      (read) => live && setPositions(walletPositions(read.wallets)),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [aomi, addresses]);
  return positions;
}

const mark =
  "bg-aomi-surface rounded-control text-aomi-fg grid size-8 shrink-0 place-items-center";
const columns = cn(ledgerTable.columns, ledgerTable.head);

function RuleLedger({
  listed,
  catalog,
  query,
  onClear,
  busy,
  onOpen,
  onDefault,
}: {
  listed: {
    wallet: AomiAgentWallet;
    rules: AomiWalletRules;
    own: AomiRuleView[];
  }[];
  catalog: AomiRuleCatalog | null;
  query: string;
  onClear: () => void;
  busy: boolean;
  onOpen: (wallet: string, rule: AomiRule) => void;
  onDefault: (wallet: string, key: keyof RuleDefaults, on: boolean) => void;
}) {
  const wanted = query.trim().toLowerCase();
  const groups = listed
    .map((group) => ({
      ...group,
      own: group.own.filter(({ rule, label }) =>
        [
          label,
          rule.name,
          placeLabel(rule.place, catalog),
          tokenLabel(rule),
          ...(rule.chains?.map(tokenChainLabel) ?? ["All chains"]),
        ]
          .join(" ")
          .toLowerCase()
          .includes(wanted),
      ),
    }))
    .filter(({ own }) => !wanted || own.length);
  if (!groups.length)
    return (
      <EmptyState
        compact
        title="No matching rules"
        action={
          <AomiButton size="sm" onClick={onClear}>
            Show all
          </AomiButton>
        }
      />
    );
  return (
    <div>
      <div className={columns}>
        <span>Rule</span>
        <span>Limit</span>
        <span>Chains</span>
        <span className="pr-[22px] text-right">Used</span>
      </div>
      {groups.map(({ wallet, rules, own }) => (
        <Fragment key={wallet.id}>
          <LedgerGroup>
            <BrandMark brand={AGENT_WALLET} size={16} box={16} />
            <span className="text-aomi-fg truncate">{wallet.name}</span>
            <span className="font-normal whitespace-nowrap max-sm:hidden">
              {wallet.addresses
                .map(({ address }) => shortAddress(address))
                .join(" · ")}
            </span>
            <Defaults
              value={ruleDefaults(rules.rules)}
              wallet={wallet.name}
              disabled={busy}
              onChange={(key, on) => onDefault(wallet.id, key, on)}
            />
          </LedgerGroup>
          <WalletNote rules={rules} />
          {own.map(({ rule, ...view }) => (
            <LedgerRow
              key={rule.id}
              mark={
                <span className={mark}>
                  <PlaceMark place={rule.place} className="size-5" />
                </span>
              }
              name={rule.name ?? placeLabel(rule.place, catalog)}
              description={
                <span className="truncate">
                  {actionWords(ruleAction(rule))}
                  {rule.name ? ` · ${placeLabel(rule.place, catalog)}` : null}
                </span>
              }
              detail={
                <span className="flex items-center gap-1.5">
                  <RuleLimit rule={rule} />
                  {rule.chains ? <RuleChains chains={rule.chains} /> : null}
                </span>
              }
              cells={[
                <>
                  <RuleTokenMark
                    rule={rule}
                    catalog={catalog}
                    className="text-aomi-fg size-4"
                  />
                  <RuleLimit rule={rule} />
                </>,
                <RuleChains key="chains" chains={rule.chains} />,
              ]}
              end={<RuleUsage view={{ rule, ...view }} />}
              open={() => onOpen(wallet.id, rule)}
            />
          ))}
          {own.length ? null : (
            <p className="type-meta text-aomi-muted py-3.5">
              No rules for this wallet.
            </p>
          )}
        </Fragment>
      ))}
    </div>
  );
}

const RuleLimit = ({ rule }: { rule: AomiRule }) => (
  <span>
    <span className="text-aomi-fg">
      {rule.limit ? `${rule.limit.amount} ` : null}
      {tokenLabel(rule)}
    </span>{" "}
    {rule.limit ? perWords(rule.limit.per) : "no limit"}
  </span>
);

/** `0.02 / 0.03` over a small bar, amber near the limit. */
function RuleUsage({ view }: { view: AomiRuleView }) {
  const use = ruleUse(view);
  if (use === null) return <span>–</span>;
  const near = use >= NEAR;
  return (
    <span className="flex flex-col items-end gap-1.5 whitespace-nowrap tabular-nums">
      <span>
        <span className={near ? "text-aomi-warning-ink" : "text-aomi-fg"}>
          {view.used}
        </span>{" "}
        / {view.rule.limit!.amount}
      </span>
      <span className="bg-aomi-border block h-1 w-20 overflow-hidden rounded-full">
        <span
          className={cn(
            "block h-full rounded-full",
            near ? "bg-aomi-warning" : "bg-aomi-accent",
          )}
          style={{ width: `${use * 100}%` }}
        />
      </span>
    </span>
  );
}

/** What the agent does where no rule says, and the menu that changes it. */
function Defaults({
  value,
  wallet,
  disabled,
  onChange,
}: {
  value: RuleDefaults;
  wallet: string;
  disabled: boolean;
  onChange: (key: keyof RuleDefaults, on: boolean) => void;
}) {
  const options = (key: keyof RuleDefaults) =>
    [true, false].map((on) => ({
      id: `${key}:${on}`,
      label: on ? "Go ahead" : "Ask me",
      onSelect: () => {
        if (value[key] !== on) onChange(key, on);
      },
    }));
  return (
    <Menu
      label={`What ${wallet} does without a rule`}
      align="end"
      disabled={disabled}
      value={[`apps:${value.apps}`, `sends:${value.sends}`]}
      groups={[
        { label: "Apps", options: options("apps") },
        { label: "Sends", options: options("sends") },
      ]}
    >
      <button
        type="button"
        className="hover:text-aomi-fg data-[state=open]:text-aomi-fg ml-auto flex min-w-0 items-center gap-1 text-left font-normal transition-colors"
      >
        <span className="truncate">Otherwise: {defaultsLabel(value)}</span>
        <MenuCaret className="size-3 text-current" />
      </button>
    </Menu>
  );
}

/** What holds a wallet up: the agent stopped it, or a change waits. */
function WalletNote({ rules }: { rules: AomiWalletRules }) {
  const authority = useApprovalAuthority();
  const line =
    "type-meta text-aomi-muted border-aomi-border-soft flex items-center gap-1.5 border-b py-2.5";
  return (
    <>
      {rules.stopped_until ? (
        <p className={line}>
          <HandIcon className="size-4 shrink-0" />
          Stopped by the agent until 00:00 UTC
        </p>
      ) : null}
      {rules.pending ? (
        <p className={line}>
          A change is waiting for approval
          {authority ? (
            <a
              href={ruleChangePath(rules.pending.id)}
              className="text-aomi-fg ml-auto font-medium"
            >
              Review
            </a>
          ) : null}
        </p>
      ) : null}
    </>
  );
}

/** What the wallets did that their rules counted, newest first. */
function RuleHistory({
  aomi,
  wallets,
  catalog,
  query,
}: {
  aomi: ReturnType<typeof useShellAomi>;
  wallets: readonly AomiAgentWallet[];
  catalog: AomiRuleCatalog | null;
  query: string;
}) {
  const [lines, setLines] = useState<
    (AomiRuleHistoryLine & { wallet: string })[] | "failed"
  >();
  const [reads, setReads] = useState(0);
  const ids = wallets.map(({ id }) => id).join();
  useEffect(() => {
    let live = true;
    setLines(undefined);
    Promise.all(
      wallets.map(async ({ id, name }) =>
        (await aomi.account.rules.history(id)).map((line) => ({
          ...line,
          wallet: name,
        })),
      ),
    ).then(
      (all) => live && setLines(all.flat().sort((a, b) => b.at - a.at)),
      () => live && setLines("failed"),
    );
    return () => {
      live = false;
    };
    // The wallets by id: a refreshed list of the same ones is no new read.
  }, [aomi, ids, reads]);
  if (!lines || lines === "failed")
    return (
      <LoadState
        list
        what="the history"
        failed={lines === "failed"}
        retry={() => setReads((count) => count + 1)}
      />
    );
  const wanted = query.trim().toLowerCase();
  const shown = lines.filter(({ place, symbol, chain }) =>
    `${place} ${symbol} ${tokenChainLabel(chain)}`
      .toLowerCase()
      .includes(wanted),
  );
  if (!shown.length)
    return (
      <EmptyState
        compact
        title={lines.length ? "No matches" : "Nothing here yet"}
        description={
          lines.length ? undefined : "What counts against a rule shows up here."
        }
      />
    );
  return (
    <div>
      <div className={columns}>
        <span>Where</span>
        <span>Amount</span>
        <span>Chain</span>
        <span className="text-right">When</span>
      </div>
      {shown.map((line, index) => {
        const app = catalog?.apps.find(({ label }) => label === line.place);
        const token = catalog?.tokens.find(
          ({ symbol }) => symbol === line.symbol,
        );
        const amount = (
          <span className="text-aomi-fg">
            {line.amount} {line.symbol}
          </span>
        );
        return (
          <LedgerRow
            key={`${line.at}-${index}`}
            mark={
              <span className={mark}>
                <PlaceMark
                  className="size-5"
                  place={
                    app
                      ? { kind: "app", id: app.id }
                      : line.action === "send"
                        ? { kind: "address", address: line.place }
                        : { kind: "any_app" }
                  }
                />
              </span>
            }
            name={
              (line.action === "send"
                ? shortAddress(line.place)
                : line.place) || "–"
            }
            description={
              <span className="truncate">
                {actionWords(line.action)}
                {wallets.length > 1 ? ` · ${line.wallet}` : null}
              </span>
            }
            detail={amount}
            cells={[
              <>
                <RuleTokenMark
                  rule={{ token: token?.id, symbol: line.symbol }}
                  catalog={catalog}
                  className="text-aomi-fg size-4"
                />
                {amount}
              </>,
              <RuleChains key="chains" chains={[line.chain]} />,
            ]}
            end={
              <span title={new Date(line.at * 1000).toLocaleString()}>
                {ago(line.at)}
              </span>
            }
          />
        );
      })}
    </div>
  );
}
