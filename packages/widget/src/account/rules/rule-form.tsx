"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import {
  rulesDraft,
  tokenChainLabel,
  type AomiRuleAccess,
  type AomiRuleAction,
  type AomiRuleCatalog,
  type AomiRuleCatalogApp,
  type AomiRulePer,
  type AomiRules,
  sameRuleAddress,
} from "@aomi-labs/client";
import { useProtected } from "@/account/protection/protection-context";
import { OnChain } from "@/account/protection/protection-marks";
import { chainWords } from "@/account/protection/protection-model";
import { Field } from "@/ui/aomi/labelled";
import { useShellAomi } from "@/account/transport";
import { CaretDownIcon, GlobeIcon, PlusIcon, XIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { LoadState } from "@/scheduled/load-state";
import { SheetFooter, SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { AomiButton } from "@/ui/aomi/button";
import { Fact, Facts } from "@/ui/aomi/fact";
import { fieldClass, FormField } from "@/ui/aomi/form-field";
import { Menu } from "@/ui/aomi/menu";
import { Notice } from "@/ui/aomi/notice";
import { Segmented } from "@/ui/aomi/segmented";
import { Switch } from "@/ui/aomi/switch";
import {
  ACTION_ICONS,
  ChainMark,
  PERIODS,
  PlaceMark,
  RuleChains,
  RuleTokenMark,
} from "./rule-marks";
import {
  actionWords,
  addressFamily,
  amountFits,
  askEveryTime,
  chainFamily,
  dropEntry,
  dropEverywhere,
  editEntry,
  editLimit,
  newLimit,
  putEntry,
  putEverywhere,
  readyLimits,
  tokenLabel,
  type EntryDraft,
  type EntryView,
  type LimitDraft,
  type LimitView,
  type RulesEdit,
} from "./rules-model";

/** The catalog a form picks from, read by the page. */
export type CatalogRead = {
  data: AomiRuleCatalog | null;
  failed: boolean;
  retry: () => void;
};
export type FormProps = {
  rules: AomiRules;
  catalog: CatalogRead;
  saving: boolean;
  error?: string;
  onSave: (edit: RulesEdit) => void;
  /** Back to what the form opened from. */
  onCancel: () => void;
  onClose: () => void;
};

/** Of these chains, the ones that check a rule themselves. */
const useHeldOn = () => {
  const { chains } = useProtected();
  return (among: readonly string[]) =>
    chains.filter((chain) => among.includes(chain));
};

/** Who checks a field, once protection is on. */
function Checks({
  chains,
  children,
}: {
  chains: readonly string[];
  children?: ReactNode;
}) {
  const { shown } = useProtected();
  if (!shown) return null;
  return (
    <span className="type-meta">
      {chains.length ? <OnChain>{children}</OnChain> : "Aomi only"}
    </span>
  );
}

/** While protection is off: the way to turn it on, for the whole wallet. */
function OnlyAomi() {
  const { turnOn } = useProtected();
  return turnOn ? (
    <p className="type-meta text-aomi-muted">
      Only Aomi checks this now.{" "}
      <button
        type="button"
        onClick={turnOn}
        className="text-aomi-fg font-medium hover:underline"
      >
        Turn on protection
      </button>
    </p>
  ) : null;
}

/** The button of a form: how many signatures it takes, when the chain checks it. */
const saveLabel = (signatures: number, otherwise: string) =>
  signatures
    ? `Continue · ${signatures} signature${signatures === 1 ? "" : "s"}`
    : otherwise;

/** What the server says this edit does beyond its own fields. */
function useNotes(rules: AomiRules, edit: RulesEdit | null) {
  const aomi = useShellAomi();
  const [notes, setNotes] = useState<string[]>([]);
  const [signatures, setSignatures] = useState(0);
  const held = useMemo(() => rulesDraft(rules), [rules]);
  const next = edit ? JSON.stringify(edit(held.rules)) : null;
  const changed = next !== null && next !== JSON.stringify(held.rules);
  const { id } = rules.wallet;
  useEffect(() => {
    setNotes([]);
    if (!changed) return setSignatures(0);
    const read = new AbortController();
    const timer = window.setTimeout(() => {
      aomi.account.rules
        .preview(
          id,
          { revision: held.revision, rules: JSON.parse(next) },
          { signal: read.signal },
        )
        .then(
          (preview) => {
            if (read.signal.aborted) return;
            setNotes(preview.notes);
            setSignatures(preview.sign.length);
          },
          // Saving says what is wrong.
          () => undefined,
        );
    }, 300);
    return () => {
      window.clearTimeout(timer);
      read.abort();
    };
  }, [aomi, id, held, next, changed]);
  return { notes, signatures, changed };
}

/** What every form ends with: notes, a failure, Cancel and Save. */
function FormEnd({
  rules,
  edit,
  saving,
  error,
  onSave,
  onCancel,
  children,
}: Pick<FormProps, "rules" | "saving" | "error" | "onSave" | "onCancel"> & {
  /** Null while something is missing. */
  edit: RulesEdit | null;
  children: ReactNode;
}) {
  const { notes, signatures, changed } = useNotes(rules, edit);
  return (
    <form
      className="contents"
      onSubmit={(event) => {
        event.preventDefault();
        if (edit && changed && !saving) onSave(edit);
      }}
    >
      <div data-rule-form className={sheetBody}>
        {children}
        {notes.map((note) => (
          <Notice key={note} tone="neutral">
            {note}
          </Notice>
        ))}
        {error ? <Notice>{error}</Notice> : null}
      </div>
      <SheetFooter>
        <AomiButton disabled={saving} onClick={onCancel}>
          Cancel
        </AomiButton>
        <AomiButton
          type="submit"
          variant="primary"
          busy={saving}
          disabled={saving || !edit || !changed}
        >
          {saveLabel(signatures, "Save")}
        </AomiButton>
      </SheetFooter>
    </form>
  );
}

const tokenOptions = (
  catalog: AomiRuleCatalog,
  chains: readonly string[] | null,
) =>
  catalog.tokens
    .filter(
      (token) => !chains || token.chains.some((id) => chains.includes(id)),
    )
    .map(({ id, symbol, name, chains }) => ({
      id,
      label: symbol,
      // One named only by its symbol says where it is instead.
      detail:
        name && name !== symbol ? name : chains.map(tokenChainLabel).join(", "),
      leading: <RuleTokenMark token={id} catalog={catalog} />,
    }));

/** One limit: what it counts, its amount and how often it starts again. */
function LimitLine({
  limit,
  catalog,
  chains = null,
  actions,
  markets = [],
  onChange,
  onRemove,
}: {
  limit: LimitDraft;
  catalog: AomiRuleCatalog;
  /** Only tokens on these chains. */
  chains?: readonly string[] | null;
  /** What this place can count; left out Everywhere, which counts one token. */
  actions?: readonly AomiRuleAction[];
  markets?: AomiRuleCatalogApp["markets"];
  onChange: (patch: Partial<LimitDraft>) => void;
  onRemove?: () => void;
}) {
  const symbol = tokenLabel(limit.token, catalog);
  const tokens = {
    label: "Token",
    search: "tokens",
    value: limit.token,
    options: tokenOptions(catalog, chains),
    onChange: (token: string) => onChange({ token }),
  };
  const Icon = ACTION_ICONS[limit.action];
  const wrong = limit.amount !== "" && !amountFits(limit.amount);
  return (
    <div className="flex flex-col gap-2">
      <div
        role="group"
        aria-label={actions ? `${actionWords(limit.action)} ${symbol}` : symbol}
        className={cn(
          "grid items-center gap-2 whitespace-nowrap max-sm:grid-cols-[1fr_1fr_2rem] max-sm:[&>:nth-child(3)]:order-4 max-sm:[&>:nth-child(3)]:col-span-2",
          actions
            ? "grid-cols-[1fr_1.1fr_1fr_2rem]"
            : "grid-cols-[1fr_1fr_1fr_2rem]",
        )}
      >
        {!actions ? (
          <Menu
            look="field"
            {...tokens}
            trigger={
              <>
                <RuleTokenMark token={limit.token} catalog={catalog} />
                <span className="truncate">{symbol}</span>
              </>
            }
          />
        ) : actions.length > 1 ? (
          <Menu
            look="field"
            label="What"
            value={limit.action}
            options={actions.map((id) => {
              const Icon = ACTION_ICONS[id];
              return {
                id,
                label: actionWords(id),
                leading: <Icon className="size-4" />,
              };
            })}
            onChange={(action) =>
              onChange({ action: action as AomiRuleAction })
            }
          />
        ) : (
          <span className={cn(cell, "px-3")}>
            {Icon ? <Icon aria-hidden className="size-3.5 shrink-0" /> : null}
            {actionWords(limit.action)}
          </span>
        )}
        <span
          className={cn(
            cell,
            "focus-within:ring-aomi-ring focus-within:ring-2",
            wrong && "ring-aomi-danger ring-1",
          )}
        >
          <input
            aria-label="Amount"
            aria-invalid={wrong || undefined}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0"
            data-page-focus={limit.amount ? undefined : ""}
            value={limit.amount}
            onChange={(event) => onChange({ amount: event.target.value })}
            className="placeholder:text-aomi-muted h-full min-w-0 flex-1 bg-transparent pl-3 tabular-nums outline-none"
          />
          {actions ? (
            <Menu {...tokens} align="end">
              <button
                type="button"
                aria-label="Token"
                className="type-meta focus-visible:ring-aomi-ring rounded-control mr-1.5 flex h-7 max-w-[60%] shrink-0 items-center gap-1 px-1.5 outline-none focus-visible:ring-2"
              >
                <RuleTokenMark token={limit.token} catalog={catalog} />
                <span className="truncate">{symbol}</span>
                <CaretDownIcon
                  aria-hidden
                  className="text-aomi-muted size-3 shrink-0"
                />
              </button>
            </Menu>
          ) : null}
        </span>
        <Menu
          look="field"
          label="How often"
          value={limit.per}
          options={PERIODS}
          onChange={(per) => onChange({ per: per as AomiRulePer })}
        />
        {onRemove ? (
          <AomiButton
            variant="ghost"
            size="icon-sm"
            aria-label="Remove limit"
            onClick={onRemove}
          >
            <XIcon className="size-4" />
          </AomiButton>
        ) : null}
      </div>
      {markets.length ? (
        <Menu
          look="field"
          label="Market"
          prefix="Market"
          search="markets"
          value={limit.position ?? ""}
          options={[
            { id: "", label: "All markets" },
            ...markets.map(({ id, name, chains }) => ({
              id,
              label: name,
              detail: chains.map(tokenChainLabel).join(", "),
            })),
          ]}
          // Also one the catalog no longer lists.
          trigger={
            <span className="min-w-0 truncate">
              {limit.position
                ? (markets.find(({ id }) => id === limit.position)?.name ??
                  limit.position)
                : "All markets"}
            </span>
          }
          onChange={(id) => onChange({ position: id || undefined })}
        />
      ) : null}
      {limit.amount.includes(",") ? (
        <p role="alert" className="type-meta text-aomi-danger">
          Use a point for decimals, like 1.5.
        </p>
      ) : null}
    </div>
  );
}
const cell =
  "bg-aomi-surface-2 rounded-control type-row flex h-10 min-w-0 items-center gap-2 font-normal max-md:h-11 max-md:text-base";

const AddLine = ({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) => (
  <div>
    <AomiButton variant="ghost" size="sm" className="-ml-2" onClick={onClick}>
      <PlusIcon />
      {children}
    </AomiButton>
  </div>
);

/** Several limits being typed, by their own keys. */
function useLimits(initial: () => LimitDraft[]) {
  const [limits, setLimits] = useState(initial);
  return {
    limits,
    setLimits,
    change: (key: string) => (patch: Partial<LimitDraft>) =>
      setLimits((held) =>
        held.map((limit) =>
          limit.key === key ? { ...limit, ...patch } : limit,
        ),
      ),
    remove: (key: string) => () =>
      setLimits((held) => held.filter((limit) => limit.key !== key)),
    add: (limit: LimitDraft) => setLimits((held) => [...held, limit]),
  };
}

/** USDC, or the first token these chains have. */
const firstToken = (
  catalog: AomiRuleCatalog | null,
  chains: readonly string[] | null,
  taken: readonly string[] = [],
) => {
  const there = (catalog?.tokens ?? []).filter(
    (token) =>
      !taken.includes(token.id) &&
      (!chains || token.chains.some((id) => chains.includes(id))),
  );
  return (there.find(({ id }) => id === "usdc") ?? there[0])?.id ?? "usdc";
};

const Wait = ({ catalog }: { catalog: CatalogRead }) => (
  <div className={sheetBody}>
    <LoadState
      what="apps and tokens"
      failed={catalog.failed}
      retry={catalog.retry}
    />
  </div>
);

/** New Everywhere limits, or the one being edited. */
export function EverywhereForm({
  limit: edited,
  amount,
  ...props
}: FormProps & {
  limit?: LimitView;
  /** What the limit has to be raised to. */
  amount?: string;
}) {
  const { rules, catalog, onClose } = props;
  const taken = rules.rules.everywhere.map(({ token }) => token);
  const { limits, change, remove, add } = useLimits(() => [
    edited
      ? { ...editLimit(edited.limit), ...(amount ? { amount } : {}) }
      : newLimit("spend", firstToken(catalog.data, null, taken)),
  ]);
  const ready = readyLimits(limits);
  const heldOn = useHeldOn();
  const tokenChains = limits.flatMap(
    ({ token }) =>
      catalog.data?.tokens.find(({ id }) => id === token)?.chains ?? [],
  );
  return (
    <>
      <SheetHeader
        title="Everywhere"
        description={
          edited
            ? `${tokenLabel(edited.limit.token, catalog.data)} · ${rules.wallet.name}`
            : rules.wallet.name
        }
        mark={<GlobeIcon className="size-5" />}
        onClose={onClose}
      />
      {catalog.data ? (
        <FormEnd {...props} edit={ready?.length ? putEverywhere(ready) : null}>
          <Field
            label="At most"
            side={
              <Checks chains={heldOn(tokenChains)}>
                On chain, for each chain
              </Checks>
            }
          >
            {limits.map((limit) => (
              <LimitLine
                key={limit.key}
                limit={limit}
                catalog={catalog.data!}
                onChange={change(limit.key)}
                onRemove={limits.length > 1 ? remove(limit.key) : undefined}
              />
            ))}
            {edited ? null : (
              <AddLine
                onClick={() =>
                  add(
                    newLimit(
                      "spend",
                      firstToken(catalog.data, null, [
                        ...taken,
                        ...limits.map(({ token }) => token),
                      ]),
                    ),
                  )
                }
              >
                Add token
              </AddLine>
            )}
          </Field>
          <OnlyAomi />
        </FormEnd>
      ) : (
        <Wait catalog={catalog} />
      )}
    </>
  );
}

const APP_ACTIONS: readonly AomiRuleAction[] = ["spend", "borrow", "take_out"];

/** A new app or address, or the one being edited. */
export function EntryForm({
  kind,
  view,
  raise,
  ...props
}: FormProps & {
  kind: EntryView["kind"];
  view?: EntryView;
  /** The limit to raise, and what it has to be. */
  raise?: { limit: string; amount: string };
}) {
  const { rules, onClose } = props;
  const catalog = props.catalog.data;
  const [draft, setDraft] = useState<Omit<EntryDraft, "limits">>(
    () => view?.entry ?? { who: "", chains: [], access: "run" },
  );
  const { limits, setLimits, change, remove, add } = useLimits(() =>
    view
      ? editEntry(view.entry).limits.map((limit) =>
          limit.id && limit.id === raise?.limit
            ? { ...limit, amount: raise.amount }
            : limit,
        )
      : [],
  );
  const set = (patch: Partial<EntryDraft>) =>
    setDraft((held) => ({ ...held, ...patch }));
  const address = kind === "address";
  const who = draft.who.trim();
  const { chains } = draft;
  const heldOn = useHeldOn();
  const signs = heldOn(chains);

  const app = address ? undefined : catalog?.apps.find(({ id }) => id === who);
  const family = address ? addressFamily(who) : null;
  const held = address ? rules.rules.addresses : rules.rules.apps;
  const twice = !view && held.some((entry) => sameRuleAddress(entry.who, who));
  const offered = (catalog?.chains ?? []).filter(({ id }) =>
    address
      ? !family || chainFamily(id) === family
      : app?.chains.includes(id) || chains.includes(id),
  );
  const actions: readonly AomiRuleAction[] = address
    ? ["send"]
    : APP_ACTIONS.filter((action) => app?.actions.includes(action));

  const ready = readyLimits(limits);
  const name = draft.name?.trim();
  const entry =
    ready && who && chains.length && !twice && (!address || family)
      ? {
          who: view?.entry.who ?? who,
          ...(name ? { name } : {}),
          chains,
          access: draft.access,
          limits: ready,
        }
      : null;

  const pickApp = (id: string) => {
    const next = catalog?.apps.find((one) => one.id === id);
    if (!next) return;
    set({ who: id, chains: next.chains });
    setLimits((now) =>
      now.map(({ position: _position, ...limit }) => ({
        ...limit,
        action: next.actions.includes(limit.action) ? limit.action : "spend",
      })),
    );
  };
  const typeAddress = (value: string) => {
    const next = addressFamily(value.trim());
    // It starts on every chain it can be on.
    const fits =
      next === family || !next
        ? chains
        : (catalog?.chains ?? [])
            .map(({ id }) => id)
            .filter((id) => chainFamily(id) === next);
    set({ who: value, chains: fits });
  };

  return (
    <>
      <SheetHeader
        title={view ? view.name : address ? "Add address" : "Add app"}
        description={view ? `Edit · ${rules.wallet.name}` : rules.wallet.name}
        mark={
          view ? (
            <PlaceMark
              place={{ kind, who: view.entry.who }}
              className="size-5"
            />
          ) : undefined
        }
        onClose={onClose}
      />
      {catalog ? (
        <FormEnd
          {...props}
          edit={entry && putEntry(kind, entry, view?.entry.who)}
        >
          {address ? (
            <div className="grid grid-cols-[1fr_1.6fr] gap-3 max-sm:grid-cols-1">
              <FormField label="Name">
                <input
                  className={fieldClass}
                  maxLength={60}
                  autoComplete="off"
                  data-page-focus={view ? undefined : ""}
                  value={draft.name ?? ""}
                  onChange={(event) => set({ name: event.target.value })}
                />
              </FormField>
              <FormField
                label="Address"
                error={
                  who && !family
                    ? "That isn’t a valid address."
                    : twice
                      ? "That address is already there."
                      : undefined
                }
              >
                <input
                  className={cn(fieldClass, "type-figure")}
                  spellCheck={false}
                  autoComplete="off"
                  disabled={Boolean(view)}
                  aria-invalid={(who && !family) || twice || undefined}
                  value={draft.who}
                  onChange={(event) => typeAddress(event.target.value)}
                />
              </FormField>
            </div>
          ) : null}
          <div
            className={cn(
              "grid gap-3",
              !address && "grid-cols-2 max-sm:grid-cols-1",
            )}
          >
            {address ? null : (
              <Field label="App">
                <Menu
                  look="field"
                  label="App"
                  search="apps"
                  placeholder="Choose an app"
                  disabled={Boolean(view)}
                  value={who}
                  options={catalog.apps
                    .filter(
                      ({ id }) =>
                        id === who || !held.some((entry) => entry.who === id),
                    )
                    .map(({ id, name }) => ({
                      id,
                      label: name,
                      leading: <PlaceMark place={{ kind: "app", who: id }} />,
                    }))}
                  // Also one the catalog no longer lists.
                  trigger={
                    view ? (
                      <>
                        <PlaceMark place={{ kind, who }} />
                        <span className="truncate">{view.name}</span>
                      </>
                    ) : undefined
                  }
                  onChange={pickApp}
                />
              </Field>
            )}
            <Field
              label="Chains"
              side={
                <Checks
                  chains={
                    address
                      ? signs
                      : signs.filter((id) => app?.protectable.includes(id))
                  }
                />
              }
            >
              <Menu
                look="field"
                label="Chains"
                search="chains"
                disabled={!offered.length}
                value={chains}
                options={offered.map(({ id, name }) => ({
                  id,
                  label: name,
                  leading: <ChainMark chain={id} />,
                }))}
                trigger={<RuleChains chains={chains} />}
                onChange={(id) =>
                  set({
                    chains: chains.includes(id)
                      ? chains.filter((one) => one !== id)
                      : [...chains, id],
                  })
                }
              />
            </Field>
          </div>
          {address || app || view ? (
            <>
              <Field
                label="Limits"
                // What an app does inside itself only Aomi can read.
                side={<Checks chains={address ? signs : []} />}
              >
                {limits.map((limit) => (
                  <LimitLine
                    key={limit.key}
                    limit={limit}
                    catalog={catalog}
                    chains={chains}
                    // A limit the app no longer counts keeps its own word.
                    actions={
                      actions.includes(limit.action)
                        ? actions
                        : [limit.action, ...actions]
                    }
                    markets={app?.markets.filter((market) =>
                      market.chains.some((id) => chains.includes(id)),
                    )}
                    onChange={change(limit.key)}
                    onRemove={remove(limit.key)}
                  />
                ))}
                <AddLine
                  onClick={() =>
                    add(
                      newLimit(
                        // The next thing it can do that has no limit yet.
                        actions.find(
                          (action) =>
                            !limits.some((limit) => limit.action === action),
                        ) ??
                          actions[0] ??
                          "spend",
                        firstToken(catalog, chains),
                      ),
                    )
                  }
                >
                  {limits.length ? "Add another" : "Add limit"}
                </AddLine>
              </Field>
              <label className="flex items-center gap-3">
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="type-row font-normal">
                    Ask me every time
                  </span>
                  {draft.access === "ask" && signs.length ? (
                    <span className="type-meta text-aomi-muted">
                      You sign on {chainWords(signs)}
                    </span>
                  ) : null}
                </span>
                <Switch
                  aria-label="Ask me every time"
                  checked={draft.access === "ask"}
                  onCheckedChange={(on) => set({ access: on ? "ask" : "run" })}
                />
              </label>
              <OnlyAomi />
            </>
          ) : null}
        </FormEnd>
      ) : (
        <Wait catalog={props.catalog} />
      )}
    </>
  );
}

/** Whether supported apps without a row run or ask. */
export function OtherAppsForm(props: FormProps) {
  const { rules, onClose } = props;
  const [access, setAccess] = useState(rules.rules.other_apps);
  const { chains } = useProtected();
  return (
    <>
      <SheetHeader
        title="Other supported apps"
        description={rules.wallet.name}
        onClose={onClose}
      />
      <FormEnd {...props} edit={(held) => ({ ...held, other_apps: access })}>
        <Field label="Apps without a row">
          <Segmented<AomiRuleAccess>
            label="Apps without a row"
            fullWidth
            value={access}
            onChange={setAccess}
            options={[
              { value: "run", label: "Run without asking" },
              { value: "ask", label: "Ask me first" },
            ]}
          />
          {chains.length ? (
            <p className="type-meta text-aomi-muted">
              On {chainWords(chains)} you always sign.
            </p>
          ) : null}
        </Field>
      </FormEnd>
    </>
  );
}

/** What goes with a row before it is removed. */
export function RemoveEntry({
  view,
  rules,
  saving,
  error,
  onSave,
  onCancel,
  onClose,
}: Omit<FormProps, "catalog"> & { view: EntryView }) {
  const { kind, entry, name, limits } = view;
  const app = kind === "app";
  // Without a row an app does what the other supported apps do.
  const runs = app && rules.rules.other_apps === "run";
  const asked = entry.access === "ask";
  const signs = useHeldOn()(entry.chains);
  const always = signs.length > 0 && signs.length === entry.chains.length;
  const { signatures } = useNotes(rules, dropEntry(kind, entry.who));
  const elsewhere = runs
    ? "Runs, like other supported apps"
    : app
      ? "Asks you first, like other supported apps"
      : "Asks you first, like new addresses";
  const warning =
    !runs || always
      ? null
      : asked
        ? `${name} would run without asking.`
        : limits.length
          ? `${name} would still run, now without a limit.`
          : null;
  return (
    <>
      <SheetHeader
        title={`Remove ${name}?`}
        description={rules.wallet.name}
        mark={<PlaceMark place={{ kind, who: entry.who }} className="size-5" />}
        onClose={onClose}
      />
      <div className={sheetBody}>
        <Facts>
          <Fact label="After this">
            {always ? "You sign each time" : elsewhere}
          </Fact>
          {signs.length && !always ? (
            <Fact label={`On ${chainWords(signs)}`}>You sign each time</Fact>
          ) : null}
          {limits.length ? (
            <Fact
              label={
                limits.length === 1 ? "1 limit" : `${limits.length} limits`
              }
            >
              Deleted
            </Fact>
          ) : null}
          {app ? (
            <Fact label={`Your money in ${name}`}>Stays there</Fact>
          ) : null}
        </Facts>
        {warning ? <Notice tone="warning">{warning}</Notice> : null}
        {error ? <Notice>{error}</Notice> : null}
      </div>
      <SheetFooter>
        <AomiButton disabled={saving} onClick={onCancel}>
          Cancel
        </AomiButton>
        <AomiButton
          variant={warning && !asked ? undefined : "primary"}
          disabled={saving}
          onClick={() => onSave(dropEntry(kind, entry.who))}
        >
          {saveLabel(signatures, "Remove")}
        </AomiButton>
        {warning && !asked ? (
          <AomiButton
            variant="primary"
            disabled={saving}
            onClick={() => onSave(askEveryTime(kind, entry.who))}
          >
            Ask me every time
          </AomiButton>
        ) : null}
      </SheetFooter>
    </>
  );
}

/** An Everywhere limit before it is removed. */
export function RemoveLimit({
  view: { limit, cover },
  rules,
  catalog,
  saving,
  error,
  onSave,
  onCancel,
  onClose,
}: FormProps & { view: LimitView }) {
  const { signatures } = useNotes(rules, dropEverywhere(limit.id));
  return (
    <>
      <SheetHeader
        title={`Remove ${tokenLabel(limit.token, catalog.data)} limit?`}
        description={rules.wallet.name}
        mark={
          <RuleTokenMark
            token={limit.token}
            catalog={catalog.data}
            className="size-5"
          />
        }
        onClose={onClose}
      />
      <div className={sheetBody}>
        <Facts>
          <Fact label={cover.text}>Deleted</Fact>
        </Facts>
        {error ? <Notice>{error}</Notice> : null}
      </div>
      <SheetFooter>
        <AomiButton disabled={saving} onClick={onCancel}>
          Cancel
        </AomiButton>
        <AomiButton
          variant="primary"
          disabled={saving}
          onClick={() => onSave(dropEverywhere(limit.id))}
        >
          {saveLabel(signatures, "Remove")}
        </AomiButton>
      </SheetFooter>
    </>
  );
}
