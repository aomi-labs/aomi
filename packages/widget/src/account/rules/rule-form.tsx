"use client";

import { useState, type ReactNode } from "react";
import {
  tokenChainLabel,
  type AomiRule,
  type AomiRuleCatalog,
} from "@aomi-labs/client";
import { useNetworkOptions } from "@/controls/network-options";
import {
  CaretRightIcon,
  CoinsIcon,
  GlobeIcon,
  SquaresFourIcon,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { AomiButton } from "@/ui/aomi/button";
import { AomiSheet } from "@/ui/aomi/aomi-sheet";
import { EntityPicker, type EntityOption } from "@/ui/aomi/entity-picker";
import { fieldClass, FormField } from "@/ui/aomi/form-field";
import { Segmented } from "@/ui/aomi/segmented";
import { SheetHeader } from "@/wallet/picker/sheet-parts";
import { PERIODS, PlaceMark, RuleChains, RuleTokenMark } from "./rule-marks";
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
): EntityOption => ({
  id,
  label,
  keywords,
  leading: <PlaceMark place={placeOf(id)} className="size-[18px]" />,
});

const day = (seconds: number) =>
  new Date(seconds * 1000).toISOString().slice(0, 10);

const labelClass = "type-meta text-aomi-muted";

/**
 * New rule, or a rule being edited: where, on which chains, what the agent
 * may do there, and up to how much how often. "Save rule" saves it; a
 * change that gives the agent more then waits for approval.
 */
export function RuleForm({
  onClose,
  walletName,
  initial,
  catalog,
  positions,
  saving,
  error,
  onSave,
}: {
  onClose: () => void;
  walletName: string;
  initial: RuleDraft;
  catalog: AomiRuleCatalog | null;
  /** The wallet's own positions, offered for Take out. */
  positions: readonly RulePosition[];
  saving: boolean;
  error: ReactNode;
  onSave: (rule: AomiRule) => void;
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
  const tokens: EntityOption[] = [
    ...(per
      ? []
      : [{ id: "", label: "Any token", leading: <CoinsIcon size={18} /> }]),
    ...(catalog?.tokens ?? [])
      .filter((token) => onChains(token.chains))
      .map((token) => ({
        id: token.id,
        label: token.symbol,
        detail: token.name === token.symbol ? undefined : token.name,
        leading: (
          <RuleTokenMark
            rule={{ token: token.id }}
            catalog={catalog}
            className="size-5"
          />
        ),
      })),
    ...held.map((one) => ({
      id: `position:${one.place.id}`,
      label: one.place.label,
      detail: `Position · ${tokenChainLabel(one.chain)}`,
      leading: <PlaceMark place={one.place} className="size-[18px]" />,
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
        leading={
          <span className="self-center">
            <PlaceMark place={place} className="size-7" />
          </span>
        }
        title={
          <span className="type-title block leading-tight">
            {draft.id ? "Edit rule" : "New rule"}
          </span>
        }
        description={`${walletName} · Settings`}
      />
      <div
        data-rule-form
        className="flex min-h-0 flex-col gap-5 overflow-y-auto px-5 pt-2.5 pb-5"
      >
        <div className="grid grid-cols-2 gap-3">
          <div className="flex min-w-0 flex-col gap-2">
            <span className={labelClass}>Where</span>
            <EntityPicker
              name="Where"
              label="apps"
              icon={<SquaresFourIcon size={16} />}
              placeholder="Choose an app"
              value={placeId(draft)}
              options={places}
              onChange={pickPlace}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <span className={labelClass}>Chains</span>
            <EntityPicker
              name="Chains"
              label="chains"
              icon={<GlobeIcon size={16} />}
              placeholder="All chains"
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
              selected={<RuleChains chains={chains} />}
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
            <span className={labelClass}>The agent may</span>
            <Segmented
              label="The agent may"
              fullWidth
              value={draft.action}
              onChange={(action) =>
                set({
                  action,
                  ...(action === "take_out" ? {} : outOfPosition),
                })
              }
              options={actions.map((value) => ({
                value,
                label: actionWords(value),
              }))}
            />
          </div>
        ) : null}

        <div className="flex flex-col">
          <div className="mb-2 flex items-center justify-between">
            <span className={labelClass}>Limit</span>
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
            <EntityPicker
              name="Token or position"
              label="tokens"
              icon={<CoinsIcon size={16} />}
              placeholder="Token"
              align="end"
              value={
                place.kind === "position"
                  ? `position:${place.id}`
                  : (draft.token ?? "")
              }
              options={tokens}
              // Also a token or position the lists don't hold (any more).
              selected={
                place.kind === "position" ? (
                  <>
                    <PlaceMark place={place} className="size-[18px]" />
                    <span className="truncate">{place.label}</span>
                  </>
                ) : draft.token ? (
                  <>
                    <RuleTokenMark
                      rule={draft}
                      catalog={catalog}
                      className="size-5"
                    />
                    <span className="truncate">{tokenLabel(draft)}</span>
                  </>
                ) : undefined
              }
              onChange={pickToken}
              className="bg-aomi-raised shadow-lift type-control h-8 w-auto max-w-[60%] shrink-0 gap-1.5 rounded-full px-3 py-0 font-medium"
            />
          </div>
          {per ? (
            <Segmented
              label="How often"
              fullWidth
              className="mt-2.5 [&>button]:flex-auto [&>button]:px-1.5"
              value={per}
              onChange={(next) => set({ per: next })}
              options={PERIODS.map(({ value, label, Icon }) => ({
                value,
                label: (
                  <span className="flex items-center gap-1.5">
                    <Icon aria-hidden className="size-3.5 max-sm:hidden" />
                    {label}
                  </span>
                ),
              }))}
            />
          ) : null}
          <p role="status" className="type-control text-aomi-muted mt-3">
            {rule || !per
              ? draftSentence(draft, catalog)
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

        {error ? (
          <p role="alert" className="type-meta text-aomi-danger">
            {error}
          </p>
        ) : null}
      </div>
      <footer className="border-aomi-border flex shrink-0 items-center justify-between border-t px-5 py-4">
        <AomiButton disabled={saving} onClick={onClose}>
          Cancel
        </AomiButton>
        <AomiButton
          variant="primary"
          disabled={saving || !rule}
          onClick={() => rule && onSave(rule)}
        >
          {saving ? "Saving…" : "Save rule"}
        </AomiButton>
      </footer>
    </AomiSheet>
  );
}
