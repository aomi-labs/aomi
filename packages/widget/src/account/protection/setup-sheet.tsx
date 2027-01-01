"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  tokenChainLabel,
  type AomiProtection,
  type AomiProtectionPlan,
  type AomiProtectionPlanLine,
  type AomiRuleCatalog,
} from "@aomi-labs/client";
import { ChainMark, ChangeMark, RuleChains } from "@/account/rules/rule-marks";
import { useShellAomi } from "@/account/transport";
import {
  AddressBookIcon,
  CoinsIcon,
  GlobeIcon,
  SlidersHorizontalIcon,
  SquaresFourIcon,
  type IconComponent,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { LoadState } from "@/scheduled/load-state";
import { SheetFooter, SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { AomiButton } from "@/ui/aomi/button";
import { Fold, FoldCaret } from "@/ui/aomi/fold";
import { Field } from "@/ui/aomi/labelled";
import { listGroupClass } from "@/ui/aomi/list-group";
import { Menu } from "@/ui/aomi/menu";
import { Notice } from "@/ui/aomi/notice";
import { ScrollRows } from "@/ui/aomi/scroll-rows";
import { useAomiWalletKit } from "@/wallet/context";
import type { WalletFamily } from "@/wallet/types";
import { rowTitle } from "@/account/account-management/wallet-model";
import type { WalletRow } from "@/wallet/composer/wallet-state";
import { OwnerStrip, type Owners } from "./owner-strip";
import { OnChain, Shield } from "./protection-marks";
import {
  chainsWithIt,
  chainWords,
  familyOf,
  openChains,
  ownerKey,
  ownerWallets,
  protectionFailure,
} from "./protection-model";
import type { ProtectionAction } from "./use-signing";

const group = cn(listGroupClass, "divide-aomi-border divide-y overflow-hidden");

type Kind = {
  group: AomiProtectionPlanLine["group"];
  icon: IconComponent;
  name: string;
};
const KINDS: Kind[] = [
  {
    group: "everywhere",
    icon: CoinsIcon,
    name: "Everywhere limits, on each chain",
  },
  { group: "apps", icon: SquaresFourIcon, name: "Which apps may run" },
  {
    group: "addresses",
    icon: AddressBookIcon,
    name: "Addresses and their limits",
  },
  {
    group: "inside_app",
    icon: SlidersHorizontalIcon,
    name: "Rules inside one app",
  },
  {
    group: "all_chains",
    icon: GlobeIcon,
    name: "Everywhere limits, over all chains",
  },
];

/** One kind of rule and how many there are. Open, each of them. */
function KindRow({
  kind: { icon: Icon, name },
  lines,
  catalog,
}: {
  kind: Omit<Kind, "group">;
  lines: readonly AomiProtectionPlanLine[];
  catalog: AomiRuleCatalog | null;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="type-meta hover:bg-aomi-hover focus-visible:bg-aomi-hover flex min-h-11 w-full items-center gap-3 px-4 py-2 text-left outline-none"
      >
        <span className="flex size-5 shrink-0 items-center justify-center">
          <Icon aria-hidden className="size-4" />
        </span>
        <span className="text-aomi-fg min-w-0 flex-1 truncate">{name}</span>
        <span className="text-aomi-muted tabular-nums">{lines.length}</span>
        <FoldCaret open={open} className="size-3" />
      </button>
      <Fold open={open}>
        <ScrollRows rows={4} label={name} className="mb-2">
          {lines.map((line, index) => (
            <div
              key={index}
              className="type-meta flex h-9 items-center gap-2.5 pr-4 pl-12"
            >
              <span className="flex size-4 shrink-0 items-center justify-center">
                <ChangeMark mark={line.mark} catalog={catalog} />
              </span>
              <span className="text-aomi-fg min-w-0 truncate" title={line.text}>
                {line.text}
              </span>
              <span className="text-aomi-muted ml-auto shrink-0">
                {chainWords(chainsWithIt(line, catalog))}
              </span>
            </div>
          ))}
        </ScrollRows>
      </Fold>
    </div>
  );
}

/** What the chain will check, or what stays Aomi's. */
function Kinds({
  label,
  side,
  lines,
  catalog,
}: {
  label: string;
  side?: ReactNode;
  lines: readonly AomiProtectionPlanLine[];
  catalog: AomiRuleCatalog | null;
}) {
  if (!lines.length) return null;
  const known = KINDS.map((kind) => ({
    kind,
    lines: lines.filter((line) => line.group === kind.group),
  }));
  // A kind from a newer server still shows its own words.
  const rest = lines.filter(
    (line) => !KINDS.some((kind) => kind.group === line.group),
  );
  return (
    <Field label={label} side={side}>
      <div className={group}>
        {[
          ...known,
          {
            kind: { icon: SlidersHorizontalIcon, name: "Other rules" },
            lines: rest,
          },
        ].map(({ kind, lines }) =>
          lines.length ? (
            <KindRow
              key={kind.name}
              kind={kind}
              lines={lines}
              catalog={catalog}
            />
          ) : null,
        )}
      </div>
    </Field>
  );
}

const signatures = (count: number) =>
  `Continue · ${count} signature${count === 1 ? "" : "s"}`;

/** The first wallet of each family that can own it, the active one before others. */
function firstOwners(kit: ReturnType<typeof useAomiWalletKit>): Owners {
  const owners: Owners = {};
  for (const family of ["evm", "svm"] as const) {
    const { rows } = ownerWallets(kit, family);
    const row: WalletRow | undefined =
      rows.find(({ active }) => active) ??
      rows.find(({ connected }) => connected) ??
      rows[0];
    if (row)
      owners[family] = { address: row.address, name: rowTitle(row).title };
  }
  return owners;
}

/**
 * Turning protection on, or on for one more chain: whose wallet owns it,
 * where, and which rules the chain then checks too.
 */
export function SetupSheet({
  protection,
  revision,
  startChains,
  startOwners,
  catalog,
  onContinue,
  onClose,
}: {
  protection: AomiProtection;
  /** The rules it is for. They can be newer than what was read of the chains. */
  revision: number;
  /** The chains it starts with. */
  startChains: readonly string[];
  startOwners?: Owners;
  catalog: AomiRuleCatalog | null;
  onContinue: (plan: AomiProtectionPlan, action: ProtectionAction) => void;
  onClose: () => void;
}) {
  const aomi = useShellAomi();
  const kit = useAomiWalletKit();
  const offered = openChains(protection).map(({ chain }) => chain);
  const families = (["evm", "svm"] as const).filter((family) =>
    offered.some((chain) => familyOf(chain) === family),
  );
  // Whoever owns a family already owns its next chain too.
  const today = (family: WalletFamily) =>
    protection.owners[ownerKey(family)] ?? undefined;
  const more = families.some(today);
  const [picked, setPicked] = useState<Owners>(() => ({
    ...firstOwners(kit),
    ...startOwners,
  }));
  const owners: Owners = {
    evm: today("evm") ?? picked.evm,
    svm: today("svm") ?? picked.svm,
  };
  const [chosen, setChosen] = useState<readonly string[]>(() => {
    const named = startChains.filter((chain) => offered.includes(chain));
    return named.length ? named : offered.slice(0, 1);
  });
  const chains = chosen.filter((chain) => offered.includes(chain));
  const missing = families.filter(
    (family) =>
      !owners[family] && chains.some((chain) => familyOf(chain) === family),
  );
  const action: ProtectionAction | null =
    chains.length && !missing.length
      ? {
          kind: "on",
          chains,
          owners: Object.fromEntries(
            families
              .filter((family) =>
                chains.some((chain) => familyOf(chain) === family),
              )
              .map((family) => [ownerKey(family), owners[family]!.address]),
          ),
        }
      : null;
  const [preview, setPreview] = useState<{
    of: string;
    plan?: AomiProtectionPlan;
    error?: string;
  }>();
  const [again, setAgain] = useState(0);
  const { id } = protection.wallet;
  const asked = action && JSON.stringify(action);
  useEffect(() => {
    if (!asked) return;
    const read = new AbortController();
    aomi.account.protection
      .prepare(
        id,
        { revision, preview: true, action: JSON.parse(asked) },
        { signal: read.signal },
      )
      .then(
        (plan) => !read.signal.aborted && setPreview({ of: asked, plan }),
        (error: unknown) =>
          !read.signal.aborted &&
          setPreview({ of: asked, error: protectionFailure(error) }),
      );
    return () => read.abort();
  }, [aomi, id, revision, asked, again]);
  const current = preview?.of === asked ? preview : undefined;
  // What the last choice did stays until the new one is read.
  const plan = asked ? (current?.plan ?? preview?.plan) : undefined;

  return (
    <>
      <SheetHeader
        title="On-chain protection"
        description={protection.wallet.name}
        mark={<Shield is="on" className="size-5" />}
        onClose={onClose}
      />
      <div data-protection-setup className={sheetBody}>
        <Field label={more ? "Owner" : "New owner"}>
          <div className={cn(listGroupClass, "overflow-hidden")}>
            <OwnerStrip
              owners={owners}
              families={families}
              signed={false}
              onPick={
                families.every(today)
                  ? undefined
                  : (family, owner) => {
                      setPicked((held) => ({
                        ...held,
                        [family]: owner ?? undefined,
                      }));
                      if (!owner)
                        setChosen(
                          chains.filter((chain) => familyOf(chain) !== family),
                        );
                    }
              }
            />
          </div>
        </Field>
        <Field label="Chains">
          <Menu
            look="field"
            label="Chains"
            search={offered.length > 7 ? "chains" : undefined}
            value={chains}
            options={offered.map((chain) => ({
              id: chain,
              label: tokenChainLabel(chain),
              leading: <ChainMark chain={chain} />,
            }))}
            trigger={<RuleChains chains={chains} />}
            onChange={(chain) =>
              setChosen(
                chains.includes(chain)
                  ? chains.filter((one) => one !== chain)
                  : offered.filter(
                      (one) => one === chain || chains.includes(one),
                    ),
              )
            }
          />
        </Field>
        {missing.length ? (
          <Notice tone="neutral">
            Choose an owner for {missing[0] === "evm" ? "EVM" : "Solana"} first.
          </Notice>
        ) : current?.error ? (
          <Notice
            action={
              <AomiButton size="sm" onClick={() => setAgain(again + 1)}>
                Try again
              </AomiButton>
            }
          >
            {current.error}
          </Notice>
        ) : plan ? (
          <>
            <Kinds
              label="The chain checks these too"
              side={<OnChain />}
              lines={plan.lines.filter(({ on_chain }) => on_chain)}
              catalog={catalog}
            />
            <Kinds
              label="Only Aomi checks these"
              lines={plan.lines.filter(({ on_chain }) => !on_chain)}
              catalog={catalog}
            />
            {plan.notes.length ? (
              plan.notes.map((note) => (
                <Notice key={note} tone="warning">
                  {note}
                </Notice>
              ))
            ) : (
              <p className="type-meta text-aomi-muted">
                For anything else you sign yourself.
              </p>
            )}
          </>
        ) : asked ? (
          <LoadState what="what the chain checks" />
        ) : null}
      </div>
      <SheetFooter>
        <AomiButton onClick={onClose}>Cancel</AomiButton>
        <AomiButton
          variant="primary"
          disabled={!current?.plan?.steps.length}
          onClick={() =>
            current?.plan && action && onContinue(current.plan, action)
          }
        >
          {plan?.steps.length ? signatures(plan.steps.length) : "Continue"}
        </AomiButton>
      </SheetFooter>
    </>
  );
}
