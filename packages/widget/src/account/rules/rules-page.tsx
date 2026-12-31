"use client";

import { useContext, useMemo, useState, type ReactNode } from "react";
import type { AomiAgentWallet, AomiRules } from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { BrandMark } from "@/account/account-management/controls";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { agentWalletsQuery } from "@/account/account-queries";
import { requestSettingsOpen } from "@/account/settings-events";
import { useShellAomi } from "@/account/transport";
import { useFrameNavigation } from "@/frame/navigation";
import {
  GlobeIcon,
  PlusIcon,
  ScrollIcon,
  SquaresFourIcon,
  UserIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { ShowMoreButton } from "@/portfolio/parts";
import { ScheduledContext } from "@/scheduled/frame";
import { LoadState } from "@/scheduled/load-state";
import { testIds } from "@/test-ids";
import { AomiButton } from "@/ui/aomi/button";
import { EmptyState } from "@/ui/aomi/empty-state";
import { ledgerTable } from "@/ui/aomi/ledger-table";
import { listGroupClass } from "@/ui/aomi/list-group";
import { Menu } from "@/ui/aomi/menu";
import { Notice } from "@/ui/aomi/notice";
import { PageBar, PageTools } from "@/ui/aomi/page-bar";
import { PageTitle, pageLayout } from "@/ui/aomi/page-layout";
import { ScrollRows } from "@/ui/aomi/scroll-rows";
import { SectionTabs } from "@/ui/aomi/section-tabs";
import { SignInPrompt } from "@/wallet/picker/sign-in-prompt";
import { RuleChangePanel } from "./rule-change-card";
import { RuleChanges } from "./rule-changes";
import type { CatalogRead } from "./rule-form";
import { PlaceMark, RuleTokenMark } from "./rule-marks";
import { EntryRow, LimitTile, RestRow, rowColumns } from "./rule-row";
import {
  RuleSheet,
  useRuleCatalog,
  useSaveRules,
  type RuleTarget,
} from "./rule-sheet";
import { entryViews, everywhereLimits, type EntryView } from "./rules-model";
import { useRules } from "./use-rules";

const TABS = ["Rules", "Changes"] as const;

/** What one agent wallet's agent may do without asking, and who changed it. */
export function RulesPage({ wallet }: { wallet?: string }) {
  const { viewer, restoring } = useContext(ScheduledContext)!;
  return (
    <div
      data-testid={testIds.rulesPage}
      className="text-aomi-fg @container min-h-0 flex-1 overflow-y-auto"
    >
      <div className={pageLayout}>
        <PageTitle title="Rules" />
        {viewer ? (
          <Wallets key={viewer} picked={wallet} />
        ) : restoring ? (
          <LoadState list what="your rules" />
        ) : (
          <SignInPrompt icon={<ScrollIcon />} title="Your rules are private" />
        )}
      </div>
    </div>
  );
}

function Wallets({ picked }: { picked?: string }) {
  const agents = useDisplayQuery(agentWalletsQuery(useShellAomi()));
  const { wallets, chosen } = useMemo(() => {
    const all = agents.data?.wallets ?? [];
    // An archived wallet's rules can still be read, by its own link.
    const wallets = all.filter(
      ({ id, archived_at }) => archived_at === null || id === picked,
    );
    return {
      wallets,
      chosen: wallets.find(({ id }) => id === picked) ?? wallets[0],
    };
  }, [agents.data, picked]);
  if (!agents.data)
    return (
      <LoadState
        list
        what="your agent wallets"
        failed={agents.isError}
        retry={() => void agents.refetch()}
      />
    );
  if (!chosen)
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
  return <WalletPage key={chosen.id} wallets={wallets} wallet={chosen} />;
}

function WalletPage({
  wallets,
  wallet,
}: {
  wallets: readonly AomiAgentWallet[];
  wallet: AomiAgentWallet;
}) {
  const aomi = useShellAomi();
  const { navigate } = useFrameNavigation();
  const catalog = useRuleCatalog();
  const { rules, read, retry, set } = useRules(aomi, wallet.id);
  const { saving, error, clear, save } = useSaveRules(set);
  const [tab, setTab] = useState<(typeof TABS)[number]>("Rules");
  const [target, setTarget] = useState<RuleTarget | null>(null);
  const [change, setChange] = useState<string>();
  const ready = rules && rules !== "failed" ? rules : null;
  const open = (next: RuleTarget | null) => {
    clear();
    setTarget(next);
  };
  const readOnly =
    ready?.wallet.standing === "archived" || wallet.archived_at !== null;
  const waiting = ready?.waiting;

  return (
    <>
      <PageBar
        tabs={
          <SectionTabs
            label="Rules"
            items={TABS}
            value={tab}
            onChange={setTab}
            waiting={waiting ? { Changes: 1 } : undefined}
          />
        }
      >
        <PageTools>
          <Menu
            label="Wallet"
            align="end"
            search={wallets.length > 7 ? "wallets" : undefined}
            value={wallet.id}
            options={wallets.map(({ id, name }) => ({
              id,
              label: name,
              leading: <BrandMark brand={AGENT_WALLET} size={14} box={16} />,
            }))}
            onChange={(id) => navigate({ name: "rules", wallet: id })}
          />
        </PageTools>
      </PageBar>
      {error && !target ? <Notice>{error}</Notice> : null}
      {tab === "Changes" ? (
        <RuleChanges
          catalog={catalog.data}
          walletId={wallet.id}
          revision={`${ready?.revision}:${waiting?.id}`}
          onOpen={setChange}
        />
      ) : ready ? (
        <>
          {readOnly ? (
            <Notice tone="neutral">
              This wallet is archived. Its rules can’t be changed.
            </Notice>
          ) : ready.wallet.standing === "paused" ? (
            <Notice tone="neutral">
              This wallet is paused. Nothing runs until you resume it.
            </Notice>
          ) : null}
          <RuleSections
            rules={ready}
            catalog={catalog}
            readOnly={readOnly}
            onOpen={open}
          />
        </>
      ) : (
        <LoadState
          list
          what="your rules"
          failed={rules === "failed"}
          retry={() => retry(wallet.id)}
        />
      )}
      {ready && target ? (
        <RuleSheet
          target={target}
          onTarget={open}
          rules={ready}
          catalog={catalog}
          readOnly={readOnly}
          saving={saving}
          error={error}
          onSave={(edit) =>
            void save(ready, edit).then((outcome) => {
              if (outcome === "failed") return;
              // What the form was made from is gone: the page shows what is.
              setTarget(null);
              if (outcome === "moved") read(wallet.id);
            })
          }
        />
      ) : null}
      {change ? (
        <RuleChangePanel
          backdrop
          client={aomi}
          changeId={change}
          onDecided={set}
          onClose={() => setChange(undefined)}
        />
      ) : null}
    </>
  );
}

function Section({
  title,
  add,
  onAdd,
  children,
}: {
  title: string;
  add: string;
  /** Left out for rules that can only be read. */
  onAdd?: () => void;
  children: ReactNode;
}) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <div className="flex min-h-7 items-center justify-between">
        <h2 className="type-row">{title}</h2>
        {onAdd ? (
          <AomiButton
            variant="ghost"
            size="sm"
            className="-mr-2"
            onClick={onAdd}
          >
            <PlusIcon />
            {add}
          </AomiButton>
        ) : null}
      </div>
      {children}
    </section>
  );
}

/** The first few, then the rest behind a button, scrolling inside itself. */
function Few<T>({
  items,
  first,
  label,
  mark,
  children,
}: {
  items: readonly T[];
  first: number;
  label: string;
  mark: (item: T) => ReactNode;
  children: (shown: readonly T[]) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  if (items.length <= first) return children(items);
  return (
    <>
      {open ? (
        <ScrollRows max={420} label={label} className="-mx-2 px-2">
          {children(items)}
        </ScrollRows>
      ) : (
        children(items.slice(0, first))
      )}
      <div className="pt-2">
        <ShowMoreButton
          open={open}
          count={items.length - first}
          usd={null}
          marks={items.slice(first, first + 3).map((item, index) => (
            <span
              key={index}
              className="flex size-[18px] items-center justify-center"
            >
              {mark(item)}
            </span>
          ))}
          onToggle={() => setOpen(!open)}
        />
      </div>
    </>
  );
}

const Head = ({ first }: { first: string }) => (
  <div className={cn(rowColumns, ledgerTable.head)}>
    <span>{first}</span>
    <span>Access</span>
    <span>Limit</span>
    <span className="pr-[22px] text-right">Used</span>
  </div>
);

function RuleSections({
  rules,
  catalog: { data: catalog },
  readOnly,
  onOpen,
}: {
  rules: AomiRules;
  catalog: CatalogRead;
  readOnly: boolean;
  onOpen: (target: RuleTarget) => void;
}) {
  const limits = everywhereLimits(rules);
  const apps = entryViews(rules, "app");
  const everywhere = limits.length > 0;
  const add = (target: RuleTarget) =>
    readOnly ? undefined : () => onOpen(target);
  const rows = (kind: EntryView["kind"], first: number, label: string) => (
    <Few
      items={kind === "app" ? apps : entryViews(rules, "address")}
      first={first}
      label={label}
      mark={({ entry }) => (
        <PlaceMark place={{ kind, who: entry.who }} className="size-3" />
      )}
    >
      {(shown) =>
        shown.map((view) => (
          <EntryRow
            key={view.entry.who}
            view={view}
            everywhere={everywhere}
            catalog={catalog}
            onOpen={() =>
              onOpen({ on: "entry", kind, who: view.entry.who, step: "view" })
            }
          />
        ))
      }
    </Few>
  );
  return (
    <>
      <Section
        title="Everywhere"
        add="Add token"
        onAdd={add({ on: "new-limit" })}
      >
        {everywhere ? (
          <Few
            items={limits}
            first={3}
            label="Everywhere limits"
            mark={({ limit }) => (
              <RuleTokenMark token={limit.token} catalog={catalog} />
            )}
          >
            {(shown) => (
              <div className="grid grid-cols-1 gap-3 @[34rem]:grid-cols-2 @[52rem]:grid-cols-3">
                {shown.map((view) => (
                  <LimitTile
                    key={view.limit.id}
                    view={view}
                    catalog={catalog}
                    onOpen={() =>
                      onOpen({ on: "limit", id: view.limit.id, step: "view" })
                    }
                  />
                ))}
              </div>
            )}
          </Few>
        ) : (
          <div
            className={cn(
              listGroupClass,
              "flex min-h-16 items-center gap-3 px-4 py-3",
            )}
          >
            <GlobeIcon
              aria-hidden
              className="text-aomi-muted size-5 shrink-0"
            />
            <span className="type-row min-w-0 flex-1 font-medium">
              No limit
            </span>
            {readOnly ? null : (
              <AomiButton
                variant="primary"
                size="sm"
                onClick={() => onOpen({ on: "new-limit" })}
              >
                Set a limit
              </AomiButton>
            )}
          </div>
        )}
      </Section>
      <Section
        title="Apps"
        add="Add app"
        onAdd={add({ on: "new-entry", kind: "app" })}
      >
        <div>
          <Head first="App" />
          <RestRow
            icon={<SquaresFourIcon className="size-4" />}
            name="Other supported apps"
            description={
              apps.length
                ? "Every app without a row"
                : "Every app Aomi supports"
            }
            access={rules.coverage.other_apps.text}
            limit={
              rules.rules.other_apps === "run" ? { everywhere } : undefined
            }
            onOpen={add({ on: "other-apps" })}
          />
          {rows("app", 5, "Apps")}
        </div>
      </Section>
      <Section
        title="Addresses"
        add="Add address"
        onAdd={add({ on: "new-entry", kind: "address" })}
      >
        <div>
          <Head first="Address" />
          <RestRow
            icon={<UserIcon className="size-4" />}
            name="New addresses"
            description="And unknown contracts"
            access="Asks you first"
          />
          {rows("address", 3, "Addresses")}
        </div>
      </Section>
    </>
  );
}
