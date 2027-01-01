"use client";

import {
  tokenChainLabel,
  type AomiProtection,
  type AomiProtectionChain,
} from "@aomi-labs/client";
import { ChainMark } from "@/account/rules/rule-marks";
import { PlusIcon, ShieldSlashIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { ActionRow } from "@/ui/aomi/action-row";
import { SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { Field } from "@/ui/aomi/labelled";
import { ListGroup, listGroupClass } from "@/ui/aomi/list-group";
import { Notice } from "@/ui/aomi/notice";
import { ScrollRows } from "@/ui/aomi/scroll-rows";
import { OwnerStrip, type PickOwner } from "./owner-strip";
import { OnChain, Shield } from "./protection-marks";
import { openChains } from "./protection-model";
import { ownersOf, ownedFamilies } from "./protection-owners";
import { RecoveryRow } from "./recovery-row";

/** Past this many, the list says how many there are. */
const MANY = 5;

/** "Protected" only for what was read from the chain; else its own words. */
const ChainState = ({ chain }: { chain: AomiProtectionChain }) =>
  chain.state === "on" ? (
    <OnChain>Protected</OnChain>
  ) : (
    <span
      className={cn(
        "inline-flex min-w-0 items-center gap-1",
        chain.state === "waiting" ? "text-aomi-warning-ink" : "text-aomi-muted",
      )}
    >
      <Shield is={chain.state === "waiting" ? "act" : "off"} />
      <span className="truncate">{chain.text}</span>
    </span>
  );

/** Protection that is on: whose it is, where, one more chain, and off. */
export function ManageSheet({
  protection,
  error,
  readOnly,
  onOwner,
  onAdd,
  onOff,
  onClose,
}: {
  protection: AomiProtection;
  error?: string;
  readOnly: boolean;
  onOwner: PickOwner;
  onAdd: () => void;
  onOff: () => void;
  onClose: () => void;
}) {
  const chains = protection.chains.filter(({ state }) => state !== "off");
  return (
    <>
      <SheetHeader
        title="On-chain protection"
        description={protection.wallet.name}
        mark={<Shield is="on" className="size-5" />}
        onClose={onClose}
      />
      <div data-protection-manage className={sheetBody}>
        {error ? <Notice>{error}</Notice> : null}
        <Field label="Owner">
          <div className={cn(listGroupClass, "overflow-hidden")}>
            <OwnerStrip
              owners={ownersOf(protection)}
              families={ownedFamilies(protection)}
              signed
              onPick={readOnly ? undefined : onOwner}
            />
          </div>
        </Field>
        <Field
          label="Chains"
          side={chains.length > MANY ? chains.length : undefined}
        >
          <div className={cn(listGroupClass, "overflow-hidden")}>
            <ScrollRows
              rows={4}
              label="Chains"
              bodyClassName="divide-aomi-border divide-y"
            >
              {chains.map((chain) => (
                <div
                  key={chain.chain}
                  data-chain={chain.chain}
                  data-state={chain.state}
                  className="type-meta flex min-h-11 items-center gap-3 px-4 py-2"
                >
                  <span className="flex size-5 shrink-0 items-center justify-center">
                    <ChainMark chain={chain.chain} />
                  </span>
                  <span className="text-aomi-fg min-w-0 flex-1 truncate">
                    {tokenChainLabel(chain.chain)}
                  </span>
                  <ChainState chain={chain} />
                </div>
              ))}
            </ScrollRows>
          </div>
        </Field>
        {protection.recovery.wallets.length ? (
          <ListGroup>
            <RecoveryRow protection={protection} />
          </ListGroup>
        ) : null}
        {readOnly ? null : (
          <ListGroup>
            {openChains(protection).length ? (
              <ActionRow
                icon={PlusIcon}
                label="Protect another chain"
                step
                onClick={onAdd}
              />
            ) : null}
            <ActionRow
              icon={ShieldSlashIcon}
              label="Turn off"
              danger
              onClick={onOff}
            />
          </ListGroup>
        )}
      </div>
    </>
  );
}
