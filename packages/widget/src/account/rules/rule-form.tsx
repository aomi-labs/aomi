"use client";

import { Notice } from "@/ui/aomi/notice";
import { useState } from "react";
import {
  tokenChainLabel,
  type AomiRule,
  type AomiRuleCatalog,
} from "@aomi-labs/client";
import { BrandMark } from "@/account/account-management/controls";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { useNetworkOptions } from "@/controls/network-options";
import {
  CaretRightIcon,
  CoinsIcon,
  GlobeIcon,
  type IconComponent,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import {
  AomiSheet,
  SheetHeader,
  sheetBody,
  SheetFooter,
} from "@/ui/aomi/aomi-sheet";
import { Menu, type MenuOption } from "@/ui/aomi/menu";
import { fieldClass, fieldLabel, FormField } from "@/ui/aomi/form-field";
import { Segmented } from "@/ui/aomi/segmented";
import {
  ACTION_ICONS,
  PERIODS,
  PlaceMark,
  RuleChains,
  RuleTokenMark,
} from "./rule-marks";
import {
  actionsAt,
  actionWords,
  draftRule,
  draftSentence,
  type RuleDraft,
  type RulePosition,
  tokenLabel,
} from "./rules-model";

/** The "Where" picker's id for a place; a position counts as its app. */
const placeId = ({ place }: RuleDraft) =>
  place.kind === "app"
    ? `app:${place.id}`
    : place.kind === "position"
      ? `app:${place.app}`
      : place.kind;

const placeOf = (id: string): RuleDraft["place"] =>
  id.startsWith("app:")
    ? { kind: "app", id: id.slice(4) }
    : id === "address"
      ? { kind: "address", address: "" }
      : { kind: id === "any_address" ? "any_address" : "any_app" };

const placeOption = (
  id: string,
  label: string,
  keywords?: string,
): MenuOption => ({
  id,
  label,
  keywords,
  leading: <PlaceMark place={placeOf(id)} />,
});

/** Segments as wide as their words, so four with icons fit. */
const segments = "[&>button]:flex-auto [&>button]:px-1.5";
const withIcon = (Icon: IconComponent, label: string) => (
  <span className="flex items-center gap-1.5">
    <Icon aria-hidden className="size-3.5 max-sm:hidden" />
    {label}
  </span>
);

const day = (seconds: number) =>
  new Date(seconds * 1000).toISOString().slice(0, 10);

/**
 * New rule, or a rule being edited: where, on which chains, what the agent
 * may do there, and up to how much how often.
 */
export function RuleForm({
  onClose,
  wallets,
  wallet,
  onWallet,
  initial,
  catalog,
  positions,
  saving,
  error,
  onSave,
  onDelete,
}: {
  onClose: () => void;
  wallets: readonly { id: string; name: string }[];
  wallet: string;
  onWallet: (wallet: string) => void;
  initial: RuleDraft;
  catalog: AomiRuleCatalog | null;
  /** The wallet's own positions, offered for Take out. */
  positions: readonly RulePosition[];
  saving: boolean;
  error?: string;
  onSave: (rule: AomiRule) => void;
  /** Deletes the rule being edited. */
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [more, setMore] = useState(Boolean(initial.name || initial.until));
  const networks = useNetworkOptions();
  const set = (patch: Partial<RuleDraft>) =>
    setDraft((held) => ({ ...held, ...patch }));
  const { place, chains, per } = draft;
  const appId =
    place.kind === "app"
      ? place.id
      : place.kind === "position"
        ? place.app
        : undefined;
  const app = catalog?.apps.find((one) => one.id === appId);
  const actions = actionsAt(draft, catalog);
  const onChains = (known: readonly string[]) =>
    !chains.length || chains.some((chain) => known.includes(chain));

  const places = [
    placeOption("any_app", "Any app"),
    placeOption("address", "An address", "send wallet"),
    placeOption("any_address", "Any address", "send wallet"),
    ...(catalog?.apps ?? []).map((one) =>
      placeOption(`app:${one.id}`, one.label, one.id),
    ),
  ];
  const chainOptions = networks.filter(
    ({ id }) => !app || app.chains.includes(id) || chains.includes(id),
  );
  const held =
    draft.action === "take_out"
      ? positions.filter(
          (one) => onChains([one.chain]) && (!app || one.place.app === app.id),
        )
      : [];
  const tokens: MenuOption[] = [
    ...(per ? [] : [{ id: "", label: "Any token", leading: <CoinsIcon /> }]),
    ...(catalog?.tokens ?? [])
      .filter((token) => onChains(token.chains))
      .map((token) => ({
        id: token.id,
        label: token.symbol,
        // One named only by its symbol says where it is instead.
        detail:
          token.name && token.name !== token.symbol
            ? token.name
            : token.chains.map(tokenChainLabel).join(", "),
        leading: <RuleTokenMark rule={{ token: token.id }} catalog={catalog} />,
      })),
    ...held.map((one) => ({
      id: `position:${one.place.id}`,
      label: one.place.label,
      detail: `Position · ${tokenChainLabel(one.chain)}`,
      leading: <PlaceMark place={one.place} />,
    })),
  ];
  // A position is only a place to take out from: leaving it is its app again.
  const outOfPosition: Partial<RuleDraft> =
    place.kind === "position" ? { place: { kind: "app", id: place.app } } : {};
  const pickPlace = (id: string) => {
    const next = placeOf(id);
    const allowed = actionsAt({ per, place: next }, catalog);
    const known = catalog?.apps.find((one) => `app:${one.id}` === id)?.chains;
    set({
      place: next,
      chains: known ? chains.filter((one) => known.includes(one)) : chains,
      action: allowed.includes(draft.action) ? draft.action : allowed[0]!,
    });
  };
  const pickToken = (id: string) => {
    const position = held.find((one) => `position:${one.place.id}` === id);
    if (position)
      return set({
        place: position.place,
        token: position.token,
        symbol: position.symbol,
      });
    const token = catalog?.tokens.find((one) => one.id === id);
    set({ token: token?.id, symbol: token?.symbol, ...outOfPosition });
  };
  const rule = draftRule(draft);

  return (
    <AomiSheet onClose={saving ? undefined : onClose} className="max-w-[440px]">
      <SheetHeader
        onClose={onClose}
        mark={<PlaceMark place={place} className="size-5" />}
        title={draft.id ? "Edit rule" : "New rule"}
      />
      <div data-rule-form className={sheetBody}>
        <div className="flex min-w-0 flex-col gap-2">
          <span className={fieldLabel}>Wallet</span>
          <Menu
            look="field"
            label="Wallet"
            // A rule stays with its wallet.
            disabled={Boolean(draft.id)}
            value={wallet}
            options={wallets.map(({ id, name }) => ({
              id,
              label: name,
              leading: <BrandMark brand={AGENT_WALLET} size={16} box={16} />,
            }))}
            onChange={(id) => {
              // Positions are the other wallet's.
              set(outOfPosition);
              onWallet(id);
            }}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="flex min-w-0 flex-col gap-2">
            <span className={fieldLabel}>Where</span>
            <Menu
              look="field"
              label="Where"
              search="apps"
              placeholder="Choose an app"
              value={placeId(draft)}
              options={places}
              onChange={pickPlace}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <span className={fieldLabel}>Chains</span>
            <Menu
              look="field"
              label="Chains"
              search="chains"
              align="end"
              value={chains.length ? chains : [""]}
              options={[
                {
                  id: "",
                  label: "All chains",
                  leading: <GlobeIcon className="size-4" />,
                },
                ...chainOptions,
              ]}
              trigger={<RuleChains chains={chains} />}
              onChange={(id) =>
                set({
                  chains: !id
                    ? []
                    : chains.includes(id)
                      ? chains.filter((one) => one !== id)
                      : [...chains, id],
                })
              }
            />
          </div>
        </div>

        {place.kind === "address" ? (
          <FormField label="Address">
            <input
              className={cn(fieldClass, "type-address")}
              value={place.address}
              spellCheck={false}
              placeholder="0x… or a Solana address"
              onChange={(event) =>
                set({ place: { kind: "address", address: event.target.value } })
              }
            />
          </FormField>
        ) : null}

        {actions.length > 1 ? (
          <div className="flex flex-col gap-2">
            <span className={fieldLabel}>The agent may</span>
            <Segmented
              label="The agent may"
              fullWidth
              className={segments}
              value={draft.action}
              onChange={(action) =>
                set({
                  action,
                  ...(action === "take_out" ? {} : outOfPosition),
                })
              }
              options={actions.map((value) => ({
                value,
                label: withIcon(ACTION_ICONS[value], actionWords(value)),
              }))}
            />
          </div>
        ) : null}

        <div className="flex flex-col">
          <div className="mb-2 flex items-center justify-between">
            <span className={fieldLabel}>Limit</span>
            <button
              type="button"
              onClick={() =>
                set(
                  per
                    ? { per: null }
                    : {
                        per: "day",
                        // A limit counts one thing the agent does.
                        ...(draft.action === "any" ? { action: "spend" } : {}),
                      },
                )
              }
              className="type-meta text-aomi-fg font-medium"
            >
              {per ? "No limit" : "Set a limit"}
            </button>
          </div>
          <div className="bg-aomi-surface-2 rounded-card flex h-[62px] items-center justify-between gap-3 pr-2.5 pl-4">
            {per ? (
              <input
                aria-label="Amount"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0.00"
                value={draft.amount}
                onChange={(event) => set({ amount: event.target.value })}
                className="type-title-page placeholder:text-aomi-muted min-w-0 flex-1 bg-transparent tabular-nums outline-none"
              />
            ) : (
              <span className="type-title-page">No limit</span>
            )}
            <Menu
              look="raised"
              label="Token or position"
              search="tokens"
              placeholder={
                <>
                  <CoinsIcon size={16} />
                  Token
                </>
              }
              align="end"
              value={
                place.kind === "position"
                  ? `position:${place.id}`
                  : (draft.token ?? "")
              }
              options={tokens}
              // Also a token or position the lists don't hold (any more).
              trigger={
                place.kind === "position" ? (
                  <>
                    <PlaceMark place={place} />
                    <span className="truncate">{place.label}</span>
                  </>
                ) : draft.token ? (
                  <>
                    <RuleTokenMark rule={draft} catalog={catalog} />
                    <span className="truncate">{tokenLabel(draft)}</span>
                  </>
                ) : undefined
              }
              onChange={pickToken}
              className="max-w-[60%]"
            />
          </div>
          {per ? (
            <Segmented
              label="How often"
              fullWidth
              className={cn("mt-2.5", segments)}
              value={per}
              onChange={(next) => set({ per: next })}
              options={PERIODS.map(({ value, label, Icon }) => ({
                value,
                label: withIcon(Icon, label),
              }))}
            />
          ) : null}
          <p role="status" className="type-control text-aomi-muted mt-3">
            {rule || !per
              ? draftSentence(draft, catalog)
              : draft.amount.includes(",")
                ? "Use a point for decimals, like 1.5."
                : draft.token
                  ? `Enter a limit in ${draft.symbol ?? "the token"}.`
                  : "Enter a limit and pick its token."}
          </p>
        </div>

        <div className="flex flex-col gap-3">
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore(!more)}
            className="type-control flex w-fit items-center gap-1.5 font-medium"
          >
            <CaretRightIcon
              className={cn(
                "size-3.5 transition-transform",
                more && "rotate-90",
              )}
            />
            Name and expiry
          </button>
          {more ? (
            <div className="grid grid-cols-2 gap-3">
              <FormField label="Name">
                <input
                  className={fieldClass}
                  maxLength={60}
                  value={draft.name}
                  placeholder="Payroll"
                  onChange={(event) => set({ name: event.target.value })}
                />
              </FormField>
              <FormField label="Ends (UTC)">
                <input
                  type="date"
                  className={fieldClass}
                  value={draft.until ? day(draft.until) : ""}
                  onChange={(event) =>
                    set({
                      until: event.target.value
                        ? Date.parse(`${event.target.value}T00:00:00Z`) / 1000
                        : undefined,
                    })
                  }
                />
              </FormField>
            </div>
          ) : null}
        </div>

        {error ? <Notice>{error}</Notice> : null}
      </div>
      <SheetFooter>
        {draft.id ? (
          <AomiButton
            variant="danger-outline"
            disabled={saving}
            onClick={onDelete}
          >
            Delete
          </AomiButton>
        ) : (
          <AomiButton disabled={saving} onClick={onClose}>
            Cancel
          </AomiButton>
        )}
        <AomiButton
          variant="primary"
          disabled={saving || !rule}
          onClick={() => rule && onSave(rule)}
        >
          {saving ? "Saving…" : "Save rule"}
        </AomiButton>
      </SheetFooter>
    </AomiSheet>
  );
}
