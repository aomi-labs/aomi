import { expect, it } from "vitest";
import type { Display } from "../agent/types";
import { namedDisplay } from "./display";

const display = (done: string) =>
  ({ title: { running: done, done }, chips: [] }) as unknown as Display;

it("names a rule step where the host only has the tool's name", () => {
  const named = (tool: string, done: string, failed?: boolean) =>
    namedDisplay(tool, display(done), failed).title;
  expect(named("rules_propose", "Rules propose")).toEqual({
    running: "Suggesting a rule",
    done: "Suggested a rule",
  });
  expect(named("rules_propose", "Rules propose", true).done).toBe(
    "Couldn’t suggest a rule",
  );
  // The host's own words win, and other tools keep theirs.
  expect(named("rules_propose", "Asked for a limit").done).toBe(
    "Asked for a limit",
  );
  expect(named("create_wallet", "Created wallet").done).toBe("Created wallet");
});

it("leaves out a wallet's internal id", () => {
  const said = (done: string) =>
    namedDisplay("portfolio_read", display(done)).title;
  expect(said("Checked w_2 solana USDC balance")).toEqual({
    running: "Checked solana USDC balance",
    done: "Checked solana USDC balance",
  });
  expect(said("Checked wallet w_15 holdings").done).toBe(
    "Checked wallet holdings",
  );
  expect(said("Checked USDC in w_2 on Base").done).toBe(
    "Checked USDC in the wallet on Base",
  );
  expect(said("Checked raw_2 data").done).toBe("Checked raw_2 data");
});
