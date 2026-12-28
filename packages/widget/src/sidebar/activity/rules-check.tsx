import { cn } from "@/lib/cn";
import {
  askName,
  limitName,
  perWords,
  type AomiCommitRules,
  type AomiRuleAsk,
  type AomiRuleLimitUse,
} from "@aomi-labs/client";
import { GaugeIcon, WarningCircleIcon } from "@/icons/ui-icons";
import { FactRow, type CheckPart } from "./check-line";

/** How the wallet's rules judged the request, for the check line. */
export function rulesPart(
  rules: AomiCommitRules,
  within: CheckPart["tone"],
): CheckPart {
  const [ask] = rules.asks;
  if (!ask) return { full: "Within your rules", tone: within };
  const over = ask.reason === "over_rule";
  return {
    full: askName(rules, ask),
    short: over ? "Over your limit" : undefined,
    tone: "warning",
  };
}

/** The request goes over a limit: the one thing the line opens for by itself. */
export const overLimit = (rules: AomiCommitRules | undefined) =>
  rules?.asks.some(({ reason }) => reason === "over_rule") ?? false;

/** Adds decimal strings without float noise for the usual token decimals. */
function sum(a: string, b: string) {
  const places = Math.max(
    a.split(".")[1]?.length ?? 0,
    b.split(".")[1]?.length ?? 0,
  );
  const total = (Number(a) + Number(b)).toFixed(places);
  return places ? total.replace(/\.?0+$/, "") : total;
}

/** What the rules ask, and the limit it breaks; within the rules, each limit
 * it counts against. */
export function RulesDetail({ rules }: { rules: AomiCommitRules }) {
  const { asks, limits } = rules;
  const limitOf = (ask: AomiRuleAsk) =>
    ask.reason === "over_rule"
      ? limits.find(({ rule }) => rule === ask.allow?.id)
      : undefined;
  return (
    <section aria-label="Rules" data-rules-asks={asks.length}>
      {asks.map((ask) => {
        const line = limitOf(ask);
        return line ? (
          <OverLimit key={line.rule} line={line} ask={ask} />
        ) : (
          <FactRow
            key={ask.title + ask.detail}
            icon={WarningCircleIcon}
            tone="warning"
            label={ask.title}
          >
            {ask.detail ? (
              <p className="text-aomi-muted">{ask.detail}</p>
            ) : null}
          </FactRow>
        );
      })}
      {asks.length
        ? null
        : limits.map((line) => (
            <FactRow
              key={line.rule}
              icon={GaugeIcon}
              label={limitName(line).name}
              title={line.label}
              value={`${sum(line.used, line.adds)} of ${line.limit} ${line.symbol}`}
            />
          ))}
    </section>
  );
}

/** The limit a request goes over: what is used with it, the bar up to and past
 * the limit, and what raising it would set. */
function OverLimit({
  line,
  ask,
}: {
  line: AomiRuleLimitUse;
  ask: AomiRuleAsk;
}) {
  const after = sum(line.used, line.adds);
  // Shares of the whole bar, never raw amounts: sizes that add up to less
  // than 1 would leave it unfilled.
  const within = Math.min(100, (Number(line.limit) / Number(after)) * 100);
  const raised = ask.allow?.limit;
  return (
    <FactRow
      icon={GaugeIcon}
      tone="warning"
      label={limitName(line).name}
      title={line.label}
      value={`${after} of ${line.limit} ${line.symbol}`}
      valueTone="warning"
    >
      <div aria-hidden="true" className="flex gap-[3px] py-1.5">
        {[
          { share: within, className: "bg-aomi-accent" },
          { share: 100 - within, className: "bg-aomi-warning" },
        ].map(({ share, className }) =>
          share > 0 ? (
            <span
              key={className}
              className={cn("h-2 min-w-1 rounded-full", className)}
              style={{ flex: `${share} 1 0%` }}
            />
          ) : null,
        )}
      </div>
      {raised ? (
        <p className="text-aomi-muted">
          Raising sets it to {raised.amount} {line.symbol}{" "}
          {perWords(raised.per)}.
        </p>
      ) : null}
    </FactRow>
  );
}
