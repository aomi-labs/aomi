import { sameAccount } from "@/account/account-management/wallet-model";
import type { AomiCommitRules } from "@aomi-labs/client";
import type { ApprovalChange, BalanceChange } from "./presentation";

/** Reasons about known apps and limits. Any other can be about who gets the
 * money, and then every step shows. */
const PLAIN_REASONS = new Set([
  "limit",
  "chain_limit",
  "app_asks",
  "app_elsewhere",
  "app_not_listed",
  "not_on_chain",
  "shape",
]);

const ZERO = /^0x0{40}$/i;
const key = (...parts: readonly unknown[]) =>
  JSON.stringify(
    parts.map((part) =>
      typeof part === "string" && part.startsWith("0x")
        ? part.toLowerCase()
        : (part ?? null),
    ),
  );
const assetKey = (change: BalanceChange) =>
  key(
    change.account,
    change.asset,
    change.tokenId,
    change.chainId,
    change.cluster,
    change.debt ?? false,
    change.decimals,
    change.uiMultiplier,
  );

/** Whether the other side of `out` gave something for it: the token that
 * stands for it, another token, or all of it. A little of the same is not. */
function isTrade(out: BalanceChange, changes: readonly BalanceChange[]) {
  const to = out.counterparty;
  if (!to) return false;
  if (ZERO.test(to)) return true;
  if (
    changes.some(
      ({ asset, direction }) => direction === "in" && sameAccount(asset, to),
    )
  )
    return true;
  const from = changes.filter(
    ({ counterparty }) => counterparty && sameAccount(counterparty, to),
  );
  const same = from.filter((change) => assetKey(change) === assetKey(out));
  const sum = (direction: "in" | "out") =>
    same.reduce(
      (total, change) =>
        change.direction === direction ? total + BigInt(change.amount) : total,
      BigInt(0),
    );
  return (
    from.some(
      (change) =>
        change.direction === "in" && assetKey(change) !== assetKey(out),
    ) || sum("in") >= sum("out")
  );
}

/** Each permission as it stands at the end, without one that is gone again. */
function lastApprovals(approvals: readonly ApprovalChange[]) {
  const last = new Map<string, { given: boolean; approval: ApprovalChange }>();
  for (const approval of approvals) {
    const id = key(
      approval.account,
      approval.asset,
      approval.spender,
      approval.kind,
      approval.tokenId,
      approval.chainId,
      approval.cluster,
    );
    last.set(id, {
      given:
        (last.get(id)?.given ?? false) ||
        !(approval.amount === "0" || approval.approved === false),
      approval,
    });
  }
  return [...last.values()].flatMap(({ given, approval }) =>
    given && (approval.amount === "0" || approval.approved === false)
      ? []
      : approval,
  );
}

export type NetImpact = {
  changes: BalanceChange[];
  approvals: ApprovalChange[];
  /** What goes to somebody who gives nothing for it, under its address. */
  payees: ReadonlyMap<BalanceChange, string>;
};

/**
 * What a trade with a loan that is paid back at once comes to, per token and
 * position. Nothing when a step can't be read or the rules don't know every
 * part of it: then the steps themselves have to show.
 */
export function netImpact(
  rules: AomiCommitRules | undefined,
  changes: readonly BalanceChange[],
  approvals: readonly ApprovalChange[],
): NetImpact | undefined {
  if (
    !rules?.loans?.length ||
    rules.coverage !== "full" ||
    !rules.reasons.every(({ kind }) => PLAIN_REASONS.has(kind)) ||
    !changes.every(
      ({ amount, direction }) => /^\d+$/.test(amount ?? "") && direction,
    )
  )
    return undefined;
  const sums = new Map<string, { first: BalanceChange; total: bigint }>();
  const payees = new Map<BalanceChange, string>();
  for (const change of changes) {
    if (
      change.direction === "out" &&
      !change.debt &&
      !isTrade(change, changes)
    ) {
      payees.set(change, change.counterparty ?? "");
      continue;
    }
    const id = assetKey(change);
    const sum = sums.get(id) ?? { first: change, total: BigInt(0) };
    const amount = BigInt(change.amount);
    sum.total += change.direction === "in" ? amount : -amount;
    sums.set(id, sum);
  }
  const net = [...sums.values()].flatMap(({ first, total }): BalanceChange[] =>
    total
      ? [
          {
            ...first,
            amount: String(total < 0 ? -total : total),
            direction: total < 0 ? "out" : "in",
          },
        ]
      : [],
  );
  return {
    // What it costs, then what it brings, then what is owed.
    changes: [
      ...payees.keys(),
      ...net.filter(({ direction, debt }) => !debt && direction === "out"),
      ...net.filter(({ direction, debt }) => !debt && direction === "in"),
      ...net.filter(({ debt }) => debt),
    ],
    approvals: lastApprovals(approvals),
    payees,
  };
}
