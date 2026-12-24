import { cn } from "@/lib/cn";
import type {
  AomiCommitRules,
  AomiRuleLimitUse,
  AomiRulePer,
} from "@aomi-labs/client";
import { ShieldCheckIcon, ShieldWarningIcon } from "@/icons/ui-icons";
import type { CheckPart } from "./check-line";

/** How the wallet's rules judged the request: `Checks passed · Within rules`,
 * or what they ask first (`Above your rule · 70 USDC over`). */
export function rulesParts({ asks: [ask] }: AomiCommitRules): CheckPart[] {
  if (!ask)
    return [
      {
        label: "Checks passed",
        short: "Passed",
        tone: "success",
        Icon: ShieldCheckIcon,
      },
      { label: "Within rules" },
    ];
  const [title = ask.title, ...rest] = ask.title.split(" · ");
  return [
    { label: title, tone: "warning", Icon: ShieldWarningIcon },
    ...rest.map((label) => ({ label })),
  ];
}

/** Adds decimal strings without float noise for the usual token decimals. */
function sum(a: string, b: string) {
  const places = Math.max(
    a.split(".")[1]?.length ?? 0,
    b.split(".")[1]?.length ?? 0,
  );
  const total = (Number(a) + Number(b)).toFixed(places);
  return places ? total.replace(/\.?0+$/, "") : total;
}

/** Why the rules ask, and each limit the request counts against. */
export function RulesDetail({ rules }: { rules: AomiCommitRules }) {
  const [first, ...others] = rules.asks;
  // The bar below already says how far over a limit the request is.
  const why =
    first?.reason === "over_rule" && rules.limits.length ? null : first;
  return (
    <section
      aria-label="Rules"
      data-rules-asks={rules.asks.length}
      className="flex flex-col gap-1.5"
    >
      {why?.detail ? <p>{why.detail}</p> : null}
      {others.map((ask) => (
        <p key={ask.title + ask.detail}>
          <span className="text-aomi-warning">{ask.title}</span>
          {ask.detail ? ` · ${ask.detail}` : null}
        </p>
      ))}
      {rules.limits.map((line) => (
        <LimitBar
          key={line.rule}
          line={line}
          per={
            rules.asks.find(({ allow }) => allow?.id === line.rule)?.allow
              ?.limit?.per
          }
        />
      ))}
    </section>
  );
}

/** One limit: what it used, what this request adds, and what is left or over. */
function LimitBar({
  line,
  per,
}: {
  line: AomiRuleLimitUse;
  per?: AomiRulePer;
}) {
  const since = per === "day" ? " today" : per === "week" ? " this week" : "";
  const [limit, used, adds] = [line.limit, line.used, line.adds].map(Number);
  const after = used! + adds!;
  const over = Math.max(0, after - limit!);
  const parts = [
    { size: Math.min(used!, limit!), className: "bg-aomi-accent" },
    {
      size: Math.max(0, Math.min(after, limit!) - used!),
      className: "bg-aomi-accent opacity-50",
    },
    over
      ? { size: over, className: "bg-aomi-warning" }
      : { size: limit! - after, className: "bg-aomi-border" },
  ];
  return (
    <div className="flex flex-col gap-1.5">
      <p className="flex items-center justify-between gap-3">
        <span className="min-w-0 truncate" title={line.label}>
          {line.label}
        </span>
        <span
          className={cn("shrink-0 tabular-nums", over && "text-aomi-warning")}
        >
          {sum(line.used, line.adds)} / {line.limit}
        </span>
      </p>
      <div aria-hidden="true" className="flex gap-[3px]">
        {parts.map(({ size, className }, index) =>
          size > 0 ? (
            <span
              key={index}
              className={cn("h-2 min-w-1 rounded-full", className)}
              style={{ flex: `${size} 1 0%` }}
            />
          ) : null,
        )}
      </div>
      {over ? (
        <p className="flex justify-between gap-3 tabular-nums">
          <span>
            {line.used} {line.symbol} used{since}
          </span>
          <span>
            {sum(line.limit, `-${line.used}`).replace(/^-.*/, "0")}{" "}
            {line.symbol} fits now
          </span>
        </p>
      ) : null}
    </div>
  );
}
