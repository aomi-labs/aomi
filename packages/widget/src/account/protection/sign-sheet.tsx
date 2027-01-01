"use client";

import {
  shortAddress,
  tokenChainLabel,
  type AomiProtection,
  type AomiProtectionOwner,
  type AomiProtectionPlan,
  type AomiProtectionStep,
  type AomiProtectionStepLine,
  type AomiRuleCatalog,
} from "@aomi-labs/client";
import { BrandMark } from "@/account/account-management/controls";
import { ChainMark, ChangeMark } from "@/account/rules/rule-marks";
import {
  CoinsIcon,
  KeyIcon,
  ShieldCheckIcon,
  SquaresFourIcon,
  type IconComponent,
} from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { factIcon } from "@/sidebar/activity/check-line";
import { PhaseBar } from "@/sidebar/activity/phase-bar";
import { SignerLogo } from "@/sidebar/activity/sign-button";
import { ToSignWell } from "@/sidebar/activity/transactions";
import { SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { AomiButton } from "@/ui/aomi/button";
import { ListGroup } from "@/ui/aomi/list-group";
import { ScrollRows } from "@/ui/aomi/scroll-rows";
import { StatusPill } from "@/ui/aomi/status-pill";
import type { WalletFamily } from "@/wallet/types";
import { walletKey } from "@/wallet/wallet-utils";
import { useNamedWallet } from "./owner-strip";
import { RecoveryRow } from "./recovery-row";
import { useOwnerWallet } from "./use-owner-wallet";
import {
  chainWords,
  currentStep,
  familyOf,
  isUnsigned,
  ownerKey,
} from "./protection-model";

const PHASES = [
  { name: "Review", index: 0 },
  { name: "Sign", index: 1 },
  { name: "Active", index: 2 },
];
const PART_ICONS: Record<AomiProtectionStep["part"], IconComponent> = {
  spending: CoinsIcon,
  apps: SquaresFourIcon,
  roles: CoinsIcon,
  owner: KeyIcon,
  end: KeyIcon,
};

/** One signature, as each transaction of a batch is. */
function StepRow({
  step,
  current,
  done,
}: {
  step: AomiProtectionStep;
  current: boolean;
  /** The server says every step is live. */
  done: boolean;
}) {
  // A part this version doesn't know still has its title.
  const Icon = PART_ICONS[step.part] ?? ShieldCheckIcon;
  const chain = tokenChainLabel(step.chain);
  const live = done || step.state === "active" || step.state === "ended";
  const signed = !live && (step.state === "signed" || step.state === "sent");
  return (
    <div
      data-step={step.id}
      data-state={live ? "active" : step.state}
      className="before:bg-aomi-border-soft relative flex h-20 flex-col justify-center overflow-hidden px-3 py-3 before:absolute before:inset-x-3 before:top-0 before:h-px first:before:hidden"
    >
      <div className="flex h-5 items-center gap-2.5">
        <Icon aria-hidden className="text-aomi-muted size-4 shrink-0" />
        <h4 className="type-control min-w-0 flex-1 truncate font-medium">
          {step.title}
        </h4>
        <StatusPill className="max-w-32 rounded-full font-normal">
          <ChainMark chain={step.chain} className="size-3" />
          <span className="truncate">{chain}</span>
        </StatusPill>
      </div>
      <PhaseBar
        label={`${step.title} on ${chain}`}
        phases={PHASES}
        at={live || signed ? 2 : current ? 1 : 0}
        // Signed is not active: it still waits for the chain.
        moving={signed || (!live && current && step.state !== "rejected")}
        wrong={step.state === "rejected"}
      />
    </div>
  );
}

const ADDRESS = /^(0x[\da-f]{40}|[1-9a-hj-np-z]{32,44})$/i;
/** An address is too long for its line: it is cut, whole on hover. */
const LineValue = ({ value }: { value: string }) =>
  ADDRESS.test(value) ? (
    <span title={value}>{shortAddress(value)}</span>
  ) : (
    value
  );

/** Everything the signature allows, one line each. */
const StepLines = ({
  lines,
  catalog,
}: {
  lines: readonly AomiProtectionStepLine[];
  catalog: AomiRuleCatalog | null;
}) => (
  <ScrollRows rows={5} label="What you sign">
    {lines.map((line, index) => (
      <div
        key={index}
        data-step-line
        className="flex min-h-13 items-center gap-3 py-1.5"
      >
        <span className={factIcon}>
          <ChangeMark mark={line.mark} catalog={catalog} className="size-5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="type-control block truncate font-medium">
            {line.title}
          </span>
          <span className="type-meta text-aomi-muted block [overflow-wrap:anywhere]">
            {line.text}
          </span>
        </span>
        {line.value === null ? null : (
          <span className="type-section-page shrink-0 font-sans font-medium tabular-nums">
            {line.was === null ? null : (
              <span className="text-aomi-muted font-normal">
                <LineValue value={line.was} /> →{" "}
              </span>
            )}
            <LineValue value={line.value} />
          </span>
        )}
      </div>
    ))}
  </ScrollRows>
);

/** A wallet on one line, as a trade names its signer, and what it is here. */
function WalletLine({
  family,
  owner,
  role,
}: {
  family: WalletFamily;
  owner: AomiProtectionOwner;
  role: string;
}) {
  const { title, brand } = useNamedWallet()(family, owner);
  return (
    <p className="type-meta flex h-7 min-w-0 items-center gap-3 whitespace-nowrap">
      <span className={factIcon}>
        <BrandMark brand={brand} size={16} box={16} />
      </span>
      <span className="flex min-w-0 items-baseline gap-1.5">
        <span className="truncate font-medium">{title}</span>
        <span className="type-figure text-aomi-muted">
          {shortAddress(owner.address)}
        </span>
      </span>
      <span className="text-aomi-muted ml-auto shrink-0">{role}</span>
    </p>
  );
}

const TITLES: Record<AomiProtectionPlan["kind"], string> = {
  on: "On-chain protection",
  off: "Turn off protection",
  owner: "Change owner",
  rules: "Finish your change",
};

/** The wallets a plan names, and what each is to the agent wallet. */
function planWallets(
  plan: AomiProtectionPlan,
  { owners }: AomiProtection,
  step: AomiProtectionStep | undefined,
) {
  // Beside today's owner the new one; else only who signs now.
  const steps = !step
    ? plan.steps.filter(
        ({ part }) => plan.kind !== "off" && part !== "owner" && part !== "end",
      )
    : plan.kind === "owner"
      ? plan.steps.filter(
          ({ chain }) => familyOf(chain) === familyOf(step.chain),
        )
      : [step];
  const seen = new Map<
    string,
    { family: WalletFamily; address: string; role: string }
  >();
  for (const { chain, signer } of steps) {
    const family = familyOf(chain);
    const today = owners[ownerKey(family)];
    const own =
      today && walletKey(family, today.address) === walletKey(family, signer);
    const leaves = plan.kind === "off" || plan.kind === "owner";
    seen.set(walletKey(family, signer), {
      family,
      address: signer,
      role: !step
        ? "Owner"
        : own
          ? leaves
            ? "Owner until then"
            : "Owner"
          : "New owner",
    });
  }
  return [...seen.values()];
}

/** Says what it waits for, and looks like it works. */
const WORKING =
  "disabled:not-aria-busy:bg-aomi-action-primary disabled:not-aria-busy:text-aomi-action-ink";

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

/**
 * One change to a wallet's protection, signed one step after another: a row
 * per signature, what the next one says, and one button.
 */
export function SignSheet({
  title,
  protection,
  plan,
  catalog,
  signing,
  error,
  onSign,
  onClose,
}: {
  /** What the change is about, when it is one rule. */
  title?: string;
  protection: AomiProtection;
  plan: AomiProtectionPlan;
  catalog: AomiRuleCatalog | null;
  signing: boolean;
  error?: string;
  /** One click: asks for the next signature. */
  onSign: () => void;
  onClose: () => void;
}) {
  const step = currentStep(plan);
  const at = step ? plan.steps.indexOf(step) : plan.steps.length;
  const count = plan.steps.length;
  const family = step && familyOf(step.chain);
  const signer = step && {
    address: step.signer,
    name: protection.owners[ownerKey(familyOf(step.chain))]?.name ?? null,
  };
  const { brand, switchTo, ...owner } = useOwnerWallet(
    step && signer && { ...signer, chain: step.chain },
  );
  const waiting = [
    ...new Set(
      plan.steps
        .filter(({ state }) => state === "signed" || state === "sent")
        .map(({ chain }) => chain),
    ),
  ];
  const rejected = step?.state === "rejected";
  const note =
    error ??
    owner.error ??
    (step?.error
      ? `${sentence(
          step.error.code === "rejected"
            ? `You rejected it in ${brand ?? "your wallet"}`
            : step.error.text,
        )} ${plan.text}`.trim()
      : switchTo
        ? undefined
        : owner.note);
  const label = signing
    ? "Signing…"
    : count > 1
      ? `Sign ${at + 1} of ${count}`
      : family === "svm"
        ? "Sign transaction"
        : "Sign message";
  const wide = "h-10 min-w-0";
  return (
    <>
      <SheetHeader
        title={title ?? TITLES[plan.kind] ?? TITLES.on}
        description={protection.wallet.name}
        onClose={onClose}
      />
      <div
        data-protection-plan={plan.kind}
        className={cn(sheetBody, "@container/review gap-3")}
      >
        {/* The well itself is as tall as its rows. */}
        <div className="shrink-0">
          <ToSignWell max={3} at={plan.steps.findIndex(isUnsigned)}>
            {plan.steps.map((one) => (
              <StepRow
                key={one.id}
                step={one}
                current={one === step}
                done={plan.done}
              />
            ))}
          </ToSignWell>
        </div>
        {step?.lines.length ? (
          <div className="shrink-0">
            <StepLines key={step.id} lines={step.lines} catalog={catalog} />
          </div>
        ) : null}
        <div className="flex shrink-0 flex-col">
          {planWallets(plan, protection, plan.done ? undefined : step).map(
            ({ family, address, role }) => (
              <WalletLine
                key={address}
                family={family}
                owner={{
                  address,
                  name:
                    protection.owners[ownerKey(family)]?.address === address
                      ? protection.owners[ownerKey(family)]!.name
                      : null,
                }}
                role={role}
              />
            ),
          )}
        </div>
        {plan.done &&
        plan.kind === "on" &&
        protection.recovery.wallets.length ? (
          <ListGroup className="shrink-0">
            <RecoveryRow protection={protection} />
          </ListGroup>
        ) : null}
        {/* Turning it on said these before it came here. */}
        {step && !note && plan.kind !== "on"
          ? plan.notes.map((text) => (
              <p key={text} className="type-meta text-aomi-muted">
                {text}
              </p>
            ))
          : null}
        {note ? (
          <p
            role={error || rejected || owner.error ? "alert" : "status"}
            className="type-meta text-aomi-fg"
          >
            {note}
          </p>
        ) : null}
      </div>
      <footer
        className={cn(
          "border-aomi-border mt-auto grid shrink-0 gap-2 border-t p-5",
          plan.done || "grid-cols-[auto_minmax(0,1fr)]",
        )}
      >
        {plan.done ? (
          <AomiButton
            variant="primary"
            size="lg"
            className={wide}
            onClick={onClose}
          >
            Done
          </AomiButton>
        ) : (
          <>
            <AomiButton
              size="lg"
              className={wide}
              disabled={signing}
              onClick={onClose}
            >
              {step ? "Cancel" : "Close"}
            </AomiButton>
            {!step ? (
              <AomiButton
                variant="primary"
                size="lg"
                className={cn(wide, WORKING)}
                disabled
              >
                {waiting.length
                  ? `Waiting for ${chainWords(waiting)}…`
                  : "Waiting…"}
              </AomiButton>
            ) : switchTo && !signing ? (
              <AomiButton
                variant="primary"
                size="lg"
                className={wide}
                disabled={switchTo.disabled}
                onClick={switchTo.onClick}
                title={switchTo.title}
              >
                {switchTo.label}
              </AomiButton>
            ) : (
              <AomiButton
                variant="primary"
                size="lg"
                disabled={signing || Boolean(owner.note)}
                onClick={onSign}
                className={cn(wide, signing && WORKING)}
              >
                <SignerLogo brand={brand} />
                <span className="min-w-0 truncate">{label}</span>
              </AomiButton>
            )}
          </>
        )}
      </footer>
    </>
  );
}
