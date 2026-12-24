"use client";

import { cn } from "@/lib/cn";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  KeyIcon,
  ShieldCheckIcon,
  SlidersHorizontalIcon,
} from "@/icons/ui-icons";
import {
  shortAddress,
  type AccountTransport,
  type AomiRuleCatalog,
  type AomiRuleChange,
  type AomiRuleAdminWallet,
  type AomiWalletRules,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { BrandMark } from "@/account/account-management/controls";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { ruleCatalogQuery } from "@/account/account-queries";
import { CheckLine, Fit } from "@/sidebar/activity/check-line";
import { PhaseBar } from "@/sidebar/activity/phase-bar";
import { ChangeRow } from "@/sidebar/activity/wallet-impact";
import { AomiButton } from "@/ui/aomi/button";
import { AomiSheet } from "@/ui/aomi/aomi-sheet";
import { listGroupClass } from "@/ui/aomi/list-group";
import {
  SheetAlert,
  SheetHeader,
  WaitingButton,
} from "@/wallet/picker/sheet-parts";
import { useAomiWalletKit } from "@/wallet/context";
import { signOutAndDisconnect } from "@/wallet/account/sign-out";
import { utf8ToBase64 } from "@/wallet/account/encoding";
import type { AomiWalletKit } from "@/wallet/types";
import { ChainStack, RuleTokenMark } from "./rule-marks";
import { changeRows, changeTitle, type ChangeRowView } from "./rules-model";
import {
  RuleChangeError,
  rulesErrorCode,
  rulesFailure,
  sameWallet,
  timeUntil,
} from "./rules-format";

/** The client a rule change is read and decided with. */
export type RulesClient = { account: Pick<AccountTransport, "rules"> };

const familyName = (family: AomiRuleAdminWallet["family"]) =>
  family === "evm" ? "EVM" : "Solana";

/** The address connected here for a wallet family, if any. */
export const connectedAddress = (
  kit: Pick<AomiWalletKit, "identity">,
  family: AomiRuleAdminWallet["family"],
) => (family === "evm" ? kit.identity.address : kit.identity.svmAddress);

/** The signer's name among the account's wallets, else its short address. */
export function walletName(
  wallet: AomiRuleAdminWallet,
  kit: Pick<AomiWalletKit, "wallets">,
): string {
  const row = kit.wallets.find((entry) =>
    sameWallet(wallet, entry.family, entry.address),
  );
  const short = shortAddress(wallet.address);
  return row?.label && row.label !== short ? `${row.label} (${short})` : short;
}

/**
 * The wallet of the signer's family connected here: null when it is the
 * signer, else what to tell the user.
 */
function signerProblem(
  signer: AomiRuleAdminWallet,
  kit: AomiWalletKit,
): string | null {
  const connected = connectedAddress(kit, signer.family);
  const sign =
    signer.family === "evm" ? kit.signMessage : kit.signSolanaMessage;
  const wanted = walletName(signer, kit);
  if (!connected)
    return `Connect ${wanted} to sign. No ${familyName(signer.family)} wallet is connected.`;
  if (!sameWallet(signer, signer.family, connected))
    return `Connect ${wanted} to sign. ${shortAddress(connected)} is connected now.`;
  return sign ? null : `${wanted} can't sign messages here.`;
}

/** Ask the connected wallet of the signer's family to sign the exact text. */
async function signChange(
  signer: AomiRuleAdminWallet,
  message: string,
  kit: AomiWalletKit,
): Promise<string> {
  if (signer.family === "evm") {
    if (!kit.signMessage) throw new Error("No EVM signer");
    return (await kit.signMessage({ non_typed_data: message })).signature;
  }
  if (!kit.signSolanaMessage) throw new Error("No Solana signer");
  const signed = await kit.signSolanaMessage({
    signer: signer.address,
    message: utf8ToBase64(message),
    cluster: kit.identity.svmCluster,
    description: "Approve a rule change for your agent wallet.",
  });
  return signed.signature;
}

/**
 * Approve a waiting change: with the admin wallet's signature over its exact
 * text when a wallet is the admin, else as the signed-in owner.
 */
async function approveRuleChange(
  client: RulesClient,
  change: AomiRuleChange,
  kit: AomiWalletKit,
): Promise<AomiWalletRules> {
  const signer = change.signer;
  if (!signer) return client.account.rules.approveChange(change.id);
  const problem = signerProblem(signer, kit);
  if (problem) throw new RuleChangeError(problem);
  if (!change.sign_message) throw new Error("No message to sign");
  const signature = await signChange(signer, change.sign_message, kit).catch(
    () => {
      throw new RuleChangeError("Nothing was signed. Try again.");
    },
  );
  return client.account.rules
    .approveChange(change.id, { signature })
    .catch((caught: unknown) => {
      if (rulesErrorCode(caught)) throw caught;
      throw new RuleChangeError(
        "Your wallet signed, but the change couldn’t be sent. Check the rules before trying again.",
      );
    });
}

/** Approve a change the owner just made; one that can't be is not left waiting. */
export const approveOwnChange = (
  client: RulesClient,
  change: AomiRuleChange,
  kit: AomiWalletKit,
) =>
  approveRuleChange(client, change, kit).catch(async (caught: unknown) => {
    await client.account.rules.declineChange(change.id).catch(() => undefined);
    throw caught;
  });

/**
 * One waiting rule change: each rule before and after, Decline, and Approve
 * or, when a wallet is the admin, Sign in wallet. In chat it is laid out like
 * a transaction to sign, with its steps, the wallet and the exact lines;
 * `/rules/:id` shows the change alone.
 */
export function RuleChangeCard({
  change,
  client,
  onDecided,
  onStale,
  inChat = false,
  className,
}: {
  change: AomiRuleChange;
  client: RulesClient;
  /** The change was approved or declined; `rules` is the wallet after it. */
  onDecided: (rules: AomiWalletRules, outcome: "approved" | "declined") => void;
  /** The change is no longer open, or the rules moved: read them again. */
  onStale: () => void;
  inChat?: boolean;
  className?: string;
}) {
  const kit = useAomiWalletKit();
  const [busy, setBusy] = useState<"approve" | "decline" | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [, tick] = useState(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // Keep "expires in" current while the card stays open, and read the change
  // again the moment it expires.
  const expiresAt = change.expires_at;
  useEffect(() => {
    const remaining = expiresAt * 1000 - Date.now();
    if (remaining <= 0) return;
    const minute = setInterval(() => tick((count) => count + 1), 30_000);
    const end = setTimeout(
      () => {
        tick((count) => count + 1);
        onStale();
      },
      Math.min(remaining + 500, 2 ** 31 - 1),
    );
    return () => {
      clearInterval(minute);
      clearTimeout(end);
    };
    // onStale is the caller's reload; a new identity must not restart the timers.
  }, [expiresAt]);

  const left = timeUntil(change.expires_at);
  const signer = change.signer;
  const problem = signer ? signerProblem(signer, kit) : null;

  const run = async (
    step: "approve" | "decline",
    send: () => Promise<AomiWalletRules>,
  ) => {
    if (busy) return;
    setBusy(step);
    setFailure(null);
    try {
      const rules = await send();
      onDecided(rules, step === "approve" ? "approved" : "declined");
    } catch (caught) {
      if (!mounted.current) return;
      setFailure(caught);
      const code = rulesErrorCode(caught);
      if (code === "rules_change_not_open" || code === "rules_changed")
        onStale();
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  const approve = () =>
    run("approve", () => approveRuleChange(client, change, kit));
  const stale = rulesErrorCode(failure) === "login_stale";
  const catalog = useDisplayQuery(ruleCatalogQuery(client)).data ?? null;
  const [open, setOpen] = useState(false);
  const linesId = useId();
  const rows = changeRows(change, catalog);
  const title = changeTitle(change, catalog);
  const chains = [...new Set(rows.flatMap((row) => row.rule?.chains ?? []))];
  const label: [string, string] = signer
    ? busy === "approve"
      ? ["Waiting for wallet…", "Waiting…"]
      : ["Sign in wallet", "Sign"]
    : busy === "approve"
      ? ["Approving…", "Approving…"]
      : ["Approve rule change", "Approve"];
  const heading = (
    <h4
      className="type-control min-w-0 flex-1 truncate font-medium"
      title={title}
    >
      {title}
    </h4>
  );
  const expiry = (
    <span className="type-meta text-aomi-muted shrink-0">
      {left ? `expires in ${left}` : "expired"}
    </span>
  );

  return (
    <section
      aria-label={`Rule change for ${change.wallet_name}`}
      data-rule-change={change.id}
      className={cn("@container/review flex min-w-0 flex-col gap-3", className)}
    >
      {inChat ? (
        <div className="bg-aomi-well rounded-control p-3">
          <div className="flex min-h-5 items-center gap-2">
            <SlidersHorizontalIcon
              aria-hidden
              className="text-aomi-muted size-4 shrink-0"
            />
            {heading}
            {chains.length ? <ChainStack chains={chains} /> : null}
          </div>
          <PhaseBar
            label="Proposed, awaiting approval"
            phases={[
              { name: "Proposed", state: "done" },
              { name: "Approve", state: "active" },
              { name: "Active", state: "next" },
            ]}
          />
        </div>
      ) : (
        <div className="flex items-baseline gap-3">
          {heading}
          {expiry}
        </div>
      )}
      {inChat ? (
        <p className="type-meta text-aomi-muted -mb-2 px-1 font-medium">
          Rule changes
        </p>
      ) : null}
      <ChangeRows rows={rows} catalog={catalog} />
      {inChat ? (
        <div className="type-meta flex min-w-0 flex-col gap-2">
          <p className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
            <BrandMark brand={AGENT_WALLET} size={14} box={14} />
            <span
              className="text-aomi-fg min-w-0 flex-1 truncate font-medium"
              title={change.wallet_name}
            >
              {change.wallet_name}
            </span>
            {expiry}
          </p>
          <CheckLine
            parts={[
              {
                label: "Rule checked",
                short: "Checked",
                tone: "success",
                Icon: ShieldCheckIcon,
              },
              change.lines.some((line) => line.loosens)
                ? { label: "Gives the agent more", short: "More access" }
                : { label: "Gives the agent no more", short: "No more access" },
            ]}
            open={open}
            onToggle={() => setOpen(!open)}
            controls={linesId}
          />
          <ul
            id={linesId}
            hidden={!open}
            className="text-aomi-muted flex flex-col gap-1 pl-5"
          >
            {change.lines.map((line, index) => (
              <li key={index} className="break-words">
                {line.text}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {signer ? (
        <p className="type-meta text-aomi-muted">
          {problem ??
            `Only ${walletName(signer, kit)} can approve this. Aomi can't.`}
        </p>
      ) : null}
      {failure && !stale ? (
        <SheetAlert>
          {rulesFailure(failure, "Couldn’t do that. Try again.")}
        </SheetAlert>
      ) : null}
      {stale ? (
        <div
          role="alert"
          className="rounded-control bg-aomi-warning-tint type-meta flex items-center justify-between gap-3 px-3 py-2"
        >
          <span>For a rule change, sign in again.</span>
          <AomiButton
            variant="primary"
            size="sm"
            onClick={() =>
              void signOutAndDisconnect(kit).catch(() => undefined)
            }
          >
            Sign in again
          </AomiButton>
        </div>
      ) : null}
      <footer
        className={cn(
          "grid grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] gap-2",
          !inChat && "@md/review:ml-auto @md/review:w-80",
        )}
      >
        <AomiButton
          variant="danger"
          className="rounded-control h-10 min-w-0"
          disabled={busy !== null || !left}
          onClick={() =>
            void run("decline", () =>
              client.account.rules.declineChange(change.id),
            )
          }
        >
          <span className="truncate">
            {busy === "decline" ? "Declining…" : "Decline"}
          </span>
        </AomiButton>
        <AomiButton
          variant="primary"
          className="rounded-control h-10 min-w-0"
          aria-label={label[0]}
          title={label[0]}
          disabled={busy !== null || Boolean(problem) || !left}
          onClick={() => void approve()}
        >
          <Fit full={label[0]} short={label[1]} />
        </AomiButton>
      </footer>
    </section>
  );
}

/** Each rule a change touches, before → after; amber where it gives the agent
 * more. */
function ChangeRows({
  rows,
  catalog,
}: {
  rows: readonly ChangeRowView[];
  catalog: AomiRuleCatalog | null;
}) {
  return (
    <section aria-label="Rule changes" className="flex min-w-0 flex-col px-1">
      {rows.map(({ rule, title, line, value, loosens }, index) => (
        <ChangeRow
          key={index}
          testId="rule-change-row"
          mark={
            <span className="text-aomi-fg flex size-8 shrink-0 items-center justify-center">
              {rule ? (
                <RuleTokenMark
                  rule={rule}
                  catalog={catalog}
                  className="size-6"
                />
              ) : (
                <KeyIcon aria-hidden className="text-aomi-muted size-5" />
              )}
            </span>
          }
          title={title}
          line={line}
          lineTitle={line}
          tone={loosens ? "warning" : "neutral"}
        >
          {value}
        </ChangeRow>
      ))}
    </section>
  );
}

/** What a decided change did, under how it ended. */
function DecidedRows({
  change,
  client,
}: {
  change: AomiRuleChange;
  client: RulesClient;
}) {
  const catalog = useDisplayQuery(ruleCatalogQuery(client)).data ?? null;
  return (
    <div className={cn(listGroupClass, "w-full p-3.5 pb-1")}>
      <ChangeRows rows={changeRows(change, catalog)} catalog={catalog} />
    </div>
  );
}

const DECIDED: Record<
  Exclude<AomiRuleChange["state"], "awaiting_admin">,
  { title: string; detail: string }
> = {
  applied: { title: "Approved", detail: "The new rules are in force." },
  declined: { title: "Declined", detail: "The rules stay as they were." },
  expired: {
    title: "Expired",
    detail: "Nobody approved it in time. The rules stay as they were.",
  },
  superseded: {
    title: "Replaced by a newer change",
    detail: "Open Rules in Settings to see what is waiting now.",
  },
};

export type RuleChangePanelProps = {
  /** The owner's session client; other credentials can read but not decide. */
  client: RulesClient;
  /** The change id from the page URL. */
  changeId: string;
  onClose: () => void;
};

type PanelState =
  | { step: "loading" }
  | { step: "ready"; change: AomiRuleChange }
  | { step: "failed"; title: string; detail?: string };

/**
 * The `/rules/:id` page's sheet: the change's card while it waits, else how
 * it ended.
 */
export function RuleChangePanel({
  client,
  changeId,
  onClose,
}: RuleChangePanelProps) {
  const [state, setState] = useState<PanelState>({ step: "loading" });
  const [reload, setReload] = useState(0);

  useEffect(() => {
    let stale = false;
    // Another change's card or outcome must not show under this id.
    setState((current) =>
      current.step === "ready" && current.change.id !== changeId
        ? { step: "loading" }
        : current,
    );
    client.account.rules.getChange(changeId).then(
      (change) => {
        if (!stale) setState({ step: "ready", change });
      },
      (error: unknown) => {
        if (stale) return;
        setState(
          rulesErrorCode(error) === "rules_change_not_found"
            ? {
                step: "failed",
                title: "This change doesn’t exist",
                detail: "It may belong to another account.",
              }
            : {
                step: "failed",
                title: "This change couldn’t be loaded",
                detail: "Try again later.",
              },
        );
      },
    );
    return () => {
      stale = true;
    };
  }, [client, changeId, reload]);

  let header: { title: string; description?: string };
  let body: ReactNode = null;
  if (state.step === "loading") {
    header = { title: "Rule change" };
    body = <WaitingButton>Loading…</WaitingButton>;
  } else if (state.step === "failed") {
    header = { title: state.title, description: state.detail };
    body = (
      <AomiButton
        className="h-10 w-full"
        onClick={() => {
          setState({ step: "loading" });
          setReload((count) => count + 1);
        }}
      >
        Try again
      </AomiButton>
    );
  } else if (state.change.state === "awaiting_admin") {
    const { change } = state;
    header = {
      title: "Review rule change",
      description: change.proposed_by.startsWith("agent:")
        ? "Aomi asks to change this wallet's rules."
        : "You asked to change this wallet's rules.",
    };
    body = (
      <RuleChangeCard
        change={change}
        client={client}
        className={cn(listGroupClass, "w-full p-3.5")}
        onDecided={(_, outcome) =>
          // A decision that lands after the page moved to another change is
          // that other change's, not this one's.
          setState((current) =>
            current.step === "ready" && current.change.id === change.id
              ? {
                  step: "ready",
                  change: {
                    ...change,
                    state: outcome === "approved" ? "applied" : "declined",
                  },
                }
              : current,
          )
        }
        onStale={() => setReload((count) => count + 1)}
      />
    );
  } else {
    const decided = DECIDED[state.change.state];
    header = {
      title: decided.title,
      description: `${state.change.wallet_name}. ${decided.detail}`,
    };
    body = <DecidedRows change={state.change} client={client} />;
  }

  return (
    <AomiSheet backdrop={false}>
      <SheetHeader
        title={header.title}
        description={header.description}
        onClose={onClose}
      />
      <section
        aria-label="Rule change"
        data-rule-change-panel={
          state.step === "ready" ? state.change.state : state.step
        }
        className="flex min-h-0 flex-col items-center gap-4 overflow-y-auto px-5 pb-5"
      >
        {body}
      </section>
    </AomiSheet>
  );
}
