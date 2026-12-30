"use client";

import { SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { useContext, useMemo } from "react";
import { GoogleLogoIcon } from "@/icons/ui-icons";
import { AomiButton } from "@/ui/aomi/button";
import { ListGroup } from "@/ui/aomi/list-group";
import { SectionHeader } from "@/ui/aomi/section-header";
import { testIds } from "@/test-ids";
import { useAomiWalletKit } from "@/wallet/context";
import { WalletSignInOptionsContext } from "@/wallet/picker/picker-context";
import { useApprovalAuthority } from "@/commit/approval-authority";
import { FamilyMark } from "@/icons/family-mark";
import { buildWalletChoices } from "./wallet-options";
import type { SheetMode } from "./sheet-machine";
import type { SheetFlow } from "./use-sheet-flow";
import type { SheetPurpose } from "./wallet-picker-context";
import { AomiMark } from "@/ui/aomi-mark";
import { Notice } from "@/ui/aomi/notice";
import { BrandMark, ChoiceRow } from "./sheet-parts";

const FAMILIES = [
  { family: "evm", title: "EVM networks" },
  { family: "svm", title: "Solana" },
] as const;

/** An agent wallet and social sign-in, then each family's wallets, installed first. */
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
  // Phantom has both families, so it is in both lists: the heading says which.
  const wallets = FAMILIES.map(({ family, title }) => {
    const rows = choices.filter((choice) => choice.options[family]);
    return rows.length ? (
      <section key={family} aria-label={title} className="flex flex-col gap-2">
        <SectionHeader mark={<FamilyMark family={family} />} title={title} />
        <ListGroup>
          {rows.map((choice) => (
            <ChoiceRow
              key={choice.id}
              testId={`${testIds.signInChoice}-${family}-${choice.id}`}
              leading={<BrandMark brand={choice.id} iconUrl={choice.iconUrl} />}
              title={choice.label}
              description={choice.description}
              onClick={() => flow.pick(choice, family)}
            />
          ))}
        </ListGroup>
      </section>
    ) : null;
  });

  return (
    <>
      <SheetHeader
        title={
          mode === "sign-in"
            ? (purpose?.title ?? "Sign in to Aomi")
            : "Add a wallet"
        }
        description={
          mode === "sign-in" && purpose?.title ? purpose.text : undefined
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
        {wallet && alternatives.length ? (
          <section className="flex flex-col gap-2">
            <SectionHeader title="Other ways to sign in" />
            <ListGroup>{alternatives.map(choiceRow)}</ListGroup>
          </section>
        ) : null}
        {wallet ? (
          <section className="flex flex-col gap-2">
            <SectionHeader title="Wallets" detail="Optional" />
            <ListGroup>{choiceRow(wallet)}</ListGroup>
          </section>
        ) : agent || alternatives.length ? (
          <ListGroup>
            {agent ? (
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
                description="No extension needed"
                detail={
                  <span
                    role="img"
                    aria-label="Solana and EVM networks"
                    className="flex items-center gap-2"
                  >
                    <FamilyMark family="svm" />
                    <FamilyMark family="evm" />
                  </span>
                }
                onClick={flow.newAgentWallet}
              />
            ) : null}
            {alternatives.map(choiceRow)}
          </ListGroup>
        ) : null}
        {wallets}
      </div>
    </>
  );
}
