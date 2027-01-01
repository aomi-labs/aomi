"use client";

import { useEffect, useState } from "react";
import {
  limitPlace,
  rulesDraft,
  type AomiRulePlace,
  type AomiRules,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { useProtectionFlow } from "@/account/protection/use-protection-flow";
import { ruleCatalogQuery } from "@/account/account-queries";
import { useShellAomi } from "@/account/transport";
import { LoadState } from "@/scheduled/load-state";
import { SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { EntryDetail, LimitDetail } from "./rule-details";
import {
  EntryForm,
  EverywhereForm,
  OtherAppsForm,
  RemoveEntry,
  RemoveLimit,
  type CatalogRead,
} from "./rule-form";
import {
  entryViews,
  everywhereLimits,
  type EntryView,
  type RulesEdit,
} from "./rules-model";
import { rulesErrorCode, rulesFailure } from "./rules-format";
import { useRules } from "./use-rules";

type Raise = { limit: string; amount: string };
/** What the popup is about, and whether it reads, edits or removes it. */
export type RuleTarget =
  | { on: "limit"; id: string; step: "view" | "edit" | "remove"; raise?: Raise }
  | {
      on: "entry";
      kind: EntryView["kind"];
      who: string;
      step: "view" | "edit" | "remove";
      raise?: Raise;
    }
  | { on: "new-limit" }
  | { on: "new-entry"; kind: EntryView["kind"] }
  | { on: "other-apps" };

/** Opens a place to edit, with one of its limits at the amount it needs. */
const raiseTarget = (place: AomiRulePlace, raise: Raise): RuleTarget =>
  place.kind === "everywhere"
    ? { on: "limit", id: raise.limit, step: "edit", raise }
    : { on: "entry", kind: place.kind, who: place.who, step: "edit", raise };

export function useRuleCatalog(): CatalogRead {
  const query = useDisplayQuery(ruleCatalogQuery(useShellAomi()));
  return {
    data: query.data ?? null,
    failed: query.isError && !query.data,
    retry: () => void query.refetch(),
  };
}

/**
 * `moved`: someone else changed them first, so they are to be read again.
 * `sign`: saved, and a chain still needs the owner's signature.
 */
type SaveOutcome = "saved" | "sign" | "failed" | "moved";

/** Saves an edit over the rules it was made on. */
export function useSaveRules(onSaved: (rules: AomiRules) => void) {
  const aomi = useShellAomi();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  return {
    saving,
    error,
    clear: () => setError(undefined),
    save: async (rules: AomiRules, edit: RulesEdit): Promise<SaveOutcome> => {
      setSaving(true);
      setError(undefined);
      try {
        const draft = rulesDraft(rules);
        const result = await aomi.account.rules.save(rules.wallet.id, {
          ...draft,
          rules: edit(draft.rules),
        });
        onSaved(result.rules);
        // A chain checks these too: it is behind until the owner signs.
        return result.sign.length ? "sign" : "saved";
      } catch (caught) {
        const code = rulesErrorCode(caught);
        // The rules are what the edit made them already.
        if (code === "rules_unchanged") return "saved";
        setError(rulesFailure(caught, "Couldn’t save that. Try again."));
        return code === "rules_changed" ? "moved" : "failed";
      } finally {
        setSaving(false);
      }
    },
  };
}

/** The popup over the Rules page: a click reads, Edit is the second one. */
export function RuleSheet({
  target,
  onTarget,
  rules,
  catalog,
  readOnly = false,
  saving,
  error,
  onSave,
}: {
  target: RuleTarget;
  /** Null closes it. */
  onTarget: (target: RuleTarget | null) => void;
  rules: AomiRules;
  catalog: CatalogRead;
  readOnly?: boolean;
  saving: boolean;
  error?: string;
  onSave: (edit: RulesEdit) => void;
}) {
  const onClose = () => onTarget(null);
  const step = "step" in target ? target.step : "edit";
  const form = { rules, catalog, saving, error, onSave, onClose };
  const go =
    "step" in target
      ? {
          onEdit: readOnly
            ? undefined
            : () => onTarget({ ...target, step: "edit" as const }),
          onRemove: () => onTarget({ ...target, step: "remove" as const }),
          // A form that raises a limit opened by itself.
          onCancel: () =>
            onTarget(target.raise ? null : { ...target, step: "view" }),
        }
      : { onRemove: onClose, onCancel: onClose };

  const content = () => {
    switch (target.on) {
      case "new-limit":
        return <EverywhereForm {...form} onCancel={onClose} />;
      case "new-entry":
        return <EntryForm {...form} kind={target.kind} onCancel={onClose} />;
      case "other-apps":
        return <OtherAppsForm {...form} onCancel={onClose} />;
      case "limit": {
        const view = everywhereLimits(rules, catalog.data).find(
          ({ limit }) => limit.id === target.id,
        );
        if (!view) return null;
        const key = `${rules.revision}`;
        if (step === "edit")
          return (
            <EverywhereForm
              key={key}
              {...form}
              limit={view}
              amount={target.raise?.amount}
              onCancel={go.onCancel}
            />
          );
        if (step === "remove")
          return <RemoveLimit {...form} view={view} onCancel={go.onCancel} />;
        return (
          <LimitDetail
            view={view}
            rules={rules}
            catalog={catalog.data}
            onClose={onClose}
            {...go}
          />
        );
      }
      case "entry": {
        const view = entryViews(rules, target.kind).find(
          ({ entry }) => entry.who === target.who,
        );
        if (!view) return null;
        if (step === "edit")
          return (
            <EntryForm
              key={rules.revision}
              {...form}
              kind={target.kind}
              view={view}
              raise={target.raise}
              onCancel={go.onCancel}
            />
          );
        if (step === "remove")
          return <RemoveEntry {...form} view={view} onCancel={go.onCancel} />;
        return (
          <EntryDetail
            view={view}
            rules={rules}
            catalog={catalog.data}
            onClose={onClose}
            {...go}
          />
        );
      }
    }
  };
  const shown = content();
  if (!shown) return null;
  return (
    <SheetStack
      depth={step === "view" ? 0 : 1}
      size={
        step === "view"
          ? "large"
          : step === "remove" || target.on === "other-apps"
            ? "small"
            : "medium"
      }
      onClose={saving ? undefined : onClose}
    >
      {shown}
    </SheetStack>
  );
}

/** From a trade: the form of the limit it is over, with the amount it needs. */
export function RaiseLimitSheet({
  walletId,
  raise,
  onClose,
  onSaved,
}: {
  walletId: string;
  raise: Raise;
  onClose: () => void;
  onSaved: () => void;
}) {
  const aomi = useShellAomi();
  const catalog = useRuleCatalog();
  const { rules, read, retry, set } = useRules(aomi, walletId);
  const { saving, error, save } = useSaveRules(set);
  const held = rules && rules !== "failed" ? rules : null;
  const flow = useProtectionFlow({
    walletId,
    rules: held,
    catalog: catalog.data,
  });
  const [signing, setSigning] = useState(false);
  useEffect(() => {
    // Closed, signed or not: the trade is judged again either way.
    if (signing && !flow.sheet && !flow.starting) onSaved();
  }, [signing, flow.sheet, flow.starting]);
  const place = held && limitPlace(held.rules, raise.limit);
  if (!rules || rules === "failed" || !place)
    return (
      <SheetStack depth={0} size="medium" onClose={onClose}>
        <SheetHeader title="Raise limit" onClose={onClose} />
        <div className={sheetBody}>
          <LoadState
            what="this limit"
            failed={rules !== undefined}
            retry={() => retry(walletId)}
          />
        </div>
      </SheetStack>
    );
  if (signing) return flow.sheet;
  return (
    <RuleSheet
      target={raiseTarget(place, raise)}
      onTarget={(next) => next || onClose()}
      rules={rules}
      catalog={catalog}
      saving={saving}
      error={error}
      onSave={(edit) =>
        void save(rules, edit).then((outcome) => {
          if (outcome === "saved") onSaved();
          if (outcome === "sign") {
            setSigning(true);
            flow.finishRules("Raise limit");
          }
          if (outcome === "moved") read(walletId);
        })
      }
    />
  );
}
