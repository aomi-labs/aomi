import { expect, it } from "vitest";
import { guidedFacts, guidedVisual, type GuidedBlock } from "./guided-evidence";

const fact = {
  subject: "BTC",
  metric: "funding",
  value: "0.00123456789",
  unit: "pct",
  basis: "read" as const,
  source: "venue",
  asOf: "2026-01-03T00:00:00Z",
};
const base = {
  evidence: { a: { ...fact, asOf: "2026-01-01T00:00:00Z" }, b: fact },
  facts: [{ text: "Rate sampled", refs: ["b"] }],
};
const series = (points: string[]) =>
  guidedVisual({
    ...base,
    visual: { relation: "series", event: "funding", refs: { points } },
  });

it("only shows actual ordered observations and never fills a gap", () => {
  expect(series(["a", "b"])?.rows.map((row) => row.value)).toEqual([
    base.evidence.a,
    fact,
  ]);
  expect(series(["a"])?.relation).toEqual("single");
  expect(series(["a", "a"])).toBeUndefined();
  expect(series(["b", "a"])).toBeUndefined();
  expect(series(["a", "missing"])).toBeUndefined();
});

it("requires every role and drops a misleading caption on downgrade", () => {
  const block: GuidedBlock = {
    ...base,
    visual: {
      relation: "comparison",
      event: "odds",
      caption: "Both sides",
      refs: { yes: "a", value: "b" },
    },
  };
  expect(guidedVisual(block)).toEqual({
    relation: "single",
    rows: [{ role: "value", value: fact }],
  });
  expect(
    guidedVisual({
      ...base,
      visual: {
        relation: "comparison",
        event: "odds",
        refs: { yes: "a", no: "a" },
      },
    }),
  ).toBeUndefined();
  expect(
    guidedVisual({
      ...base,
      visual: { relation: "flow", refs: { from: "a", to: "b" } },
    }),
  ).toBeUndefined();
});

it("discards long facts and unresolved references, including inherited keys", () => {
  expect(guidedFacts(base)).toEqual(["Rate sampled"]);
  expect(
    guidedFacts({ ...base, facts: [{ text: "x".repeat(141) }] }),
  ).toBeUndefined();
  expect(
    guidedFacts({ ...base, facts: [{ text: "stale", refs: ["constructor"] }] }),
  ).toBeUndefined();
  expect(guidedFacts({ ...base, evidence: {} })).toBeUndefined();
});

it.each([0, 1, 2, 3])("takes up to two facts for a result: %i", (count) => {
  const facts = Array.from({ length: count }, (_, i) => ({
    text: `Fact ${i}`,
  }));
  const kept = count < 3 ? facts.map(({ text }) => text) : undefined;
  for (const status of ["found", "partial", "blocked", "failed"] as const)
    expect(
      guidedFacts({ facts, result: { status } } as unknown as GuidedBlock),
    ).toEqual(kept);
});

it("allows the latest observation to be the high or low", () => {
  const visual = guidedVisual({
    ...base,
    visual: {
      relation: "range",
      refs: { low: "a", high: "b", current: "b" },
    },
  });
  expect(visual?.rows.map((row) => row.role)).toEqual([
    "low",
    "high",
    "current",
  ]);
});
