import { expect, it } from "vitest";
import { sceneOf } from "./onboarding-scene";

it("builds the picture only from figures the conversation has", () => {
  const said = ["Earn on my idle USDC"];
  const topic = sceneOf({ said, reply: "", held: () => undefined });
  expect(topic.level).toBeUndefined();

  const read = sceneOf({ said, reply: "", held: () => 371.6 });
  expect(read.level).toEqual({ value: 371.6, label: "Your USDC · $372" });
  expect(
    sceneOf({ said: [...said, "$372"], reply: "", held: () => 5000 }).level
      ?.value,
  ).toBe(372);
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

it("follows the priced asset in a swap", () => {
  expect(
    sceneOf({
      said: ["Swap 50 USDC for ETH"],
      reply: "",
      held: () => undefined,
    }),
  ).toMatchObject({ asset: "eip155:1/native" });
});
