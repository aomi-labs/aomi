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
