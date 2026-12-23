"use client";

import { useState } from "react";
import {
  chainLabel,
  type AomiRule,
  type AomiRuleCatalog,
  type AomiRulePer,
} from "@aomi-labs/client";
import { CaretRightIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { DialogFrame } from "@/ui/aomi/confirm-dialog";
import { AomiButton } from "@/ui/aomi/button";
import { fieldClass, FormField } from "@/ui/aomi/form-field";
import { Segmented } from "@/ui/aomi/segmented";
import {
  actionsAt,
  actionWords,
  draftRule,
  draftSentence,
  type RuleDraft,
  type RulePosition,
} from "./rules-model";

const PERS: { value: AomiRulePer; label: string }[] = [
  { value: "day", label: "Daily" },
  { value: "week", label: "Weekly" },
  { value: "transaction", label: "Per transaction" },
  { value: "total", label: "In total" },
];

/** A `<select>` value for a place: `any_app`, `app:<id>`, `address`, `any_address`. */
const placeValue = (draft: RuleDraft) =>
  draft.place.kind === "app"
    ? `app:${draft.place.id}`
    : draft.place.kind === "position"
      ? `app:${draft.place.app}`
      : draft.place.kind;

const day = (seconds: number) =>
  new Date(seconds * 1000).toISOString().slice(0, 10);

/**
 * New rule, or a rule being edited: where, on which chains, what the agent
 * may do there, and up to how much how often. "Review change" saves it; a
 * change that gives the agent more then waits for approval.
 */
export function RuleForm({
  open,
  onOpenChange,
  walletName,
  initial,
  catalog,
  positions,
  saving,
  error,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  walletName: string;
  initial: RuleDraft;
  catalog: AomiRuleCatalog | null;
  /** The wallet's own positions, offered for Take out. */
  positions: readonly RulePosition[];
  saving: boolean;
  error: string | null;
  onSave: (rule: AomiRule) => void;
}) {
  const [draft, setDraft] = useState(initial);
  const [more, setMore] = useState(Boolean(initial.name || initial.until));
  const set = (patch: Partial<RuleDraft>) =>
    setDraft((held) => ({ ...held, ...patch }));
  const place = draft.place;
  const appId =
    place.kind === "app"
      ? place.id
      : place.kind === "position"
        ? place.app
        : undefined;
  const app = appId ? catalog?.apps.find((one) => one.id === appId) : undefined;
  const chains = [
    ...new Set(
      app ? app.chains : (catalog?.apps.flatMap((one) => one.chains) ?? []),
    ),
  ];
  const actions = actionsAt(draft, catalog);
  const onChains = (chainsOf: readonly string[]) =>
    !draft.chains.length ||
    draft.chains.some((chain) => chainsOf.includes(chain));
  const tokens = (catalog?.tokens ?? []).filter((token) =>
    onChains(token.chains),
  );
  const held =
    draft.action === "take_out"
      ? positions.filter(
          (position) =>
            onChains([position.chain]) &&
            (!app || position.place.app === app.id),
        )
      : [];
  const tokenValue =
    draft.place.kind === "position"
      ? `position:${draft.place.id}`
      : (draft.token ?? "");
  const rule = draftRule(draft);
  const symbol = draft.symbol ?? "the token";

  return (
    <DialogFrame
      open={open}
      onOpenChange={onOpenChange}
      busy={saving}
      role="dialog"
      title={draft.id ? "Edit rule" : "New rule"}
      description={`${walletName} · Settings`}
      footer={
        <>
          <AomiButton
            variant="ghost"
            disabled={saving}
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </AomiButton>
          <AomiButton
            variant="primary"
            disabled={saving || !rule}
            onClick={() => rule && onSave(rule)}
          >
            {saving ? "Saving…" : "Review change"}
          </AomiButton>
        </>
      }
    >
      <div data-rule-form className="flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <FormField label="Where">
            <select
              className={fieldClass}
              value={placeValue(draft)}
              onChange={(event) => {
                const value = event.target.value;
                const place: RuleDraft["place"] = value.startsWith("app:")
                  ? { kind: "app", id: value.slice(4) }
                  : value === "address"
                    ? { kind: "address", address: "" }
                    : value === "any_address"
                      ? { kind: "any_address" }
                      : { kind: "any_app" };
                const allowed = actionsAt({ ...draft, place }, catalog);
                set({
                  place,
                  action: allowed.includes(draft.action)
                    ? draft.action
                    : allowed[0]!,
                });
              }}
            >
              <option value="any_app">Any app</option>
              {(catalog?.apps ?? []).map((one) => (
                <option key={one.id} value={`app:${one.id}`}>
                  {one.label}
                </option>
              ))}
              <option value="address">An address</option>
              <option value="any_address">Any address</option>
            </select>
          </FormField>
          <FormField label="Chains">
            <select
              className={fieldClass}
              value={draft.chains[0] ?? ""}
              onChange={(event) =>
                set({ chains: event.target.value ? [event.target.value] : [] })
              }
            >
              <option value="">All chains</option>
              {chains.map((chain) => (
                <option key={chain} value={chain}>
                  {chainLabel(chain)}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        {draft.place.kind === "address" ? (
          <FormField label="Address">
            <input
              className={cn(fieldClass, "type-address")}
              value={draft.place.address}
              spellCheck={false}
              placeholder="0x… or a Solana address"
              onChange={(event) =>
                set({ place: { kind: "address", address: event.target.value } })
              }
            />
          </FormField>
        ) : null}

        {actions.length > 1 ? (
          <div className="flex flex-col gap-1.5">
            <span className="type-meta text-aomi-muted">The agent may</span>
            <Segmented
              label="The agent may"
              fullWidth
              value={draft.action}
              onChange={(action) =>
                set({
                  action,
                  // A position is only a place to take out from.
                  ...(draft.place.kind === "position" && action !== "take_out"
                    ? { place: { kind: "app", id: draft.place.app } }
                    : {}),
                })
              }
              options={actions.map((value) => ({
                value,
                label: actionWords(value),
              }))}
            />
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <span className="type-meta text-aomi-muted">Limit</span>
            <button
              type="button"
              aria-pressed={draft.per === null}
              onClick={() =>
                set(
                  draft.per
                    ? { per: null }
                    : {
                        per: "day",
                        // A limit counts one thing the agent does.
                        ...(draft.action === "any" ? { action: "spend" } : {}),
                      },
                )
              }
              className={cn(
                "type-meta font-medium",
                draft.per === null ? "text-aomi-fg" : "text-aomi-muted",
              )}
            >
              No limit
            </button>
          </div>
          <div className="bg-aomi-surface-2 rounded-control flex items-center gap-2 px-3 py-2">
            {draft.per ? (
              <input
                aria-label="Amount"
                inputMode="decimal"
                placeholder="0.00"
                value={draft.amount}
                onChange={(event) => set({ amount: event.target.value })}
                className="type-title-page min-w-0 flex-1 bg-transparent tabular-nums outline-none"
              />
            ) : (
              <span className="type-row text-aomi-muted flex-1">No limit</span>
            )}
            <select
              aria-label="Token or position"
              className="type-control bg-aomi-raised rounded-control max-w-[55%] px-2 py-1.5"
              value={tokenValue}
              onChange={(event) => {
                const value = event.target.value;
                const position = held.find(
                  (one) => `position:${one.place.id}` === value,
                );
                if (position)
                  return set({
                    place: position.place,
                    token: position.token,
                    symbol: position.symbol,
                  });
                const token = tokens.find((one) => one.id === value);
                set({
                  token: token?.id,
                  symbol: token?.symbol,
                  ...(draft.place.kind === "position"
                    ? { place: { kind: "app", id: draft.place.app } }
                    : {}),
                });
              }}
            >
              {draft.per ? null : <option value="">Any token</option>}
              {draft.per && !draft.token ? (
                <option value="">Token</option>
              ) : null}
              {tokens.map((token) => (
                <option key={token.id} value={token.id}>
                  {token.symbol}
                </option>
              ))}
              {held.map((position) => (
                <option
                  key={position.place.id}
                  value={`position:${position.place.id}`}
                >
                  {position.place.label} · {chainLabel(position.chain)}
                </option>
              ))}
            </select>
          </div>
          {draft.per ? (
            <Segmented
              label="How often"
              fullWidth
              size="sm"
              value={draft.per}
              onChange={(per) => set({ per })}
              options={PERS}
            />
          ) : null}
        </div>

        <p role="status" className="type-meta text-aomi-muted">
          {rule || !draft.per
            ? draftSentence(draft, catalog)
            : `Enter a limit in ${symbol}.`}
        </p>

        <div className="flex flex-col gap-3">
          <button
            type="button"
            aria-expanded={more}
            onClick={() => setMore(!more)}
            className="type-control flex w-fit items-center gap-1.5"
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
    </DialogFrame>
  );
}
