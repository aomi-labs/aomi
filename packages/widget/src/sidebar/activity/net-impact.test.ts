import { expect, it } from "vitest";
import type { AomiCommitRules } from "@aomi-labs/client";
import { netImpact } from "./net-impact";
import type { ApprovalChange, BalanceChange } from "./presentation";

const [LENDER, POOL, ATOKEN, DEBT, USDC, BTC, STRANGER] = [
  1, 2, 3, 4, 5, 6, 7,
].map((n) => `0x${String(n).repeat(40)}`) as [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
];
const NOBODY = `0x${"0".repeat(40)}`;
const rules = (extra: object = {}) =>
  ({
    coverage: "full",
    reasons: [],
    loans: [{ text: "Borrowed for a moment" }],
    ...extra,
  }) as unknown as AomiCommitRules;
const move = (
  direction: "in" | "out",
  amount: number,
  asset: string,
  counterparty: string,
  debt?: true,
) =>
  ({
    direction,
    amount: String(amount),
    asset,
    counterparty,
    debt,
  }) as BalanceChange;
const LEVERAGE = [
  move("in", 450, USDC, LENDER),
  move("out", 450, USDC, POOL),
  move("in", 91, BTC, POOL),
  move("out", 190, BTC, ATOKEN),
  move("in", 190, ATOKEN, NOBODY),
  move("in", 450, DEBT, NOBODY, true),
  move("in", 450, USDC, ATOKEN),
  move("out", 450, USDC, LENDER),
];
const shown = (changes: BalanceChange[], with_ = rules()) =>
  netImpact(with_, changes, [])?.changes.map(({ direction, amount, asset }) => [
    direction,
    amount,
    asset,
  ]);

it("comes to what went in, what it became and what is owed", () => {
  expect(shown(LEVERAGE)).toEqual([
    ["out", "99", BTC],
    ["in", "190", ATOKEN],
    ["in", "450", DEBT],
  ]);
});

it.each([
  ["nothing comes back", []],
  ["a little of the same comes back", [move("in", 1, USDC, STRANGER)]],
])("keeps money to a stranger on its own line when %s", (_, back) => {
  const sent = move("out", 450, USDC, STRANGER);
  const net = netImpact(rules(), [...LEVERAGE, sent, ...back], [])!;
  expect(net.changes[0]).toBe(sent);
  expect([...net.payees.values()]).toEqual([STRANGER]);
});

it("shows every step unless the rules know all of it", () => {
  for (const kind of ["unknown_contract", "address", "critical", "new_one"])
    expect(shown(LEVERAGE, rules({ reasons: [{ kind }] }))).toBeUndefined();
  expect(shown(LEVERAGE, rules({ reasons: [{ kind: "limit" }] }))).toHaveLength(
    3,
  );
  expect(shown(LEVERAGE, rules({ coverage: "partial" }))).toBeUndefined();
  expect(shown(LEVERAGE, rules({ loans: undefined }))).toBeUndefined();
  expect(
    shown([...LEVERAGE, { ...LEVERAGE[0]!, amount: "1.5" }]),
  ).toBeUndefined();
});

it("leaves out a permission that is gone again, never one that stays", () => {
  const allow = (amount: string, spender: string) =>
    ({ amount, spender, asset: USDC, kind: "allowance" }) as ApprovalChange;
  expect(
    netImpact(rules(), LEVERAGE, [
      allow("450", POOL),
      allow("450", STRANGER),
      allow("0", POOL),
      allow("0", LENDER),
      allow("7", STRANGER),
    ])!.approvals,
  ).toEqual([allow("7", STRANGER), allow("0", LENDER)]);
});
