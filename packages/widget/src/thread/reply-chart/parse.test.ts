import { formatChange } from "@/lib/format";
import { describe, expect, it } from "vitest";

import { formatValue, niceTicks, yearlyGain } from "./format";
import { parseChart, shiftDecimal, type Chart } from "@aomi-labs/client/trace";

const HOUR = 3_600_000;
const START = Date.UTC(2026, 11, 1);

const SAVED: Record<string, unknown> = {
  "out:r1/aave": {
    value: "5.12",
    unit: "apy_pct",
    entity: "package:aomi/aave",
  },
  "out:r1/morpho": {
    value: "0.0468",
    unit: "apy_fraction",
    entity: "package:aomi/morpho",
  },
  "out:t1/1": { value: "56200000000", unit: "usd", entity: "chain:eip155:1" },
  "out:q1/usd": { value: "2500.50", unit: "usd" },
  "out:q1/units": { value: "5000", unit: "token" },
  "out:h1/price": {
    unit: "series",
    entity: "asset:eth",
    points: Array.from({ length: 48 }, (_, i) => ({
      t: START + i * HOUR,
      c: 2800 + i,
    })),
  },
  "out:h2/ohlc": {
    unit: "series",
    entity: "asset:btc",
    points: Array.from({ length: 6 }, (_, i) => ({
      t: START + i * HOUR,
      o: 94000 + i * 100,
      c: 94100 + i * 100,
      high: 94200 + i * 100,
      low: 93900 + i * 100,
      vol: 300 + i,
    })),
  },
  "out:h3/seconds": {
    unit: "series",
    entity: "asset:eth",
    points: [
      { t: START / 1000, c: 1 },
      { t: START / 1000 + 60, c: 2 },
    ],
  },
};
const resolve = (id: string) => SAVED[id];
const parse = (language: string, ...rows: string[]) =>
  parseChart(language, rows.join("\n"), resolve);
const kind = <K extends Chart["kind"]>(chart: Chart | null, k: K) => {
  expect(chart?.kind).toBe(k);
  return chart as Extract<Chart, { kind: K }>;
};

describe("bar charts", () => {
  it.each(["·", "–", "—"])("takes a label with %s", (mark) => {
    const ids = [`Aave v3 ${mark} Ethereum`, `Compound v3 ${mark} Base`];
    const chart = kind(
      parse("chart bar apy", `${ids[0]} | 6.4016`, `${ids[1]} | 3.0288`),
      "bar",
    );
    expect(chart.rows.map((row) => [row.id, row.text])).toEqual([
      [ids[0], "6.4016"],
      [ids[1], "3.0288"],
    ]);
    // Only `|` separates a label from its value.
    expect(
      parse("chart bar apy", `Aave ${mark} 6.4016`, `${ids[1]} | 3.0288`),
    ).toBeNull();
    expect(
      parse("chart bar apy", `${ids[0]} | Base | 6.4016`, `${ids[1]} | 3.0288`),
    ).toBeNull();
  });

  const RATES = [
    "package:aomi/morpho | out:r1/morpho",
    "My target | 4",
    "package:aomi/aave | out:r1/aave",
  ];

  it("normalizes both APY scales to percent and sorts largest first", () => {
    const chart = kind(
      parse("chart bar apy principal_usd=5000", ...RATES),
      "bar",
    );
    expect(chart.rows.map((row) => [row.id, row.text, row.sourced])).toEqual([
      ["package:aomi/aave", "5.12", true],
      ["package:aomi/morpho", "4.68", true],
      ["My target", "4", false],
    ]);
    expect(chart.rows[2]!.entity).toBe(false);
    expect(chart.principal).toBe("5000");
  });

  it("has no principal unless one is stated in USD", () => {
    expect(
      kind(parse("chart bar apy", ...RATES), "bar").principal,
    ).toBeUndefined();
    expect(
      kind(parse("chart bar apy principal_usd=out:q1/usd", ...RATES), "bar")
        .principal,
    ).toBe("2500.50");
    // 5,000 units of a token are not $5,000; a missing value is not zero.
    for (const source of ["out:q1/units", "out:gone", "0", "-5", "5e3"])
      expect(
        kind(parse(`chart bar apy principal_usd=${source}`, ...RATES), "bar")
          .principal,
      ).toBeUndefined();
    expect(
      parse("chart bar usd principal_usd=5000", "A | 1", "B | 2"),
    ).toBeNull();
  });

  it("rejects a value of another unit, entity or scale", () => {
    expect(parse("chart bar usd", ...RATES)).toBeNull();
    expect(
      parse("chart bar apy", "package:aomi/aave | out:r1/morpho", "B | 2"),
    ).toBeNull();
    expect(parse("chart bar apy", "Aave | out:r1/aave", "B | 2")).toBeNull();
    expect(parse("chart bar apy", "A | out:gone", "B | 2")).toBeNull();
    expect(parse("chart bar apy", "A | 5.12%", "B | 2")).toBeNull();
  });

  it("rejects malformed rows and options", () => {
    expect(parse("chart bar usd", "A | 1")).toBeNull();
    expect(parse("chart bar usd", "A | 1", "a | 2")).toBeNull();
    expect(parse("chart bar usd", "A | 1 | 2", "B | 2")).toBeNull();
    expect(parse("chart bar usd", "<b>A</b> | 1", "B | 2")).toBeNull();
    expect(parse("chart bar usd", "A | 0", "B | 0")).toBeNull();
    expect(parse("chart bar usd sideways", "A | 1", "B | 2")).toBeNull();
    expect(parse("chart bar", "A | 1", "B | 2")).toBeNull();
    expect(
      parse(
        "chart bar usd",
        ...Array.from({ length: 9 }, (_, i) => `R${i} | 1`),
      ),
    ).toBeNull();
    expect(parse("chart radar usd", "A | 1", "B | 2")).toBeNull();
  });

  it("stands up as columns only when they fit and share a direction", () => {
    const rows = ["chain:eip155:1 | out:t1/1", "Base | 9000000000"];
    expect(kind(parse("chart bar usd vertical", ...rows), "bar").vertical).toBe(
      true,
    );
    expect(kind(parse("chart bar usd", ...rows), "bar").vertical).toBe(false);
    const signed = kind(
      parse("chart bar pct vertical", "Up | 2.4", "Down | -6.2"),
      "bar",
    );
    expect(signed.rows.map((row) => row.value)).toEqual([2.4, -6.2]);
    expect(signed.vertical).toBe(false);
  });
});

describe("pie charts", () => {
  it("totals positive parts", () => {
    const chart = kind(
      parse("chart pie usd", "asset:eth | 5000", "asset:usdc | 2500"),
      "pie",
    );
    expect(chart.total).toBe(7500);
    expect(chart.rows[0]).toMatchObject({ id: "asset:eth", entity: true });
  });

  it("rejects a non-positive part and percentages off 100", () => {
    expect(parse("chart pie usd", "A | 5", "B | 0")).toBeNull();
    expect(parse("chart pie usd", "A | 5", "B | -1")).toBeNull();
    expect(parse("chart pie pct", "A | 60", "B | 30")).toBeNull();
    expect(parse("chart pie pct", "A | 60.5", "B | 39.5")).not.toBeNull();
    expect(parse("chart pie apy", "A | 60", "B | 40")).toBeNull();
  });
});

describe("lines and candles", () => {
  it("reads a saved series with its entity", () => {
    const chart = kind(parse("chart line", "out:h1/price"), "line");
    expect(chart).toMatchObject({
      metric: "usd",
      entity: "asset:eth",
      entered: false,
    });
    expect(chart.points).toHaveLength(48);
    expect(parse("chart line usd asset:btc", "out:h1/price")).toBeNull();
    expect(parse("chart line", "out:r1/aave")).toBeNull();
    expect(parse("chart line", "out:h3/seconds")).toBeNull();
  });

  it("reads dated rows in order", () => {
    const chart = kind(
      parse(
        "chart line usd asset:eth",
        "2026-12-01 | 2810",
        "2026-12-03 | 2940",
      ),
      "line",
    );
    expect(chart.entered).toBe(true);
    expect(chart.points).toEqual([
      { t: Date.UTC(2026, 11, 1), c: 2810 },
      { t: Date.UTC(2026, 11, 3), c: 2940 },
    ]);
    expect(
      parse("chart line usd", "2026-12-03 | 1", "2026-12-01 | 2"),
    ).toBeNull();
    expect(
      parse("chart line usd", "2026-02-31 | 1", "2026-03-01 | 2"),
    ).toBeNull();
    expect(parse("chart line usd", "Dec 1 | 1", "Dec 2 | 2")).toBeNull();
    expect(parse("chart line usd", "2026-12-01 | 1")).toBeNull();
  });

  it("draws candles only from real open, high, low and close", () => {
    const chart = kind(parse("chart candles", "out:h2/ohlc"), "candles");
    expect(chart.volume).toBe(true);
    expect(parse("chart candles", "out:h1/price")).toBeNull();
    SAVED["out:h4/bad"] = {
      unit: "series",
      entity: "asset:btc",
      points: [
        { t: START, o: 1, c: 5, high: 4, low: 1 },
        { t: START + HOUR, o: 5, c: 6, high: 7, low: 5 },
      ],
    };
    expect(parse("chart candles", "out:h4/bad")).toBeNull();
    expect(parse("chart candles apy", "out:h2/ohlc")).toBeNull();
  });

  it("treats a throwing resolver as unavailable", () => {
    expect(
      parseChart("chart line", "out:h1/price", () => {
        throw new Error("gone");
      }),
    ).toBeNull();
  });
});

describe("numbers", () => {
  it("projects one year on the exact decimals", () => {
    expect(yearlyGain("5000", "5.12")).toBe("$256");
    expect(yearlyGain("1234.56", "4.68")).toBe("$57.78");
    expect(yearlyGain("5000", "-1.5")).toBe("−$75");
    expect(yearlyGain("0.01", "0.1")).toBe("$0");
    expect(yearlyGain("999999999999.99", "5.12")).toBe("$51,200,000,000");
  });

  it("shifts a fraction to percent without float error", () => {
    expect(shiftDecimal("0.0512", 2)).toBe("5.12");
    expect(shiftDecimal("0.07", 2)).toBe("7");
    expect(shiftDecimal("1", 2)).toBe("100");
    expect(shiftDecimal("-0.001", 2)).toBe("-0.1");
    expect(shiftDecimal("0", 2)).toBe("0");
  });

  it("formats by unit and keeps signs neutral at zero", () => {
    expect(formatValue(2810, "usd")).toBe("$2,810");
    expect(formatValue(2810.5, "usd")).toBe("$2,810.50");
    expect(formatValue(56_200_000_000, "usd", true)).toBe("$56.2B");
    expect(formatValue(0.01234, "usd")).toBe("$0.0123");
    expect(formatValue(-12, "usd")).toBe("−$12");
    expect(formatValue(5.1, "apy")).toBe("5.10%");
    expect(formatValue(12.5, "pct")).toBe("12.5%");
    expect(formatValue(-0.001, "pct")).toBe("0%");
    expect(formatChange(2.4, "%")).toBe("+2.40%");
    expect(formatChange(-0.35, " pp")).toBe("−0.35 pp");
    expect(formatChange(0.001, "%")).toBe("0.00%");
  });

  it("picks round axis values around the data", () => {
    expect(niceTicks(2795, 3075)).toEqual([2700, 2800, 2900, 3000, 3100]);
    expect(niceTicks(4.31, 4.52)).toEqual([4.3, 4.4, 4.5, 4.6]);
    expect(niceTicks(5, 5)).toEqual([4.6, 4.8, 5, 5.2, 5.4]);
  });
});
