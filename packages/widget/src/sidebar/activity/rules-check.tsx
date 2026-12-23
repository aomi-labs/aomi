"use client";

import { cn } from "@/lib/cn";
import {
  allowLabel,
  type AomiCommitRules,
  type AomiRuleLimitUse,
} from "@aomi-labs/client";
import { ShieldCheckIcon, ShieldWarningIcon } from "@/icons/ui-icons";

/** `used + adds` against `limit`, 0 and up (over 1 is over the limit). */
function share(line: AomiRuleLimitUse) {
  const limit = Number(line.limit);
  return limit ? (Number(line.used) + Number(line.adds)) / limit : 0;
}

/** Adds two decimal strings without float noise for the usual token decimals. */
function sum(a: string, b: string) {
  const places = Math.max(
    a.split(".")[1]?.length ?? 0,
    b.split(".")[1]?.length ?? 0,
  );
  const total = (Number(a) + Number(b)).toFixed(places);
  return places ? total.replace(/\.?0+$/, "") : total;
}

/**
 * How the wallet's rules judged the request: "Checks passed · Within rules",
 * or the first ask's title and detail, then one line per limit it counts
 * against with what it would use. An ask's `allow` becomes the button that
 * saves the rule it names.
 */
export function RulesCheck({
  rules,
  onAllow,
  allowing = false,
}: {
  rules: AomiCommitRules;
  /** Saves the ask's `allow`, then approves; absent where nobody may change rules. */
  onAllow?: (index: number) => void;
  allowing?: boolean;
}) {
  const ask = rules.asks[0];
  const Icon = ask ? ShieldWarningIcon : ShieldCheckIcon;
  const allow =
    ask && onAllow ? allowLabel(ask, rules.limits[0]?.symbol) : null;
  return (
    <section aria-label="Rules" data-rules-asks={rules.asks.length}>
      <p
        className={cn(
          "type-meta flex items-center gap-1.5 font-medium",
          ask ? "text-aomi-warning" : "text-aomi-muted",
        )}
      >
        <Icon className="size-3.5 shrink-0" />
        {ask ? ask.title : "Checks passed · Within rules"}
      </p>
      {ask?.detail ? (
        <p className="type-meta text-aomi-muted mt-0.5">{ask.detail}</p>
      ) : null}
      {rules.limits.length ? (
        <ul className="mt-2 flex flex-col gap-1.5">
          {rules.limits.map((line) => {
            const use = share(line);
            return (
              <li key={line.rule} className="type-meta flex flex-col gap-1">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate">{line.label}</span>
                  <span className="text-aomi-muted shrink-0 tabular-nums">
                    {sum(line.used, line.adds)} / {line.limit}
                  </span>
                </span>
                <span className="bg-aomi-surface-2 h-1 overflow-hidden rounded-full">
                  <span
                    className={cn(
                      "block h-full",
                      use > 1
                        ? "bg-aomi-danger"
                        : use >= 0.8
                          ? "bg-aomi-warning"
                          : "bg-aomi-accent-strong",
                    )}
                    style={{ width: `${Math.min(use, 1) * 100}%` }}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {allow ? (
        <button
          type="button"
          disabled={allowing}
          onClick={() => onAllow!(0)}
          className="type-meta text-aomi-fg mt-2 font-medium underline-offset-2 hover:underline disabled:opacity-50"
        >
          {allowing ? "Saving…" : allow}
        </button>
      ) : null}
    </section>
  );
}
