"use client";

import { SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { useContext, useMemo } from "react";
import { GoogleLogoIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { ListGroup } from "@/ui/aomi/list-group";
import { SectionHeader } from "@/ui/aomi/section-header";
import { useAomiWalletKit } from "@/wallet/context";
import { WalletSignInOptionsContext } from "@/wallet/picker/picker-context";
import { useApprovalAuthority } from "@/commit/approval-authority";
import { buildWalletChoices, type WalletChoice } from "./wallet-options";
import type { SheetMode } from "./sheet-machine";
import type { SheetFlow } from "./use-sheet-flow";
import type { SheetPurpose } from "./wallet-picker-context";
import { AomiMark } from "@/ui/aomi-mark";
import { Notice } from "@/ui/aomi/notice";
import { BrandMark, ChoiceRow, SheetFootnote } from "./sheet-parts";

/** Social sign-in, then the wallets in this browser, then other ways to connect. */
export function ChooseStep({
  mode,
  error,
  flow,
  purpose,
}: {
  mode: SheetMode;
  error?: string;
  flow: SheetFlow;
  purpose?: SheetPurpose;
}) {
  const kit = useAomiWalletKit();
  const approvalAuthority = useApprovalAuthority();
  const hostOptions = useContext(WalletSignInOptionsContext);
  const choices = useMemo(() => buildWalletChoices(kit), [kit]);
  const linkedProviders = new Set(
    (kit.accountLinkedAccounts ?? []).map((linked) =>
      linked.provider.toLowerCase(),
    ),
  );
  // Without host choices, the active provider's own methods (Google, email…).
  const social = (
    hostOptions.length
      ? hostOptions.map((option) => ({ ...option, brand: option.id }))
      : (kit.socialLoginOptions ?? []).map((option) => ({
          ...option,
          brand: kit.identity.sessionProvider,
          connect: () => kit.connectSocial?.(option.id) ?? Promise.resolve(),
          preload: undefined,
        }))
  ).filter(
    (option) =>
      mode !== "add" ||
      !linkedProviders.has((option.brand ?? option.id).toLowerCase()),
  );
  const wallet =
    mode === "sign-in" && purpose?.title
      ? social.find((option) => option.id === "wallet")
      : undefined;
  const google = wallet
    ? social.find((option) => option.id === "google")
    : undefined;
  const alternatives = social.filter(
    (option) => option !== google && option !== wallet,
  );
  const choiceRow = (option: (typeof social)[number]) => (
    <ChoiceRow
      key={option.id}
      leading={<BrandMark brand={option.brand ?? option.id} />}
      title={option.label}
      description={option.description}
      disabled={flow.busy}
      onPointerEnter={option.preload}
      onClick={() => void flow.pickSocial(option.connect)}
    />
  );
  // Adding to a signed-in account can also create a wallet Aomi hosts, from
  // the portal only: an embed on a partner site can't create one.
  const agent = mode === "add" && !kit.accountGuest && approvalAuthority;
  const detected = choices.filter((choice) => choice.section === "detected");
  const more = choices.filter((choice) => choice.section === "more");
  const walletRow = (choice: WalletChoice) => (
    <ChoiceRow
      key={choice.id}
      leading={<BrandMark brand={choice.id} iconUrl={choice.iconUrl} />}
      title={choice.label}
      description={choice.description}
      onClick={() => flow.pick(choice)}
    />
  );

  return (
    <>
      <SheetHeader
        title={
          mode === "sign-in"
            ? (purpose?.title ?? "Sign in to Aomi")
            : "Add a wallet"
        }
        description={
          mode === "sign-in"
            ? purpose?.title
              ? purpose.text
              : "Your chats follow your account on any device."
            : agent
              ? "Create one Aomi hosts, or connect one you own"
              : "Connect another wallet to this account."
        }
        onClose={flow.close}
      />
      <div className={sheetBody}>
        {purpose?.plan?.length ? (
          <section
            data-sheet-purpose
            className="border-aomi-border rounded-card border px-4 py-3"
          >
            <h3 className="type-section">{purpose.text}</h3>
            <dl className="type-row my-2 grid gap-1 font-normal">
              {purpose.plan.map(({ label, value }) => (
                <div key={label} className="flex justify-between gap-4">
                  <dt className="text-aomi-muted">{label}</dt>
                  <dd className="m-0 font-medium tabular-nums">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="type-meta text-aomi-muted">
              Your plan comes with you. Nothing moves until you approve it.
            </p>
          </section>
        ) : purpose && !purpose.title ? (
          <p
            data-sheet-purpose
            className="rounded-control bg-aomi-surface-2 type-meta text-aomi-muted flex items-center gap-2 px-2.5 py-1.5 [&_svg]:size-4 [&_svg]:shrink-0"
          >
            {purpose.icon}
            {purpose.text}
          </p>
        ) : null}
        {error || flow.error || kit.accountError ? (
          <Notice>{error ?? flow.error ?? kit.accountError}</Notice>
        ) : null}
        {agent ? (
          <section className="flex flex-col gap-2">
            <SectionHeader title="Agent wallet" detail="Hosted by Aomi" />
            <ListGroup>
              <ChoiceRow
                leading={
                  <span
                    aria-hidden
                    className="flex size-8 shrink-0 items-center justify-center"
                  >
                    <AomiMark size={20} className="text-aomi-fg" />
                  </span>
                }
                title="New agent wallet"
                description="EVM + SVM, no extension"
                onClick={flow.newAgentWallet}
              />
            </ListGroup>
          </section>
        ) : null}
        {google && (
          <AomiButton
            variant="primary"
            size="lg"
            className="w-full"
            disabled={flow.busy}
            onClick={() => void flow.pickSocial(google.connect)}
          >
            <GoogleLogoIcon className="size-4" aria-hidden />
            {google.label}
          </AomiButton>
        )}
        {alternatives.length ? (
          <section className="flex flex-col gap-2">
            <SectionHeader
              title={wallet ? "Other ways to sign in" : "Social sign-in"}
            />
            <ListGroup>{alternatives.map(choiceRow)}</ListGroup>
          </section>
        ) : null}
        {wallet && (
          <>
            <section className="flex flex-col gap-2">
              <SectionHeader title="Wallets" detail="Optional" />
              <ListGroup>{choiceRow(wallet)}</ListGroup>
            </section>
            <SheetFootnote>You don’t need a wallet to connect.</SheetFootnote>
          </>
        )}
        {detected.length ? (
          <section className="flex flex-col gap-2">
            <SectionHeader title="Wallets" detail="Detected in this browser" />
            <ListGroup>{detected.map(walletRow)}</ListGroup>
          </section>
        ) : null}
        {more.length ? (
          <section className="flex flex-col gap-2">
            <SectionHeader
              title={detected.length ? "More wallets" : "Wallets"}
            />
            <ListGroup>{more.map(walletRow)}</ListGroup>
          </section>
        ) : null}
      </div>
    </>
  );
}
