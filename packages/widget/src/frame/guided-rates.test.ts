import { expect, it } from "vitest";
import type { Event } from "@aomi-labs/client";
import { guidedRates } from "./guided-rates";
const now = 1800000000000;
const options = [
  { id: "vault1", label: "One" },
  { id: "vault2", label: "Two" },
  { id: "help_decide", label: "Help me decide" },
];
const event = {
  turn_id: "turn",
  type: "tool_complete",
  occurred_at: now / 1000,
  display: {
    references: {
      "out:t1/r0": {
        entity: "vault1",
        chip: { kind: "text", label: "One" },
        unit: "apy_fraction",
        value: "0.0437",
      },
      "out:t1/r1": {
        entity: "vault2",
        chip: { kind: "text", label: "Two" },
        unit: "apy_pct",
        value: "5.1",
      },
    },
  },
} as unknown as Event;
it("uses typed APYs in the same turn and keeps Help out of the comparison", () => {
  expect(guidedRates(options, [event], "turn", now)).toEqual(
    new Map([
      ["vault1", 4.37],
      ["vault2", 5.1],
    ]),
  );
});
it("draws no comparison on stale, duplicate, wrong-unit, mismatched or unrelated evidence", () => {
  expect(guidedRates(options, [event], "other", now)).toBeUndefined();
  expect(guidedRates(options, [event], "turn", now + 3600000)).toBeUndefined();
  expect(guidedRates(options, [event, event], "turn", now)).toBeUndefined();
  for (const [a, b] of [
    ["One", "Two"],
    ["apy_pct", "usd"],
    ["vault1", "vault2"],
  ] as const) {
    const changed = JSON.parse(JSON.stringify(event).replace(a, b));
    expect(guidedRates(options, [changed], "turn", now)).toBeUndefined();
  }
});
