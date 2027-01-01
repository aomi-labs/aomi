"use client";

import { useState, type ReactNode } from "react";
import type {
  AomiProtection,
  AomiProtectionPlan,
  AomiRuleCatalog,
  AomiRules,
} from "@aomi-labs/client";
import { useShellAomi } from "@/account/transport";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { walletKey } from "@/wallet/wallet-utils";
import { ManageSheet } from "./manage-sheet";
import type { Owners, PickOwner } from "./owner-strip";
import {
  familyOf,
  heldChains,
  isUnsigned,
  ownerKey,
  protectionFailure,
  ruleChains,
  standingOf,
  type ProtectionStanding,
} from "./protection-model";
import { SetupSheet } from "./setup-sheet";
import { SignSheet } from "./sign-sheet";
import { useProtection } from "./use-protection";
import { useSigning, type ProtectionAction } from "./use-signing";

type View =
  | { at: "setup"; chains?: readonly string[]; owners?: Owners }
  | { at: "manage" }
  | {
      at: "sign";
      title?: string;
      plan: AomiProtectionPlan;
      action: ProtectionAction | null;
    };

/** The plan as the last read has it: its open steps, or done once every one
 * of its chains was read back. */
function planNow(
  plan: AomiProtectionPlan,
  { open, chains }: AomiProtection,
): AomiProtectionPlan {
  if (!plan.id || plan.done) return plan;
  if (open?.id === plan.id) return open;
  const wanted = plan.kind === "off" ? "off" : "on";
  const live =
    plan.steps.length > 0 &&
    !plan.steps.some(isUnsigned) &&
    plan.steps.every((step) =>
      chains.some(
        ({ chain, state }) => chain === step.chain && state === wanted,
      ),
    );
  return live ? { ...plan, done: true } : plan;
}

export type ProtectionFlow = {
  /** Nothing to show: not read yet, or none on this server. */
  protection: AomiProtection | null;
  failed: boolean;
  standing: ProtectionStanding | null;
  /** Reading what the next signatures are. */
  starting: boolean;
  /** The last thing that could not be started. */
  error?: string;
  retry: () => void;
  /** What the line above the rules offers: turn on, continue or manage. */
  act: () => void;
  setup: (from?: { chains?: readonly string[]; owners?: Owners }) => void;
  manage: () => void;
  pickOwner: PickOwner;
  /** Rules were saved that a chain checks too: ask for its signatures. */
  finishRules: (title?: string) => void;
  /** The popup it has open. */
  sheet: ReactNode;
};

/** A wallet's protection and its popups, for the Rules page and Manage. */
export function useProtectionFlow({
  walletId,
  rules,
  catalog,
  readOnly = false,
}: {
  walletId: string | undefined;
  rules: AomiRules | null;
  catalog: AomiRuleCatalog | null;
  readOnly?: boolean;
}): ProtectionFlow {
  const aomi = useShellAomi();
  const { protection: held, read, take } = useProtection(aomi, walletId);
  const protection = held && held !== "failed" ? held : null;
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string>();
  const [starting, setStarting] = useState(false);
  const plan =
    view?.at === "sign" && protection ? planNow(view.plan, protection) : null;
  const signing = useSigning({
    aomi,
    walletId: walletId ?? "",
    plan,
    action: view?.at === "sign" ? view.action : null,
    read,
    onPlan: (next) => {
      take(next);
      setView((now) => (now?.at === "sign" ? { ...now, plan: next } : now));
    },
  });
  const standing = protection ? standingOf(protection, rules) : null;

  const show = (next: View | null) => {
    setError(undefined);
    signing.clear();
    setView(next);
  };
  const close = () => {
    // Stopped halfway: the page says which rules still wait.
    if (view?.at === "sign") void read().catch(() => undefined);
    show(null);
  };
  /** Shows what an action takes. Nothing is made before the first signature. */
  const start = async (
    action: ProtectionAction,
    { title, preview = true }: { title?: string; preview?: boolean } = {},
  ) => {
    setError(undefined);
    setStarting(true);
    try {
      const now = await read();
      if (!now) return;
      const plan = await aomi.account.protection.prepare(now.wallet.id, {
        revision: now.revision,
        ...(preview ? { preview } : {}),
        action,
      });
      if (!plan.steps.length) return;
      take(plan);
      show({ at: "sign", title, plan, action });
    } catch (caught) {
      setError(protectionFailure(caught));
    } finally {
      setStarting(false);
    }
  };

  const setup: ProtectionFlow["setup"] = (from) =>
    show({
      at: "setup",
      chains: from?.chains ?? (rules ? ruleChains(rules) : []),
      owners: from?.owners,
    });
  const finishRules = (title?: string) =>
    // The rules are saved: the chain is behind until it is signed.
    void start({ kind: "rules" }, { title, preview: false });
  const chainsHeld = (family: "evm" | "svm") =>
    (protection ? heldChains(protection) : [])
      .map(({ chain }) => chain)
      .filter((chain) => familyOf(chain) === family);
  const pickOwner: PickOwner = (family, owner) => {
    const today = protection?.owners[ownerKey(family)];
    if (!owner) {
      if (today) void start({ kind: "off", chains: chainsHeld(family) });
      return;
    }
    if (!today)
      return setup({
        chains: protection?.chains
          .filter(({ chain, offered }) => offered && familyOf(chain) === family)
          .map(({ chain }) => chain)
          .slice(0, 1),
        owners: { [family]: owner },
      });
    if (walletKey(family, today.address) === walletKey(family, owner.address))
      return;
    void start({
      kind: "owner",
      owners: { [ownerKey(family)]: owner.address },
    });
  };
  const act = () => {
    if (!protection || !standing) return;
    switch (standing.is) {
      case "sign":
      case "wait":
        if (protection.open)
          show({ at: "sign", plan: protection.open, action: null });
        else if (standing.is === "sign") finishRules();
        else show({ at: "manage" });
        return;
      case "unread":
        return void read().catch(() => undefined);
      case "on":
        return show({ at: "manage" });
      case "off":
        return setup();
    }
  };

  let sheet: ReactNode = null;
  if (protection && view)
    sheet = (
      <SheetStack
        depth={view.at === "sign" ? 1 : 0}
        size={view.at === "setup" ? "medium" : "small"}
        onClose={close}
      >
        {view.at === "setup" ? (
          <SetupSheet
            protection={protection}
            revision={Math.max(protection.revision, rules?.revision ?? 0)}
            startChains={view.chains ?? []}
            startOwners={view.owners}
            catalog={catalog}
            onContinue={(plan, action) => show({ at: "sign", plan, action })}
            onClose={close}
          />
        ) : view.at === "manage" ? (
          <ManageSheet
            protection={protection}
            error={error}
            readOnly={readOnly}
            onOwner={pickOwner}
            onAdd={() => setup({ chains: [] })}
            onOff={() =>
              void start({
                kind: "off",
                chains: [...chainsHeld("evm"), ...chainsHeld("svm")],
              })
            }
            onClose={close}
          />
        ) : (
          <SignSheet
            title={view.title}
            protection={protection}
            plan={plan!}
            catalog={catalog}
            signing={signing.signing}
            error={signing.error}
            onSign={() => void signing.sign()}
            onClose={close}
          />
        )}
      </SheetStack>
    );

  return {
    protection,
    failed: held === "failed",
    standing,
    starting,
    error: view ? undefined : error,
    retry: () => void read().catch(() => undefined),
    act,
    setup,
    manage: () => show({ at: "manage" }),
    pickOwner,
    finishRules,
    sheet,
  };
}
