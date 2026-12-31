"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  shortAddress,
  type AccountTransport,
  type AomiRuleCatalog,
  type AomiRuleChange,
  type AomiRuleChangeLine,
  type AomiRules,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { BrandMark } from "@/account/account-management/controls";
import { AGENT_WALLET } from "@/account/account-management/wallet-model";
import { agentWalletsQuery, ruleCatalogQuery } from "@/account/account-queries";
import { SlidersHorizontalIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import { timeUntil } from "@/lib/format";
import { factIcon } from "@/sidebar/activity/check-line";
import { PhaseBar } from "@/sidebar/activity/phase-bar";
import { ToSignWell } from "@/sidebar/activity/transactions";
import { SheetHeader, sheetBody } from "@/ui/aomi/aomi-sheet";
import { AomiButton } from "@/ui/aomi/button";
import { Notice } from "@/ui/aomi/notice";
import { QuoteExpiry } from "@/ui/aomi/quote-expiry";
import { SheetStack } from "@/ui/aomi/sheet-stack";
import { WaitingButton } from "@/wallet/picker/sheet-parts";
import { ChangeMark, ChangeValue } from "./rule-marks";
import { rulesErrorCode, rulesFailure } from "./rules-format";

/** The client a rule change is read and answered with. */
export type RulesClient = { account: AccountTransport };

const PHASES = [
  { name: "Review", index: 0 },
  { name: "Save", index: 1 },
  { name: "Active", index: 2 },
];
const BAR: Record<
  AomiRuleChange["state"],
  { at: number; moving?: boolean; wrong?: boolean; over?: boolean }
> = {
  waiting: { at: 1, moving: true },
  applied: { at: 2 },
  declined: { at: 1, wrong: true },
  expired: { at: 1, over: true },
  replaced: { at: 1, over: true },
};

/** What each line changes. One alone is named by the well above it. */
const ChangeLines = ({
  lines,
  catalog,
}: {
  lines: readonly AomiRuleChangeLine[];
  catalog: AomiRuleCatalog | null;
}) => (
  <ul aria-label="Rule changes" className="m-0 flex list-none flex-col p-0">
    {lines.map((line, index) => {
      const value = <ChangeValue line={line} />;
      return (
        <li
          key={index}
          data-testid="rule-change-row"
          className="flex min-h-11 items-center gap-3 py-1.5"
        >
          <span className={factIcon}>
            <ChangeMark mark={line.mark} catalog={catalog} className="size-5" />
          </span>
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            <span className="type-control block font-medium">
              {lines.length === 1 ? value : line.title}
            </span>
            <span className="type-meta text-aomi-muted block">
              {line.place}
              {lines.length === 1 ? null : <> · {value}</>}
            </span>
          </span>
        </li>
      );
    })}
  </ul>
);

/** What a change does and for which wallet, on the same well a trade has. */
function ChangeBody({
  change,
  client,
}: {
  change: AomiRuleChange;
  client: RulesClient;
}) {
  const wallets = useDisplayQuery(agentWalletsQuery(client)).data?.wallets;
  const address = wallets?.find(({ id }) => id === change.wallet.id)
    ?.addresses[0]?.address;
  const catalog = useDisplayQuery(ruleCatalogQuery(client)).data ?? null;
  const [only] = change.lines;
  const title =
    only && change.lines.length === 1
      ? only.title
      : `${change.lines.length} rule changes`;
  return (
    <>
      <ToSignWell>
        <div className="flex h-20 flex-col justify-center overflow-hidden px-3 py-3">
          <div className="flex h-5 items-center gap-2.5">
            <SlidersHorizontalIcon
              aria-hidden
              className="text-aomi-muted size-4 shrink-0"
            />
            <h4 className="type-control min-w-0 flex-1 truncate font-medium">
              {title}
            </h4>
          </div>
          <PhaseBar
            label={title}
            phases={PHASES}
            // A state this version doesn't know is over.
            {...(BAR[change.state] ?? BAR.replaced)}
          />
        </div>
      </ToSignWell>
      <div className="mt-3 flex min-w-0 flex-col gap-2">
        <ChangeLines lines={change.lines} catalog={catalog} />
        {change.note ? (
          <p className="type-meta [overflow-wrap:anywhere]">{change.note}</p>
        ) : null}
        <p className="type-meta flex h-7 min-w-0 items-center gap-3 whitespace-nowrap">
          <span className={factIcon}>
            <BrandMark brand={AGENT_WALLET} size={16} box={16} />
          </span>
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="truncate font-medium">{change.wallet.name}</span>
            {address ? (
              <span className="type-figure text-aomi-muted">
                {shortAddress(address)}
              </span>
            ) : null}
          </span>
        </p>
      </div>
    </>
  );
}

/** A rule change the agent asked for: Reject it, or Save it. */
export function RuleChangeCard({
  change,
  client,
  onDecided,
  onStale,
  className,
}: {
  change: AomiRuleChange;
  client: RulesClient;
  /** The owner answered; `rules` is the wallet after it. */
  onDecided: (rules: AomiRules, outcome: "approved" | "declined") => void;
  /** The change is no longer open, or the rules moved: read them again. */
  onStale: () => void;
  className?: string;
}) {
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
  // Read the change again the moment it expires.
  const expiresAt = change.expires_at;
  useEffect(() => {
    const remaining = (expiresAt ?? 0) * 1000 - Date.now();
    if (remaining <= 0) return;
    const end = setTimeout(
      () => {
        tick((count) => count + 1);
        onStale();
      },
      Math.min(remaining + 500, 2 ** 31 - 1),
    );
    return () => clearTimeout(end);
    // onStale is the caller's reload; a new identity must not restart the timer.
  }, [expiresAt]);
  const over = expiresAt !== null && !timeUntil(expiresAt);

  const answer = async (step: "approve" | "decline") => {
    if (busy) return;
    setBusy(step);
    setFailure(null);
    try {
      const { rules } = await client.account.rules.answerChange(
        change.id,
        step,
      );
      onDecided(rules, step === "approve" ? "approved" : "declined");
    } catch (caught) {
      if (!mounted.current) return;
      setFailure(caught);
      const code = rulesErrorCode(caught);
      if (
        code === "rule_change_not_open" ||
        code === "rule_change_expired" ||
        code === "rules_changed"
      )
        onStale();
    } finally {
      if (mounted.current) setBusy(null);
    }
  };

  return (
    <section
      aria-label={`Rule change for ${change.wallet.name}`}
      data-rule-change={change.id}
      className={cn("text-aomi-fg @container/review min-w-0", className)}
    >
      <ChangeBody change={change} client={client} />
      {failure ? (
        <Notice className="mt-2">
          {rulesFailure(failure, "Couldn’t do that. Try again.")}
        </Notice>
      ) : null}
      <footer className="border-aomi-border mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-2 border-t pt-3">
        <AomiButton
          variant="danger-outline"
          size="lg"
          className="h-9 min-w-0"
          busy={busy === "decline"}
          disabled={busy !== null || over}
          onClick={() => void answer("decline")}
        >
          Reject
        </AomiButton>
        <AomiButton
          variant="primary"
          size="lg"
          className="h-9 min-w-0"
          busy={busy === "approve"}
          disabled={busy !== null || over}
          onClick={() => void answer("approve")}
        >
          Save
        </AomiButton>
      </footer>
      {expiresAt === null ? null : <QuoteExpiry expiresAt={expiresAt} />}
    </section>
  );
}

const DECIDED: Record<Exclude<AomiRuleChange["state"], "waiting">, string> = {
  applied: "Saved",
  declined: "Rejected",
  expired: "Expired",
  replaced: "Replaced by a newer change",
};
/** How a change ended; nothing while it waits. */
export const changeOutcome = (state: AomiRuleChange["state"]) =>
  state === "waiting" ? undefined : (DECIDED[state] ?? state);

export type RuleChangePanelProps = {
  /** The owner's session client; other credentials can read but not decide. */
  client: RulesClient;
  /** The change id from the page URL. */
  changeId: string;
  onClose: () => void;
  /** Over a page of its own, or as a popup over the one it opened from. */
  backdrop?: boolean;
  /** The owner answered here. */
  onDecided?: (rules: AomiRules) => void;
};

type PanelState =
  | { step: "loading" }
  | { step: "ready"; change: AomiRuleChange }
  | { step: "failed"; title: string; retry: boolean };

/** One rule change: its card while it waits, else how it ended. */
export function RuleChangePanel({
  client,
  changeId,
  onClose,
  backdrop = false,
  onDecided,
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
        const gone = rulesErrorCode(error) === "rule_change_not_found";
        setState({
          step: "failed",
          title: gone
            ? "This change doesn’t exist"
            : "This change couldn’t be loaded",
          retry: !gone,
        });
      },
    );
    return () => {
      stale = true;
    };
  }, [client, changeId, reload]);

  let title = "Rule change";
  let description: string | undefined;
  let body: ReactNode = null;
  if (state.step === "loading") {
    body = <WaitingButton>Loading…</WaitingButton>;
  } else if (state.step === "failed") {
    title = state.title;
    body = (
      <AomiButton
        size="lg"
        className="w-full"
        onClick={() => {
          if (!state.retry) return onClose();
          setState({ step: "loading" });
          setReload((count) => count + 1);
        }}
      >
        {state.retry ? "Try again" : "Close"}
      </AomiButton>
    );
  } else {
    const { change } = state;
    title = changeOutcome(change.state) ?? title;
    description = `${change.by.name} · ${change.wallet.name}`;
    body =
      change.state === "waiting" ? (
        <RuleChangeCard
          change={change}
          client={client}
          className="w-full"
          onDecided={(rules, outcome) => {
            onDecided?.(rules);
            // An answer that lands after the page moved to another change is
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
            );
          }}
          onStale={() => setReload((count) => count + 1)}
        />
      ) : (
        <div className="w-full min-w-0">
          <ChangeBody change={change} client={client} />
        </div>
      );
  }

  return (
    <SheetStack
      depth={state.step === "ready" && state.change.state !== "waiting" ? 1 : 0}
      backdrop={backdrop}
      onClose={backdrop ? onClose : undefined}
    >
      <SheetHeader title={title} description={description} onClose={onClose} />
      <section
        aria-label="Rule change"
        data-rule-change-panel={
          state.step === "ready" ? state.change.state : state.step
        }
        className={cn(sheetBody, "items-center")}
      >
        {body}
      </section>
    </SheetStack>
  );
}
