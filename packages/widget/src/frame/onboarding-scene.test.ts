import { expect, it } from "vitest";
import { sceneOf } from "./onboarding-scene";

const plan = `Aave pays the most today.

~~~plan
You put in | $372 | your USDC on Base
Aave APY now | 4.2% | variable
After a year | +$15.62 | before gas
~~~

{{offer_sign_in:Lend my $372}}`;

it("builds the picture only from figures the conversation has", () => {
  const said = ["Earn on my idle USDC"];
  const topic = sceneOf({ said, reply: "", held: () => undefined });
  expect(topic).toMatchObject({ token: "USDC", plan: false });
  expect(topic.level ?? topic.growth).toBeUndefined();

  const read = sceneOf({ said, reply: "", held: () => 371.6 });
  expect(read.level).toEqual({ value: 371.6, label: "Your USDC · $372" });
  expect(read.growth).toBeUndefined();

  expect(sceneOf({ said, reply: plan, held: () => 5000 })).toMatchObject({
    plan: true,
    level: { value: 372 },
    growth: { from: 372, apy: 4.2 },
  });
});

it("draws a price and the visitor's line for a market view", () => {
  expect(
    sceneOf({
      said: ["Bet SOL holds above $210 by Friday"],
      reply: "",
      held: () => undefined,
    }),
  ).toMatchObject({
    asset: "solana:mainnet-beta/native",
    level: { value: 210, label: "Your line · $210" },
  });
});

it("never draws a budget as a price line", () => {
  for (const ask of [
    "Bet $10 YES that the Fed cuts in January",
    "Long SOL with $50 margin, isolated at 2x",
  ])
    expect(
      sceneOf({ said: [ask], reply: "", held: () => undefined }).level,
    ).toBeUndefined();
});

it("splits a bet into the two endings its plan states", () => {
  const said = ["Preview up to $10 including fees on YES for Kalshi (Hold)."];
  const held = () => undefined;
  expect(sceneOf({ said, reply: "", held })).toMatchObject({ token: "YES" });
  expect(sceneOf({ said, reply: "", held }).outcome).toBeUndefined();
  for (const [win, lose] of [
    ["Net gain if YES", "Loss if NO"],
    ["Net gain", "Downside"],
  ])
    expect(
      sceneOf({
        said,
        reply: `The YES ask is 16¢.

~~~plan
Total cost | $10.00 | with fees
${win} | +$49.00 | $59 payout less cost
${lose} | -$10.00 | entire cost
~~~`,
        held,
      }),
    ).toMatchObject({ outcome: { win: 49, lose: 10, side: "YES" } });
});

it("marks a leveraged trade's entry, and liquidation only when stated", () => {
  const read = (reply: string, side = "long") =>
    sceneOf({
      said: [`Preview a ${side} SOL perpetual with $50 USDC margin at 2x`],
      reply,
      held: () => undefined,
    });
  expect(
    read(
      "The book showed a $57.548 bid and $57.549 ask. Estimated liquidation is near $29.51; it can change.",
    ),
  ).toMatchObject({
    asset: "solana:mainnet-beta/native",
    level: { value: 57.549, label: "Entry · $57.549" },
    liquidation: 29.51,
  });
  expect(
    read(`A $57.728 bid and $57.729 ask.

~~~plan
Isolated margin | $49.94 | plus fee
Liquidation | ~$29.60 | mark price
~~~`).liquidation,
  ).toBe(29.6);
  const vague = read(
    "The best ask was $57.642. Liquidation could consume the isolated $50 margin.",
  );
  expect(vague.level?.value).toBe(57.642);
  expect(vague.liquidation).toBeUndefined();
  expect(
    read("A $57 ask. Liquidation is near $29.51.", "short").liquidation,
  ).toBeUndefined();
});

it("draws a route once both networks are named", () => {
  const read = (...said: string[]) =>
    sceneOf({ said, reply: "", held: () => undefined }).route;
  expect(read("Move 100 USDC to Base")).toBeUndefined();
  expect(read("Move 100 USDC to Base", "Ethereum")).toMatchObject({
    from: "Ethereum",
    to: "Base",
  });
});

it("follows the priced asset in a swap, up to the price the plan states", () => {
  expect(
    sceneOf({
      said: ["Swap 50 USDC for ETH"],
      reply: `~~~plan
You spend | 50 USDC
ETH price | $1,477.58 | DefiLlama
~~~`,
      held: () => undefined,
    }),
  ).toMatchObject({ token: "ETH", asset: "eip155:1/native", now: 1477.58 });
});
