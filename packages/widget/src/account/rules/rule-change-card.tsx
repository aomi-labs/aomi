"use client";

import { cn } from "@/lib/cn";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { KeyIcon, SlidersHorizontalIcon } from "@/icons/ui-icons";
import {
  type AccountTransport,
  type AomiRuleCatalog,
  type AomiRuleChange,
  type AomiWalletRules,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { BrandMark } from "@/account/account-management/controls";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { ruleCatalogQuery } from "@/account/account-queries";
import { CheckLine, Fit, factIcon } from "@/sidebar/activity/check-line";
import { PhaseBar } from "@/sidebar/activity/phase-bar";
import { ChangeRow } from "@/sidebar/activity/wallet-impact";
import { AomiButton } from "@/ui/aomi/button";
import { AomiSheet, SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { Fold } from "@/ui/aomi/fold";
import { listGroupClass } from "@/ui/aomi/list-group";
import { Notice } from "@/ui/aomi/notice";
import { WaitingButton } from "@/wallet/picker/sheet-parts";
import { useAomiWalletKit } from "@/wallet/context";
import { signOutAndDisconnect } from "@/wallet/account/sign-out";
import { ChainStack, RuleTokenMark } from "./rule-marks";
import { changeRows, changeTitle, type ChangeRowView } from "./rules-model";
import { rulesErrorCode, rulesFailure, timeUntil } from "./rules-format";

/** The client a rule change is read and decided with. */
export type RulesClient = { account: Pick<AccountTransport, "rules"> };

/** Approve a change the owner just made; one that can't be is not left waiting. */
export const approveOwnChange = (
  { account: { rules } }: RulesClient,
  { id }: AomiRuleChange,
) =>
  rules.approveChange(id).catch(async (caught: unknown) => {
    await rules.declineChange(id).catch(() => undefined);
    throw caught;
  });

/**
 * One waiting rule change: each rule before and after, Decline and Approve.
 * In chat it is laid out like a transaction to sign, with its steps, the
 * wallet and the exact lines; `/rules/:id` shows the change alone.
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

  const stale = rulesErrorCode(failure) === "login_stale";
  const catalog = useDisplayQuery(ruleCatalogQuery(client)).data ?? null;
  const [open, setOpen] = useState(false);
  const linesId = useId();
  const rows = changeRows(change, catalog);
  const title = changeTitle(change, catalog);
  const loosens = change.lines.some((line) => line.loosens);
  const chains = [...new Set(rows.flatMap((row) => row.rule?.chains ?? []))];
  const label: [string, string] =
    busy === "approve"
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
              { name: "Proposed", index: 0 },
              { name: "Approve", index: 1 },
              { name: "Active", index: 2 },
            ]}
            at={1}
            moving
          />
        </div>
      ) : (
        <div className="flex items-baseline gap-3">
          {heading}
          {expiry}
        </div>
      )}
      <ChangeRows rows={rows} catalog={catalog} />
      {inChat ? (
        <div className="type-meta flex min-w-0 flex-col">
          <p className="flex h-7 min-w-0 items-center gap-3 whitespace-nowrap">
            <span className={factIcon}>
              <BrandMark brand={AGENT_WALLET} size={16} box={16} />
            </span>
            <span
              className="text-aomi-fg min-w-0 flex-1 truncate font-medium"
              title={change.wallet_name}
            >
              {change.wallet_name}
            </span>
            {expiry}
          </p>
          <CheckLine
            checks={{
              parts: [
                ["Rule checked", "Checked"],
                loosens
                  ? ["Gives the agent more", "More access"]
                  : ["Gives the agent no more", "No more access"],
              ],
              tone: loosens ? "warning" : "success",
              layers: 3,
            }}
            open={open}
            onToggle={() => setOpen(!open)}
            controls={linesId}
          />
          <Fold open={open} keep>
            <ul
              id={linesId}
              className="text-aomi-muted flex flex-col gap-1 pt-1 pl-9"
            >
              {change.lines.map((line, index) => (
                <li key={index} className="break-words">
                  {line.text}
                </li>
              ))}
            </ul>
          </Fold>
        </div>
      ) : null}
      {failure && !stale ? (
        <Notice>{rulesFailure(failure, "Couldn’t do that. Try again.")}</Notice>
      ) : null}
      {stale ? (
        <Notice
          tone="warning"
          action={
            <AomiButton
              variant="primary"
              size="sm"
              onClick={() =>
                void signOutAndDisconnect(kit).catch(() => undefined)
              }
            >
              Sign in again
            </AomiButton>
          }
        >
          For a rule change, sign in again.
        </Notice>
      ) : null}
      <footer
        className={cn(
          "grid grid-cols-[auto_minmax(0,1fr)] gap-2",
          inChat
            ? "border-aomi-border border-t pt-3"
            : "@md/review:ml-auto @md/review:w-80",
        )}
      >
        <AomiButton
          variant="danger-outline"
          size="lg"
          className="h-9 min-w-0"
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
          size="lg"
          className="h-9 min-w-0"
          aria-label={label[0]}
          title={label[0]}
          disabled={busy !== null || !left}
          onClick={() =>
            void run("approve", () =>
              client.account.rules.approveChange(change.id),
            )
          }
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
    <section aria-label="Rule changes" className="flex min-w-0 flex-col">
      {rows.map(({ rule, title, line, value, loosens }, index) => (
        <ChangeRow
          key={index}
          testId="rule-change-row"
          mark={
            <span className={cn(factIcon, "text-aomi-fg")}>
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
  Exclude<AomiRuleChange["state"], "awaiting_owner">,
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
        size="lg"
        className="w-full"
        onClick={() => {
          setState({ step: "loading" });
          setReload((count) => count + 1);
        }}
      >
        Try again
      </AomiButton>
    );
  } else if (state.change.state === "awaiting_owner") {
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
        className={cn(sheetBody, "items-center")}
      >
        {body}
      </section>
    </AomiSheet>
  );
}
