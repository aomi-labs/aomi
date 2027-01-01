import type { ReactNode } from "react";
import {
  addAmounts,
  type AomiCommitRules,
  type AomiRuleCatalog,
  type AomiRuleAccessCheck,
  type AomiRuleCheck,
} from "@aomi-labs/client";
import { useDisplayQuery } from "@aomi-labs/react";
import { ruleCatalogQuery } from "@/account/account-queries";
import { Shield } from "@/account/protection/protection-marks";
import {
  ChainMark,
  PlaceMark,
  RuleTokenMark,
} from "@/account/rules/rule-marks";
import { useShellAomi } from "@/account/transport";
import { WarningCircleIcon } from "@/icons/ui-icons";
import { cn } from "@/lib/cn";
import type { CheckPart } from "./check-line";

/** How the wallet's rules judged the request, in the server's words. */
export const rulesPart = (
  { verdict, title }: AomiCommitRules,
  within: CheckPart["tone"],
): CheckPart => ({ full: title, tone: verdict === "go" ? within : "warning" });

/** The one Aomi limit that, raised, lets a request like this go by itself. */
export const raiseOf = (rules: AomiCommitRules | undefined) =>
  rules?.verdict === "ask"
    ? rules.reasons.find(({ raise }) => raise)?.raise
    : undefined;

/** Whether a limit's row is what the reason is about. A chain's own count has
 * the limit's id too, and its reason names only the chain. */
const isAbout = (
  { kind, limit, chain }: AomiCommitRules["reasons"][number],
  check: AomiRuleCheck,
) =>
  check.chain
    ? kind === "chain_limit" && chain === check.chain
    : check.limit === limit;

/** A reason neither the line nor an over-limit row says already. */
const unsaid = ({ title, reasons, checks }: AomiCommitRules) =>
  reasons.filter(
    (reason) =>
      reason.text !== title &&
      !checks.some((check) => check.over && isAbout(reason, check)),
  );

/** Whether `RulesDetail` has anything to show. */
export const hasRulesDetail = (rules: AomiCommitRules) =>
  rules.access.length > 0 ||
  rules.checks.length > 0 ||
  unsaid(rules).length > 0;

/** Every reason to ask, then each app it uses and each limit it counts toward,
 * the chain's own count too, hung on one thin line under the checks icon. */
export function RulesDetail({ rules }: { rules: AomiCommitRules }) {
  const { reasons, access, checks } = rules;
  // Only it knows a token's logo.
  const catalog = useDisplayQuery(ruleCatalogQuery(useShellAomi())).data;
  const over = checks.filter((check) => check.over);
  const within = checks.filter((check) => !check.over);
  if (!hasRulesDetail(rules)) return null;
  return (
    <ul
      aria-label="Rules"
      data-rules-reasons={reasons.length}
      className="border-aomi-border m-0 ml-3 list-none border-l p-0 pl-[23px]"
    >
      {unsaid(rules).map((reason) => (
        <Line
          key={reason.kind + reason.text}
          mark={
            <WarningCircleIcon
              aria-hidden
              className="text-aomi-warning-ink size-4 shrink-0"
            />
          }
        >
          <span className="text-aomi-warning-ink min-w-0 py-1 [overflow-wrap:anywhere]">
            {reason.text}
          </span>
        </Line>
      ))}
      {access.map((entry) => (
        <AccessRow key={entry.app} entry={entry} />
      ))}
      {[...over, ...within].map((check) => (
        <CheckRow
          // A chain counts the same limit once more by itself.
          key={`${check.limit}:${check.chain ?? check.name}`}
          check={check}
          catalog={catalog ?? null}
          reason={reasons.find((one) => isAbout(one, check))?.text}
        />
      ))}
    </ul>
  );
}

const Line = ({
  mark,
  title,
  children,
}: {
  mark: ReactNode;
  title?: string;
  children: ReactNode;
}) => (
  <li title={title} className="flex min-h-7 items-center gap-2">
    {mark}
    {children}
  </li>
);

function AccessRow({ entry }: { entry: AomiRuleAccessCheck }) {
  return (
    <Line
      mark={
        <PlaceMark
          place={{ kind: "app", who: entry.app }}
          className="text-aomi-fg size-4"
        />
      }
    >
      <span className="text-aomi-fg min-w-0 truncate">{entry.name}</span>
      {entry.on_chain ? <Shield is="on" /> : null}
      <span
        className={cn(
          "ml-auto shrink-0",
          entry.allowed ? "text-aomi-muted" : "text-aomi-warning-ink",
        )}
      >
        {entry.allowed ? "Allowed" : "Not allowed"}
      </span>
    </Line>
  );
}

function CheckRow({
  check,
  catalog,
  reason,
}: {
  check: AomiRuleCheck;
  catalog: AomiRuleCatalog | null;
  reason?: string;
}) {
  const after = addAmounts(check.used, check.asked);
  const share = Math.min(1, Number(after) / Number(check.amount) || 0);
  return (
    <Line
      title={reason}
      mark={
        check.chain ? (
          <ChainMark chain={check.chain} className="size-4" />
        ) : (
          <RuleTokenMark
            token={check.token}
            symbol={check.symbol}
            catalog={catalog}
            className="text-aomi-fg size-4"
          />
        )
      }
    >
      <span className="text-aomi-fg min-w-0 truncate">{check.name}</span>
      {check.on_chain ? <Shield is="on" /> : null}
      <span className="ml-auto flex shrink-0 items-center gap-2">
        <span className="text-aomi-muted whitespace-nowrap tabular-nums">
          <span
            className={check.over ? "text-aomi-warning-ink" : "text-aomi-fg"}
          >
            {after}
          </span>{" "}
          / {check.amount} {check.symbol}
        </span>
        <Ring share={share} over={check.over} />
      </span>
    </Line>
  );
}

const ROUND = 2 * Math.PI * 6;
/** How full a limit is with this request; amber over it. */
const Ring = ({ share, over }: { share: number; over: boolean }) => (
  <svg
    aria-hidden
    viewBox="0 0 16 16"
    className="size-3.5 shrink-0 -rotate-90"
    fill="none"
    strokeWidth="2.5"
  >
    <circle cx="8" cy="8" r="6" className="stroke-aomi-border" />
    <circle
      cx="8"
      cy="8"
      r="6"
      strokeDasharray={`${share * ROUND} ${ROUND}`}
      className={cn(over ? "stroke-aomi-warning" : "stroke-aomi-accent")}
    />
  </svg>
);
